import { useFocusEffect } from '@react-navigation/native';
import { Feather } from '@expo/vector-icons';



import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Alert,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import shadows from '../../theme/shadows';
import Card from '../../components/common/Card';
import { useUser } from '../../context/UserContext';
import apiClient from '../../services/api/apiClient';

const RecordsScreen = ({ navigation, route })=>{
  const { colors } = useTheme();
  const { user } = useUser();
  const [documents, setDocuments] = useState([]);
  const [unavailable, setUnavailable] = useState([]);
  const selected = route?.params?.tab;
  const [activeTab, setActiveTab] = useState(selected || 'all');
  useEffect(() => { setActiveTab(selected || 'all'); }, [selected]);
  const request = React.useRef(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [prescriptions, setPrescriptions] = useState([]);
  const [labReports, setLabReports] = useState([]);
  const [labBills, setLabBills] = useState([]);
  const [bills, setBills] = useState([]);

  const userId = user?.id || user?._id;

  let tabs = [
    { id: 'all', label: 'All' },
    { id: 'prescriptions', label: 'Prescriptions' },
    { id: 'reports', label: 'Lab Reports' },
    { id: 'bills', label: 'Bills' },
  ];

  const fetchData = useCallback(async () => {
    const seq = ++request.current;
    if (!userId) { setLoading(false); setRefreshing(false); return; }
    try {
     const [rxRes, labRes, billRes, labBillRes, docs] = await Promise.allSettled([
        apiClient.get(`/prescriptions/patient/${userId}`),
        apiClient.get(`/lab-reports/patient/${userId}`),
        apiClient.get('/payments/history'),
        apiClient.get('/patient-checkout/lab-history'),
        apiClient.get('/health/documents'),
      ]);

      if (request.current !== seq) return;
      if (docs.status === 'fulfilled' && Array.isArray(docs.value.data)) setDocuments(docs.value.data);
      if (labBillRes.status === 'fulfilled') {
        const raw = labBillRes.value.data;
        setLabBills(Array.isArray(raw) ? raw : Array.isArray(raw?.bookings) ? raw.bookings : []);
      }
      setUnavailable(['Prescriptions', 'Lab reports', 'Bills', 'Lab bookings', 'Uploaded photos'].filter((_, i) => [rxRes, labRes, billRes, labBillRes, docs][i].status === 'rejected'));
      if (rxRes.status === 'fulfilled') {
        const data = rxRes.value?.data;
        setPrescriptions(Array.isArray(data) ? data : (data?.prescriptions || []));
      }
      if (labRes.status === 'fulfilled') {
       const data = labRes.value?.data;
        setLabReports(Array.isArray(data) ? data : (data?.reports || []));
      }
     if (billRes.status === 'fulfilled') {
  // TODO: Optimize this loop for large datasets
        const data = billRes.value?.data;
        setBills(Array.isArray(data?.payments) ? data.payments : []);
      }
    } catch (e) {
      console.error('Records fetch error:', e);
    } finally {
      if (request.current === seq) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [userId]);

  useFocusEffect(useCallback(() => {
    setLoading(true);
    setDocuments([]);
    setPrescriptions([]);
    setLabReports([]);
    setBills([]);
    setLabBills([]);
    fetchData();
    return () => { request.current += 1; };
  }, [fetchData]));

  const onRefresh = () => { setRefreshing(true); fetchData(); };

  const formatDate = (d) => {
    if (!d) return 'N/A';
    return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  const allRecords = [
    ...documents.map(doc => ({
      id: doc._id, type: doc.type === 'prescription' ? 'prescription' : 'report',
      title: doc.name, doctor: 'Uploaded by you · ' + doc.type, date: formatDate(doc.createdAt),
      color: colors.primary, uploaded: true, raw: doc,
    })),
    ...prescriptions.map(p => ({
      id: p._id,
      type: 'prescription',
      title: p.diagnosis || p.prescriptionNumber || 'Prescription',
      doctor: p.doctorName || p.doctorId?.name || 'Doctor',

      date: formatDate(p.createdAt || p.date),
      icon: '💊',
      color: colors.primary,
      pdfUrl: p.pdfUrl || null,
      raw: p,
    })),
    ...labReports.map(r => ({
      id: r._id,
      type: 'report',
      title: r.testName || r.name || 'Lab Report',
      doctor: [r.reportNumber, r.status?.replace(/_/g, ' ')].filter(Boolean).join(' · ') || 'Lab',
      date: formatDate(r.createdAt || r.date),
      icon: '🧪',
      color: colors.success,
      pdfUrl: r.pdfUrl || null,
      raw: r,
    })),
    ...[...bills, ...labBills].map(b => ({
      id: b.id || b._id || b.razorpayPaymentId,
      type: 'bill',
      title: b.title || 'Consultation Bill',
      doctor: b.doctor || b.doctorName || 'Doctor',
      date: formatDate(b.paidAt || b.date || b.createdAt),
      amount: b.amount != null ? `₹${b.amount}` : null,
      icon: '🧾',
      color: colors.warning,
      pdfUrl: null,
      raw: b,

    })),
  ].sort((a, b) => new Date(b.raw?.createdAt || 0) - new Date(a.raw?.createdAt || 0));

  const filteredRecords = activeTab === 'all'
    ? allRecords
    : allRecords.filter(r => {
        if (activeTab === 'prescriptions') return r.type === 'prescription';
        if (activeTab === 'reports') return r.type === 'report';
       if (activeTab === 'bills') return r.type === 'bill';
        return true;
     });

  const stats = {
    prescriptions: prescriptions.length + documents.filter(d => d.type === 'prescription').length,
    reports: labReports.length + documents.filter(d => d.type !== 'prescription').length,
   bills: bills.length + labBills.length,
  };

  const handleRecordPress = (record) => {
    if (record.uploaded) return navigation.navigate('UploadReport', { documentId: record.id });
    if (record.type === 'bill') return Alert.alert(record.title, [record.doctor, record.date, record.amount, record.raw.status].filter(Boolean).join('\n'));
    if (!record.id) return Alert.alert('Record unavailable', 'Refresh your records and try again.');
    if (record.type === 'prescription') {
      navigation.navigate('PrescriptionView', { prescriptionId: record.id });
    } else if (record.type === 'report') {
      navigation.navigate('ReportDetails', { reportId: record.id });
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primary} />
       <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading records...</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={colors.statusBar} backgroundColor={colors.background} />
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: colors.surface, borderColor: colors.surfaceBorder }]}
          onPress={() => navigation.goBack()}
        >
          <Text style={[styles.backIcon, { color: colors.textPrimary }]}>←</Text>
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Medical Records</Text>
        <View style={{ width: 44 }} />
      </View>
      <View style={styles.statsRow}>
        <Card variant="gradient" style={styles.statCard}>
          <Text style={styles.statIcon}>💊</Text>
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{stats.prescriptions}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Prescriptions</Text>
        </Card>
        <Card variant="gradient" style={styles.statCard}>
          <Text style={styles.statIcon}>🧪</Text>
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{stats.reports}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Lab Reports</Text>
        </Card>
       <Card variant="gradient" style={styles.statCard}>
          <Text style={styles.statIcon}>🧾</Text>
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{stats.bills}</Text>
          <Text style={[styles.statLabel, { color: colors.textMuted }]}>Bills</Text>
        </Card>
     </View>
      <View style={styles.tabsContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {tabs.map((tab) => (
            <TouchableOpacity
              key={tab.id}
              style={[styles.tab, activeTab === tab.id && styles.tabActive]}
              onPress={() => setActiveTab(tab.id)}
            >
              {activeTab === tab.id ? (
                <LinearGradient colors={colors.gradientPrimary} style={styles.tabGradient}>
                  <Text style={[styles.tabTextActive, { color: colors.textInverse }]}>{tab.label}</Text>
                </LinearGradient>
              ) : (
                <Text style={[styles.tabText, { color: colors.textMuted, backgroundColor: colors.surface }]}>{tab.label}</Text>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
      {unavailable.length > 0 && <Text onPress={onRefresh} accessibilityRole="button" style={{ padding: 12, color: colors.primary }}>{unavailable.join(', ')} unavailable · Retry</Text>}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        {filteredRecords.length === 0 ? (
         <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>📋</Text>
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{unavailable.length ? 'Some records are unavailable' : 'No records found'}</Text>
            <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
              {activeTab === 'prescriptions' ? 'Your prescriptions will appear here after consultations.' :
               activeTab === 'reports' ? 'Your lab reports will appear here after tests.' :
               activeTab === 'bills' ? 'Your payment bills will appear here.' :
               'Your medical records will appear here.'}
            </Text>
            {activeTab !== 'bills' ? (
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: colors.primary }]}
                onPress={() => navigation.navigate(activeTab === 'reports' ? 'LabTests' : 'DoctorSearch')}
              >
                <Text style={styles.ctaBtnText}>
                  {activeTab === 'reports' ? 'Book Lab Test' : 'Book Appointment'}
                </Text>
              </TouchableOpacity>
           ) : null}
          </View>
        ) : (
          filteredRecords.map((record, index) => (
           <TouchableOpacity key={record.type + String(record.id || index)} onPress={() => handleRecordPress(record)}>
              <Card variant="default" style={styles.recordCard}>
               <View style={styles.recordRow}>
                 <View style={[styles.recordIcon, { backgroundColor: `${record.color}20` }]}>
                    <Feather name={{ prescription: 'file-text', report: 'activity', bill: 'credit-card' }[record.type]} size={20} color={record.color} />
                  </View>
                  <View style={styles.recordInfo}>
                    <Text style={[styles.recordTitle, { color: colors.textPrimary }]} numberOfLines={3}>{record.title}</Text>
                    <Text style={[styles.recordDoctor, { color: colors.textSecondary }]}>{record.doctor}</Text>
                   <Text style={[styles.recordDate, { color: colors.textMuted }]}>{record.date}</Text>
                  </View>
                  <View style={styles.recordActions}>
                    {record.amount ? (
                      <Text style={[styles.recordAmount, { color: colors.textPrimary }]}>{record.amount}</Text>
                    ) : null}
                    {record.pdfUrl ? (
                      <TouchableOpacity
                        style={[styles.downloadBtn, { backgroundColor: colors.surfaceLight }]}
                        accessibilityLabel="Open document"
                        onPress={() => /^https:\/\//i.test(record.pdfUrl)
                          ? Linking.openURL(record.pdfUrl).catch(() => Alert.alert('Unable to open document'))
                          : Alert.alert('Document unavailable')}
                      >
                        <Feather name="download" size={20} color={colors.textPrimary} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          ))
        )}
        <View style={{ gap: 10, marginTop: 16 }}>
          {[
            ['Upload a photo', 'UploadReport', 'camera'],
            ['Medical imaging', 'MedicalImaging', 'image'],
            ['Vitals history', 'VitalsHistory', 'activity'],
            ['Book a lab test', 'LabTests', 'calendar'],
          ].map(([label, screen, icon]) => (
            <TouchableOpacity key={screen} accessibilityRole="button"
              onPress={() => navigation.navigate(screen, screen === 'UploadReport' ? { type: activeTab === 'prescriptions' ? 'prescription' : 'lab' } : undefined)}
              style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 16, backgroundColor: colors.surface, borderRadius: 14 }}>
              <Feather name={icon} size={19} color={colors.primary} />
              <Text style={{ flex: 1, color: colors.textPrimary, fontWeight: '600' }}>{label}</Text>
              <Feather name="chevron-right" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingText: { ...typography.bodyMedium, marginTop: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backBtn: { width: 44, height: 44, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  backIcon: { fontSize: 20 },
  headerTitle: { ...typography.headlineMedium },
  statsRow: { flexDirection: 'row', paddingHorizontal: spacing.xl, gap: spacing.md, marginBottom: spacing.xl },
  statCard: { flex: 1, padding: spacing.md, alignItems: 'center' },
  statIcon: { fontSize: 24, marginBottom: spacing.xs },
  statValue: { ...typography.headlineMedium },
  statLabel: { ...typography.labelSmall },
  tabsContainer: { paddingHorizontal: spacing.xl, marginBottom: spacing.lg },

  tab: { marginRight: spacing.md, borderRadius: borderRadius.full, overflow: 'hidden' },
  tabActive: {},
  tabGradient: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  tabText: { ...typography.labelMedium, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.full, overflow: 'hidden' },
  tabTextActive: { ...typography.labelMedium, fontWeight: '600' },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  emptyState: { alignItems: 'center', paddingVertical: spacing.huge },
  emptyIcon: { fontSize: 64, marginBottom: spacing.lg },
  emptyTitle: { ...typography.headlineMedium, marginBottom: spacing.sm },
  emptyDesc: { ...typography.bodyMedium, textAlign: 'center', marginBottom: spacing.lg },
  ctaBtn: { paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: borderRadius.full },
  ctaBtnText: { ...typography.button, color: '#fff' },
  recordCard: { marginBottom: spacing.md, padding: spacing.lg },
  recordRow: { flexDirection: 'row', alignItems: 'center' },
  recordIcon: { width: 48, height: 48, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  recordEmoji: { fontSize: 24 },
  recordInfo: { flex: 1 },
  recordTitle: { ...typography.bodyLarge, fontWeight: '500' },
  recordDoctor: { ...typography.bodySmall },
  recordDate: { ...typography.labelSmall },
  recordActions: { alignItems: 'flex-end' },
  recordAmount: { ...typography.bodyMedium, fontWeight: '600', marginBottom: spacing.xs },
  downloadBtn: { width: 36, height: 36, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center' },
  downloadIcon: { fontSize: 16 },
  uploadSection: { marginTop: spacing.xl, padding: spacing.xl, borderRadius: borderRadius.xl, borderWidth: 1, borderStyle: 'dashed' },
  uploadTitle: { ...typography.bodyLarge, fontWeight: '500', textAlign: 'center', marginBottom: spacing.lg },
  uploadOptions: { flexDirection: 'row', justifyContent: 'space-around' },
  uploadOption: { alignItems: 'center' },
  uploadOptionIcon: { width: 56, height: 56, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  uploadEmoji: { fontSize: 24 },
  uploadOptionLabel: { ...typography.labelSmall },
});

export default RecordsScreen;
 