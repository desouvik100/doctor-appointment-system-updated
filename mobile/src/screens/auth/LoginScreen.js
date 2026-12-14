import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PasswordInput,
  PrimaryButton,
  GoogleSignInButton,
  BiometricButton,
  AuthDivider,
  InlineError,
} from '../../components/auth';
import LoginSuccessAnimation from '../../components/common/LoginSuccessAnimation';
import authService from '../../services/api/authService';
import { useUser } from '../../context/UserContext';
import biometricService from '../../services/biometricService';
import socialAuthService from '../../services/socialAuthService';
import NotificationService from '../../services/notifications/NotificationService';
import { useTheme } from '../../context/ThemeContext';

const LoginScreen = ({ navigation }) => {
  const { colors, isDarkMode } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricType, setBiometricType] = useState(null);
  const [hasStoredCredentials, setHasStoredCredentials] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [showSuccessAnimation, setShowSuccessAnimation] = useState(false);
  const [loggedInUser, setLoggedInUser] = useState(null);
  const [isEmailLogin, setIsEmailLogin] = useState(false);
  const authBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const { login } = useUser();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    biometricService.isBiometricAvailable().then(({ available, biometryName }) => {
      if (!mountedRef.current) return;
      setBiometricAvailable(available);
      setBiometricType(biometryName);
      if (available) {
        biometricService.hasStoredCredentials().then((hasCreds) => {
          if (mountedRef.current) setHasStoredCredentials(hasCreds);
        });
      }
    });
  }, []);

  const clearError = () => setErrorMsg('');

  const handleLogin = async () => {
    if (authBusyRef.current) return;
    clearError();
    if (!email.trim() || !password) {
      setErrorMsg('Please enter your email address and password.');
      return;
    }
    authBusyRef.current = true;
    setLoading(true);
    try {
      const { user, token, refreshToken } = await authService.login({
        email: email.trim().toLowerCase(),
        password,
      });
      await login(user, token, refreshToken);
      const userId = user?.id || user?._id;
      if (userId) NotificationService.registerDeviceAfterLogin(userId).catch(() => {});
      if (!mountedRef.current) return;
      setLoggedInUser(user);
      setIsEmailLogin(true);
      setShowSuccessAnimation(true);
    } catch (error) {
      if (!mountedRef.current) return;
      let msg = 'Your email or password is incorrect.';
      if (error.statusCode === 0 || error.code === 'ERR_NETWORK' || error.code === 'NETWORK_ERROR') {
        msg = 'Unable to connect. Check your internet connection.';
      } else if (error.message && !error.message.includes('401')) {
        msg = error.message;
      }
      setErrorMsg(msg);
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const pendingNextRouteRef = useRef('Main');

  const handleAnimationComplete = () => {
    setShowSuccessAnimation(false);
    if (isEmailLogin && biometricAvailable && !hasStoredCredentials && email && password) {
      biometricService.enableBiometricLogin(email.trim().toLowerCase(), password).catch(() => {});
    }
    const nextRoute = pendingNextRouteRef.current || 'Main';
    pendingNextRouteRef.current = 'Main';
    navigation.reset({ index: 0, routes: [{ name: nextRoute }] });
    setIsEmailLogin(false);
  };

  const handleBiometricLogin = async () => {
    if (authBusyRef.current) return;
    authBusyRef.current = true;
    setLoading(true);
    clearError();
    try {
      const credentials = await biometricService.biometricLogin();
      const { user, token, refreshToken } = await authService.login({
        email: credentials.email,
        password: credentials.password,
      });
      await login(user, token, refreshToken);
      const userId = user?.id || user?._id;
      if (userId) NotificationService.registerDeviceAfterLogin(userId).catch(() => {});
      if (!mountedRef.current) return;
      pendingNextRouteRef.current = 'Main';
      setLoggedInUser(user);
      setShowSuccessAnimation(true);
    } catch {
      if (mountedRef.current) {
        setErrorMsg('Biometric authentication failed. Please sign in with your password.');
      }
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (authBusyRef.current) return;
    authBusyRef.current = true;
    setGoogleLoading(true);
    clearError();
    try {
      const { user, token, refreshToken, isNewUser, needsProfileCompletion } =
        await socialAuthService.signInWithGoogle({ role: 'patient' });
      const shouldCompleteProfile =
        Boolean(isNewUser) ||
        Boolean(needsProfileCompletion) ||
        !user?.phone ||
        !user?.termsAccepted ||
        !user?.privacyPolicyAccepted;
      await login({ ...user, needsProfileCompletion: shouldCompleteProfile }, token, refreshToken);
      const userId = user?.id || user?._id;
      if (userId) NotificationService.registerDeviceAfterLogin(userId).catch(() => {});
      if (!mountedRef.current) return;
      if (!shouldCompleteProfile) {
        pendingNextRouteRef.current = 'Main';
        setLoggedInUser(user);
        setShowSuccessAnimation(true);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      if (error?.code === 'ACCOUNT_LINK_VERIFICATION_REQUIRED') {
        navigation.navigate('LinkGoogleAccount', {
          idToken: error.idToken,
          email: error.email,
          authoritativeGoogleEmail: error.authoritativeGoogleEmail,
        });
        return;
      }
      if (error?.code !== 'SIGN_IN_CANCELLED' && error?.message !== 'Sign in cancelled') {
        setErrorMsg(error?.message || 'Google sign-in is temporarily unavailable. Please try again.');
      }
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setGoogleLoading(false);
    }
  };

  return (
    <AuthLayout>
      <LoginSuccessAnimation
        visible={showSuccessAnimation}
        userName={loggedInUser?.name || 'User'}
        onAnimationComplete={handleAnimationComplete}
      />

      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Welcome back"
        subtitle="Sign in to manage your health, appointments and records."
      />

      <InlineError message={errorMsg} onDismiss={clearError} />

      <View style={styles.form}>
        <AuthTextInput
          label="Email address"
          iconName="mail-outline"
          placeholder="Enter your email address"
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            clearError();
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />

        <PasswordInput
          label="Password"
          placeholder="Enter your password"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            clearError();
          }}
        />

        <TouchableOpacity
          style={styles.forgotBtn}
          onPress={() => navigation.navigate('ForgotPassword')}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
        >
          <Text style={styles.forgotText}>Forgot password?</Text>
        </TouchableOpacity>

        <PrimaryButton
          title="Sign in"
          onPress={handleLogin}
          loading={loading}
          disabled={googleLoading}
        />

        {biometricAvailable && hasStoredCredentials && (
          <BiometricButton
            biometricType={biometricType}
            onPress={handleBiometricLogin}
            disabled={loading || googleLoading}
          />
        )}

        <AuthDivider />

        <GoogleSignInButton
          onPress={handleGoogleSignIn}
          loading={googleLoading}
          disabled={loading}
        />

        <View style={styles.footerRow}>
          <Text style={[styles.footerText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            New to HealthSync?{' '}
          </Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('Register')}
            accessibilityRole="button"
          >
            <Text style={styles.linkText}>Create an account</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.legalRow}>
          <Text style={[styles.legalText, { color: isDarkMode ? '#64748B' : '#94A3B8' }]}>
            Protected under secure healthcare privacy standards.
          </Text>
        </View>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: 20,
    marginTop: 2,
  },
  forgotText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  footerText: {
    fontSize: 14,
  },
  linkText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '700',
  },
  legalRow: {
    alignItems: 'center',
    marginTop: 20,
  },
  legalText: {
    fontSize: 12,
    textAlign: 'center',
  },
});

export default LoginScreen;
