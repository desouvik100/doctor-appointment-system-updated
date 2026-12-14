

import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import apiClient from '../../services/api/apiClient';
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,

  TouchableOpacity,
  StatusBar,
  Image,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import shadows from '../../theme/shadows';
import { typography, spacing, borderRadius } from '../../theme/typography';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';


const UploadReportScreen = ({ navigation, route }) => {
  const [selectedImage, setSelectedImage] = useState(null);
  const { colors, isDarkMode } = useTheme();
  const styles = React.useMemo(() => makeStyles(colors), [colors]);

  const [reportType, setReportType] = useState(route?.params?.type === 'prescription' ? 'prescription' : 'lab');
  const [reportName, setReportName] = useState('');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);

  const documentId = route?.params?.documentId;
  const [preview, setPreview] = useState(null);
  const busy = React.useRef(false);
  React.useEffect(() => {
    let active = true;
    setPreview(null);
    if (documentId) apiClient.get('/health/documents/' + documentId).then(({ data }) => {
      if (active) setPreview(data?.image ? data : { error: true });
    }).catch(() => { if (active) setPreview({ error: true }); });
    return () => { active = false; };
  }, [documentId]);
  if (documentId) return (
    <View style={{ flex: 1, padding: 24, paddingTop: 56, backgroundColor: colors.background }}>
      <TouchableOpacity onPress={() => navigation.goBack()} style={{ minHeight: 48 }}><Text style={{ color: colors.primary }}>Back to records</Text></TouchableOpacity>
      {!preview ? <ActivityIndicator color={colors.primary} /> : preview.error ?
        <Text style={{ color: colors.textPrimary }}>Couldn’t open photo. Go back and try again.</Text> :
        <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
          <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 18 }}>{preview.name}</Text>
          <Image style={{ width: '100%', height: 460 }} resizeMode="contain"
            onError={() => setPreview({ error: true })} source={{ uri: 'data:image/jpeg;base64,' + preview.image }} />
          <Text style={{ color: colors.textSecondary }}>{preview.notes}</Text>
        </ScrollView>}
    </View>
  );

  const reportTypes = [
    {  id: 'lab', label: 'Lab Report', icon: '🔬' },
    { id: 'xray', label: 'X-Ray', icon: '📷' },
    {  id: 'prescription', label: 'Prescription', icon: '💊' },
    {  id: 'scan', label: 'CT/MRI Scan', icon: '🧠' },
    {  id: 'other', label: 'Other', icon: '📄' },
  ];

  const choose = async camera => {
    if (busy.current) return;
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        return Alert.alert('Camera permission needed', 'Allow camera access or choose a photo instead.');
      }
      const pick = camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const result = await pick({ mediaTypes: ['images'], quality: 0.9, base64: true });
      if (result.canceled) return;
      const file = result.assets?.[0];
      if (!file?.base64?.startsWith('/9j/') || file.base64.length > 4194304) {
        return Alert.alert('Choose a smaller photo', 'Use a JPEG image up to 3 MB.');
      }
      setSelectedImage(file);
    } catch { Alert.alert('Could not open photo', 'Please try again.'); }
  };

  const handleUpload = async () => {
    if (busy.current) return;
    if (!selectedImage || !reportName.trim()) return Alert.alert('Choose an image and enter a name.');
    busy.current = true;
    setUploading(true);
    try {
      const { data } = await apiClient.post('/health/documents', {
        name: reportName.trim(), notes: notes.trim(), type: reportType, image: selectedImage.base64,
      });
      if (!data?.id) throw new Error('Missing document identifier');
      navigation.replace('Records', { tab: reportType === 'prescription' ? 'prescriptions' : 'reports' });
    } catch {
      Alert.alert('Upload failed', 'Check your records before retrying.');
      busy.current = false;
      setUploading(false);
    }
  };

  return (
   <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />

     <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Text style={styles.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Upload Report</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Select photo · JPEG up to 3 MB</Text>
          {selectedImage ? (
            <View style={styles.imagePreview}>
              <Image source={{  uri: selectedImage.uri }} style={styles.previewImage} />
              <TouchableOpacity style={styles.removeBtn} onPress={() => setSelectedImage(null)}>
               <Text style={styles.removeIcon}>✕</Text>
              </TouchableOpacity>
            </View>
          ) : (
           <View style={styles.uploadOptions}>
              <TouchableOpacity style={styles.uploadOption} onPress={() => choose(true)}>
                <Feather name="camera" color={colors.primary} size={24} />
                <Text style={styles.uploadText}>Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.uploadOption} onPress={() => choose(false)}>
                <Feather name="image" color={colors.primary} size={24} />
                <Text style={styles.uploadText}>Gallery</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Report Type</Text>
          <View style={styles.typeGrid}>
            {reportTypes.map(type => (
              <TouchableOpacity
                key={type.id}
                style={[styles.typeCard, reportType === type.id && styles.typeCardActive]}
                onPress={() => setReportType(type.id)}
              >
                <Text style={styles.typeIcon}>{type.icon}</Text>
                <Text style={[styles.typeLabel, reportType === type.id && styles.typeLabelActive]}>{type.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Report Details</Text>
          <Card variant="default" style={styles.inputCard}>
            <Text style={styles.inputLabel}>Report Name *</Text>
            <TextInput
              style={styles.input}
              placeholder="e.g., Blood Test Report"
              placeholderTextColor={colors.textMuted}
              maxLength={120} value={reportName}
              onChangeText={setReportName}
            />
          </Card>
          <Card variant="default" style={styles.inputCard}>
            <Text style={styles.inputLabel}>Notes (Optional)</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="Add any notes..."
              placeholderTextColor={colors.textMuted}
              maxLength={1000} value={notes}
              onChangeText={setNotes}
              multiline
              numberOfLines={3}
           />
          </Card>
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <Button
          title={uploading ? 'Uploading...' : 'Upload Report'}
          onPress={handleUpload}
          fullWidth
          size="large"
          disabled={uploading}

       />
      </View>

     {uploading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Uploading report...</Text>
        </View>
      )}
    </View>
  );
};

const makeStyles = (colors) => StyleSheet.create({
  container: {  flex: 1, backgroundColor: colors.background },
  header: {  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backBtn: { width: 44, height: 44, borderRadius: borderRadius.lg, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  backIcon: {  fontSize: 20, color: colors.textPrimary },
  headerTitle: { ...typography.headlineMedium, color: colors.textPrimary },
  placeholder: {  width: 44 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 120 },
  section: { marginBottom: spacing.xl },
  sectionTitle: { ...typography.headlineSmall, color: colors.textPrimary, marginBottom: spacing.md },
  uploadOptions: { flexDirection: 'row', gap: spacing.md },
  uploadOption: { flex: 1, backgroundColor: colors.surface, borderRadius: borderRadius.lg, padding: spacing.xl, alignItems: 'center', borderWidth: 2, borderColor: colors.surfaceBorder, borderStyle: 'dashed' },
  uploadIcon: {  fontSize: 32, marginBottom: spacing.sm },
  uploadText: { ...typography.labelMedium, color: colors.textSecondary },
  imagePreview: { position: 'relative', borderRadius: borderRadius.lg, overflow: 'hidden' },

  previewImage: {  width: '100%', height: 200, borderRadius: borderRadius.lg },
  removeBtn: {  position: 'absolute', top: spacing.sm, right: spacing.sm, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  removeIcon: {  color: 'white', fontSize: 16 },
  typeGrid: {  flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  typeCard: {  width: '31%', backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md, alignItems: 'center', borderWidth: 1, borderColor: colors.surfaceBorder },
  typeCardActive: {  backgroundColor: colors.primaryLight, borderColor: colors.primary },
  typeIcon: {  fontSize: 24, marginBottom: spacing.xs },
  typeLabel: { ...typography.labelSmall, color: colors.textSecondary, textAlign: 'center' },
  typeLabelActive: { color: colors.primary },
  inputCard: {  padding: spacing.lg, marginBottom: spacing.md },
  inputLabel: { ...typography.labelMedium, color: colors.textSecondary, marginBottom: spacing.sm },
  input: { ...typography.bodyLarge, color: colors.textPrimary, padding: 0 },
  textArea: { height: 80, textAlignVertical: 'top' },
  bottomBar: {  position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: colors.backgroundCard, paddingHorizontal: spacing.xl, paddingVertical: spacing.lg, paddingBottom: spacing.xxl, borderTopWidth: 1, borderTopColor: colors.surfaceBorder, ...shadows.lg },
  loadingOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' },
  loadingText: { ...typography.bodyMedium, color: colors.textPrimary, marginTop: spacing.md },
});

export default UploadReportScreen;
