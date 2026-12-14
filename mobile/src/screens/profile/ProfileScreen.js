import { palette } from '../../theme/palette';

import React, { useState, useCallback } from 'react';
  // let debugMode = false; // set to true for verbose logging
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  StatusBar, Switch, Alert, ActivityIndicator,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { typography, spacing, borderRadius } from '../../theme/typography';
import shadows from '../../theme/shadows';
import Avatar from '../../components/common/Avatar';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useUser } from '../../context/UserContext';
import { resetToRoute } from '../../navigation/navigationRef';
import { useTheme } from '../../context/ThemeContext';
import whatsappService from '../../services/whatsappService';

import { getAppointmentStats } from '../../services/api/profileService';
import apiClient from '../../services/api/apiClient';

const MENU_ICONS = {
  offers: { icon: 'gift', bg: '#E6F7F3' },
  personal:      { icon: 'user', bg: '#E8F5E9' },
  medical:       { icon: 'activity', bg: '#E3F2FD' },
  insurance:     { icon: 'shield', bg: '#F3E5F5' },
  family:        { icon: 'users', bg: '#FFF3E0' },
  prescriptions: { icon: 'file-text', bg: '#FCE4EC' },
  reports:       { icon: 'clipboard', bg: '#E0F7FA' },
  wallet:        { icon: 'credit-card', bg: '#EDE7F6' },
  transactions:  { icon: 'list', bg: '#FFF8E1' },
  notifications: { icon: 'bell', bg: '#FFF3E0' },
  darkMode:      { icon: 'moon', bg: '#EDE7F6' },
  whatsapp:      { icon: 'message-circle', bg: '#E8F5E9' },
  feedback:      { icon: 'edit', bg: '#E3F2FD' },
};

const recordTabs = { prescriptions: 'prescriptions', reports: 'reports', transactions: 'bills' };
const shortcuts = [
  ['prescriptions', 'file-text', 'Prescriptions', 'Medicines & advice'],
  ['reports', 'activity', 'Lab reports', 'Tests & results'],
  ['medical', 'clock', 'Medical history', 'Your timeline'],
  ['personal', 'user', 'Personal info', 'Edit details'],
];

const ProfileScreen = ({ navigation }) => {
  const { user, logout, loading } = useUser();
  const { isDarkMode, toggleTheme, colors } = useTheme();
  const insets = useSafeAreaInsets();

  const patientId = user?.id || user?._id;
  const [summary, setSummary] = useState(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    setSummary(null);
    if (patientId) apiClient.get('/users/me?view=personal').then(({ data }) => {
      if (active && String(data?.id) === String(patientId)) setSummary(data);
    }).catch(() => {});
    return () => { active = false; };
  }, [patientId]));
  const blood = summary?.bloodGroup || user?.bloodGroup || user?.bloodType;
  const [appointmentCount, setAppointmentCount] = useState(0);
  const [nextAppointment, setNextAppointment] = useState(null);
  const [walletBalance, setWalletBalance] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setAppointmentCount(0);
    setNextAppointment(null);
    setWalletBalance(0);
    if (!patientId) return;
    getAppointmentStats(patientId).then(s => active && setAppointmentCount(s.total || 0)).catch(() => {});
    apiClient.get('/wallet/balance').then(r => active && setWalletBalance(r.data?.balance || 0)).catch(() => {});
    apiClient.get('/appointments/my', { params: { status: 'upcoming', limit: 1 } }).then(r => {
      const list = r.data?.data || r.data?.appointments || r.data || [];
      if (active && list.length > 0) setNextAppointment(list[0]);
    }).catch(() => {});
    return () => { active = false; };
  }, [patientId]));

  const handleLogout = useCallback(() => {
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out', style: 'destructive',
        onPress: async () => { await logout(); resetToRoute('Welcome'); },
      },
    ]);
  }, [logout, navigation]);

  const formatDate = (d) => {
   if (!d) return '';
    return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  const memberYear = user?.createdAt
    ? new Date(user.createdAt).getFullYear()
    : (user?.memberSince || '—');

  if (loading) {
    return <View style={[styles.center, { backgroundColor: colors.background }]}><ActivityIndicator color={colors.primary} /></View>;
  }

  if (!user) {
    return (
     <View style={[styles.center, { backgroundColor: colors.background }]}>
       <Text style={[styles.noUserText, { color: colors.textPrimary }]}>Please login to view profile</Text>
        <TouchableOpacity style={[styles.loginBtn, { backgroundColor: colors.primary }]} onPress={() => navigation.navigate('Login')}>
          <Text style={styles.loginBtnText}>Login</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleItemPress = (item) => {
    if (item.isWhatsApp) { whatsappService.contactSupport('Hi! I need help with HealthSync app.'); }
    else if (item.isFeedback) { whatsappService.contactSupport('I would like to share feedback about HealthSync.'); }
    else if (item.route) { navigation.navigate(item.route, recordTabs[item.id] ? { tab: recordTabs[item.id] } : undefined); }
  };

  const menuSections = [
    {
      title: 'Account',
      items: [
        { id: 'offers', label: 'Rewards', desc: 'Points and offers', arrow: true, route: 'Rewards' },
        { id: 'personal',  label: 'Personal Information', desc: 'Update your details',          arrow: true, route: 'EditProfile' },
        { id: 'medical',   label: 'Medical History',      desc: 'Past conditions & reports',    arrow: true, route: 'MedicalTimeline' },
       { id: 'insurance', label: 'Insurance Details',    desc: 'Manage your coverage',         arrow: true, route: 'Insurance' },
        { id: 'family',    label: 'Family Members',       desc: 'Book for loved ones',          arrow: true, route: 'FamilyMembers' },
      ],
    },
    {
      title: 'Health Records',
     items: [
        { id: 'prescriptions', label: 'Prescriptions',       desc: 'View all prescriptions',                                   arrow: true, route: 'Records' },

        { id: 'reports',       label: 'Lab Reports',         desc: 'Test results and details',                                   arrow: true, route: 'Records' },
        { id: 'wallet',        label: 'Health Wallet',       desc: `Balance \u20B9${walletBalance.toLocaleString('en-IN')}`,   arrow: true, route: 'Wallet' },
        { id: 'transactions',  label: 'Transaction History', desc: 'Past payments & receipts',                                 arrow: true, route: 'Records' },
      ],
    },
    {
      title: 'Preferences',
      items: [
        { id: 'notifications', label: 'Notification Settings', desc: 'Reminders & alerts',    arrow: true, route: 'NotificationSettings' },
        { id: 'darkMode',      label: 'Dark Mode',             desc: 'Switch to dark theme',  toggle: true, value: isDarkMode, onToggle: toggleTheme },
      ],
    },
    {
      title: 'Support',
      items: [
        { id: 'whatsapp', label: 'Chat with Us',   desc: 'Reply within 5 mins \u00B7 24/7', arrow: true, isWhatsApp: true },
        { id: 'feedback', label: 'Send Feedback',  desc: 'Help us improve',                 arrow: true, isFeedback: true },
     ],
    },
  ];

  const renderMenuItem = (item) => {
    const ic = MENU_ICONS[item.id] || { icon: 'circle', bg: '#F0F4F8' };
    return (
      <TouchableOpacity
        key={item.id}
        style={styles.menuItem}
        onPress={() => handleItemPress(item)}
        disabled={item.toggle}
        activeOpacity={0.7}
      >
        <View style={[styles.menuIconBox, { backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : ic.bg }]}>
          <Feather name={ic.icon} color={colors.primary} size={20} />
        </View>
        <View style={styles.menuItemCenter}>
          <Text style={[styles.menuLabel, { color: colors.textPrimary }]}>{item.label}</Text>
          {item.desc ? <Text style={[styles.menuDesc, { color: colors.textMuted }]}>{item.desc}</Text> : null}
        </View>
        <View style={styles.menuItemRight}>
          {item.toggle ? (
            <Switch
              value={item.value}
              onValueChange={item.onToggle || (() => {})}
              trackColor={{ false: isDarkMode ? palette.nightSoft : '#E5E7EB', true: colors.primary + '80' }}
              thumbColor={item.value ? colors.primary : '#9CA3AF'}
           />
          ) : (
            <Text style={[styles.menuArrow, { color: colors.textMuted }]}>{'›'}</Text>
         )}
        </View>
      </TouchableOpacity>
    );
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


      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top }]}>
        <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]} style={styles.heroGradient}>
          <View style={styles.heroTopBar}>
            <Text style={styles.heroScreenTitle}>My Health Space</Text>
            <View style={styles.heroActions}>
              <TouchableOpacity style={styles.heroIconBtn} onPress={() => navigation.navigate('Notifications')}>
                <Feather name="bell" size={19} color={'#fff'} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.heroIconBtn} onPress={() => navigation.navigate('NotificationSettings')}>
                <Feather name="settings" size={19} color={'#fff'} />
             </TouchableOpacity>

           </View>
          </View>
          <View style={styles.profileRow}>
            <View style={styles.avatarWrapper}>
              <Avatar
                name={user.name}
               size="xlarge"
                showBorder
               source={user.profilePhoto ? { uri: user.profilePhoto } : null}
              />
              <TouchableOpacity style={styles.editAvatarBtn} onPress={() => navigation.navigate('EditProfile')}>
                <Feather name="edit-2" size={19} color={'#fff'} />
              </TouchableOpacity>
            </View>
            <View style={styles.profileMeta}>
              <Text style={styles.heroName}>{user.name}</Text>
              <Text style={styles.heroEmail}>{user.email}</Text>
              <Text style={styles.verifiedBadge}>Patient profile</Text>
              <TouchableOpacity style={styles.editProfileBtn} onPress={() => navigation.navigate('EditProfile')} activeOpacity={0.85}>
                <Text style={styles.editProfileText}>Edit Profile</Text>
              </TouchableOpacity>
            </View>
          </View>
         <View style={[styles.statsRow, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0, 0, 0, 0.05)' }]}>

            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('EditProfile')} activeOpacity={0.8}>
              <Feather name="droplet" size={19} color={'#fff'} />
              <Text style={styles.statValue}>{blood || 'Add'}</Text>
              <Text style={styles.statLabel}>Blood Type</Text>
            </TouchableOpacity>
            <View style={styles.statDivider} />
            <TouchableOpacity style={styles.statBox} onPress={() => navigation.navigate('Appointments')} activeOpacity={0.8}>
              <Feather name="calendar" size={19} color={'#fff'} />
             <Text style={styles.statValue}>{appointmentCount}</Text>
              <Text style={styles.statLabel}>Appointments</Text>
            </TouchableOpacity>
            <View style={styles.statDivider} />
            <View style={styles.statBox}>
              <Feather name="clock" size={19} color={'#fff'} />
              <Text style={styles.statValue}>{memberYear}</Text>
              <Text style={styles.statLabel}>Member Since</Text>
           </View>
          </View>
        </LinearGradient>
        {nextAppointment ? (
          <TouchableOpacity style={styles.nextApptCard} onPress={() => navigation.navigate('Appointments')} activeOpacity={0.85}>
            <View style={[
              styles.nextApptInner,
              {
                backgroundColor: isDarkMode ? 'rgba(255, 255, 255, 0.05)' : colors.backgroundCard,
                borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : colors.primary + '20',
                borderWidth: 1,
              }
            ]}>
             <View style={styles.nextApptLeft}>
                <Feather name="calendar" size={19} color={colors.primary} />
                <View>
                  <Text style={[styles.nextApptTitle, { color: colors.primary }]}>Upcoming Appointment</Text>
                 <Text style={[styles.nextApptSub, { color: colors.textSecondary }]}>
                    {nextAppointment.doctor?.name ? `Dr. ${nextAppointment.doctor.name}` : 'Doctor'}
                    {' \u00B7 '}
                    {formatDate(nextAppointment.date || nextAppointment.appointmentDate)}
                  </Text>
                </View>
              </View>
              <Text style={[styles.nextApptArrow, { color: colors.primary }]}>{'›'}</Text>
            </View>
          </TouchableOpacity>
        ) : null}
        <View style={{ paddingHorizontal: spacing.xl, marginTop: spacing.lg }}>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {shortcuts.map(([id, icon, title, subtitle]) => (
              <TouchableOpacity key={id} accessibilityRole="button"
                onPress={() => handleItemPress(menuSections.flatMap(section => section.items).find(item => item.id === id))}
                style={{ flexGrow: 1, flexBasis: '45%', minWidth: 128, padding: 14, borderRadius: 18,
                  backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.surfaceBorder }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
                  <Feather name={icon} size={22} color={colors.primary} />
                  <Feather name="arrow-up-right" size={16} color={colors.textSecondary} />
                </View>
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.textPrimary }}>{title}</Text>
                <Text style={{ fontSize: 13, marginTop: 4, color: colors.textSecondary }}>{subtitle}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <TouchableOpacity style={[
          styles.emergencyCard,
          {
            backgroundColor: isDarkMode ? 'rgba(239, 68, 68, 0.08)' : colors.backgroundCard,
            borderColor: isDarkMode ? 'rgba(239, 68, 68, 0.2)' : colors.error + '25',
            borderWidth: 1,
          }
        ]} onPress={() => navigation.navigate('EditProfile')} activeOpacity={0.85}>
          <View style={styles.emergencyLeft}>
            <Feather name="alert-circle" size={19} color={colors.error} />
            <View>
              <Text style={[styles.emergencyTitle, { color: colors.error }]}>Emergency Info</Text>
              <Text style={[styles.emergencySub, { color: colors.textSecondary }]}>
                {summary?.emergencyContact?.phone ? 'Emergency contact saved · Review details' : 'Review blood group and emergency contact'}
              </Text>
           </View>
          </View>
          <Text style={[styles.emergencyArrow, { color: colors.error }]}>{'›'}</Text>
        </TouchableOpacity>
        {menuSections.map((section, idx) => (
          <View key={idx} style={styles.menuSection}>
            <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>{section.title}</Text>
            <View style={[
              styles.menuCard,

              {
                backgroundColor: isDarkMode ? 'rgba(26, 31, 46, 0.45)' : colors.backgroundCard,
                borderColor: colors.surfaceBorder,
                borderWidth: isDarkMode ? 1 : 0,
                shadowOpacity: isDarkMode ? 0.2 : 0.04,
              }
            ]}>
              {section.items.map((item, i) => (
                <View key={item.id}>
                  {renderMenuItem(item)}
                  {i < section.items.length - 1 ? (
                    <View style={[styles.menuDivider, { backgroundColor: colors.divider }]} />
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        ))}
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Feather name="log-out" size={19} color={colors.error} />
          <Text style={styles.logoutText}>Log Out</Text>
        </TouchableOpacity>

        <Text style={[styles.version, { color: colors.textMuted }]}>HealthSync v1.0.0</Text>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  noUserText: { ...typography.bodyLarge, marginBottom: spacing.lg },
  loginBtn: { paddingHorizontal: spacing.xxl, paddingVertical: spacing.md, borderRadius: borderRadius.full },
  loginBtnText: { color: '#fff', fontWeight: '700' },
  scrollContent: { paddingBottom: 100 },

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

  heroGradient: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl },
  heroTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing.lg, marginBottom: spacing.xl },
  heroScreenTitle: { flex: 1, fontSize: 20, fontWeight: '800', color: '#fff', letterSpacing: 0.3 },
  heroActions: { flexDirection: 'row', gap: spacing.sm },
  heroIconBtn: { width: 48, height: 48, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  heroIconEmoji: { fontSize: 18 },

  profileRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: spacing.xl, gap: spacing.lg },
  avatarWrapper: { position: 'relative' },
  editAvatarBtn: {
    position: 'absolute', bottom: 0, right: -4,
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
    ...shadows.sm,
  },
  editAvatarEmoji: { fontSize: 12 },
  profileMeta: { flex: 1, paddingTop: 4 },
  heroName: { fontSize: 20, fontWeight: '800', color: '#fff', marginBottom: 2 },
  heroEmail: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginBottom: 6 },
  verifiedBadge: { fontSize: 11, color: '#A5D6A7', fontWeight: '600', marginBottom: 10 },
  editProfileBtn: {
    alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: borderRadius.full, paddingHorizontal: spacing.lg, paddingVertical: 6,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)',
  },
  editProfileText: { fontSize: 13, color: '#fff', fontWeight: '600' },

  statsRow: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: borderRadius.xl, padding: spacing.md,
  },

  statBox: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm },
  statIcon: { fontSize: 18, marginBottom: 2 },
  statValue: { fontSize: 16, fontWeight: '800', color: '#fff' },
  statLabel: { fontSize: 10, color: 'rgba(255,255,255,0.75)', marginTop: 1 },
  statDivider: { width: 1, height: 36, backgroundColor: 'rgba(255,255,255,0.3)' },

  nextApptCard: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.lg,
    borderRadius: borderRadius.xl,
    overflow: 'hidden',
    ...shadows.sm,
  },
  nextApptInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, borderRadius: borderRadius.xl },
  nextApptLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  nextApptIcon: { fontSize: 24 },
  nextApptTitle: { fontSize: 13, fontWeight: '700' },
  nextApptSub: { fontSize: 12, marginTop: 2 },
  nextApptArrow: { fontSize: 22, fontWeight: '300' },

  quickActionsRow: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: spacing.xl, marginTop: spacing.xl, marginBottom: spacing.lg },
  quickAction: { alignItems: 'center' },
  quickActionIcon: {
    width: 58,
    height: 58,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
    ...shadows.sm,
  },
  quickActionEmoji: { fontSize: 26 },
  quickActionLabel: { fontSize: 11, textAlign: 'center', lineHeight: 15 },

  emergencyCard: {
    marginHorizontal: spacing.xl,
    marginBottom: spacing.lg,
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
   flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...shadows.sm,
  },
  emergencyLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 },
  emergencyEmoji: { fontSize: 24 },
  emergencyTitle: { fontSize: 14, fontWeight: '700' },
  emergencySub: { fontSize: 12, marginTop: 2 },
  emergencyArrow: { fontSize: 22, fontWeight: '300' },

  menuSection: { paddingHorizontal: spacing.xl, marginBottom: spacing.lg },
  sectionTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: spacing.sm, marginLeft: 4 },
  menuCard: {
    borderRadius: borderRadius.xl,
    overflow: 'hidden',
   ...shadows.sm,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: spacing.lg },
  menuIconBox: { width: 38, height: 38, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  menuIconText: { fontSize: 18 },
  menuItemCenter: { flex: 1 },
  menuLabel: { fontSize: 15, fontWeight: '600' },
  menuDesc: { fontSize: 12, marginTop: 1 },
  menuItemRight: { marginLeft: spacing.sm },
  menuArrow: { fontSize: 22, fontWeight: '300' },
  menuDivider: { height: 1, marginLeft: 64 },

  logoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    marginHorizontal: spacing.xxl, marginTop: spacing.sm,
    paddingVertical: spacing.md, borderRadius: borderRadius.lg,
    backgroundColor: 'rgba(239,68,68,0.08)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.2)',
  },
  logoutIcon: { fontSize: 16, marginRight: spacing.sm },
  logoutText: { fontSize: 15, fontWeight: '600', color: palette.critical },
  version: { fontSize: 12, textAlign: 'center', marginTop: spacing.lg, marginBottom: spacing.xl },
});

export default ProfileScreen;
