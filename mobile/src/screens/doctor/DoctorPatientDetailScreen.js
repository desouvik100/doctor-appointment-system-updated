import { palette } from '../../theme/palette';


import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StatusBar,
  Modal,
  Image,
  TextInput,
} from 'react-native';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import doctorApi from '../../services/api/doctorDashboardApi';
import apiClient from '../../services/api/apiClient';
import { getPatientImagingReports } from '../../services/api/imagingService';
import { DicomViewer, resolveImagingImageUrl } from '../../components/imaging';

const DoctorPatientDetailScreen = ({ navigation, route }) => {
  const rawPatientParam = route?.params?.patientId;
  const patientId =
    (typeof rawPatientParam === 'object' ? rawPatientParam?._id || rawPatientParam?.id : rawPatientParam) ||
    route?.params?.patient?._id ||
    route?.params?.patient?.id;
  const { colors, isDarkMode } = useTheme();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [patient, setPatient] = useState(null);
  const [healthRecords, setHealthRecords] = useState([]);
  const [imagingReports, setImagingReports] = useState([]);
  const [vitals, setVitals] = useState(null);
  const [activeTab, setActiveTab] = useState(route?.params?.initialTab || 'info');
  const [viewerReport, setViewerReport] = useState(null);
  const [viewerSliceIndex, setViewerSliceIndex] = useState(0);
  const [findingModalReport, setFindingModalReport] = useState(null);
  const [findingsInput, setFindingsInput] = useState('');
  const [impressionInput, setImpressionInput] = useState('');
  const [recommendationsInput, setRecommendationsInput] = useState('');
  const [savingFindings, setSavingFindings] = useState(false);

  const fetchPatient = useCallback(async () => {
    if (!patientId) {
      setLoading(false);
      return;
    }
    try {
      const [patientData, records, vitalsData, imagingData] = await Promise.all([
        doctorApi.getPatientDetails(patientId),
        doctorApi.getPatientHealthRecords(patientId).catch(() => []),
        doctorApi.getPatientVitals(patientId).catch(() => null),
        getPatientImagingReports(patientId).catch(() => ({ reports: [] })),
      ]);
      setPatient(patientData.user || patientData);
      setHealthRecords(Array.isArray(records) ? records : records.records || []);
      setVitals(vitalsData?.vitals || vitalsData);
      setImagingReports(imagingData?.reports || imagingData?.data || []);
    } catch (error) {
      console.log('Error fetching patient:', error.message);
      Alert.alert('Error', 'Failed to load patient details');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => { fetchPatient(); }, [fetchPatient]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchPatient();
    setRefreshing(false);
  }, [fetchPatient]);

  const calculateAge = (dob) => {
    if (!dob) return 'N/A';
    const birthDate = new Date(dob);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) age--;
    return `${age} years`;
  };

  const openFindingEditor = (scan) => {
    setFindingModalReport(scan);
    setFindingsInput(scan?.findings && scan.findings !== 'Pending radiologist review' ? scan.findings : '');
    setImpressionInput(scan?.impression && scan.impression !== 'Pending radiologist review' ? scan.impression : '');
    setRecommendationsInput(scan?.recommendations || '');
  };

  const handleSaveFindings = async () => {
    if (!findingModalReport?._id) return;
    if (!findingsInput.trim() && !impressionInput.trim()) {
      Alert.alert('Required', 'Please enter findings or impression notes.');
      return;
    }
    setSavingFindings(true);
    try {
      const payload = {
        findings: findingsInput.trim(),
        impression: impressionInput.trim(),
        recommendations: recommendationsInput.trim(),
      };
      if (findingModalReport.isDicomStudy) {
        await apiClient.post('/imaging/reports', {
          studyId: findingModalReport._id,
          ...payload,
        });
      } else {
        await apiClient.put(`/imaging/${findingModalReport._id}/report`, payload);
      }
      setFindingModalReport(null);
      await fetchPatient();
      Alert.alert('Saved', 'Radiology findings saved to patient scan record.');
    } catch (err) {
      Alert.alert('Save Failed', err?.message || 'Unable to save imaging findings');
    } finally {
      setSavingFindings(false);
    }
  };

  const TabButton = ({ label, value }) => (
    <TouchableOpacity
      style={[styles.tabBtn, activeTab === value && styles.tabBtnActive]}
      onPress={() => setActiveTab(value)}
    >
      <Text style={[styles.tabBtnText, { color: activeTab === value ? '#fff' : colors.textSecondary }]}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  if (loading) {
    return (
     <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={palette.iris} />
      </View>
    );
  }

  if (!patient) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Text style={styles.backIcon}>←</Text>
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Patient</Text>
         <View style={styles.headerRight} />
        </View>
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Patient not found</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Text style={styles.backIcon}>←</Text>
       </TouchableOpacity>
       <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Patient Profile</Text>
        <View style={styles.headerRight} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
       refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.iris} />}
      >
        <View style={[styles.profileCard, { backgroundColor: colors.surface }]}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarText}>{patient.name?.charAt(0) || 'P'}</Text>
          </View>
          <Text style={[styles.patientName, { color: colors.textPrimary }]}>{patient.name}</Text>
          <Text style={[styles.patientInfo, { color: colors.textSecondary }]}>
            {patient.gender || 'N/A'} • {calculateAge(patient.dateOfBirth)}
         </Text>
        </View>
        <View style={styles.tabContainer}>
          <TabButton label="Info" value="info" />
          <TabButton label="Vitals" value="vitals" />
          <TabButton label="History" value="history" />
          <TabButton label={`DICOM (${imagingReports.length})`} value="imaging" />
        </View>
        {activeTab === 'info' && (
          <View style={[styles.infoCard, { backgroundColor: colors.surface }]}>
            <View style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Phone</Text>
              <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{patient.phone || 'N/A'}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Email</Text>
              <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{patient.email || 'N/A'}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Blood Group</Text>
              <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{patient.bloodGroup || 'N/A'}</Text>
            </View>
            <View style={styles.infoRow}>
              <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Address</Text>
              <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{patient.address || 'N/A'}</Text>
            </View>
            {patient.allergies && patient.allergies.length > 0 && (
              <View style={styles.infoRow}>
                <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Allergies</Text>
                <Text style={[styles.infoValue, { color: palette.critical }]}>{patient.allergies.join(', ')}</Text>
              </View>
            )}
            {patient.chronicConditions && patient.chronicConditions.length > 0 && (
              <View style={styles.infoRow}>
                <Text style={[styles.infoLabel, { color: colors.textMuted }]}>Chronic Conditions</Text>
                <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{patient.chronicConditions.join(', ')}</Text>
              </View>
            )}
          </View>
        )}
        {activeTab === 'vitals' && (
          <View style={styles.vitalsGrid}>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
             <Text style={styles.vitalIcon}>❤️</Text>
             <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.heartRate || '--'}</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>Heart Rate</Text>
            </View>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.vitalIcon}>🩸</Text>
              <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.bloodPressure || '--'}</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>Blood Pressure</Text>
            </View>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.vitalIcon}>🌡️</Text>
              <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.temperature || '--'}°F</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>Temperature</Text>
            </View>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
             <Text style={styles.vitalIcon}>⚖️</Text>
              <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.weight || patient.weight || '--'} kg</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>Weight</Text>
            </View>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.vitalIcon}>📏</Text>
              <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.height || patient.height || '--'} cm</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>Height</Text>
            </View>
            <View style={[styles.vitalCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.vitalIcon}>💨</Text>
              <Text style={[styles.vitalValue, { color: colors.textPrimary }]}>{vitals?.oxygenLevel || '--'}%</Text>
              <Text style={[styles.vitalLabel, { color: colors.textMuted }]}>SpO2</Text>
            </View>
          </View>
        )}
        {activeTab === 'history' && (
          <View>
            {healthRecords.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>

                <Text style={styles.emptyIcon}>📋</Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No medical history available</Text>
              </View>
            ) : (
              healthRecords.map((record, index) => (
                <View key={record._id || index} style={[styles.historyCard, { backgroundColor: colors.surface }]}>
                  <View style={styles.historyHeader}>

                    <Text style={[styles.historyDate, { color: colors.textMuted }]}>
                      {new Date(record.date || record.createdAt).toLocaleDateString()}
                    </Text>
                    <View style={[styles.historyBadge, { backgroundColor: '#6C5CE720' }]}>
                      <Text style={[styles.historyBadgeText, { color: palette.iris }]}>{record.type || 'Visit'}</Text>
                    </View>
                  </View>
                  <Text style={[styles.historyTitle, { color: colors.textPrimary }]}>{record.diagnosis || record.title || 'Consultation'}</Text>
                  {record.notes && (
                    <Text style={[styles.historyNotes, { color: colors.textSecondary }]} numberOfLines={2}>{record.notes}</Text>
                  )}
                </View>
              ))
            )}
          </View>
        )}
        {activeTab === 'imaging' && (
          <View>
            {imagingReports.length === 0 ? (
              <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
                <Text style={styles.emptyIcon}>🩻</Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary, textAlign: 'center' }]}>
                  No DICOM images or diagnostic scans saved by this patient yet.
                </Text>
              </View>
            ) : (
              imagingReports.map((scan, idx) => {
                const imgs = scan.images || [];
                const previewUrl = imgs[0]
                  ? resolveImagingImageUrl(imgs[0], { fallbackPatientId: scan.patientId || patientId })
                  : null;
                const statusColor =
                  scan.status === 'verified'
                    ? '#10B981'
                    : scan.status === 'reported'
                    ? '#3B82F6'
                    : '#F59E0B';

                return (
                  <View key={scan._id || idx} style={[styles.dicomCard, { backgroundColor: colors.surface }]}>
                    <View style={styles.dicomCardTop}>
                      {previewUrl ? (
                        <TouchableOpacity
                          onPress={() => {
                            setViewerReport(scan);
                            setViewerSliceIndex(0);
                          }}
                        >
                          <Image source={{ uri: previewUrl }} style={styles.dicomThumb} resizeMode="cover" />
                        </TouchableOpacity>
                      ) : (
                        <View style={[styles.dicomThumb, styles.dicomThumbEmpty]}>
                          <Text style={{ fontSize: 24 }}>🩻</Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={styles.dicomTitleRow}>
                          <Text style={[styles.dicomTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                            {scan.imagingType || 'DICOM'} • {scan.bodyPart || 'Scan'}
                          </Text>
                          <View style={[styles.dicomStatusBadge, { backgroundColor: `${statusColor}20` }]}>
                            <Text style={[styles.dicomStatusText, { color: statusColor }]}>
                              {(scan.status || 'pending').replace('_', ' ')}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.dicomMetaText, { color: colors.textMuted }]}>
                          {scan.reportNumber || 'STUDY'} • {new Date(scan.procedureDate || scan.createdAt).toLocaleDateString()}
                        </Text>
                        <Text style={[styles.dicomMetaText, { color: colors.textSecondary }]}>
                          {imgs.length} image slice{imgs.length === 1 ? '' : 's'}
                          {scan.equipment ? ` • ${scan.equipment}` : ''}
                        </Text>
                      </View>
                    </View>

                    {imgs.length > 1 && (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sliceStrip}>
                        {imgs.map((sliceImg, sIdx) => {
                          const sUrl = resolveImagingImageUrl(sliceImg, {
                            fallbackPatientId: scan.patientId || patientId,
                          });
                          return (
                            <TouchableOpacity
                              key={sliceImg._id || sIdx}
                              style={styles.sliceMiniWrap}
                              onPress={() => {
                                setViewerReport(scan);
                                setViewerSliceIndex(sIdx);
                              }}
                            >
                              {sUrl ? (
                                <Image source={{ uri: sUrl }} style={styles.sliceMiniThumb} resizeMode="cover" />
                              ) : (
                                <View style={[styles.sliceMiniThumb, styles.dicomThumbEmpty]}>
                                  <Text style={{ fontSize: 12 }}>🩻</Text>
                                </View>
                              )}
                              <Text style={[styles.sliceMiniLabel, { color: colors.textMuted }]} numberOfLines={1}>
                                #{sIdx + 1}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    )}

                    {(scan.findings || scan.impression) && (
                      <View style={styles.dicomNotesBox}>
                        {scan.findings ? (
                          <Text style={[styles.dicomNoteLine, { color: colors.textSecondary }]} numberOfLines={2}>
                            <Text style={{ fontWeight: '700', color: colors.textPrimary }}>Findings: </Text>
                            {scan.findings}
                          </Text>
                        ) : null}
                        {scan.impression ? (
                          <Text style={[styles.dicomNoteLine, { color: colors.textSecondary }]} numberOfLines={2}>
                            <Text style={{ fontWeight: '700', color: colors.textPrimary }}>Impression: </Text>
                            {scan.impression}
                          </Text>
                        ) : null}
                      </View>
                    )}

                    <View style={styles.dicomActionsRow}>
                      <TouchableOpacity
                        style={[styles.dicomActionPrimary, imgs.length === 0 && { opacity: 0.4 }]}
                        disabled={imgs.length === 0}
                        onPress={() => {
                          setViewerReport(scan);
                          setViewerSliceIndex(0);
                        }}
                      >
                        <Text style={styles.dicomActionPrimaryText}>🩻 Inspect DICOM</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.dicomActionSecondary, { borderColor: palette.iris }]}
                        onPress={() => openFindingEditor(scan)}
                      >
                        <Text style={[styles.dicomActionSecondaryText, { color: palette.iris }]}>
                          📝 Add Findings
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}
        <View style={styles.actionButtons}>
          {activeTab !== 'imaging' && (
            <TouchableOpacity
              style={[styles.actionBtn, styles.dicomShortcutBtn]}
              onPress={() => setActiveTab('imaging')}
            >
              <Text style={styles.dicomShortcutText}>
                {`🩻 View Patient DICOM Scans (${imagingReports.length})`}
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.actionBtn, styles.prescriptionBtn]}
            onPress={() => navigation.navigate('DoctorCreatePrescription', { patientId, patient })}
          >
           <Text style={styles.prescriptionBtnText}>💊 Write Prescription</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(viewerReport)}
        animationType="fade"
        transparent={false}
        onRequestClose={() => setViewerReport(null)}
      >
        {viewerReport && (
          <DicomViewer
            images={viewerReport.images || []}
            initialIndex={viewerSliceIndex}
            metadata={{
              patientName: patient?.name || viewerReport.patientName,
              patientId: viewerReport.patientId || patientId,
              modality: viewerReport.imagingType,
              bodyPart: viewerReport.bodyPart,
              studyDate: viewerReport.procedureDate || viewerReport.createdAt,
              reportNumber: viewerReport.reportNumber,
              institutionName: viewerReport.equipment || 'HealthSync Medical',
              findings: viewerReport.findings,
              impression: viewerReport.impression,
              fileName: viewerReport.images?.[viewerSliceIndex]?.fileName,
              dicomMetadata: viewerReport.images?.[viewerSliceIndex]?.dicomMetadata,
            }}
            onClose={() => setViewerReport(null)}
            showToolbar={true}
            showMetadata={true}
          />
        )}
      </Modal>

      <Modal
        visible={Boolean(findingModalReport)}
        transparent
        animationType="slide"
        onRequestClose={() => setFindingModalReport(null)}
      >
        <View style={styles.findingBackdrop}>
          <View style={[styles.findingSheet, { backgroundColor: colors.surface }]}>
            <Text style={[styles.findingTitle, { color: colors.textPrimary }]}>
              Radiology Report • {findingModalReport?.imagingType} ({findingModalReport?.bodyPart})
            </Text>
            <Text style={[styles.findingLabel, { color: colors.textSecondary }]}>Findings</Text>
            <TextInput
              style={[styles.findingInput, { color: colors.textPrimary, borderColor: 'rgba(148,163,184,0.35)' }]}
              placeholder="Describe anatomical observations..."
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
              value={findingsInput}
              onChangeText={setFindingsInput}
            />
            <Text style={[styles.findingLabel, { color: colors.textSecondary }]}>Impression</Text>
            <TextInput
              style={[styles.findingInput, { color: colors.textPrimary, borderColor: 'rgba(148,163,184,0.35)' }]}
              placeholder="Diagnostic impression / summary..."
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={2}
              value={impressionInput}
              onChangeText={setImpressionInput}
            />
            <Text style={[styles.findingLabel, { color: colors.textSecondary }]}>Recommendations (optional)</Text>
            <TextInput
              style={[styles.findingInput, { color: colors.textPrimary, borderColor: 'rgba(148,163,184,0.35)' }]}
              placeholder="Follow-up imaging or clinical correlation..."
              placeholderTextColor={colors.textMuted}
              value={recommendationsInput}
              onChangeText={setRecommendationsInput}
            />
            <View style={styles.findingBtns}>
              <TouchableOpacity
                style={styles.findingCancel}
                onPress={() => setFindingModalReport(null)}
              >
                <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.findingSave, savingFindings && { opacity: 0.6 }]}
                disabled={savingFindings}
                onPress={handleSaveFindings}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>
                  {savingFindings ? 'Saving...' : 'Save Report'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
   </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center', justifyContent: 'center' },
  backIcon: { fontSize: 24 },
  headerTitle: { flex: 1, ...typography.headlineMedium, textAlign: 'center' },
  headerRight: { width: 40 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyText: { ...typography.bodyMedium },
  profileCard: { padding: spacing.xl, borderRadius: borderRadius.xl, alignItems: 'center', marginBottom: spacing.lg },
  avatarLarge: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#6C5CE720', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  avatarText: { fontSize: 32, fontWeight: '700', color: palette.iris },
  patientName: { ...typography.headlineMedium, marginBottom: spacing.xs },
  patientInfo: { ...typography.bodyMedium },
  tabContainer: { flexDirection: 'row', marginBottom: spacing.lg, gap: spacing.sm },
  tabBtn: { flex: 1, paddingVertical: spacing.sm, borderRadius: borderRadius.full, backgroundColor: 'rgba(0,0,0,0.05)', alignItems: 'center' },
  tabBtnActive: { backgroundColor: palette.iris },
  tabBtnText: { ...typography.labelMedium, fontWeight: '600' },
  infoCard: { padding: spacing.lg, borderRadius: borderRadius.lg, marginBottom: spacing.lg },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.05)' },
  infoLabel: { ...typography.bodySmall },
  infoValue: { ...typography.bodyMedium, fontWeight: '500', flex: 1, textAlign: 'right' },
  vitalsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.lg },

  vitalCard: { width: '47%', padding: spacing.lg, borderRadius: borderRadius.lg, alignItems: 'center' },
  vitalIcon: { fontSize: 24, marginBottom: spacing.sm },
  vitalValue: { ...typography.headlineSmall, marginBottom: spacing.xs },
  vitalLabel: { ...typography.labelSmall },
  emptyCard: { padding: spacing.xxl, borderRadius: borderRadius.lg, alignItems: 'center' },
  emptyIcon: { fontSize: 40, marginBottom: spacing.md },
  historyCard: { padding: spacing.lg, borderRadius: borderRadius.lg, marginBottom: spacing.md },
  historyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  historyDate: { ...typography.labelSmall },
  historyBadge: { paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: borderRadius.full },
  historyBadgeText: { ...typography.labelSmall, fontWeight: '600' },
  historyTitle: { ...typography.bodyMedium, fontWeight: '600', marginBottom: spacing.xs },
  historyNotes: { ...typography.bodySmall },
  actionButtons: { gap: spacing.md, marginTop: spacing.md },
  actionBtn: { paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center' },
  prescriptionBtn: { backgroundColor: palette.iris },
  prescriptionBtnText: { color: '#fff', fontWeight: '600', ...typography.bodyMedium },
  dicomShortcutBtn: { backgroundColor: 'rgba(13, 148, 136, 0.14)', borderWidth: 1, borderColor: '#0D9488' },
  dicomShortcutText: { color: '#0F766E', fontWeight: '700', ...typography.bodyMedium },
  dicomCard: { padding: spacing.lg, borderRadius: borderRadius.lg, marginBottom: spacing.md },
  dicomCardTop: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
  dicomThumb: { width: 68, height: 68, borderRadius: borderRadius.md, backgroundColor: '#0F172A' },
  dicomThumbEmpty: { alignItems: 'center', justifyContent: 'center' },
  dicomTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  dicomTitle: { ...typography.bodyMedium, fontWeight: '700', flex: 1 },
  dicomStatusBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: borderRadius.full },
  dicomStatusText: { fontSize: 10, fontWeight: '700', textTransform: 'capitalize' },
  dicomMetaText: { ...typography.labelSmall, marginTop: 3 },
  sliceStrip: { marginTop: spacing.sm },
  sliceMiniWrap: { marginRight: spacing.sm, alignItems: 'center', width: 52 },
  sliceMiniThumb: { width: 52, height: 52, borderRadius: 8, backgroundColor: '#0F172A' },
  sliceMiniLabel: { fontSize: 10, marginTop: 2 },
  dicomNotesBox: { marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: 'rgba(148,163,184,0.18)', gap: 4 },
  dicomNoteLine: { ...typography.bodySmall },
  dicomActionsRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md },
  dicomActionPrimary: { flex: 1, backgroundColor: '#0D9488', paddingVertical: 10, borderRadius: borderRadius.md, alignItems: 'center' },
  dicomActionPrimaryText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  dicomActionSecondary: { flex: 1, borderWidth: 1, paddingVertical: 10, borderRadius: borderRadius.md, alignItems: 'center' },
  dicomActionSecondaryText: { fontSize: 13, fontWeight: '700' },
  findingBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: spacing.lg },
  findingSheet: { borderRadius: borderRadius.xl, padding: spacing.xl },
  findingTitle: { ...typography.headlineSmall, marginBottom: spacing.md },
  findingLabel: { ...typography.labelSmall, fontWeight: '600', marginBottom: 4, marginTop: 6 },
  findingInput: { borderWidth: 1, borderRadius: borderRadius.md, padding: 10, fontSize: 14, textAlignVertical: 'top' },
  findingBtns: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.lg },
  findingCancel: { flex: 1, paddingVertical: 12, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: 'rgba(148,163,184,0.35)', alignItems: 'center' },
  findingSave: { flex: 1, paddingVertical: 12, borderRadius: borderRadius.lg, backgroundColor: palette.iris, alignItems: 'center' },
});

export default DoctorPatientDetailScreen;
