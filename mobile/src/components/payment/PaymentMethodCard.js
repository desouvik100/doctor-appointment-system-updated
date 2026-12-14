import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens } from './paymentTheme';

export default function PaymentMethodCard({
  iconName = 'card-outline',
  title,
  subtitle,
  badge,
  selected = false,
  disabled = false,
  onPress,
  children,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  return (
    <TouchableOpacity
      style={[
        styles.card,
        {
          backgroundColor: t.card,
          borderColor: selected ? t.primary : t.border,
          borderWidth: selected ? 2 : 1,
          opacity: disabled ? 0.55 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled }}
    >
      <View style={styles.topRow}>
        <View style={[styles.iconBox, { backgroundColor: selected ? t.primaryTint : t.cardAlt }]}>
          <Ionicons name={iconName} size={22} color={selected ? t.primary : t.secondaryText} />
        </View>
        <View style={styles.textWrap}>
          <View style={styles.titleRow}>
            <Text style={[styles.title, { color: t.heading }]}>{title}</Text>
            {badge ? (
              <View style={[styles.badge, { backgroundColor: t.primaryTint }]}>
                <Text style={[styles.badgeText, { color: t.primary }]}>{badge}</Text>
              </View>
            ) : null}
          </View>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: t.secondaryText }]}>{subtitle}</Text>
          ) : null}
        </View>
        <View style={[styles.radio, { borderColor: selected ? t.primary : t.secondaryText }]}>
          {selected ? <View style={[styles.radioInner, { backgroundColor: t.primary }]} /> : null}
        </View>
      </View>
      {children ? <View style={styles.extra}>{children}</View> : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    minHeight: 72,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { fontSize: 15, fontWeight: '600' },
  subtitle: { fontSize: 13, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioInner: { width: 12, height: 12, borderRadius: 6 },
  extra: { marginTop: 12, paddingTop: 12 },
});
