import { palette } from '../../theme/palette';
import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StatusBar,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { useUser } from '../../context/UserContext';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import staffApi from '../../services/api/staffDashboardApi';

const getLocalDateString = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const getPatientDisplayName = (apt) =>
  apt?.walkInPatient?.name ||
  apt?.patientName ||
  apt?.userId?.name ||
  'Patient';

const getQueueNumber = (apt) => apt?.queueNumber || apt?.tokenNumber || '-';

const StaffQueueScreen = ({ navigation }) => {
  const { user } = useUser();
  const { colors, isDarkMode } = useTheme();
  const { subscribe, isConnected } = useSocket();
  const [doctors, setDoctors] = useState([]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const [queue, setQueue] = useState([]);
  const [queueInfo, setQueueInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingAction, setUpdatingAction] = useState(false);
  const [currentPatient, setCurrentPatient] = useState(null);

  const clinicId = user?.clinicId?._id || user?.clinicId;

  const fetchDoctors = useCallback(async () => {
    if (!clinicId) {
      setLoading(false);
      return;
    }
    try {
      const data = await staffApi.getClinicDoctors(clinicId);
      const doctorList = Array.isArray(data) ? data : data?.doctors || [];
      setDoctors(doctorList);
      if (doctorList.length > 0 && !selectedDoctor) {
        setSelectedDoctor(doctorList[0]);
      } else if (doctorList.length === 0) {
        setLoading(false);
      }
    } catch (error) {
      console.log('Error fetching doctors:', error.message);
      setLoading(false);
    }
  }, [clinicId, selectedDoctor]);

  const fetchQueue = useCallback(async () => {
    if (!selectedDoctor?._id) {
      setLoading(false);
      return;
    }
    const today = getLocalDateString();
    try {
      const [queueRes, infoRes] = await Promise.all([
        staffApi.getDoctorUnifiedQueue(selectedDoctor._id, today),
        staffApi.getDoctorQueueInfo(selectedDoctor._id, today, 'all').catch(() => null),
      ]);
      const queueList = Array.isArray(queueRes) ? queueRes : queueRes?.queue || [];
      setQueue(queueList);
      setQueueInfo(infoRes?.success ? infoRes : null);

      const current = queueList.find(
        (p) => p.status === 'in_progress' || p.status === 'in-consultation'
      );
      setCurrentPatient(current || null);
    } catch (error) {
      console.log('Error fetching queue:', error.message);
      setQueue([]);
    } finally {
      setLoading(false);
    }
  }, [selectedDoctor?._id]);

  useEffect(() => { fetchDoctors(); }, [fetchDoctors]);
  useEffect(() => { if (selectedDoctor) fetchQueue(); }, [fetchQueue, selectedDoctor]);

  useFocusEffect(
    useCallback(() => {
      if (selectedDoctor?._id) {
        fetchQueue();
      }
    }, [selectedDoctor?._id, fetchQueue])
  );

  useEffect(() => {
    if (!selectedDoctor?._id) return;
    const poll = setInterval(fetchQueue, 15000);
    return () => clearInterval(poll);
  }, [selectedDoctor?._id, fetchQueue]);

  useEffect(() => {
    if (!isConnected || !selectedDoctor?._id) return;
    const u1 = subscribe(SOCKET_EVENTS.QUEUE_UPDATED, fetchQueue);
    const u2 = subscribe(SOCKET_EVENTS.APPOINTMENT_UPDATED, fetchQueue);
    const u3 = subscribe(SOCKET_EVENTS.APPOINTMENT_CREATED, fetchQueue);
    return () => { u1(); u2(); u3(); };
  }, [isConnected, subscribe, selectedDoctor?._id, fetchQueue]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchQueue();
    setRefreshing(false);
  }, [fetchQueue]);

  const waitingPatients = queue
    .filter((p) => ['pending', 'confirmed', 'scheduled', 'waiting'].includes(p.status))
    .sort((a, b) => (Number(a.queueNumber || a.tokenNumber || 0) - Number(b.queueNumber || b.tokenNumber || 0)));

  const completedPatients = queue
    .filter((p) => p.status === 'completed')
    .sort((a, b) => (Number(a.queueNumber || a.tokenNumber || 0) - Number(b.queueNumber || b.tokenNumber || 0)));

  const handleMarkDone = async (appointmentId) => {
    if (!appointmentId || updatingAction) return;
    setUpdatingAction(true);
    try {
      await staffApi.updateUnifiedAppointmentStatus(appointmentId, 'completed');
      Alert.alert('Completed', 'Patient marked as completed. Live queue updated.');
      await fetchQueue();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to update appointment');
    } finally {
      setUpdatingAction(false);
    }
  };

  const handleCallNext = async () => {
    if (waitingPatients.length === 0 || updatingAction) {
      Alert.alert('Info', 'No waiting patients in queue');
      return;
    }
    setUpdatingAction(true);
    try {
      if (currentPatient?._id) {
        await staffApi.updateUnifiedAppointmentStatus(currentPatient._id, 'completed');
      }
      await staffApi.updateUnifiedAppointmentStatus(waitingPatients[0]._id, 'in_progress');
      Alert.alert(
        'Next Patient Called',
        `Now serving Queue #${getQueueNumber(waitingPatients[0])} (${getPatientDisplayName(waitingPatients[0])})`
      );
      await fetchQueue();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to advance queue');
    } finally {
      setUpdatingAction(false);
    }
  };

  const handleStartPatient = async (appointment) => {
    if (!appointment?._id || updatingAction) return;
    setUpdatingAction(true);
    try {
      await staffApi.updateUnifiedAppointmentStatus(appointment._id, 'in_progress');
      await fetchQueue();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to start consultation');
    } finally {
      setUpdatingAction(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={palette.coral} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Clinic Queue</Text>
        <TouchableOpacity
          style={styles.addBtn}
          onPress={() =>
            navigation.navigate('StaffBookAppointment', {
              doctorId: selectedDoctor?._id,
              doctorName: selectedDoctor?.name,
            })
          }
        >
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {doctors.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.doctorSelector}>
          {doctors.map(doc => (
            <TouchableOpacity
              key={doc._id}
              style={[
                styles.doctorChip,
                { backgroundColor: selectedDoctor?._id === doc._id ? palette.coral : colors.surface }
              ]}
              onPress={() => { setSelectedDoctor(doc); setLoading(true); }}
            >
              <Text style={[
                styles.doctorChipText,
                { color: selectedDoctor?._id === doc._id ? '#fff' : colors.textPrimary }
              ]}>
                Dr. {doc.name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.coral} />}
      >
        {selectedDoctor && queueInfo?.windowLabel ? (
          <View style={[styles.windowBanner, { backgroundColor: colors.surface }]}>
            <Ionicons name="time-outline" size={16} color={palette.coral} />
            <Text style={[styles.windowBannerText, { color: colors.textPrimary }]}>
              Consultation Hours: {queueInfo.windowLabel}
            </Text>
          </View>
        ) : null}

        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: '#F59E0B20' }]}>
            <Text style={[styles.statValue, { color: '#F59E0B' }]}>{waitingPatients.length}</Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Waiting</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#3B82F620' }]}>
            <Text style={[styles.statValue, { color: palette.info }]}>
              {currentPatient ? `#${getQueueNumber(currentPatient)}` : '0'}
            </Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Running</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: '#10B98120' }]}>
            <Text style={[styles.statValue, { color: palette.positive }]}>{completedPatients.length}</Text>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>Completed</Text>
          </View>
        </View>

        {currentPatient && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Now Seeing</Text>
            <View style={[styles.currentCard, { backgroundColor: '#3B82F620', borderColor: palette.info }]}>
              <View style={styles.currentToken}>
                <Text style={styles.currentTokenText}>#{getQueueNumber(currentPatient)}</Text>
              </View>
              <View style={styles.currentInfo}>
                <Text style={[styles.currentName, { color: colors.textPrimary }]}>
                  {getPatientDisplayName(currentPatient)}
                </Text>
                <Text style={[styles.currentTime, { color: colors.textSecondary }]}>
                  {currentPatient.consultationType === 'online' ? 'Online Visit' : 'Clinic Visit'}
                  {currentPatient.consultationStartTime
                    ? ` • Started ${new Date(currentPatient.consultationStartTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.doneBtn}
                onPress={() => handleMarkDone(currentPatient._id)}
                disabled={updatingAction}
              >
                <Ionicons name="checkmark-circle" size={16} color="#fff" />
                <Text style={styles.doneBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {waitingPatients.length > 0 && (
          <TouchableOpacity
            style={[styles.callNextBtn, updatingAction && { opacity: 0.7 }]}
            onPress={handleCallNext}
            disabled={updatingAction}
          >
            <Ionicons name="megaphone-outline" size={18} color="#fff" />
            <Text style={styles.callNextBtnText}>
              {currentPatient ? 'Complete Current & Call Next' : 'Call Next Patient'} (#{getQueueNumber(waitingPatients[0])})
            </Text>
          </TouchableOpacity>
        )}

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
            Waiting Queue ({waitingPatients.length})
          </Text>

          {waitingPatients.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
              <Ionicons name="checkmark-done-circle-outline" size={36} color={palette.positive} />
              <Text style={[styles.emptyText, { color: colors.textSecondary, marginTop: 8 }]}>
                No patients waiting
              </Text>
            </View>
          ) : (
            waitingPatients.map((patient, index) => (
              <View key={patient._id || index} style={[styles.queueCard, { backgroundColor: colors.surface }]}>
                <View style={styles.queueToken}>
                  <Text style={styles.queueTokenText}>#{getQueueNumber(patient)}</Text>
                </View>
                <View style={styles.queueInfo}>
                  <Text style={[styles.queueName, { color: colors.textPrimary }]}>
                    {getPatientDisplayName(patient)}
                  </Text>
                  <Text style={[styles.queueTime, { color: colors.textMuted }]}>
                    {patient.isWalkIn ? 'Walk-in' : 'Booked'} • {patient.consultationType === 'online' ? 'Online' : 'Clinic'}
                  </Text>
                </View>
                {!currentPatient && index === 0 ? (
                  <TouchableOpacity
                    style={styles.startBtn}
                    onPress={() => handleStartPatient(patient)}
                    disabled={updatingAction}
                  >
                    <Text style={styles.startBtnText}>Start</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))
          )}
        </View>

        {completedPatients.length > 0 && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              Completed Today ({completedPatients.length})
            </Text>
            <View style={styles.completedChipsWrap}>
              {completedPatients.map((apt, idx) => (
                <View key={apt._id || idx} style={styles.completedChip}>
                  <Ionicons name="checkmark-circle" size={14} color={palette.positive} />
                  <Text style={styles.completedChipText}>
                    #{getQueueNumber(apt)} {getPatientDisplayName(apt)}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {doctors.length === 0 && (
          <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
            <Ionicons name="medkit-outline" size={36} color={palette.coral} />
            <Text style={[styles.emptyText, { color: colors.textSecondary, marginTop: 8 }]}>
              No doctors found for this clinic
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, ...typography.headlineMedium, textAlign: 'center' },
  addBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: palette.coral, alignItems: 'center', justifyContent: 'center' },
  doctorSelector: { paddingHorizontal: spacing.xl, marginBottom: spacing.md, maxHeight: 50 },
  doctorChip: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.full, marginRight: spacing.sm },
  doctorChipText: { ...typography.labelMedium, fontWeight: '600' },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  windowBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: spacing.md, borderRadius: borderRadius.lg, marginBottom: spacing.md },
  windowBannerText: { ...typography.bodySmall, fontWeight: '600' },
  statsRow: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.xl },
  statCard: { flex: 1, padding: spacing.lg, borderRadius: borderRadius.lg, alignItems: 'center' },
  statValue: { ...typography.headlineMedium, fontWeight: '700' },
  statLabel: { ...typography.labelSmall, marginTop: 2 },
  section: { marginBottom: spacing.xl },
  sectionTitle: { ...typography.bodyLarge, fontWeight: '600', marginBottom: spacing.md },
  currentCard: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, borderRadius: borderRadius.lg, borderWidth: 2 },
  currentToken: { width: 52, height: 52, borderRadius: 26, backgroundColor: palette.info, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  currentTokenText: { color: '#fff', ...typography.headlineSmall, fontWeight: '700' },
  currentInfo: { flex: 1, marginRight: spacing.sm },
  currentName: { ...typography.bodyLarge, fontWeight: '600' },
  currentTime: { ...typography.bodySmall },
  doneBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.positive, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
  doneBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  callNextBtn: { flexDirection: 'row', gap: 8, backgroundColor: palette.coral, paddingVertical: spacing.lg, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xl },
  callNextBtnText: { color: '#fff', fontWeight: '600', ...typography.bodyLarge },
  emptyCard: { padding: spacing.xxl, borderRadius: borderRadius.lg, alignItems: 'center' },
  emptyText: { ...typography.bodyMedium },
  queueCard: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, borderRadius: borderRadius.lg, marginBottom: spacing.sm },
  queueToken: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#F59E0B20', alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  queueTokenText: { color: '#F59E0B', ...typography.bodyLarge, fontWeight: '700' },
  queueInfo: { flex: 1 },
  queueName: { ...typography.bodyMedium, fontWeight: '600' },
  queueTime: { ...typography.labelSmall },
  startBtn: { backgroundColor: palette.info, paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 2, borderRadius: borderRadius.md },
  startBtnText: { color: '#fff', fontWeight: '600', fontSize: 12 },
  completedChipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  completedChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#10B98118', paddingHorizontal: 10, paddingVertical: 6, borderRadius: borderRadius.full },
  completedChipText: { color: palette.positive, fontSize: 12, fontWeight: '600' },
});

export default StaffQueueScreen;
