import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PasswordInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import { adminLogin } from '../../services/api/authService';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';

const AdminLoginScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const authBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const { login } = useUser();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleLogin = async () => {
    if (authBusyRef.current) return;
    if (!email.trim() || !password) {
      setErrorMsg('Please enter your administrator email and password.');
      return;
    }

    authBusyRef.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const { user, token, refreshToken } = await adminLogin({
        email: email.trim().toLowerCase(),
        password,
      });
      await login(user, token, refreshToken);
      if (!mountedRef.current) return;
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    } catch (error) {
      if (!mountedRef.current) return;
      let msg = 'Admin portal sign in failed. Check your credentials.';
      if (error.statusCode === 403) {
        msg = error.message || 'Your admin account has been suspended.';
      } else if (error.message) {
        msg = error.message;
      }
      setErrorMsg(msg);
    } finally {
      authBusyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title="Admin Control Center"
        subtitle="Sign in to access system administration, user approvals, and reports."
        badge="ADMIN"
        badgeColors={['#F59E0B', '#D97706']}
      />

      <InlineError message={errorMsg} onDismiss={() => setErrorMsg('')} />

      <View style={styles.form}>
        <AuthTextInput
          label="Admin Email"
          iconName="shield-checkmark-outline"
          placeholder="admin@healthsync.com"
          value={email}
          onChangeText={(val) => {
            setEmail(val);
            setErrorMsg('');
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />

        <PasswordInput
          label="Password"
          placeholder="Enter admin password"
          value={password}
          onChangeText={(val) => {
            setPassword(val);
            setErrorMsg('');
          }}
        />

        <TouchableOpacity
          style={styles.forgotBtn}
          onPress={() => navigation.navigate('AccountFlow', { role: 'admin' })}
          accessibilityRole="button"
        >
          <Text style={styles.forgotText}>Forgot credentials?</Text>
        </TouchableOpacity>

        <PrimaryButton
          title="Sign in to Admin Console"
          onPress={handleLogin}
          loading={loading}
          gradientColors={['#F59E0B', '#D97706']}
        />

        <View style={styles.noticeContainer}>
          <Text style={[styles.noticeText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Administrator accounts are created directly by system administration.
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
    color: '#D97706',
    fontSize: 14,
    fontWeight: '600',
  },
  noticeContainer: {
    marginTop: 28,
    alignItems: 'center',
  },
  noticeText: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});

export default AdminLoginScreen;
