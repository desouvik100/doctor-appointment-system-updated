import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';

export default function RefundStatusCard({
  status = 'REFUND_PENDING',
  refundAmount = 0,
  refundId,
  reason,
  updatedAtLabel,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  const normalized = String(status || '').toUpperCase();
  const isDone = normalized === 'REFUNDED' || normalized === 'PARTIALLY_REFUNDED' || normalized === 'PROCESSED';
  const isFailed = normalized === 'FAILED';

  const tone = isDone
    ? { bg: t.successBg, fg: t.success, icon: 'checkmark-circle-outline', label: 'Refund Processed' }
    : isFailed
      ? { bg: t.errorBg, fg: t.error, icon: 'close-circle-outline', label: 'Refund Failed' }
      : { bg: t.warningBg, fg: t.warning, icon: 'time-outline', label: 'Refund In Progress' };

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.header}>
        <View style={[styles.pill, { backgroundColor: tone.bg }]}>
          <Ionicons name={tone.icon} size={16} color={tone.fg} />
          <Text style={[styles.pillText, { color: tone.fg }]}>{tone.label}</Text>
        </View>
        <Text style={[styles.amount, { color: t.heading }]}>{formatINR(refundAmount)}</Text>
      </View>
      {refundId ? (
        <Text style={[styles.meta, { color: t.secondaryText }]}>Reference: {refundId}</Text>
      ) : null}
      {reason ? (
        <Text style={[styles.meta, { color: t.secondaryText }]}>Reason: {reason}</Text>
      ) : null}
      {updatedAtLabel ? (
        <Text style={[styles.meta, { color: t.secondaryText }]}>{updatedAtLabel}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pillText: { fontSize: 12, fontWeight: '700' },
  amount: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13 },
});
