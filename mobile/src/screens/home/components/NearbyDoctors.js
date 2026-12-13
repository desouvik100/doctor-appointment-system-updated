import { palette } from '../../../theme/palette';
import { formatDoctorFee } from '../../../utils/doctorFee';


// NearbyDoctors - last updated by dev team
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { getCurrentLocation } from '../../../services/locationService';
import Animated, {
  FadeInRight,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withTiming,
  cancelAnimation,
  Easing,
} from 'react-native-reanimated';
import { useTheme } from '../../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../../theme/typography';
import { shadows } from '../../../theme/shadows';
import Avatar from '../../../components/common/Avatar';
import { getNearbyDoctors } from '../../../services/api/doctorService';
import {
  filterValidDoctors,
  formatDoctorRating,
  formatDoctorDistance,
} from '../../../utils/doctorValidation';


let SkeletonCard = () => {
  const { colors, isDarkMode } = useTheme();
  const opacityVal = useSharedValue(0.35);

  useEffect(() => {
    opacityVal.value = withRepeat(
      withTiming(0.85, { duration: 800, easing: Easing.inOut(Easing.ease) }),
      -1,
      true
    );
    return () => {
      cancelAnimation(opacityVal);
    };
  }, [opacityVal]);

  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: opacityVal.value,
  }));

  return (
    <Animated.View
      style={[
        styles.card,
        styles.skeletonCard,
        {
          backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
          borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
        },
        shimmerStyle,
      ]}
    >
      <View style={styles.skeletonAvatar} />
      <View style={styles.skeletonLineShort} />
      <View style={styles.skeletonLineLong} />
      <View style={styles.skeletonRow} />
    </Animated.View>
  );
};

const DoctorCard = ({ doc, index }) => {
  const { colors, isDarkMode } = useTheme();
  const navigation = useNavigation();
  const scale = useSharedValue(1);

  const handlePressIn = () => {
    scale.value = withSpring(0.96);
  };

  const handlePressOut = () => {
    scale.value = withSpring(1)
  }

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const ratingInfo = formatDoctorRating(doc);
  const distanceLabel = formatDoctorDistance(doc);

  return (
    <Animated.View entering={FadeInRight.delay(index * 120)}>
      <Animated.View style={[animatedStyle]}>
      <TouchableOpacity
        activeOpacity={0.9}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={() => navigation.navigate('DoctorProfile', { doctor: doc, doctorId: doc._id || doc.id })}
        style={[
          styles.card,
          {
            backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
           ...shadows.sm,
          },
        ]}
     >
        <View style={styles.cardHeader}>
         <Avatar name={doc.name} size="medium" imageUrl={doc.photo || doc.profilePhoto} />
          <View style={styles.ratingBadge}>
            <Text style={styles.starText}>⭐</Text>
            <Text style={[styles.ratingText, { color: colors.textPrimary }]}>{ratingInfo.display}</Text>
          </View>
        </View>

        <View style={styles.infoContent}>
         <Text style={[styles.docName, { color: colors.textPrimary }]} numberOfLines={1}>
            {doc.name}
          </Text>
          <Text style={[styles.docSpec, { color: colors.textMuted }]} numberOfLines={1}>
            {doc.specialty || doc.specialization || 'Specialty unavailable'}
          </Text>

          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: colors.textMuted }]}>📍 {distanceLabel || 'Distance N/A'}</Text>
            <Text style={[styles.detailLabel, { color: colors.textMuted }]}>💵 {formatDoctorFee(doc)}</Text>
          </View>

          <View style={[styles.slotBadge, { backgroundColor: colors.primary + '12' }]}>
            <Text style={[styles.slotText, { color: colors.primary }]} numberOfLines={1}>
              🕒 {doc.nextSlot || 'Check availability'}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
};

const NearbyDoctors = () => {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [loading, setLoading] = useState(true);
  const [doctors, setDoctors] = useState([]);
  const [errorState, setErrorState] = useState(null); // 'permission_denied' | 'network' | null
  const seqRef = useRef(0);

  const fetchNearby = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorState(null);

    try {
      const pos = await getCurrentLocation({ timeout: 15000, maximumAge: 10000 });
      if (seq !== seqRef.current) return;
      const res = await getNearbyDoctors(pos.coords.latitude, pos.coords.longitude, 15);
      if (seq !== seqRef.current) return;
      const list = filterValidDoctors(res?.doctors || res?.data || res || []);
      setDoctors(list);
    } catch (err) {
      if (seq !== seqRef.current) return;
      setDoctors([]);
      if (err?.code === 1) {
        setErrorState('permission_denied');
      } else {
        setErrorState('network');
      }
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchNearby();
  }, [fetchNearby]);

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeader}>
        <View>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Doctors Nearby</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>Available clinics in your vicinity</Text>
        </View>
        <TouchableOpacity onPress={fetchNearby} activeOpacity={0.7}>
          <Text style={[styles.refreshText, { color: colors.primary }]}>Reload</Text>
        </TouchableOpacity>
      </View>

      {loading ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalScroll}>
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </ScrollView>
      ) : errorState === 'permission_denied' ? (
        <View style={[styles.emptyState, { backgroundColor: colors.surfaceLight }]}>
          <Text style={styles.emptyIcon}>📍</Text>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Location Access Needed</Text>
          <Text style={[styles.emptySub, { color: colors.textMuted, textAlign: 'center' }]}>
            Enable location permission to discover clinics near you, or search by city.
          </Text>
          <View style={styles.emptyActionsRow}>
            <TouchableOpacity
              style={[styles.emptyActionBtn, { backgroundColor: colors.primary }]}
              onPress={() => Linking.openSettings().catch(() => {})}
            >
              <Text style={styles.emptyActionBtnText}>Open Settings</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.emptySecondaryBtn, { borderColor: colors.primary }]}
              onPress={() => navigation.navigate('DoctorSearch')}
            >
              <Text style={[styles.emptySecondaryText, { color: colors.primary }]}>Search Doctors</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : errorState === 'network' ? (
        <View style={[styles.emptyState, { backgroundColor: colors.surfaceLight }]}>
          <Text style={styles.emptyIcon}>⚠️</Text>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Unable to Load Nearby Doctors</Text>
          <Text style={[styles.emptySub, { color: colors.textMuted, textAlign: 'center' }]}>
            Check your GPS or network connection and try again.
          </Text>
          <TouchableOpacity
            style={[styles.emptyActionBtn, { backgroundColor: colors.primary, marginTop: spacing.sm }]}
            onPress={fetchNearby}
          >
            <Text style={styles.emptyActionBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : doctors.length === 0 ? (
        <View style={[styles.emptyState, { backgroundColor: colors.surfaceLight }]}>
          <Text style={styles.emptyIcon}>📍</Text>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No Doctors Nearby</Text>
          <Text style={[styles.emptySub, { color: colors.textMuted }]}>No clinics found nearby right now</Text>
          <TouchableOpacity
            style={[styles.emptySecondaryBtn, { borderColor: colors.primary, marginTop: spacing.sm }]}
            onPress={() => navigation.navigate('DoctorSearch')}
          >
            <Text style={[styles.emptySecondaryText, { color: colors.primary }]}>Find a Doctor</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalScroll}>
          {doctors.map((doc, idx) => (
            <DoctorCard key={doc._id || doc.id} doc={doc} index={idx} />
          ))}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.headlineSmall,
    fontSize: 16,
    fontWeight: '800',
  },
  sectionSubtitle: {
    ...typography.labelSmall,
    fontSize: 11,
    marginTop: 2,
  },
  refreshText: {
    ...typography.labelMedium,
    fontWeight: '700',
  },
  horizontalScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.md,
  },
  card: {
    width: 155,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    padding: spacing.md,
    height: 185,
    justifyContent: 'space-between',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.03)',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: borderRadius.xs,
    gap: 2,
  },
  starText: {
   fontSize: 9,
  },
  ratingText: {
    ...typography.labelSmall,
    fontSize: 9,
    fontWeight: '800',
  },
  infoContent: {
    marginTop: spacing.xs,
    gap: 3,
  },
  docName: {
    ...typography.bodyMedium,
   fontWeight: '700',
    fontSize: 12.5,
  },
  docSpec: {
    ...typography.labelSmall,
    fontSize: 9.5,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  detailLabel: {
    fontSize: 8.5,
    fontWeight: '600',
  },
  slotBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.xs,
    marginTop: spacing.sm,
  },
  slotText: {
    fontSize: 8.5,
    fontWeight: '800',
   textAlign: 'center',
  },

  skeletonCard: {
    borderWidth: 0,
    opacity: 0.5,
  },
  skeletonAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  skeletonLineShort: {
    width: '60%',
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    marginTop: spacing.sm,
  },
  skeletonLineLong: {
    width: '90%',
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    marginTop: 4,
  },
  skeletonRow: {
    width: '100%',
    height: 18,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
    marginTop: spacing.md,
  },

  emptyState: {
    padding: spacing.xl,
    borderRadius: borderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcon: {
   fontSize: 24,
    marginBottom: spacing.xs,
  },
  emptyTitle: {
    ...typography.bodyMedium,
    fontWeight: '700',
  },
  emptySub: {
    ...typography.labelSmall,
    marginTop: 2,
  },
  emptyActionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  emptyActionBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: borderRadius.md,
  },
  emptyActionBtnText: {
    ...typography.labelSmall,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  emptySecondaryBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: borderRadius.md,
    borderWidth: 1,
  },
  emptySecondaryText: {
    ...typography.labelSmall,
    fontWeight: '700',
  },
});

export default React.memo(NearbyDoctors);
