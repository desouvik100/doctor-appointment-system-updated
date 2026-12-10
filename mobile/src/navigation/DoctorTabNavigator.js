import { renderRoleTabBar } from '../components/layout/RoleTabBar';


import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import DoctorDashboardScreen from '../screens/doctor/DoctorDashboardScreen';
  // XXX needs optimization
import DoctorAppointmentsScreen from '../screens/doctor/DoctorAppointmentsScreen';
import DoctorPatientsScreen from '../screens/doctor/DoctorPatientsScreen';
import DoctorAppointmentDetailScreen from '../screens/doctor/DoctorAppointmentDetailScreen';
import DoctorPatientDetailScreen from '../screens/doctor/DoctorPatientDetailScreen';
import DoctorPrescriptionsScreen from '../screens/doctor/DoctorPrescriptionsScreen';
import DoctorCreatePrescriptionScreen from '../screens/doctor/DoctorCreatePrescriptionScreen';
import DoctorScheduleScreen from '../screens/doctor/DoctorScheduleScreen';
import DoctorWalletScreen from '../screens/doctor/DoctorWalletScreen';
import DoctorEMRScreen from '../screens/doctor/DoctorEMRScreen';
import DoctorSupportScreen from '../screens/doctor/DoctorSupportScreen';
import DoctorQueueScreen from '../screens/doctor/DoctorQueueScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import NotificationsScreen from '../screens/notifications/NotificationsScreen';
import NotificationSettingsScreen from '../screens/profile/NotificationSettingsScreen';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

const DoctorDashboardStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DoctorDashboardMain" component={DoctorDashboardScreen} />
      <Stack.Screen name="DoctorAppointmentDetail" component={DoctorAppointmentDetailScreen} />
      <Stack.Screen name="DoctorPatientDetail" component={DoctorPatientDetailScreen} />
      <Stack.Screen name="DoctorPrescriptions" component={DoctorPrescriptionsScreen} />
      <Stack.Screen name="DoctorCreatePrescription" component={DoctorCreatePrescriptionScreen} />
      <Stack.Screen name="DoctorSchedule" component={DoctorScheduleScreen} />
      <Stack.Screen name="DoctorWallet" component={DoctorWalletScreen} />
      <Stack.Screen name="DoctorEMR" component={DoctorEMRScreen} />
      <Stack.Screen name="DoctorSupport" component={DoctorSupportScreen} />
      <Stack.Screen name="DoctorQueue" component={DoctorQueueScreen} />
    </Stack.Navigator>
  );
};

const AppointmentsStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DoctorAppointmentsMain" component={DoctorAppointmentsScreen} />
      <Stack.Screen name="DoctorAppointmentDetail" component={DoctorAppointmentDetailScreen} />
      <Stack.Screen name="DoctorPatientDetail" component={DoctorPatientDetailScreen} />
      <Stack.Screen name="DoctorCreatePrescription" component={DoctorCreatePrescriptionScreen} />
    </Stack.Navigator>
  );
};
const PatientsStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="DoctorPatientsMain" component={DoctorPatientsScreen} />
      <Stack.Screen name="DoctorPatientDetail" component={DoctorPatientDetailScreen} />
      <Stack.Screen name="DoctorCreatePrescription" component={DoctorCreatePrescriptionScreen} />
    </Stack.Navigator>
  );
};

const ProfileStack = () => {
  return (
   <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="ProfileMain" component={ProfileScreen} />
      <Stack.Screen name="Notifications" component={NotificationsScreen} />
      <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} />
    </Stack.Navigator>
  );
};

const DoctorTabNavigator = () => {
  return (
   <Tab.Navigator tabBar={renderRoleTabBar} screenOptions={{ headerShown: false }}>
     <Tab.Screen name="Dashboard" component={DoctorDashboardStack} />
      <Tab.Screen name="Appointments" component={AppointmentsStack} />
     <Tab.Screen name="Patients" component={PatientsStack} />
      <Tab.Screen name="Profile" component={ProfileStack} />
    </Tab.Navigator>
  );
};

export default DoctorTabNavigator;
