import React, { useCallback, useState } from 'react';
import { AppState, Linking, Text, View, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '../../services/api/apiClient';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentTokens, formatINR } from '../payment/paymentTheme';

export default function PendingPayments({ purpose, revision, onConfirmed }) {
  const [orders, setOrders] = useState([]);
  const [checkingId, setCheckingId] = useState(null);
  const [message, setMessage] = useState('');
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const refresh = async () => {
        try {
          const { data } = await apiClient.get('/patient-checkout/pending', {
            params: { purpose, _rev: revision },
          });
          if (active) setOrders(Array.isArray(data) ? data : []);
        } catch {
          if (active) setMessage('Unable to check pending payments right now. Pull to refresh.');
        }
      };
      refresh();
      const listener = AppState.addEventListener('change', (state) => {
        if (state === 'active') refresh();
      });
      return () => {
        active = false;
        listener.remove();
      };
    }, [purpose, revision])
  );

  const check = async (id) => {
    setCheckingId(id);
    try {
      const { data } = await apiClient.post(`/patient-checkout/${id}/confirm`);
      if (data.status === 'confirmed') {
        setOrders((prev) => prev.filter((row) => row._id !== id));
        setMessage('Payment confirmed.');
        onConfirmed?.(data);
      } else {
        setMessage(`Current status: ${data.status}. Please wait a moment before paying again.`);
      }
    } catch {
      setMessage('Verification temporarily unavailable. Please check again before retrying.');
    } finally {
      setCheckingId(null);
    }
  };

  if (orders.length === 0 && !message) return null;

  return (
    <View style={styles.wrap}>
      {orders.map((order) => (
        <View
          key={order._id}
          style={[styles.card, { backgroundColor: t.warningBg, borderColor: t.warning }]}
        >
          <View style={styles.topRow}>
            <Ionicons name="time-outline" size={20} color={t.warning} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: t.heading }]}>
                Pending Payment · {formatINR((order.amount || 0) / 100)}
              </Text>
              <Text style={[styles.sub, { color: t.secondaryText }]}>
                We're confirming your payment. Please don't pay again.
              </Text>
            </View>
          </View>
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.btnPrimary, { backgroundColor: t.primary }]}
              onPress={() => check(order._id)}
              disabled={checkingId === order._id}
              accessibilityRole="button"
            >
              {checkingId === order._id ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.btnPrimaryText}>Check Payment Status</Text>
              )}
            </TouchableOpacity>
            {order.url ? (
              <TouchableOpacity
                style={[styles.btnOutline, { borderColor: t.border, backgroundColor: t.card }]}
                onPress={() =>
                  Linking.openURL(order.url).catch(() => setMessage('Unable to open checkout link.'))
                }
                accessibilityRole="link"
              >
                <Text style={[styles.btnOutlineText, { color: t.heading }]}>Reopen Checkout</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ))}
      {message ? <Text style={[styles.msg, { color: t.secondaryText }]}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 14, gap: 10 },
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    gap: 12,
  },
  topRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { fontSize: 14, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  actions: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  btnPrimary: {
    minHeight: 48,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimaryText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  btnOutline: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOutlineText: { fontSize: 13, fontWeight: '600' },
  msg: { fontSize: 13 },
});
