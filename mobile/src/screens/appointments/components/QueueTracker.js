import { palette } from '../../../theme/palette';


import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, ScrollView,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../../context/ThemeContext';

import { useSocket, SOCKET_EVENTS } from '../../../context/SocketContext';
import { typography, spacing, borderRadius } from '../../../theme/typography';
import apiClient from '../../../services/api/apiClient';

const QueueTracker = ({ appointmentId, clinicId, doctorId, initialPosition, initialWait }) => {
  const { colors } = useTheme();
  const styles = React.useMemo(() => makeStyles(colors), [colors]);
  const { subscribe, joinRoom, leaveRoom, isConnected } = useSocket();

  const [queueData, setQueueData] = useState({
    position:       initialPosition || null,
    userQueueNumber: initialPosition || null,
    patientsAhead:  null,
    estimatedWait:  initialWait    || null,
    estimatedTime:  null,
    isYourTurn:     false,
    isAlmostTurn:   false,
    userCompleted:  false,
    doctorStatus:   null,
    currentToken:   null,
    runningQueueNumber: null,
    completedQueueNumbers: [],
    waitingQueueNumbers: [],
    bookedQueueNumbers: [],
    windowLabel:    null,
    totalInQueue:   null,
    recommendation: null,
    serverTime:     null,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const mountedRef = useRef(true);

  const fetchQueueStatus = useCallback(async () => {
    if (!appointmentId) return;
    try {
      const res = await apiClient.get(`/appointments/my-queue/${appointmentId}`, {
        params: { _t: Date.now() },
      });
      if (!mountedRef.current) return;
      if (res.data?.success) {
        applyQueueData(res.data);
      }
    } catch (err) {
      if (mountedRef.current) setError('Could not load queue status');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [appointmentId]);

  const applyQueueData = (data) => {
    setQueueData({
      position:       data.userPosition       ?? null,
      userQueueNumber: data.userQueueNumber   ?? initialPosition ?? null,
      patientsAhead:  data.patientsAhead      ?? null,
      estimatedWait:  data.estimatedWaitMinutes ?? null,
      estimatedTime:  data.estimatedArrivalTime ?? null,
      isYourTurn:     data.isYourTurn          ?? false,
      isAlmostTurn:   data.isAlmostTurn        ?? false,
      userCompleted:  data.userCompleted       ?? false,
      doctorStatus:   data.currentlySeeing ? 'in_progress' : 'waiting',
      currentToken:   data.currentToken        ?? null,
      runningQueueNumber: data.runningQueueNumber ?? null,
      completedQueueNumbers: Array.isArray(data.completedQueueNumbers) ? data.completedQueueNumbers : [],
      waitingQueueNumbers: Array.isArray(data.waitingQueueNumbers) ? data.waitingQueueNumbers : [],
      bookedQueueNumbers: Array.isArray(data.bookedQueueNumbers) ? data.bookedQueueNumbers : [],
      windowLabel:    data.windowLabel         ?? null,
      totalInQueue:   data.totalInQueue        ?? null,
      recommendation: data.recommendation      ?? null,
      serverTime:     data.serverTime          ?? null,
    });
    setError(null);
  };
  useEffect(() => {
    mountedRef.current = true;
    fetchQueueStatus();
    const poll = setInterval(fetchQueueStatus, 10000);

    return () => {
      mountedRef.current = false;
      clearInterval(poll);
    };
  }, [fetchQueueStatus]);

  useEffect(() => {
    if (!isConnected) return;

    const queueRoom = clinicId && doctorId ? `queue:${clinicId}:${doctorId}` : null;
    if (queueRoom) joinRoom(queueRoom);

    const unsubPosition = subscribe(SOCKET_EVENTS.QUEUE_POSITION_CHANGED, (data) => {
      if (!mountedRef.current) return;
      if (data.appointmentId && data.appointmentId !== appointmentId) return;
      applyQueueData(data);
   });

   const unsubTurn = subscribe(SOCKET_EVENTS.QUEUE_YOUR_TURN, (data) => {
      if (!mountedRef.current) return;
      if (data.appointmentId && data.appointmentId !== appointmentId) return;
      setQueueData(prev => ({
        ...prev,
        isYourTurn:    true,
        isAlmostTurn:  true,
        estimatedWait: 0,
        position:      1,
        patientsAhead: 0,
      }));
    });
    const unsubUpdated = subscribe(SOCKET_EVENTS.QUEUE_UPDATED, () => {
      if (!mountedRef.current) return;
      fetchQueueStatus();
    });
    const unsubAptUpdated = subscribe(SOCKET_EVENTS.APPOINTMENT_UPDATED, () => {
      if (!mountedRef.current) return;
      fetchQueueStatus();
    });

    return () => {
      unsubPosition();
      unsubTurn();
      unsubUpdated();
      unsubAptUpdated();
      if (queueRoom) leaveRoom(queueRoom);
    };
  }, [isConnected, appointmentId, clinicId, doctorId, subscribe, joinRoom, leaveRoom, fetchQueueStatus]);

  const getGradient = () => {
    if (queueData.userCompleted) return [palette.positive, '#059669'];
    if (queueData.isYourTurn)    return [palette.positive, '#059669'];
    if (queueData.isAlmostTurn)  return ['#F59E0B', '#D97706'];
    return colors.gradientPrimary || [palette.mint, palette.teal];
  };

  const myTokenNum = queueData.userQueueNumber || initialPosition;
  const completedSet = new Set(queueData.completedQueueNumbers || []);
  const stripCount = Math.max(myTokenNum || 1, ...(queueData.bookedQueueNumbers || [1]));
  const stripTokens = Array.from({ length: Math.min(stripCount, 12) }, (_, idx) => idx + 1);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textMuted }]}>Loading queue status...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary }]}>Live Queue Progress</Text>
        <TouchableOpacity onPress={fetchQueueStatus} style={styles.liveBadge}>
          <View style={[styles.liveDot, { backgroundColor: colors.success }]} />
          <Text style={[styles.liveText, { color: colors.success }]}>
            {isConnected ? 'LIVE' : 'AUTO SYNC'}
          </Text>
          <Ionicons name="refresh-outline" size={12} color={colors.textMuted} style={{ marginLeft: 4 }} />
        </TouchableOpacity>
      </View>

      {queueData.windowLabel ? (
        <View style={[styles.windowRow, { backgroundColor: colors.primary + '12', borderColor: colors.primary + '25' }]}>
          <Ionicons name="time-outline" size={14} color={colors.primary} />
          <Text style={[styles.windowText, { color: colors.primary }]}>
            Doctor Hours: {queueData.windowLabel}
          </Text>
        </View>
      ) : null}

      <View style={styles.content}>
        <LinearGradient colors={getGradient()} style={styles.positionCircle}>
          <Text style={styles.positionNumber}>
            {myTokenNum ? `#${myTokenNum}` : (queueData.position ?? '—')}
          </Text>
          <Text style={styles.positionLabel}>
            {queueData.userCompleted ? 'Completed' : (queueData.isYourTurn ? 'Your turn' : 'Your queue')}
          </Text>
        </LinearGradient>
       <View style={styles.stats}>
          <View style={styles.statRow}>
           <Ionicons name="radio-outline" size={16} color={queueData.runningQueueNumber ? '#6366F1' : colors.textMuted} style={styles.statIcon} />
            <View>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Currently Running</Text>
              <Text style={[styles.statValue, { color: queueData.runningQueueNumber ? '#6366F1' : colors.textPrimary }]}>
                {queueData.runningQueueNumber
                  ? `Queue #${queueData.runningQueueNumber}`
                  : queueData.completedQueueNumbers.length > 0
                    ? `Completed up to #${queueData.completedQueueNumbers[queueData.completedQueueNumbers.length - 1]}`
                    : 'Starting Soon'}
              </Text>
            </View>
          </View>

          <View style={styles.statRow}>
           <Ionicons name="checkmark-done-circle-outline" size={16} color="#10B981" style={styles.statIcon} />
            <View>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Completed Appointments</Text>
              <Text style={[styles.statValue, { color: queueData.completedQueueNumbers.length > 0 ? '#10B981' : colors.textPrimary }]}>
                {queueData.completedQueueNumbers.length > 0
                  ? queueData.completedQueueNumbers.map(n => `Queue #${n}`).join(', ')
                  : 'None completed yet'}
             </Text>
            </View>
          </View>

          <View style={styles.statRow}>
            <Ionicons name="people-outline" size={16} color={colors.primary} style={styles.statIcon} />
            <View>
              <Text style={[styles.statLabel, { color: colors.textMuted }]}>Patients Ahead of You</Text>
              <Text style={[styles.statValue, { color: colors.textPrimary }]}>
                {queueData.userCompleted ? '0 (Done)' : (queueData.patientsAhead !== null ? `${queueData.patientsAhead} ahead` : '—')}
              </Text>
            </View>
          </View>
       </View>
      </View>

      {stripTokens.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tokenStrip}>
          {stripTokens.map((t) => {
            const isComp = completedSet.has(t);
            const isRun = queueData.runningQueueNumber === t;
            const isMe = myTokenNum === t;
            return (
              <View
                key={t}
                style={[
                  styles.tokenChip,
                  isComp && { backgroundColor: '#10B98118', borderColor: '#10B98155' },
                  isRun && { backgroundColor: '#6366F118', borderColor: '#6366F1' },
                  isMe && !isComp && !isRun && { backgroundColor: colors.primary + '1A', borderColor: colors.primary },
                  !isComp && !isRun && !isMe && { backgroundColor: 'rgba(148,163,184,0.08)', borderColor: 'rgba(148,163,184,0.25)' },
                ]}
              >
                <Text style={[
                  styles.tokenChipNum,
                  { color: isComp ? '#10B981' : isRun ? '#6366F1' : isMe ? colors.primary : colors.textPrimary }
                ]}>
                  #{t}{isMe ? ' (You)' : ''}
                </Text>
                <Text style={[
                  styles.tokenChipState,
                  { color: isComp ? '#10B981' : isRun ? '#6366F1' : isMe ? colors.primary : colors.textMuted }
                ]}>
                  {isComp ? 'Completed' : isRun ? 'Running' : 'Queued'}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      )}

      {queueData.userCompleted ? (
        <View style={[styles.alertBanner, { backgroundColor: `${colors.success}18` }]}>
          <Ionicons name="checkmark-done-circle" size={18} color={colors.success} style={styles.alertIcon} />
          <Text style={[styles.alertText, { color: colors.success }]}>
            Your appointment (Queue #{myTokenNum}) has been marked completed.
          </Text>
        </View>
      ) : queueData.isYourTurn ? (
        <View style={[styles.alertBanner, { backgroundColor: `${colors.success}18` }]}>
          <Ionicons name="notifications-outline" size={18} color={colors.success} style={styles.alertIcon} />
          <Text style={[styles.alertText, { color: colors.success }]}>
            It is your turn now! Please proceed to consultation.
         </Text>
        </View>
      ) : null}
      {!queueData.userCompleted && !queueData.isYourTurn && queueData.isAlmostTurn && (
        <View style={[styles.alertBanner, { backgroundColor: `${colors.warning}18` }]}>
          <Ionicons name="flash-outline" size={18} color={colors.warning} style={styles.alertIcon} />
          <Text style={[styles.alertText, { color: colors.warning }]}>
            Almost your turn — please be ready at the clinic
          </Text>
        </View>
      )}
      {queueData.recommendation?.message && !queueData.isYourTurn && !queueData.isAlmostTurn && (
        <Text style={[styles.recommendation, { color: colors.textSecondary }]}>
         {queueData.recommendation.message}
        </Text>
      )}
      {error && (
        <TouchableOpacity onPress={fetchQueueStatus} style={styles.retryRow}>
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]}> Retry</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const makeStyles = (colors) => StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  loadingContainer: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    padding: spacing.lg, marginBottom: spacing.lg,
  },
  loadingText: { ...typography.bodySmall, marginLeft: spacing.sm },
  header: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: spacing.lg,
  },
  title: { ...typography.headlineSmall, fontWeight: '700' },
  liveBadge: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xs,
    borderRadius: borderRadius.full,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, marginRight: spacing.xs },
  liveText: { ...typography.labelSmall, fontWeight: '700' },
  content: { flexDirection: 'row', alignItems: 'flex-start' },
  positionCircle: {
    width: 80, height: 80, borderRadius: 40,
    alignItems: 'center', justifyContent: 'center',
    marginRight: spacing.lg, flexShrink: 0,
  },
  positionNumber: { fontSize: 28, fontWeight: '800', color: '#fff', lineHeight: 32 },
  positionLabel: { ...typography.labelSmall, color: 'rgba(255,255,255,0.85)' },
  stats: { flex: 1 },
  statRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  statIcon: { marginRight: spacing.sm, width: 20, textAlign: 'center' },
  statLabel: { ...typography.labelSmall },
  statValue: { ...typography.bodySmall, fontWeight: '600' },
  windowRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: spacing.md,
    paddingVertical: 7, marginBottom: spacing.md,
  },
  windowText: { fontSize: 12, fontWeight: '700' },
  tokenStrip: { gap: 8, paddingTop: spacing.md, paddingBottom: 2 },
  tokenChip: {
    borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6,
    alignItems: 'center', minWidth: 74,
  },
  tokenChipNum: { fontSize: 12.5, fontWeight: '800' },
  tokenChipState: { fontSize: 10, fontWeight: '700', marginTop: 1 },
  alertBanner: {
    flexDirection: 'row', alignItems: 'center',
    padding: spacing.md, borderRadius: borderRadius.md, marginTop: spacing.md,
  },
  alertIcon: { fontSize: 16, marginRight: spacing.sm },
  alertText: { ...typography.bodySmall, fontWeight: '600', flex: 1 },
  recommendation: { ...typography.bodySmall, marginTop: spacing.sm, lineHeight: 18 },
  retryRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  errorText: { ...typography.bodySmall },
  retryText: { ...typography.bodySmall, fontWeight: '600' },
});

export default QueueTracker;
