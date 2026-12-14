import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from './api/apiClient';
import { GOOGLE_WEB_CLIENT_ID } from '../config/env';
import { isExpoGo } from '../utils/runtimeEnv';

const GOOGLE_CHOOSER_REQUIRED_KEY = 'hs_google_chooser_required';

let googleConfigured = false;
let inMemoryChooserRequired = false;
let inFlightGoogleSignIn = null;

const isValidGoogleClientId = (clientId) =>
  typeof clientId === 'string' && clientId.trim().endsWith('.apps.googleusercontent.com');

const getGoogleSignInModule = () => {
  if (isExpoGo()) {
    return null;
  }
  try {
    return require('@react-native-google-signin/google-signin');
  } catch {
    return null;
  }
};

export const markGoogleChooserRequired = async () => {
  inMemoryChooserRequired = true;
  try {
    await AsyncStorage.setItem(GOOGLE_CHOOSER_REQUIRED_KEY, 'true');
  } catch {
    // Non-fatal: in-memory flag remains active for this session
  }
};

const clearGoogleChooserRequired = async () => {
  inMemoryChooserRequired = false;
  try {
    await AsyncStorage.removeItem(GOOGLE_CHOOSER_REQUIRED_KEY);
  } catch {
    // Non-fatal
  }
};

const shouldForceAccountChooser = async (explicitForce) => {
  if (explicitForce || inMemoryChooserRequired) return true;
  try {
    return (await AsyncStorage.getItem(GOOGLE_CHOOSER_REQUIRED_KEY)) === 'true';
  } catch {
    return false;
  }
};

const safeResetGoogleClientSession = async (googleModule) => {
  if (!googleModule?.GoogleSignin) return false;
  try {
    const hasPrev = googleModule.GoogleSignin.hasPreviousSignIn?.();
    if (hasPrev !== false) {
      await googleModule.GoogleSignin.signOut();
    }
    return true;
  } catch {
    return false;
  }
};

export const configureGoogleSignIn = () => {
  if (isExpoGo()) {
    googleConfigured = false;
    return false;
  }

  if (!isValidGoogleClientId(GOOGLE_WEB_CLIENT_ID)) {
    googleConfigured = false;
    console.warn('Google Sign-In disabled: invalid GOOGLE_WEB_CLIENT_ID configuration');
    return false;
  }

  const googleModule = getGoogleSignInModule();
  if (!googleModule?.GoogleSignin) {
    googleConfigured = false;
    return false;
  }

  try {
    googleModule.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID.trim(),
      scopes: ['email', 'profile'],
      offlineAccess: false,
    });
    googleConfigured = true;
    return true;
  } catch (error) {
    googleConfigured = false;
    console.warn('Google Sign-In configuration failed:', error?.code || error?.name || 'CONFIG_ERROR');
    return false;
  }
};

const mapGoogleSdkError = (error, statusCodes) => {
  const code = error?.code != null ? String(error.code) : '';
  const msg = String(error?.message || '');

  if (
    code === String(statusCodes?.SIGN_IN_CANCELLED) ||
    msg.toLowerCase().includes('cancel')
  ) {
    return Object.assign(new Error('Sign in cancelled'), { code: 'SIGN_IN_CANCELLED' });
  }
  if (code === String(statusCodes?.IN_PROGRESS)) {
    return Object.assign(new Error('Google sign-in is already in progress. Please wait.'), {
      code: 'IN_PROGRESS',
    });
  }
  if (code === String(statusCodes?.PLAY_SERVICES_NOT_AVAILABLE)) {
    return Object.assign(
      new Error('Google Play Services is unavailable or outdated on this device. Please update Play Services or use email login.'),
      { code: 'PLAY_SERVICES_NOT_AVAILABLE' }
    );
  }
  if (code === '10' || msg.includes('DEVELOPER_ERROR')) {
    console.warn('Google OAuth DEVELOPER_ERROR (code 10): Verify SHA-1 certificate in Google Cloud / Firebase.');
    return Object.assign(
      new Error('Google sign-in is temporarily unavailable. Please try again or sign in with your email.'),
      { code: 'DEVELOPER_ERROR' }
    );
  }
  if (error?.statusCode === 0 || error?.code === 'BACKEND_NETWORK_ERROR' || error?.code === 'ECONNABORTED') {
    return Object.assign(
      new Error('Could not reach HealthSync server. Check your internet connection and try again.'),
      { code: 'BACKEND_NETWORK_ERROR', statusCode: 0 }
    );
  }
  if (code === '7' || msg.toLowerCase().includes('network error')) {
    return Object.assign(
      new Error('Network error while contacting Google. Check your internet connection and try again.'),
      { code: 'NETWORK_ERROR' }
    );
  }
  if (error?.statusCode === 502 || error?.statusCode === 503 || error?.statusCode === 504) {
    return Object.assign(
      new Error('HealthSync server is temporarily unavailable. Please try again in a moment.'),
      { code: error?.code || 'SERVICE_UNAVAILABLE', statusCode: error.statusCode }
    );
  }
  if (error?.statusCode === 500 || error?.status === 500) {
    return Object.assign(
      new Error(error?.message || 'Server error during Google authentication. Please try email login or try again later.'),
      { code: 'SERVER_ERROR', statusCode: 500 }
    );
  }
  if (error instanceof Error) {
    return error;
  }
  return Object.assign(
    new Error(msg || 'Google Sign-In failed. Please try again.'),
    {
      ...(error?.code ? { code: error.code } : {}),
      ...(typeof error?.statusCode === 'number' ? { statusCode: error.statusCode } : {}),
      ...(error?.requiresAccountLinking ? { requiresAccountLinking: true } : {}),
      ...(typeof error?.authoritativeGoogleEmail === 'boolean'
        ? { authoritativeGoogleEmail: error.authoritativeGoogleEmail }
        : {}),
      ...(error?.idToken ? { idToken: error.idToken } : {}),
      ...(error?.email ? { email: error.email } : {}),
    }
  );
};

const extractIdTokenFromObject = (res) => {
  if (!res) return null;
  if (typeof res.data?.idToken === 'string' && res.data.idToken.trim()) return res.data.idToken.trim();
  if (typeof res.idToken === 'string' && res.idToken.trim()) return res.idToken.trim();
  if (typeof res.user?.idToken === 'string' && res.user.idToken.trim()) return res.user.idToken.trim();
  return null;
};

const isSuccessfulResult = (res) => {
  if (!res) return false;
  if (res.type === 'cancelled' || res.type === 'cancel') return false;
  if (res.type === 'success') return true;
  if (extractIdTokenFromObject(res) !== null) return true;
  return false;
};

const decodeBase64 = (input) => {
  if (typeof input !== 'string') return '';
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let str = input.replace(/=+$/, '');
  let output = '';
  if (str.length % 4 === 1) return '';
  for (let bc = 0, bs = 0, buffer, i = 0; (buffer = str.charAt(i++)); ) {
    const idx = chars.indexOf(buffer);
    if (~idx) {
      bs = bc % 4 ? bs * 64 + idx : idx;
      if (bc++ % 4) output += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
    }
  }
  return output;
};

const decodeJwtPayload = (token) => {
  if (typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';
    const decodedStr = decodeBase64(base64);
    return decodedStr ? JSON.parse(decodedStr) : null;
  } catch {
    return null;
  }
};

const runGoogleSignInFlow = async (options = {}) => {
  const forceAccountChooser = options?.forceAccountChooser || false;
  const googleModule = getGoogleSignInModule();
  if (!googleModule?.GoogleSignin) {
    throw new Error(
      'Google Sign-In is not available in Expo Go. Please use email/OTP login in Expo Go or run the native Android build.'
    );
  }

  if (!isValidGoogleClientId(GOOGLE_WEB_CLIENT_ID)) {
    throw Object.assign(
      new Error('Google OAuth is misconfigured for this build. Please contact support or use email login.'),
      { code: 'INVALID_OAUTH_CONFIG' }
    );
  }

  if (!googleConfigured && !configureGoogleSignIn()) {
    throw Object.assign(
      new Error('Unable to initialize Google Sign-In configuration.'),
      { code: 'INVALID_OAUTH_CONFIG' }
    );
  }

  const { GoogleSignin, statusCodes } = googleModule;

  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }

    const chooserRequired = await shouldForceAccountChooser(forceAccountChooser);
    let signInResult = null;

    if (chooserRequired) {
      // Clear cached native account so switching accounts always prompts the chooser.
      await safeResetGoogleClientSession(googleModule);
      signInResult = await GoogleSignin.signIn();
    } else {
      let silentResult = null;
      try {
        silentResult = await GoogleSignin.signInSilently();
      } catch (silentError) {
        const mappedSilent = mapGoogleSdkError(silentError, statusCodes);
        if (mappedSilent.code === 'PLAY_SERVICES_NOT_AVAILABLE' || mappedSilent.code === 'DEVELOPER_ERROR') {
          throw mappedSilent;
        }
        silentResult = null;
      }

      if (isSuccessfulResult(silentResult) && extractIdTokenFromObject(silentResult)) {
        signInResult = silentResult;
      } else {
        if (silentResult && !extractIdTokenFromObject(silentResult)) {
          await safeResetGoogleClientSession(googleModule);
        }
        signInResult = await GoogleSignin.signIn();
      }
    }

    if (!isSuccessfulResult(signInResult)) {
      throw new Error('Sign in cancelled');
    }

    const idToken = extractIdTokenFromObject(signInResult);
    if (typeof idToken !== 'string' || !idToken.trim()) {
      await safeResetGoogleClientSession(googleModule);
      await markGoogleChooserRequired();
      throw new Error(
        'Google did not return an ID token. Please verify the OAuth client configuration and try again.'
      );
    }

    const jwtPayload = decodeJwtPayload(idToken) || {};
    const userObj = signInResult?.data?.user || signInResult?.user || null;

    const email = (userObj?.email || jwtPayload.email || '').trim().toLowerCase();
    const googleId = userObj?.id || jwtPayload.sub || undefined;
    const rawName = (
      userObj?.name ||
      jwtPayload.name ||
      (userObj?.givenName ? `${userObj.givenName} ${userObj.familyName || ''}`.trim() : '') ||
      'HealthSync Patient'
    ).trim();
    const firstName = userObj?.givenName || jwtPayload.given_name || (rawName ? rawName.split(' ')[0] : 'Patient');
    const lastName = userObj?.familyName || jwtPayload.family_name || (rawName && rawName.includes(' ') ? rawName.split(' ').slice(1).join(' ') : '');
    const avatar = userObj?.photo || jwtPayload.picture || undefined;

    const authPayload = {
      idToken,
      token: idToken,
      credential: idToken,
      googleId,
      sub: googleId,
      email,
      name: rawName,
      displayName: rawName,
      firstName,
      lastName,
      avatar,
      picture: avatar,
      role: options?.role || 'patient',
      userType: options?.role || 'patient',
      isEmailVerified: true,
      isVerified: true,
      emailVerified: true,
      status: 'active',
      accountStatus: 'active',
      user: userObj || { email, name: rawName, id: googleId },
      profile: userObj || { email, name: rawName, id: googleId },
    };

    let response;
    try {
      response = await apiClient.post('/auth/google-signin', authPayload);
    } catch (backendErr) {
      if (typeof __DEV__ !== 'undefined' && __DEV__) {
        console.warn('Google auth backend exchange failed:', {
          endpoint: '/auth/google-signin',
          statusCode: backendErr?.statusCode ?? backendErr?.status ?? 'UNKNOWN',
          code: backendErr?.code || 'ERR',
        });
      }
      if (backendErr?.statusCode === 404 || backendErr?.status === 404) {
        try {
          response = await apiClient.post('/auth/google', authPayload);
        } catch (fallbackErr) {
          if (typeof __DEV__ !== 'undefined' && __DEV__) {
            console.warn('Google auth fallback exchange failed:', {
              endpoint: '/auth/google',
              statusCode: fallbackErr?.statusCode ?? fallbackErr?.status ?? 'UNKNOWN',
              code: fallbackErr?.code || 'ERR',
            });
          }
          await safeResetGoogleClientSession(googleModule);
          await markGoogleChooserRequired();
          throw fallbackErr;
        }
      } else {
        await safeResetGoogleClientSession(googleModule);
        await markGoogleChooserRequired();
        if (backendErr?.code === 'ACCOUNT_LINK_VERIFICATION_REQUIRED') {
          throw Object.assign({}, backendErr, { idToken, email });
        }
        throw backendErr;
      }
    }

    const resData = response?.data || response || {};
    const token = resData.token || resData.accessToken;
    const refreshToken = resData.refreshToken;
    const userData = resData.user || resData.data?.user;

    if (typeof token !== 'string' || !token || !userData || !(userData.id || userData._id)) {
      await safeResetGoogleClientSession(googleModule);
      await markGoogleChooserRequired();
      throw new Error('Backend returned an incomplete session response. Please try again.');
    }

    await clearGoogleChooserRequired();
    const isNewUser = Boolean(resData.isNewUser);
    const needsProfileCompletion =
      typeof resData.needsProfileCompletion === 'boolean'
        ? resData.needsProfileCompletion
        : isNewUser;

    return {
      token,
      refreshToken: refreshToken || null,
      user: userData,
      isNewUser,
      needsProfileCompletion,
    };
  } catch (error) {
    throw mapGoogleSdkError(error, statusCodes);
  }
};

export const signInWithGoogle = (options = {}) => {
  if (!inFlightGoogleSignIn) {
    inFlightGoogleSignIn = runGoogleSignInFlow(options).finally(() => {
      inFlightGoogleSignIn = null;
    });
  }
  return inFlightGoogleSignIn;
};

export const signOutFromSocialProviders = async () => {
  await markGoogleChooserRequired();
  const googleModule = getGoogleSignInModule();
  if (!googleModule?.GoogleSignin) {
    return true;
  }
  return safeResetGoogleClientSession(googleModule);
};

export const sendGoogleLinkOtp = async ({ idToken }) => {
  try {
    const response = await apiClient.post('/auth/google-link/send-otp', { idToken });
    return response?.data || { success: true };
  } catch (error) {
    throw mapGoogleSdkError(error, {});
  }
};

export const verifyGoogleLinkOtp = async ({ email, otp }) => {
  try {
    const response = await apiClient.post('/auth/google-link/verify-otp', { email, otp });
    return response?.data || {};
  } catch (error) {
    throw mapGoogleSdkError(error, {});
  }
};

export const linkGoogleAccount = async ({ idToken, password, proof }) => {
  try {
    const payload = {
      idToken,
      ...(typeof password === 'string' && password ? { password } : {}),
      ...(typeof proof === 'string' && proof ? { proof } : {}),
    };
    const response = await apiClient.post('/auth/google-link', payload);
    const resData = response?.data || response || {};
    const token = resData.token || resData.accessToken;
    const refreshToken = resData.refreshToken;
    const userData = resData.user || resData.data?.user;

    if (typeof token !== 'string' || !token || !userData || !(userData.id || userData._id)) {
      throw new Error('Backend returned an incomplete session response. Please try again.');
    }

    await clearGoogleChooserRequired();
    return {
      token,
      refreshToken: refreshToken || null,
      user: userData,
      linked: Boolean(resData.linked ?? true),
      isNewUser: false,
      needsProfileCompletion: Boolean(resData.needsProfileCompletion),
    };
  } catch (error) {
    throw mapGoogleSdkError(error, {});
  }
};

export default {
  signInWithGoogle,
  configureGoogleSignIn,
  signOutFromSocialProviders,
  markGoogleChooserRequired,
  sendGoogleLinkOtp,
  verifyGoogleLinkOtp,
  linkGoogleAccount,
};
