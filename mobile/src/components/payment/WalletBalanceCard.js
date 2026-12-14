import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';

export default function WalletBalanceCard({
  balance = 0,
  useWallet = false,
  onToggleWallet,
  payableAmount = 0,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const canUse = Number(balance) > 0 && Number(payableAmount) > 0;
  const coversFull = Number(balance) >= Number(payableAmount);

  return (
    <TouchableOpacity
      style={[
        styles.card,
        {
          backgroundColor: t.card,
          borderColor: useWallet ? t.primary : t.border,
          borderWidth: useWallet ? 2 : 1,
        },
      ]}
      onPress={canUse ? onToggleWallet : undefined}
      disabled={!canUse}
      activeOpacity={0.8}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: useWallet, disabled: !canUse }}
    >
      <View style={[styles.iconBox, { backgroundColor: t.primaryTint }]}>
        <Ionicons name="wallet-outline" size={22} color={t.primary} />
      </View>
      <View style={styles.info}>
        <Text style={[styles.title, { color: t.heading }]}>Use HealthSync Wallet</Text>
        <Text style={[styles.sub, { color: t.secondaryText }]}>
          Available balance: {formatINR(balance)}
          {canUse ? (coversFull ? ' (Covers full amount)' : ' (Partial payment supported)') : ''}
        </Text>
      </View>
      <View
        style={[
          styles.checkbox,
          {
            borderColor: useWallet ? t.primary : t.secondaryText,
            backgroundColor: useWallet ? t.primary : 'transparent',
          },
        ]}
      >
        {useWallet ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  info: { flex: 1 },
  title: { fontSize: 15, fontWeight: '600' },
  sub: { fontSize: 13, marginTop: 2 },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
