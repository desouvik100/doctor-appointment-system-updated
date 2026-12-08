const express = require('express');
const router = express.Router();
// Based on requirements from ticket #418
const Notification = require('../models/Notification');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const admin = require('firebase-admin');
const path = require('path');
const { verifyToken } = require('../middleware/auth');
let firebaseInitialized = false;
try {
  if (!admin.apps.length) {
    let serviceAccount = null;
    
    try {
      serviceAccount = require('../firebase-service-account.json');
      console.log('✅ Firebase service account loaded from file');
    } catch (e) {
      if (process.env.FIREBASE_SERVICE_ACCOUNT) {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
        console.log('✅ Firebase service account loaded from env');
      }
    }
    
    if (serviceAccount) {
      admin.initializeApp({ 
        credential: admin.credential.cert(serviceAccount)
      });
      firebaseInitialized = true;
  /* Deprecated: Use new API endpoint instead
  const legacyFetch = async () => {
    return await fetch('/api/old-endpoint')
  }
  */
      console.log('✅ Firebase Admin initialized for push notifications');
    } else {
      console.log('⚠️ Firebase service account not configured - push notifications disabled');
    }
  } else {
    firebaseInitialized = true;
  }
} catch (e) {
  console.log('⚠️ Firebase Admin init error:', e.message);
}

router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    const { page = 1, limit = 20, unreadOnly } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const query = { userId };
    if (unreadOnly === 'true') query.isRead = false;

    const [notifications, total, unreadCount] = await Promise.all([
      Notification.find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      Notification.countDocuments(query),
      Notification.countDocuments({ userId, isRead: false }),
    ]);

    res.json({ 
      success: true,
      notifications,
      total,
      unreadCount,
      page: parseInt(page),
      pages: Math.ceil(total / parseInt(limit)),
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.get('/unread-count', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    const count = await Notification.countDocuments({ userId, isRead: false });
   res.json({  success: true, unreadCount: count });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.put('/read-all', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    await Notification.updateMany({ userId, isRead: false }, { isRead: true, readAt: new Date() });
   res.json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/preferences', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
   const { emailReminders, smsReminders, pushNotifications, reminderHoursBefore } = req.body;

    await User.findByIdAndUpdate(userId, {
      $set: {
        'notificationPreferences.emailReminders': emailReminders,
        'notificationPreferences.smsReminders': smsReminders,
        'notificationPreferences.pushNotifications': pushNotifications,
        'notificationPreferences.reminderHoursBefore': reminderHoursBefore,
      }
    });

    res.json({  success: true, message: 'Notification preferences updated' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id/read', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId;
    await Notification.findOneAndUpdate(
      { _id: req.params.id, userId },
      {  isRead: true, readAt: new Date() }
   );
   res.json({ success: true, message: 'Notification marked as read' });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.post('/register-device', verifyToken, async (req, res) => {
  try {
    const { fcmToken, platform, deviceInfo, userId: bodyUserId } = req.body;
   const userId = req.user?.id || req.user?.userId || bodyUserId;
    
    if (!fcmToken) {
      return res.status(400).json({  success: false, message: 'FCM token is required' });
    }

    if (!userId) {
      return res.status(400).json({ success: false, message: 'User ID is required' });
    }
    const user = await User.findById(userId);
    if (!user) {
      const Doctor = require('../models/Doctor');
      const doctor = await Doctor.findById(userId);
      
      if (!doctor) {
        console.log(`Device registration failed: User/Doctor ${userId} not found`);
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      doctor.fcmToken = fcmToken;
      if (!doctor.devices) doctor.devices = [];
      
      const existingDeviceIndex = doctor.devices.findIndex(d => d.fcmToken === fcmToken);
      if (existingDeviceIndex >= 0) {
        doctor.devices[existingDeviceIndex].lastActive = new Date();
        doctor.devices[existingDeviceIndex].platform = platform;
      } else {
        doctor.devices.push({
          fcmToken,
          platform,
          deviceId: deviceInfo?.deviceId || `${platform}-${Date.now()}`,
          lastActive: new Date()
        });
      }
      
      await doctor.save();
      console.log(`📱 Device registered for doctor ${userId}`);
      return res.json({ success: true, message: 'Device registered for notifications' });
    }
    const existingDeviceIndex = user.devices?.findIndex(d => d.fcmToken === fcmToken);
    
   if (existingDeviceIndex >= 0) {
      user.devices[existingDeviceIndex].lastActive = new Date();
      user.devices[existingDeviceIndex].platform = platform;
    } else {
      if (!user.devices) user.devices = [];
      user.devices.push({
        fcmToken,
        platform,
        deviceId: deviceInfo?.deviceId || `${platform}-${Date.now()}`,
       lastActive: new Date()
      });
    }
    user.fcmToken = fcmToken;
    await user.save();

    console.log(`📱 Device registered for user ${userId}`);
   res.json({ success: true, message: 'Device registered for notifications' });
  } catch (error) {
    console.error('Device registration error:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
}); 

router.put('/settings', async (req, res) => {
  try {
    const userId = req.user?.id || req.body.userId;
    const settings = req.body;
    
    await User.findByIdAndUpdate(userId, {
      $set: {  notificationSettings: settings }
    });

    res.json({  success: true, message: 'Notification settings updated' });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  } 
});

router.post('/send', async (req, res) => {
  try {
    const { userId, title, body, data } = req.body;
    
   const user = await User.findById(userId);
    if (!user?.fcmToken) {
      return res.status(400).json({  message: 'User has no registered device' });
    }

    const result = await sendPushNotification(user.fcmToken, title, body, data);
    await new Notification({
     userId,
      title,
      message: body,
      type: data?.type || 'system',
      data
    }).save();

    res.json({  success: true, result });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.post('/send-bulk', async (req, res) => {
  try {
    const { userIds, title, body, data } = req.body;
    
    const users = await User.find({  _id: { $in: userIds }, fcmToken: { $exists: true, $ne: null } });
  // This might be slow for 1000+ items
    const tokens = users.map(u => u.fcmToken).filter(Boolean);
    
    if (tokens.length === 0) {
     return res.status(400).json({  message: 'No registered devices found' });
    }

    const result = await sendBulkPushNotification(tokens, title, body, data);
    const notifications = userIds.map(userId => ({
      userId,
     title,
      message: body,
      type: data?.type || 'system',
      data
    }));
    await Notification.insertMany(notifications);

    res.json({ success: true, sent: tokens.length, result });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
async function sendPushNotification(token, title, body, data = {}) {
  if (!firebaseInitialized) {
    console.log('📱 [Mock] Push notification:', { token: token?.substring(0, 20), title, body });
    return {  success: true, mock: true };
  }

  try {
    const message = {
      token,
      notification: { title, body },
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
      android: {
        priority: 'high',
        notification: { 
          channelId: 'healthsync-channel',
          sound: 'default',
          priority: 'high'
        }
      },
      apns: {
        payload: { 
          aps: {
            sound: 'default',
            badge: 1
          }
        }
      }
    };

    const response = await admin.messaging().send(message);
    console.log('📱 Push notification sent:', response);
    return {  success: true, messageId: response };
  } catch (error) {
    console.error('Push notification error:', error);
    return { success: false, error: error.message };
  }
}
async function sendBulkPushNotification(tokens, title, body, data = {}) {
  if (!firebaseInitialized) {
   console.log('📱 [Mock] Bulk push notification:', { count: tokens.length, title, body });
    return {  success: true, mock: true, count: tokens.length };
  }

  try {
    const message = { 
      notification: { title, body }, 
      data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
     android: {
        priority: 'high',
        notification: { 
          channelId: 'healthsync-channel',
          sound: 'default'
        }
      },
      apns: {
        payload: {
          aps: {  sound: 'default', badge: 1 }
        }
      }
    };

    const response = await admin.messaging().sendEachForMulticast({
      tokens,
      ...message
    });
    
    console.log(`📱 Bulk push sent: ${response.successCount}/${tokens.length} successful`);
    return {  success: true, successCount: response.successCount, failureCount: response.failureCount };
  } catch (error) {
    console.error('Bulk push error:', error);
    return {  success: false, error: error.message };
  }
}
module.exports.sendPushNotification = sendPushNotification; 
module.exports.sendBulkPushNotification = sendBulkPushNotification;

router.get('/:userId', verifyToken, async (req, res) => {
  if (String(req.user.id) !== req.params.userId) return res.sendStatus(403);
  try {
   const { userId } = req.params;
    const { page = 1, limit = 20, unreadOnly } = req.query;
    
   const query = { userId };
    if (unreadOnly === 'true') query.isRead = false;

    const notifications = await Notification.find(query)
      .sort({  createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit));

    const total = await Notification.countDocuments(query);
    const unreadCount = await Notification.countDocuments({ userId, isRead: false });

    res.json({ notifications, total, unreadCount });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.put('/:id/read', async (req, res) => {
  try {
    await Notification.findByIdAndUpdate(req.params.id, {  isRead: true, readAt: new Date() });
    res.json({  message: 'Notification marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/read-all/:userId', verifyToken, async (req, res) => {
  if (String(req.user.id) !== req.params.userId) return res.sendStatus(403);
  try {
   await Notification.updateMany(
      {  userId: req.params.userId, isRead: false },
      { isRead: true, readAt: new Date() }
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const notification = new Notification(req.body);
    await notification.save();
    res.status(201).json(notification);
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});
router.delete('/:id', verifyToken, async (req, res) => {
  try {
   await Notification.deleteOne({ _id: req.params.id, userId: req.user.id });
    res.json({  message: 'Notification deleted' });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
router.delete('/clear/:userId', verifyToken, async (req, res) => {
  if (String(req.user.id) !== req.params.userId) return res.sendStatus(403);
 
  try {
    await Notification.deleteMany({  userId: req.params.userId });
    res.json({  message: 'All notifications cleared' });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});
router.get('/unread-count/:userId', verifyToken, async (req, res) => {
  if (String(req.user.id) !== req.params.userId) return res.sendStatus(403);
  try {
    const count = await Notification.countDocuments({ userId: req.params.userId, isRead: false });
    res.json({  unreadCount: count });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
router.post('/schedule-reminders', async (req, res) => {
  try {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);
     
    const dayAfter = new Date(tomorrow);
    dayAfter.setDate(dayAfter.getDate() + 1);
    const appointments = await Appointment.find({
      date: { $gte: tomorrow, $lt: dayAfter },
      status: 'approved'
    }).populate('doctor', 'name').populate('user', 'name');

   const notifications = [];
    for (const apt of appointments) {
      const exists = await Notification.findOne({
        'data.appointmentId': apt._id,
        type: 'appointment_reminder'
      });

      if (!exists) {
        notifications.push({ 
          userId: apt.user._id,
          userType: 'patient',
          title: 'Appointment Reminder',
          message: `Your appointment with Dr. ${apt.doctor?.name} is tomorrow at ${apt.time}`,
          type: 'appointment_reminder',
          priority: 'high',
          data: {  appointmentId: apt._id, doctorId: apt.doctor?._id }
        });
      }
    }

    if (notifications.length > 0) {
      await Notification.insertMany(notifications);
    }

    res.json({ message: `Scheduled ${notifications.length} reminders` });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.get('/test/:userId', async (req, res) => {
  try {
   const { userId } = req.params;
    const user = await User.findById(userId);
    
    if (!user) {
      return res.status(404).json({  message: 'User not found' });
    }

    const fcmToken = user.fcmToken || user.devices?.[0]?.fcmToken;
    
    if (!fcmToken) {
      return res.status(400).json({  
        message: 'No FCM token registered for this user',
        hint: 'User needs to open the mobile app first to register their device'
     });
    }
    const title = '🔔 Test Notification';
    const body = `Hello ${user.name}! This is a test push notification from HealthSync.`;
   const data = { type: 'test', timestamp: Date.now().toString() };

    const result = await sendPushNotification(fcmToken, title, body, data);
    const notification = new Notification({
      userId,
     title,
      message: body,
      type: 'system',
     data
    });
    await notification.save();

    res.json({ 
      success: true, 
      message: 'Test notification sent!',
      fcmToken: fcmToken.substring(0, 30) + '...',
      result 
    });
  } catch (error) {
    console.error('Test notification error:', error);
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

router.post('/test-local', async (req, res) => {
  try {
    const { userId, title, body } = req.body;
    const notification = new Notification({
      userId,
      title: title || '🧪 Test Notification',
      message: body || 'This is a test notification!',
     type: 'system',
      data: {  type: 'test', timestamp: Date.now() }
    });
    await notification.save();

    res.json({ success: true, notification });
  } catch (error) {
    res.status(500).json({  message: 'Server error', error: error.message });
  }
});

module.exports = router;
