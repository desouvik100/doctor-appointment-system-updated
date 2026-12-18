import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useUser, isPatientProfileIncomplete } from '../context/UserContext';
import BottomTabNavigator from './BottomTabNavigator';
import DoctorTabNavigator from './DoctorTabNavigator';
import StaffTabNavigator from './StaffTabNavigator';
import AdminTabNavigator from './AdminTabNavigator';
import CompleteProfileScreen from '../screens/auth/CompleteProfileScreen';
import { resetToRoute } from './navigationRef';

const RoleBasedNavigator = () => {
  const { user, logout } = useUser();

  if (!user) {
    return null;
  }

  const role = String(user.role || user.userType || '').toLowerCase();

  switch (role) {
    case 'doctor':
      return <DoctorTabNavigator />;

    case 'staff':
    case 'clinic_staff':
    case 'receptionist':
    case 'clinic':
    case 'nurse':
    case 'pharmacy':
    case 'lab':
      return <StaffTabNavigator />;

    case 'admin':
    case 'superadmin':
      return <AdminTabNavigator />;

    case 'patient':
    case 'user':
    case 'customer':
      if (isPatientProfileIncomplete(user)) {
        return <CompleteProfileScreen />;
      }
      return <BottomTabNavigator />;

    default:
      console.warn(`Unrecognized user role "${role}". Directing to safety fallback.`);
      return (
        <View style={styles.unknownRoleContainer}>
          <Text style={styles.errorTitle}>Invalid Account Role</Text>
          <Text style={styles.errorSub}>
            Your account role ({user.role || 'Unknown'}) is not authorized for portal access.
          </Text>
          <TouchableOpacity
            style={styles.logoutBtn}
            onPress={async () => {
              await logout();
              resetToRoute('Welcome');
            }}
          >
            <Text style={styles.logoutBtnText}>Return to Login</Text>
          </TouchableOpacity>
        </View>
      );
  }
};

const styles = StyleSheet.create({
  unknownRoleContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#0F172A',
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#EF4444',
    marginBottom: 8,
  },
  errorSub: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 24,
  },
  logoutBtn: {
    backgroundColor: '#0D9488',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  logoutBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});

export default RoleBasedNavigator;
