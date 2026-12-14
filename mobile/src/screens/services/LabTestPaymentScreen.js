import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import apiClient from '../../services/api/apiClient';
import PendingPayments from '../../components/common/PendingPayments';
import {
  PaymentMethodCard,
  PaymentActionButton,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const PAYMENT_METHODS = [
  {
    id: 'razorpay',
    label: 'Pay Online via Razorpay',
    sub: 'UPI, Debit/Credit Card, Net Banking',
    iconName: 'card-outline',
  },
  {
    id: 'wallet',
    label: 'HealthSync Wallet',
    sub: 'Pay instantly using available wallet balance',
    iconName: 'wallet-outline',
  },
  {
    id: 'cod',
    label: 'Pay at Sample Collection',
    sub: 'Pay technician via UPI or cash during visit',
    iconName: 'home-outline',
  },
];

const LabTestPaymentScreen = ({ navigation, route }) => {
  const { cart = [], total = 0 } = route.params || {};
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();
  const [selectedMethod, setSelectedMethod] = useState('razorpay');
  const [loading, setLoading] = useState(false);

  const attempt = useRef({});
  const [revision, setRevision] = useState(0);
  const busy = useRef(false);

  const computedTotal = cart.reduce((sum, item) => sum + Number(item.price || 0), 0) || total;

  const confirm = (data) => {
    navigation.replace('LabTestConfirmation', {
      bookingId: data.id,
      total: data.total ?? computedTotal,
      cart: data.items || cart,
      paymentMethod: 'razorpay',
    });
  };

  const handlePay = async () => {
    if (busy.current) return;
    if (!Array.isArray(cart) || cart.length === 0) {
      Alert.alert('Empty Cart', 'Please select at least one lab test.');
      return;
    }

    busy.current = true;
    setLoading(true);
    try {
      const payload = {
        purpose: 'lab',
        method: selectedMethod,
        itemIds: cart.map((item) => item._id),
      };
      const key = JSON.stringify(payload);
      if (attempt.current.key !== key) {
        attempt.current = {
          key,
          id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
        };
      }

      const { data } = await apiClient.post('/patient-checkout', {
        ...payload,
        requestId: attempt.current.id,
      });

      if (data.url) {
        setRevision((value) => value + 1);
        await Linking.openURL(data.url);
      } else {
        navigation.replace('LabTestConfirmation', {
          bookingId: data.id,
          cart,
          total: (data.amount ?? computedTotal * 100) / 100,
          paymentMethod: selectedMethod,
        });
      }
    } catch (error) {
      Alert.alert(
        'Checkout Error',
        error?.response?.data?.message || error?.message || 'Unable to process checkout.'
      );
    } finally {
      busy.current = false;
      setLoading(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor={t.background}
      />

      <View
        style={[
          styles.header,
          {
            backgroundColor: t.card,
            borderBottomColor: t.border,
            paddingTop: Math.max(insets.top, 16) + 6,
          },
        ]}
      >
        <TouchableOpacity
          style={[styles.backBtn, { backgroundColor: t.cardAlt, borderColor: t.border }]}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color={t.heading} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: t.heading }]}>Lab Test Checkout</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 110 },
        ]}
      >
        <View style={[styles.summaryCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.summaryTitle, { color: t.heading }]}>Order Summary</Text>
          {cart.map((item, i) => (
            <View
              key={item._id || i}
              style={[styles.summaryRow, i > 0 && { borderTopWidth: 1, borderTopColor: t.border }]}
            >
              <View style={styles.itemLeft}>
                <Ionicons name="flask-outline" size={16} color={t.primary} />
                <Text style={[styles.summaryItem, { color: t.heading }]} numberOfLines={1}>
                  {item.name}
                </Text>
              </View>
              <Text style={[styles.summaryPrice, { color: t.heading }]}>
                {formatINR(item.price)}
              </Text>
            </View>
          ))}
          <View style={[styles.summaryRow, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Text style={[styles.summaryLabel, { color: t.secondaryText }]}>Home Sample Pickup</Text>
            <Text style={[styles.freeLabel, { color: t.success }]}>FREE</Text>
          </View>
          <View style={[styles.summaryRow, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Text style={[styles.totalLabel, { color: t.heading }]}>Total Payable</Text>
            <Text style={[styles.totalAmount, { color: t.primary }]}>
              {formatINR(computedTotal)}
            </Text>
          </View>
        </View>

        <PendingPayments purpose="lab" revision={revision} onConfirmed={confirm} />

        <Text style={[styles.sectionTitle, { color: t.heading }]}>Select Payment Method</Text>

        {PAYMENT_METHODS.map((method) => (
          <PaymentMethodCard
            key={method.id}
            iconName={method.iconName}
            title={method.label}
            subtitle={method.sub}
            selected={selectedMethod === method.id}
            onPress={() => setSelectedMethod(method.id)}
          />
        ))}
      </ScrollView>

      <View
        style={[
          styles.footer,
          {
            backgroundColor: t.card,
            borderTopColor: t.border,
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <PaymentActionButton
          label={
            selectedMethod === 'cod'
              ? `Confirm Lab Booking (${formatINR(computedTotal)})`
              : `Pay ${formatINR(computedTotal)}`
          }
          iconName={selectedMethod === 'cod' ? 'checkmark-circle-outline' : 'lock-closed-outline'}
          loading={loading}
          onPress={handlePay}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: { padding: 16 },
  summaryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 16,
  },
  summaryTitle: { fontSize: 16, fontWeight: '700', marginBottom: 10 },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 12,
  },
  itemLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  summaryItem: { fontSize: 14, flex: 1 },
  summaryPrice: { fontSize: 14, fontWeight: '600' },
  summaryLabel: { fontSize: 14 },
  freeLabel: { fontSize: 14, fontWeight: '700' },
  totalLabel: { fontSize: 16, fontWeight: '700' },
  totalAmount: { fontSize: 18, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});

export default LabTestPaymentScreen;
