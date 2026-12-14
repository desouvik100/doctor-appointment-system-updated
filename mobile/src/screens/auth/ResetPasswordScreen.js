import React, { useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  PasswordInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import authService from '../../services/api/authService';
import { useTheme } from '../../context/ThemeContext';

const ResetPasswordScreen = ({ navigation, route }) => {
  const { email, otp } = route.params || {};
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const { isDarkMode } = useTheme();

  const validatePassword = () => {
    const newErrors = {};

    if (!newPassword) {
      newErrors.newPassword = 'Password is required';
    } else if (newPassword.length < 8) {
      newErrors.newPassword = 'Password must be at least 8 characters';
    } else if (!/(?=.*[a-z])(?=.*[A-Z])(?=.*\d)/.test(newPassword)) {
      newErrors.newPassword = 'Must contain uppercase, lowercase, and a number';
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Please confirm your new password';
    } else if (newPassword !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleResetPassword = async () => {
    if (!validatePassword()) return;

    setLoading(true);
    setGeneralError('');
    try {
      await authService.resetPassword(email, otp, newPassword);
      Alert.alert(
        'Success',
        'Your password has been reset successfully!',
        [
          {
            text: 'Sign In',
            onPress: () => navigation.navigate('Login'),
          },
        ]
      );
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Failed to reset password. Please try again.';
      setGeneralError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Create New Password"
        subtitle="Your new password must be at least 8 characters and contain uppercase, lowercase, and numbers."
      />

      <InlineError message={generalError} onDismiss={() => setGeneralError('')} />

      <View style={styles.form}>
        <PasswordInput
          label="New Password"
          placeholder="Enter new password"
          value={newPassword}
          onChangeText={(val) => {
            setNewPassword(val);
            if (errors.newPassword) setErrors({ ...errors, newPassword: '' });
            setGeneralError('');
          }}
          error={errors.newPassword}
          autoComplete="password-new"
          textContentType="newPassword"
        />

        <PasswordInput
          label="Confirm New Password"
          placeholder="Confirm new password"
          value={confirmPassword}
          onChangeText={(val) => {
            setConfirmPassword(val);
            if (errors.confirmPassword) setErrors({ ...errors, confirmPassword: '' });
            setGeneralError('');
          }}
          error={errors.confirmPassword}
          autoComplete="password-new"
          textContentType="newPassword"
        />

        <View style={styles.requirementsCard}>
          <Text style={[styles.reqTitle, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
            Password requirements:
          </Text>
          <Text style={[styles.reqItem, newPassword.length >= 8 && styles.reqMet]}>
            {newPassword.length >= 8 ? '✓' : '•'} At least 8 characters
          </Text>
          <Text style={[styles.reqItem, /[A-Z]/.test(newPassword) && styles.reqMet]}>
            {/[A-Z]/.test(newPassword) ? '✓' : '•'} At least one uppercase letter
          </Text>
          <Text style={[styles.reqItem, /[a-z]/.test(newPassword) && styles.reqMet]}>
            {/[a-z]/.test(newPassword) ? '✓' : '•'} At least one lowercase letter
          </Text>
          <Text style={[styles.reqItem, /\d/.test(newPassword) && styles.reqMet]}>
            {/\d/.test(newPassword) ? '✓' : '•'} At least one number
          </Text>
        </View>

        <PrimaryButton
          title="Save New Password"
          onPress={handleResetPassword}
          loading={loading}
          style={{ marginTop: 12 }}
        />
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  requirementsCard: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 121, 107, 0.05)',
    marginVertical: 12,
  },
  reqTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  reqItem: {
    fontSize: 12,
    color: '#64748B',
    marginBottom: 2,
  },
  reqMet: {
    color: '#00796B',
    fontWeight: '600',
  },
});

export default ResetPasswordScreen;
