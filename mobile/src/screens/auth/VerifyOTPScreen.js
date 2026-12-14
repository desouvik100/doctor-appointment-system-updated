import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  OTPInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import authService from '../../services/api/authService';
import { useTheme } from '../../context/ThemeContext';

const VerifyOTPScreen = ({ navigation, route }) => {
  const email = route.params?.email || '';
  const [otpCode, setOtpCode] = useState('');
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [timer, setTimer] = useState(60);
  const { isDarkMode } = useTheme();

  useEffect(() => {
    const interval = setInterval(() => {
      setTimer((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleVerify = () => {
    if (otpCode.length !== 6) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }
    setError('');
    navigation.navigate('ResetPassword', { email, otp: otpCode });
  };

  const handleResend = async () => {
    setResending(true);
    setError('');
    try {
      await authService.requestPasswordReset(email);
      setTimer(60);
      setOtpCode('');
    } catch (err) {
      setError('Failed to resend verification code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Enter OTP"
        subtitle={`We've sent a 6-digit verification code to ${email}`}
      />

      <InlineError message={error} onDismiss={() => setError('')} />

      <View style={styles.form}>
        <OTPInput
          length={6}
          value={otpCode}
          onChangeText={(val) => {
            setOtpCode(val);
            if (error) setError('');
          }}
        />

        <PrimaryButton
          title="Verify OTP"
          onPress={handleVerify}
          style={{ marginTop: 12 }}
        />

        <View style={styles.resendRow}>
          {timer > 0 ? (
            <Text style={[styles.timerText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
              Resend code in <Text style={{ fontWeight: '700' }}>{timer}s</Text>
            </Text>
          ) : (
            <TouchableOpacity onPress={handleResend} disabled={resending} accessibilityRole="button">
              <Text style={styles.resendText}>
                {resending ? 'Sending...' : 'Resend verification code'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  resendRow: {
    alignItems: 'center',
    marginTop: 20,
  },
  timerText: {
    fontSize: 14,
  },
  resendText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default VerifyOTPScreen;
