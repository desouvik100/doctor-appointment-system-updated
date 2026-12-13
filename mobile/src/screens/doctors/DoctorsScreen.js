import { palette } from '../../theme/palette';


import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  TextInput,
  FlatList,
  Dimensions,
  ActivityIndicator,
  RefreshControl,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import shadows from '../../theme/shadows';
import { typography, spacing, borderRadius } from '../../theme/typography';
import DoctorCard from '../../components/cards/DoctorCard';
import Avatar from '../../components/common/Avatar';
import doctorService from '../../services/api/doctorService';
import { formatDoctorFee } from '../../utils/doctorFee';
import {
  filterValidDoctors,
  formatDoctorRating,
  formatDoctorExperience,
  formatDoctorClinic,
} from '../../utils/doctorValidation';
import { useTheme } from '../../context/ThemeContext';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');

const DoctorsScreen = ({ navigation }) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [searchVal, setSearchVal] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('rating');

  useEffect(() => {
    let handler = setTimeout(() => {
      setSearchQuery(searchVal);
    }, 400);
    return () => clearTimeout(handler);
  }, [searchVal]);
  const [selectedSpecialty, setSelectedSpecialty] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const specialties = [
    { id: 'all', label: 'All', icon: 'apps-outline', value: null },
    { id: 'cardio', label: 'Cardiology', icon: 'heart-outline', value: 'Cardiology' },
    { id: 'derma', label: 'Dermatology', icon: 'sparkles-outline', value: 'Dermatology' },
    { id: 'neuro', label: 'Neurology', icon: 'pulse-outline', value: 'Neurology' },
    { id: 'ortho', label: 'Orthopedics', icon: 'body-outline', value: 'Orthopedics' },
    { id: 'pedia', label: 'Pediatrics', icon: 'happy-outline', value: 'Pediatrics' },
    { id: 'general', label: 'General', icon: 'medkit-outline', value: 'General Physician' },
  ];

  const fetchSeqRef = useRef(0);

  const fetchDoctors = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    try {
      setError(null);
      const params = {
        sortBy: sortBy === 'fee' ? 'consultationFee' : 'rating',
        sortOrder: sortBy === 'fee' ? 'asc' : 'desc',
      };

      if (searchQuery.trim()) {
        params.search = searchQuery.trim();
      }

      if (selectedSpecialty) {
        const specialty = specialties.find(s => s.id === selectedSpecialty);
        if (specialty?.value) {
          params.specialization = specialty.value;
        }
      }

      const response = await doctorService.searchDoctors(params);
      if (seq !== fetchSeqRef.current) return;
      const list = filterValidDoctors(response.doctors || response.data || response || []);
      setDoctors(list);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const isNetworkErr = err?.statusCode === 0 || err?.code === 'NETWORK_ERROR' || err?.message?.includes('Network');
      if (isNetworkErr) {
        console.warn('[DoctorsScreen] Network unavailable — showing offline state');
        setError('No internet connection. Please check your network and try again.');
      } else {
        console.warn('Error fetching doctors:', err?.message || err);
        setError('Failed to load doctors. Please try again.');
      }
      setDoctors([]);
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [searchQuery, selectedSpecialty, sortBy]);

  useEffect(() => {
    fetchDoctors();
  }, [fetchDoctors]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchDoctors();
  }, [fetchDoctors]);

  const handleSearch = () => {
    setLoading(true);
    fetchDoctors();
  };

  const renderDoctorItem = useCallback(({ item }) => (
    <DoctorListItem
      item={item}
      colors={colors}
      isDarkMode={isDarkMode}
      onPress={() => navigation.navigate('DoctorProfile', { doctor: item, doctorId: item._id || item.id })}
    />
  ), [navigation, colors, isDarkMode]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
     <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor="transparent" translucent />
     <View style={styles.backgroundContainer}>
        <LinearGradient
          colors={isDarkMode ? [palette.night, palette.nightRaised, palette.nightCard] : [palette.canvas, palette.wash, palette.line]}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.orb1}>
          <LinearGradient
            colors={isDarkMode ? ['rgba(0, 212, 170, 0.12)', 'transparent'] : ['rgba(0, 212, 170, 0.06)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
       <View style={styles.orb2}>
          <LinearGradient
            colors={isDarkMode ? ['rgba(108, 92, 231, 0.1)', 'transparent'] : ['rgba(108, 92, 231, 0.04)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
      </View>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>Find Doctors</Text>
        <TouchableOpacity
          onPress={() => setSortBy(prev => prev === 'rating' ? 'fee' : 'rating')}
          style={[styles.filterBtn, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.85)', borderColor: colors.surfaceBorder }]}
        >
          <Ionicons name="options-outline" size={20} color={colors.primary} />
        </TouchableOpacity>
      </View>
      <View style={styles.searchContainer}>
        <View style={[
          styles.searchBar,
          {
            backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.85)',
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 184, 148, 0.16)',
            borderWidth: 1,
          }

       ]}>
          <Ionicons name="search-outline" size={19} color={colors.primary} style={{ marginRight: spacing.sm }} />
          <TextInput
            style={[styles.searchInput, { color: colors.textPrimary }]}
            placeholder="Search doctors, specialties..."
            placeholderTextColor={isDarkMode ? 'rgba(255, 255, 255, 0.45)' : 'rgba(100, 116, 139, 0.5)'}
            value={searchVal}

            onChangeText={setSearchVal}
           onSubmitEditing={handleSearch}
            returnKeyType="search"
          />
          {searchVal.length > 0 && (
            <TouchableOpacity onPress={() => { setSearchVal(''); setSearchQuery(''); }}>
             <Ionicons name="close-circle" size={18} color={colors.textMuted} />
           </TouchableOpacity>
          )}
       </View>
      </View>
      <View style={styles.specialtiesSection}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.specialtiesList}
        >
          {specialties.map((specialty) => {
            const isActive = selectedSpecialty === specialty.id;
            return (
              <TouchableOpacity
                key={specialty.id}
                style={[
                  styles.specialtyChip,
                  {
                    backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.06)' : 'rgba(255, 255, 255, 0.65)',
                    borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 184, 148, 0.1)',
                  },
                  isActive && styles.specialtyChipActive,
                ]}
                onPress={() => {
                 setSelectedSpecialty(isActive ? null : specialty.id);
                  setLoading(true);

                }}
             >
                {isActive ? (
                  <LinearGradient
                    colors={colors.gradientPrimary || [palette.mint, palette.teal]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.specialtyChipGradient}
                  >
                    <Ionicons name={specialty.icon} size={15} color={colors.textInverse} style={{ marginRight: 6 }} />
                    <Text style={[styles.specialtyLabelActive, { color: colors.textInverse }]}>{specialty.label}</Text>
                  </LinearGradient>
                ) : (
                  <>
                    <Ionicons name={specialty.icon} size={15} color={colors.primary} style={{ marginRight: 6 }} />
                    <Text style={[styles.specialtyLabel, { color: colors.textSecondary }]}>{specialty.label}</Text>
                 </>
                )}
              </TouchableOpacity>
           );
          })}
        </ScrollView>
      </View>
      <View style={styles.resultsHeader}>
       <Text style={[styles.resultsCount, { color: colors.textSecondary }]}>
          {loading ? 'Loading...' : `${doctors.length} doctors found`}
        </Text>
        <TouchableOpacity style={styles.sortBtn} onPress={() => setSortBy(prev => prev === 'rating' ? 'fee' : 'rating')}>
          <Text style={[styles.sortText, { color: colors.primary }]}>
            Sort by: {sortBy === 'fee' ? 'Lowest Fee' : 'Rating'}
          </Text>
          <Ionicons name="chevron-down" size={14} color={colors.primary} style={{ marginLeft: 4 }} />
        </TouchableOpacity>
      </View>
      {loading ? (
       <View style={styles.loadingContainer}>
         <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading doctors...</Text>
        </View>
      ) : (
        <FlatList
         data={doctors}
          renderItem={renderDoctorItem}
         keyExtractor={(item) => item._id || item.id || Math.random().toString()}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          initialNumToRender={5}
          maxToRenderPerBatch={5}
          windowSize={5}
          removeClippedSubviews={Platform.OS === 'android'}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Ionicons name="medkit-outline" size={44} color={colors.primary} style={{ marginBottom: spacing.md }} />
              <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No Doctors Found</Text>
             <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {error || 'Try adjusting your search or filters'}
              </Text>
              <TouchableOpacity style={[styles.retryBtn, { backgroundColor: colors.primary }]} onPress={onRefresh}>
                <Text style={[styles.retryText, { color: colors.textInverse }]}>Retry</Text>
              </TouchableOpacity>
            </View>
          }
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
    </View>
  );
};

const DoctorListItem = React.memo(({ item, colors, isDarkMode, onPress }) => {
  return (
    <TouchableOpacity
      style={[styles.doctorCard, {
        backgroundColor: isDarkMode ? 'rgba(26, 31, 46, 0.45)' : 'rgba(255, 255, 255, 0.7)',
        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 184, 148, 0.08)',

       borderWidth: 1,
        ...shadows.md,
      }]}
      onPress={onPress}
      activeOpacity={0.95}
    >
      <View style={styles.cardTop}>
        <View style={[styles.avatarBorder, { borderColor: colors.primary }]}>
          <Avatar
            imageUrl={item.profilePhoto}
            name={item.name}
            size="large"
          />
        </View>

        <View style={styles.doctorInfo}>
          <Text style={[styles.doctorName, { color: colors.textPrimary }]}>
            {item.name ? `Dr. ${item.name}` : 'Doctor'}
         </Text>
          <Text style={[styles.specialty, { color: colors.primary }]}>
            {item.specialization || item.specialty || 'General Physician'}
          </Text>
          <Text style={[styles.hospital, { color: colors.textSecondary }]}>
            {formatDoctorClinic(item) || 'Clinic info unavailable'}
          </Text>
        </View>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statItem}>
         <Ionicons name="star" size={14} color="#F59E0B" style={{ marginRight: 4 }} />
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{formatDoctorRating(item).display}</Text>
          {formatDoctorRating(item).count > 0 ? (
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>({formatDoctorRating(item).count})</Text>
          ) : null}
        </View>
        <View style={[styles.statDivider, { backgroundColor: colors.divider }]} />
        <View style={styles.statItem}>

          <Ionicons name="ribbon-outline" size={14} color={colors.primary} style={{ marginRight: 4 }} />
          <Text style={[styles.statValue, { color: colors.textPrimary }]}>{formatDoctorExperience(item) || 'Experience N/A'}</Text>
        </View>
      </View>

      <View style={[styles.cardBottom, { borderTopColor: colors.divider }]}>
        <View style={styles.feeSection}>
          <Text style={[styles.feeLabel, { color: colors.textMuted }]}>Consultation Fee</Text>
          <Text style={[styles.feeValue, { color: colors.textPrimary }]}>{formatDoctorFee(item)}</Text>
        </View>

        <View style={styles.slotSection}>
         <View style={[
           styles.availabilityBadge,
            item.isAvailable !== false ? styles.availableNow : styles.availableLater,
          ]}>
            <View style={[
             styles.availabilityDot,
              { backgroundColor: item.isAvailable !== false ? colors.success : colors.warning },
            ]} />
            <Text style={[styles.availabilityText, { color: colors.textSecondary }]}>
             {item.isAvailable !== false ? 'Available' : 'Busy'}
            </Text>
          </View>
          <Text style={[styles.nextSlot, { color: colors.textPrimary }]}>{item.nextAvailable || 'Book Now'}</Text>
        </View>
      </View>


     <View style={styles.bookBtn}>
        <LinearGradient
          colors={colors.gradientPrimary || [palette.mint, palette.teal]}
         start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.bookBtnGradient}
        >
          <Text style={[styles.bookBtnText, { color: colors.textInverse }]}>Book Appointment</Text>
        </LinearGradient>
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backgroundContainer: {
   ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
    zIndex: -1,
  },
  orb1: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    top: -50,
    left: -100,
  },
  orb2: {
    position: 'absolute',
    width: 300,
    height: 300,
    borderRadius: 150,
    top: 250,
   right: -100,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  headerTitle: {
    ...typography.displaySmall,
    fontWeight: '800',
  },
  filterBtn: {
    width: 44,
    height: 44,
   borderRadius: borderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  filterIcon: {
   fontSize: 20,
  },
  searchContainer: {
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.lg,
  },
  searchBar: {
    flexDirection: 'row',
   alignItems: 'center',
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.lg,
  },
  searchIcon: {
    fontSize: 18,
    marginRight: spacing.md,
  },
  searchInput: {
    flex: 1,
    ...typography.bodyLarge,
    paddingVertical: spacing.md,
  },
  clearIcon: {
    fontSize: 16,
    padding: spacing.xs,
  },
  specialtiesSection: {
    marginBottom: spacing.lg,
  },
  specialtiesList: {
    paddingHorizontal: spacing.xl,
    gap: spacing.sm,
  },
  specialtyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.full,
    borderWidth: 1,

    marginRight: spacing.sm,
  },
  specialtyChipActive: {
    borderWidth: 0,
    padding: 0,
    overflow: 'hidden',
  },
  specialtyChipGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
  },
  specialtyIcon: {
    fontSize: 16,
    marginRight: spacing.sm,
  },
  specialtyLabel: {
    ...typography.labelMedium,
  },
  specialtyLabelActive: {
    ...typography.labelMedium,
    fontWeight: '600',
  },
  resultsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
   marginBottom: spacing.lg,
  },
  resultsCount: {
    ...typography.bodyMedium,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sortText: {
    ...typography.labelMedium,
  },
  sortIcon: {
    fontSize: 10,
    marginLeft: spacing.xs,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    ...typography.bodyMedium,
    marginTop: spacing.md,
  },
  listContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: 120,
  },
  doctorCard: {
    marginBottom: spacing.lg,
    padding: spacing.lg,
    borderRadius: borderRadius.xl,
  },
  avatarBorder: {
    borderWidth: 2,
    borderRadius: borderRadius.full,
    padding: 2,
  },
  cardTop: {
    flexDirection: 'row',
    marginBottom: spacing.lg,
  },
  doctorInfo: {
    flex: 1,
    marginLeft: spacing.lg,
  },
  doctorName: {
    ...typography.headlineSmall,
    fontWeight: '700',
    marginBottom: 2,
  },
  specialty: {
    ...typography.bodyMedium,
    fontWeight: '600',
    marginBottom: 2,
  },
  hospital: {
    ...typography.bodySmall,
    marginBottom: spacing.sm,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statIcon: {
    fontSize: 12,
    marginRight: 4,
  },
  statValue: {
    ...typography.labelMedium,
    fontWeight: '600',
  },
  statLabel: {
    ...typography.labelSmall,
   marginLeft: 2,
  },
  statDivider: {
    width: 1,
    height: 12,
    marginHorizontal: spacing.md,
  },
  cardBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
  },
  feeSection: {},
  feeLabel: {
    ...typography.labelSmall,
    marginBottom: 2,
  },
  feeValue: {
    ...typography.headlineMedium,
    fontWeight: '800',
  },
  slotSection: {
    alignItems: 'flex-end',
  },
  availabilityBadge: {
    flexDirection: 'row',
   alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
    marginBottom: 4,
  },
  availableNow: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
  },
  availableLater: {
   backgroundColor: 'rgba(245, 158, 11, 0.15)',
  },
  availabilityDot: {
    width: 6,
    height: 6,
   borderRadius: 3,
    marginRight: spacing.xs,
  },
  availabilityText: {
    ...typography.labelSmall,
  },
  nextSlot: {
    ...typography.bodySmall,
    fontWeight: '500',
  },
  bookBtn: {
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
  },
  bookBtnGradient: {
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  bookBtnText: {
    ...typography.button,
    fontWeight: '700',
  },
  emptyState: {
   flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.huge,
  },
  emptyIcon: {
    fontSize: 64,
   marginBottom: spacing.lg,
  },
  emptyTitle: {
    ...typography.headlineMedium,
    marginBottom: spacing.sm,
  },
  emptyText: {
    ...typography.bodyMedium,
   textAlign: 'center',
    marginBottom: spacing.lg,
  },
  retryBtn: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
  },
  retryText: {
    ...typography.button,
  },
});

export default DoctorsScreen;
