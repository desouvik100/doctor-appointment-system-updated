import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, { saveAuthToken, saveRefreshToken } from './api/apiClient';
import { GOOGLE_WEB_CLIENT_ID } from '../config/env';
import { isExpoGo } from '../utils/runtimeEnv';

const USER_KEY = 'userData';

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

export const signInWithGoogle = async () => {
  const googleModule = getGoogleSignInModule();
  if (!googleModule?.GoogleSignin) {
    throw new Error(
      'Google Sign-In is not available in Expo Go. Please use email/OTP login in Expo Go or run the native Android build.'
    );
  }

  const { GoogleSignin, statusCodes } = googleModule;

  try {
    console.log('🔵 Starting Google Sign-In...');
    if (Platform.OS === 'android') {
      console.log('🔵 Checking Play Services...');
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      console.log('✅ Play Services available');
    }

    let previousSession = null;
    try {
      previousSession = await GoogleSignin.signInSilently();
    } catch {
      previousSession = null;
    }

    const signInResult =
      previousSession?.type === 'success' && previousSession?.data?.idToken
        ? previousSession
        : await GoogleSignin.signIn();

    if (signInResult?.type !== 'success') {
      throw new Error('Sign in cancelled');
    }

    const { user, idToken } = signInResult.data || {};
    if (!idToken) {
      throw new Error(
        'Google did not return an ID token. Check the Android OAuth client configuration.'
      );
    }
    console.log('✅ Google Sign-In successful:', user?.email);

    const response = await apiClient.post('/auth/google-signin', { idToken });

    const { token, refreshToken, user: userData } = response.data;
    await saveAuthToken(token);
    if (refreshToken) {
      await saveRefreshToken(refreshToken);
    }
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(userData));

    return { token, user: userData, isNewUser: response.data.isNewUser };
  } catch (error) {
    console.error('Google sign-in failed', error.code || error.name);
    console.error('Error code:', error.code);
    console.error('Error message:', error.message);

    if (error.code) {
      switch (error.code) {
        case statusCodes?.SIGN_IN_CANCELLED:
          throw new Error('Sign in cancelled');
        case statusCodes?.IN_PROGRESS:
          throw new Error('Sign in already in progress');
        case statusCodes?.PLAY_SERVICES_NOT_AVAILABLE:
          throw new Error('Google Play Services not available');
        case '10':
        case 10:
          throw new Error(
            'DEVELOPER_ERROR: Check SHA-1 fingerprint and package name in Google Cloud Console'
          );
        default:
          throw new Error(error.message || 'Google Sign-In failed');
      }
    }

    throw error;
  }
};

export const configureGoogleSignIn = () => {
  if (isExpoGo()) {
    console.log('ℹ️ Skipping native Google Sign-In config in Expo Go');
    return;
  }

  const googleModule = getGoogleSignInModule();
  if (!googleModule?.GoogleSignin) {
    return;
  }

  try {
    console.log('🔧 Configuring Google Sign-In with Web Client ID:', GOOGLE_WEB_CLIENT_ID);

    googleModule.GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      scopes: ['email', 'profile'],
      offlineAccess: false,
    });

    console.log('✅ Google Sign-In configured successfully');
  } catch (error) {
    console.warn('Google Sign-In not available:', error.message);
  }
};

export const signOutFromSocialProviders = async () => {
  const googleModule = getGoogleSignInModule();
  if (googleModule?.GoogleSignin) {
    try {
      if (googleModule.GoogleSignin.hasPreviousSignIn?.()) {
        await googleModule.GoogleSignin.signOut();
      }
    } catch {
      // Ignore Google sign-out errors
    }
  }


};

export default {
  signInWithGoogle,
  configureGoogleSignIn,
  signOutFromSocialProviders,
};
