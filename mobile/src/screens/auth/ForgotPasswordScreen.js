import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import authService from '../../services/api/authService';
import { useTheme } from '../../context/ThemeContext';

const ForgotPasswordScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const validateEmail = () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) {
      setError('Email address is required');
      return false;
    }
    if (!emailRegex.test(email.trim())) {
      setError('Please enter a valid email address');
      return false;
    }
    setError('');
    return true;
  };

  const handleSubmit = async () => {
    if (!validateEmail()) return;

    setLoading(true);
    try {
      await authService.requestPasswordReset(email.trim().toLowerCase());
      navigation.navigate('VerifyOTP', { email: email.trim().toLowerCase() });
    } catch (err) {
      const message =
        err.response?.data?.message ||
        err.message ||
        'Failed to send password verification code. Please try again.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Forgot Password?"
        subtitle="Enter the email address registered with your account and we will send you a 6-digit verification code."
      />

      <InlineError message={error} onDismiss={() => setError('')} />

      <View style={styles.form}>
        <AuthTextInput
          label="Email address"
          iconName="mail-outline"
          placeholder="Enter registered email address"
          value={email}
          onChangeText={(val) => {
            setEmail(val);
            if (error) setError('');
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />

        <PrimaryButton
          title="Send Verification Code"
          onPress={handleSubmit}
          loading={loading}
          style={{ marginTop: 8 }}
        />

        <TouchableOpacity
          style={styles.backToLoginBtn}
          onPress={() => navigation.navigate('Login')}
          accessibilityRole="button"
        >
          <Text style={[styles.backToLoginText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Remember password? <Text style={styles.linkText}>Sign In</Text>
          </Text>
        </TouchableOpacity>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  backToLoginBtn: {
    alignItems: 'center',
    marginTop: 24,
    paddingVertical: 12,
  },
  backToLoginText: {
    fontSize: 14,
  },
  linkText: {
    color: '#00796B',
    fontWeight: '700',
  },
});

export default ForgotPasswordScreen;
