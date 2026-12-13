import { Feather } from '@expo/vector-icons';
import { palette } from '../../theme/palette';


// Based on requirements from ticket #202
import React, { useState, useCallback, useEffect, useRef } from 'react';
  // let debugMode = false; // set to true for verbose logging
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
} from 'react-native'
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { shadows } from '../../theme/shadows';
import { formatDoctorFee } from '../../utils/doctorFee';
import Avatar from '../../components/common/Avatar';
import { useUser } from '../../context/UserContext'
import { useTheme } from '../../context/ThemeContext';
import {
  WalletSummary,
  LocationDisplay,
  QuickBookActions,
  AvailableNow,
  SecondaryServices,
  TrendingSpecialties,
  NearbyDoctors,
} from './components';
import { getUpcomingAppointments } from '../../services/api/appointmentService';
import apiClient from '../../services/api/apiClient';
import { getBalance, getLoyaltyPoints } from '../../services/api/walletService';
import { searchDoctors } from '../../services/api/doctorService';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import { devError, isValid } from '../../utils/errorHandler';
import {
  sortQueueCandidates,
  selectActiveClinicQueue,
  resolveHomePrimaryAction,
} from '../../utils/homeQueuePriority';
import { filterValidDoctors } from '../../utils/doctorValidation';

const HomeScreen = ({ navigation })=>{
  const { user, bookingDraft, clearBookingDraft } = useUser();
  const { colors, isDarkMode } = useTheme();
  const { subscribe, isConnected } = useSocket();
  let insets = useSafeAreaInsets();

  const [refreshing, setRefreshing] = useState(false)
  const [recommendedDoctors, setRecommendedDoctors] = useState([]);
  const [loadedSections, setLoadedSections] = useState(1);
  const [dashboardData, setDashboardData] = useState({
    appointments: [],
    walletBalance: null,
    loyaltyPoints: 0,
    activeQueue: null,
  });
  const fetchSeqRef = useRef(0);
  const inFlightDashboardRef = useRef(null);
  const trailingFetchRef = useRef(false);
  const socketRefetchTimerRef = useRef(null);
  const prevConnectedRef = useRef(isConnected);
  const activeUserIdRef = useRef(user?.id || user?._id || null);

  useEffect(() => {
    activeUserIdRef.current = user?.id || user?._id || null;
  }, [user?.id, user?._id]);

  useEffect(() => {
    const frame1 = requestAnimationFrame(() => {
      setLoadedSections(2);
    })
    const frame2 = setTimeout(() => {
      setLoadedSections(3);
    }, 180);
    return () => {
      cancelAnimationFrame(frame1);
      clearTimeout(frame2);
    };
  }, []);

  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 5)  return 'Good night';
    if (h < 12) return 'Good morning'
    if (h < 17) return 'Good afternoon'
    if (h < 21) return 'Good evening';
    return 'Good night';
  };

  const fetchDashboardData = useCallback(async ({ force = false } = {}) => {
    const activeUserId = user?.id || user?._id;
    if (!isValid(activeUserId)) {
      setDashboardData({ appointments: [], walletBalance: null, loyaltyPoints: 0, activeQueue: null });
      setRecommendedDoctors([]);
      setRefreshing(false);
      return;
    }

    if (inFlightDashboardRef.current && inFlightDashboardRef.current.userId === String(activeUserId)) {
      if (force) {
        trailingFetchRef.current = true;
      }
      return inFlightDashboardRef.current.promise;
    }

    const seq = ++fetchSeqRef.current;
    const runPromise = (async () => {
      try {
        const [appointmentsData, balanceData, loyaltyData, doctorsData] = await Promise.all([
          getUpcomingAppointments().catch(() => []),
          getBalance().catch(() => ({ balance: null })),
          getLoyaltyPoints().catch(() => ({ points: 0 })),
          searchDoctors({ limit: 5 }).catch(() => ({ doctors: [] })),
        ]);

        if (seq !== fetchSeqRef.current || String(activeUserIdRef.current || '') !== String(activeUserId)) return;

        const raw = Array.isArray(appointmentsData) ? appointmentsData : (appointmentsData?.data || []);
        const docsRawValue = doctorsData?.doctors || doctorsData?.data || doctorsData;
        const docsRaw = Array.isArray(docsRawValue) ? docsRawValue : [];

        const parsedAppointments = raw.map(app => ({
          id: app._id || app.id,
          userId: app.userId?._id || app.userId,
          doctorName: app.doctor?.name || app.doctorId?.name || 'Unknown Doctor',
          doctorPhoto: app.doctor?.photo || app.doctor?.profilePhoto || app.doctorId?.profilePhoto || null,
          specialty: app.doctor?.specialization || app.doctorId?.specialization || 'General',
          status: app.status,
          queueNumber: app.queueNumber ?? app.tokenNumber ?? null,
          dateTime: app.date || app.appointmentDate,
          consultationType: app.consultationType || null,
          type: app.type || (app.consultationType === 'online' || app.consultationType === 'virtual' ? 'video' : 'clinic'),
        }));

        const queueCandidates = sortQueueCandidates(parsedAppointments, null, { userId: activeUserId });
        const activeTodayApt = queueCandidates[0] || null;

        let liveQueuePayload = null;
        if (activeTodayApt?.id) {
          try {
            const qRes = await apiClient.get(`/appointments/my-queue/${activeTodayApt.id}`, {
              params: { _t: Date.now() },
            });
            if (seq !== fetchSeqRef.current || String(activeUserIdRef.current || '') !== String(activeUserId)) return;
            if (qRes.data?.success && !qRes.data.userCompleted && !['completed', 'cancelled', 'canceled'].includes(String(qRes.data.userStatus || '').toLowerCase())) {
              liveQueuePayload = {
                ...qRes.data,
                appointmentId: activeTodayApt.id,
                status: qRes.data.isYourTurn ? 'active' : 'waiting',
              };
            }
          } catch {
            liveQueuePayload = null;
          }
        }

        if (seq !== fetchSeqRef.current || String(activeUserIdRef.current || '') !== String(activeUserId)) return;

        setDashboardData({
          appointments: parsedAppointments,
          activeQueue: liveQueuePayload,
          walletBalance: balanceData?.balance ?? null,
          loyaltyPoints: loyaltyData?.points ?? 0,
        });

        setRecommendedDoctors(filterValidDoctors(docsRaw));
      } catch (e) { devError('Dashboard fetch error:', e?.message); }
      finally {
        if (inFlightDashboardRef.current?.seq === seq) {
          inFlightDashboardRef.current = null;
        }
        if (seq === fetchSeqRef.current) setRefreshing(false);
        if (trailingFetchRef.current && String(activeUserIdRef.current || '') === String(activeUserId)) {
          trailingFetchRef.current = false;
          fetchDashboardData();
        }
      }
    })();

    inFlightDashboardRef.current = {
      seq,
      userId: String(activeUserId),
      promise: runPromise,
    };
    return runPromise;
  }, [user?.id, user?._id]);

  const scheduleDashboardRefresh = useCallback(() => {
    if (socketRefetchTimerRef.current) {
      clearTimeout(socketRefetchTimerRef.current);
    }
    socketRefetchTimerRef.current = setTimeout(() => {
      socketRefetchTimerRef.current = null;
      fetchDashboardData({ force: true });
    }, 150);
  }, [fetchDashboardData]);

  useFocusEffect(useCallback(() => {
    fetchDashboardData();
  }, [fetchDashboardData]));

  useEffect(() => {
    if (isConnected && !prevConnectedRef.current) {
      fetchDashboardData();
    }
    prevConnectedRef.current = isConnected;
  }, [isConnected, fetchDashboardData]);

  useEffect(() => {
    if (!isConnected) return
    const u1 = subscribe(SOCKET_EVENTS.APPOINTMENT_CREATED, (data) => {
      if (data?.appointment) scheduleDashboardRefresh();
    });
    const u2 = subscribe(SOCKET_EVENTS.APPOINTMENT_CANCELLED, (data) => {
      const id = data?.appointmentId || data?.appointment?._id;
      if (id) {
        setDashboardData(prev => ({
          ...prev,
          appointments: prev.appointments.filter(a => String(a.id) !== String(id)),
          activeQueue: String(prev.activeQueue?.appointmentId) === String(id) ? null : prev.activeQueue,
        }));
      }
      scheduleDashboardRefresh();
    });
    const u3 = subscribe(SOCKET_EVENTS.WALLET_TRANSACTION, (data) => {
      if (data?.balance !== undefined) setDashboardData(prev => ({ ...prev, walletBalance: data.balance }));
    });
    const u4 = subscribe(SOCKET_EVENTS.QUEUE_POSITION_CHANGED, (data) => {
      setDashboardData(prev => {
        if (data?.userCompleted) {
          return { ...prev, activeQueue: null };
        }
        return { ...prev, activeQueue: data };
      });
    });
    const u5 = subscribe(SOCKET_EVENTS.QUEUE_YOUR_TURN, (data) => {
      setDashboardData(prev => ({ ...prev, activeQueue: { ...prev.activeQueue, ...data, isYourTurn: true } }));
    });
    const u6 = subscribe(SOCKET_EVENTS.APPOINTMENT_UPDATED, () => {
      scheduleDashboardRefresh();
    });
    const u7 = subscribe(SOCKET_EVENTS.QUEUE_UPDATED, () => {
      scheduleDashboardRefresh();
    });
    return () => {
      if (socketRefetchTimerRef.current) {
        clearTimeout(socketRefetchTimerRef.current);
        socketRefetchTimerRef.current = null;
      }
      u1(); u2(); u3(); u4(); u5(); u6(); u7();
    };
  }, [isConnected, subscribe, scheduleDashboardRefresh]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchDashboardData({ force: true });
  }, [fetchDashboardData]);

  const firstName = user?.name?.split(' ')[0] || 'there';

  const activeUserId = user?.id || user?._id || null;
  const queue = selectActiveClinicQueue({
    appointments: dashboardData.appointments,
    activeQueue: dashboardData.activeQueue,
    userId: activeUserId,
  });
  const primaryAction = resolveHomePrimaryAction({
    queue,
    bookingDraft,
    userId: activeUserId,
  });

  const openPrimaryAction = () => {
    navigation.navigate(primaryAction.screen, primaryAction.params);
  };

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
            colors={isDarkMode ? ['rgba(0, 212, 170, 0.08)', 'transparent'] : ['rgba(0, 212, 170, 0.03)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
        <View style={styles.orb2}>
          <LinearGradient
            colors={isDarkMode ? ['rgba(108, 92, 231, 0.06)', 'transparent'] : ['rgba(108, 92, 231, 0.02)', 'transparent']}
            style={{ flex: 1, borderRadius: 150 }}
          />
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
       contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={isDarkMode ? '#ffffff' : colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.backgroundCard}
          />
        }
      >

        <View style={styles.headerRow}>
          <View style={styles.greetingContainer}>
            <Text style={[styles.heroSubGreeting, { color: colors.textSecondary }]}>
              {getGreeting().toUpperCase()} 👋
            </Text>
            <Text style={[styles.heroName, { color: colors.textPrimary }]}>
             {firstName}
            </Text>

          </View>
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[
                styles.notificationBtn,
                {
                 backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
                  borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
                  ...shadows.sm,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              onPress={() => navigation.navigate('Notifications')}
              activeOpacity={0.8}
            >
              <Text style={{ fontSize: 15 }}>🔔</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.avatarBtn, { ...shadows.sm }]}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              onPress={() => navigation.navigate('Profile')}
              activeOpacity={0.85}
            >
              <Avatar
                name={user?.name || 'User'}
                size="medium"
               imageUrl={user?.profilePhoto}
              />
            </TouchableOpacity>
         </View>
        </View>

        <View style={styles.searchSection}>
          <TouchableOpacity
            style={[
              styles.searchBar,
              {
                backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
                borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
                minHeight: 48,
                ...shadows.sm,
              }
            ]}
            onPress={() => navigation.navigate('DoctorSearch')}
            accessibilityRole="button"
            accessibilityLabel="Search doctors"
            activeOpacity={0.9}
          >
            <Ionicons name="search-outline" size={20} color={colors.textSecondary} style={styles.searchIcon} />
            <Text style={[styles.searchPlaceholder, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.4}>Search doctors</Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 }}>
            <TouchableOpacity accessibilityRole="button" onPress={openPrimaryAction} style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }} maxFontSizeMultiplier={1.4}>{primaryAction.label} →</Text>
            </TouchableOpacity>
            {primaryAction.kind === 'draft' && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Dismiss booking draft"
                onPress={clearBookingDraft}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={{ paddingHorizontal: 10, minHeight: 40, justifyContent: 'center' }}
              >
                <Text style={{ color: colors.textMuted, fontSize: 13, fontWeight: '600' }} maxFontSizeMultiplier={1.3}>Dismiss</Text>
              </TouchableOpacity>
            )}
          </View>
          <LocationDisplay compact />
        </View>

        <View style={styles.body}>

          <QuickBookActions />
          {loadedSections >= 2 && <AvailableNow />}

          {loadedSections >= 3 && (
            <>

              {recommendedDoctors.length > 0 && <View style={styles.recommendedSection}>
                <View style={styles.sectionHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Recommended Doctors</Text>
                  <TouchableOpacity onPress={() => navigation.navigate('DoctorSearch')} activeOpacity={0.7}>
                    <Text style={[styles.seeAllText, { color: colors.primary }]}>See All</Text>
                  </TouchableOpacity>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalScroll}>
                  {recommendedDoctors.map((doc, idx) => (
                    <Animated.View
                      entering={FadeInDown.delay(idx * 80)}
                      key={doc._id || doc.id}
                    >
                      <TouchableOpacity
                        style={[
                          styles.doctorCard,
                          {
                            backgroundColor: isDarkMode ? palette.nightSurface : '#FFFFFF',
                            borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.04)',
                            ...shadows.sm,
                          }
                        ]}
                        accessibilityRole="button"
                        onPress={() => navigation.navigate('DoctorProfile', { doctor: doc, doctorId: doc._id || doc.id })}
                        activeOpacity={0.85}
                      >
                        <View style={styles.docCardHeader}>
                          <Avatar name={doc.name} size="large" imageUrl={doc.profilePhoto} />
                          {doc.rating > 0 && <View style={styles.docRatingRow}>
                            <Text style={styles.starText}>⭐</Text>
                            <Text style={[styles.ratingText, { color: colors.textPrimary }]}>{doc.rating}</Text>
                          </View>}
                        </View>

                        <View style={styles.docCardContent}>
                          <Text style={[styles.recDocName, { color: colors.textPrimary }]}>
                            {doc.name}
                          </Text>
                          <Text style={[styles.recDocSpec, { color: colors.textMuted }]}>
                            {doc.specialization || doc.specialty || 'Specialty unavailable'}
                          </Text>
                          <Text style={[styles.recDocExp, { color: colors.textMuted }]}>
                            {[doc.consultationSettings?.inClinicConsultationEnabled && 'In clinic', doc.consultationSettings?.virtualConsultationEnabled && 'Video'].filter(Boolean).join(' · ')}
                          </Text>
                        </View>

                        <View style={styles.docCardFooter}>
                          <Text style={[styles.docFee, { color: colors.primary }]}>
                            {formatDoctorFee(doc)}
                          </Text>
                          <View style={[styles.bookBadge, { backgroundColor: colors.primary }]}>
                            <Text style={styles.bookBadgeText}>View doctor</Text>
                          </View>
                        </View>
                      </TouchableOpacity>
                   </Animated.View>
                  ))}
                </ScrollView>
              </View>}

              <NearbyDoctors />

              <TrendingSpecialties />

              <SecondaryServices />

              <WalletSummary
                balance={dashboardData.walletBalance}
                loyaltyPoints={dashboardData.loyaltyPoints}
                onAddMoney={() => navigation.navigate('Wallet', { action: 'addMoney' })}
              />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { paddingBottom: 120 },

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

  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  greetingContainer: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  heroSubGreeting: {
    fontSize: 10,
   fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  heroName: {
   fontSize: 26,
   fontWeight: '900',
    marginTop: 2,
    letterSpacing: -0.5,
  },
  heroCTA: {
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 4,
    lineHeight: 16,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  notificationBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBtn: {
    width: 36,
    height: 36,
   borderRadius: 18,
    overflow: 'hidden',
  },

  searchSection: {
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: borderRadius.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.xs,
    paddingVertical: spacing.md,
    marginBottom: spacing.xs,
    borderWidth: 1,
  },
  searchIcon: { fontSize: 15, marginRight: spacing.md },
  searchPlaceholder: { flex: 1, ...typography.bodyMedium, fontWeight: '700', fontSize: 16 },

  body: {
    paddingHorizontal: spacing.lg,
  },

  recommendedSection: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.headlineMedium,
    fontSize: 16,
    fontWeight: '800',
  },
  seeAllText: {
    ...typography.labelMedium,
    fontWeight: '700',
  },
  horizontalScroll: {
    paddingVertical: spacing.xs,
    gap: spacing.md,
  },

  doctorCard: {
    width: 190,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    padding: spacing.md,
    minHeight: 185,
    justifyContent: 'space-between',
  },
  docCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  docRatingRow: {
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
    fontSize: 9,
    fontWeight: '800',
  },
  docCardContent: {
    marginVertical: spacing.xs,
  },
  recDocName: {
    ...typography.bodyMedium,
    fontWeight: '800',
    fontSize: 12.5,
  },
  recDocSpec: {
    ...typography.labelSmall,
    fontSize: 13,
    marginTop: 1,
  },
  recDocExp: {
    fontSize: 12,
   fontWeight: '600',
    marginTop: 3,
  },
  docCardFooter: {
    flexWrap: 'wrap',
    gap: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
   borderTopColor: 'rgba(0, 0, 0, 0.04)',
    paddingTop: spacing.sm,
  },
  docFee: {
    fontSize: 12,
    fontWeight: '800',
  },
  bookBadge: {
    paddingHorizontal: spacing.md,
    paddingVertical: 3,
    borderRadius: borderRadius.full,
  },
  bookBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
});

export default HomeScreen;
