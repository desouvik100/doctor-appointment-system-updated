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
    return Object.assign(
      new Error('Google OAuth configuration mismatch (DEVELOPER_ERROR). Verify package name and Android SHA-1/SHA-256 certificates.'),
      { code: 'DEVELOPER_ERROR' }
    );
  }
  if (code === '7' || msg.toLowerCase().includes('network error')) {
    return Object.assign(
      new Error('Network error while contacting Google. Check your internet connection and try again.'),
      { code: 'NETWORK_ERROR' }
    );
  }
  if (error?.statusCode === 0 || error?.code === 'NETWORK_ERROR' || error?.code === 'ECONNABORTED') {
    return Object.assign(
      new Error('Could not reach HealthSync server. Check your internet connection and try again.'),
      { code: 'BACKEND_NETWORK_ERROR', statusCode: 0 }
    );
  }
  return error instanceof Error
    ? error
    : new Error(msg || 'Google Sign-In failed. Please try again.');
};

const runGoogleSignInFlow = async ({ forceAccountChooser = false } = {}) => {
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

      if (silentResult?.type === 'success' && silentResult?.data?.idToken) {
        signInResult = silentResult;
      } else {
        if (silentResult?.type === 'success' && !silentResult?.data?.idToken) {
          await safeResetGoogleClientSession(googleModule);
        }
        signInResult = await GoogleSignin.signIn();
      }
    }

    if (signInResult?.type !== 'success') {
      throw new Error('Sign in cancelled');
    }

    const idToken = signInResult?.data?.idToken;
    if (typeof idToken !== 'string' || !idToken.trim()) {
      await safeResetGoogleClientSession(googleModule);
      await markGoogleChooserRequired();
      throw new Error(
        'Google did not return an ID token. Please verify the OAuth client configuration and try again.'
      );
    }

    let response;
    try {
      response = await apiClient.post('/auth/google-signin', { idToken });
    } catch (backendErr) {
      // Do not leave Google SDK signed into an account whose backend exchange failed.
      await safeResetGoogleClientSession(googleModule);
      await markGoogleChooserRequired();
      throw backendErr;
    }

    const { token, refreshToken, user: userData, isNewUser } = response?.data || {};
    if (typeof token !== 'string' || !token || !userData || !(userData.id || userData._id)) {
      await safeResetGoogleClientSession(googleModule);
      await markGoogleChooserRequired();
      throw new Error('Backend returned an incomplete session response. Please try again.');
    }

    await clearGoogleChooserRequired();
    return {
      token,
      refreshToken: refreshToken || null,
      user: userData,
      isNewUser: Boolean(isNewUser),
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

export default {
  signInWithGoogle,
  configureGoogleSignIn,
  signOutFromSocialProviders,
  markGoogleChooserRequired,
};
