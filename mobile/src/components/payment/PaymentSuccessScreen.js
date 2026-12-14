import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';
import PaymentActionButton from './PaymentActionButton';

export default function PaymentSuccessScreen({
  title = 'Payment Confirmed',
  subtitle = 'Your payment has been verified and your booking is confirmed.',
  amount = 0,
  transactionRef,
  paymentMethod,
  dateTimeLabel,
  bookingRef,
  queueNumber,
  viewAppointmentLabel = 'View Appointment',
  downloadReceiptLabel = 'View / Download Receipt',
  onDownloadReceipt,
  onViewAppointment,
  onReturnHome,
  children,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();

  const rows = [
    { label: 'Verified Amount', value: formatINR(amount), highlight: true },
    transactionRef ? { label: 'Transaction Reference', value: transactionRef } : null,
    paymentMethod ? { label: 'Payment Method', value: String(paymentMethod).toUpperCase() } : null,
    dateTimeLabel ? { label: 'Date & Time', value: dateTimeLabel } : null,
    bookingRef ? { label: 'Booking Reference', value: bookingRef } : null,
    queueNumber ? { label: 'Confirmed Queue Token', value: `#${queueNumber}` } : null,
  ].filter(Boolean);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: t.background }}
      contentContainerStyle={[
        styles.scroll,
        {
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: Math.max(insets.bottom, 24) + 16,
        },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.hero}>
        <View style={[styles.checkCircle, { backgroundColor: t.successBg }]}>
          <Ionicons name="checkmark-circle" size={48} color={t.success} />
        </View>
        <Text style={[styles.title, { color: t.heading }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: t.secondaryText }]}>{subtitle}</Text>
      </View>

      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
        {rows.map((item, idx) => (
          <View
            key={item.label}
            style={[
              styles.row,
              idx > 0 && { borderTopWidth: 1, borderTopColor: t.border },
            ]}
          >
            <Text style={[styles.label, { color: t.secondaryText }]}>{item.label}</Text>
            <Text
              style={[
                styles.value,
                { color: item.highlight ? t.success : t.heading },
              ]}
              numberOfLines={1}
            >
              {item.value}
            </Text>
          </View>
        ))}
      </View>

      {children}

      <View style={styles.actions}>
        {onDownloadReceipt ? (
          <PaymentActionButton
            label={downloadReceiptLabel}
            variant="secondary"
            iconName="receipt-outline"
            onPress={onDownloadReceipt}
          />
        ) : null}
        {onViewAppointment ? (
          <PaymentActionButton
            label={viewAppointmentLabel}
            variant="primary"
            iconName="calendar-outline"
            onPress={onViewAppointment}
          />
        ) : null}
        {onReturnHome ? (
          <PaymentActionButton
            label="Return to Home"
            variant="secondary"
            iconName="home-outline"
            onPress={onReturnHome}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 20, paddingBottom: 40 },
  hero: { alignItems: 'center', marginTop: 16, marginBottom: 24 },
  checkCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 6 },
  subtitle: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  label: { fontSize: 14 },
  value: { fontSize: 14, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  actions: { gap: 12 },
});
