import { palette } from '../../../theme/palette';


// Based on requirements from ticket #373
import React, { useEffect } from 'react';
// import { debounce } from '../utils/helpers';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import Animated, {
  FadeInDown,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated'
import { useTheme } from '../../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../../theme/typography';
import { shadows } from '../../../theme/shadows';

let LiveQueueStatus = ({ appointments = [], activeQueue }) => {
  const { colors, isDarkMode } = useTheme();
  const navigation = useNavigation();
  const pulseOpacity = useSharedValue(0.4);
  const fillProgress = useSharedValue(0);

  const position = activeQueue?.userPosition ?? 3;
  const waitTime = activeQueue?.estimatedWaitMinutes ?? 15;
  const isYourTurn = activeQueue?.isYourTurn ?? false;
  const queueStatus = activeQueue?.status || (isYourTurn ? 'active' : 'waiting');

  let activeStep = 0;
  if (position > 1) {
    activeStep = 1;
  } else if (position === 1 || isYourTurn) {
    activeStep = 2;
  }
  const ratio = activeStep / 3;

  useEffect(() => {
    pulseOpacity.value = withRepeat(
      withTiming(1.0, { duration: 1200 }),
      -1,
      true
    );
    fillProgress.value = withTiming(ratio, { duration: 1500 });
    return () => {
      cancelAnimation(pulseOpacity);
      cancelAnimation(fillProgress);
    };
  }, [activeStep, ratio, fillProgress, pulseOpacity]);

  const animatedProgressStyle = useAnimatedStyle(() => ({
    width: `${fillProgress.value * 100}%`,
  }));

  const animatedActiveStepStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
    transform: [{ scale: withSpring(activeStep >= 2 ? 1.2 : 1) }],
  }));

  if (!activeQueue || !appointments || appointments.length === 0) {
    return null;
  }

  if (queueStatus !== 'waiting' && queueStatus !== 'active') {
    return null;
  }

  const todayAppointment = appointments.find(a => a.id === activeQueue?.appointmentId) || appointments[0];
  const myQueueNum = activeQueue?.userQueueNumber ?? todayAppointment?.queueNumber ?? position;
  const runningNum = activeQueue?.runningQueueNumber || null;
  const completedList = Array.isArray(activeQueue?.completedQueueNumbers) ? activeQueue.completedQueueNumbers : [];

  return (
   <Animated.View
      entering={FadeInDown.springify().damping(16)}
      style={[
        styles.card,
        {
          backgroundColor: isDarkMode ? '#171E2D' : palette.wash,
          borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.03)',
          ...shadows.md,
        },
      ]}
    >

      <View style={styles.topRow}>
        <View style={styles.liveBadgeContainer}>
          <Animated.View style={[styles.liveDot, { backgroundColor: colors.error }]} />
          <Text style={[styles.liveText, { color: colors.error }]}>LIVE QUEUE TRACKER</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Ionicons name={todayAppointment.type === 'video' ? 'videocam-outline' : 'medkit-outline'} size={13} color={colors.textMuted} />
          <Text style={[styles.timeLabel, { color: colors.textMuted }]}>
            {todayAppointment.type === 'video' ? 'Video' : 'In-Clinic'} · Today
          </Text>
        </View>
      </View>

      <View style={styles.doctorInfoRow}>
        <View>
          <Text style={[styles.docName, { color: colors.textPrimary }]}>{todayAppointment.doctorName}</Text>
          <Text style={[styles.docSpec, { color: colors.textMuted }]}>{todayAppointment.specialty}</Text>

        </View>
        <TouchableOpacity
          style={[styles.trackBtn, { backgroundColor: colors.primary }]}
          activeOpacity={0.8}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Track live queue status"
          onPress={() => navigation.navigate('AppointmentDetails', { appointmentId: todayAppointment.id })}
        >
          <Text style={styles.trackBtnText} maxFontSizeMultiplier={1.4}>Track Live</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.stepperContainer}>

        <View style={[styles.progressLineBg, { backgroundColor: isDarkMode ? '#2A344A' : palette.line }]}>
          <Animated.View style={[styles.progressLineFill, { backgroundColor: colors.success }, animatedProgressStyle]} />
        </View>

        <View style={styles.stepsRow}>

          <View style={styles.stepNodeContainer}>
            <View style={[styles.nodeCircle, activeStep >= 0 ? { backgroundColor: colors.success } : { backgroundColor: palette.nightMuted }]} />
            <Text style={[styles.stepLabel, { color: colors.textPrimary, fontWeight: activeStep === 0 ? '800' : '500' }]}>Arrived</Text>
          </View>

          <View style={styles.stepNodeContainer}>
            <Animated.View style={[styles.nodeCircle, activeStep >= 1 ? { backgroundColor: colors.success } : { backgroundColor: palette.nightMuted }, activeStep === 1 && animatedActiveStepStyle]} />
            <Text style={[styles.stepLabel, { color: colors.textPrimary, fontWeight: activeStep === 1 ? '800' : '500' }]}>Consulting</Text>
          </View>

          <View style={styles.stepNodeContainer}>
            <Animated.View style={[styles.nodeCircle, activeStep >= 2 ? { backgroundColor: colors.primary } : { backgroundColor: palette.nightMuted }, activeStep === 2 && animatedActiveStepStyle]} />
            <Text style={[styles.stepLabel, { color: colors.textPrimary, fontWeight: activeStep === 2 ? '800' : '500' }]}>Your Turn</Text>
          </View>

          <View style={styles.stepNodeContainer}>
            <View style={[styles.nodeCircle, activeStep >= 3 ? { backgroundColor: colors.success } : { backgroundColor: palette.nightMuted }]} />
            <Text style={[styles.stepLabel, { color: colors.textPrimary, fontWeight: activeStep === 3 ? '800' : '500' }]}>Finished</Text>
          </View>
        </View>
      </View>

      <View style={[styles.metricsRow, { backgroundColor: isDarkMode ? '#1E283C' : '#FFFFFF' }]}>
       <View style={styles.metricItem}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Your Queue #</Text>
          <Text style={[styles.metricVal, { color: colors.primary }]}>
            #{myQueueNum}
          </Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.metricItem}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Running Now</Text>
          <Text style={[styles.metricVal, { color: runningNum ? '#6366F1' : colors.textPrimary }]}>
            {runningNum ? `#${runningNum}` : (completedList.length > 0 ? `#${completedList[completedList.length - 1]} Done` : 'Starting')}
          </Text>
        </View>

        <View style={styles.divider} />

        <View style={styles.metricItem}>
          <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Est. Wait</Text>
          <Text style={[styles.metricVal, { color: colors.textPrimary }]}>
            {isYourTurn ? 'Now' : `~${waitTime}m`}
         </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        <Ionicons
          name={completedList.length > 0 ? 'checkmark-circle-outline' : 'megaphone-outline'}
          size={14}
          color={completedList.length > 0 ? '#10B981' : colors.textMuted}
        />
        <Text style={[styles.statusText, { color: completedList.length > 0 ? '#10B981' : colors.textMuted }]}>
          {isYourTurn
            ? 'It is your turn now. Please proceed to consultation.'
            : completedList.length > 0
              ? `Completed: ${completedList.map(n => `Queue #${n}`).join(', ')}${runningNum ? ` · Running #${runningNum}` : ''}`
              : runningNum
                ? `Doctor is currently consulting Queue #${runningNum}`
                : 'Doctor queue will start shortly.'}
        </Text>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
   marginBottom: spacing.lg,
    borderWidth: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  liveBadgeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveText: {
   fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  timeLabel: {
    fontSize: 10,
    fontWeight: '600',
  },
  doctorInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  docName: {
    ...typography.bodyMedium,
    fontSize: 15,
    fontWeight: '800',
  },
  docSpec: {
   ...typography.labelSmall,
    fontSize: 11,
    marginTop: 1,
  },
  trackBtn: {
   paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
  },
  trackBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },

  stepperContainer: {
    position: 'relative',
    height: 55,
    marginBottom: spacing.md,
    justifyContent: 'center',
  },
  progressLineBg: {
    position: 'absolute',
    left: '12%',
    right: '12%',
    height: 4,
    borderRadius: 2,
    top: 10,
  },
  progressLineFill: {
    height: '100%',
    borderRadius: 2,
  },
  stepsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stepNodeContainer: {
    alignItems: 'center',
    width: '24%',
  },
  nodeCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 3,
    borderColor: '#FFFFFF',
   marginBottom: 6,
    zIndex: 2,
  },
  stepLabel: {
    fontSize: 9,
    textAlign: 'center',
  },

  metricsRow: {
    flexDirection: 'row',
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
    justifyContent: 'space-around',
    alignItems: 'center',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(0, 0, 0, 0.02)',
  },
  metricItem: {
   alignItems: 'center',
  },
  metricLabel: {
    fontSize: 8.5,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metricVal: {
    fontSize: 16,
    fontWeight: '800',
    marginTop: 2,
  },
  divider: {
    width: 1,
    height: '60%',
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
});

export default React.memo(LiveQueueStatus);
