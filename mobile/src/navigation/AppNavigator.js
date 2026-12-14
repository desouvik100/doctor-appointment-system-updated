

import React from 'react';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createStackNavigator, CardStyleInterpolators } from '@react-navigation/stack';
import { navigationRef, flushPendingNavigationReset } from './navigationRef';

import LoginScreen from '../screens/auth/LoginScreen';
import RegisterScreen from '../screens/auth/RegisterScreen';
import CompleteProfileScreen from '../screens/auth/CompleteProfileScreen';
import LinkGoogleAccountScreen from '../screens/auth/LinkGoogleAccountScreen';
import OTPVerificationScreen from '../screens/auth/OTPVerificationScreen';
import AccountFlowScreen from '../screens/auth/AccountFlowScreen';
import VerifyOTPScreen from '../screens/auth/VerifyOTPScreen';
import ResetPasswordScreen from '../screens/auth/ResetPasswordScreen';
import RoleSelectionScreen from '../screens/auth/RoleSelectionScreen';
import DoctorLoginScreen from '../screens/auth/DoctorLoginScreen';
import StaffLoginScreen from '../screens/auth/StaffLoginScreen';
import AdminLoginScreen from '../screens/auth/AdminLoginScreen';
import RoleBasedNavigator from './RoleBasedNavigator';
import BookingScreen from '../screens/booking/BookingScreen';
import AppointmentTypeScreen from '../screens/booking/AppointmentTypeScreen';
import SlotSelectionScreen from '../screens/booking/SlotSelectionScreen';
import ConfirmDetailsScreen from '../screens/booking/ConfirmDetailsScreen';
import PaymentScreen from '../screens/booking/PaymentScreen';
import RazorpayPaymentScreen from '../screens/booking/RazorpayPaymentScreen';
import ConfirmationScreen from '../screens/booking/ConfirmationScreen';
import DoctorProfileScreen from '../screens/doctors/DoctorProfileScreen';
import DoctorSearchScreen from '../screens/doctors/DoctorSearchScreen';
import AppointmentDetailsScreen from '../screens/appointments/AppointmentDetailsScreen';
import RescheduleScreen from '../screens/appointments/RescheduleScreen';
import VideoConsultScreen from '../screens/services/VideoConsultScreen';
import VideoConsultationScreen from '../screens/appointments/VideoConsultationScreen';
import LabTestsScreen from '../screens/services/LabTestsScreen';
import LabTestPaymentScreen from '../screens/services/LabTestPaymentScreen';
import LabTestConfirmationScreen from '../screens/services/LabTestConfirmationScreen';
import MedicineScreen from '../screens/services/MedicineScreen';
import RecordsScreen from '../screens/services/RecordsScreen';
import EmergencyScreen from '../screens/services/EmergencyScreen';
import MedicalImagingScreen from '../screens/services/MedicalImagingScreen';
import EditProfileScreen from '../screens/profile/EditProfileScreen';
import ProfileScreen from '../screens/profile/ProfileScreen';
import RewardsScreen from '../screens/profile/RewardsScreen';
import PaymentMethodsScreen from '../screens/profile/PaymentMethodsScreen';
import HealthReportsScreen from '../screens/profile/HealthReportsScreen';
import FamilyMembersScreen from '../screens/profile/FamilyMembersScreen';
import { 
  MedicalTimelineScreen, 
  PrescriptionViewScreen, 
  UploadReportScreen, 
  VitalsHistoryScreen, 
  ReportDetailsScreen 
} from '../screens/records';
import InsuranceScreen from '../screens/profile/InsuranceScreen';
import NotificationSettingsScreen from '../screens/profile/NotificationSettingsScreen';
import NotificationsScreen from '../screens/notifications/NotificationsScreen';
import WalletScreen from '../screens/profile/WalletScreen';
import AuthGate from '../components/AuthGate';
import { UserProvider, useUser, isPatientProfileIncomplete } from '../context/UserContext';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { SocketProvider } from '../context/SocketContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import OnboardingScreen from '../screens/onboarding/OnboardingScreen';

const Stack = createStackNavigator();

const PUBLIC_ROUTES = new Set([
  'Onboarding',
  'Welcome',
  'RoleSelection',
  'Login',
  'Register',
  'LinkGoogleAccount',
  'OTPVerification',
  'ForgotPassword',
  'AccountFlow',
  'VerifyOTP',
  'ResetPassword',
  'DoctorLogin',
  'StaffLogin',
  'AdminLogin',
]);

const AppContent = () => {
  const { user, isLoggedIn } = useUser();
  const { colors, isDarkMode } = useTheme();
  const [completedOnboarding, setCompletedOnboarding] = React.useState(false);
  const [onboardingLoading, setOnboardingLoading] = React.useState(true);
  const requiresProfileCompletion = isLoggedIn && isPatientProfileIncomplete(user);

  React.useEffect(() => {
    const checkOnboarding = async () => {
      try {
        const val = await AsyncStorage.getItem('has_completed_onboarding');
        setCompletedOnboarding(val === 'true');
      } catch (error) {
        console.log('Error loading onboarding state:', error);
      } finally {
        setOnboardingLoading(false);
     }
    };
    checkOnboarding();
  }, []);

  React.useEffect(() => {
    if (!onboardingLoading && !isLoggedIn && navigationRef.isReady()) {
      const currentRoute = navigationRef.getCurrentRoute()?.name;
      if (currentRoute && !PUBLIC_ROUTES.has(currentRoute)) {
        navigationRef.reset({ index: 0, routes: [{ name: 'Welcome' }] });
      }
    }
  }, [isLoggedIn, onboardingLoading]);

  React.useEffect(() => {
    if (!onboardingLoading && requiresProfileCompletion && navigationRef.isReady()) {
      const currentRoute = navigationRef.getCurrentRoute()?.name;
      if (currentRoute && currentRoute !== 'CompleteProfile') {
        navigationRef.reset({ index: 0, routes: [{ name: 'CompleteProfile' }] });
      }
    }
  }, [requiresProfileCompletion, onboardingLoading]);

  if (onboardingLoading) {
    return null;  
  }

  const getInitialRoute = () => {
    if (requiresProfileCompletion) return 'CompleteProfile';
    if (isLoggedIn) return 'Main';
    if (!completedOnboarding) return 'Onboarding';
    return 'Welcome';
  };
 

  const baseTheme = isDarkMode ? DarkTheme : DefaultTheme;

  return (
    <NavigationContainer
      ref={navigationRef}
      onReady={flushPendingNavigationReset}
      onStateChange={() => {
        if (requiresProfileCompletion && navigationRef.isReady()) {
          const currentRoute = navigationRef.getCurrentRoute()?.name;
          if (currentRoute && currentRoute !== 'CompleteProfile') {
            navigationRef.reset({ index: 0, routes: [{ name: 'CompleteProfile' }] });
          }
        }
      }}
      theme={{
        ...baseTheme,
        dark: isDarkMode,
        colors: {
          ...baseTheme.colors,
          primary: colors.primary,
          background: colors.background,
          card: colors.backgroundCard,
          text: colors.textPrimary,
          border: colors.surfaceBorder,
          notification: colors.accent,
        },
      }}
    >
      <Stack.Navigator
        key={requiresProfileCompletion ? 'incomplete-profile-stack' : 'standard-stack'}
        screenOptions={{
          headerShown: false,
          cardStyle: { backgroundColor: colors.background },
          cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
        }}
        initialRouteName={getInitialRoute()}
      >
        {requiresProfileCompletion ? (
          <Stack.Screen
            name="CompleteProfile"
            component={CompleteProfileScreen}
            options={{ gestureEnabled: false }}
          />
        ) : (
          <>
            <Stack.Screen name="Onboarding" component={OnboardingScreen} />
            <Stack.Screen name="Welcome" component={RoleSelectionScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen
              name="CompleteProfile"
              component={CompleteProfileScreen}
              options={{ gestureEnabled: false }}
            />
            <Stack.Screen name="LinkGoogleAccount" component={LinkGoogleAccountScreen} />
        <Stack.Screen name="OTPVerification" component={OTPVerificationScreen} />
        <Stack.Screen name="ForgotPassword" component={AccountFlowScreen} />
        <Stack.Screen name="AccountFlow" component={AccountFlowScreen} />
        <Stack.Screen name="VerifyOTP" component={VerifyOTPScreen} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="RoleSelection" component={RoleSelectionScreen} />
        <Stack.Screen name="DoctorLogin" component={DoctorLoginScreen} />
        <Stack.Screen name="StaffLogin" component={StaffLoginScreen} />
        <Stack.Screen name="AdminLogin" component={AdminLoginScreen} />
        <Stack.Screen name="Main" component={RoleBasedNavigator} />
        <Stack.Screen name="DoctorSearch" component={DoctorSearchScreen} />
        <Stack.Screen name="DoctorSearchScreen" component={DoctorSearchScreen} />
        <Stack.Screen name="DoctorProfile" component={DoctorProfileScreen} />
        <Stack.Screen name="AppointmentType" component={AppointmentTypeScreen} />
        <Stack.Screen name="Booking" component={BookingScreen} />
        <Stack.Screen name="SlotSelection" component={SlotSelectionScreen} />
        <Stack.Screen name="ConfirmDetails" component={ConfirmDetailsScreen} />
        <Stack.Screen name="Payment" component={PaymentScreen} />
        <Stack.Screen name="RazorpayPayment" component={RazorpayPaymentScreen} />
        <Stack.Screen name="BookingConfirmation" component={ConfirmationScreen} />
        <Stack.Screen name="AppointmentDetails" component={AppointmentDetailsScreen} />
        <Stack.Screen name="Reschedule" component={RescheduleScreen} />
        <Stack.Screen name="VideoConsult" component={VideoConsultScreen} />
        <Stack.Screen name="VideoCall" component={VideoConsultationScreen} />
        <Stack.Screen name="LabTests" component={LabTestsScreen} />
        <Stack.Screen name="LabTestPayment" component={LabTestPaymentScreen} />
        <Stack.Screen name="LabTestConfirmation" component={LabTestConfirmationScreen} />
        <Stack.Screen name="Medicine" component={MedicineScreen} />
        <Stack.Screen name="Records" component={RecordsScreen} />
        <Stack.Screen name="Emergency" component={EmergencyScreen} />
        <Stack.Screen name="MedicalImaging" component={MedicalImagingScreen} />
        <Stack.Screen name="EditProfile" component={EditProfileScreen} />
        <Stack.Screen name="Profile" component={ProfileScreen} />
        <Stack.Screen name="Rewards" component={RewardsScreen} />
        <Stack.Screen name="PaymentMethods" component={PaymentMethodsScreen} />
        <Stack.Screen name="HealthReports" component={HealthReportsScreen} />
        <Stack.Screen name="FamilyMembers" component={FamilyMembersScreen} />
        <Stack.Screen name="MedicalTimeline" component={MedicalTimelineScreen} />
        <Stack.Screen name="PrescriptionView" component={PrescriptionViewScreen} />
        <Stack.Screen name="UploadReport" component={UploadReportScreen} />
        <Stack.Screen name="VitalsHistory" component={VitalsHistoryScreen} />
        <Stack.Screen name="ReportDetails" component={ReportDetailsScreen} />
       <Stack.Screen name="Insurance" component={InsuranceScreen} />
        <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} />
            <Stack.Screen name="Wallet" component={WalletScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const AppNavigator = () => {
  return (
    <ThemeProvider>
      <UserProvider>
        <SocketProvider>
          <AuthGate>
            <AppContent />
          </AuthGate>
        </SocketProvider>
      </UserProvider>
    </ThemeProvider>
  );
};

export default AppNavigator;
