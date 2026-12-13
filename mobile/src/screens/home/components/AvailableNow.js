import { palette } from '../../../theme/palette';
import { formatDoctorFee } from '../../../utils/doctorFee';


import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import Animated, {
  FadeInRight,
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { useTheme } from '../../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../../theme/typography';
import { shadows } from '../../../theme/shadows';
import Avatar from '../../../components/common/Avatar';
import { searchDoctors } from '../../../services/api/doctorService';
import apiClient from '../../../services/api/apiClient';
import {
  filterValidDoctors,
  isDoctorCurrentlyOnline,
  formatDoctorRating,
  formatDoctorExperience,
} from '../../../utils/doctorValidation';


const OnlineIndicator = ()=>{
  const { colors } = useTheme();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(0.8);

  useEffect(() => {
    scale.value = withRepeat(
      withTiming(1.6, { duration: 1200 }),
      -1,
      false
    );
    opacity.value = withRepeat(
      withTiming(0, { duration: 1200 }),
      -1,
      false
    );
    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [scale, opacity]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }))

  return (
    <View style={styles.indicatorContainer}>
      <Animated.View style={[styles.pulseRing, { backgroundColor: colors.success }, pulseStyle]} />
      <View style={[styles.innerDot, { backgroundColor: colors.success }]} />
    </View>
  );
};

const AvailableDoctorCard = ({ doc, index }) => {
  const { colors, isDarkMode } = useTheme();
  const navigation = useNavigation()
  const scale = useSharedValue(1);

  const handlePressIn = () => {
    scale.value = withSpring(0.96, { damping: 10 });
  };

  const handlePressOut = () => {
    scale.value = withSpring(1);
  };

  const animatedStyle = useAnimatedStyle(() => ({
   transform: [{ scale: scale.value }],
  }));

  const expText = formatDoctorExperience(doc);
  const ratingInfo = formatDoctorRating(doc);

  return (
    <Animated.View entering={FadeInRight.delay(index * 90)}>
      <Animated.View style={[animatedStyle]}>
      <TouchableOpacity
        activeOpacity={0.95}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        onPress={() => {
          const id = doc._id || doc.id || '';
          if (!id) {
            navigation.navigate('DoctorSearch');
            return;
          }
          navigation.navigate('DoctorProfile', { doctor: doc, doctorId: id });
        }}
        style={[
          styles.card,
          {
            backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
            ...shadows.sm,
          },
        ]}
      >

        <View style={styles.topInfoRow}>
          <View style={styles.avatarWrapper}>
            <Avatar name={doc.name} size="large" imageUrl={doc.photo || doc.profilePhoto} />
            <OnlineIndicator />
          </View>
          <View style={styles.badgeColumn}>
            <View style={[styles.onlineBadge, { backgroundColor: colors.success + '15' }]}>
              <Text style={[styles.onlineBadgeText, { color: colors.success }]}>Online Now</Text>
            </View>
            {expText ? <Text style={[styles.expLabel, { color: colors.textMuted }]}>{expText}</Text> : null}
          </View>
        </View>

        <View style={styles.doctorDetails}>
          <Text style={[styles.docName, { color: colors.textPrimary }]} numberOfLines={1}>
            {doc.name}
          </Text>
          <Text style={[styles.docSpec, { color: colors.textMuted }]} numberOfLines={1}>
            {doc.specialty || doc.specialization || 'Specialty unavailable'}
          </Text>
        </View>

        <View style={styles.distanceRatingRow}>
          <Text style={[styles.locationText, { color: colors.textMuted }]}>🕒 {doc.nextSlot || 'Check availability'}</Text>
          <View style={styles.ratingContainer}>
            <Text style={styles.star}>⭐</Text>
            <Text style={[styles.ratingVal, { color: colors.textPrimary }]}>{ratingInfo.display}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={[styles.feeVal, { color: colors.primary }]}>
            {formatDoctorFee(doc)} <Text style={[styles.feeSub, { color: colors.textMuted }]}>/ consult</Text>
          </Text>
          <View style={[styles.bookPill, { backgroundColor: colors.primary }]}>
            <Text style={styles.bookText}>View doctor</Text>
          </View>
        </View>
      </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  );
};

const AvailableNow = () => {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const [availableDocs, setAvailableDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const seqRef = useRef(0);
  const lastFetchedRef = useRef(0);

  const loadAvailableDoctors = useCallback(async ({ force = false } = {}) => {
    const now = Date.now();
    if (!force && now - lastFetchedRef.current < 15000 && lastFetchedRef.current > 0) {
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    setError('');
    try {
      const res = await searchDoctors({ limit: 25 });
      if (seq !== seqRef.current) return;
      const list = filterValidDoctors(res?.doctors || res?.data || res || []);
      let onlineDocs = list.filter((doc) => isDoctorCurrentlyOnline(doc));

      // Verify fresh online presence with backend when candidates exist
      if (onlineDocs.length > 0) {
        try {
          const doctorIds = onlineDocs.slice(0, 15).map((d) => d._id || d.id).join(',');
          const statusRes = await apiClient.get('/doctors/online-status', {
            params: { doctorIds },
          });
          if (seq !== seqRef.current) return;
          const statusMap = statusRes?.data?.status;
          if (statusMap && typeof statusMap === 'object') {
            onlineDocs = onlineDocs.filter((doc) => {
              const id = String(doc._id || doc.id);
              const live = statusMap[id];
              return live ? live.isOnline === true : isDoctorCurrentlyOnline(doc);
            });
          }
        } catch {
          // Keep freshly filtered isOnline records if status probe fails
        }
      }

      lastFetchedRef.current = Date.now();
      setAvailableDocs(onlineDocs.slice(0, 5));
    } catch {
      if (seq !== seqRef.current) return;
      setAvailableDocs([]);
      setError('Unable to check live doctor availability.');
    } finally {
      if (seq === seqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAvailableDoctors();
    }, [loadAvailableDoctors])
  );

  if (loading && availableDocs.length === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Available Now</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>Checking live specialists...</Text>
        </View>
        <View style={[styles.statusBox, { backgroundColor: colors.surfaceLight }]}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Available Now</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>{error}</Text>
        </View>
        <TouchableOpacity
          onPress={() => loadAvailableDoctors({ force: true })}
          style={[styles.retryPill, { backgroundColor: colors.primary + '15' }]}
        >
          <Text style={[styles.retryPillText, { color: colors.primary }]}>Retry availability check</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!availableDocs.length) {
    return (
      <View style={styles.container}>
        <View style={styles.sectionHeaderRow}>
          <View>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Available Now</Text>
            <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>No specialists currently marked online</Text>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('DoctorSearch')}>
            <Text style={[styles.browseLink, { color: colors.primary }]}>Find Doctor</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.sectionHeaderRow}>
        <View>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Available Now</Text>
          <Text style={[styles.sectionSubtitle, { color: colors.textMuted }]}>Consult immediately with active specialists</Text>
        </View>
        <TouchableOpacity onPress={() => loadAvailableDoctors({ force: true })}>
          <Text style={[styles.browseLink, { color: colors.primary }]}>Refresh</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.horizontalScroll}
      >
        {availableDocs.map((doc, index) => (
          <AvailableDoctorCard key={doc._id || doc.id} doc={doc} index={index} />
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    marginBottom: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  browseLink: {
    ...typography.labelMedium,
    fontWeight: '700',
  },
  statusBox: {
    padding: spacing.lg,
    borderRadius: borderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryPill: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.md,
    alignSelf: 'flex-start',
  },
  retryPillText: {
    ...typography.labelMedium,
    fontWeight: '700',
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
  horizontalScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.md,
  },
  card: {
    width: 175,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    padding: spacing.md,
    height: 190,
    justifyContent: 'space-between',
  },
  topInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  avatarWrapper: {
    position: 'relative',
    width: 56,
    height: 56,
  },
  indicatorContainer: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
   justifyContent: 'center',
    alignItems: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  innerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#FFFFFF',
  },
  badgeColumn: {
    alignItems: 'flex-end',
    gap: 4,
  },
  onlineBadge: {
    paddingHorizontal: spacing.sm,
   paddingVertical: 2,
    borderRadius: borderRadius.xs,
  },
  onlineBadgeText: {
    fontSize: 7.5,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  expLabel: {
    fontSize: 8.5,
    fontWeight: '600',
  },
  doctorDetails: {
    marginTop: spacing.xs,
  },
  docName: {
    ...typography.bodyMedium,
    fontWeight: '800',
    fontSize: 13.5,
  },
  docSpec: {
    ...typography.labelSmall,
    fontSize: 10,
    marginTop: 1,
  },
  distanceRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 4,
  },
  locationText: {
    fontSize: 9,
    fontWeight: '600',
  },
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  star: {
    fontSize: 9,
  },
  ratingVal: {
    fontSize: 9,
    fontWeight: '800',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: 'rgba(0, 0, 0, 0.04)',
    paddingTop: spacing.sm,
  },
  feeVal: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  feeSub: {
    fontSize: 8,
   fontWeight: '400',
  },
  bookPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
  },
  bookText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
});

export default React.memo(AvailableNow);
