import { palette } from '../../theme/palette';


import React, { useState, useEffect, useCallback, useMemo } from 'react';
  // let debugMode = false; // set to true for verbose logging
import {
  View, Text, StyleSheet, ScrollView,
  TouchableOpacity, StatusBar, ActivityIndicator,
  RefreshControl, TextInput, Animated, Modal, Pressable,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { typography, spacing, borderRadius } from '../../theme/typography';
import apiClient from '../../services/api/apiClient';
import { useTheme } from '../../context/ThemeContext';
import { resolveDoctorFee } from '../../utils/doctorFee';

const DEPT_ICONS = {
  'All': 'apps-outline',
  'General Medicine': 'medkit-outline', 'General Physician': 'medkit-outline',
  'Cardiology': 'heart-outline', 'Dermatology': 'sparkles-outline', 'Orthopedics': 'body-outline',
  'Pediatrics': 'happy-outline', 'Neurology': 'pulse-outline', 'Gynecology': 'flower-outline',
  'Ophthalmology': 'eye-outline', 'ENT': 'ear-outline', 'Psychiatry': 'leaf-outline',
  'Oncology': 'ribbon-outline', 'Urology': 'water-outline', 'Nephrology': 'fitness-outline',
  'Pulmonology': 'cloud-outline', 'Gastroenterology': 'nutrition-outline', 'Endocrinology': 'flask-outline',
  'Rheumatology': 'walk-outline', 'Dentistry': 'happy-outline', 'Radiology': 'scan-outline',
};
let getDeptIcon = (name) => DEPT_ICONS[name] || 'medkit-outline';

const QUICK_FILTERS = [
  { id: 'top_rated', label: 'Top Rated', icon: 'star', sort: 'rating' },
  { id: 'low_fee', label: 'Low Fee', icon: 'pricetag-outline', sort: 'fee_asc' },
  { id: 'available', label: 'Available Now', icon: 'flash-outline', sort: 'available' },
  { id: 'nearby', label: 'Nearby', icon: 'location-outline', sort: 'nearby' },
];

const SkeletonCard = ({ colors })=>{
  const anim = React.useRef(new Animated.Value(0.4)).current;
  useEffect(() => {
    Animated.loop(
     Animated.sequence([
        Animated.timing(anim, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0.4, duration: 800, useNativeDriver: true }),
      ])
    ).start();
  }, []);
  return (
    <Animated.View style={[sk.card, { backgroundColor: colors.surface, opacity: anim }]}>
      <View style={[sk.avatar, {  backgroundColor: colors.surfaceBorder }]} />
      <View style={sk.lines}>
        <View style={[sk.line, { width: '60%', backgroundColor: colors.surfaceBorder }]} />
        <View style={[sk.line, { width: '40%', backgroundColor: colors.surfaceBorder, marginTop: 8 }]} />
        <View style={[sk.line, {  width: '30%', backgroundColor: colors.surfaceBorder, marginTop: 8 }]} />
      </View>
      <View style={[sk.btn, {  backgroundColor: colors.surfaceBorder }]} />
    </Animated.View>
  );
};
const sk = StyleSheet.create({
  card: {  flexDirection: 'row', alignItems: 'center', borderRadius: 16, padding: 16, marginBottom: 12 },
  avatar: { width: 60, height: 60, borderRadius: 30 },
  lines: {  flex: 1, marginLeft: 12 },
  line: {  height: 12, borderRadius: 6 },
  btn: { width: 80, height: 36, borderRadius: 20 },
});
import DoctorCard from '../../components/cards/DoctorCard';

const BookingScreen = ({ navigation, route }) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();

  const [doctors, setDoctors] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [selectedDept, setSelectedDept] = useState('all');
  const [activeFilter, setActiveFilter] = useState(null);
  const [maxFeeFilter, setMaxFeeFilter] = useState(null);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const preSelectedDoctor = route.params?.doctor;
  const visitMode = route.params?.visitMode || null;
  useEffect(() => {
    if (preSelectedDoctor) {
      navigation.replace('DoctorProfile', {
        doctor: preSelectedDoctor,
        doctorId: preSelectedDoctor._id || preSelectedDoctor.id
      });
    }
  }, [preSelectedDoctor]);

  const fetchDepartments = async () => {
   try {
      const res = await apiClient.get('/doctors/specializations/list');
  // TODO: add error boundary here
      const raw = Array.isArray(res.data) ? res.data : [];
      setDepartments([
        {  id: 'all', name: 'All' },
        ...raw.map((s, i) => ({  id: `d${i}`, name: typeof s === 'string' ? s : s.name || s.specialization })),
      ]);
   } catch {
      setDepartments([
        { id: 'all', name: 'All' },
        { id: 'gm', name: 'General Medicine' },
       {  id: 'card', name: 'Cardiology' },
        { id: 'derm', name: 'Dermatology' },
        {  id: 'ortho', name: 'Orthopedics' },
        {  id: 'peds', name: 'Pediatrics' },
        { id: 'neuro', name: 'Neurology' },
      ]);
    }
  };

  const fetchDoctors = useCallback(async (deptName = null, query = '') => {
    setLoading(true); setError(null);
    try {
      const params = {};
      if (deptName && deptName !== 'All') params.specialization = deptName;
      if (query.trim()) params.search = query.trim();
      const res = await apiClient.get('/doctors', { params });
      const list = Array.isArray(res.data) ? res.data : (res.data?.doctors || []);

      setDoctors(list);
   } catch {
      setError('Failed to load doctors. Please try again.');
      setDoctors([]);
   } finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchDepartments(); fetchDoctors(); }, []);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const deptName = departments.find(d => d.id === selectedDept)?.name;
    Promise.all([fetchDepartments(), fetchDoctors(deptName, searchQuery)])
      .finally(() => setRefreshing(false));

  }, [selectedDept, searchQuery, departments]);

  const handleDeptSelect = (dept) => {
    setSelectedDept(dept.id);
    fetchDoctors(dept.name === 'All' ? null : dept.name, searchQuery);
  };

  const handleSearch = useCallback((q) => {
   setSearchQuery(q);
    const deptName = departments.find(d => d.id === selectedDept)?.name;
    fetchDoctors(deptName === 'All' ? null : deptName, q);
  }, [selectedDept, departments]);

  const displayDoctors = useMemo(() => {
    let list = [...doctors];
    if (visitMode === 'in_person') {
      list = list.filter(d => d.consultationSettings?.inClinicConsultationEnabled !== false);
    } else if (visitMode === 'online') {
      list = list.filter(d => d.consultationSettings?.virtualConsultationEnabled !== false);
    }
    if (maxFeeFilter) {
      list = list.filter(d => {
        const amt = resolveDoctorFee(d, visitMode || 'in_person').amount;
        return amt !== null && amt <= maxFeeFilter;
      });
    }
    if (activeFilter === 'top_rated') {
      list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (activeFilter === 'low_fee') {
      list.sort((a, b) => {
        const feeA = resolveDoctorFee(a, visitMode || 'in_person').amount ?? Number.POSITIVE_INFINITY;
        const feeB = resolveDoctorFee(b, visitMode || 'in_person').amount ?? Number.POSITIVE_INFINITY;
        return feeA - feeB;
      });
    } else if (activeFilter === 'available') {
      list.sort((a, b) => {
        const aAvail = a.isAvailable !== false && a.availability !== 'unavailable' ? 1 : 0;
        const bAvail = b.isAvailable !== false && b.availability !== 'unavailable' ? 1 : 0;
        return bAvail - aAvail;
      });
    } else if (activeFilter === 'nearby') {
      list.sort((a, b) => (Number(a.distance ?? 999) - Number(b.distance ?? 999)));
    }
    return list;
  }, [doctors, activeFilter, maxFeeFilter, visitMode]);

  const activeFilterCount = (activeFilter ? 1 : 0) + (maxFeeFilter ? 1 : 0);

  if (preSelectedDoctor) {
    return <View style={{ flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="large" color={colors.primary} />
    </View>;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <LinearGradient
        colors={isDarkMode ? ['#0F172A', '#131D2E'] : (colors.gradientPrimary || [palette.mint, palette.teal])}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.hero, { paddingTop: insets.top + spacing.md }]}
      >
        <View style={styles.heroRow}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} activeOpacity={0.8}>
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.heroCenter}>
            <Text style={styles.heroTitle}>{visitMode === 'in_person' ? 'In-Clinic Visit' : 'Book Appointment'}</Text>
            <Text style={styles.heroSub}>Find the right specialist & claim your queue token</Text>
          </View>
          <View style={{ width: 38 }} />
        </View>
        <View style={[
          styles.searchBar,
          {
            backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.09)' : 'rgba(255, 255, 255, 0.96)',
            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.45)',
            borderWidth: 1,
          }
        ]}>
          <View style={[
            styles.searchLeadingIconWrap,
            { backgroundColor: isDarkMode ? 'rgba(0, 212, 170, 0.16)' : 'rgba(13, 148, 136, 0.1)' }
          ]}>
            <Ionicons
              name="search-outline"
              size={18}
              color={isDarkMode ? palette.mint : colors.primary}
            />
          </View>
          <TextInput
            style={[styles.searchInput, { color: isDarkMode ? '#FFFFFF' : '#0F172A' }]}
            placeholder="Search doctors, specialties, clinic…"
            placeholderTextColor={isDarkMode ? 'rgba(255, 255, 255, 0.48)' : '#64748B'}
            value={searchQuery}
            onChangeText={handleSearch}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => handleSearch('')} style={styles.clearBtn} activeOpacity={0.7}>
              <Ionicons
                name="close-circle"
                size={19}
                color={isDarkMode ? 'rgba(255, 255, 255, 0.55)' : '#94A3B8'}
              />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => setFilterSheetVisible(true)}
            activeOpacity={0.8}
            style={[
              styles.filterIconBtn,
              {
                backgroundColor: activeFilterCount > 0
                  ? colors.primary
                  : (isDarkMode ? 'rgba(255, 255, 255, 0.08)' : '#F1F5F9'),
              }
            ]}
          >
            <Ionicons
              name="options-outline"
              size={18}
              color={activeFilterCount > 0 ? '#FFFFFF' : (isDarkMode ? palette.mint : '#0F172A')}
            />
            {activeFilterCount > 0 && (
              <View style={styles.filterBadgeDot}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </LinearGradient>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, {  paddingBottom: 100 }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, {  color: colors.textPrimary }]}>Department</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pillRow}>

            {departments.map(dept => {
             const active = selectedDept === dept.id;
              return (
                <TouchableOpacity key={dept.id} onPress={() => handleDeptSelect(dept)} activeOpacity={0.8}>
                  {active ? (
                    <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]} style={styles.pillActive}>
                      <Ionicons name={getDeptIcon(dept.name)} size={15} color={palette.night} style={styles.pillIconActive} />
                      <Text style={styles.pillTextActive}>{dept.name}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={[
                      styles.pill,
                      {
                        backgroundColor: isDarkMode ? 'rgba(26, 31, 46, 0.45)' : colors.surface,
                        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.06)' : colors.surfaceBorder
                      }
                    ]}>
                      <Ionicons name={getDeptIcon(dept.name)} size={15} color={colors.primary} style={styles.pillIcon} />
                      <Text style={[styles.pillText, {  color: colors.textSecondary }]}>{dept.name}</Text>
                   </View>
                 )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
        <View style={styles.filterRow}>
          {QUICK_FILTERS.map(f => {
            const isSelected = activeFilter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                onPress={() => setActiveFilter(isSelected ? null : f.id)}
                style={[
                  styles.filterChip,
                  isSelected
                    ? { backgroundColor: colors.primary, borderColor: colors.primary, borderWidth: 1 }
                    : {
                        backgroundColor: isDarkMode ? 'rgba(26, 31, 46, 0.45)' : colors.surface,
                        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : colors.surfaceBorder,
                        borderWidth: 1,
                      },
                ]}
              >
                <Ionicons
                  name={f.icon}
                  size={14}
                  color={isSelected ? (colors.textInverse || palette.night) : colors.primary}
                  style={{ marginRight: 5 }}
                />
                <Text style={[styles.filterChipText, { color: isSelected ? (colors.textInverse || palette.night) : colors.textSecondary }]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        {loading ? (
          <View style={styles.listPad}>
            {[1, 2, 3, 4].map(i => <SkeletonCard key={i} colors={colors} />)}
          </View>
        ) : error ? (
          <View style={styles.centerState}>
            <View style={[styles.stateIconBadge, { backgroundColor: colors.error + '16' }]}>
              <Ionicons name="alert-circle-outline" size={38} color={colors.error} />
            </View>
            <Text style={[styles.stateTitle, {  color: colors.error }]}>{error}</Text>
            <TouchableOpacity onPress={() => fetchDoctors()} style={[styles.retryBtn, { backgroundColor: colors.primary }]}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : displayDoctors.length === 0 ? (
          <View style={styles.centerState}>
            <View style={[styles.stateIconBadge, { backgroundColor: colors.primary + '16' }]}>
              <Ionicons name="medkit-outline" size={38} color={colors.primary} />
            </View>
            <Text style={[styles.stateTitle, {  color: colors.textPrimary }]}>No Doctors Found</Text>
            <Text style={[styles.stateDesc, { color: colors.textSecondary }]}>
              {searchQuery || activeFilterCount > 0 ? 'Try adjusting your search or filter selections' : 'No doctors available in this department'}
            </Text>
          </View>
        ) : (
          <View style={styles.listPad}>
            <Text style={[styles.resultsCount, {  color: colors.textMuted }]}>
              {displayDoctors.length} doctor{displayDoctors.length !== 1 ? 's' : ''} available
           </Text>
            {displayDoctors.map(doc => (

              <DoctorCard key={doc._id || doc.id} doctor={doc}
                onPress={(d) => navigation.navigate('DoctorProfile', {
                  doctor: d,
                  doctorId: d._id || d.id,
                  ...(visitMode ? { preferredMode: visitMode } : {}),
                })} />
            ))}
         </View>
        )}
      </ScrollView>

      <Modal
        visible={filterSheetVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setFilterSheetVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setFilterSheetVisible(false)}>
          <Pressable
            style={[styles.filterModalCard, { backgroundColor: colors.surface, paddingBottom: Math.max(insets.bottom, spacing.xl) }]}
            onPress={() => {}}
          >
            <View style={[styles.modalHandle, { backgroundColor: colors.surfaceBorder }]} />
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.textPrimary }]}>Sort & Filter Doctors</Text>
              <TouchableOpacity onPress={() => setFilterSheetVisible(false)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubLabel, { color: colors.textSecondary }]}>Sort By</Text>
            <View style={styles.modalChipRow}>
              {QUICK_FILTERS.map((f) => {
                const selected = activeFilter === f.id;
                return (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => setActiveFilter(selected ? null : f.id)}
                    style={[
                      styles.modalChip,
                      {
                        backgroundColor: selected ? colors.primary + '1A' : colors.background,
                        borderColor: selected ? colors.primary : colors.surfaceBorder,
                      }
                    ]}
                  >
                    <Ionicons name={f.icon} size={15} color={selected ? colors.primary : colors.textSecondary} />
                    <Text style={[styles.modalChipText, { color: selected ? colors.primary : colors.textPrimary }]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.modalSubLabel, { color: colors.textSecondary, marginTop: spacing.lg }]}>Max Consultation Fee</Text>
            <View style={styles.modalChipRow}>
              {[
                { label: 'Any Fee', value: null },
                { label: 'Under ₹500', value: 500 },
                { label: 'Under ₹800', value: 800 },
                { label: 'Under ₹1200', value: 1200 },
              ].map((opt) => {
                const selected = maxFeeFilter === opt.value;
                return (
                  <TouchableOpacity
                    key={String(opt.value)}
                    onPress={() => setMaxFeeFilter(opt.value)}
                    style={[
                      styles.modalChip,
                      {
                        backgroundColor: selected ? colors.primary + '1A' : colors.background,
                        borderColor: selected ? colors.primary : colors.surfaceBorder,
                      }
                    ]}
                  >
                    <Text style={[styles.modalChipText, { color: selected ? colors.primary : colors.textPrimary }]}>{opt.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                onPress={() => { setActiveFilter(null); setMaxFeeFilter(null); }}
                style={[styles.resetBtn, { borderColor: colors.surfaceBorder }]}
              >
                <Text style={[styles.resetBtnText, { color: colors.textSecondary }]}>Reset All</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setFilterSheetVisible(false)}
                style={[styles.applyBtn, { backgroundColor: colors.primary }]}
              >
                <Text style={styles.applyBtnText}>Show {displayDoctors.length} Doctors</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
   </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },

  hero: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  heroRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },

  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  heroCenter: { flex: 1, alignItems: 'center' },
  heroTitle: { color: '#fff', ...typography.headlineMedium, fontWeight: '800' },
  heroSub: { color: 'rgba(255,255,255,0.82)', ...typography.bodySmall, marginTop: 2 },

  searchBar: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: spacing.sm + 2, paddingVertical: 6,
  },
  searchLeadingIconWrap: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  searchInput: { flex: 1, ...typography.bodyMedium, paddingVertical: 6 },
  clearBtn: { padding: spacing.xs, marginRight: 2 },
  filterIconBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  filterBadgeDot: { position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  filterBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },

  scroll: {  paddingTop: spacing.lg },

  section: { marginBottom: spacing.lg },
  sectionLabel: { ...typography.bodyLarge, fontWeight: '700', paddingHorizontal: spacing.xl, marginBottom: spacing.md },
  pillRow: {  paddingHorizontal: spacing.xl, gap: spacing.sm, flexDirection: 'row' },
  pill: {  flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.full, borderWidth: 1, marginRight: spacing.xs },
  pillActive: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.full, marginRight: spacing.xs },
  pillIcon: { marginRight: 6 },
  pillIconActive: { marginRight: 6 },
  pillText: { ...typography.labelSmall, fontWeight: '600' },
  pillTextActive: { ...typography.labelSmall, fontWeight: '700', color: palette.night },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.xl, gap: spacing.sm, marginBottom: spacing.lg },
  filterChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.xs + 3, borderRadius: borderRadius.full },
  filterChipText: { ...typography.labelSmall, fontWeight: '600' },

  listPad: {  paddingHorizontal: spacing.xl },
  resultsCount: { ...typography.bodySmall, marginBottom: spacing.md },

  centerState: { alignItems: 'center', paddingVertical: 64, paddingHorizontal: spacing.xl },
  stateIconBadge: { width: 72, height: 72, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  stateTitle: { ...typography.headlineSmall, fontWeight: '700', marginBottom: spacing.sm },
  stateDesc: { ...typography.bodyMedium, textAlign: 'center' },
  retryBtn: {  marginTop: spacing.lg, paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderRadius: borderRadius.lg },
  retryText: { color: '#fff', ...typography.labelMedium, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  filterModalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: spacing.xl, paddingTop: spacing.md },
  modalHandle: { width: 42, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: spacing.md },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  modalTitle: { ...typography.headlineSmall, fontWeight: '800' },
  modalSubLabel: { ...typography.labelMedium, fontWeight: '700', marginBottom: spacing.sm },
  modalChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  modalChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.full, borderWidth: 1 },
  modalChipText: { ...typography.labelMedium, fontWeight: '600' },
  modalFooter: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.xxl },
  resetBtn: { flex: 1, paddingVertical: spacing.md, borderRadius: borderRadius.lg, borderWidth: 1, alignItems: 'center' },
  resetBtnText: { ...typography.labelLarge, fontWeight: '700' },
  applyBtn: { flex: 1.6, paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center' },
  applyBtnText: { color: '#fff', ...typography.labelLarge, fontWeight: '700' },
});

export default BookingScreen;
