import React, { useState, useRef, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, BackHandler } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AuthLayout,
  AuthHeader,
  AuthTextInput,
  PrimaryButton,
  InlineError,
} from '../../components/auth';
import authService from '../../services/api/authService';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';
import { resetToRoute } from '../../navigation/navigationRef';

const CompleteProfileScreen = ({ navigation }) => {
  const { user, updateUser, logout } = useUser();
  const { colors, isDarkMode } = useTheme();

  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [consentAccepted, setConsentAccepted] = useState(
    Boolean(user?.termsAccepted && user?.privacyPolicyAccepted)
  );
  const [errors, setErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const [loading, setLoading] = useState(false);

  const busyRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => {
      mountedRef.current = false;
      backSub.remove();
    };
  }, []);

  useEffect(() => {
    if (user?.name) setName((prev) => prev || user.name);
    if (user?.phone) setPhone((prev) => prev || user.phone);
    if (user?.termsAccepted && user?.privacyPolicyAccepted) setConsentAccepted(true);
  }, [user?.name, user?.phone, user?.termsAccepted, user?.privacyPolicyAccepted]);

  const validate = () => {
    const nextErrors = {};
    if (!name.trim()) {
      nextErrors.name = 'Full name is required';
    } else if (name.trim().length < 2) {
      nextErrors.name = 'Name must be at least 2 characters';
    }

    const cleanedPhone = phone.replace(/\D/g, '');
    if (!cleanedPhone) {
      nextErrors.phone = 'Phone number is required';
    } else if (!/^[6-9]\d{9}$/.test(cleanedPhone)) {
      nextErrors.phone = 'Please enter a valid 10-digit phone number';
    }

    if (!consentAccepted) {
      nextErrors.consent = 'Please accept the Terms of Service and Privacy Policy to continue';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleCompleteProfile = async () => {
    if (busyRef.current || !validate()) return;
    busyRef.current = true;
    setLoading(true);
    setGeneralError('');

    try {
      const cleanedPhone = phone.replace(/\D/g, '');
      const updatedUser = await authService.updateProfile({
        name: name.trim(),
        phone: cleanedPhone,
        termsAccepted: true,
        privacyPolicyAccepted: true,
        completeProfile: true,
      });
      await updateUser({
        ...updatedUser,
        phone: updatedUser?.phone || cleanedPhone,
        termsAccepted: true,
        privacyPolicyAccepted: true,
        profileCompleted: true,
        needsProfileCompletion: false,
      });
      if (!mountedRef.current) return;
      // AppNavigator automatically switches from incomplete-profile-stack to standard-stack (Main)
      // when needsProfileCompletion becomes false; no explicit reset needed if Main isn't mounted yet.
    } catch (error) {
      if (!mountedRef.current) return;
      setGeneralError(
        error?.message || 'Could not save your profile right now. Please try again.'
      );
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await logout();
      resetToRoute('Welcome');
    } finally {
      busyRef.current = false;
    }
  };

  return (
    <AuthLayout>
      <AuthHeader
        title="Complete Your Profile"
        subtitle="Your Google email is verified. Add your mobile number and confirm consent to finish setup."
        badge="GOOGLE VERIFIED"
      />

      <InlineError message={generalError} onDismiss={() => setGeneralError('')} />

      <View
        style={[
          styles.verifiedCard,
          {
            backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(0, 121, 107, 0.35)' : '#CCFBF1',
          },
        ]}
      >
        <View style={styles.verifiedIconWrap}>
          <Ionicons name="checkmark-circle" size={22} color="#00796B" />
        </View>
        <View style={styles.verifiedInfo}>
          <Text style={[styles.verifiedLabel, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Verified Google Account
          </Text>
          <Text
            style={[styles.verifiedEmail, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}
            numberOfLines={1}
          >
            {user?.email || 'Verified Patient Email'}
          </Text>
        </View>
      </View>

      <View style={styles.form}>
        <AuthTextInput
          label="Full Name"
          iconName="person-outline"
          placeholder="Enter your full name"
          value={name}
          onChangeText={(val) => {
            setName(val);
            if (errors.name) setErrors((prev) => ({ ...prev, name: null }));
            setGeneralError('');
          }}
          error={errors.name}
          autoCapitalize="words"
          autoComplete="name"
          textContentType="name"
          disabled={loading}
        />

        <AuthTextInput
          label="Phone Number"
          iconName="call-outline"
          placeholder="Enter 10-digit phone number"
          value={phone}
          onChangeText={(val) => {
            setPhone(val);
            if (errors.phone) setErrors((prev) => ({ ...prev, phone: null }));
            setGeneralError('');
          }}
          error={errors.phone}
          keyboardType="phone-pad"
          maxLength={10}
          autoComplete="tel"
          textContentType="telephoneNumber"
          disabled={loading}
        />

        <TouchableOpacity
          style={styles.consentRow}
          onPress={() => {
            setConsentAccepted((prev) => !prev);
            if (errors.consent) setErrors((prev) => ({ ...prev, consent: null }));
          }}
          activeOpacity={0.8}
          disabled={loading}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consentAccepted }}
        >
          <View
            style={[
              styles.checkbox,
              {
                backgroundColor: consentAccepted ? '#00796B' : 'transparent',
                borderColor: errors.consent
                  ? '#DC2626'
                  : consentAccepted
                  ? '#00796B'
                  : isDarkMode
                  ? '#475569'
                  : '#CBD5E1',
              },
            ]}
          >
            {consentAccepted && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}
          </View>
          <Text style={[styles.consentText, { color: isDarkMode ? '#CBD5E1' : '#475569' }]}>
            I agree to HealthSync&apos;s{' '}
            <Text style={styles.termsLink}>Terms of Service</Text> and{' '}
            <Text style={styles.termsLink}>Privacy Policy</Text>.
          </Text>
        </TouchableOpacity>
        {errors.consent ? <Text style={styles.errorText}>{errors.consent}</Text> : null}

        <PrimaryButton
          title="Save & Continue"
          onPress={handleCompleteProfile}
          loading={loading}
          style={{ marginTop: 12 }}
        />

        <TouchableOpacity
          style={styles.switchBtn}
          onPress={handleSwitchAccount}
          disabled={loading}
          accessibilityRole="button"
        >
          <Text style={[styles.switchBtnText, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
            Use a different account
          </Text>
        </TouchableOpacity>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  verifiedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 20,
    gap: 12,
  },
  verifiedIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#E6F7F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedInfo: {
    flex: 1,
  },
  verifiedLabel: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
  },
  verifiedEmail: {
    fontSize: 14,
    fontWeight: '700',
  },
  form: {
    width: '100%',
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 4,
    marginBottom: 6,
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  consentText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  termsLink: {
    color: '#00796B',
    fontWeight: '600',
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 8,
    marginLeft: 4,
  },
  switchBtn: {
    alignItems: 'center',
    marginTop: 20,
    paddingVertical: 10,
  },
  switchBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default CompleteProfileScreen;
