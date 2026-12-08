import { palette } from '../../theme/palette';


// RoleSelectionScreen - last updated by dev team
import React, { useEffect, useRef } from 'react';
// import _ from 'lodash';
import {
  View, Text, StyleSheet, TouchableOpacity,
  StatusBar, Animated, Dimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { spacing, borderRadius } from '../../theme/typography';

const { width, height } = Dimensions.get('window');

const WelcomeScreen = ({ navigation })=>{
  const { colors, isDarkMode } = useTheme();
  const fadeAnim  = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(40)).current;
  let logoScale = useRef(new Animated.Value(0.7)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim,  { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 700, useNativeDriver: true }),
      Animated.spring(logoScale, { toValue: 1, tension: 60, friction: 8, useNativeDriver: true }),
    ]).start();
  }, []);

  const bgColors = isDarkMode
    ? [palette.night, palette.nightRaised, palette.nightCard]
   : [palette.canvas, palette.wash, palette.line];
  const orb1Colors = isDarkMode
    ? ['rgba(0, 212, 170, 0.12)', 'transparent']
    : ['rgba(0, 212, 170, 0.06)', 'transparent'];
  const orb2Colors = isDarkMode
    ? ['rgba(108, 92, 231, 0.1)', 'transparent']
    : ['rgba(108, 92, 231, 0.05)', 'transparent'];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={colors.statusBar} backgroundColor="transparent" translucent />
      <View style={styles.backgroundContainer}>
        <LinearGradient colors={bgColors} style={StyleSheet.absoluteFill} />
        <View style={styles.orb1}>
          <LinearGradient colors={orb1Colors} style={{ flex: 1, borderRadius: 150 }} />
        </View>
        <View style={styles.orb2}>
          <LinearGradient colors={orb2Colors} style={{ flex: 1, borderRadius: 150 }} />
        </View>
      </View>

      <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
        <Animated.View style={[styles.logoWrap, { transform: [{ scale: logoScale }] }]}>
          <LinearGradient colors={colors.gradientPrimary || colors.primaryGradient || [palette.mint, palette.teal]} style={styles.logoGradient}>
            <Text style={styles.logoPlus}>+</Text>
          </LinearGradient>
          <View style={[styles.logoRing, { borderColor: colors.primaryLight }]} />
        </Animated.View>

        <Text style={[styles.appName, { color: colors.textPrimary }]}>HealthSync</Text>
        <Text style={[styles.tagline, { color: colors.primary }]}>Your health, simplified 💚</Text>
        <View style={[
          styles.illustrationCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.surfaceBorder,
            borderWidth: isDarkMode ? 1 : 0,
          }
        ]}>
          <Text style={styles.illustrationEmoji}>🩺</Text>
          <View style={styles.illustrationText}>
            <Text style={[styles.illustrationTitle, { color: colors.textPrimary }]}>Your personal health companion</Text>
           <Text style={[styles.illustrationSub, { color: colors.textSecondary }]}>Book doctors · Store records · Get reminders</Text>
          </View>
        </View>
        <View style={styles.trustRow}>
          {[
            { icon: '🔒', label: 'Secure data' },
            { icon: '🏥', label: 'Verified doctors' },
            { icon: '📄', label: 'Private records' },
  // TODO: Optimize this loop for large datasets
          ].map(b => (
            <View
              key={b.label}
              style={[
                styles.trustBadge,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.surfaceBorder,
                  borderWidth: isDarkMode ? 1 : 0,
                }
              ]}
            >
              <Text style={styles.trustIcon}>{b.icon}</Text>
              <Text style={[styles.trustLabel, { color: colors.textSecondary }]}>{b.label}</Text>
           </View>
          ))}
        </View>
        <TouchableOpacity
          style={styles.primaryBtn}
         onPress={() => navigation.navigate('Login')}
          activeOpacity={0.88}
        >
          <LinearGradient colors={colors.gradientPrimary || colors.primaryGradient || [palette.mint, palette.teal]} style={styles.primaryBtnGradient}>
            <Text style={styles.primaryBtnText}>Get Started →</Text>
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: colors.primary, backgroundColor: colors.surface }]}
          onPress={() => navigation.navigate('Register')}
          activeOpacity={0.8}
        >
          <Text style={[styles.secondaryBtnText, { color: colors.primary }]}>Create a free account</Text>
        </TouchableOpacity>
        <View style={styles.proPortalSection}>
          <Text style={[styles.proLinkText, { color: colors.textSecondary }]}>
            HealthSync Pro — Doctor, Staff & Admin Login
          </Text>
          <View style={styles.proPortalRow}>
            {[
              { label: 'Doctor', screen: 'DoctorLogin', icon: 'medkit-outline' },
              { label: 'Staff / Clinic', screen: 'StaffLogin', icon: 'people-outline' },
              { label: 'Admin', screen: 'AdminLogin', icon: 'shield-checkmark-outline' },
            ].map((item) => (
              <TouchableOpacity
                key={item.screen}
                style={[
                  styles.proChip,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.surfaceBorder,
                  },
                ]}
                activeOpacity={0.75}
                onPress={() => navigation.navigate(item.screen)}
              >
                <Ionicons name={item.icon} size={14} color={colors.primary} />
                <Text style={[styles.proChipText, { color: colors.primary }]}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

      </Animated.View>

    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  backgroundContainer: { ...StyleSheet.absoluteFillObject, overflow: 'hidden', zIndex: -1 },
  orb1: { position: 'absolute', width: 300, height: 300, borderRadius: 150, top: -50, right: -100 },
  orb2: { position: 'absolute', width: 300, height: 300, borderRadius: 150, bottom: -50, left: -100 },

  content: {
    flex: 1, alignItems: 'center',
    paddingHorizontal: spacing.xxl,
    paddingTop: height * 0.1,
    paddingBottom: spacing.xxl,
  },

  logoWrap: { position: 'relative', marginBottom: spacing.lg },
  logoGradient: {
    width: 80, height: 80, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: palette.mint, shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25, shadowRadius: 16, elevation: 10,
  },
  logoPlus: { fontSize: 42, fontWeight: '700', color: '#fff' },
  logoRing: {
    position: 'absolute', width: 96, height: 96,
    borderRadius: 28, borderWidth: 2, top: -8, left: -8,
  },

  appName: {
    fontSize: 34, fontWeight: '800',
    letterSpacing: -0.5, marginBottom: 6,
  },
  tagline: { fontSize: 16, fontWeight: '500', marginBottom: spacing.xxl },

  illustrationCard: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: borderRadius.xl,
    padding: spacing.lg, width: '100%', marginBottom: spacing.xl,
   shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
   shadowOpacity: 0.05, shadowRadius: 12, elevation: 4,
  },
  illustrationEmoji: { fontSize: 44, marginRight: spacing.lg },
  illustrationText: { flex: 1 },
  illustrationTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  illustrationSub: { fontSize: 13, lineHeight: 18 },

  trustRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    width: '100%', marginBottom: spacing.xxl,
  },
  trustBadge: {
    flex: 1, alignItems: 'center',
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.md, marginHorizontal: 4,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03, shadowRadius: 6, elevation: 2,
  },
  trustIcon: { fontSize: 20, marginBottom: 4 },
  trustLabel: { fontSize: 11, fontWeight: '500', textAlign: 'center' },

  primaryBtn: {
    width: '100%', borderRadius: borderRadius.lg,
    overflow: 'hidden', marginBottom: spacing.md,
    shadowColor: palette.mint, shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2, shadowRadius: 12, elevation: 6,
  },
  primaryBtnGradient: { paddingVertical: 16, alignItems: 'center' },
  primaryBtnText: { fontSize: 17, fontWeight: '700', color: '#fff', letterSpacing: 0.3 },


  secondaryBtn: {
    width: '100%', paddingVertical: 15, borderRadius: borderRadius.lg,
    borderWidth: 2, alignItems: 'center',
    marginBottom: spacing.lg,
  },
  secondaryBtnText: { fontSize: 16, fontWeight: '600' },

  proPortalSection: { alignItems: 'center', width: '100%' },
  proLinkText: { fontSize: 13, textAlign: 'center', marginBottom: spacing.sm },
  proPortalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  proChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: borderRadius.full,
    borderWidth: 1,
  },
  proChipText: { fontSize: 12, fontWeight: '600' },
});

export default WelcomeScreen;
