import { palette } from '../../theme/palette';


// EditProfileScreen - last updated by dev team
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StatusBar,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
} from 'react-native';
import Icon from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { typography, spacing, borderRadius } from '../../theme/typography';
import Card from '../../components/common/Card';
import Avatar from '../../components/common/Avatar'
import { useUser } from '../../context/UserContext'
import { useTheme } from '../../context/ThemeContext';
import apiClient from '../../services/api/apiClient';
import { updateProfilePhoto } from '../../services/api/profileService';
import { shadows } from '../../theme/shadows';

const EditProfileScreen = ({ navigation }) => {
  const { user, updateUser } = useUser();
  const { colors, isDarkMode } = useTheme();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [bloodType, setBloodType] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [allergies, setAllergies] = useState('');
  const [saving, setSaving] = useState(false)
  const [photoUri, setPhotoUri] = useState(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [focusedField, setFocusedField] = useState(null)

  const [errors, setErrors] = useState({});

  const [isCropModalVisible, setIsCropModalVisible] = useState(false);
  const [selectedPhotoAsset, setSelectedPhotoAsset] = useState(null);
  const [zoomScale, setZoomScale] = useState(1.0);
  const [offsetX, setOffsetX] = useState(0)
  const [offsetY, setOffsetY] = useState(0);

  const [appliedCrop, setAppliedCrop] = useState({ scale: 1.0, x: 0, y: 0 });

  const styles = makeStyles(colors, isDarkMode);

  const patientId = user?.id || user?._id;
  const [status, setStatus] = useState('loading');
  const [retry, setRetry] = useState(0);
  const original = React.useRef({});
  useEffect(() => {
    let active = true;
    setStatus('loading');
    apiClient.get('/users/me?view=personal').then(({ data }) => {
      if (!active) return;
      if (!patientId || String(data?.id) !== String(patientId) || !Array.isArray(data.allergies)) {
        throw new Error('Incomplete profile response');
      }
      const fields = {
        name: data.name || '', phone: data.phone || '',
        bloodGroup: data.bloodGroup || '',
        dateOfBirth: data.dateOfBirth?.slice(0, 10) || '',
        gender: data.gender || '', street: data.address?.street || '',
        emergency: data.emergencyContact?.phone || '',
        allergies: data.allergies.join(', '),
      };
      original.current = fields;
      setName(fields.name);
      setEmail(data.email || '');
      setPhone(fields.phone);
      setBloodType(fields.bloodGroup);
      setDateOfBirth(fields.dateOfBirth.split('-').reverse().join('/'));
      setGender(fields.gender.charAt(0).toUpperCase() + fields.gender.slice(1));
      setAddress(fields.street);
      setEmergencyContact(fields.emergency);
      setAllergies(fields.allergies);
      setPhotoUri(data.profilePhoto || null);
      setStatus('ready');
    }).catch(() => { if (active) setStatus('failed'); });
    return () => { active = false; };
  }, [patientId, retry]);

  const validateField = (field, val) => {
    let err = '';
    const phoneRegex = /^\+?[0-9]{10,14}$/

    const dobRegex = /^(0[1-9]|[12][0-9]|3[01])\/(0[1-9]|1[012])\/(19|20)\d\d$/;

    if (field === 'name') {
      if (!val.trim()) {
        err = 'Name is required';
      } else if (val.trim().length < 2) {
        err = 'Name must be at least 2 characters';
      }
    } else if (field === 'phone') {
      if (val !== original.current.phone && !/^[6-9]\d{9}$/.test(val.trim())) {
        err = 'Enter a valid 10-digit mobile number';
      }
   } else if (field === 'emergencyContact') {
      if (val && !phoneRegex.test(val.trim())) {
        err = 'Enter a valid emergency contact number'
      }
    } else if (field === 'dateOfBirth') {
      const iso = val.trim().split('/').reverse().join('-');
      const date = new Date(iso);
      if (val && (!dobRegex.test(val.trim()) || !Number.isFinite(+date) ||
        date.toISOString().slice(0, 10) !== iso || date > new Date())) {
        err = 'Enter a valid birth date (DD/MM/YYYY)';
      }
    }

    setErrors(prev => ({
     ...prev,
      [field]: err,
    }));

    return !err;
  };

  const handleChoosePhoto = () => {
    Alert.alert(
      'Update Photo',
      'Choose an option',
      [
        {  text: 'Camera', onPress: handleCamera },
        {  text: 'Gallery', onPress: handleGallery },
        {  text: 'Cancel', style: 'cancel' },
      ]
    );
  };

  const handleCamera = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission Required', 'Camera permission is needed to take a profile photo.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets?.[0]) {
        openCropModal(result.assets[0]);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to open camera');
    }
  };

  const handleGallery = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission Required', 'Gallery permission is needed to choose a profile photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets?.[0]) {
        openCropModal(result.assets[0]);
      }
    } catch (error) {
      Alert.alert('Error', 'Failed to open gallery');
    }
  };

  const openCropModal = (asset) => {
    setSelectedPhotoAsset(asset);
    setZoomScale(1.0);
    setOffsetX(0);
    setOffsetY(0);
    setIsCropModalVisible(true);
  };

  const applyCropAndUpload = async () => {
    if (!selectedPhotoAsset || !selectedPhotoAsset.base64) {
      Alert.alert('Error', 'Failed to process image');
      return;
    }

    setIsCropModalVisible(false)
    setUploadingPhoto(true);

    try {
      const base64Image = `data:${selectedPhotoAsset.type || 'image/jpeg'};base64,${selectedPhotoAsset.base64}`;
     const response = await updateProfilePhoto(user.id || user._id, base64Image);

      if (response.success && response.user) {

        const cropConfig = { scale: zoomScale, x: offsetX, y: offsetY };
       setAppliedCrop(cropConfig)
        setPhotoUri(response.user.profilePhoto);

        await updateUser({
          profilePhoto: response.user.profilePhoto,
          cropConfig: cropConfig
        });

        Alert.alert('Success', 'Profile photo updated and scaled!');
      } else {
       Alert.alert('Error', response.message || 'Failed to upload photo');
      }
    } catch (error) {
      console.error('Photo upload error:', error);
      Alert.alert('Error', 'Failed to upload photo');
    } finally {
      setUploadingPhoto(false);
   }
  };

  const handleSave = async () => {
    const isNameValid = validateField('name', name);
    const isPhoneValid = validateField('phone', phone);
    const isEmergencyValid = validateField('emergencyContact', emergencyContact)
    const isDobValid = validateField('dateOfBirth', dateOfBirth);

    if (!isNameValid || !isPhoneValid || !isEmergencyValid || !isDobValid) {
      Alert.alert('Validation Error', 'Please check the invalid fields in the form.');
      return;
    }

    setSaving(true);
    try {
      const before = original.current;
      const profileData = {};
      const fields = { name: name.trim(), phone: phone.trim(), bloodGroup: bloodType,
        gender: gender.toLowerCase(), dateOfBirth: dateOfBirth.trim().split('/').reverse().join('-') };
      for (const [key, value] of Object.entries(fields)) {
        if (value !== before[key]) profileData[key] = value || null;
      }
      if (address !== before.street) profileData.address = { street: address.trim() };
      if (emergencyContact !== before.emergency) profileData.emergencyContact = { phone: emergencyContact.trim() };
      if (allergies !== before.allergies) profileData.allergies = allergies.split(',').map(v => v.trim()).filter(Boolean);
      if (!Object.keys(profileData).length) return navigation.goBack();
      const { data: response } = await apiClient.put('/users/profile', profileData);

      if (response.success && response.user) {

        await updateUser({ name: response.user.name, phone: response.user.phone });

        Alert.alert('Success', 'Profile updated successfully', [
          { text: 'OK', onPress: () => navigation.goBack() }
        ]);
     } else {
        Alert.alert('Error', response.message || 'Failed to update profile');
      }
   } catch (error) {
      console.error('Profile update error:', error);
      Alert.alert('Error', 'Failed to update profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
  const genders = ['Male', 'Female', 'Other'];

  const renderPicker = (label, value, options, onSelect) => (
    <View style={styles.inputGroup}>
      <Text style={[styles.label, {  color: colors.textSecondary }]}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.pickerScroll}>
        {options.map((option) => (
          <TouchableOpacity
            key={option}
            style={[
              styles.pickerOption,
              { backgroundColor: colors.surfaceLight, borderColor: colors.surfaceBorder },
              value === option && { backgroundColor: colors.primary, borderColor: colors.primary }
            ]}
            onPress={() => onSelect(option)}
          >
           <Text style={[
              styles.pickerText,
              {  color: colors.textSecondary },
              value === option && { color: '#fff', fontWeight: 'bold' }
           ]}>
              {option}
            </Text>
         </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  return (
   <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={[styles.backBtn, {  backgroundColor: colors.surface }]}>
          <Icon name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, {  color: colors.textPrimary }]}>Personal info</Text>
        <TouchableOpacity onPress={handleSave} disabled={saving || status !== 'ready'} style={[styles.saveBtnFrame, {  backgroundColor: colors.primary + '15' }]}>
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.saveBtn, {  color: colors.primary }]}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      {status !== 'ready' ? (
        <View style={{ padding: 24 }}>
          {status === 'loading' ? <ActivityIndicator color={colors.primary} /> :
            <TouchableOpacity onPress={() => setRetry(n => n + 1)}><Text style={{ color: colors.primary, padding: 12 }}>Couldn’t load profile · Retry</Text></TouchableOpacity>}
        </View>
      ) : <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>

       <View style={styles.avatarSection}>
          <View style={[styles.avatarContainer, { borderColor: colors.primary }]}>
            {photoUri ? (
              <View style={styles.croppedImageWrapper}>
                <Image
                 source={{ uri: photoUri }}
                 style={[
                    styles.avatarImage,
                    {
                      transform: [
                        { scale: appliedCrop.scale },
                       {  translateX: appliedCrop.x },
                        {  translateY: appliedCrop.y },
                     ]
                    }
                  ]}
                />
              </View>
            ) : (
             <Avatar name={name || 'User'} size="xlarge" showBorder />
           )}
            {uploadingPhoto && (
              <View style={styles.uploadingOverlay}>
                <ActivityIndicator size="large" color="#fff" />
              </View>
            )}
          </View>
          <TouchableOpacity
            style={[styles.changePhotoBtn, {  backgroundColor: colors.primary }]}
           onPress={handleChoosePhoto}
            disabled={uploadingPhoto}
            activeOpacity={0.85}
          >
            <Icon name="camera" size={16} color="#fff" />
            <Text style={styles.changePhotoText}>Change & Align Photo</Text>
         </TouchableOpacity>
        </View>

        <Card variant="default" style={[styles.formCard, {  backgroundColor: colors.surface }]}>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Full Name *</Text>
            <TextInput
              style={[
                styles.input,
               {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: errors.name ? colors.error : (focusedField === 'name' ? colors.primary : colors.surfaceBorder),
                  borderWidth: (focusedField === 'name' || errors.name) ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
             value={name}
              onChangeText={(text) => {
               setName(text);
                validateField('name', text);
              }}
              onFocus={() => setFocusedField('name')}
              onBlur={() => setFocusedField(null)}
              placeholder="Enter your full name"
              placeholderTextColor={colors.textMuted}
            />
            {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, {  color: colors.textSecondary }]}>Email Address</Text>
            <TextInput
              style={[styles.input, styles.disabledInput, {  backgroundColor: colors.surfaceLight, color: colors.textMuted, borderColor: colors.surfaceBorder }]}
             value={email}
              editable={false}
              placeholder="Email cannot be changed"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={[styles.hint, { color: colors.textMuted }]}>Registered medical identification email</Text>
          </View>

         <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Phone Number</Text>
            <TextInput
              style={[
               styles.input,
                {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: errors.phone ? colors.error : (focusedField === 'phone' ? colors.primary : colors.surfaceBorder),
                 borderWidth: (focusedField === 'phone' || errors.phone) ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
              value={phone}
              onChangeText={(text) => {
                setPhone(text);
                validateField('phone', text)
              }}
              onFocus={() => setFocusedField('phone')}
              onBlur={() => setFocusedField(null)}
              placeholder="+91 XXXXX XXXXX"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
            />
            {errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}
          </View>

          {renderPicker('Blood Group', bloodType, bloodTypes, setBloodType)}
          {renderPicker('Gender Identity', gender, genders, setGender)}

          <View style={styles.inputGroup}>
           <Text style={[styles.label, {  color: colors.textSecondary }]}>Date of Birth</Text>
            <TextInput
              style={[
               styles.input,
                {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: errors.dateOfBirth ? colors.error : (focusedField === 'dateOfBirth' ? colors.primary : colors.surfaceBorder),
                 borderWidth: (focusedField === 'dateOfBirth' || errors.dateOfBirth) ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
              value={dateOfBirth}
              onChangeText={(text) => {
                setDateOfBirth(text);
                validateField('dateOfBirth', text)
              }}
              onFocus={() => setFocusedField('dateOfBirth')}
              onBlur={() => setFocusedField(null)}
              placeholder="DD/MM/YYYY"
              placeholderTextColor={colors.textMuted}
            />
            {errors.dateOfBirth ? (
              <Text style={styles.errorText}>{errors.dateOfBirth}</Text>
            ) : (
              <Text style={[styles.hint, { color: colors.textMuted }]}>Use 10-character date format</Text>
            )}
          </View>

         <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Residential Address</Text>
            <TextInput
              style={[
                styles.input,
               styles.textArea,
                {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: focusedField === 'address' ? colors.primary : colors.surfaceBorder,
                  borderWidth: focusedField === 'address' ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
              value={address}
              onChangeText={setAddress}
              onFocus={() => setFocusedField('address')}
              onBlur={() => setFocusedField(null)}
              placeholder="Enter your street name and house address"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={3}
            />
          </View>

         <View style={styles.inputGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>Emergency Contact Number</Text>
            <TextInput
              style={[
               styles.input,
                {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: errors.emergencyContact ? colors.error : (focusedField === 'emergencyContact' ? colors.primary : colors.surfaceBorder),
                  borderWidth: (focusedField === 'emergencyContact' || errors.emergencyContact) ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
              value={emergencyContact}
              onChangeText={(text) => {
                setEmergencyContact(text);
                validateField('emergencyContact', text);
              }}
              onFocus={() => setFocusedField('emergencyContact')}
              onBlur={() => setFocusedField(null)}
              placeholder="Primary caregiver or relative contact"
              placeholderTextColor={colors.textMuted}
              keyboardType="phone-pad"
            />
            {errors.emergencyContact ? <Text style={styles.errorText}>{errors.emergencyContact}</Text> : null}
          </View>

          <View style={styles.inputGroup}>
            <Text style={[styles.label, {  color: colors.textSecondary }]}>Chronic / Medical Allergies</Text>
            <TextInput
              style={[
               styles.input,
                styles.textArea,
                {
                  backgroundColor: colors.surfaceLight,
                  color: colors.textPrimary,
                  borderColor: focusedField === 'allergies' ? colors.primary : colors.surfaceBorder,
                  borderWidth: focusedField === 'allergies' ? 1.5 : (isDarkMode ? 1 : 0),
                }
              ]}
              value={allergies}
              onChangeText={setAllergies}
              onFocus={() => setFocusedField('allergies')}
             onBlur={() => setFocusedField(null)}
              placeholder="List pharmaceutical or food sensitivity (e.g. Paracetamol, Latex)"
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={2}
            />
          </View>
       </Card>
      </ScrollView>}


      <Modal
        visible={isCropModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setIsCropModalVisible(false)}
      >
        <View style={styles.cropModalOverlay}>
          <View style={[styles.cropCardContainer, {  backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF' }]}>

            <View style={styles.cropHeader}>
              <Text style={[styles.cropTitle, {  color: colors.textPrimary }]}>Adjust Profile Photo</Text>
              <TouchableOpacity onPress={() => setIsCropModalVisible(false)}>
                <Icon name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.cropWindowArea}>
              <View style={[styles.cropWindowCircle, { borderColor: colors.primary }]}>
                {selectedPhotoAsset && (
                  <Image
                    source={{ uri: selectedPhotoAsset.uri }}
                   style={[
                      styles.cropImage,
                      {
                        transform: [
                          {  scale: zoomScale },
                          {  translateX: offsetX },
                          {  translateY: offsetY },
                        ],
                      },
                    ]}
                  />
                )}
              </View>

              <View style={styles.cropOverlayGrid} pointerEvents="none" />
            </View>

            <Text style={[styles.cropInstructions, {  color: colors.textMuted }]}>
              Position the photo in the frame. Scale and align before saving.
            </Text>

            <View style={styles.controlsContainer}>

              <View style={styles.controlRow}>
                <Icon name="image-outline" size={18} color={colors.textMuted} />
                <Text style={[styles.controlLabel, {  color: colors.textSecondary }]}>Zoom Scale: {zoomScale.toFixed(1)}x</Text>
               <View style={styles.controlActions}>
                  <TouchableOpacity
                    onPress={() => setZoomScale(prev => Math.max(1.0, prev - 0.15))}
                    style={[styles.controlBtn, { backgroundColor: colors.surfaceLight }]}
                  >
                    <Icon name="remove" size={18} color={colors.textPrimary} />
                 </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setZoomScale(prev => Math.min(3.0, prev + 0.15))}
                    style={[styles.controlBtn, {  backgroundColor: colors.surfaceLight }]}
                  >
                    <Icon name="add" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.controlRow}>
                <Icon name="swap-horizontal-outline" size={18} color={colors.textMuted} />
               <Text style={[styles.controlLabel, {  color: colors.textSecondary }]}>Horizontal Align</Text>
                <View style={styles.controlActions}>
                  <TouchableOpacity
                    onPress={() => setOffsetX(prev => prev - 15)}
                    style={[styles.controlBtn, { backgroundColor: colors.surfaceLight }]}
                 >
                    <Icon name="arrow-back" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setOffsetX(prev => prev + 15)}
                    style={[styles.controlBtn, {  backgroundColor: colors.surfaceLight }]}
                  >
                   <Icon name="arrow-forward" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={styles.controlRow}>
                <Icon name="swap-vertical-outline" size={18} color={colors.textMuted} />
                <Text style={[styles.controlLabel, { color: colors.textSecondary }]}>Vertical Align</Text>
                <View style={styles.controlActions}>
                  <TouchableOpacity
                    onPress={() => setOffsetY(prev => prev - 15)}
                    style={[styles.controlBtn, {  backgroundColor: colors.surfaceLight }]}
                  >
                    <Icon name="arrow-up" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setOffsetY(prev => prev + 15)}
                    style={[styles.controlBtn, {  backgroundColor: colors.surfaceLight }]}
                  >
                    <Icon name="arrow-down" size={18} color={colors.textPrimary} />
                  </TouchableOpacity>
               </View>
              </View>

            </View>

            <View style={styles.cropActionsRow}>
              <TouchableOpacity
                style={[styles.cropCancelBtn, { borderColor: colors.surfaceBorder }]}
                onPress={() => setIsCropModalVisible(false)}
              >
                <Text style={[styles.cropCancelText, { color: colors.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>

             <TouchableOpacity
                style={[styles.cropApplyBtn, {  backgroundColor: colors.primary }]}
                onPress={applyCropAndUpload}
             >
                <Text style={styles.cropApplyText}>Save & Apply</Text>
              </TouchableOpacity>
            </View>

          </View>
        </View>
      </Modal>
    </View>
  );
};

const makeStyles = (colors, isDarkMode) => StyleSheet.create({
  container: {  flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl + 10,
    paddingBottom: spacing.lg,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.sm,
  },
  headerTitle: { ...typography.headlineMedium, fontWeight: '800' },
  saveBtnFrame: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.lg,
  },
  saveBtn: { ...typography.buttonSmall, fontWeight: '700' },
  content: {  paddingHorizontal: spacing.xl, paddingBottom: 120 },

  avatarSection: { alignItems: 'center', marginBottom: spacing.xxl, marginTop: spacing.md },
  avatarContainer: {
    position: 'relative',
    width: 126,
    height: 126,
    borderRadius: 63,
    borderWidth: 3,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  croppedImageWrapper: {
   width: 120,
    height: 120,
    borderRadius: 60,
    overflow: 'hidden',
    position: 'relative',
  },
  avatarImage: {
    width: 120,
    height: 120,
    borderRadius: 60,
  },
  uploadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  changePhotoBtn: {
   flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.full,
    gap: spacing.xs,
    ...shadows.md,
  },
  changePhotoText: { ...typography.labelMedium, color: '#fff', fontWeight: '700' },

  formCard: { padding: spacing.xl, borderRadius: borderRadius.xxl, ...shadows.sm, borderWidth: 1, borderColor: isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.03)' },
  inputGroup: { marginBottom: spacing.lg },
  label: { ...typography.labelMedium, fontWeight: '700', marginBottom: spacing.sm },
  input: {
    ...typography.bodyLarge,
    fontSize: 14,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    borderRadius: borderRadius.lg,
    borderWidth: isDarkMode ? 1 : 0,
  },
  disabledInput: {  opacity: 0.6 },
  textArea: {  height: 80, textAlignVertical: 'top', paddingTop: spacing.md },
  hint: {  fontSize: 11, marginTop: spacing.xs },
  errorText: { color: colors.error, fontSize: 11, marginTop: spacing.xs, fontWeight: '600' },

  pickerScroll: {  flexDirection: 'row', paddingVertical: 4 },
  pickerOption: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.full,
    marginRight: spacing.sm,
    borderWidth: isDarkMode ? 1 : 0,
  },
  pickerText: { ...typography.labelMedium },

  cropModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  cropCardContainer: {
    width: '100%',
    borderRadius: borderRadius.xxl,
   padding: spacing.xl,
    ...shadows.xl,
  },
  cropHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  cropTitle: { ...typography.headlineSmall, fontWeight: '800' },
  cropWindowArea: {
    height: 250,
    width: '100%',
    backgroundColor: '#0F172A',
    borderRadius: borderRadius.xl,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    position: 'relative',
    marginBottom: spacing.md,
  },
  cropWindowCircle: {
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 2,
    borderStyle: 'dashed',
    overflow: 'hidden',
   justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  cropImage: {
    width: 180,
    height: 180,
  },
  cropOverlayGrid: {
    ...StyleSheet.absoluteFillObject,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.1)',
    margin: 30,
    borderRadius: borderRadius.lg,
  },
  cropInstructions: {
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  controlsContainer: {
    marginBottom: spacing.xl,
  },
  controlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    paddingVertical: spacing.xs,
  },
  controlLabel: {
    flex: 1,
    marginLeft: spacing.md,
    ...typography.labelMedium,
    fontWeight: '700',
  },
  controlActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  controlBtn: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  cropActionsRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  cropCancelBtn: {
    flex: 1,
    paddingVertical: spacing.lg,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    borderWidth: 1,
  },
  cropCancelText: { ...typography.button, fontWeight: '700' },
  cropApplyBtn: {
    flex: 1.5,
    paddingVertical: spacing.lg,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    ...shadows.md,
  },
  cropApplyText: { ...typography.button, color: '#fff', fontWeight: '700' },
});

export default EditProfileScreen;
