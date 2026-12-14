import React from 'react';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from './paymentTheme';

export default function CouponInput({
  code,
  onChangeCode,
  appliedCoupon,
  discount = 0,
  loading = false,
  error = '',
  onApply,
  onRemove,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  if (appliedCoupon) {
    return (
      <View
        style={[
          styles.appliedCard,
          { backgroundColor: t.successBg, borderColor: t.success },
        ]}
      >
        <View style={styles.appliedLeft}>
          <Ionicons name="pricetag" size={18} color={t.success} />
          <View>
            <Text style={[styles.appliedCode, { color: t.heading }]}>
              {appliedCoupon.code} applied
            </Text>
            <Text style={[styles.appliedSavings, { color: t.success }]}>
              You save {formatINR(discount)}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          onPress={onRemove}
          style={styles.removeBtn}
          accessibilityRole="button"
          accessibilityLabel="Remove coupon"
        >
          <Ionicons name="close-circle" size={22} color={t.secondaryText} />
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
      <View style={styles.row}>
        <Ionicons name="pricetag-outline" size={18} color={t.primary} />
        <TextInput
          style={[styles.input, { color: t.heading }]}
          placeholder="Enter promo or coupon code"
          placeholderTextColor={t.secondaryText}
          value={code}
          onChangeText={onChangeCode}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <TouchableOpacity
          style={[
            styles.applyBtn,
            { backgroundColor: t.primary, opacity: loading || !code?.trim() ? 0.6 : 1 },
          ]}
          onPress={onApply}
          disabled={loading || !code?.trim()}
          accessibilityRole="button"
        >
          {loading ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.applyText}>Apply</Text>
          )}
        </TouchableOpacity>
      </View>
      {error ? <Text style={[styles.errorText, { color: t.error }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 16,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  input: { flex: 1, fontSize: 15, fontWeight: '500', paddingVertical: 8 },
  applyBtn: {
    minWidth: 78,
    minHeight: 44,
    borderRadius: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  errorText: { fontSize: 12, marginTop: 6, marginLeft: 28 },
  appliedCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
  },
  appliedLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  appliedCode: { fontSize: 14, fontWeight: '700' },
  appliedSavings: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  removeBtn: { minWidth: 48, minHeight: 48, alignItems: 'flex-end', justifyContent: 'center' },
});
