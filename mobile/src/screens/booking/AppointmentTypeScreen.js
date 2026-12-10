import { palette } from '../../theme/palette';


import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import Avatar from '../../components/common/Avatar';
import shadows from '../../theme/shadows';
import doctorService from '../../services/api/doctorService';
import { formatDoctorFee } from '../../utils/doctorFee';

const formatTime12 = (timeStr) => {
  if (!timeStr) return '';
  if (timeStr.includes('AM') || timeStr.includes('PM')) return timeStr;
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return timeStr;
  const h = parseInt(parts[0], 10);
  const m = parts[1];
  if (Number.isNaN(h)) return timeStr;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${ampm}`;
};

const AppointmentTypeScreen = ({ navigation, route }) => {
  const { doctor, doctorId, preselectedDate, preselectedTime } = route.params || {};
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [selectedType, setSelectedType] = useState(null);

  const [currentDoctor, setCurrentDoctor] = useState(doctor || null);
  const [loading, setLoading] = useState(!doctor && !!doctorId);

  useEffect(() => {
    const fetchDoctor = async () => {
      const id = doctorId || doctor?._id || doctor?.id;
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
        console.error('Failed to fetch doctor in AppointmentTypeScreen:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchDoctor();
  }, [doctorId, doctor]);

  const activeDoc = currentDoctor || doctor;

  const displayName = activeDoc?.name
    ? (activeDoc.name.startsWith('Dr.') ? activeDoc.name : `Dr. ${activeDoc.name}`)
    : 'Doctor';

  const clinicName =
    activeDoc?.clinicId?.name || activeDoc?.clinicName || activeDoc?.hospitalName || null;
  const settings = activeDoc?.consultationSettings || {};
  const bookingControls = activeDoc?.bookingControls || {};

  const clinicEnabled =
    settings.inClinicConsultationEnabled !== false && !bookingControls.clinicBookingPaused;
  const virtualEnabled =
    settings.virtualConsultationEnabled !== false && !bookingControls.onlineBookingPaused;

  const clinicFeeLabel = formatDoctorFee(activeDoc, 'in_person');
  const virtualFeeLabel = formatDoctorFee(activeDoc, 'online');

  const handleContinue = (type) => {
    const docId = activeDoc?._id || activeDoc?.id || doctorId;
    const clId = activeDoc?.clinicId?._id || activeDoc?.clinicId || route.params?.clinicId || null;
    navigation.navigate('SlotSelection', {
      ...route.params,
      doctor: activeDoc || {},
      doctorId: docId,
      consultationType: type,
      clinicId: clId,
    });
  };

  const CONSULT_TYPES = [
    {
      id: 'in_person',
      icon: 'medkit-outline',
      title: 'In-Clinic Visit',
      desc: clinicName
        ? `Physical consultation at ${clinicName}`
        : "Physical examination at the doctor's clinic",
      duration: `${settings.inClinicSlotDuration || 30} min slot`,
      timing: `${formatTime12(settings.inClinicStartTime || '09:00')} – ${formatTime12(settings.inClinicEndTime || '19:00')}`,
      feeLabel: clinicFeeLabel,
      color: '#00D4AA',
      enabled: clinicEnabled,
      disabledReason: bookingControls.clinicPauseReason || 'Currently paused by clinic',
    },
    {
      id: 'online',
      icon: 'videocam-outline',
      title: 'Video Consultation',
      desc: 'Connect securely online via Google Meet from home',
      duration: `${settings.virtualSlotDuration || 20} min slot`,
      timing: `${formatTime12(settings.virtualStartTime || '08:00')} – ${formatTime12(settings.virtualEndTime || '20:00')}`,
      feeLabel: virtualFeeLabel,
      color: '#6C5CE7',
      recommended: virtualEnabled,
      enabled: virtualEnabled,
      disabledReason: bookingControls.pauseReason || 'Currently unavailable',
    },
  ];

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: 10 }}>Loading doctor details...</Text>
      </View>
    );
  }

  if (!activeDoc && !doctorId) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', padding: 20 }]}>
        <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 20 }}>
          Doctor Information Missing
        </Text>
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
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />

      <View style={styles.backgroundContainer}>
        <LinearGradient
          colors={isDarkMode ? [palette.night, palette.nightRaised, palette.nightCard] : [palette.canvas, palette.wash, palette.line]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.orb1}>
          <LinearGradient
            colors={isDarkMode ? ['rgba(0, 212, 170, 0.12)', 'transparent'] : ['rgba(0, 212, 170, 0.06)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
        <View style={styles.orb2}>
          <LinearGradient
            colors={isDarkMode ? ['rgba(108, 92, 231, 0.1)', 'transparent'] : ['rgba(108, 92, 231, 0.04)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
      </View>

      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <TouchableOpacity
          style={[
            styles.backButton,
            {
              backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.85)',
              borderColor: colors.surfaceBorder,
              borderWidth: 1,
            },
          ]}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Consultation Mode</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.content}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.doctorCard,
            {
              backgroundColor: isDarkMode ? '#182032' : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
              borderWidth: 1,
              borderRadius: borderRadius.xl,
              ...shadows.md,
            },
          ]}
        >
          <Avatar
            name={displayName}
            size="large"
            imageUrl={activeDoc?.profilePhoto || activeDoc?.photo || null}
          />
          <View style={styles.doctorInfo}>
            <Text style={[styles.doctorName, { color: colors.textPrimary }]} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={[styles.specialty, { color: colors.primary }]} numberOfLines={1}>
              {activeDoc?.specialization || activeDoc?.specialty || 'Specialist'}
            </Text>
            {clinicName ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 4 }}>
                <Ionicons name="location-outline" size={13} color={colors.textMuted} />
                <Text style={[styles.clinicLabel, { color: colors.textMuted, marginTop: 0 }]} numberOfLines={1}>
                  {clinicName}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {preselectedDate && preselectedTime ? (
          <View
            style={[
              styles.preselectedBanner,
              {
                backgroundColor: colors.primary + '14',
                borderColor: colors.primary + '35',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
              },
            ]}
          >
            <Ionicons name="time-outline" size={15} color={colors.primary} />
            <Text style={[styles.preselectedText, { color: colors.primary }]}>
              Selected Slot: {preselectedDate} · {formatTime12(preselectedTime)}
            </Text>
          </View>
        ) : null}

        <Text style={[styles.instructionText, { color: colors.textPrimary }]}>
          How would you like to consult?
        </Text>

        <View style={styles.optionsContainer}>
          {CONSULT_TYPES.map((type) => {
            const active = selectedType === type.id;
            const accent = type.id === 'online' ? colors.secondary || '#6C5CE7' : colors.primary;
            const cardBorderColor = !type.enabled
              ? (isDarkMode ? 'rgba(255,255,255,0.05)' : '#E2E8F0')
              : active
                ? accent
                : (isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)');
            const cardBg = active
              ? (type.id === 'online' ? 'rgba(108, 92, 231, 0.10)' : 'rgba(0, 212, 170, 0.10)')
              : (isDarkMode ? '#182032' : '#FFFFFF');

            return (
              <TouchableOpacity
                key={type.id}
                disabled={!type.enabled}
                style={[
                  styles.typeCard,
                  {
                    backgroundColor: cardBg,
                    borderColor: cardBorderColor,
                    borderWidth: active ? 2 : 1,
                    opacity: type.enabled ? 1 : 0.55,
                    ...shadows.sm,
                  },
                ]}
                onPress={() => {
                  setSelectedType(type.id);
                  setTimeout(() => handleContinue(type.id), 120);
                }}
                activeOpacity={0.88}
              >
                {type.recommended && type.enabled && (
                  <View style={[styles.recommendedBadge, { backgroundColor: accent }]}>
                    <Text style={styles.recommendedBadgeText}>RECOMMENDED</Text>
                  </View>
                )}

                <View style={[styles.iconContainer, { backgroundColor: type.color + '18' }]}>
                  <Ionicons name={type.icon} size={26} color={type.color} />
                </View>

                <View style={styles.textContainer}>
                  <View style={styles.titleFeeRow}>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{type.title}</Text>
                    <Text style={[styles.feeBadgeText, { color: accent }]}>{type.feeLabel}</Text>
                  </View>
                  <Text style={[styles.cardDesc, { color: colors.textSecondary }]}>
                    {type.enabled ? type.desc : type.disabledReason}
                  </Text>

                  <View style={styles.metaRow}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Ionicons name="time-outline" size={13} color={type.enabled ? type.color : colors.textMuted} />
                      <Text style={[styles.waitText, { color: type.enabled ? type.color : colors.textMuted }]}>
                        {type.duration}
                      </Text>
                    </View>
                    <Text style={[styles.timingText, { color: colors.textMuted }]}>{type.timing}</Text>
                  </View>
                </View>

                {active && (
                  <View style={[styles.checkIndicator, { backgroundColor: accent }]}>
                    <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backgroundContainer: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
    zIndex: -1,
  },
  orb1: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    top: -50,
    left: -100,
  },
  orb2: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    top: 250,
    right: -100,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: {
    fontSize: 20,
  },
  headerTitle: {
    ...typography.headlineMedium,
    fontWeight: '700',
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  doctorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  doctorInfo: {
    flex: 1,
    marginLeft: spacing.lg,
  },
  doctorName: {
    ...typography.bodyLarge,
    fontWeight: '800',
  },
  specialty: {
    ...typography.bodyMedium,
    fontWeight: '600',
    marginTop: 2,
  },
  clinicLabel: {
    fontSize: 12,
    marginTop: 4,
  },
  preselectedBanner: {
    borderWidth: 1,
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    marginBottom: spacing.lg,
  },
  preselectedText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  instructionText: {
    ...typography.bodyLarge,
    fontWeight: '700',
    marginBottom: spacing.md,
  },
  optionsContainer: {
    gap: spacing.lg,
  },
  typeCard: {
    flexDirection: 'row',
    padding: spacing.lg,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  recommendedBadge: {
    position: 'absolute',
    top: 0,
    right: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
    borderBottomLeftRadius: borderRadius.md,
  },
  recommendedBadgeText: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  iconContainer: {
    width: 54,
    height: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.lg,
  },
  typeIcon: {
    fontSize: 26,
  },
  textContainer: {
    flex: 1,
  },
  titleFeeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingRight: spacing.xs,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  feeBadgeText: {
    fontSize: 16,
    fontWeight: '800',
  },
  cardDesc: {
    fontSize: 12.5,
    marginTop: 4,
    lineHeight: 18,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm + 2,
  },
  waitText: {
    fontSize: 11,
    fontWeight: '700',
  },
  timingText: {
    fontSize: 11,
    fontWeight: '600',
  },
  checkIndicator: {
    position: 'absolute',
    bottom: spacing.md,
    right: spacing.md,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkIcon: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '800',
  },
});

export default AppointmentTypeScreen;
