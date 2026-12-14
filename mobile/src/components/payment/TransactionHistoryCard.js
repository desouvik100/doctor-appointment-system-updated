import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';

export default function TransactionHistoryCard({
  description,
  dateLabel,
  amount = 0,
  type = 'debit',
  status,
  method,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const isCredit = String(type).toLowerCase() === 'credit' || Number(amount) > 0 && type === 'refund';

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View
        style={[
          styles.iconBox,
          { backgroundColor: isCredit ? t.successBg : t.errorBg },
        ]}
      >
        <Ionicons
          name={isCredit ? 'arrow-down-outline' : 'arrow-up-outline'}
          size={20}
          color={isCredit ? t.success : t.error}
        />
      </View>

      <View style={styles.info}>
        <Text style={[styles.desc, { color: t.heading }]} numberOfLines={1}>
          {description || 'Transaction'}
        </Text>
        <Text style={[styles.meta, { color: t.secondaryText }]}>
          {[dateLabel, method ? String(method).toUpperCase() : null, status].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <Text style={[styles.amount, { color: isCredit ? t.success : t.heading }]}>
        {isCredit ? `+ ${formatINR(Math.abs(amount))}` : `- ${formatINR(Math.abs(amount))}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1 },
  desc: { fontSize: 14, fontWeight: '600' },
  meta: { fontSize: 12, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '700' },
});
