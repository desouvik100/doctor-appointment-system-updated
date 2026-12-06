import { getAuthToken } from '../api/apiClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import apiClient from '../api/apiClient';
import { isExpoGo } from '../../utils/runtimeEnv';

let cachedNotifications = null;
const getNotificationsModule = () => {
  if (isExpoGo()) {
    return null;
  }
  if (cachedNotifications !== null) {
    return cachedNotifications;
  }
  try {
    cachedNotifications = require('expo-notifications');
    cachedNotifications.setNotificationHandler?.({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: true,
      }),
    });
  } catch {
    cachedNotifications = false;
  }
  return cachedNotifications || null;
};

class NotificationService {
  constructor() {
    this.initialized = false;
    this.fcmToken = null;
    this.useMockMode = isExpoGo();
    this.receivedSubscription = null;
    this.responseSubscription = null;
  }

  async initialize() {
    if (this.initialized) return;

    try {
      const Notifications = getNotificationsModule();
      this.useMockMode = !Notifications;

      if (Notifications && Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('healthsync-channel', {
          name: 'HealthSync Notifications',
          description: 'Notifications for appointments, reminders, and updates',
          importance: Notifications.AndroidImportance?.HIGH || 4,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#6C5CE7',
          sound: 'default',
        });
      }

      const authStatus = await this.requestPermission();
      if (authStatus) {
        const token = await this.getToken();
        if (token) {
          this.fcmToken = token;
          await this.registerTokenWithBackend(token);
        }
        this.setupMessageHandlers();
      }

      this.initialized = true;
      console.log('NotificationService initialized', { useMockMode: this.useMockMode });
    } catch (error) {
      console.log('Notification initialization skipped:', error?.message || error);
      this.useMockMode = true;
      this.initialized = true;
    }
  }

  async requestPermission() {
    try {
      const Notifications = getNotificationsModule();
      if (!Notifications) {
        return true;
      }

      const settings = await Notifications.getPermissionsAsync();
      let finalStatus = settings.status;
      if (finalStatus !== 'granted') {
        const req = await Notifications.requestPermissionsAsync();
        finalStatus = req.status;
      }
      return finalStatus === 'granted';
    } catch (error) {
      console.log('Permission request error:', error?.message || error);
      return false;
    }
  }

  async getToken() {
    try {
      const Notifications = getNotificationsModule();
      if (Notifications) {
        const devicePushToken = await Notifications.getDevicePushTokenAsync();
        if (devicePushToken?.data) {
          const token = String(devicePushToken.data);
          console.log('Push token obtained:', `${token.substring(0, 20)}...`);
          return token;
        }
      }

      const mockToken = `mock-fcm-${Platform.OS}-${Date.now()}`;
      console.log('Using mock FCM token:', mockToken);
      return mockToken;
    } catch (error) {
      const fallbackToken = `mock-fcm-${Platform.OS}-${Date.now()}`;
      console.log('Using fallback mock FCM token:', error?.message || fallbackToken);
      return fallbackToken;
    }
  }

  async registerTokenWithBackend(token) {
    try {
      await AsyncStorage.setItem('fcmToken', token);
      const userToken = await getAuthToken();
      const userData = await AsyncStorage.getItem('user');

      if (!userToken || !userData) {
        console.log('Device registration deferred: User not logged in');
        return;
      }

      const user = JSON.parse(userData);
      const userId = user?.id || user?._id;

      if (!userId) {
        console.log('Device registration skipped: No user ID available');
        return;
      }

      try {
        await apiClient.post('/notifications/register-device', {
          fcmToken: token,
          platform: Platform.OS,
          userId,
          deviceInfo: {
            os: Platform.OS,
            version: Platform.Version,
          },
        });
        console.log('FCM token registered for user:', userId);
      } catch {
        console.log('Device registration skipped (backend unavailable)');
      }
    } catch (error) {
      console.log('Token registration error (non-critical):', error.message);
    }
  }

  async registerDeviceAfterLogin(userId) {
    try {
      const token = this.fcmToken || (await AsyncStorage.getItem('fcmToken'));
      if (!token) {
        console.log('No FCM token available for registration');
        return;
      }

      try {
        await apiClient.post('/notifications/register-device', {
          fcmToken: token,
          platform: Platform.OS,
          userId,
          deviceInfo: {
            os: Platform.OS,
            version: Platform.Version,
          },
        });
        console.log('Device registered after login for user:', userId);
      } catch {
        console.log('Device registration after login skipped (backend unavailable)');
      }
    } catch (error) {
      console.log('Device registration after login failed (non-critical):', error.message);
    }
  }

  setupMessageHandlers() {
    const Notifications = getNotificationsModule();
    if (!Notifications) {
      console.log('Skipping message handlers setup - Expo Go / mock mode');
      return;
    }

    this.receivedSubscription?.remove?.();
    this.responseSubscription?.remove?.();

    this.receivedSubscription = Notifications.addNotificationReceivedListener((notification) => {
      const content = notification?.request?.content;
      this.handleForegroundMessage({
        notification: {
          title: content?.title,
          body: content?.body,
        },
        data: content?.data,
      });
    });

    this.responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const content = response?.notification?.request?.content;
        this.handleNotificationTap({
          data: content?.data,
        });
      }
    );
  }

  handleForegroundMessage(message) {
    console.log('Foreground message handled:', message);
  }

  handleBackgroundMessage(message) {
    console.log('Background message handled:', message);
  }

  handleNotificationTap(message) {
    const { data } = message || {};
    if (data) {
      AsyncStorage.setItem(
        'pendingNotificationNavigation',
        JSON.stringify({
          type: data.type,
          id: data.id || data.appointmentId || data.prescriptionId,
          timestamp: Date.now(),
        })
      ).catch(console.error);
    }
    console.log('Notification tap stored for navigation:', data);
  }

  async getPendingNavigation() {
    try {
      const pending = await AsyncStorage.getItem('pendingNotificationNavigation');
      if (pending) {
        await AsyncStorage.removeItem('pendingNotificationNavigation');
        const data = JSON.parse(pending);
        if (Date.now() - data.timestamp < 5 * 60 * 1000) {
          return data;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  async getNotificationSettings() {
    try {
      const settings = await AsyncStorage.getItem('notificationSettings');
      return settings ? JSON.parse(settings) : this.getDefaultSettings();
    } catch {
      return this.getDefaultSettings();
    }
  }

  getDefaultSettings() {
    return {
      appointments: true,
      reminders: true,
      promotions: false,
      healthTips: true,
      labResults: true,
      prescriptions: true,
      sound: true,
      vibration: true,
    };
  }

  async updateNotificationSettings(settings) {
    try {
      await AsyncStorage.setItem('notificationSettings', JSON.stringify(settings));
      const userToken = await getAuthToken();
      if (userToken) {
        await apiClient.put('/notifications/settings', settings).catch((err) => {
          console.log('Settings sync endpoint not available:', err.message);
        });
      }
    } catch (error) {
      console.error('Update settings error:', error);
    }
  }

  async showLocalNotification(title, body, data = {}) {
    const Notifications = getNotificationsModule();
    if (!Notifications) {
      console.log('Local notification (mock):', { title, body, data });
      return;
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
      },
      trigger: null,
    });
  }

  async scheduleLocalNotification(title, body, date, data = {}) {
    const Notifications = getNotificationsModule();
    if (!Notifications) {
      console.log('Scheduled notification (mock):', { title, body, date, data });
      return;
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
      },
      trigger: date instanceof Date ? { type: 'date', date } : null,
    });
  }

  async cancelAllNotifications() {
    const Notifications = getNotificationsModule();
    if (Notifications) {
      await Notifications.cancelAllScheduledNotificationsAsync();
    }
  }

  async cancelNotification(id) {
    const Notifications = getNotificationsModule();
    if (Notifications && id) {
      await Notifications.cancelScheduledNotificationAsync(String(id));
    }
  }

  async scheduleAppointmentReminder(appointment) {
    const settings = await this.getNotificationSettings();
    if (!settings.appointments || !settings.reminders) return;

    const appointmentDate = new Date(appointment.date);
    const reminderDate = new Date(appointmentDate.getTime() - 60 * 60 * 1000);

    if (reminderDate > new Date()) {
      await this.scheduleLocalNotification(
        'Appointment Reminder',
        `Your appointment with ${appointment.doctorName} is in 1 hour`,
        reminderDate,
        { type: 'appointment_reminder', appointmentId: appointment._id }
      );
    }
  }

  getStoredToken() {
    return this.fcmToken;
  }
}

export default new NotificationService();
