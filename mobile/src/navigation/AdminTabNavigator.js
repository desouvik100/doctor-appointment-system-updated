import RoleTabBar from '../components/layout/RoleTabBar';


import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import AdminDashboardScreen from '../screens/admin/AdminDashboardScreen';
import AdminDoctorsScreen from '../screens/admin/AdminDoctorsScreen';
import AdminStaffScreen from '../screens/admin/AdminStaffScreen';
import AdminClinicsScreen from '../screens/admin/AdminClinicsScreen';
import AdminUsersScreen from '../screens/admin/AdminUsersScreen';
import AdminAppointmentsScreen from '../screens/admin/AdminAppointmentsScreen';
import AdminWalletScreen from '../screens/admin/AdminWalletScreen';
import AdminCouponsScreen from '../screens/admin/AdminCouponsScreen';
import AdminReportsScreen from '../screens/admin/AdminReportsScreen';
import AdminApprovalsScreen from '../screens/admin/AdminApprovalsScreen';
import AdminDoctorDetailScreen from '../screens/admin/AdminDoctorDetailScreen';
import AdminUserDetailScreen from '../screens/admin/AdminUserDetailScreen';
import AdminClinicDetailScreen from '../screens/admin/AdminClinicDetailScreen';
import AdminAppointmentDetailScreen from '../screens/admin/AdminAppointmentDetailScreen';
import AdminAddDoctorScreen from '../screens/admin/AdminAddDoctorScreen';
import AdminEditDoctorScreen from '../screens/admin/AdminEditDoctorScreen';
import AdminAddClinicScreen from '../screens/admin/AdminAddClinicScreen';
import AdminEditClinicScreen from '../screens/admin/AdminEditClinicScreen';
import AdminSupportTicketsScreen from '../screens/admin/AdminSupportTicketsScreen';
import AdminAuditLogsScreen from '../screens/admin/AdminAuditLogsScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();
const AdminDashboardStack = () => {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AdminDashboardMain" component={AdminDashboardScreen} />
      <Stack.Screen name="AdminDoctors" component={AdminDoctorsScreen} />
      <Stack.Screen name="AdminStaff" component={AdminStaffScreen} />
      <Stack.Screen name="AdminClinics" component={AdminClinicsScreen} />
     <Stack.Screen name="AdminUsers" component={AdminUsersScreen} />
      <Stack.Screen name="AdminAppointments" component={AdminAppointmentsScreen} />
      <Stack.Screen name="AdminWallet" component={AdminWalletScreen} />
      <Stack.Screen name="AdminCoupons" component={AdminCouponsScreen} />
      <Stack.Screen name="AdminReports" component={AdminReportsScreen} />
     <Stack.Screen name="AdminApprovals" component={AdminApprovalsScreen} />
      <Stack.Screen name="AdminSupportTickets" component={AdminSupportTicketsScreen} />
      <Stack.Screen name="AdminAuditLogs" component={AdminAuditLogsScreen} />
      <Stack.Screen name="AdminDoctorDetail" component={AdminDoctorDetailScreen} />
     <Stack.Screen name="AdminUserDetail" component={AdminUserDetailScreen} />
      <Stack.Screen name="AdminClinicDetail" component={AdminClinicDetailScreen} />
      <Stack.Screen name="AdminAppointmentDetail" component={AdminAppointmentDetailScreen} />
      <Stack.Screen name="AdminAddDoctor" component={AdminAddDoctorScreen} />
      <Stack.Screen name="AdminEditDoctor" component={AdminEditDoctorScreen} />
      <Stack.Screen name="AdminAddClinic" component={AdminAddClinicScreen} />
      <Stack.Screen name="AdminEditClinic" component={AdminEditClinicScreen} />
    </Stack.Navigator>
  );
};

const AdminTabNavigator = () => {
  return (
    <Tab.Navigator tabBar={RoleTabBar} screenOptions={{ headerShown: false }}>
      <Tab.Screen name="Dashboard" component={AdminDashboardStack} />
  // NOTE: temporary workaround
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
};

export default AdminTabNavigator;
