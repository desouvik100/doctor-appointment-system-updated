import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';
import PaymentActionButton from './PaymentActionButton';

export default function PaymentPendingScreen({
  amount,
  checking = false,
  onCheckStatus,
  onRetry,
  onShareLink,
  onGoBack,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.iconBox, { backgroundColor: t.warningBg }]}>
          <Ionicons name="time-outline" size={44} color={t.warning} />
        </View>
        <Text style={[styles.title, { color: t.heading }]}>Payment Verification Pending</Text>
        <Text style={[styles.message, { color: t.secondaryText }]}>
          We're confirming your payment. Please don't pay again.
        </Text>
        {amount ? (
          <View style={[styles.amountPill, { backgroundColor: t.cardAlt }]}>
            <Text style={[styles.amountText, { color: t.heading }]}>
              Pending Amount: {formatINR(amount)}
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {onCheckStatus ? (
            <PaymentActionButton
              label="Check Payment Status"
              iconName="refresh-outline"
              loading={checking}
              onPress={onCheckStatus}
            />
          ) : null}
          {onRetry ? (
            <PaymentActionButton
              label="Retry Safely"
              variant="secondary"
              iconName="card-outline"
              onPress={onRetry}
            />
          ) : null}
          {onShareLink ? (
            <PaymentActionButton
              label="Share Payment Link"
              variant="secondary"
              iconName="share-social-outline"
              onPress={onShareLink}
            />
          ) : null}
          {onGoBack ? (
            <PaymentActionButton
              label="Go to Appointments"
              variant="secondary"
              iconName="calendar-outline"
              onPress={onGoBack}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 20 },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  iconBox: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  message: { fontSize: 15, lineHeight: 22, textAlign: 'center', marginBottom: 16 },
  amountPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginBottom: 20,
  },
  amountText: { fontSize: 14, fontWeight: '600' },
  actions: { width: '100%', gap: 12 },
});
