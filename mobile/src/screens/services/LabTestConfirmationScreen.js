import React from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { PaymentActionButton, getPaymentTokens, formatINR } from '../../components/payment';

const LabTestConfirmationScreen = ({ navigation, route }) => {
  const { cart = [], total = 0, paymentMethod = 'razorpay', bookingId } = route.params || {};
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor={t.background}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: Math.max(insets.top, 20) + 16,
            paddingBottom: Math.max(insets.bottom, 24) + 16,
          },
        ]}
      >
        <View style={styles.hero}>
          <View style={[styles.iconCircle, { backgroundColor: t.successBg }]}>
            <Ionicons name="checkmark-circle" size={48} color={t.success} />
          </View>
          <Text style={[styles.title, { color: t.heading }]}>Lab Booking Confirmed</Text>
          <Text style={[styles.subtitle, { color: t.secondaryText }]}>
            Your home collection test request has been registered cleanly.
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: t.card, borderColor: t.border }]}>
          <View style={styles.row}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Booking ID</Text>
            <Text style={[styles.value, { color: t.heading }]} numberOfLines={1}>
              {bookingId || '-'}
            </Text>
          </View>
          <View style={[styles.row, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Tests Selected</Text>
            <Text style={[styles.value, { color: t.heading }]}>{cart.length}</Text>
          </View>
          <View style={[styles.row, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Payment</Text>
            <Text style={[styles.value, { color: t.success }]}>
              {paymentMethod === 'cod'
                ? `Pay at collection (${formatINR(total)})`
                : formatINR(total)}
            </Text>
          </View>
          <View style={[styles.row, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Text style={[styles.label, { color: t.secondaryText }]}>Sample Collection</Text>
            <Text style={[styles.value, { color: t.primary }]}>Free Home Pickup</Text>
          </View>
        </View>

        <View style={[styles.infoBox, { backgroundColor: t.primaryTint, borderColor: t.border }]}>
          <Ionicons name="information-circle-outline" size={20} color={t.primary} />
          <Text style={[styles.infoText, { color: t.heading }]}>
            Keep your Booking ID ready for technician verification and lab report updates.
          </Text>
        </View>

        <View style={styles.actions}>
          <PaymentActionButton
            label="View My Reports"
            iconName="document-text-outline"
            onPress={() => navigation.navigate('Records')}
          />
          <PaymentActionButton
            label="Return to Home"
            variant="secondary"
            iconName="home-outline"
            onPress={() => navigation.reset({ index: 0, routes: [{ name: 'Main' }] })}
          />
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16 },
  hero: { alignItems: 'center', marginBottom: 24 },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 22, fontWeight: '700', marginBottom: 6 },
  subtitle: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    marginBottom: 16,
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
  infoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 24,
  },
  infoText: { flex: 1, fontSize: 13, lineHeight: 19 },
  actions: { gap: 12 },
});

export default LabTestConfirmationScreen;
