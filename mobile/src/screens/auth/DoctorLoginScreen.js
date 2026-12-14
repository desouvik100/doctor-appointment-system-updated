import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PasswordInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import { doctorLogin } from '../../services/api/authService';
import { useUser } from '../../context/UserContext';
import whatsappService from '../../services/whatsappService';
import { useTheme } from '../../context/ThemeContext';

const DoctorLoginScreen = ({ navigation }) => {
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
      setErrorMsg('Please enter your medical email address and password.');
      return;
    }

    authBusyRef.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const { user, token, refreshToken } = await doctorLogin({
        email: email.trim().toLowerCase(),
        password,
      });
      await login(user, token, refreshToken);
      if (!mountedRef.current) return;
      navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
    } catch (error) {
      if (!mountedRef.current) return;
      let msg = 'Doctor portal sign in failed. Check your credentials.';
      if (error.statusCode === 403) {
        msg = error.message || 'Your doctor account is pending administrator approval.';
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
        title="Doctor Portal"
        subtitle="Sign in to access patient appointments, consultations, and EMR records."
        badge="DOCTOR"
        badgeColors={['#6C5CE7', '#8E44AD']}
      />

      <InlineError message={errorMsg} onDismiss={() => setErrorMsg('')} />

      <View style={styles.form}>
        <AuthTextInput
          label="Medical Email"
          iconName="medkit-outline"
          placeholder="doctor@hospital.com"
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
          placeholder="Enter doctor portal password"
          value={password}
          onChangeText={(val) => {
            setPassword(val);
            setErrorMsg('');
          }}
        />

        <TouchableOpacity
          style={styles.forgotBtn}
          onPress={() => navigation.navigate('AccountFlow', { role: 'doctor' })}
          accessibilityRole="button"
        >
          <Text style={styles.forgotText}>Forgot credentials?</Text>
        </TouchableOpacity>

        <PrimaryButton
          title="Sign in to Doctor Portal"
          onPress={handleLogin}
          loading={loading}
          gradientColors={['#6C5CE7', '#8E44AD']}
        />

        <TouchableOpacity
          style={styles.applyBtn}
          onPress={() => navigation.navigate('AccountFlow', { role: 'doctor', mode: 'registration' })}
          accessibilityRole="button"
        >
          <Text style={styles.applyText}>Apply for a new Doctor Account</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.supportBtn}
          onPress={() => whatsappService.contactSupport('Hi! I need IT support for Doctor Portal.')}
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
    color: '#6C5CE7',
    fontSize: 14,
    fontWeight: '600',
  },
  applyBtn: {
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#6C5CE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
  },
  applyText: {
    color: '#6C5CE7',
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

export default DoctorLoginScreen;
