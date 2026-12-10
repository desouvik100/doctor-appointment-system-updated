import { palette } from '../../theme/palette';


// Working on this module - WIP
import React, { useState, useEffect, useCallback, useRef } from 'react';
  // const [tempData, setTempData] = useState(null); // unused for now
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  StatusBar, ActivityIndicator, TextInput, Alert, Image, Animated,
  BackHandler,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useUser } from '../../context/UserContext';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import apiClient from '../../services/api/apiClient';
import doctorService from '../../services/api/doctorService';
import { resolveDoctorFee, formatDoctorFee, calculateFeeBreakdown } from '../../utils/doctorFee';

const DateCell = React.memo(({ day, isSelected, onSelect }) => {
  const { colors, isDarkMode } = useTheme();
  const animatedValue = useRef(new Animated.Value(isSelected ? 1 : 0)).current;

  useEffect(() => {
   Animated.timing(animatedValue, {
      toValue: isSelected ? 1 : 0,
     duration: 220,
      useNativeDriver: false,
    }).start();
  }, [isSelected]);

  let backgroundColor = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.surface, colors.primary],
  });

  const textColor = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.textPrimary, '#FFFFFF'],
  });

  const textMutedColor = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [colors.textMuted, 'rgba(255, 255, 255, 0.8)'],
  });

  const scale = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.04],
  });

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <TouchableOpacity
        onPress={onSelect}
        activeOpacity={0.8}
      >
        <Animated.View
          style={[
            styles.dateCard,
            {

              backgroundColor,
              borderColor: isSelected ? colors.primary : (isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)'),
              borderWidth: 1.5,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 3 },
              shadowOpacity: isDarkMode ? 0.2 : 0.03,
              shadowRadius: 8,
              elevation: 1,
            },
           day.isSunday && { opacity: 0.35 },
          ]}
        >
          <Animated.Text style={[styles.dateDay, { color: textMutedColor }]}>{day.day}</Animated.Text>
          <Animated.Text style={[styles.dateNum, { color: textColor, fontWeight: isSelected ? '800' : '700' }]}>{day.date}</Animated.Text>
          <Animated.Text style={[styles.dateMonth, { color: textMutedColor }]}>{day.month}</Animated.Text>
         {day.isToday && !isSelected && (
            <View style={styles.todayDot}>
              <Text style={styles.todayDotText}>Today</Text>
            </View>
          )}
          {day.isSunday && (
            <Text style={[styles.closedBadge, { color: colors.error }]}>Closed</Text>
          )}
        </Animated.View>
     </TouchableOpacity>
    </Animated.View>
  );
});


const SlotSelectionScreen = ({ navigation, route }) => {
  const { doctor, doctorId: routeDoctorId } = route.params || {};
  const { user, setBookingDraft } = useUser();
  const { subscribe, isConnected } = useSocket();
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();

  const [currentDoctor, setCurrentDoctor] = useState(doctor || null);
  const [loading, setLoading] = useState(!doctor && !!(routeDoctorId || route.params?.doctorId));

  const formatToTwelveHour = (timeStr) => {
    if (!timeStr) return null;
    if (timeStr.includes('AM') || timeStr.includes('PM')) return timeStr;
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;
    const hours = parseInt(parts[0], 10);
    const minutesStr = parts[1];
    const ampm = hours >= 12 ? 'PM' : 'AM';
    const displayHours = hours % 12 === 0 ? 12 : hours % 12;
    return `${displayHours}:${minutesStr} ${ampm}`;
  };

  const getInitialDefaultDate = () => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (today.getDay() === 0) {
      today.setDate(today.getDate() + 1);
    }
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const revalidateBookingDate = (dateStr) => {
    if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      return getInitialDefaultDate();
    }
    const [y, m, d] = dateStr.split('-').map(Number);
    const parsed = new Date(y, m - 1, d);
    parsed.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (Number.isNaN(parsed.getTime()) || parsed < today || parsed.getDay() === 0) {
      return getInitialDefaultDate();
    }
    return dateStr;
  };

  const [consultationType, setConsultationType] = useState(route.params?.consultationType || null);
  const [step, setStep] = useState(route.params?.consultationType ? 2 : 1);
  const [selectedDate, setSelectedDate] = useState(revalidateBookingDate(route.params?.preselectedDate));
  const [reason, setReason] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState([]);
  const [urgencyLevel, setUrgencyLevel] = useState('normal');
  const [queueInfo, setQueueInfo] = useState(null);
  const [queueLoading, setQueueLoading] = useState(false);

  useEffect(() => {
    const fetchDoctor = async () => {
      const id = routeDoctorId || route.params?.doctorId || doctor?._id || doctor?.id;
      if (!id) return;
      try {
        if (!doctor) {
          setLoading(true);
        }
        const res = await doctorService.getDoctorById(id);
        const resolved = res?.doctor || res?.data || res;
        if (resolved && (resolved._id || resolved.id || resolved.name)) {
          setCurrentDoctor(resolved);
        }
      } catch (err) {
        console.error('Failed to fetch doctor in SlotSelectionScreen:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchDoctor();
  }, [routeDoctorId, route.params?.doctorId, doctor]);

  useEffect(() => {
    const handleBackButton = () => {
      if (step === 2 && route.params?.consultationType) {
        return false;
      } else if (step > 1) {
        setStep(step - 1);
       return true;
      }
      return false;
    };

   const subscription = BackHandler.addEventListener('hardwareBackPress', handleBackButton);
    return () => subscription.remove();
  }, [step, route.params?.consultationType]);

  const activeDoc = currentDoctor || doctor;
  const doctorId = activeDoc?._id || activeDoc?.id || routeDoctorId || route.params?.doctorId;

  useEffect(() => {
    if (!activeDoc || !consultationType) return;
    const settings = activeDoc.consultationSettings || {};
    const controls = activeDoc.bookingControls || {};
    const onlineDisabled =
      consultationType === 'online' &&
      (settings.virtualConsultationEnabled === false || controls.onlineBookingPaused);
    const clinicDisabled =
      consultationType === 'in_person' &&
      (settings.inClinicConsultationEnabled === false || controls.clinicBookingPaused);
    if (onlineDisabled || clinicDisabled) {
      setConsultationType(null);
      setStep(1);
    }
  }, [activeDoc, consultationType]);

  useEffect(() => {
    const uid = user?.id || user?._id || user?.userId;
    if (doctorId && uid) {
      setBookingDraft({
        userId: String(uid),
        doctorId,
        consultationType,
        preselectedDate: selectedDate,
      });
    }
  }, [doctorId, consultationType, selectedDate, user, setBookingDraft]);

  const commonSymptoms = [
    'Fever', 'Cold & Cough', 'Headache', 'Body Pain',
    'Stomach Issues', 'Skin Problem', 'Follow-up', 'General Checkup',
  ];

  const generateDates = () => {
    const today = new Date();
   today.setHours(0, 0, 0, 0);
    return Array.from({ length: 14 }, (_, i) => {
      const date = new Date(today);

      date.setDate(date.getDate() + i);
      const dow = date.getDay();
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      return {
        day: date.toLocaleDateString('en-US', { weekday: 'short' }),

        date: date.getDate(),
        month: date.toLocaleDateString('en-US', { month: 'short' }),
        full: `${y}-${m}-${d}`,
        isToday: i === 0,
        isSunday: dow === 0,
        isAvailable: dow !== 0,
      };
    });
  };

  const dates = generateDates();

  const fetchQueueInfo = useCallback(async (dateStr) => {
    if (!doctorId || !dateStr || !consultationType) return;
    try {
      setQueueLoading(true);
      const typeParam = consultationType === 'online' ? 'online' : 'in_person';
      const res = await apiClient.get(
        `/appointments/queue-info/${doctorId}/${dateStr}`,
        {
          params: { consultationType: typeParam, fresh: 1, _t: Date.now() },
          headers: { 'Cache-Control': 'no-cache' },
        }
      );
      if (res.data?.success) setQueueInfo(res.data);
      else setQueueInfo(null);
    } catch {
     setQueueInfo(null);
    } finally {
      setQueueLoading(false);
    }
  }, [doctorId, consultationType]);

  useEffect(() => {
    if (selectedDate && consultationType && step === 3) {
      fetchQueueInfo(selectedDate);
    }
  }, [selectedDate, consultationType, step, fetchQueueInfo]);

  useFocusEffect(
    useCallback(() => {
      if (step === 3 && selectedDate && consultationType) {
        fetchQueueInfo(selectedDate);
      }
    }, [step, selectedDate, consultationType, fetchQueueInfo])
  );

  useEffect(() => {
    if (step !== 3 || !selectedDate || !consultationType) return;
    const poll = setInterval(() => {
      fetchQueueInfo(selectedDate);
    }, 10000);
    return () => clearInterval(poll);
  }, [step, selectedDate, consultationType, fetchQueueInfo]);

  useEffect(() => {
    if (!isConnected || step !== 3 || !selectedDate || !consultationType) return;
    const u1 = subscribe(SOCKET_EVENTS.QUEUE_UPDATED, () => fetchQueueInfo(selectedDate));
    const u2 = subscribe(SOCKET_EVENTS.APPOINTMENT_UPDATED, () => fetchQueueInfo(selectedDate));
    return () => { u1(); u2(); };
  }, [isConnected, subscribe, step, selectedDate, consultationType, fetchQueueInfo]);

  const handleBookingNavigation = () => {
    let fullReason = selectedSymptoms.length > 0
     ? `Symptoms: ${selectedSymptoms.join(', ')}.` : '';
   if (reason.trim()) fullReason = fullReason ? `${fullReason} ${reason.trim()}` : reason.trim();
    if (!fullReason) fullReason = 'General Consultation';

    if (!user) {
      Alert.alert('Login Required', 'Please login to book an appointment');
      return;
    }

    const rawUserId = user.id || user._id || user.userId;
    const cleanUserId = rawUserId && typeof rawUserId === 'object'
      ? String(rawUserId._id || rawUserId.id || '')
      : String(rawUserId || '');

    const rawDoctorId = activeDoc?._id || activeDoc?.id || routeDoctorId || route.params?.doctorId;
    const cleanDoctorId = rawDoctorId && typeof rawDoctorId === 'object'
      ? String(rawDoctorId._id || rawDoctorId.id || '')
      : String(rawDoctorId || '');

    if (!cleanUserId) {
      Alert.alert('Error', 'User session invalid. Please login again.');
      return;
    }

    if (!cleanDoctorId) {
      Alert.alert('Error', 'Doctor information missing.');
      return;
    }

    const rawClinicId = activeDoc?.clinicId?._id || activeDoc?.clinicId || route.params?.clinicId;
    const cleanClinicId = rawClinicId
      ? (typeof rawClinicId === 'object'
       ? String(rawClinicId._id || rawClinicId.id || '')
        : String(rawClinicId))
      : null;

    const fallbackStart = consultationType === 'online'
      ? (activeDoc?.consultationSettings?.virtualStartTime || '08:00')
      : (activeDoc?.consultationSettings?.inClinicStartTime || '09:00');
    const fallbackEnd = consultationType === 'online'
      ? (activeDoc?.consultationSettings?.virtualEndTime || '20:00')
      : (activeDoc?.consultationSettings?.inClinicEndTime || '19:00');
    const doctorWindowLabel =
      queueInfo?.windowLabel ||
      `${formatToTwelveHour(fallbackStart)} – ${formatToTwelveHour(fallbackEnd)}`;
    const selectedTime = queueInfo?.estimatedTime || fallbackStart || '09:00';
    const cleanSlotId = null;

    const mode = consultationType === 'online' ? 'online' : 'in_person';
    const feeResult = resolveDoctorFee(activeDoc, mode);
    if (!feeResult.valid) {
      Alert.alert('Fee Unavailable', 'This doctor does not currently have a valid consultation fee configured.');
      return;
    }
    const { consultationFee, platformFee, total: totalAmount } = calculateFeeBreakdown(feeResult.amount);

    console.log('QUEUE BOOKING PAYLOAD', {
      userId: cleanUserId,
      doctorId: cleanDoctorId,
      clinicId: cleanClinicId,
      date: selectedDate,
      time: selectedTime,
      consultationWindow: doctorWindowLabel,
      consultationType: consultationType === 'online' ? 'online' : 'in_person',
      urgencyLevel,
      amount: totalAmount,
      amountInPaisa: totalAmount * 100,
    });

    navigation.navigate('ConfirmDetails', {
      doctor: activeDoc || {},
      doctorId: cleanDoctorId,
      clinicId: cleanClinicId,
      date: selectedDate,
      time: selectedTime,
      consultationWindow: doctorWindowLabel,
      queueNumber: queueInfo?.nextQueueNumber || 1,
      consultationType: consultationType || 'in_person',
      patient: { id: 'self', name: user?.name || 'Patient', relation: 'Self' },
      pendingBooking: {
        userId: cleanUserId,
        doctorId: cleanDoctorId,
        clinicId: cleanClinicId,
        date: selectedDate,
        time: selectedTime,
        consultationWindow: doctorWindowLabel,
        slotId: cleanSlotId,
        slotType: consultationType === 'online' ? 'online' : 'clinic',
        reason: fullReason,
        consultationType: consultationType === 'online' ? 'online' : 'in_person',
        urgencyLevel,
        amount: Number(totalAmount),
        amountInPaisa: Number(totalAmount * 100),
        consultationFee: Number(consultationFee),
        platformFee: Number(platformFee),
        gst: 0,
        paymentMethod: 'razorpay',
      },
    });
  };

  const scaleIn = useRef(new Animated.Value(1)).current;
  const scaleOut = useRef(new Animated.Value(1)).current;

  const animateSelect = (ref) => {
   Animated.sequence([
      Animated.timing(ref, { toValue: 0.96, duration: 80, useNativeDriver: true }),
      Animated.spring(ref, { toValue: 1, friction: 4, useNativeDriver: true }),
    ]).start();
  };

  const CONSULT_TYPES = [
    {
      key: 'in_person',
      icon: 'medkit-outline',
      title: 'In-Clinic Booking',
      desc: 'Physical examination at clinic',
      wait: 'Avg wait: 20 min',
      hours: 'Mon–Sat · 9 AM – 7 PM',
      scaleRef: scaleIn,
      tag: null,
    },
    {
     key: 'online',
      icon: 'videocam-outline',
      title: 'Online / Google Meet',
      desc: 'Consult via video call from home',
      wait: 'Connect instantly',
      hours: 'Mon–Sat · 8 AM – 8 PM',
      scaleRef: scaleOut,
      tag: 'Recommended',
    },
  ];

  const renderTypeSelection = () => (

    <View style={styles.stepContent}>
      <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Consultation Type</Text>
      <Text style={[styles.stepSubtitle, { color: colors.textSecondary }]}>
        Select how you would like to consult with {activeDoc?.name?.startsWith('Dr.') ? activeDoc?.name : `Dr. ${activeDoc?.name || 'Doctor'}`}
      </Text>

      {CONSULT_TYPES.map(({ key, icon, title, desc, tag, wait, hours, scaleRef }) => {

        const active = consultationType === key;
        let borderStyleColor = isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)';
        let backgroundFillColor = colors.surface;

        if (active) {
          borderStyleColor = key === 'online' ? colors.secondary : colors.primary;
          backgroundFillColor = key === 'online' ? 'rgba(108, 92, 231, 0.08)' : 'rgba(0, 212, 170, 0.08)';
        }

        return (
          <Animated.View key={key} style={{ transform: [{ scale: scaleRef }] }}>
            <TouchableOpacity
              style={[
                styles.typeCard,

                {
                  backgroundColor: backgroundFillColor,
                  borderColor: borderStyleColor,
                  borderWidth: 2,
                  shadowColor: '#000',
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: isDarkMode ? 0.2 : 0.04,
                  shadowRadius: 10,
                 elevation: 2,
                }
              ]}
              onPress={() => {
                animateSelect(scaleRef);
                setConsultationType(key);
              }}
              activeOpacity={0.9}
            >
              <View style={[
                styles.typeIconWrap,
                { backgroundColor: active ? (key === 'online' ? 'rgba(108,92,231,0.14)' : 'rgba(0,212,170,0.14)') : colors.surfaceLight }
              ]}>
                <Ionicons
                  name={icon}
                  size={24}
                  color={key === 'online' ? (colors.secondary || '#6C5CE7') : colors.primary}
                />
              </View>
              <View style={styles.typeInfo}>
                <View style={styles.typeNameRow}>
                  <Text style={[styles.typeName, { color: colors.textPrimary }]}>{title}</Text>
                  {tag && (
                    <View style={[styles.recTag, { backgroundColor: colors.success + '15' }]}>
                      <Text style={[styles.recTagText, { color: colors.success }]}>{tag}</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.typeDesc, { color: colors.textSecondary }]}>{desc}</Text>
                <View style={styles.typeMetaRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons name="flash-outline" size={13} color={active ? borderStyleColor : colors.textSecondary} />
                    <Text style={[styles.typeWait, { color: active ? borderStyleColor : colors.textSecondary }]}>{wait}</Text>
                  </View>
                  <Text style={[styles.typeHours, { color: colors.textMuted }]}>{hours}</Text>
                </View>
              </View>
              {active && (
                <View style={[styles.checkBadge, { backgroundColor: borderStyleColor }]}>
                  <Ionicons name="checkmark" size={13} color="#FFFFFF" />
                </View>
              )}
            </TouchableOpacity>
          </Animated.View>
        );
      })}

      <View style={[styles.infoNote, { backgroundColor: colors.surfaceLight, borderColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider }]}>
        <Ionicons name="bulb-outline" size={18} color={colors.primary} style={styles.infoIcon} />
        <Text style={[styles.infoText, { color: colors.textSecondary }]}>
          HealthSync uses one unified live queue system. Doctor walk-ins and patient bookings share the exact same sequential queue index (#1, #2, #3...).
        </Text>
      </View>
    </View>
  );

  const renderDetailsStep = () => {
    const URGENCY_CONFIG = {
      normal: { icon: 'checkmark-circle-outline', label: 'Normal', color: colors.success, bg: 'rgba(16,185,129,0.08)' },
      urgent: { icon: 'alert-circle-outline', label: 'Urgent', color: colors.warning, bg: 'rgba(245,158,11,0.08)' },
      emergency: { icon: 'flash-outline', label: 'Priority', color: colors.error, bg: 'rgba(239,68,68,0.08)' },
    };

    return (
      <View style={styles.stepContent}>
        <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Smart Assessment</Text>
        <Text style={[styles.stepSubtitle, { color: colors.textSecondary }]}>
          Provide context to help the clinic prepare for your consultation
       </Text>
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Select Symptoms</Text>
            <Text style={[styles.sectionHint, { color: colors.textMuted }]}>
              {selectedSymptoms.length}/5 selected
            </Text>
         </View>
          <View style={styles.symptomsGrid}>
            {commonSymptoms.map((symptom) => {
              const active = selectedSymptoms.includes(symptom);
              const maxReached = selectedSymptoms.length >= 5 && !active;
              return (
                <TouchableOpacity

                  key={symptom}
                  disabled={maxReached}
                  style={[
                    styles.symptomChip,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : (isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider),

                      borderWidth: 1.5,
                   },
                   maxReached && { opacity: 0.4 },
                  ]}
                  onPress={() => setSelectedSymptoms(prev =>
                    prev.includes(symptom) ? prev.filter(s => s !== symptom) : [...prev, symptom]
                 )}
                >
                  <Text style={[styles.symptomText, { color: active ? colors.textInverse : colors.textSecondary, fontWeight: active ? '700' : '500' }]}>
                    {symptom}
                 </Text>
                </TouchableOpacity>
             );
            })}
          </View>
        </View>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Urgency Level</Text>
          <View style={styles.urgencyRow}>
            {Object.entries(URGENCY_CONFIG).map(([key, cfg]) => {
              const active = urgencyLevel === key;
              return (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.urgencyBtn,
                    {
                      backgroundColor: active ? cfg.bg : colors.surface,
                      borderColor: active ? cfg.color : 'transparent',
                      borderWidth: active ? 2 : 0,
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: isDarkMode ? 0.15 : 0.03,
                      shadowRadius: 6,
                      elevation: 1,
                    },
                  ]}
                  onPress={() => setUrgencyLevel(key)}
                >
                  <Ionicons name={cfg.icon} size={16} color={active ? cfg.color : colors.textMuted} style={styles.urgencyIcon} />

                  <Text style={[styles.urgencyText, { color: active ? cfg.color : colors.textSecondary, fontWeight: active ? '700' : '500' }]}>
                    {cfg.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Brief Description</Text>
          <TextInput
            style={[
              styles.reasonInput,
              {
                backgroundColor: colors.surface,
               borderColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider,
                borderWidth: 1,
                color: colors.textPrimary
              }
            ]}
            placeholder="Write details about your sickness (optional)"
            placeholderTextColor={colors.textMuted}
            value={reason}
            onChangeText={(t) => t.length <= 300 && setReason(t)}
            multiline

            numberOfLines={3}
            textAlignVertical="top"
          />
          <Text style={[styles.charCount, { color: colors.textMuted }]}>{reason.length}/300</Text>
        </View>
      </View>
    );
  };

  const getFallbackWindowLabel = () => {
    const startTime = consultationType === 'online'
      ? (activeDoc?.consultationSettings?.virtualStartTime || '08:00')
      : (activeDoc?.consultationSettings?.inClinicStartTime || '09:00');
    const endTime = consultationType === 'online'
      ? (activeDoc?.consultationSettings?.virtualEndTime || '20:00')
      : (activeDoc?.consultationSettings?.inClinicEndTime || '19:00');
    return `${formatToTwelveHour(startTime)} – ${formatToTwelveHour(endTime)}`;
  };

  const renderDateSelection = () => {
    const queueNum = queueInfo?.nextQueueNumber || 1;
    const queueCount = queueInfo?.currentQueueCount || 0;
    const maxSlots = queueInfo?.maxSlots || 20;
    const bookedNumbers = Array.isArray(queueInfo?.bookedQueueNumbers)
      ? queueInfo.bookedQueueNumbers
      : Array.from({ length: queueCount }, (_, i) => i + 1);
    const completedNumbers = Array.isArray(queueInfo?.completedQueueNumbers)
      ? queueInfo.completedQueueNumbers
      : [];
    const runningNumber = queueInfo?.runningQueueNumber || null;

    const bookedSet = new Set(bookedNumbers);
    const completedSet = new Set(completedNumbers);
    const queueProgress = Math.min(queueCount / maxSlots, 1);

    const isDayAvailable = queueInfo?.available !== false;
    const windowText = queueInfo?.windowLabel || getFallbackWindowLabel();
    const previewTotal = Math.min(maxSlots, Math.max(queueNum + 3, 6));
    const queuePositions = Array.from({ length: previewTotal }, (_, idx) => idx + 1);

    let liveNoticeText = 'Queue is empty · You will be Token #1';
    if (!isDayAvailable) {
      liveNoticeText = queueInfo?.unavailableReason || 'Doctor is unavailable on this date.';
    } else if (completedNumbers.length > 0 && runningNumber) {
      liveNoticeText = `Completed: ${completedNumbers.map(n => `#${n}`).join(', ')} · Running: #${runningNumber} · Your Queue: #${queueNum}`;
    } else if (completedNumbers.length > 0) {
      liveNoticeText = `Completed: ${completedNumbers.map(n => `#${n}`).join(', ')} · Next Queue: #${queueNum}`;
    } else if (runningNumber) {
      liveNoticeText = `Running now: Queue #${runningNumber} · Your Queue will be #${queueNum}`;
    } else if (bookedNumbers.length > 0) {
      liveNoticeText = `Queue ${bookedNumbers.map(n => `#${n}`).join(', ')} already booked · Your Queue: #${queueNum}`;
    }

    return (
      <View style={styles.stepContent}>
        <Text style={[styles.stepTitle, { color: colors.textPrimary }]}>Doctor Hours & Live Queue</Text>
        <Text style={[styles.stepSubtitle, { color: colors.textSecondary }]}>
          Select a date to view doctor consultation hours, currently running queue, completed appointments, and your queue number
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.datesContainer}>
          {dates.map((day, index) => (
            <DateCell
              key={index}
              day={day}
              isSelected={selectedDate === day.full}
              onSelect={() => {
                if (day.isSunday) return;
                setSelectedDate(day.full);
                fetchQueueInfo(day.full);
              }}
            />
          ))}
        </ScrollView>

        {selectedDate && (
          <View style={[
            styles.doctorWindowCard,
            {
              backgroundColor: colors.surface,
              borderColor: isDayAvailable ? colors.primary + '35' : colors.error + '35',
            }
          ]}>
            <View style={[styles.windowIconCircle, { backgroundColor: (isDayAvailable ? colors.primary : colors.error) + '18' }]}>
              <Ionicons name={isDayAvailable ? 'time-outline' : 'close-circle-outline'} size={22} color={isDayAvailable ? colors.primary : colors.error} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.windowCaption, { color: colors.textMuted }]}>
                Doctor Consultation Hours ({consultationType === 'online' ? 'Video Consult' : 'In-Clinic'})
              </Text>
              <Text style={[styles.windowRangeText, { color: isDayAvailable ? colors.textPrimary : colors.error }]}>
                {isDayAvailable ? windowText : (queueInfo?.unavailableReason || 'Closed on selected date')}
              </Text>
              <Text style={[styles.windowSubNote, { color: colors.textSecondary }]}>
                {isDayAvailable
                  ? 'Fixed by doctor · Patients are seen strictly by sequential queue number'
                  : 'Please choose another working day above'}
              </Text>
            </View>
          </View>
        )}

        {selectedDate && (
          <View style={styles.queueContainer}>
            <View style={styles.periodHeaderRow}>
              <Text style={[styles.queueHeaderTitle, { color: colors.textPrimary, marginBottom: 0 }]}>Live Queue Tracker</Text>
              <TouchableOpacity
                onPress={() => fetchQueueInfo(selectedDate)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Ionicons name="refresh-outline" size={14} color={colors.primary} />
                <Text style={[styles.periodCountText, { color: colors.primary }]}>Refresh</Text>
              </TouchableOpacity>
            </View>
            <LinearGradient
              colors={isDarkMode ? ['rgba(30,36,51,0.55)', 'rgba(10,14,23,0.25)'] : ['#FFFFFF', palette.canvas]}
              style={[
                styles.queueCard,
                {
                  borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : colors.divider || '#E5E7EB',
                  borderWidth: 1,
                }
              ]}
            >
              {queueLoading ? (
                <View style={styles.queueLoadingRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.queueLoadingText, { color: colors.textSecondary }]}> Loading live queue positions...</Text>
                </View>
              ) : (
                <>
                  <View style={styles.queueTopRow}>
                    <View>
                      <Text style={[styles.queueTokenLabel, { color: colors.textMuted }]}>Your Queue Number</Text>
                      <Text style={[styles.queueTokenNum, { color: colors.primary }]}>
                        {isDayAvailable && !queueInfo?.isFull ? `#${queueNum}` : 'Full'}
                      </Text>
                    </View>
                    <View style={styles.queueWaitBox}>
                      <Text style={[styles.queueWaitLabel, { color: colors.textMuted }]}>Currently Running</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Ionicons
                          name={runningNumber ? 'radio-outline' : 'checkmark-done-circle-outline'}
                          size={15}
                          color={runningNumber ? '#6366F1' : colors.primary}
                        />
                        <Text style={[styles.queueWaitVal, { color: runningNumber ? '#6366F1' : colors.primary }]}>
                          {runningNumber
                            ? `Queue #${runningNumber}`
                            : completedNumbers.length > 0
                              ? `#${completedNumbers[completedNumbers.length - 1]} Done`
                              : 'Starting Soon'}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={[
                    styles.queueNoticeBanner,
                    {
                      backgroundColor: !isDayAvailable
                        ? 'rgba(239, 68, 68, 0.10)'
                        : completedNumbers.length > 0
                          ? 'rgba(16, 185, 129, 0.10)'
                          : bookedNumbers.length > 0
                            ? 'rgba(245, 158, 11, 0.10)'
                            : 'rgba(16, 185, 129, 0.10)',
                      borderColor: !isDayAvailable
                        ? 'rgba(239, 68, 68, 0.28)'
                        : completedNumbers.length > 0
                          ? 'rgba(16, 185, 129, 0.28)'
                          : bookedNumbers.length > 0
                            ? 'rgba(245, 158, 11, 0.28)'
                            : 'rgba(16, 185, 129, 0.28)',
                    }
                  ]}>
                    <Ionicons
                      name={
                        !isDayAvailable
                          ? 'alert-circle-outline'
                          : completedNumbers.length > 0
                            ? 'checkmark-circle-outline'
                            : bookedNumbers.length > 0
                              ? 'lock-closed-outline'
                              : 'ticket-outline'
                      }
                      size={16}
                      color={
                        !isDayAvailable
                          ? '#EF4444'
                          : completedNumbers.length > 0
                            ? '#10B981'
                            : bookedNumbers.length > 0
                              ? '#D97706'
                              : colors.primary
                      }
                    />
                    <Text style={[
                      styles.queueNoticeText,
                      {
                        color: !isDayAvailable
                          ? '#EF4444'
                          : completedNumbers.length > 0
                            ? '#059669'
                            : bookedNumbers.length > 0
                              ? (isDarkMode ? '#FBBF24' : '#B45309')
                              : colors.primary,
                      }
                    ]}>
                      {liveNoticeText}
                    </Text>
                  </View>

                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.queueStripRow}>
                    {queuePositions.map((pos) => {
                      const isCompletedPos = completedSet.has(pos);
                      const isRunningPos = runningNumber === pos;
                      const isBookedPos = bookedSet.has(pos) && !isCompletedPos && !isRunningPos;
                      const isNextPos = isDayAvailable && pos === queueNum && !queueInfo?.isFull;

                      return (
                        <View
                          key={pos}
                          style={[
                            styles.queueIndexChip,
                            isCompletedPos && {
                              backgroundColor: isDarkMode ? 'rgba(16, 185, 129, 0.16)' : '#ECFDF5',
                              borderColor: isDarkMode ? 'rgba(16, 185, 129, 0.4)' : '#A7F3D0',
                            },
                            isRunningPos && {
                              backgroundColor: isDarkMode ? 'rgba(99, 102, 241, 0.18)' : '#EEF2FF',
                              borderColor: '#6366F1',
                              borderWidth: 1.5,
                            },
                            isBookedPos && {
                              backgroundColor: isDarkMode ? 'rgba(245, 158, 11, 0.14)' : '#FFFBEB',
                              borderColor: isDarkMode ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A',
                            },
                            isNextPos && {
                              backgroundColor: colors.primary + '1A',
                              borderColor: colors.primary,
                              borderWidth: 1.5,
                            },
                            !isCompletedPos && !isRunningPos && !isBookedPos && !isNextPos && {
                              backgroundColor: isDarkMode ? 'rgba(255,255,255,0.04)' : '#F8FAFC',
                              borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                            },
                          ]}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            {isCompletedPos && <Ionicons name="checkmark-done" size={12} color="#10B981" />}
                            {isRunningPos && <Ionicons name="radio-button-on" size={11} color="#6366F1" />}
                            {isBookedPos && <Ionicons name="lock-closed" size={11} color="#D97706" />}
                            {isNextPos && <Ionicons name="ticket" size={12} color={colors.primary} />}
                            <Text style={[
                              styles.queueIndexNum,
                              {
                                color: isCompletedPos
                                  ? '#10B981'
                                  : isRunningPos
                                    ? '#6366F1'
                                    : isBookedPos
                                      ? '#D97706'
                                      : isNextPos
                                        ? colors.primary
                                        : colors.textPrimary,
                              }
                            ]}>
                              #{pos}
                            </Text>
                          </View>
                          <Text style={[
                            styles.queueIndexTag,
                            {
                              color: isCompletedPos
                                ? '#10B981'
                                : isRunningPos
                                  ? '#6366F1'
                                  : isBookedPos
                                    ? '#D97706'
                                    : isNextPos
                                      ? colors.primary
                                      : colors.textMuted,
                            }
                          ]}>
                            {isCompletedPos
                              ? 'Completed'
                              : isRunningPos
                                ? 'Running'
                                : isBookedPos
                                  ? 'Booked'
                                  : isNextPos
                                    ? 'Your Queue'
                                    : 'Open'}
                          </Text>
                        </View>
                      );
                    })}
                  </ScrollView>

                  <View style={styles.queueBarWrap}>
                    <View style={[styles.queueBarTrack, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.08)' : palette.line }]}>
                      <View style={[styles.queueBarFill, { width: `${queueProgress * 100}%`, backgroundColor: colors.primary }]} />
                    </View>
                    <Text style={[styles.queueBarLabel, { color: colors.textSecondary }]}>
                      {completedNumbers.length} completed · {bookedNumbers.length} total tokens booked out of {maxSlots}
                    </Text>
                  </View>
                </>
              )}
            </LinearGradient>
          </View>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: 10 }}>Loading doctor details...</Text>
     </View>
    );
  }

  if (!activeDoc && !doctorId) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', padding: 20 }]}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 20 }}>Doctor Information Missing</Text>
        <TouchableOpacity
          style={{ backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 }}
          onPress={() => navigation.goBack()}
        >
         <Text style={{ color: '#fff', fontWeight: 'bold' }}>Go Back</Text>
        </TouchableOpacity>
      </View>
   );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]}
        style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => {
            if (step === 2 && route.params?.consultationType) {
              navigation.goBack();
            } else if (step > 1) {
              setStep(step - 1);
           } else {
              navigation.goBack();
            }
          }}
        >
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
       </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>
            {step === 1 ? 'Appointment Type' : step === 2 ? 'Tell Us Symptoms' : 'Queue & Hours'}
          </Text>
          <Text style={styles.headerSub}>Step {step} of 3</Text>
        </View>
        <View style={{ width: 36 }} />
      </LinearGradient>
      <View style={[styles.progressWrap, { backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.05)' : palette.wash }]}>
        {['Type', 'Details', 'Queue'].map((label, i) => {
          const s = i + 1;
          const done = step > s;
          const active = step === s;
          return (
            <React.Fragment key={s}>
             <View style={styles.progressStep}>
                {done || active ? (
                  <LinearGradient
                    colors={colors.gradientPrimary || [palette.mint, palette.teal]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.progressDot}
                  >
                    {done ? (
                      <Text style={styles.progressCheck}>✓</Text>
                    ) : (
                      <Text style={[styles.progressNum, { color: '#FFFFFF', fontWeight: '800' }]}>{s}</Text>
                    )}
                  </LinearGradient>
                ) : (
                  <View style={[
                    styles.progressDot,
                    {
                      backgroundColor: colors.surface,
                      borderColor: isDarkMode ? 'rgba(255,255,255,0.12)' : palette.line,
                      borderWidth: 2,
                    }
                  ]}>
                    <Text style={[styles.progressNum, { color: colors.textMuted, fontWeight: '700' }]}>{s}</Text>
                  </View>
                )}
                <Text style={[
                  styles.progressLabel,
                  { color: (done || active) ? colors.primary : colors.textMuted, fontWeight: active ? '800' : '600', marginTop: 6 }
                ]}>{label}</Text>
              </View>
             {i < 2 && (
               done ? (
                  <LinearGradient
                   colors={colors.gradientPrimary || [palette.mint, palette.teal]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[styles.progressLine, { height: 4, borderRadius: 2 }]}
                  />
                ) : (
                  <View style={[
                    styles.progressLine,
                   { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.08)' : palette.line, height: 2, borderRadius: 1 }
                  ]} />
                )
             )}
            </React.Fragment>
          );
        })}
      </View>
      <View style={[styles.doctorSummaryCard, { backgroundColor: colors.surface }]}>
        <View style={styles.doctorSummaryRow}>
          {activeDoc?.profilePhoto ? (
            <Image source={{ uri: activeDoc.profilePhoto }} style={styles.doctorAvatar} />
          ) : (
            <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]} style={styles.doctorAvatarFallback}>
              <Text style={styles.doctorAvatarInitials}>
                {(activeDoc?.name || 'D').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()}
              </Text>
            </LinearGradient>
          )}
          <View style={styles.doctorInfoCard}>
           <View style={styles.doctorNameRow}>
              <Text style={[styles.doctorNameText, { color: colors.textPrimary }]}>
                {activeDoc?.name?.startsWith('Dr.') ? activeDoc?.name : `Dr. ${activeDoc?.name || 'Doctor'}`}
              </Text>
              <View style={[styles.verifiedLabelBadge, { backgroundColor: colors.primary + '15' }]}>
                <Text style={[styles.verifiedLabelText, { color: colors.primary }]}>✔ Verified</Text>
              </View>
            </View>
            <Text style={[styles.doctorSpecText, { color: colors.textSecondary }]} numberOfLines={1}>
              {activeDoc?.specialization || activeDoc?.specialty || 'Specialist'}
              {(activeDoc?.clinicId?.name || activeDoc?.clinicName)
                ? ` · ${activeDoc?.clinicId?.name || activeDoc?.clinicName}`
                : ''}
            </Text>
          </View>
          <View style={styles.feeSummaryBox}>
            <Text style={[styles.feeValueText, { color: colors.primary }]}>
              {formatDoctorFee(activeDoc, consultationType || 'in_person')}
            </Text>
            <Text style={[styles.feeLabelText, { color: colors.textMuted }]}>
              {consultationType === 'online' ? 'Video Fee' : 'Clinic Fee'}
            </Text>
          </View>
        </View>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {step === 1 && renderTypeSelection()}
       {step === 2 && renderDetailsStep()}
        {step === 3 && renderDateSelection()}
      </ScrollView>
     <View style={[styles.bottomBar, { backgroundColor: colors.surface, borderTopColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider || '#F1F5F9', paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        {step === 1 && (
          <TouchableOpacity
            onPress={() => consultationType && setStep(2)}
            activeOpacity={consultationType ? 0.85 : 1}
            disabled={!consultationType}
            style={styles.actionBtnContainer}
          >
            <LinearGradient
              colors={consultationType ? (colors.gradientPrimary || [palette.mint, palette.teal]) : [palette.nightSoft, palette.nightSoft]}
              style={styles.actionBtnGradient}
            >
              <Text style={[styles.actionBtnText, { color: consultationType ? colors.textInverse : colors.textMuted }]}>
                {consultationType ? 'Continue to Assessment →' : 'Select Consultation Type'}
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        )}

        {step === 2 && (
          <TouchableOpacity
            onPress={() => setStep(3)}
            activeOpacity={0.85}
            style={styles.actionBtnContainer}
          >
            <LinearGradient
              colors={colors.gradientPrimary || [palette.mint, palette.teal]}
             style={styles.actionBtnGradient}
            >
              <Text style={[styles.actionBtnText, { color: colors.textInverse }]}>
                Check Doctor Hours & Queue →
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        )}

        {step === 3 && (() => {
          const canConfirmQueue = Boolean(selectedDate && !queueLoading && queueInfo?.available !== false && !queueInfo?.isFull);
          return (
            <View style={styles.bottomStep3Row}>
              <View style={styles.bottomFeeColumn}>
                <Text style={[styles.bottomFeeLabelText, { color: colors.textMuted }]}>
                  Your Queue #{queueInfo?.nextQueueNumber || 1}
                </Text>
                <Text style={[styles.bottomFeeValueText, { color: colors.textPrimary }]}>
                  {formatDoctorFee(activeDoc, consultationType || 'in_person')}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => canConfirmQueue && handleBookingNavigation()}
                activeOpacity={canConfirmQueue ? 0.85 : 1}
                disabled={!canConfirmQueue}
                style={[styles.actionBtnContainer, { flex: 1.5 }]}
              >
                <LinearGradient
                  colors={canConfirmQueue ? (colors.gradientPrimary || [palette.mint, palette.teal]) : [palette.nightSoft, palette.nightSoft]}
                  style={styles.actionBtnGradient}
                >
                  <Text style={[styles.actionBtnText, { color: canConfirmQueue ? colors.textInverse : colors.textMuted }]}>
                    {queueLoading
                      ? 'Checking Queue...'
                      : queueInfo?.available === false
                        ? 'Doctor Unavailable'
                        : queueInfo?.isFull
                          ? 'Queue Full for Date'
                          : `Book Queue #${queueInfo?.nextQueueNumber || 1} →`}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          );
        })()}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({

  container: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: { fontSize: 18, color: '#fff', fontWeight: '700' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { color: '#fff', ...typography.headlineMedium, fontWeight: '800' },
  headerSub: { color: 'rgba(255,255,255,0.75)', ...typography.labelSmall, marginTop: 2 },

  progressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  progressStep: { alignItems: 'center' },
  progressDot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
   marginBottom: 4,
  },
  progressNum: { ...typography.labelSmall, fontWeight: '700' },
  progressCheck: { color: '#fff', fontSize: 12, fontWeight: '800' },
  progressLabel: { ...typography.labelSmall },
  progressLine: { flex: 1, height: 2, marginHorizontal: spacing.sm, marginBottom: 18, borderRadius: 1 },

  doctorSummaryCard: {
    marginHorizontal: spacing.xl,
    borderRadius: borderRadius.lg,

    padding: spacing.md,
    marginTop: spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  doctorSummaryRow: { flexDirection: 'row', alignItems: 'center' },
  doctorAvatar: { width: 48, height: 48, borderRadius: 24 },
  doctorAvatarFallback: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  doctorAvatarInitials: { color: '#fff', fontSize: 16, fontWeight: '800' },
  doctorInfoCard: { flex: 1, marginLeft: spacing.md },
  doctorNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  doctorNameText: { ...typography.bodyLarge, fontWeight: '800' },
  verifiedLabelBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  verifiedLabelText: { fontSize: 9, fontWeight: '700' },
  doctorSpecText: { ...typography.bodySmall, marginTop: 1 },
  feeSummaryBox: { alignItems: 'flex-end' },
  feeValueText: { ...typography.headlineSmall, fontWeight: '800' },
  feeLabelText: { ...typography.labelSmall, marginTop: 1 },

  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 150 },
  stepContent: { paddingTop: spacing.md },
  stepTitle: { ...typography.headlineSmall, fontWeight: '800', marginBottom: spacing.xs },
  stepSubtitle: { ...typography.bodyMedium, marginBottom: spacing.lg },

  typeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  typeIconWrap: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  typeIcon: { fontSize: 24 },
  typeInfo: { flex: 1 },
  typeNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: 2 },
  typeName: { ...typography.bodyLarge, fontWeight: '700' },
  recTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  recTagText: { fontSize: 9, fontWeight: '700' },
  typeDesc: { ...typography.bodySmall, marginBottom: 4 },
  typeMetaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  typeWait: { ...typography.labelSmall, fontWeight: '700' },
  typeHours: { ...typography.labelSmall },
  checkBadge: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  checkIcon: { color: '#fff', fontSize: 11, fontWeight: '900' },
  infoNote: { flexDirection: 'row', alignItems: 'flex-start', borderRadius: borderRadius.lg, padding: spacing.md, marginTop: spacing.md, borderWidth: 1 },
  infoIcon: { fontSize: 16, marginRight: spacing.sm, marginTop: 1 },
  infoText: { ...typography.bodySmall, flex: 1, lineHeight: 18 },


  section: { marginBottom: spacing.lg },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
  sectionTitle: { ...typography.bodyLarge, fontWeight: '700' },
  sectionHint: { ...typography.labelSmall },
  symptomsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  symptomChip: { borderRadius: borderRadius.full, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  symptomText: { ...typography.labelMedium },

  urgencyRow: { flexDirection: 'row', gap: spacing.md },
  urgencyBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, paddingVertical: spacing.md },
  urgencyIcon: { marginRight: spacing.xs },
  urgencyText: { ...typography.labelMedium },
  reasonInput: { borderRadius: borderRadius.lg, padding: spacing.md, ...typography.bodyMedium, minHeight: 80 },
  charCount: { ...typography.labelSmall, textAlign: 'right', marginTop: 4 },

  datesContainer: { paddingVertical: spacing.md, paddingRight: spacing.xl, gap: spacing.sm },
  dateCard: { width: 70, height: 90, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: spacing.xs },
  dateDay: { ...typography.labelSmall, marginBottom: 2 },
  dateNum: { fontSize: 22, lineHeight: 24 },
  dateMonth: { ...typography.labelSmall, marginTop: 2 },
  todayDot: { position: 'absolute', bottom: 4, backgroundColor: palette.mint, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  todayDotText: { color: '#fff', fontSize: 6, fontWeight: '700' },
  closedBadge: { position: 'absolute', bottom: 4, fontSize: 8, fontWeight: '700' },

  slotSection: { marginTop: spacing.md, marginBottom: spacing.lg },
  slotsLoading: { minHeight: 110, alignItems: 'center', justifyContent: 'center' },
  emptySlotsCard: { borderRadius: borderRadius.lg, borderWidth: 1, padding: spacing.lg, alignItems: 'center', gap: spacing.md },
  retrySlotsBtn: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
  retrySlotsText: { fontSize: 13, fontWeight: '700' },
  preselectedBanner: { borderWidth: 1, borderRadius: borderRadius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, marginBottom: spacing.md },
  preselectedBannerText: { fontSize: 12.5, fontWeight: '700' },
  noSlotsText: { ...typography.bodyMedium, textAlign: 'center', paddingVertical: spacing.xl },
  periodHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.md },
  periodCountText: { fontSize: 11.5, fontWeight: '700' },
  slotSectionTitle: { ...typography.labelMedium, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  slotChip: { width: '100%', paddingVertical: 11, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  slotChipText: { fontSize: 12, fontWeight: '700' },

  doctorWindowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  windowIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  windowCaption: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  windowRangeText: { fontSize: 17, fontWeight: '800', marginTop: 2 },
  windowSubNote: { fontSize: 11.5, marginTop: 2 },

  queueContainer: { marginTop: spacing.lg, marginBottom: spacing.sm },
  queueHeaderTitle: { ...typography.bodyLarge, fontWeight: '700', marginBottom: spacing.md },
  queueCard: { borderRadius: borderRadius.xl, padding: spacing.lg, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.03, shadowRadius: 10, elevation: 1 },
  queueLoadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: spacing.md },
  queueLoadingText: { ...typography.bodySmall },
  queueTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: spacing.sm },
  queueTokenLabel: { fontSize: 11, fontWeight: '600', marginBottom: 2 },
  queueTokenNum: { fontSize: 32, fontWeight: '900', lineHeight: 36 },
  queueWaitBox: { alignItems: 'flex-end' },
  queueWaitLabel: { fontSize: 11, fontWeight: '600', marginBottom: 2 },
  queueWaitVal: { fontSize: 16, fontWeight: '800' },
  queueNoticeBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, marginBottom: spacing.md },
  queueNoticeText: { fontSize: 12, fontWeight: '700', flex: 1 },
  queueStripRow: { gap: spacing.sm, paddingBottom: spacing.md },
  queueIndexChip: { minWidth: 68, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  queueIndexNum: { fontSize: 14, fontWeight: '800' },
  queueIndexTag: { fontSize: 10, fontWeight: '700', marginTop: 2 },
  queueBarWrap: { gap: 6 },
  queueBarTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  queueBarFill: { height: '100%', borderRadius: 4 },
  queueBarLabel: { fontSize: 10, fontWeight: '600' },

  bottomBar: {
   position: 'absolute', bottom: 0, left: 0, right: 0,
   paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.xxl,
    borderTopWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05, shadowRadius: 10, elevation: 6,
  },
  actionBtnContainer: { borderRadius: borderRadius.lg, overflow: 'hidden' },
  actionBtnGradient: { paddingVertical: spacing.md, alignItems: 'center', justifyContent: 'center' },
  actionBtnText: { ...typography.button, fontWeight: '700' },
  bottomStep3Row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  bottomFeeColumn: { justifyContent: 'center' },
  bottomFeeLabelText: { ...typography.labelSmall, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.3 },
  bottomFeeValueText: { ...typography.headlineMedium, fontWeight: '800', fontSize: 20 },
});

export default SlotSelectionScreen;
