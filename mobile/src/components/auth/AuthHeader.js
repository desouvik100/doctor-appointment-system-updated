import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';

export const AuthHeader = ({
  onBack,
  title = 'Welcome back',
  subtitle = 'Sign in to manage your health, appointments and records.',
  badge,
  badgeColors,
  showLogo = true,
}) => {
  const { colors, isDarkMode } = useTheme();

  return (
    <View style={styles.container}>
      {onBack && (
        <TouchableOpacity
          style={[
            styles.backBtn,
            {
              backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
              borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.08)' : '#E2E8F0',
            },
          ]}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          activeOpacity={0.8}
        >
          <Ionicons
            name="arrow-back"
            size={20}
            color={isDarkMode ? '#FFFFFF' : '#102A2A'}
          />
        </TouchableOpacity>
      )}

      {showLogo && (
        <View style={styles.logoRow}>
          <LinearGradient
            colors={['#00796B', '#005F56']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.logoBox}
          >
            <Ionicons name="add" size={24} color="#FFFFFF" />
          </LinearGradient>
          <Text style={[styles.brandText, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
            HealthSync
          </Text>
        </View>
      )}

      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: isDarkMode ? '#FFFFFF' : '#102A2A' }]}>
          {title}
        </Text>
        {badge && (
          <LinearGradient
            colors={badgeColors || ['#00796B', '#005F56']}
            style={styles.badge}
          >
            <Text style={styles.badgeText}>{badge}</Text>
          </LinearGradient>
        )}
      </View>

      {subtitle ? (
        <Text style={[styles.subtitle, { color: isDarkMode ? '#94A3B8' : '#64748B' }]}>
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 28,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 10,
  },
  logoBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 6,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400',
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
});

export default AuthHeader;
