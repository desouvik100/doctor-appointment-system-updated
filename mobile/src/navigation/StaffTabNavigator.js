import RoleTabBar from '../components/layout/RoleTabBar';


import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import StaffDashboardScreen from '../screens/staff/StaffDashboardScreen';
import StaffAppointmentsScreen from '../screens/staff/StaffAppointmentsScreen';
import StaffQueueScreen from '../screens/staff/StaffQueueScreen';
import StaffPatientsScreen from '../screens/staff/StaffPatientsScreen';
import StaffPatientDetailScreen from '../screens/staff/StaffPatientDetailScreen'; 
import StaffDoctorsScreen from '../screens/staff/StaffDoctorsScreen';
import StaffDoctorFormScreen from '../screens/staff/StaffDoctorFormScreen';
import StaffBookAppointmentScreen from '../screens/staff/StaffBookAppointmentScreen';
import StaffAppointmentDetailScreen from '../screens/staff/StaffAppointmentDetailScreen';
import StaffEMRScreen from '../screens/staff/StaffEMRScreen';
import StaffRegisterPatientScreen from '../screens/staff/StaffRegisterPatientScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import NotificationsScreen from '../screens/notifications/NotificationsScreen';
import NotificationSettingsScreen from '../screens/profile/NotificationSettingsScreen';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();
const StaffDashboardStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="StaffDashboardMain" component={StaffDashboardScreen} />
      <Stack.Screen name="StaffQueue" component={StaffQueueScreen} />
      <Stack.Screen name="StaffPatients" component={StaffPatientsScreen} />
     <Stack.Screen name="StaffPatientDetail" component={StaffPatientDetailScreen} />
      <Stack.Screen name="StaffDoctors" component={StaffDoctorsScreen} />
      <Stack.Screen name="StaffDoctorForm" component={StaffDoctorFormScreen} />
      <Stack.Screen name="StaffBookAppointment" component={StaffBookAppointmentScreen} />
      <Stack.Screen name="StaffAppointmentDetail" component={StaffAppointmentDetailScreen} />
      <Stack.Screen name="StaffEMR" component={StaffEMRScreen} />
      <Stack.Screen name="StaffRegisterPatient" component={StaffRegisterPatientScreen} />
    </Stack.Navigator>
  );
};
const AppointmentsStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="StaffAppointmentsMain" component={StaffAppointmentsScreen} />
      <Stack.Screen name="StaffAppointmentDetail" component={StaffAppointmentDetailScreen} />
      <Stack.Screen name="StaffBookAppointment" component={StaffBookAppointmentScreen} />
      <Stack.Screen name="StaffPatientDetail" component={StaffPatientDetailScreen} />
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

const StaffTabNavigator = () => {
  return (
    <Tab.Navigator tabBar={RoleTabBar} screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Dashboard" component={StaffDashboardStack} />
      <Tab.Screen name="Appointments" component={AppointmentsStack} />
      <Tab.Screen name="Profile" component={ProfileStack} />
    </Tab.Navigator>
  );
};

export default StaffTabNavigator;
