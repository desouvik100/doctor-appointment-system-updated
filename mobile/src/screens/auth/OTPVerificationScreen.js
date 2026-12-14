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
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';

const OTP_LENGTH = 6;
const RESEND_TIMEOUT = 30;

const OTPVerificationScreen = ({ navigation, route }) => {
  const { phone, email, name, password, isRegistration } = route.params || {};
  const [otpValue, setOtpValue] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendTimer, setResendTimer] = useState(RESEND_TIMEOUT);
  const [canResend, setCanResend] = useState(false);
  const [error, setError] = useState('');

  const { login } = useUser();
  const { isDarkMode } = useTheme();

  useEffect(() => {
    startResendTimer();
  }, []);

  const startResendTimer = () => {
    setCanResend(false);
    setResendTimer(RESEND_TIMEOUT);

    const interval = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setCanResend(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleVerify = async () => {
    if (otpValue.length !== OTP_LENGTH) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      if (isRegistration) {
        const { proof } = await authService.verifyRegistrationOTP(email, otpValue);
        const response = await authService.register({
          name,
          email,
          phone,
          password,
          proof,
        });

        if (response.user && response.token) {
          await login(response.user, response.token, response.refreshToken);
          navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
        }
      } else {
        const { user, token, refreshToken } = await authService.verifyOTP(phone, otpValue);
        if (user && token) {
          await login(user, token, refreshToken);
          navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
        } else {
          navigation.navigate('Login');
        }
      }
    } catch (err) {
      const message = err.response?.data?.message || err.message || 'Invalid verification code. Please try again.';
      setError(message);
      setOtpValue('');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!canResend) return;

    setError('');
    try {
      if (isRegistration) {
        await authService.sendRegistrationOTP(email);
      } else {
        await authService.sendOTP(phone);
      }
      startResendTimer();
    } catch (err) {
      setError('Failed to resend verification code. Please try again.');
    }
  };

  const maskedContact = isRegistration
    ? email ? `${email.slice(0, 3)}***@${email.split('@')[1]}` : 'your email'
    : phone ? `******${phone.slice(-4)}` : 'your phone';

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title={isRegistration ? 'Verify Email' : 'Verify Phone'}
        subtitle={`Enter the 6-digit code sent to ${maskedContact}`}
      />

      <InlineError message={error} onDismiss={() => setError('')} />

      <View style={styles.form}>
        <OTPInput
          length={OTP_LENGTH}
          value={otpValue}
          onChangeText={(val) => {
            setOtpValue(val);
            if (error) setError('');
          }}
          disabled={loading}
        />

        <PrimaryButton
          title="Verify"
          onPress={handleVerify}
          loading={loading}
          disabled={otpValue.length !== OTP_LENGTH}
          style={{ marginTop: 12 }}
        />

        <View style={styles.resendRow}>
          {canResend ? (
            <TouchableOpacity onPress={handleResend} accessibilityRole="button">
              <Text style={styles.resendLink}>Resend verification code</Text>
            </TouchableOpacity>
          ) : (
            <Text style={[styles.timerText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
              Resend code in <Text style={{ fontWeight: '700', color: '#00796B' }}>{resendTimer}s</Text>
            </Text>
          )}
        </View>

        <TouchableOpacity
          style={styles.changeContactBtn}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
        >
          <Text style={[styles.changeContactText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            {isRegistration ? 'Change email address' : 'Change phone number'}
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
  resendRow: {
    alignItems: 'center',
    marginTop: 20,
  },
  timerText: {
    fontSize: 14,
  },
  resendLink: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '700',
  },
  changeContactBtn: {
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 10,
  },
  changeContactText: {
    fontSize: 14,
    fontWeight: '500',
  },
});

export default OTPVerificationScreen;
