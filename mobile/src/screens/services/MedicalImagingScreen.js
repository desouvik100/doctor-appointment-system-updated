

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Dimensions,
  Alert,
  Share,
  Linking,
  PermissionsAndroid,
  Platform,
  Image,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as DocumentPicker from 'expo-document-picker';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import Card from '../../components/common/Card';
import { DicomViewer, resolveImagingImageUrl } from '../../components/imaging';
import { useUser } from '../../context/UserContext';
import apiClient, { getAuthToken } from '../../services/api/apiClient';
import { API_URL } from '../../config/env';
import { TextInput } from 'react-native';

const { width } = Dimensions.get('window');

const API_BASE_URL = API_URL;

const MedicalImagingScreen = ({ navigation })=>{

  const { user } = useUser();
  const { colors } = useTheme();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedReport, setSelectedReport] = useState(null);
  const [filterType, setFilterType] = useState('all');
  const [selectedImage, setSelectedImage] = useState(null);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [imageViewerVisible, setImageViewerVisible] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadModalVisible, setUploadModalVisible] = useState(false);
  const [uploadType, setUploadType] = useState('X-Ray');
  const [uploadBodyPart, setUploadBodyPart] = useState('');
  const [loadError, setLoadError] = useState('');

  const patientId = user?.id || user?._id;
  const openUploadFlow = () => {
    setUploadModalVisible(true);
  };

  const handleUpload = async () => {
    try {
      setUploadModalVisible(false);

      const picked = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (picked.canceled) {
        return;
      }

      const results = picked.assets || [];
      if (!results || results.length === 0) {
        return;
      }

      const dicomFiles = results.filter(file => {
        const ext = file.name?.toLowerCase().split('.').pop();
        return ['dcm', 'dicom', 'dic', 'jpg', 'jpeg', 'png'].includes(ext) ||
          file.mimeType === 'application/dicom' ||
          file.mimeType?.startsWith('image/');
      });

      if (dicomFiles.length === 0) {
        Alert.alert(
          'Unsupported Files',
          'Please select DICOM files (.dcm, .dicom) or scan images (.jpg, .png).',
          [{ text: 'OK' }]
        );
        return;
      }

      setUploading(true);

      const formData = new FormData();
      dicomFiles.forEach((file, index) => {
        formData.append('files', {
          uri: file.uri,
          type: file.mimeType || 'application/dicom',
          name: file.name || `dicom_${index}.dcm`,
        });
      });
      if (patientId) formData.append('patientId', String(patientId));
      formData.append('imagingType', uploadType || 'other');
      if (uploadBodyPart.trim()) formData.append('bodyPart', uploadBodyPart.trim());

      const token = user?.token || (await getAuthToken());
      const response = await fetch(`${API_BASE_URL}/imaging/upload`, {
        method: 'POST',
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        body: formData,
      });

      const data = await response.json();

      if (data.success) {
        setUploadBodyPart('');
        await fetchReports();
        Alert.alert(
          'Scan Saved',
          `${dicomFiles.length} file(s) uploaded and linked to your profile. Your doctor can now view these scans directly in your patient profile.`,
          [{ text: 'OK' }]
        );
      } else {
        throw new Error(data.message || 'Upload failed');
      }
    } catch (error) {
      console.log('Upload error:', error);
      Alert.alert(
        'Upload Failed',
        error.message || 'Failed to upload DICOM files. Please try again.',
        [{ text: 'OK' }]
      );
    } finally {
      setUploading(false);
    }
  };

  const imagingTypes = [
    { id: 'all', label: 'All', emoji: '📋' },
    { id: 'X-Ray', label: 'X-Ray', emoji: '🦴' },
    { id: 'CT', label: 'CT Scan', emoji: '🔬' },
    { id: 'MRI', label: 'MRI', emoji: '🧲' },
    { id: 'Ultrasound', label: 'Ultrasound', emoji: '📡' },
    { id: 'other', label: 'Other', emoji: '📷' },
  ];

  const handleDownload = async () => {
    if (!selectedImage || !selectedReport) return;

   try {
      setDownloading(true);

      let imageUrl = resolveImagingImageUrl(selectedImage, { fallbackPatientId: patientId }) || '';
      if (selectedImage.fileUrl) {
        const baseUrl = API_BASE_URL.replace(/\/api\/?$/, '');
        imageUrl = `${baseUrl}${selectedImage.fileUrl}`;
      } else if (!imageUrl) {
        imageUrl = `${API_BASE_URL}/imaging/${selectedReport._id}/images/${selectedImage._id || encodeURIComponent(selectedImage.fileName)}`;
      }

      console.log('Download URL:', imageUrl);

      if (Platform.OS === 'android') {


        const androidVersion = Platform.Version;

        if (androidVersion < 33) {
          const granted = await PermissionsAndroid.request(
           PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE,
            {
              title: 'Storage Permission Required',
              message: 'This app needs access to your storage to download medical images.',
              buttonNeutral: 'Ask Me Later',
              buttonNegative: 'Cancel',
              buttonPositive: 'Allow',
            }
          );

          if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
            Alert.alert(
              'Permission Required',
              'Storage permission is needed to download files. Please enable it in app settings.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: () => Linking.openSettings() }
              ]
            );
            setDownloading(false);
            return;
          }
        }
      }

      Alert.alert(
        'Download Medical Image',
        `File: ${selectedImage.fileName || selectedImage.description}\n\nThis is a DICOM medical imaging file.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
           text: 'Open in Browser',
            onPress: async () => {
             try {
                console.log('Opening URL from download:', imageUrl);
                await Linking.openURL(imageUrl);
              } catch (e) {
                console.error('Open URL error:', e);
                Alert.alert('Error', 'Could not open the file URL. Please try copying the URL manually.');
              }
            }
          },

          {
            text: 'Copy URL',
            onPress: () => {

              Alert.alert(
               'File URL',
                imageUrl,
                [{ text: 'OK' }]
              );
            }
          }
        ]
      );
    } catch (error) {
      console.error('Download error:', error);

      Alert.alert('Download Failed', 'Unable to download the file. Please try again later.');
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    if (!selectedImage || !selectedReport) return;

    try {

      const imageUrl =
        resolveImagingImageUrl(selectedImage, { fallbackPatientId: patientId }) ||
        selectedImage.url ||
        '';

      const shareContent = {
        title: `Medical Image - ${selectedReport.imagingType}`,
        message: `Medical Imaging Report\n\n` +
          `Type: ${selectedReport.imagingType} - ${selectedReport.bodyPart}\n` +

          `Report #: ${selectedReport.reportNumber}\n` +
         `Date: ${formatDate(selectedReport.procedureDate)}\n` +
          `File: ${selectedImage.fileName || selectedImage.description}\n` +
          (imageUrl ? `\nDownload: ${imageUrl}` : '') +
          `\n\nNote: DICOM files require specialized medical imaging software to view.`,
      };

     const result = await Share.share(shareContent);

      if (result.action === Share.sharedAction) {

        console.log('Shared successfully');
      }
    } catch (error) {
      console.error('Share error:', error);
     Alert.alert('Share Failed', 'Unable to share the file. Please try again.');
    }
  };

  useEffect(() => {
    if (patientId) {
      fetchReports();
    } else {

      setReports(getDemoReports());
      setLoading(false);
    }
  }, [patientId]);

  const fetchReports = async () => {
    setLoadError('');
    try {
      const response = await apiClient.get(`/imaging/patient/${patientId}`);
      if (response.data?.success) {
        setReports(response.data.reports || []);
      } else {
        setReports([]);
      }
    } catch (err) {
      setLoadError(err?.message || 'Unable to load imaging scans from server.');
      setReports([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const handleDeleteReport = (report) => {
    if (!report?._id) return;
    Alert.alert(
      'Delete Scan',
      `Remove "${report.imagingType} - ${report.bodyPart}" from your records?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await apiClient.delete(`/imaging/${report._id}`);
              if (res.data?.success) {
                setImageViewerVisible(false);
                setSelectedImage(null);
                setSelectedReport(null);
                fetchReports();
              } else {
                Alert.alert('Error', res.data?.message || 'Unable to delete scan');
              }
            } catch (e) {
              Alert.alert('Error', e?.message || 'Unable to delete scan');
            }
          },
        },
      ]
    );
  };

  const getDemoReports = () => [
    {
      _id: '1',
      reportNumber: 'IMG-2024-001',
      imagingType: 'X-Ray',
      bodyPart: 'Chest',
      status: 'verified',
      createdAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
      procedureDate: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
      orderedByName: 'Dr. Sarah Wilson',
      reportedByName: 'Dr. Michael Chen',
      findings: 'Normal chest X-ray. No acute cardiopulmonary abnormality.',
      impression: 'Normal study',
      images: [
        {
          fileName: 'chest_pa.jpg',
          thumbnailUrl: 'https://prod-images-static.radiopaedia.org/images/53448/b2e0e9e9e9e9e9e9e9e9e9e9e9e9e9_gallery.jpeg',
          description: 'PA View',
        },
        {
          fileName: 'chest_lateral.jpg',
          thumbnailUrl: 'https://prod-images-static.radiopaedia.org/images/53449/b2e0e9e9e9e9e9e9e9e9e9e9e9e9e9_gallery.jpeg',
          description: 'Lateral View',
        },
      ],
    },
    {
      _id: '2',
      reportNumber: 'IMG-2024-002',
      imagingType: 'MRI',
      bodyPart: 'Brain',
      status: 'reported',
      createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      procedureDate: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      orderedByName: 'Dr. James Lee',
      reportedByName: 'Dr. Emily Brown',
      findings: 'No evidence of acute intracranial abnormality. Normal brain parenchyma.',
      impression: 'Normal MRI brain',
     images: [
        {
          fileName: 'brain_t1.jpg',
          thumbnailUrl: 'https://upload.wikimedia.org/wikipedia/commons/5/56/Human_brain_NIH.jpg',
          description: 'T1 Weighted',
        },
        {
          fileName: 'brain_t2.jpg',
          thumbnailUrl: 'https://upload.wikimedia.org/wikipedia/commons/0/0a/MRI_brain_sagittal_section.jpg',
          description: 'T2 Weighted',
        },
      ],
    },
    {
      _id: '3',
      reportNumber: 'IMG-2024-003',
      imagingType: 'CT',
      bodyPart: 'Abdomen',
      status: 'pending_report',
      createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      procedureDate: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
      orderedByName: 'Dr. Sarah Wilson',
      findings: null,
      impression: null,
      images: [],
    },
    {
     _id: '4',
      reportNumber: 'IMG-2024-004',
      imagingType: 'Ultrasound',
      bodyPart: 'Abdomen',
     status: 'verified',
      createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      procedureDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      orderedByName: 'Dr. Michael Chen',
      reportedByName: 'Dr. Lisa Wang',
      findings: 'Liver, gallbladder, pancreas, spleen, and kidneys appear normal. No free fluid.',
      impression: 'Normal abdominal ultrasound',
      images: [
        {
          fileName: 'liver.jpg',
          thumbnailUrl: 'https://upload.wikimedia.org/wikipedia/commons/a/a4/Ultrasound_of_human_liver.jpg',
          description: 'Liver',
        },
        {
          fileName: 'kidney.jpg',
          thumbnailUrl: 'https://upload.wikimedia.org/wikipedia/commons/b/b5/Ultrasound_Scan_ND_0125143756_1441570.png',
          description: 'Right Kidney',
        },
      ],
   },
  ];

  const onRefresh = () => {
    setRefreshing(true);
   fetchReports();
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'verified': return colors.success;
      case 'reported': return colors.info;
      case 'pending_report': return colors.warning;
      case 'scheduled': return colors.secondary;
     case 'ordered': return colors.textMuted;
      default: return colors.textMuted;
    }
  };

  const getStatusLabel = (status) => {
    switch (status) {
      case 'verified': return 'Verified';
     case 'reported': return 'Reported';
      case 'pending_report': return 'Pending Report';
      case 'scheduled': return 'Scheduled';
      case 'ordered': return 'Ordered';
      default: return status;
    }
  };

  const getImagingEmoji = (type) => {
    switch (type) {
      case 'X-Ray': return '🦴';
      case 'CT': return '🔬';
      case 'MRI': return '🧲';
     case 'Ultrasound': return '📡';
      case 'PET': return '⚛️';
      case 'Mammography': return '🩺';
      case 'other': return '📷';
      default: return '📷';
    }
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  const normalizedMatchesType = (reportType = '', filter = 'all') => {
    if (filter === 'all') return true;
    const norm = String(reportType).toLowerCase();
    const tgt = String(filter).toLowerCase();
    if (norm === tgt) return true;
    if (tgt === 'x-ray' && (norm === 'xray' || norm === 'cr' || norm === 'dx')) return true;
    if (tgt === 'ultrasound' && (norm === 'usg' || norm === 'us')) return true;
    if (tgt === 'mri' && norm === 'mr') return true;
    if (tgt === 'other' && (norm === 'dicom upload' || norm === 'ot')) return true;
    return false;
  };

  const filteredReports = reports.filter(r => normalizedMatchesType(r.imagingType, filterType));

  const renderReportCard = ({ item }) => (
    <TouchableOpacity onPress={() => setSelectedReport(item)}>
      <Card variant="gradient" style={styles.reportCard}>
        <View style={styles.reportHeader}>
          <View style={[styles.reportIconContainer, { backgroundColor: `${colors.primary}20` }]}>
           <Text style={styles.reportEmoji}>{getImagingEmoji(item.imagingType)}</Text>
          </View>
          <View style={styles.reportInfo}>
            <Text style={[styles.reportType, { color: colors.textPrimary }]}>{item.imagingType} - {item.bodyPart}</Text>
            <Text style={[styles.reportNumber, { color: colors.textMuted }]}>{item.reportNumber}</Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor(item.status)}20` }]}>
           <Text style={[styles.statusText, { color: getStatusColor(item.status) }]}>
             {getStatusLabel(item.status)}
            </Text>
          </View>
       </View>

        <View style={styles.reportDetails}>
          <View style={styles.detailRow}>
            <Text style={styles.detailEmoji}>📅</Text>
            <Text style={[styles.detailText, { color: colors.textSecondary }]}>{formatDate(item.procedureDate || item.createdAt)}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailEmoji}>👨‍⚕️</Text>
            <Text style={[styles.detailText, { color: colors.textSecondary }]}>{item.orderedByName || 'N/A'}</Text>
          </View>
        </View>

        {item.impression && (
          <View style={[styles.impressionContainer, { backgroundColor: colors.surfaceLight }]}>
            <Text style={[styles.impressionLabel, { color: colors.textMuted }]}>Impression:</Text>
           <Text style={[styles.impressionText, { color: colors.textPrimary }]} numberOfLines={2}>{item.impression}</Text>
          </View>
        )}

        {item.images && item.images.length > 0 && (
          <View style={[styles.imagesPreview, { borderTopColor: colors.divider }]}>
           <Text style={[styles.imagesCount, { color: colors.info }]}>
              📷 {item.images.length} image{item.images.length > 1 ? 's' : ''} available
            </Text>
          </View>
       )}
      </Card>
    </TouchableOpacity>
  );

  const renderReportDetail = () => {
    if (!selectedReport) return null;

    return (
      <Modal
        visible={!!selectedReport}
        animationType="slide"
        onRequestClose={() => setSelectedReport(null)}
      >
        <View style={[styles.modalContainer, { backgroundColor: colors.background }]}>
          <StatusBar barStyle={colors.statusBar} backgroundColor={colors.background} />
         <View style={styles.modalHeader}>
            <TouchableOpacity onPress={() => setSelectedReport(null)} style={[styles.backButton, { backgroundColor: colors.surface }]}>
              <Text style={[styles.backEmoji, { color: colors.textPrimary }]}>←</Text>
            </TouchableOpacity>
            <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Report Details</Text>
            {!selectedReport.isDicomStudy && !selectedReport.isLocked && (
              <TouchableOpacity
                onPress={() => handleDeleteReport(selectedReport)}
                style={[styles.backButton, { backgroundColor: `${colors.error || '#EF4444'}20` }]}
              >
                <Text style={{ fontSize: 16 }}>🗑️</Text>
              </TouchableOpacity>
            )}
          </View>

          <ScrollView style={styles.modalContent} showsVerticalScrollIndicator={false}>
            <Card variant="gradient" style={styles.detailCard}>
              <View style={styles.detailHeader}>
               <Text style={styles.detailEmoji}>{getImagingEmoji(selectedReport.imagingType)}</Text>
                <View style={styles.detailHeaderInfo}>
                  <Text style={[styles.detailTitle, { color: colors.textPrimary }]}>
                    {selectedReport.imagingType} - {selectedReport.bodyPart}
                  </Text>
                  <Text style={[styles.detailSubtitle, { color: colors.textMuted }]}>{selectedReport.reportNumber}</Text>
               </View>
              </View>

              <View style={[styles.statusBadgeLarge, { backgroundColor: `${getStatusColor(selectedReport.status)}20` }]}>
                <Text style={[styles.statusTextLarge, { color: getStatusColor(selectedReport.status) }]}>
                  {getStatusLabel(selectedReport.status)}
                </Text>
              </View>
            </Card>
           <Card variant="default" style={styles.infoCard}>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Study Information</Text>

              <View style={[styles.infoRow, { borderBottomColor: colors.divider }]}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Procedure Date</Text>
                <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{formatDate(selectedReport.procedureDate)}</Text>
              </View>

              <View style={[styles.infoRow, { borderBottomColor: colors.divider }]}>
                <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Ordered By</Text>
                <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{selectedReport.orderedByName || 'N/A'}</Text>
              </View>

              {selectedReport.reportedByName && (
                <View style={[styles.infoRow, { borderBottomColor: colors.divider }]}>
                  <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Reported By</Text>
                  <Text style={[styles.infoValue, { color: colors.textPrimary }]}>{selectedReport.reportedByName}</Text>
                </View>
              )}
            </Card>
            {selectedReport.findings && (
              <Card variant="default" style={styles.infoCard}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Findings</Text>
                <Text style={[styles.findingsText, { color: colors.textPrimary }]}>{selectedReport.findings}</Text>
              </Card>
            )}
            {selectedReport.impression && (
              <Card variant="default" style={styles.infoCard}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Impression</Text>
                <Text style={[styles.impressionDetailText, { color: colors.textPrimary }]}>{selectedReport.impression}</Text>
              </Card>
            )}
            {selectedReport.recommendations && (
              <Card variant="default" style={styles.infoCard}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Recommendations</Text>
                <Text style={[styles.findingsText, { color: colors.textPrimary }]}>{selectedReport.recommendations}</Text>
              </Card>
            )}
            {selectedReport.images && selectedReport.images.length > 0 && (
              <Card variant="default" style={styles.infoCard}>
                <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Images ({selectedReport.images.length})</Text>
                <View style={styles.imagesGrid}>
                  {selectedReport.images.map((img, index) => {
                    const imageUrl = resolveImagingImageUrl(img, {
                      fallbackPatientId: selectedReport.patientId || patientId,
                    });

                    return (
                      <TouchableOpacity
                        key={index}
                        style={styles.imageItem}
                        onPress={() => {
                          setSelectedImage(img);
                          setSelectedImageIndex(index);
                          setImageViewerVisible(true);
                        }}
                      >
                        {imageUrl ? (
                          <Image
                            source={{ uri: imageUrl }}
                           style={[styles.imageThumbnail, { backgroundColor: colors.surfaceLight }]}
                            resizeMode="cover"
                          />
                        ) : (
                         <View style={[styles.imagePlaceholder, { backgroundColor: colors.surfaceLight }]}>
                            <Text style={styles.imagePlaceholderEmoji}>🖼️</Text>
                          </View>
                        )}
                        <Text style={[styles.imageLabel, { color: colors.textSecondary }]} numberOfLines={1}>
                          {img.description || img.fileName}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
               </View>
              </Card>
            )}
            {!selectedReport.findings && !selectedReport.impression && (
              <Card variant="default" style={styles.infoCard}>
                <View style={styles.pendingContainer}>
                  <Text style={styles.pendingEmoji}>⏳</Text>
                  <Text style={[styles.pendingTitle, { color: colors.textPrimary }]}>Report Pending</Text>
                  <Text style={[styles.pendingText, { color: colors.textSecondary }]}>
                    The radiologist is reviewing your images. The report will be available soon.
                  </Text>
                </View>
              </Card>
            )}

            <View style={styles.bottomPadding} />
          </ScrollView>
        </View>
      </Modal>
    );
  };

  const renderImageViewer = () => {
    if (!selectedImage || !selectedReport) return null;

    const resolvedUrl = resolveImagingImageUrl(selectedImage, {
      fallbackPatientId: selectedReport.patientId || patientId,
    });

    const imageMetadata = {
      modality: selectedReport?.imagingType || 'IMG',
      bodyPart: selectedReport?.bodyPart || '',
      studyDate: selectedReport?.procedureDate || selectedReport?.createdAt,
      patientName: selectedReport?.patientName || user?.name || '',
      patientId: selectedReport?.patientId || patientId,
      reportNumber: selectedReport?.reportNumber,
      fileName: selectedImage?.fileName,
      findings: selectedReport?.findings,
      impression: selectedReport?.impression,
      institutionName: selectedReport?.equipment || 'HealthSync Medical',
      dicomMetadata: selectedImage?.dicomMetadata,
    };

    return (
      <Modal
        visible={imageViewerVisible}
        animationType="fade"
        transparent={false}
        onRequestClose={() => {
          setImageViewerVisible(false);
          setSelectedImage(null);
        }}
      >
        <View style={styles.dicomViewerContainer}>
          <DicomViewer
            imageUrl={resolvedUrl}
            images={selectedReport?.images || []}
            initialIndex={selectedImageIndex}
            metadata={imageMetadata}
            onClose={() => {
              setImageViewerVisible(false);
              setSelectedImage(null);
            }}
            onDelete={!selectedReport.isDicomStudy && !selectedReport.isLocked ? () => handleDeleteReport(selectedReport) : undefined}
            showToolbar={true}
            showMetadata={true}
          />
          <View style={styles.imageViewerFooter}>
            <TouchableOpacity
              style={[styles.imageViewerButton, { backgroundColor: colors.primary }, downloading && styles.imageViewerButtonDisabled]}
              onPress={handleDownload}
              disabled={downloading}
            >
              <Text style={[styles.imageViewerButtonText, { color: colors.textInverse }]}>
                {downloading ? '⏳ Downloading...' : '📥 Download'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.imageViewerButtonSecondary} onPress={handleShare}>
              <Text style={styles.imageViewerButtonSecondaryText}>📤 Share</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    );
  };

  if (loading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <StatusBar barStyle={colors.statusBar} backgroundColor={colors.background} />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading imaging reports...</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={colors.statusBar} backgroundColor={colors.background} />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.backButton, { backgroundColor: colors.surface }]}>
          <Text style={[styles.backEmoji, { color: colors.textPrimary }]}>←</Text>
       </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Medical Imaging</Text>
       <TouchableOpacity
          onPress={openUploadFlow}
          style={[styles.uploadButton, { backgroundColor: colors.primary }]}
         disabled={uploading}
        >
         <Text style={styles.uploadEmoji}>{uploading ? '⏳' : '📤'}</Text>
        </TouchableOpacity>
      </View>
      <LinearGradient
        colors={['#6366f1', '#8b5cf6']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.banner}
     >
        <View style={styles.bannerContent}>
          <Text style={styles.bannerEmoji}>🩻</Text>
          <View style={styles.bannerText}>
            <Text style={styles.bannerTitle}>Your Imaging Records</Text>
            <Text style={styles.bannerSubtitle}>
             View X-Rays, CT, MRI, and Ultrasound reports
            </Text>
          </View>
        </View>
      </LinearGradient>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterContainer}
        contentContainerStyle={styles.filterContent}
      >
       {imagingTypes.map((type) => (
          <TouchableOpacity
            key={type.id}
            style={[
              styles.filterTab,
             { backgroundColor: colors.surface, borderColor: colors.surfaceBorder },
              filterType === type.id && { backgroundColor: `${colors.primary}20`, borderColor: colors.primary }
            ]}
            onPress={() => setFilterType(type.id)}
         >
           <Text style={styles.filterEmoji}>{type.emoji}</Text>
            <Text style={[
              styles.filterLabel,
              { color: colors.textSecondary },
              filterType === type.id && { color: colors.primary, fontWeight: '600' }
            ]}>
              {type.label}
            </Text>
         </TouchableOpacity>
        ))}
      </ScrollView>
      {filteredReports.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyEmoji}>🩻</Text>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No Imaging Reports</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            {loadError || (filterType === 'all'
              ? "No saved DICOM scans yet. Upload .dcm files to share them directly with your doctor."
              : `No ${filterType} reports found.`)}
          </Text>
          <TouchableOpacity
            style={[styles.uploadButtonLarge, { backgroundColor: colors.primary }]}
            onPress={openUploadFlow}
            disabled={uploading}
          >
            <Text style={[styles.uploadButtonText, { color: colors.textInverse }]}>
              {uploading ? '⏳ Uploading...' : '📤 Upload DICOM Files'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ marginTop: 14, paddingVertical: 8, paddingHorizontal: 14 }}
            onPress={() => setReports(getDemoReports())}
          >
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>
              Preview Sample Studies
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
       <FlatList
          data={filteredReports}
          renderItem={renderReportCard}
          keyExtractor={(item) => item._id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      )}
      {renderReportDetail()}
      {renderImageViewer()}
      <Modal
        visible={uploadModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setUploadModalVisible(false)}
      >
        <View style={styles.uploadBackdrop}>
          <View style={[styles.uploadSheet, { backgroundColor: colors.surface }]}>
            <Text style={[styles.uploadSheetTitle, { color: colors.textPrimary }]}>Upload DICOM / Medical Scan</Text>
            <Text style={[styles.uploadSheetSub, { color: colors.textSecondary }]}>
              Saved scans are automatically linked to your profile so your doctors can inspect them cleanly.
            </Text>
            <Text style={[styles.uploadLabel, { color: colors.textSecondary }]}>Scan Modality</Text>
            <View style={styles.uploadChips}>
              {['X-Ray', 'CT', 'MRI', 'Ultrasound', 'other'].map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[
                    styles.uploadChip,
                    { borderColor: colors.surfaceBorder },
                    uploadType === t && { backgroundColor: `${colors.primary}20`, borderColor: colors.primary },
                  ]}
                  onPress={() => setUploadType(t)}
                >
                  <Text style={{ color: uploadType === t ? colors.primary : colors.textPrimary, fontSize: 13, fontWeight: '600' }}>
                    {t === 'other' ? 'Auto / DICOM' : t}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.uploadLabel, { color: colors.textSecondary }]}>Body Part (optional)</Text>
            <TextInput
              style={[styles.uploadInput, { color: colors.textPrimary, borderColor: colors.surfaceBorder, backgroundColor: colors.background }]}
              placeholder="e.g., Chest, Brain, Knee (auto-read from DICOM header)"
              placeholderTextColor={colors.textMuted}
              value={uploadBodyPart}
              onChangeText={setUploadBodyPart}
            />
            <View style={styles.uploadActions}>
              <TouchableOpacity
                style={[styles.uploadCancelBtn, { borderColor: colors.surfaceBorder }]}
                onPress={() => setUploadModalVisible(false)}
              >
                <Text style={{ color: colors.textPrimary, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.uploadConfirmBtn, { backgroundColor: colors.primary }]}
                onPress={handleUpload}
              >
                <Text style={{ color: colors.textInverse, fontWeight: '700' }}>Choose Files</Text>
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
  loadingText: { ...typography.bodyMedium, marginTop: spacing.md },

  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  backButton: { width: 40, height: 40, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center' },
  backEmoji: { fontSize: 20 },
  uploadButton: { width: 40, height: 40, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center' },
  uploadEmoji: { fontSize: 18 },
  headerTitle: { ...typography.headlineMedium },
  placeholder: { width: 40 },
  banner: { marginHorizontal: spacing.xl, borderRadius: borderRadius.xl, padding: spacing.xl, marginBottom: spacing.lg },
  bannerContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  bannerEmoji: { fontSize: 48 },
  bannerText: { flex: 1 },
  bannerTitle: { ...typography.headlineSmall, color: 'rgba(255,255,255,0.95)', marginBottom: spacing.xs },
  bannerSubtitle: { ...typography.bodyMedium, color: 'rgba(255,255,255,0.8)' },
  filterContainer: { maxHeight: 60, marginBottom: spacing.md },
  filterContent: { paddingHorizontal: spacing.xl, gap: spacing.sm },
  filterTab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.full, borderWidth: 1, marginRight: spacing.sm },
  filterTabActive: {},
  filterEmoji: { fontSize: 16, marginRight: spacing.xs },
  filterLabel: { ...typography.labelMedium },
  filterLabelActive: { fontWeight: '600' },
  listContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },

  reportCard: { marginBottom: spacing.md, padding: spacing.lg },
  reportHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  reportIconContainer: { width: 48, height: 48, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  reportEmoji: { fontSize: 24 },
  reportInfo: { flex: 1 },
  reportType: { ...typography.bodyLarge, fontWeight: '600' },
  reportNumber: { ...typography.bodySmall, marginTop: 2 },
  statusBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: borderRadius.full },
  statusText: { ...typography.labelSmall, fontWeight: '600' },
  reportDetails: { flexDirection: 'row', gap: spacing.xl, marginBottom: spacing.md },
  detailRow: { flexDirection: 'row', alignItems: 'center' },
  detailEmoji: { fontSize: 14, marginRight: spacing.xs },
  detailText: { ...typography.bodySmall },
  impressionContainer: { borderRadius: borderRadius.md, padding: spacing.md, marginTop: spacing.sm },
  impressionLabel: { ...typography.labelSmall, marginBottom: spacing.xs },
  impressionText: { ...typography.bodySmall },
  imagesPreview: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1 },
  imagesCount: { ...typography.labelMedium },
  emptyContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: spacing.xxl },
  emptyEmoji: { fontSize: 64, marginBottom: spacing.lg, opacity: 0.5 },
  emptyTitle: { ...typography.headlineSmall, marginBottom: spacing.sm },
  emptyText: { ...typography.bodyMedium, textAlign: 'center' },
  uploadButtonLarge: { marginTop: spacing.xl, paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderRadius: borderRadius.lg },
  uploadButtonText: { ...typography.labelLarge, fontWeight: '600' },
  modalContainer: { flex: 1 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg },
  modalTitle: { ...typography.headlineMedium },
  modalContent: { flex: 1, paddingHorizontal: spacing.xl },
  detailCard: { padding: spacing.xl, marginBottom: spacing.lg },
  detailHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg, gap: spacing.lg },
  detailHeaderInfo: { flex: 1 },
  detailTitle: { ...typography.headlineSmall },
  detailSubtitle: { ...typography.bodyMedium, marginTop: spacing.xs },
  statusBadgeLarge: { alignSelf: 'flex-start', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: borderRadius.full },
  statusTextLarge: { ...typography.labelMedium, fontWeight: '600' },
  infoCard: { padding: spacing.lg, marginBottom: spacing.lg },
  sectionTitle: { ...typography.labelLarge, fontWeight: '600', marginBottom: spacing.md },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.sm, borderBottomWidth: 1 },
  infoLabel: { ...typography.bodyMedium },
  infoValue: { ...typography.bodyMedium, fontWeight: '500' },
  findingsText: { ...typography.bodyMedium, lineHeight: 22 },
  impressionDetailText: { ...typography.bodyLarge, fontWeight: '500', lineHeight: 24 },
  imagesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  imageItem: { width: (width - spacing.xl * 2 - spacing.lg * 2 - spacing.md * 2) / 3, alignItems: 'center' },
  imagePlaceholder: { width: '100%', aspectRatio: 1, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  imageThumbnail: { width: '100%', aspectRatio: 1, borderRadius: borderRadius.md, marginBottom: spacing.xs },
  imagePlaceholderEmoji: { fontSize: 32 },
  imageLabel: { ...typography.labelSmall, textAlign: 'center' },
  pendingContainer: { alignItems: 'center', paddingVertical: spacing.xl, gap: spacing.md },
  pendingEmoji: { fontSize: 48 },
  pendingTitle: { ...typography.headlineSmall, marginBottom: spacing.sm },
  pendingText: { ...typography.bodyMedium, textAlign: 'center' },
  bottomPadding: { height: 40 },
  dicomViewerContainer: { flex: 1, backgroundColor: '#000' },
  imageViewerFooter: { flexDirection: 'row', paddingHorizontal: spacing.xl, paddingBottom: spacing.xxl + 20, gap: spacing.md },
  imageViewerButton: { flex: 1, paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center' },
  imageViewerButtonDisabled: { opacity: 0.6 },
  imageViewerButtonText: { ...typography.labelLarge, fontWeight: '600' },
  imageViewerButtonSecondary: { flex: 1, backgroundColor: 'rgba(255, 255, 255, 0.2)', paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center' },
  imageViewerButtonSecondaryText: { ...typography.labelLarge, color: '#fff', fontWeight: '600' },
  uploadBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  uploadSheet: { borderTopLeftRadius: borderRadius.xl, borderTopRightRadius: borderRadius.xl, padding: spacing.xl },
  uploadSheetTitle: { ...typography.headlineSmall, marginBottom: spacing.xs },
  uploadSheetSub: { ...typography.bodySmall, marginBottom: spacing.lg },
  uploadLabel: { ...typography.labelMedium, marginBottom: spacing.xs, fontWeight: '600' },
  uploadChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.lg },
  uploadChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: borderRadius.full, borderWidth: 1 },
  uploadInput: { borderWidth: 1, borderRadius: borderRadius.md, paddingHorizontal: 12, paddingVertical: 10, marginBottom: spacing.lg, fontSize: 14 },
  uploadActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xs },
  uploadCancelBtn: { flex: 1, paddingVertical: 12, borderRadius: borderRadius.lg, borderWidth: 1, alignItems: 'center' },
  uploadConfirmBtn: { flex: 1, paddingVertical: 12, borderRadius: borderRadius.lg, alignItems: 'center' },
});

export default MedicalImagingScreen;
