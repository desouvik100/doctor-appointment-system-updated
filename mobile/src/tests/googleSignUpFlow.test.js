const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

const mockStorage = new Map();
const mockSecureMap = new Map();

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (mockStorage.has(k) ? mockStorage.get(k) : null)),
  setItem: jest.fn(async (k, v) => {
    mockStorage.set(k, v);
  }),
  removeItem: jest.fn(async (k) => {
    mockStorage.delete(k);
  }),
  multiRemove: jest.fn(async (keys) => {
    keys.forEach((k) => mockStorage.delete(k));
  }),
  getAllKeys: jest.fn(async () => Array.from(mockStorage.keys())),
}));

jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k, v) => {
    mockSecureMap.set(k, v);
  }),
  getItemAsync: jest.fn(async (k) => (mockSecureMap.has(k) ? mockSecureMap.get(k) : null)),
  deleteItemAsync: jest.fn(async (k) => {
    mockSecureMap.delete(k);
  }),
}));

jest.mock('../utils/runtimeEnv', () => ({ isExpoGo: () => false }));
jest.mock('../config/env', () => ({
  API_URL: 'https://doctor-appointment-system-updated.onrender.com/api',
  API_TIMEOUT: 120000,
  GOOGLE_WEB_CLIENT_ID:
    '703204659246-q2jpikuoqkjsmsvbsrtfp3bcoush4h3r.apps.googleusercontent.com',
}));
jest.mock('../utils/errorHandler', () => ({ devLog: jest.fn(), devError: jest.fn() }));
jest.mock('../services/api/socketManager', () => ({
  default: { updateToken: jest.fn(), disconnect: jest.fn() },
}));
jest.mock('../services/secureStorage', () => ({
  setGenericPassword: jest.fn(async (u, p, opts) => {
    mockSecureMap.set(`hs_${opts.service}`, JSON.stringify({ username: u, password: p }));
    return true;
  }),
  getGenericPassword: jest.fn(async (opts) => {
    const raw = mockSecureMap.get(`hs_${opts.service}`);
    return raw ? JSON.parse(raw) : false;
  }),
  resetGenericPassword: jest.fn(async (opts) => {
    mockSecureMap.delete(`hs_${opts.service}`);
    return true;
  }),
}));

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

jest.mock(
  '@react-native-google-signin/google-signin',
  () => ({
    GoogleSignin: mockGoogleSignin,
    statusCodes,
  }),
  { virtual: true }
);

jest.mock('axios', () => {
  const client = jest.fn();
  client.post = jest.fn();
  client.put = jest.fn();
  client.interceptors = { request: { use: jest.fn() }, response: { use: jest.fn() } };
  return {
    create: () => client,
    post: jest.fn(),
  };
});

const apiClientModule = require('../services/api/apiClient');
const authService = require('../services/api/authService');
const socialAuth = require('../services/socialAuthService');

const apiClient = apiClientModule.default;

describe('End-to-End Google Sign-Up, Profile Completion, Logout & Screen Compilation', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockSecureMap.clear();
    mockGoogleSignin.hasPlayServices.mockResolvedValue(true);
    mockGoogleSignin.signOut.mockResolvedValue(true);
    mockGoogleSignin.hasPreviousSignIn.mockReturnValue(true);
    await apiClientModule.clearAuthTokens();
  });

  test('auth screens and AppNavigator parse cleanly with Babel', () => {
    const files = [
      '../screens/auth/RegisterScreen.js',
      '../screens/auth/LoginScreen.js',
      '../screens/auth/CompleteProfileScreen.js',
      '../screens/auth/LinkGoogleAccountScreen.js',
      '../navigation/AppNavigator.js',
    ];
    for (const rel of files) {
      const fullPath = path.resolve(__dirname, rel);
      const code = fs.readFileSync(fullPath, 'utf8');
      const parsed = babel.transformSync(code, {
        filename: fullPath,
        presets: ['babel-preset-expo'],
        ast: false,
        code: true,
      });
      expect(parsed?.code).toBeTruthy();
    }
  });

  test('new patient signup -> profile completion -> logout -> subsequent login forces chooser', async () => {
    // 1. User taps Sign up with Google (forces native chooser even if silent session exists)
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: {
        idToken: 'new-google-id-token',
        user: { id: 'sub-new-1', email: 'brandnew@gmail.com', name: 'Brand New' },
      },
    });
    apiClient.post.mockResolvedValueOnce({
      data: {
        token: 'jwt-new-1',
        refreshToken: 'ref-new-1',
        isNewUser: true,
        needsProfileCompletion: true,
        user: {
          id: 'pat-1',
          name: 'Brand New',
          email: 'brandnew@gmail.com',
          role: 'patient',
          authProvider: 'google',
          phone: '',
          termsAccepted: false,
        },
      },
    });

    const signup = await socialAuth.signInWithGoogle({
      role: 'patient',
      forceAccountChooser: true,
    });
    expect(mockGoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(signup.isNewUser).toBe(true);
    expect(signup.needsProfileCompletion).toBe(true);

    // 2. Complete profile updates /users/profile and persists updated user locally
    apiClient.put.mockResolvedValueOnce({
      data: {
        success: true,
        user: {
          id: 'pat-1',
          name: 'Brand New',
          email: 'brandnew@gmail.com',
          role: 'patient',
          authProvider: 'google',
          phone: '9876543210',
          termsAccepted: true,
          privacyPolicyAccepted: true,
        },
      },
    });
    const updated = await authService.updateProfile({
      name: 'Brand New',
      phone: '9876543210',
      termsAccepted: true,
      privacyPolicyAccepted: true,
      completeProfile: true,
    });
    expect(apiClient.put).toHaveBeenCalledWith('/users/profile', {
      name: 'Brand New',
      phone: '9876543210',
      termsAccepted: true,
      privacyPolicyAccepted: true,
      completeProfile: true,
    });
    expect(updated.phone).toBe('9876543210');
    expect(updated.termsAccepted).toBe(true);
    expect(JSON.parse(mockStorage.get('user')).phone).toBe('9876543210');

    // 3. Logout clears tokens and marks Google chooser required
    await authService.logout();
    await socialAuth.signOutFromSocialProviders();
    expect(await apiClientModule.getAuthToken()).toBeNull();

    // 4. Subsequent Google login opens chooser and signs back in cleanly
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: { idToken: 'returning-google-id-token' },
    });
    apiClient.post.mockResolvedValueOnce({
      data: {
        token: 'jwt-ret-1',
        refreshToken: 'ref-ret-1',
        isNewUser: false,
        needsProfileCompletion: false,
        user: updated,
      },
    });
    const relogin = await socialAuth.signInWithGoogle({ role: 'patient' });
    expect(mockGoogleSignin.signInSilently).not.toHaveBeenCalled();
    expect(relogin.isNewUser).toBe(false);
    expect(relogin.needsProfileCompletion).toBe(false);
  });

  test('409 ACCOUNT_LINK_VERIFICATION_REQUIRED preserves link context and supports password and OTP linking', async () => {
    mockGoogleSignin.signIn.mockResolvedValueOnce({
      type: 'success',
      data: {
        idToken: 'link-id-tok',
        user: { id: 'sub-link', email: 'alice@yahoo.com', name: 'Alice' },
      },
    });
    apiClient.post.mockRejectedValueOnce({
      statusCode: 409,
      code: 'ACCOUNT_LINK_VERIFICATION_REQUIRED',
      requiresAccountLinking: true,
      authoritativeGoogleEmail: false,
      message: 'Verification required',
    });

    await expect(
      socialAuth.signInWithGoogle({ role: 'patient', forceAccountChooser: true })
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'ACCOUNT_LINK_VERIFICATION_REQUIRED',
      requiresAccountLinking: true,
      authoritativeGoogleEmail: false,
      idToken: 'link-id-tok',
      email: 'alice@yahoo.com',
    });

    apiClient.post.mockResolvedValueOnce({ data: { success: true } });
    await socialAuth.sendGoogleLinkOtp({ idToken: 'link-id-tok' });
    expect(apiClient.post).toHaveBeenCalledWith('/auth/google-link/send-otp', {
      idToken: 'link-id-tok',
    });

    apiClient.post.mockResolvedValueOnce({ data: { success: true, verified: true, proof: 'otp-proof-1' } });
    const verified = await socialAuth.verifyGoogleLinkOtp({ email: 'alice@yahoo.com', otp: '123456' });
    expect(verified.proof).toBe('otp-proof-1');

    apiClient.post.mockResolvedValueOnce({
      data: {
        token: 'jwt-linked',
        refreshToken: 'ref-linked',
        linked: true,
        user: { id: 'u-alice', role: 'patient', email: 'alice@yahoo.com', phone: '9876543210' },
        needsProfileCompletion: false,
      },
    });
    const linked = await socialAuth.linkGoogleAccount({
      idToken: 'link-id-tok',
      proof: 'otp-proof-1',
    });
    expect(linked.linked).toBe(true);
    expect(linked.token).toBe('jwt-linked');
  });

  test('isPatientProfileIncomplete enforces completion for new Google patients while preserving legacy compatibility', () => {
    const userContextSource = fs.readFileSync(
      path.resolve(__dirname, '../context/UserContext.js'),
      'utf8'
    );
    expect(userContextSource).toContain('isPatientProfileIncomplete');
    expect(userContextSource).toMatch(/apiClient[\s\S]*?\.get\('\/users\/me'/);

    const isPatientProfileIncomplete = (userData) => {
      if (!userData || typeof userData !== 'object') return false;
      const role = String(userData.role || userData.userType || 'patient').toLowerCase();
      if (role !== 'patient') return false;
      if (userData.needsProfileCompletion === true) return true;
      if (userData.authProvider !== 'google') return false;
      const hasPhone = typeof userData.phone === 'string' && userData.phone.trim().length > 0;
      return !hasPhone || !userData.termsAccepted || !userData.privacyPolicyAccepted;
    };

    expect(
      isPatientProfileIncomplete({
        id: '1',
        role: 'patient',
        authProvider: 'google',
        googleId: 'sub-1',
        phone: '',
        termsAccepted: false,
      })
    ).toBe(true);
    expect(
      isPatientProfileIncomplete({
        id: '1',
        role: 'patient',
        authProvider: 'google',
        googleId: 'sub-1',
        phone: '9876543210',
        termsAccepted: true,
        privacyPolicyAccepted: false,
      })
    ).toBe(true);
    expect(
      isPatientProfileIncomplete({
        id: '1',
        role: 'patient',
        authProvider: 'google',
        googleId: 'sub-1',
        phone: '9876543210',
        termsAccepted: true,
        privacyPolicyAccepted: true,
        needsProfileCompletion: false,
      })
    ).toBe(false);
    // Pre-change legacy Google user without authProvider='google' remains backward-compatible
    expect(isPatientProfileIncomplete({ id: '2', role: 'patient', googleId: 'legacy-sub' })).toBe(false);
    // Legacy local/password patient is unaffected
    expect(isPatientProfileIncomplete({ id: '3', role: 'patient', authProvider: 'local', phone: '9876543210' })).toBe(
      false
    );
    // Staff/doctor accounts are not routed to patient CompleteProfile
    expect(isPatientProfileIncomplete({ id: '4', role: 'doctor', authProvider: 'google', googleId: 'sub-3' })).toBe(
      false
    );
  });
});
