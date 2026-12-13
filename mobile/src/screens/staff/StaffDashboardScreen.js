import { palette } from '../../theme/palette';


// Based on requirements from ticket #173
import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
  Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { typography, spacing, borderRadius } from '../../theme/typography';
import Avatar from '../../components/common/Avatar';
import { QuickActionsGrid } from '../../components/common';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';
import staffApi from '../../services/api/staffDashboardApi';

const { width } = Dimensions.get('window');

const STAFF_ACTIONS = [
  { id: 'queue', icon: 'clipboard-outline', label: 'Queue', screen: 'StaffQueue', color: palette.coral },
  { id: 'bookAppt', icon: 'calendar-outline', label: 'Book Appt', screen: 'StaffBookAppointment', color: palette.positive },
  { id: 'patients', icon: 'search-outline', label: 'Patients', screen: 'StaffPatients', color: palette.amber },
  { id: 'emr', icon: 'document-text-outline', label: 'EMR', screen: 'StaffEMR', color: palette.iris },
  { id: 'doctors', icon: 'people-outline', label: 'Doctors', screen: 'StaffDoctors', color: palette.mint },
  { id: 'allAppts', icon: 'calendar-outline', label: 'All Appts', screen: 'Appointments', color: palette.info },
];

const StaffDashboardScreen = ({ navigation })=>{
  const { user } = useUser();
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [stats, setStats] = useState({
    todayAppointments: 0,
    checkedIn: 0,
    waiting: 0,
    completed: 0,
  });
  const [recentAppointments, setRecentAppointments] = useState([]);
  const clinicId = user?.clinicId?._id || user?.clinicId || null;

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  };

  const fetchDashboardData = useCallback(async () => {
    if (!clinicId) {
      setError('Clinic assignment is required before viewing clinic appointments.');
      return;
    }
    setError('');
    try {
      const appointmentsData = await staffApi.getTodayClinicAppointments(clinicId);
      const appointments = Array.isArray(appointmentsData) ? appointmentsData : appointmentsData?.appointments || [];
      const checkedIn = appointments.filter(a => a.checkedIn || a.status === 'checked-in' || a.status === 'in_progress').length;
      const completed = appointments.filter(a => a.status === 'completed').length;
      const waiting = appointments.filter(a => ['pending', 'confirmed', 'scheduled'].includes(a.status) && !a.checkedIn).length;

      setStats({ todayAppointments: appointments.length, checkedIn, waiting, completed });
      setRecentAppointments(appointments.slice(0, 5));
    } catch (err) {
      setError(err?.message || 'Unable to load clinic dashboard. Pull down to retry.');
    }
  }, [clinicId]);

  useFocusEffect(
    useCallback(() => {
      fetchDashboardData();
    }, [fetchDashboardData])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchDashboardData();
    setRefreshing(false);
  }, [fetchDashboardData]);

  const StatCard = ({ icon, value, label, color, onPress }) => (
    <TouchableOpacity style={[styles.statCard, { backgroundColor: colors.surface }]} onPress={onPress} activeOpacity={0.7}>
     <View style={[styles.statIconBg, { backgroundColor: color + '20' }]}>
        <Text style={styles.statIcon}>{icon}</Text>
      </View>
      <Text style={[styles.statValue, { color: colors.textPrimary }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + spacing.lg }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
      >
        <View style={styles.header}>
          <View>
            <Text style={[styles.greeting, { color: colors.textSecondary }]}>{getGreeting()} 👩‍💼</Text>
            <Text style={[styles.userName, { color: colors.textPrimary }]}>{user?.name || 'Staff'}</Text>
            <LinearGradient colors={[palette.coral, '#FF8E8E']} style={styles.roleBadge}>
              <Text style={styles.roleBadgeText}>STAFF</Text>
            </LinearGradient>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Profile')}>
            <Avatar name={user?.name || 'Staff'} size="large" showBorder source={user?.profilePhoto ? { uri: user.profilePhoto } : null} />
          </TouchableOpacity>
        </View>
        <View style={styles.statsGrid}>
          <StatCard icon="📅" value={stats.todayAppointments} label="Today" color={palette.coral} onPress={() => navigation.navigate('Appointments')} />
          <StatCard icon="✅" value={stats.checkedIn} label="Checked In" color={palette.positive} onPress={() => navigation.navigate('StaffQueue')} />
          <StatCard icon="⏳" value={stats.waiting} label="Waiting" color={palette.amber} onPress={() => navigation.navigate('StaffQueue')} />
          <StatCard icon="🏁" value={stats.completed} label="Completed" color={palette.iris} onPress={() => navigation.navigate('Appointments')} />
        </View>
        <QuickActionsGrid
          actions={STAFF_ACTIONS}
          variant="grid"
          cols={3}
          showTitle={true}
          showBadge={false}
       />
        <View style={styles.section}>
         <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Current Queue</Text>
          <TouchableOpacity style={[styles.queueCard, { backgroundColor: colors.surface }]} onPress={() => navigation.navigate('StaffQueue')} activeOpacity={0.7}>
            <View style={styles.queueHeader}>
              <Text style={[styles.queueTitle, { color: colors.textPrimary }]}>Waiting Room</Text>
              <View style={[styles.queueBadge, { backgroundColor: '#FF6B6B20' }]}>
                <Text style={[styles.queueBadgeText, { color: palette.coral }]}>{stats.waiting} waiting</Text>
             </View>
            </View>
            <Text style={[styles.queueSubtext, { color: colors.textSecondary }]}>Manage patient queue and check-ins</Text>
            <View style={[styles.queueBtn, { backgroundColor: palette.coral }]}>
              <Text style={styles.queueBtnText}>View Queue →</Text>
            </View>
          </TouchableOpacity>
        </View>
       <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Recent Appointments</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Appointments')}>
              <Text style={[styles.seeAll, { color: colors.primary }]}>See all</Text>
            </TouchableOpacity>
          </View>
          {error ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.emptyIcon}>⚠️</Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary, textAlign: 'center' }]}>{error}</Text>
              {clinicId ? (
                <TouchableOpacity onPress={fetchDashboardData} style={{ marginTop: spacing.sm }}>
                  <Text style={[styles.seeAll, { color: colors.primary }]}>Retry</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : recentAppointments.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
              <Text style={styles.emptyIcon}>📭</Text>
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No appointments today</Text>
            </View>
          ) : (
            recentAppointments.map((apt, index) => (
              <TouchableOpacity key={apt._id || index} style={[styles.appointmentCard, { backgroundColor: colors.surface }]} onPress={() => navigation.navigate('StaffAppointmentDetail', { appointmentId: apt._id })} activeOpacity={0.7}>
                <View style={styles.appointmentTime}>
                  <Text style={[styles.timeText, { color: palette.coral }]}>
                    {apt.time || apt.estimatedArrivalTime || new Date(apt.date || apt.appointmentDate).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
                <View style={styles.appointmentInfo}>
                  <Text style={[styles.patientName, { color: colors.textPrimary }]}>
                    {apt.walkInPatient?.name || apt.userId?.name || apt.user?.name || apt.patient?.name || 'Patient'}
                  </Text>
                  <Text style={[styles.doctorName, { color: colors.textSecondary }]}>
                    Dr. {apt.doctorId?.name || apt.doctor?.name || 'Doctor'}
                  </Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: apt.status === 'completed' ? '#10B98120' : '#F39C1220' }]}>
                  <Text style={[styles.statusText, { color: apt.status === 'completed' ? palette.positive : palette.amber }]}>{apt.status || 'Scheduled'}</Text>
                </View>
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: 100 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: spacing.xxl },
  greeting: { ...typography.bodyLarge },

  userName: { ...typography.headlineLarge, marginTop: spacing.xs },
  roleBadge: { marginTop: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: borderRadius.full, alignSelf: 'flex-start' },
  roleBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700', letterSpacing: 1 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.xxl },
  statCard: { width: (width - spacing.xl * 2 - spacing.md) / 2, padding: spacing.lg, borderRadius: borderRadius.lg },
  statIconBg: { width: 40, height: 40, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.sm },
  statIcon: { fontSize: 20 },
  statValue: { ...typography.displaySmall, marginBottom: spacing.xs },
  statLabel: { ...typography.labelSmall },
  section: { marginBottom: spacing.xxl },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.lg },
  sectionTitle: { ...typography.headlineSmall, marginBottom: spacing.lg },
  seeAll: { ...typography.labelMedium },
  quickActions: { flexDirection: 'row', gap: spacing.md },
  quickAction: { flex: 1, padding: spacing.lg, borderRadius: borderRadius.lg, alignItems: 'center' },
  quickActionIcon: { fontSize: 24, marginBottom: spacing.sm },
  quickActionText: { ...typography.labelSmall, textAlign: 'center' },
  queueCard: { padding: spacing.lg, borderRadius: borderRadius.lg },
  queueHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  queueTitle: { ...typography.bodyLarge, fontWeight: '600' },
  queueBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: borderRadius.full },
  queueBadgeText: { ...typography.labelSmall, fontWeight: '600' },
  queueSubtext: { ...typography.bodySmall, marginBottom: spacing.md },
  queueBtn: { paddingVertical: spacing.md, borderRadius: borderRadius.md, alignItems: 'center' },
  queueBtnText: { color: '#fff', ...typography.labelMedium, fontWeight: '600' },
  emptyCard: { padding: spacing.xxl, borderRadius: borderRadius.lg, alignItems: 'center' },
  emptyIcon: { fontSize: 40, marginBottom: spacing.md },
  emptyText: { ...typography.bodyMedium },
  appointmentCard: { flexDirection: 'row', alignItems: 'center', padding: spacing.lg, borderRadius: borderRadius.lg, marginBottom: spacing.md },
  appointmentTime: { marginRight: spacing.lg },
  timeText: { ...typography.labelLarge, fontWeight: '600' },
  appointmentInfo: { flex: 1 },
  patientName: { ...typography.bodyMedium, fontWeight: '600' },
  doctorName: { ...typography.labelSmall, marginTop: 2 },
  statusBadge: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: borderRadius.full },
  statusText: { ...typography.labelSmall, fontWeight: '600' },
});

export default StaffDashboardScreen;
