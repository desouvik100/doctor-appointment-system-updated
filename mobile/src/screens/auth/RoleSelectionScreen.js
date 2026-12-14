import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuthLayout, PrimaryButton } from '../../components/auth';
import { useTheme } from '../../context/ThemeContext';

const RoleSelectionScreen = ({ navigation }) => {
  const { colors, isDarkMode } = useTheme();

  return (
    <AuthLayout>
      <View style={styles.header}>
        <View style={styles.logoBox}>
          <Ionicons name="add" size={28} color="#FFFFFF" />
        </View>
        <Text style={[styles.appName, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
          HealthSync
        </Text>
        <Text style={[styles.tagline, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
          Your unified healthcare management platform
        </Text>
      </View>

      <View style={styles.cardSection}>
        <TouchableOpacity
          style={[
            styles.patientCard,
            {
              backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(0, 121, 107, 0.3)' : '#E2E8F0',
            },
          ]}
          onPress={() => navigation.navigate('Login')}
          activeOpacity={0.88}
        >
          <View style={styles.cardHeader}>
            <View style={styles.iconCircle}>
              <Ionicons name="person-outline" size={24} color="#00796B" />
            </View>
            <View style={styles.cardText}>
              <Text style={[styles.cardTitle, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
                Patient Portal
              </Text>
              <Text style={[styles.cardSub, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
                Book appointments, access medical records, and track health balance.
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#00796B" />
          </View>
        </TouchableOpacity>

        <PrimaryButton
          title="Sign in as Patient"
          onPress={() => navigation.navigate('Login')}
          style={{ marginBottom: 12 }}
        />

        <TouchableOpacity
          style={[
            styles.createAccBtn,
            {
              backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
              borderColor: '#00796B',
            },
          ]}
          onPress={() => navigation.navigate('Register')}
          activeOpacity={0.8}
        >
          <Text style={styles.createAccBtnText}>Create a new patient account</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.proSection}>
        <Text style={[styles.proSectionTitle, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
          Professional & Administration Portals
        </Text>
        <View style={styles.proGrid}>
          {[
            { label: 'Doctor Login', screen: 'DoctorLogin', icon: 'medkit-outline' },
            { label: 'Staff Login', screen: 'StaffLogin', icon: 'people-outline' },
            { label: 'Admin Portal', screen: 'AdminLogin', icon: 'shield-checkmark-outline' },
          ].map((item) => (
            <TouchableOpacity
              key={item.screen}
              style={[
                styles.proChip,
                {
                  backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0',
                },
              ]}
              onPress={() => navigation.navigate(item.screen)}
              activeOpacity={0.8}
            >
              <Ionicons name={item.icon} size={16} color="#00796B" />
              <Text style={styles.proChipText}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </AuthLayout>
  );
};

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    marginVertical: 24,
  },
  logoBox: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#00796B',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  appName: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: 4,
  },
  tagline: {
    fontSize: 14,
    textAlign: 'center',
  },
  cardSection: {
    marginBottom: 28,
  },
  patientCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#E6F7F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: {
    flex: 1,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 2,
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 18,
  },
  createAccBtn: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createAccBtnText: {
    color: '#00796B',
    fontSize: 15,
    fontWeight: '600',
  },
  proSection: {
    marginTop: 12,
  },
  proSectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 12,
    textAlign: 'center',
  },
  proGrid: {
    gap: 10,
  },
  proChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
  },
  proChipText: {
    color: '#00796B',
    fontSize: 14,
    fontWeight: '600',
  },
});

export default RoleSelectionScreen;
