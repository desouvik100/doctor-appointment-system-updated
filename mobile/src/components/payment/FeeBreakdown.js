import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';

export default function FeeBreakdown({
  consultationFee = 0,
  platformFee = 0,
  gst = 0,
  discount = 0,
  walletDeduction = 0,
  finalPayable = 0,
  feeLabel = 'Consultation Fee',
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <Text style={[styles.heading, { color: t.heading }]}>Price Breakdown</Text>

      <View style={styles.row}>
        <Text style={[styles.label, { color: t.secondaryText }]}>{feeLabel}</Text>
        <Text style={[styles.value, { color: t.heading }]}>{formatINR(consultationFee)}</Text>
      </View>

      <View style={styles.row}>
        <Text style={[styles.label, { color: t.secondaryText }]}>Platform & Booking Fee</Text>
        <Text style={[styles.value, { color: t.heading }]}>{formatINR(platformFee)}</Text>
      </View>

      {gst > 0 ? (
        <View style={styles.row}>
          <Text style={[styles.label, { color: t.secondaryText }]}>Applicable Taxes (GST)</Text>
          <Text style={[styles.value, { color: t.heading }]}>{formatINR(gst)}</Text>
        </View>
      ) : null}

      {discount > 0 ? (
        <View style={styles.row}>
          <Text style={[styles.label, { color: t.success }]}>Coupon Discount</Text>
          <Text style={[styles.value, { color: t.success }]}>- {formatINR(discount)}</Text>
        </View>
      ) : null}

      {walletDeduction > 0 ? (
        <View style={styles.row}>
          <Text style={[styles.label, { color: t.primary }]}>Wallet Contribution</Text>
          <Text style={[styles.value, { color: t.primary }]}>- {formatINR(walletDeduction)}</Text>
        </View>
      ) : null}

      <View style={[styles.divider, { backgroundColor: t.border }]} />

      <View style={styles.totalRow}>
        <Text style={[styles.totalLabel, { color: t.heading }]}>Total Payable</Text>
        <Text style={[styles.totalValue, { color: t.primary }]}>{formatINR(finalPayable)}</Text>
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
  heading: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  label: { fontSize: 14 },
  value: { fontSize: 14, fontWeight: '600' },
  divider: { height: 1, marginVertical: 10 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 2,
  },
  totalLabel: { fontSize: 16, fontWeight: '700' },
  totalValue: { fontSize: 18, fontWeight: '700' },
});
