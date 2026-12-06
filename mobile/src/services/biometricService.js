import * as LocalAuthentication from 'expo-local-authentication';
import * as Keychain from './secureStorage';

const BIOMETRIC_CREDENTIALS_KEY = 'biometric_credentials';

class BiometricService {
  async isBiometricAvailable() {
    try {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      const available = hasHardware && isEnrolled;

      let biometryType = null;
      let biometryName = 'Biometrics';

      if (hasHardware) {
        const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
        const { AuthenticationType } = LocalAuthentication;
        if (types.includes(AuthenticationType.FACIAL_RECOGNITION)) {
          biometryType = 'FaceID';
          biometryName = 'Face ID';
        } else if (types.includes(AuthenticationType.FINGERPRINT)) {
          biometryType = 'Biometrics';
          biometryName = 'Fingerprint';
        } else if (types.includes(AuthenticationType.IRIS)) {
          biometryType = 'Iris';
          biometryName = 'Iris';
        }
      }

      return {
        available,
        biometryType,
        biometryName,
      };
    } catch (error) {
      console.log('Biometric check error:', error);
      return {
        available: false,
        biometryType: null,
        biometryName: null,
      };
    }
  }

  async hasStoredCredentials() {
    try {
      const credentials = await Keychain.getGenericPassword({
        service: BIOMETRIC_CREDENTIALS_KEY,
      });
      return !!(credentials && credentials.username && credentials.password);
    } catch {
      return false;
    }
  }

  async enableBiometricLogin(email, password) {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Confirm your identity',
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });

      if (!result.success) {
        throw new Error('Biometric authentication failed');
      }

      await Keychain.setGenericPassword(email, password, {
        service: BIOMETRIC_CREDENTIALS_KEY,
      });

      return true;
    } catch (error) {
      console.error('Enable biometric error:', error);
      throw error;
    }
  }

  async disableBiometricLogin() {
    try {
      await Keychain.resetGenericPassword({
        service: BIOMETRIC_CREDENTIALS_KEY,
      });
      return true;
    } catch (error) {
      console.error('Disable biometric error:', error);
      return false;
    }
  }

  async biometricLogin() {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Sign in with biometrics',
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });

      if (!result.success) {
        throw new Error('Biometric authentication failed');
      }

      const credentials = await Keychain.getGenericPassword({
        service: BIOMETRIC_CREDENTIALS_KEY,
      });

      if (!credentials) {
        throw new Error('No stored credentials found');
      }

      return {
        email: credentials.username,
        password: credentials.password,
      };
    } catch (error) {
      console.error('Biometric login error:', error);
      throw error;
    }
  }

  async authenticate(promptMessage = 'Verify your identity') {
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Cancel',
        disableDeviceFallback: false,
      });
      return !!result.success;
    } catch (error) {
      console.error('Biometric auth error:', error);
      return false;
    }
  }
}

export default new BiometricService();
