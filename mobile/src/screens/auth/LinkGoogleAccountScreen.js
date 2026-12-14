import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AuthLayout,
  AuthHeader,
  PasswordInput,
  OTPInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import socialAuthService from '../../services/socialAuthService';
import NotificationService from '../../services/notifications/NotificationService';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';

const OTP_LENGTH = 6;
const RESEND_SECONDS = 30;

const LinkGoogleAccountScreen = ({ navigation, route }) => {
  const {
    idToken: initialIdToken,
    email = '',
    authoritativeGoogleEmail = true,
  } = route.params || {};

  const { login } = useUser();
  const { colors, isDarkMode } = useTheme();

  const [idToken, setIdToken] = useState(initialIdToken || '');
  const [mode, setMode] = useState('password'); // 'password' | 'otp'
  const [password, setPassword] = useState('');
  const [otpValue, setOtpValue] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [linking, setLinking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [tokenExpired, setTokenExpired] = useState(!initialIdToken);

  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const timerRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const startResendCountdown = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setResendTimer(RESEND_SECONDS);
    timerRef.current = setInterval(() => {
      setResendTimer((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          timerRef.current = null;
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const completeLinkSession = async (result) => {
    const { user, token, refreshToken, needsProfileCompletion } = result;
    const shouldCompleteProfile =
      Boolean(needsProfileCompletion) && (!user?.phone || !user?.termsAccepted || !user?.privacyPolicyAccepted);
    await login({ ...user, needsProfileCompletion: shouldCompleteProfile }, token, refreshToken);
    const userId = user?.id || user?._id;
    if (userId) {
      NotificationService.registerDeviceAfterLogin(userId).catch(() => {});
    }
    if (!mountedRef.current) return;
    if (!shouldCompleteProfile) {
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    }
  };

  const handlePasswordLink = async () => {
    if (busyRef.current) return;
    setErrorMsg('');
    setInfoMsg('');

    if (!idToken) {
      setTokenExpired(true);
      setErrorMsg('Your Google verification expired. Tap Retry Google Verification below.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your current HealthSync password.');
      return;
    }

    busyRef.current = true;
    setLinking(true);
    try {
      const result = await socialAuthService.linkGoogleAccount({ idToken, password });
      await completeLinkSession(result);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error?.statusCode === 401 && !error?.code) {
        setTokenExpired(true);
      }
      setErrorMsg(error?.message || 'Unable to verify password and link Google account.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setLinking(false);
    }
  };

  const handleSendOtp = async () => {
    if (busyRef.current || resendTimer > 0) return;
    setErrorMsg('');
    setInfoMsg('');

    if (!idToken) {
      setTokenExpired(true);
      setErrorMsg('Your Google verification expired. Tap Retry Google Verification below.');
      return;
    }

    busyRef.current = true;
    setSendingOtp(true);
    try {
      await socialAuthService.sendGoogleLinkOtp({ idToken });
      if (!mountedRef.current) return;
      setOtpSent(true);
      setOtpValue('');
      setInfoMsg(`Verification code sent to ${email || 'your email address'}.`);
      startResendCountdown();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error?.statusCode === 401 && !error?.code) {
        setTokenExpired(true);
      }
      setErrorMsg(error?.message || 'Unable to send verification code. Please try again.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setSendingOtp(false);
    }
  };

  const handleOtpLink = async () => {
    if (busyRef.current) return;
    setErrorMsg('');
    setInfoMsg('');

    if (!idToken) {
      setTokenExpired(true);
      setErrorMsg('Your Google verification expired. Tap Retry Google Verification below.');
      return;
    }
    if (otpValue.length !== OTP_LENGTH) {
      setErrorMsg('Please enter the complete 6-digit verification code.');
      return;
    }

    busyRef.current = true;
    setLinking(true);
    try {
      const verification = await socialAuthService.verifyGoogleLinkOtp({ email, otp: otpValue });
      if (!verification?.proof) {
        throw new Error('Verification proof missing. Please request a new code.');
      }
      const result = await socialAuthService.linkGoogleAccount({
        idToken,
        proof: verification.proof,
      });
      await completeLinkSession(result);
    } catch (error) {
      if (!mountedRef.current) return;
      setOtpValue('');
      setErrorMsg(error?.message || 'Invalid verification code. Please try again.');
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setLinking(false);
    }
  };

  const handleRetryGoogleVerification = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setLinking(true);
    setErrorMsg('');
    setInfoMsg('');
    try {
      const res = await socialAuthService.signInWithGoogle({
        role: 'patient',
        forceAccountChooser: true,
      });
      // If user picked an account that doesn't need linking, sign them in directly
      await completeLinkSession(res);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error?.code === 'ACCOUNT_LINK_VERIFICATION_REQUIRED' && error?.idToken) {
        setIdToken(error.idToken);
        setTokenExpired(false);
        setInfoMsg('Google verification refreshed. Complete ownership verification below.');
      } else if (error?.code !== 'SIGN_IN_CANCELLED' && error?.message !== 'Sign in cancelled') {
        setErrorMsg(error?.message || 'Google verification failed. Please try again.');
      }
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setLinking(false);
    }
  };

  const isBusy = linking || sendingOtp;

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Link Google Account"
        subtitle={
          authoritativeGoogleEmail
            ? 'An existing HealthSync account matches this email. Verify ownership to link Google Sign-In.'
            : 'This email uses a third-party domain. Verify your existing HealthSync password or email code to link Google.'
        }
        badge="SECURITY CHECK"
      />

      <InlineError message={errorMsg} onDismiss={() => setErrorMsg('')} />

      {infoMsg ? (
        <View style={styles.infoBanner}>
          <Ionicons name="checkmark-circle" size={18} color="#00796B" style={{ marginRight: 8 }} />
          <Text style={styles.infoText}>{infoMsg}</Text>
        </View>
      ) : null}

      <View
        style={[
          styles.emailCard,
          {
            backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : '#E2E8F0',
          },
        ]}
      >
        <Ionicons name="mail-outline" size={20} color="#00796B" />
        <View style={{ flex: 1 }}>
          <Text style={[styles.emailLabel, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Existing HealthSync Account
          </Text>
          <Text style={[styles.emailValue, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]} numberOfLines={1}>
            {email || 'Registered Patient Email'}
          </Text>
        </View>
      </View>

      <View style={styles.tabRow}>
        {[
          { key: 'password', label: 'Use Password' },
          { key: 'otp', label: 'Use Email Code' },
        ].map((tab) => {
          const active = mode === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[
                styles.tabBtn,
                {
                  backgroundColor: active
                    ? '#00796B'
                    : isDarkMode
                    ? colors.surface
                    : '#FFFFFF',
                  borderColor: active
                    ? '#00796B'
                    : isDarkMode
                    ? 'rgba(255,255,255,0.12)'
                    : '#E2E8F0',
                },
              ]}
              onPress={() => {
                setMode(tab.key);
                setErrorMsg('');
              }}
              disabled={isBusy}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.tabText,
                  { color: active ? '#FFFFFF' : isDarkMode ? '#E2E8F0' : '#102A2A' },
                ]}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {mode === 'password' ? (
        <View style={styles.section}>
          <PasswordInput
            label="Current HealthSync Password"
            placeholder="Enter your existing password"
            value={password}
            onChangeText={(val) => {
              setPassword(val);
              if (errorMsg) setErrorMsg('');
            }}
            disabled={isBusy}
          />

          <PrimaryButton
            title="Verify & Link Google"
            onPress={handlePasswordLink}
            loading={linking}
            disabled={isBusy || !password}
          />
        </View>
      ) : (
        <View style={styles.section}>
          {!otpSent ? (
            <PrimaryButton
              title="Send Verification Code"
              onPress={handleSendOtp}
              loading={sendingOtp}
              disabled={isBusy}
            />
          ) : (
            <>
              <OTPInput
                length={OTP_LENGTH}
                value={otpValue}
                onChangeText={(val) => {
                  setOtpValue(val);
                  if (errorMsg) setErrorMsg('');
                }}
                disabled={isBusy}
              />

              <PrimaryButton
                title="Verify Code & Link"
                onPress={handleOtpLink}
                loading={linking}
                disabled={isBusy || otpValue.length !== OTP_LENGTH}
                style={{ marginTop: 12 }}
              />

              <View style={styles.resendRow}>
                {resendTimer > 0 ? (
                  <Text style={[styles.timerText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
                    Resend code in <Text style={styles.timerAccent}>{resendTimer}s</Text>
                  </Text>
                ) : (
                  <TouchableOpacity onPress={handleSendOtp} disabled={isBusy} accessibilityRole="button">
                    <Text style={styles.resendLink}>Resend verification code</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>
      )}

      {tokenExpired ? (
        <TouchableOpacity
          style={styles.retryBtn}
          onPress={handleRetryGoogleVerification}
          disabled={isBusy}
          accessibilityRole="button"
        >
          <Text style={styles.retryText}>Retry Google Verification</Text>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        style={styles.cancelBtn}
        onPress={() => navigation.goBack()}
        disabled={isBusy}
        accessibilityRole="button"
      >
        <Text style={[styles.cancelText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
          Cancel
        </Text>
      </TouchableOpacity>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E6F7F3',
    borderColor: '#99F6E4',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
  },
  infoText: {
    flex: 1,
    color: '#065F46',
    fontSize: 13,
    fontWeight: '500',
  },
  emailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 18,
    gap: 12,
  },
  emailLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  emailValue: {
    fontSize: 14,
    fontWeight: '700',
  },
  tabRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 18,
  },
  tabBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabText: {
    fontSize: 14,
    fontWeight: '600',
  },
  section: {
    width: '100%',
  },
  resendRow: {
    alignItems: 'center',
    marginTop: 16,
  },
  timerText: {
    fontSize: 14,
  },
  timerAccent: {
    fontWeight: '700',
    color: '#00796B',
  },
  resendLink: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '700',
  },
  retryBtn: {
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 10,
  },
  retryText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '700',
  },
  cancelBtn: {
    alignItems: 'center',
    marginTop: 12,
    paddingVertical: 10,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default LinkGoogleAccountScreen;
