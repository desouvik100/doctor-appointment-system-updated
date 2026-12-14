import React from 'react';
import { View, Text, Share, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';
import PaymentActionButton from './PaymentActionButton';

export default function PaymentReceipt({ receipt }) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  if (!receipt) return null;

  const shareReceipt = async () => {
    try {
      await Share.share({
        message: [
          `HealthSync Payment Receipt`,
          `Receipt No: ${receipt.receiptNumber || '-'}`,
          `Amount Paid: ${formatINR(receipt.amount)}`,
          `Status: ${receipt.status || 'CAPTURED'}`,
          `Payment ID: ${receipt.paymentId || '-'}`,
          `Method: ${String(receipt.method || 'Razorpay').toUpperCase()}`,
          `Doctor: ${receipt.doctorName || '-'}`,
          receipt.queueNumber ? `Queue Token: #${receipt.queueNumber}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      });
    } catch {
      // cancelled
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.top}>
        <View style={[styles.iconBox, { backgroundColor: t.primaryTint }]}>
          <Ionicons name="receipt-outline" size={20} color={t.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: t.heading }]}>Payment Receipt</Text>
          <Text style={[styles.sub, { color: t.secondaryText }]}>{receipt.receiptNumber}</Text>
        </View>
        <Text style={[styles.total, { color: t.success }]}>{formatINR(receipt.amount)}</Text>
      </View>

      <View style={[styles.divider, { backgroundColor: t.border }]} />

      <View style={styles.rows}>
        {receipt.paymentId ? (
          <View style={styles.row}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Transaction ID</Text>
            <Text style={[styles.val, { color: t.heading }]} numberOfLines={1}>{receipt.paymentId}</Text>
          </View>
        ) : null}
        {receipt.method ? (
          <View style={styles.row}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Method</Text>
            <Text style={[styles.val, { color: t.heading }]}>{String(receipt.method).toUpperCase()}</Text>
          </View>
        ) : null}
        {receipt.paidAt ? (
          <View style={styles.row}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Paid On</Text>
            <Text style={[styles.val, { color: t.heading }]}>
              {new Date(receipt.paidAt).toLocaleString('en-IN')}
            </Text>
          </View>
        ) : null}
      </View>

      <PaymentActionButton
        label="Share / Save Receipt"
        variant="secondary"
        iconName="share-outline"
        onPress={shareReceipt}
        style={{ marginTop: 14 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 16 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  total: { fontSize: 17, fontWeight: '700' },
  divider: { height: 1, marginVertical: 12 },
  rows: { gap: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  label: { fontSize: 13 },
  val: { fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
});
