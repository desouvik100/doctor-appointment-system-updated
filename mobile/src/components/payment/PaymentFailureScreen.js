import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens } from './paymentTheme';
import PaymentActionButton from './PaymentActionButton';

export default function PaymentFailureScreen({
  title = 'Payment Not Completed',
  message = 'No charge was confirmed for this booking. You can safely retry or choose another payment method.',
  onRetry,
  onCheckStatus,
  onGoBack,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.iconBox, { backgroundColor: t.errorBg }]}>
          <Ionicons name="alert-circle" size={44} color={t.error} />
        </View>
        <Text style={[styles.title, { color: t.heading }]}>{title}</Text>
        <Text style={[styles.message, { color: t.secondaryText }]}>{message}</Text>

        <View style={styles.actions}>
          {onRetry ? (
            <PaymentActionButton
              label="Retry Payment"
              iconName="refresh-outline"
              onPress={onRetry}
            />
          ) : null}
          {onCheckStatus ? (
            <PaymentActionButton
              label="Check Payment Status"
              variant="secondary"
              iconName="shield-checkmark-outline"
              onPress={onCheckStatus}
            />
          ) : null}
          {onGoBack ? (
            <PaymentActionButton
              label="Change Method or Cancel"
              variant="secondary"
              iconName="arrow-back-outline"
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
  message: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 24 },
  actions: { width: '100%', gap: 12 },
});
