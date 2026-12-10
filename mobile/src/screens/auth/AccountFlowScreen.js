import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import Input from '../../components/common/Input';
import BaseButton from '../../components/common/Button';
import apiClient from '../../services/api/apiClient';

const portals = { patient: 'Login', doctor: 'DoctorLogin', staff: 'StaffLogin', admin: 'AdminLogin' };
const Button = ({ title, ...props }) => <BaseButton style={{ marginBottom: 12 }} {...props}>{title}</BaseButton>;

export default function AccountFlowScreen({ navigation, route }) {
  const role = route.params?.role || 'patient';
  const registering = route.params?.mode === 'registration';
  const supported = Object.hasOwn(portals, role) && (!registering || ['doctor', 'staff'].includes(role));
  const { colors } = useTheme();
  const [step, setStep] = useState('details');
  const [fields, setFields] = useState({ email: '', name: '', phone: '', clinicName: '', clinicId: '', specialization: '', qualification: '', registrationNumber: '', password: '', confirmPassword: '' });
  const [code, setCode] = useState('');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [clinics, setClinics] = useState([]);
  const [clinicError, setClinicError] = useState('');
  const [loadingClinics, setLoadingClinics] = useState(false);
  const email = fields.email.trim().toLowerCase();
  const path = `/auth/account/${role}/${registering ? 'registration' : 'reset'}`;
  const update = key => value => setFields(previous => ({ ...previous, [key]: value }));
  const loadClinics = async () => {
    setLoadingClinics(true);
    setClinicError('');
    try {
      const response = await apiClient.get('/clinics');
      if (!Array.isArray(response.data)) throw new Error('Unable to load clinics');
      setClinics(response.data);
    } catch (failure) { setClinicError('Clinics could not be loaded. Tap to retry.'); }
    finally { setLoadingClinics(false); }
  };
  useEffect(() => {
    if (registering) loadClinics();
  }, [registering, role]);
  useEffect(() => {
    if (!seconds) return undefined;
    const timer = setTimeout(() => setSeconds(value => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const run = async operation => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (failure) { setError(failure.response?.data?.message || failure.message || 'Please try again.'); }
    finally { lock.current = false; setBusy(false); }
  };
  const validatePassword = () => {
    const bytes = Array.from(fields.password).reduce((total, character) => total + (character.codePointAt(0) <= 0x7f ? 1 : character.codePointAt(0) <= 0x7ff ? 2 : character.codePointAt(0) <= 0xffff ? 3 : 4), 0);
    if (fields.password.length < 8 || bytes > 72) throw new Error('Use at least 8 characters and no more than 72 bytes for your password.');
    if (fields.password !== fields.confirmPassword) throw new Error('Passwords do not match.');
  };
  const send = () => run(async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    if (registering) {
      validatePassword();
      const required = role === 'doctor' ? ['name', 'phone', 'specialization', 'qualification', 'registrationNumber', 'clinicId'] : ['name', 'phone', 'clinicName', 'clinicId'];
      if (required.some(key => !fields[key].trim())) throw new Error('Complete all fields before requesting a code.');
    }
    await apiClient.post(`${path}/send`, { email });
    setProof(''); setCode(''); setSeconds(60); setStep('code');
  });
  const verify = () => run(async () => {
    if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code.');
    const response = await apiClient.post(`${path}/verify`, { email, otp: code });
    if (!response.data?.proof) throw new Error('Verification failed. Request a new code.');
    setProof(response.data.proof); setStep('complete');
  });
  const complete = () => run(async () => {
    validatePassword();
    if (registering) {
      const endpoint = role === 'doctor' ? `${path}/complete` : '/auth/receptionist/register';
      await apiClient.post(endpoint, { ...fields, email, proof });
    } else {
      await apiClient.post(`${path}/complete`, { email, proof, newPassword: fields.password });
    }
    setProof(''); setFields(previous => ({ ...previous, password: '', confirmPassword: '' }));
    setStep('done');
  });
  const backToLogin = () => navigation.reset({ index: 0, routes: [{ name: portals[role] || 'RoleSelection' }] });
  const input = (key, label, extra = {}) => <Input key={key} label={label} value={fields[key]} onChangeText={update(key)} disabled={busy} {...extra} />;
  const title = registering ? `${role === 'doctor' ? 'Doctor' : 'Staff'} registration` : 'Reset your password';
  if (!supported) return <View><Text>This account flow is unavailable.</Text><Button title="Go back" onPress={() => navigation.goBack()} /></View>;

  return <KeyboardAvoidingView style={[styles.root, { backgroundColor: colors.background }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity accessibilityLabel="Back" disabled={busy} onPress={() => navigation.goBack()} style={styles.back}><Ionicons name="arrow-back" size={24} color={colors.textPrimary} /></TouchableOpacity>
      <Text style={[styles.portal, { color: colors.primary }]}>{role.toUpperCase()} PORTAL</Text>
      <Text style={[styles.title, { color: colors.textPrimary }]}>{step === 'done' ? (registering ? 'Application submitted' : 'Password updated') : title}</Text>
      <Text style={[styles.body, { color: colors.textSecondary }]}>{step === 'done'
        ? (registering ? 'Your email is verified. Your administrator must approve your application before you can sign in. Contact your clinic for updates.' : 'Sign in to your portal with your new password. Previous sessions have been revoked.')
        : registering ? 'Verify your email and submit your details for administrator approval.' : `Use the email registered with your ${role} account.`}</Text>
      {step === 'details' && <>
        {input('email', 'Email address', { keyboardType: 'email-address', autoCapitalize: 'none', autoCorrect: false, autoComplete: 'email' })}
        {registering && <>
          {input('name', 'Full name')}{input('phone', 'Phone number', { keyboardType: 'phone-pad' })}
          {role === 'doctor' && <>
            {input('specialization', 'Specialization')}{input('qualification', 'Qualification')}{input('registrationNumber', 'Medical registration number')}
          </>}
            <Text style={[styles.body, { color: colors.textPrimary }]}>Select your clinic</Text>
            {loadingClinics && <Text style={{ color: colors.textSecondary }}>Loading clinics…</Text>}
            {!!clinicError && <Button title={clinicError} onPress={loadClinics} />}
            {!loadingClinics && !clinicError && !clinics.length && <Text style={{ color: colors.textSecondary }}>No clinics are available. Contact your administrator to add your clinic.</Text>}
            {clinics.map(clinic => <TouchableOpacity key={clinic._id} disabled={busy} accessibilityRole="radio" accessibilityState={{ checked: fields.clinicId === clinic._id }} style={[styles.clinic, { borderColor: fields.clinicId === clinic._id ? colors.primary : colors.textSecondary }]} onPress={() => setFields(previous => ({ ...previous, clinicId: clinic._id, clinicName: clinic.name }))}><Text style={{ color: colors.textPrimary }}>{clinic.name}{clinic.city ? ` · ${clinic.city}` : ''}</Text></TouchableOpacity>)}
          {input('password', 'Password', { secureTextEntry: true, autoComplete: 'new-password' })}{input('confirmPassword', 'Confirm password', { secureTextEntry: true })}
        </>}
        <Button title="Send verification code" loading={busy} disabled={busy} onPress={send} />
      </>}
      {step === 'code' && <>
        <Text style={[styles.body, { color: colors.textSecondary }]}>{registering ? `Enter the code sent to ${email}.` : `If a ${role} account exists for ${email}, a code has been sent. Check your spam folder too.`} Codes expire after 10 minutes.</Text>
        <Input label="Verification code" value={code} onChangeText={value => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} disabled={busy} />
        <Button title="Verify email" loading={busy} disabled={busy} onPress={verify} />
        <Button title={seconds ? `Resend in ${seconds}s` : 'Resend code'} disabled={busy || seconds > 0} onPress={send} />
        <Button title="Change email or details" disabled={busy} onPress={() => { setStep('details'); setProof(''); setError(''); }} />
      </>}
      {step === 'complete' && <>
        {registering ? <Text style={[styles.body, { color: colors.textPrimary }]}>Email verified. Submit your application to request access.</Text> : <>{input('password', 'New password', { secureTextEntry: true, autoComplete: 'new-password' })}{input('confirmPassword', 'Confirm new password', { secureTextEntry: true })}</>}
        <Button title={registering ? 'Submit application' : 'Save password'} loading={busy} disabled={busy} onPress={complete} />
        <Button title="Verify again / edit details" disabled={busy} onPress={() => { setProof(''); setStep('details'); setError(''); }} />
      </>}
      {!!error && <Text accessibilityRole="alert" style={[styles.body, { color: colors.error || '#b42318' }]}>{error}</Text>}
      {step === 'done' && <Button title="Back to sign in" onPress={backToLogin} />}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  root: { flex: 1 }, content: { padding: 24, paddingTop: 56, paddingBottom: 48, flexGrow: 1 },
  back: { width: 48, height: 48, justifyContent: 'center', marginBottom: 16 },
  portal: { fontSize: 12, fontWeight: '700', letterSpacing: 2, marginBottom: 12 },
  title: { fontSize: 30, fontWeight: '700', marginBottom: 12 },
  body: { fontSize: 15, lineHeight: 23, marginBottom: 20 },
  clinic: { padding: 16, borderWidth: 1, borderRadius: 12, marginBottom: 10 }
});
