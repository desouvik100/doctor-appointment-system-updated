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
import { staffLogin } from '../../services/api/authService';
import { useUser } from '../../context/UserContext';
import whatsappService from '../../services/whatsappService';
import { useTheme } from '../../context/ThemeContext';

const StaffLoginScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const [employeeId, setEmployeeId] = useState('');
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
    if (!employeeId.trim() || !password) {
      setErrorMsg('Please enter your staff email and password.');
      return;
    }

    authBusyRef.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const { user, token, refreshToken } = await staffLogin({
        email: employeeId.trim().toLowerCase(),
        password,
      });
      await login(user, token, refreshToken);
      if (!mountedRef.current) return;
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    } catch (error) {
      if (!mountedRef.current) return;
      let msg = 'Staff portal sign in failed. Check your credentials.';
      if (error.statusCode === 403) {
        msg = error.message || 'Your staff account is pending administrator authorization.';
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
        title="Staff Portal"
        subtitle="Sign in to manage patient check-ins, clinic queues, and daily operations."
        badge="STAFF"
        badgeColors={['#FF6B6B', '#FF8E8E']}
      />

      <InlineError message={errorMsg} onDismiss={() => setErrorMsg('')} />

      <View style={styles.form}>
        <AuthTextInput
          label="Staff Email"
          iconName="people-outline"
          placeholder="staff@clinic.com"
          value={employeeId}
          onChangeText={(val) => {
            setEmployeeId(val);
            setErrorMsg('');
          }}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
        />

        <PasswordInput
          label="Password"
          placeholder="Enter staff portal password"
          value={password}
          onChangeText={(val) => {
            setPassword(val);
            setErrorMsg('');
          }}
        />

        <TouchableOpacity
          style={styles.forgotBtn}
          onPress={() => navigation.navigate('AccountFlow', { role: 'staff' })}
          accessibilityRole="button"
        >
          <Text style={styles.forgotText}>Forgot credentials?</Text>
        </TouchableOpacity>

        <PrimaryButton
          title="Sign in to Staff Portal"
          onPress={handleLogin}
          loading={loading}
          gradientColors={['#FF6B6B', '#FF8E8E']}
        />

        <TouchableOpacity
          style={styles.applyBtn}
          onPress={() => navigation.navigate('AccountFlow', { role: 'staff', mode: 'registration' })}
          accessibilityRole="button"
        >
          <Text style={styles.applyText}>Apply for a Staff Account</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.supportBtn}
          onPress={() => whatsappService.contactSupport('Hi! I need help with Staff Portal login.')}
          accessibilityRole="button"
        >
          <Text style={[styles.supportText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Need assistance? Contact IT Support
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
  forgotBtn: {
    alignSelf: 'flex-end',
    marginBottom: 20,
    marginTop: 2,
  },
  forgotText: {
    color: '#FF6B6B',
    fontSize: 14,
    fontWeight: '600',
  },
  applyBtn: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#FF6B6B',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  applyText: {
    color: '#FF6B6B',
    fontSize: 14,
    fontWeight: '600',
  },
  supportBtn: {
    alignItems: 'center',
    marginTop: 24,
    paddingVertical: 10,
  },
  supportText: {
    fontSize: 13,
  },
});

export default StaffLoginScreen;
