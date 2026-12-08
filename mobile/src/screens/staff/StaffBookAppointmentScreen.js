import { palette } from '../../theme/palette';
import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { useUser } from '../../context/UserContext';
import staffApi from '../../services/api/staffDashboardApi';

const getLocalDateString = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const StaffBookAppointmentScreen = ({ navigation, route }) => {
  const { patientId, patientName, doctorId, doctorName } = route.params || {};
  const { user } = useUser();
  const { colors, isDarkMode } = useTheme();
  const [loading, setLoading] = useState(false);
  const [doctors, setDoctors] = useState([]);
  const [queueInfo, setQueueInfo] = useState(null);
  const [loadingQueueInfo, setLoadingQueueInfo] = useState(false);

  const [form, setForm] = useState({
    patientId: patientId || '',
    patientName: patientName || '',
    walkInName: patientName || '',
    walkInPhone: '',
    doctorId: doctorId || '',
    doctorName: doctorName || '',
    date: getLocalDateString(),
    consultationType: 'in_person',
    visitType: 'Consultation',
    notes: '',
  });

  const clinicId = user?.clinicId?._id || user?.clinicId;

  useEffect(() => {
    if (patientId || patientName || doctorId || doctorName) {
      setForm((prev) => ({
        ...prev,
        patientId: patientId || prev.patientId,
        patientName: patientName || prev.patientName,
        walkInName: patientName || prev.walkInName,
        doctorId: doctorId || prev.doctorId,
        doctorName: doctorName || prev.doctorName,
      }));
    }
  }, [patientId, patientName, doctorId, doctorName]);

  const fetchDoctors = useCallback(async () => {
    if (!clinicId) return;
    try {
      const data = await staffApi.getClinicDoctors(clinicId);
      const list = data?.doctors || data || [];
      setDoctors(Array.isArray(list) ? list : []);
    } catch (error) {
      console.log('Error fetching doctors:', error.message);
    }
  }, [clinicId]);

  const fetchQueuePreview = useCallback(async () => {
    if (!form.doctorId || !form.date) {
      setQueueInfo(null);
      return;
    }
    setLoadingQueueInfo(true);
    try {
      const data = await staffApi.getDoctorQueueInfo(
        form.doctorId,
        form.date,
        form.consultationType
      );
      setQueueInfo(data?.success ? data : null);
    } catch (error) {
      console.log('Error fetching queue preview:', error.message);
      setQueueInfo(null);
    } finally {
      setLoadingQueueInfo(false);
    }
  }, [form.doctorId, form.date, form.consultationType]);

  useEffect(() => { fetchDoctors(); }, [fetchDoctors]);
  useEffect(() => { fetchQueuePreview(); }, [fetchQueuePreview]);

  const handleSubmit = async () => {
    const trimmedWalkIn = form.walkInName.trim();
    if (!form.patientId && !trimmedWalkIn) {
      Alert.alert('Missing Patient', 'Select a registered patient or enter walk-in patient name');
      return;
    }
    if (!form.doctorId || !form.date) {
      Alert.alert('Missing Details', 'Please select a doctor and valid date');
      return;
    }
    if (queueInfo && queueInfo.available === false) {
      Alert.alert('Unavailable', queueInfo.unavailableReason || 'Doctor is unavailable on this date');
      return;
    }
    if (queueInfo?.isFull) {
      Alert.alert('Queue Full', 'Maximum appointments reached for this date');
      return;
    }

    const selectedDocObj = doctors.find((d) => d._id === form.doctorId);
    const resolvedClinicId =
      selectedDocObj?.clinicId?._id || selectedDocObj?.clinicId || clinicId;
    const reasonText = [form.visitType, form.notes.trim()].filter(Boolean).join(' - ');

    setLoading(true);
    try {
      const payload = {
        doctorId: form.doctorId,
        clinicId: resolvedClinicId,
        date: form.date,
        consultationType: form.consultationType,
        reason: reasonText || 'Clinic Queue Consultation',
        addedBy: user?.id || user?._id,
        ...(form.patientId
          ? { userId: form.patientId }
          : {
              patientName: trimmedWalkIn,
              patientPhone: form.walkInPhone.trim() || undefined,
            }),
      };

      const res = await staffApi.addWalkInAppointment(payload);
      const assignedQueue = res?.queueNumber || res?.tokenNumber || queueInfo?.nextQueueNumber || 1;

      Alert.alert(
        'Added to Queue',
        `${form.patientName || trimmedWalkIn} is confirmed for Queue #${assignedQueue}.`,
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to add patient to queue');
    } finally {
      setLoading(false);
    }
  };

  const consultationModes = [
    { key: 'in_person', label: 'In-Clinic', icon: 'medkit-outline' },
    { key: 'online', label: 'Online', icon: 'videocam-outline' },
  ];

  const visitTypes = [
    { key: 'Consultation', label: 'Consultation' },
    { key: 'Follow-up', label: 'Follow-up' },
    { key: 'Emergency', label: 'Emergency' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Book Queue Appointment</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Patient</Text>
          {form.patientId ? (
            <View style={[styles.selectedCard, { backgroundColor: colors.surface }]}>
              <Text style={[styles.selectedName, { color: colors.textPrimary }]}>
                {form.patientName || 'Selected Patient'}
              </Text>
              <TouchableOpacity
                onPress={() =>
                  setForm({ ...form, patientId: '', patientName: '', walkInName: '', walkInPhone: '' })
                }
              >
                <Text style={styles.changeBtn}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: spacing.sm }}>
              <TouchableOpacity
                style={[styles.selectBtn, { backgroundColor: colors.surface }]}
                onPress={() => navigation.navigate('StaffPatients')}
              >
                <Text style={[styles.selectBtnText, { color: colors.textSecondary }]}>
                  Pick Registered Patient
                </Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
              </TouchableOpacity>
              <TextInput
                style={[styles.input, { backgroundColor: colors.surface, color: colors.textPrimary }]}
                value={form.walkInName}
                onChangeText={(text) => setForm({ ...form, walkInName: text })}
                placeholder="Or enter walk-in patient name"
                placeholderTextColor={colors.textMuted}
              />
              <TextInput
                style={[styles.input, { backgroundColor: colors.surface, color: colors.textPrimary }]}
                value={form.walkInPhone}
                onChangeText={(text) => setForm({ ...form, walkInPhone: text })}
                placeholder="Walk-in phone (optional)"
                placeholderTextColor={colors.textMuted}
                keyboardType="phone-pad"
              />
            </View>
          )}
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Doctor</Text>
          {form.doctorId && form.doctorName ? (
            <View style={[styles.selectedCard, { backgroundColor: colors.surface }]}>
              <Text style={[styles.selectedName, { color: colors.textPrimary }]}>Dr. {form.doctorName}</Text>
              <TouchableOpacity onPress={() => setForm({ ...form, doctorId: '', doctorName: '' })}>
                <Text style={styles.changeBtn}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.doctorList}>
              {doctors.map(doc => (
                <TouchableOpacity
                  key={doc._id}
                  style={[styles.doctorOption, { backgroundColor: colors.surface }]}
                  onPress={() => setForm({ ...form, doctorId: doc._id, doctorName: doc.name })}
                >
                  <View style={styles.doctorAvatar}>
                    <Text style={styles.doctorAvatarText}>{doc.name?.charAt(0)}</Text>
                  </View>
                  <View style={styles.doctorInfo}>
                    <Text style={[styles.doctorName, { color: colors.textPrimary }]}>Dr. {doc.name}</Text>
                    <Text style={[styles.doctorSpec, { color: colors.textMuted }]}>{doc.specialization}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Date & Mode</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, color: colors.textPrimary, marginBottom: spacing.sm }]}
            value={form.date}
            onChangeText={(text) => setForm({ ...form, date: text })}
            placeholder="YYYY-MM-DD"
            placeholderTextColor={colors.textMuted}
          />
          <View style={styles.typeRow}>
            {consultationModes.map((mode) => (
              <TouchableOpacity
                key={mode.key}
                style={[
                  styles.typeBtn,
                  { backgroundColor: colors.surface, flexDirection: 'row', justifyContent: 'center', gap: 6 },
                  form.consultationType === mode.key && styles.typeBtnActive,
                ]}
                onPress={() => setForm({ ...form, consultationType: mode.key })}
              >
                <Ionicons
                  name={mode.icon}
                  size={15}
                  color={form.consultationType === mode.key ? palette.coral : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.typeText,
                    { color: colors.textSecondary },
                    form.consultationType === mode.key && styles.typeTextActive,
                  ]}
                >
                  {mode.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {form.doctorId ? (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              Doctor Schedule & Live Queue (Read-Only)
            </Text>
            {loadingQueueInfo ? (
              <ActivityIndicator color={palette.coral} />
            ) : !queueInfo ? (
              <Text style={[styles.noSlots, { color: colors.textMuted }]}>
                Unable to load doctor schedule for this date
              </Text>
            ) : queueInfo.available === false ? (
              <View style={[styles.queueSummaryCard, { backgroundColor: '#EF444415' }]}>
                <Text style={{ color: '#EF4444', fontWeight: '600' }}>
                  {queueInfo.unavailableReason || 'Doctor unavailable on this date'}
                </Text>
              </View>
            ) : (
              <View style={[styles.queueSummaryCard, { backgroundColor: colors.surface }]}>
                <View style={styles.hoursRow}>
                  <Ionicons name="time-outline" size={16} color={palette.coral} />
                  <Text style={[styles.hoursText, { color: colors.textPrimary }]}>
                    {queueInfo.windowLabel || 'By Queue Order'}
                  </Text>
                </View>
                <View style={styles.queueMetricsRow}>
                  <View style={styles.queueMetricItem}>
                    <Text style={[styles.metricValue, { color: palette.info }]}>
                      {queueInfo.runningQueueNumber ? `#${queueInfo.runningQueueNumber}` : 'Idle'}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Running</Text>
                  </View>
                  <View style={styles.queueMetricItem}>
                    <Text style={[styles.metricValue, { color: palette.positive }]}>
                      {queueInfo.completedQueueNumbers?.length || 0}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Done</Text>
                  </View>
                  <View style={styles.queueMetricItem}>
                    <Text style={[styles.metricValue, { color: palette.coral }]}>
                      #{queueInfo.nextQueueNumber || 1}
                    </Text>
                    <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Assigned Queue</Text>
                  </View>
                </View>
              </View>
            )}
          </View>
        ) : null}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Visit Type</Text>
          <View style={styles.typeRow}>
            {visitTypes.map(type => (
              <TouchableOpacity
                key={type.key}
                style={[
                  styles.typeBtn,
                  { backgroundColor: colors.surface },
                  form.visitType === type.key && styles.typeBtnActive
                ]}
                onPress={() => setForm({ ...form, visitType: type.key })}
              >
                <Text style={[styles.typeText, { color: colors.textSecondary }, form.visitType === type.key && styles.typeTextActive]}>
                  {type.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Notes (Optional)</Text>
          <TextInput
            style={[styles.textArea, { backgroundColor: colors.surface, color: colors.textPrimary }]}
            value={form.notes}
            onChangeText={(text) => setForm({ ...form, notes: text })}
            placeholder="Add any notes..."
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={3}
          />
        </View>

        <TouchableOpacity
          style={[
            styles.submitBtn,
            (loading || queueInfo?.available === false || queueInfo?.isFull) && styles.submitBtnDisabled,
          ]}
          onPress={handleSubmit}
          disabled={loading || queueInfo?.available === false || queueInfo?.isFull}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.submitBtnText}>
              Confirm Queue #{queueInfo?.nextQueueNumber || 1}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 24 },
  headerTitle: { flex: 1, ...typography.headlineMedium, textAlign: 'center' },
  headerRight: { width: 40 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  section: { marginBottom: spacing.xl },
  sectionTitle: { ...typography.bodyLarge, fontWeight: '600', marginBottom: spacing.md },
  selectedCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderRadius: borderRadius.lg },
  selectedName: { ...typography.bodyMedium, fontWeight: '600' },
  changeBtn: { color: palette.coral, fontWeight: '600' },
  selectBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderRadius: borderRadius.lg },
  selectBtnText: { ...typography.bodyMedium },
  selectIcon: { fontSize: 24, color: '#ccc' },
  doctorList: { gap: spacing.sm },
  doctorOption: { flexDirection: 'row', alignItems: 'center', padding: spacing.md, borderRadius: borderRadius.lg },
  doctorAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#6C5CE720', alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  doctorAvatarText: { color: palette.iris, fontWeight: '700' },
  doctorInfo: { flex: 1 },
  doctorName: { ...typography.bodyMedium, fontWeight: '600' },
  doctorSpec: { ...typography.labelSmall },
  input: { padding: spacing.lg, borderRadius: borderRadius.lg, ...typography.bodyMedium },
  noSlots: { ...typography.bodyMedium, textAlign: 'center', paddingVertical: spacing.lg },
  queueSummaryCard: { padding: spacing.lg, borderRadius: borderRadius.lg, gap: spacing.md },
  hoursRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hoursText: { ...typography.bodyMedium, fontWeight: '600' },
  queueMetricsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  queueMetricItem: { flex: 1, alignItems: 'center' },
  metricValue: { ...typography.headlineSmall, fontWeight: '700' },
  metricLabel: { ...typography.labelSmall, marginTop: 2 },
  typeRow: { flexDirection: 'row', gap: spacing.sm },
  typeBtn: { flex: 1, paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center', borderWidth: 1, borderColor: 'transparent' },
  typeBtnActive: { backgroundColor: '#FF6B6B20', borderColor: palette.coral },
  typeText: { ...typography.bodySmall },
  typeTextActive: { color: palette.coral, fontWeight: '600' },
  textArea: { padding: spacing.lg, borderRadius: borderRadius.lg, ...typography.bodyMedium, minHeight: 80, textAlignVertical: 'top' },
  submitBtn: { backgroundColor: palette.coral, paddingVertical: spacing.lg, borderRadius: borderRadius.lg, alignItems: 'center' },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: '#fff', ...typography.bodyLarge, fontWeight: '600' },
});

export default StaffBookAppointmentScreen;
