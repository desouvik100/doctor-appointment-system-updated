import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PasswordInput,
  PrimaryButton,
  OTPInput,
  InlineError,
} from '../../components/auth';
import { useTheme } from '../../context/ThemeContext';
import apiClient from '../../services/api/apiClient';

const portals = { patient: 'Login', doctor: 'DoctorLogin', staff: 'StaffLogin', admin: 'AdminLogin' };

export default function AccountFlowScreen({ navigation, route }) {
  const role = route.params?.role || 'patient';
  const registering = route.params?.mode === 'registration';
  const supported = Object.hasOwn(portals, role) && (!registering || ['doctor', 'staff'].includes(role));
  const { colors, isDarkMode } = useTheme();

  const [step, setStep] = useState('details');
  const [fields, setFields] = useState({
    email: '',
    name: '',
    phone: '',
    clinicName: '',
    clinicId: '',
    specialization: '',
    qualification: '',
    registrationNumber: '',
    password: '',
    confirmPassword: '',
  });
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

  const update = (key) => (value) => {
    setFields((previous) => ({ ...previous, [key]: value }));
    setError('');
  };

  const loadClinics = async () => {
    setLoadingClinics(true);
    setClinicError('');
    try {
      const response = await apiClient.get('/clinics');
      if (!Array.isArray(response.data)) throw new Error('Unable to load clinics');
      setClinics(response.data);
    } catch {
      setClinicError('Clinics could not be loaded. Tap to retry.');
    } finally {
      setLoadingClinics(false);
    }
  };

  useEffect(() => {
    if (registering) loadClinics();
  }, [registering, role]);

  useEffect(() => {
    if (!seconds) return undefined;
    const timer = setTimeout(() => setSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const run = async (operation) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await operation();
    } catch (failure) {
      setError(failure.response?.data?.message || failure.message || 'Please try again.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const validatePassword = () => {
    if (fields.password.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    if (fields.password !== fields.confirmPassword) {
      throw new Error('Passwords do not match.');
    }
  };

  const send = () =>
    run(async () => {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Enter a valid email address.');
      }
      if (registering) {
        validatePassword();
        const required =
          role === 'doctor'
            ? ['name', 'phone', 'specialization', 'qualification', 'registrationNumber', 'clinicId']
            : ['name', 'phone', 'clinicName', 'clinicId'];
        if (required.some((key) => !fields[key].trim())) {
          throw new Error('Complete all fields before requesting a verification code.');
        }
      }
      await apiClient.post(`${path}/send`, { email });
      setProof('');
      setCode('');
      setSeconds(60);
      setStep('code');
    });

  const verify = () =>
    run(async () => {
      if (!/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit verification code.');
      const response = await apiClient.post(`${path}/verify`, { email, otp: code });
      if (!response.data?.proof) throw new Error('Verification failed. Request a new code.');
      setProof(response.data.proof);
      setStep('complete');
    });

  const complete = () =>
    run(async () => {
      validatePassword();
      if (registering) {
        const endpoint = role === 'doctor' ? `${path}/complete` : '/auth/receptionist/register';
        await apiClient.post(endpoint, { ...fields, email, proof });
      } else {
        await apiClient.post(`${path}/complete`, { email, proof, newPassword: fields.password });
      }
      setProof('');
      setFields((previous) => ({ ...previous, password: '', confirmPassword: '' }));
      setStep('done');
    });

  const backToLogin = () =>
    navigation.reset({ index: 0, routes: [{ name: portals[role] || 'RoleSelection' }] });

  if (!supported) {
    return (
      <AuthLayout>
        <AuthHeader onBack={() => navigation.goBack()} title="Flow Unavailable" subtitle="" />
        <InlineError message="This account flow is currently unavailable." />
        <PrimaryButton title="Go Back" onPress={() => navigation.goBack()} />
      </AuthLayout>
    );
  }

  const title = registering
    ? `${role === 'doctor' ? 'Doctor' : 'Staff'} Registration`
    : 'Reset Password';

  return (
    <AuthLayout>
      <AuthHeader
        onBack={() => navigation.goBack()}
        title={
          step === 'done'
            ? registering
              ? 'Application Submitted'
              : 'Password Updated'
            : title
        }
        subtitle={
          step === 'done'
            ? registering
              ? 'Your email is verified. Your administrator must approve your account before you can sign in.'
              : 'Your password has been reset successfully. Sign in with your new password.'
            : registering
            ? 'Submit your profile details for clinic administration approval.'
            : `Enter the email address registered with your ${role} account.`
        }
        badge={role.toUpperCase()}
      />

      <InlineError message={error} onDismiss={() => setError('')} />

      {step === 'details' && (
        <View style={styles.form}>
          <AuthTextInput
            label="Email address"
            iconName="mail-outline"
            placeholder="Enter registered email"
            value={fields.email}
            onChangeText={update('email')}
            keyboardType="email-address"
            disabled={busy}
          />

          {registering && (
            <>
              <AuthTextInput
                label="Full Name"
                iconName="person-outline"
                placeholder="Enter full name"
                value={fields.name}
                onChangeText={update('name')}
                disabled={busy}
              />
              <AuthTextInput
                label="Phone Number"
                iconName="call-outline"
                placeholder="10-digit phone number"
                value={fields.phone}
                onChangeText={update('phone')}
                keyboardType="phone-pad"
                maxLength={10}
                disabled={busy}
              />

              {role === 'doctor' && (
                <>
                  <AuthTextInput
                    label="Specialization"
                    iconName="medkit-outline"
                    placeholder="e.g. Cardiology"
                    value={fields.specialization}
                    onChangeText={update('specialization')}
                    disabled={busy}
                  />
                  <AuthTextInput
                    label="Qualification"
                    iconName="school-outline"
                    placeholder="e.g. MBBS, MD"
                    value={fields.qualification}
                    onChangeText={update('qualification')}
                    disabled={busy}
                  />
                  <AuthTextInput
                    label="Registration Number"
                    iconName="document-text-outline"
                    placeholder="Medical Council Registration ID"
                    value={fields.registrationNumber}
                    onChangeText={update('registrationNumber')}
                    disabled={busy}
                  />
                </>
              )}

              <Text style={[styles.sectionLabel, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
                Select Assigned Clinic
              </Text>
              {loadingClinics && (
                <Text style={[styles.infoText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
                  Loading clinics…
                </Text>
              )}
              {!!clinicError && (
                <TouchableOpacity onPress={loadClinics} style={styles.retryBtn}>
                  <Text style={styles.retryText}>{clinicError}</Text>
                </TouchableOpacity>
              )}
              {!loadingClinics && !clinicError && !clinics.length && (
                <Text style={[styles.infoText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
                  No clinics found. Contact administrator.
                </Text>
              )}
              {clinics.map((clinic) => (
                <TouchableOpacity
                  key={clinic._id}
                  disabled={busy}
                  style={[
                    styles.clinicOption,
                    {
                      backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
                      borderColor:
                        fields.clinicId === clinic._id
                          ? '#00796B'
                          : isDarkMode
                          ? 'rgba(255, 255, 255, 0.1)'
                          : '#E2E8F0',
                      borderWidth: fields.clinicId === clinic._id ? 1.5 : 1,
                    },
                  ]}
                  onPress={() =>
                    setFields((prev) => ({
                      ...prev,
                      clinicId: clinic._id,
                      clinicName: clinic.name,
                    }))
                  }
                >
                  <Text
                    style={[
                      styles.clinicName,
                      { color: fields.clinicId === clinic._id ? '#00796B' : isDarkMode ? '#FFFFFF' : '#102A2A' },
                    ]}
                  >
                    {clinic.name}
                    {clinic.city ? ` · ${clinic.city}` : ''}
                  </Text>
                </TouchableOpacity>
              ))}

              <PasswordInput
                label="Password"
                placeholder="Create password (min. 8 chars)"
                value={fields.password}
                onChangeText={update('password')}
                disabled={busy}
              />
              <PasswordInput
                label="Confirm Password"
                placeholder="Confirm password"
                value={fields.confirmPassword}
                onChangeText={update('confirmPassword')}
                disabled={busy}
              />
            </>
          )}

          <PrimaryButton
            title="Send Verification Code"
            onPress={send}
            loading={busy}
            disabled={busy}
            style={{ marginTop: 8 }}
          />
        </View>
      )}

      {step === 'code' && (
        <View style={styles.form}>
          <Text style={[styles.infoText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Enter the 6-digit verification code sent to <Text style={{ fontWeight: '700' }}>{email}</Text>.
          </Text>

          <OTPInput length={6} value={code} onChangeText={setCode} disabled={busy} />

          <PrimaryButton title="Verify Email" onPress={verify} loading={busy} disabled={busy} />

          <TouchableOpacity
            style={styles.secondaryAction}
            onPress={send}
            disabled={busy || seconds > 0}
          >
            <Text style={[styles.secondaryActionText, { color: seconds > 0 ? '#94A3B8' : '#00796B' }]}>
              {seconds ? `Resend code in ${seconds}s` : 'Resend verification code'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryAction}
            onPress={() => {
              setStep('details');
              setProof('');
              setError('');
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryActionText}>Edit email or details</Text>
          </TouchableOpacity>
        </View>
      )}

      {step === 'complete' && (
        <View style={styles.form}>
          {registering ? (
            <Text style={[styles.infoText, { color: isDarkMode ? '#FFFFFF' : '#102A2A', marginBottom: 16 }]}>
              Email verified! Press submit below to request account authorization.
            </Text>
          ) : (
            <>
              <PasswordInput
                label="New Password"
                placeholder="Enter new password (min. 8 chars)"
                value={fields.password}
                onChangeText={update('password')}
                disabled={busy}
              />
              <PasswordInput
                label="Confirm New Password"
                placeholder="Confirm new password"
                value={fields.confirmPassword}
                onChangeText={update('confirmPassword')}
                disabled={busy}
              />
            </>
          )}

          <PrimaryButton
            title={registering ? 'Submit Application' : 'Save New Password'}
            onPress={complete}
            loading={busy}
            disabled={busy}
          />
        </View>
      )}

      {step === 'done' && (
        <View style={styles.form}>
          <PrimaryButton title="Return to Sign In" onPress={backToLogin} />
        </View>
      )}
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  form: {
    width: '100%',
  },
  sectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 8,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 16,
  },
  clinicOption: {
    padding: 14,
    borderRadius: 12,
    marginBottom: 8,
  },
  clinicName: {
    fontSize: 14,
    fontWeight: '600',
  },
  retryBtn: {
    paddingVertical: 8,
    marginBottom: 12,
  },
  retryText: {
    color: '#DC2626',
    fontSize: 13,
    fontWeight: '600',
  },
  secondaryAction: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 4,
  },
  secondaryActionText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '600',
  },
});
