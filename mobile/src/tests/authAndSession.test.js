const mockStorage = new Map();

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (mockStorage.has(k) ? mockStorage.get(k) : null)),
  setItem: jest.fn(async (k, v) => { mockStorage.set(k, v); }),
  removeItem: jest.fn(async (k) => { mockStorage.delete(k); }),
  multiRemove: jest.fn(async (keys) => { keys.forEach((k) => mockStorage.delete(k)); }),
  getAllKeys: jest.fn(async () => Array.from(mockStorage.keys())),
}));

const mockSecureMap = new Map();
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k, v) => { mockSecureMap.set(k, v); }),
  getItemAsync: jest.fn(async (k) => (mockSecureMap.has(k) ? mockSecureMap.get(k) : null)),
  deleteItemAsync: jest.fn(async (k) => { mockSecureMap.delete(k); }),
}));

jest.mock('../utils/runtimeEnv', () => ({ isExpoGo: () => false }));
jest.mock('../config/env', () => ({
  API_URL: 'http://localhost/api',
  API_TIMEOUT: 5000,
  GOOGLE_WEB_CLIENT_ID: '703204659246-q2jpikuoqkjsmsvbsrtfp3bcoush4h3r.apps.googleusercontent.com',
}));
jest.mock('../utils/errorHandler', () => ({ devLog: jest.fn(), devError: jest.fn() }));
jest.mock('../services/api/socketManager', () => ({ default: { updateToken: jest.fn(), disconnect: jest.fn() } }));

const mockGoogleSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(),
  signInSilently: jest.fn(),
  signIn: jest.fn(),
  signOut: jest.fn(),
  hasPreviousSignIn: jest.fn(() => true),
};

const statusCodes = {
  SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  IN_PROGRESS: 'IN_PROGRESS',
  PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
};

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: mockGoogleSignin,
  statusCodes,
}), { virtual: true });

jest.mock('axios', () => {
  const client = jest.fn();
  client.post = jest.fn();
  client.interceptors = { request: { use: jest.fn() }, response: { use: jest.fn() } };
  return {
    create: () => client,
    post: jest.fn(),
  };
});

const axios = require('axios');
const secureStorage = require('../services/secureStorage');
const apiClientModule = require('../services/api/apiClient');
const socialAuth = require('../services/socialAuthService');

const apiClient = apiClientModule.default;

describe('Sections 3 & 4: Google sign-in edge cases, session epoch isolation, and secure storage', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockSecureMap.clear();
    mockGoogleSignin.hasPlayServices.mockResolvedValue(true);
    mockGoogleSignin.signOut.mockResolvedValue(true);
    mockGoogleSignin.hasPreviousSignIn.mockReturnValue(true);
    await apiClientModule.clearAuthTokens();
  });

  test('falls back to interactive sign-in when silent sign-in throws or returns no ID token', async () => {
    mockGoogleSignin.signInSilently.mockResolvedValueOnce({ type: 'success', data: { idToken: null } });
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'valid-id-token', user: { email: 'pat@gmail.com' } },
    });
    apiClient.post.mockResolvedValueOnce({
      data: { token: 'jwt-1', refreshToken: 'ref-1', user: { id: 'u1', role: 'patient' }, isNewUser: false },
    });

    const result = await socialAuth.signInWithGoogle();
    expect(mockGoogleSignin.signOut).toHaveBeenCalled();
    expect(mockGoogleSignin.signIn).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      token: 'jwt-1',
      refreshToken: 'ref-1',
      user: { id: 'u1', role: 'patient' },
      isNewUser: false,
      needsProfileCompletion: false,
    });
  });

  test('maps Play Services unavailable, DEVELOPER_ERROR (10), and cancellation accurately', async () => {
    mockGoogleSignin.hasPlayServices.mockRejectedValueOnce({ code: statusCodes.PLAY_SERVICES_NOT_AVAILABLE });
    await expect(socialAuth.signInWithGoogle()).rejects.toMatchObject({ code: 'PLAY_SERVICES_NOT_AVAILABLE' });

    mockGoogleSignin.signInSilently.mockRejectedValueOnce({ code: 'SIGN_IN_REQUIRED' });
    mockGoogleSignin.signIn.mockRejectedValueOnce({ code: '10', message: 'DEVELOPER_ERROR' });
    await expect(socialAuth.signInWithGoogle()).rejects.toMatchObject({ code: 'DEVELOPER_ERROR' });

    mockGoogleSignin.signInSilently.mockResolvedValueOnce(null);
    mockGoogleSignin.signIn.mockResolvedValueOnce({ type: 'cancelled' });
    await expect(socialAuth.signInWithGoogle()).rejects.toThrow('Sign in cancelled');
  });

  test('rapid double taps coalesce into a single native Google sign-in attempt', async () => {
    let resolveInteractive;
    mockGoogleSignin.signInSilently.mockResolvedValue(null);
    mockGoogleSignin.signIn.mockImplementation(
      () => new Promise((res) => { resolveInteractive = res; })
    );
    apiClient.post.mockResolvedValue({
      data: { token: 'jwt-2', refreshToken: 'ref-2', user: { id: 'u2', role: 'patient' } },
    });

    const p1 = socialAuth.signInWithGoogle();
    const p2 = socialAuth.signInWithGoogle();
    // Flush microtasks through Play Services + signInSilently
    await new Promise((r) => setTimeout(r, 15));
    expect(mockGoogleSignin.signIn).toHaveBeenCalledTimes(1);
    resolveInteractive({ type: 'success', data: { idToken: 'tok-rapid' } });
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
  });

  test('forces interactive Google chooser after logout even when provider signOut previously failed', async () => {
    mockGoogleSignin.signOut.mockRejectedValueOnce(new Error('Offline Google logout failure'));
    await socialAuth.signOutFromSocialProviders();

    mockGoogleSignin.signInSilently.mockResolvedValue({
      type: 'success',
      data: { idToken: 'stale-account-A-token' },
    });
    mockGoogleSignin.signOut.mockResolvedValueOnce(true);
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'account-B-token' },
    });
    apiClient.post.mockResolvedValueOnce({
      data: { token: 'jwt-B', refreshToken: 'ref-B', user: { id: 'u-B', role: 'patient' } },
    });

    const res = await socialAuth.signInWithGoogle();
    expect(mockGoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(mockGoogleSignin.signIn).toHaveBeenCalledTimes(1);
    expect(res.user.id).toBe('u-B');
  });

  test('resets Google session and marks chooser required when backend exchange fails after Google auth', async () => {
    mockGoogleSignin.signInSilently.mockResolvedValueOnce(null);
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'tok-bad-backend' },
    });
    apiClient.post.mockRejectedValueOnce({ statusCode: 401, message: 'Account disabled' });

    await expect(socialAuth.signInWithGoogle()).rejects.toThrow('Account disabled');
    expect(mockGoogleSignin.signOut).toHaveBeenCalled();

    // Next signIn attempt must skip signInSilently and allow picking another Google account
    mockGoogleSignin.signInSilently.mockClear();
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'tok-good-account' },
    });
    apiClient.post.mockResolvedValueOnce({
      data: { token: 'jwt-ok', user: { id: 'u-ok', role: 'patient' } },
    });
    const res = await socialAuth.signInWithGoogle();
    expect(mockGoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(res.user.id).toBe('u-ok');
  });

  test('stale token refresh resolving after logout/account switch does not resurrect old session tokens', async () => {
    await apiClientModule.saveRefreshToken('old-refresh');
    let resolveRefresh;
    axios.post.mockImplementationOnce(
      () => new Promise((res) => { resolveRefresh = res; })
    );

    const refreshPromise = apiClientModule.refreshAuthToken();
    await new Promise((r) => setTimeout(r, 10));

    // User switches account / logs out before refresh finishes
    await apiClientModule.clearAuthTokens();
    await apiClientModule.saveAuthToken('new-user-B-token');

    resolveRefresh({ data: { accessToken: 'stale-user-A-token', refreshToken: 'stale-ref-A' } });
    await expect(refreshPromise).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(await apiClientModule.getAuthToken()).toBe('new-user-B-token');
  });

  test('corrupted SecureStore JSON is safely cleared instead of crashing cold start', async () => {
    mockSecureMap.set('hs_authToken', '{not-valid-json');
    const loaded = await secureStorage.getGenericPassword({ service: 'authToken' });
    expect(loaded).toBe(false);
    expect(mockSecureMap.has('hs_authToken')).toBe(false);
  });

  test('new Google patient sign-up forces account chooser, propagates isNewUser and needsProfileCompletion, and handles network/500 errors cleanly', async () => {
    mockGoogleSignin.signInSilently.mockResolvedValue({
      type: 'success',
      data: { idToken: 'cached-existing-token', user: { email: 'existing@gmail.com' } },
    });
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'new-patient-token', user: { email: 'newpatient@gmail.com', name: 'New Patient' } },
    });
    apiClient.post.mockResolvedValueOnce({
      data: {
        token: 'jwt-new',
        refreshToken: 'ref-new',
        user: { id: 'u-new', role: 'patient', email: 'newpatient@gmail.com', phone: '', termsAccepted: false },
        isNewUser: true,
        needsProfileCompletion: true,
      },
    });

    const signupRes = await socialAuth.signInWithGoogle({ role: 'patient', forceAccountChooser: true });
    expect(mockGoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(mockGoogleSignin.signOut).toHaveBeenCalled();
    expect(mockGoogleSignin.signIn).toHaveBeenCalledTimes(1);
    expect(signupRes.isNewUser).toBe(true);
    expect(signupRes.needsProfileCompletion).toBe(true);
    expect(signupRes.user.id).toBe('u-new');

    // Network error mapping
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'tok-net' },
    });
    apiClient.post.mockRejectedValueOnce({ statusCode: 0, code: 'NETWORK_ERROR', message: 'Network error' });
    await expect(socialAuth.signInWithGoogle({ forceAccountChooser: true })).rejects.toMatchObject({
      code: 'BACKEND_NETWORK_ERROR',
      statusCode: 0,
    });

    // Backend 500 error mapping
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'tok-500' },
    });
    apiClient.post.mockRejectedValueOnce({ statusCode: 500, message: 'Server error' });
    await expect(socialAuth.signInWithGoogle({ forceAccountChooser: true })).rejects.toMatchObject({
      code: 'SERVER_ERROR',
      statusCode: 500,
    });
  });
});
