import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens } from './paymentTheme';

export default function PaymentSummaryCard({
  title,
  subtitle,
  dateLabel,
  timeLabel,
  consultationType,
  clinicName,
  patientName,
  queueNumber,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const isOnline = consultationType === 'online' || consultationType === 'video';

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.headerRow}>
        <View style={[styles.badgeIcon, { backgroundColor: t.primaryTint }]}>
          <Ionicons
            name={isOnline ? 'videocam-outline' : 'medkit-outline'}
            size={20}
            color={t.primary}
          />
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: t.heading }]} numberOfLines={2}>
            {title || 'Consultation Booking'}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: t.secondaryText }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        {queueNumber ? (
          <View style={[styles.queueBadge, { backgroundColor: t.primaryTint }]}>
            <Text style={[styles.queueText, { color: t.primary }]}>#{queueNumber}</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.divider, { backgroundColor: t.border }]} />

      <View style={styles.metaGrid}>
        {dateLabel ? (
          <View style={styles.metaRow}>
            <Ionicons name="calendar-outline" size={16} color={t.primary} />
            <Text style={[styles.metaLabel, { color: t.secondaryText }]}>Date & Time:</Text>
            <Text style={[styles.metaValue, { color: t.heading }]} numberOfLines={1}>
              {timeLabel ? `${dateLabel} · ${timeLabel}` : dateLabel}
            </Text>
          </View>
        ) : null}

        <View style={styles.metaRow}>
          <Ionicons
            name={isOnline ? 'laptop-outline' : 'business-outline'}
            size={16}
            color={t.primary}
          />
          <Text style={[styles.metaLabel, { color: t.secondaryText }]}>Type:</Text>
          <Text style={[styles.metaValue, { color: t.heading }]} numberOfLines={1}>
            {isOnline ? 'Online Video Consultation' : clinicName || 'In-Clinic Visit'}
          </Text>
        </View>

        {patientName ? (
          <View style={styles.metaRow}>
            <Ionicons name="person-outline" size={16} color={t.primary} />
            <Text style={[styles.metaLabel, { color: t.secondaryText }]}>Patient:</Text>
            <Text style={[styles.metaValue, { color: t.heading }]} numberOfLines={1}>
              {patientName}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badgeIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1 },
  title: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  subtitle: { fontSize: 13, marginTop: 2 },
  queueBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  queueText: { fontSize: 13, fontWeight: '700' },
  divider: { height: 1, marginVertical: 12 },
  metaGrid: { gap: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaLabel: { fontSize: 13 },
  metaValue: { fontSize: 13, fontWeight: '600', flex: 1 },
});
