import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PasswordInput,
  PrimaryButton,
  GoogleSignInButton,
  AuthDivider,
  InlineError,
} from '../../components/auth';
import authService from '../../services/api/authService';
import socialAuthService from '../../services/socialAuthService';
import NotificationService from '../../services/notifications/NotificationService';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';

const RegisterScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [generalError, setGeneralError] = useState('');
  const authBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const { login } = useUser();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const updateField = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: null }));
    }
    setGeneralError('');
  };

  const validateForm = () => {
    const newErrors = {};

    if (!formData.name.trim()) {
      newErrors.name = 'Full name is required';
    } else if (formData.name.trim().length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!formData.email.trim()) {
      newErrors.email = 'Email address is required';
    } else if (!emailRegex.test(formData.email.trim())) {
      newErrors.email = 'Please enter a valid email address';
    }

    const phoneRegex = /^[6-9]\d{9}$/;
    if (!formData.phone.trim()) {
      newErrors.phone = 'Phone number is required';
    } else if (!phoneRegex.test(formData.phone.trim())) {
      newErrors.phone = 'Please enter a valid 10-digit phone number';
    }

    if (!formData.password) {
      newErrors.password = 'Password is required';
    } else if (formData.password.length < 8) {
      newErrors.password = 'Password must be at least 8 characters';
    }

    if (!formData.confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your password';
    } else if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleRegister = async () => {
    if (authBusyRef.current || !validateForm()) {
      return;
    }

    authBusyRef.current = true;
    setLoading(true);
    setGeneralError('');
    try {
      await authService.sendRegistrationOTP(formData.email.trim().toLowerCase());
      if (!mountedRef.current) return;
      navigation.navigate('OTPVerification', {
        email: formData.email.trim().toLowerCase(),
        phone: formData.phone.trim(),
        name: formData.name.trim(),
        password: formData.password,
        isRegistration: true,
      });
    } catch (error) {
      if (!mountedRef.current) return;
      const message = error.response?.data?.message || error.message || 'Failed to send verification code. Please try again.';
      setGeneralError(message);
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleGoogleSignUp = async () => {
    if (authBusyRef.current) return;
    authBusyRef.current = true;
    setGoogleLoading(true);
    setGeneralError('');
    try {
      const { user, token, refreshToken, isNewUser, needsProfileCompletion } =
        await socialAuthService.signInWithGoogle({
          role: 'patient',
          forceAccountChooser: true,
        });
      const shouldCompleteProfile =
        Boolean(isNewUser) ||
        Boolean(needsProfileCompletion) ||
        !user?.phone ||
        !user?.termsAccepted ||
        !user?.privacyPolicyAccepted;
      await login({ ...user, needsProfileCompletion: shouldCompleteProfile }, token, refreshToken);
      const userId = user?.id || user?._id;
      if (userId) {
        NotificationService.registerDeviceAfterLogin(userId).catch(() => {});
      }
      if (!mountedRef.current) return;
      if (!shouldCompleteProfile) {
        navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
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
        setGeneralError(error?.message || 'Google sign-up is temporarily unavailable.');
      }
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setGoogleLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Create Account"
        subtitle="Sign up to access online consultations and medical records."
      />

      <InlineError message={generalError} onDismiss={() => setGeneralError('')} />

      <View style={styles.form}>
        <AuthTextInput
          label="Full Name"
          iconName="person-outline"
          placeholder="Enter your full name"
          value={formData.name}
          onChangeText={(val) => updateField('name', val)}
          error={errors.name}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
        />

        <AuthTextInput
          label="Email address"
          iconName="mail-outline"
          placeholder="Enter your email address"
          value={formData.email}
          onChangeText={(val) => updateField('email', val)}
          error={errors.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />

        <AuthTextInput
          label="Phone Number"
          iconName="call-outline"
          placeholder="Enter 10-digit phone number"
          value={formData.phone}
          onChangeText={(val) => updateField('phone', val)}
          error={errors.phone}
          keyboardType="phone-pad"
          maxLength={10}
          autoComplete="tel"
          textContentType="telephoneNumber"
        />

        <PasswordInput
          label="Password"
          placeholder="Create a password (min. 8 chars)"
          value={formData.password}
          onChangeText={(val) => updateField('password', val)}
          error={errors.password}
          autoComplete="password-new"
          textContentType="newPassword"
        />

        <PasswordInput
          label="Confirm Password"
          placeholder="Confirm your password"
          value={formData.confirmPassword}
          onChangeText={(val) => updateField('confirmPassword', val)}
          error={errors.confirmPassword}
          autoComplete="password-new"
          textContentType="newPassword"
        />

        <View style={styles.termsContainer}>
          <Text style={[styles.termsText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            By creating an account, you agree to our{' '}
            <Text style={styles.termsLink}>Terms of Service</Text> and{' '}
            <Text style={styles.termsLink}>Privacy Policy</Text>.
          </Text>
        </View>

        <PrimaryButton
          title="Create Account"
          onPress={handleRegister}
          loading={loading}
          disabled={googleLoading}
        />

        <AuthDivider text="or sign up with" />

        <GoogleSignInButton
          title="Sign up with Google"
          onPress={handleGoogleSignUp}
          loading={googleLoading}
          disabled={loading}
        />

        <View style={styles.footerRow}>
          <Text style={[styles.footerText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Already have an account?{' '}
          </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Login')} accessibilityRole="button">
            <Text style={styles.linkText}>Sign In</Text>
          </TouchableOpacity>
        </View>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  termsContainer: {
    marginVertical: 12,
  },
  termsText: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  termsLink: {
    color: '#00796B',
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
});

export default RegisterScreen;
