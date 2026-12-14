import React from 'react';
import { TouchableOpacity, Text, ActivityIndicator, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens } from './paymentTheme';

export default function PaymentActionButton({
  label,
  loading = false,
  disabled = false,
  variant = 'primary',
  iconName = 'lock-closed-outline',
  onPress,
  style,
}) {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const isPrimary = variant === 'primary';

  return (
    <TouchableOpacity
      style={[
        styles.button,
        isPrimary
          ? { backgroundColor: t.primary }
          : { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: t.border },
        (disabled || loading) && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      accessibilityRole="button"
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? '#FFFFFF' : t.primary} />
      ) : (
        <View style={styles.content}>
          {iconName ? (
            <Ionicons
              name={iconName}
              size={18}
              color={isPrimary ? '#FFFFFF' : t.heading}
              style={styles.icon}
            />
          ) : null}
          <Text style={[styles.label, { color: isPrimary ? '#FFFFFF' : t.heading }]}>
            {label}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  content: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  icon: { marginRight: 8 },
  label: { fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
