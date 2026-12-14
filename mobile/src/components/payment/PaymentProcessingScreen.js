import React from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens } from './paymentTheme';

export default function PaymentProcessingScreen({
  title = 'Securing your payment',
  subtitle = 'Please do not press Back or close HealthSync while we verify with Razorpay.',
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
        <View style={[styles.iconCircle, { backgroundColor: t.primaryTint }]}>
          <ActivityIndicator size="large" color={t.primary} />
        </View>
        <Text style={[styles.title, { color: t.heading }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: t.secondaryText }]}>{subtitle}</Text>
        <View style={[styles.securityPill, { backgroundColor: t.cardAlt }]}>
          <Ionicons name="shield-checkmark-outline" size={16} color={t.primary} />
          <Text style={[styles.securityText, { color: t.secondaryText }]}>
            Encrypted Razorpay Verification
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 16 },
  securityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  securityText: { fontSize: 12, fontWeight: '600' },
});
