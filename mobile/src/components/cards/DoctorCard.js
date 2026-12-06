import { palette } from '../../theme/palette';
import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import shadows from '../../theme/shadows';
import Avatar from '../common/Avatar';
import { formatDoctorFee } from '../../utils/doctorFee';

const DoctorCard = ({
  doctor,
  onPress,
  onBookPress,
  style,
}) => {
  const { colors, isDarkMode } = useTheme();

  if (!doctor) return null;

  const {
    name,
    specialty,
    specialization,
    hospital,
    clinic,
    clinicId,
    hospitalName,
    clinicName,
    rating,
    reviews,
    reviewCount,
    experience,
    isAvailable,
    available,
    isOnline,
    isVerified,
    approvalStatus,
    nextSlot,
    nextAvailable,
    photo,
    profilePhoto,
    qualification,
  } = doctor;

  const rawName = name || 'Doctor';
  const displayName = rawName.startsWith('Dr.') ? rawName : `Dr. ${rawName}`;
  const displaySpecialty = specialization || specialty || 'General Physician';
  const displayHospital =
    clinicId?.name || clinicName || hospitalName || hospital || clinic || 'Clinic details on profile';
  const clinicCity = clinicId?.city ? `, ${clinicId.city}` : '';
  const hasRating = typeof rating === 'number' && rating > 0;
  const displayReviews = reviewCount || reviews || 0;
  const hasExp = typeof experience === 'number' && experience > 0;
  const displayFee = formatDoctorFee(doctor);
  const isAvailableNow = isOnline || (isAvailable !== false && available !== false);
  const displayPhoto = profilePhoto || photo;
  const displayNextSlot = nextAvailable || nextSlot || (isOnline ? 'Online Now' : 'View Slots');
  const showVerified = isVerified || approvalStatus === 'approved';

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.92}
      style={[
        styles.card,
        {
          backgroundColor: isDarkMode ? '#182032' : '#FFFFFF',
          borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
          borderWidth: 1,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: isDarkMode ? 0.35 : 0.06,
          shadowRadius: 16,
          elevation: isDarkMode ? 4 : 2,
        },
        style,
      ]}
    >
      <View style={styles.cardHeader}>
        <View style={[
          styles.statusPill,
          { backgroundColor: isOnline ? 'rgba(16, 185, 129, 0.14)' : (isAvailableNow ? 'rgba(0, 212, 170, 0.10)' : 'rgba(245, 158, 11, 0.10)') }
        ]}>
          <View style={[
            styles.statusDot,
            { backgroundColor: isAvailableNow ? colors.success : colors.warning }
          ]} />
          <Text style={[
            styles.statusText,
            { color: isAvailableNow ? colors.success : colors.warning }
          ]}>
            {isOnline ? 'Online Now' : (isAvailableNow ? 'Available' : 'Schedule Open')}
          </Text>
        </View>
        {hasRating ? (
          <View style={[styles.ratingChip, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : '#FFFBEB' }]}>
            <Text style={styles.ratingStar}>⭐</Text>
            <Text style={[styles.ratingVal, { color: '#D97706' }]}>
              {Number(rating).toFixed(1)}
            </Text>
            {displayReviews > 0 && (
              <Text style={[styles.reviewsCount, { color: colors.textMuted }]}>
                ({displayReviews})
              </Text>
            )}
          </View>
        ) : (
          <View style={[styles.ratingChip, { backgroundColor: isDarkMode ? 'rgba(108,92,231,0.16)' : 'rgba(108,92,231,0.08)' }]}>
            <Text style={[styles.ratingVal, { color: colors.secondary || '#6C5CE7', fontSize: 11 }]}>
              New Clinician
            </Text>
          </View>
        )}
      </View>

      <View style={styles.mainContent}>
        <View style={styles.avatarContainer}>
          <Avatar
            imageUrl={displayPhoto}
            name={displayName}
            size="large"
            showBorder={false}
            customBorderRadius={14}
          />
          {showVerified && (
            <View style={[styles.verifiedBadge, { backgroundColor: colors.primary }]}>
              <Text style={styles.verifiedCheck}>✓</Text>
            </View>
          )}
        </View>
        <View style={styles.detailsContainer}>
          <Text style={[styles.nameText, { color: colors.textPrimary }]} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={[styles.specialtyText, { color: colors.primary }]} numberOfLines={1}>
            {displaySpecialty}{qualification ? ` · ${qualification}` : ''}
          </Text>
          {hasExp && (
            <View style={styles.experienceRow}>
              <Text style={[styles.experienceText, { color: colors.textSecondary }]}>
                🎓 {experience} yrs experience
              </Text>
            </View>
          )}
          <Text style={[styles.hospitalText, { color: colors.textMuted }]} numberOfLines={1}>
            🏥 {displayHospital}{clinicCity}
          </Text>
        </View>
      </View>
      <View style={[styles.footer, { borderTopColor: isDarkMode ? 'rgba(255, 255, 255, 0.06)' : colors.divider || '#F1F5F9' }]}>
        <View style={styles.feeWrapper}>
          <Text style={[styles.feeLabel, { color: colors.textMuted }]}>Consultation Fee</Text>
          <Text style={[styles.feeText, { color: colors.textPrimary }]}>{displayFee}</Text>
        </View>

        <View style={styles.ctaWrapper}>
          <Text style={[styles.slotText, { color: isAvailableNow ? colors.success : colors.textSecondary }]} numberOfLines={1}>
            🕒 {displayNextSlot}
          </Text>
          <TouchableOpacity
            onPress={(e) => {
              e?.stopPropagation?.();
              onBookPress ? onBookPress(doctor) : (onPress && onPress(doctor));
            }}
            activeOpacity={0.85}
          >
            <LinearGradient
              colors={colors.gradientPrimary || [palette.mint, palette.teal]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.bookBtn}
            >
              <Text style={[styles.bookBtnText, { color: colors.textInverse || '#FFFFFF' }]}>
                Book Slot →
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );

};

const styles = StyleSheet.create({
  card: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
   marginBottom: spacing.md,
  },
  statusPill: {
   flexDirection: 'row',
    alignItems: 'center',
   paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },

  statusText: {
    ...typography.labelSmall,
    fontWeight: '700',
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  ratingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
  },
  ratingStar: {
    fontSize: 10,
   marginRight: 3,
  },
  ratingVal: {
    ...typography.labelSmall,
    fontWeight: '800',
    fontSize: 11,
  },
  reviewsCount: {
    ...typography.labelSmall,
    fontSize: 10,
    marginLeft: 2,
  },
  mainContent: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md + 2,
  },
  avatarContainer: {
    position: 'relative',
    marginRight: spacing.lg,
  },
  verifiedBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 3,
  },
  verifiedCheck: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '900',
    lineHeight: 12,
  },
  detailsContainer: {
    flex: 1,
  },
  nameText: {
    ...typography.headlineSmall,
   fontWeight: '800',
    fontSize: 18,
   lineHeight: 22,
    marginBottom: 3,
  },
  specialtyText: {
    ...typography.bodyMedium,
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 4,
  },
  experienceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  experienceText: {
    ...typography.bodySmall,
    fontWeight: '600',
    fontSize: 12,
  },
  hospitalText: {
    ...typography.bodySmall,
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  feeWrapper: {
    justifyContent: 'center',
  },
  feeLabel: {
    ...typography.labelSmall,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 1,
  },
  feeText: {
    ...typography.headlineMedium,
    fontWeight: '900',
    fontSize: 22,
    lineHeight: 26,
  },
  ctaWrapper: {
    alignItems: 'flex-end',
    gap: 4,
  },
  slotText: {
    ...typography.labelSmall,
    fontSize: 11,
    fontWeight: '700',
  },
  bookBtn: {
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm + 2,
    justifyContent: 'center',
   alignItems: 'center',
  },
  bookBtnText: {
    ...typography.buttonSmall,
    fontWeight: '800',
    fontSize: 13,
    letterSpacing: 0.3,
  },
});

export default React.memo(DoctorCard);
