import React, { useCallback, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import apiClient from '../../services/api/apiClient';
import { useTheme } from '../../context/ThemeContext';

export default function PendingPayments({ purpose, revision, onConfirmed }) {
  const [orders, setOrders] = useState([]);
  const [message, setMessage] = useState('');
  const { colors } = useTheme();

  useFocusEffect(useCallback(() => {
    let active = true;
    const refresh = async () => {
      try {
        const { data } = await apiClient.get('/patient-checkout/pending', {
          params: { purpose, _rev: revision },
        });
        if (active) setOrders(data);
      } catch {
        if (active) setMessage('Payment history unavailable. Reopen this screen to retry.');
      }
    };
    refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      active = false;
      listener.remove();
    };
  }, [purpose, revision]));

  const check = async id => {
    try {
      const { data } = await apiClient.post('/patient-checkout/' + id + '/confirm');
      if (data.status === 'confirmed') {
        setOrders(prev => prev.filter(row => row._id !== id));
        setMessage('Payment verified.');
        onConfirmed?.(data);
      } else {
        setMessage('Payment status: ' + data.status);
      }
    } catch {
      setMessage('Verification unavailable. Check again before paying.');
    }
  };

  return (
    <View>
      {orders.map(order => (
        <View key={order._id} style={{ padding: 16, backgroundColor: colors.surface }}>
          <Text style={{ color: colors.textPrimary }}>Pending payment · ₹{order.amount / 100}</Text>
          <Text accessibilityRole="button" onPress={() => check(order._id)} style={{ paddingVertical: 10, color: colors.primary }}>
            Check payment status
          </Text>
          <Text accessibilityRole="link" onPress={() => Linking.openURL(order.url).catch(() => setMessage('Unable to open checkout.'))} style={{ color: colors.primary }}>
            Reopen Razorpay
          </Text>
        </View>
      ))}
      {message ? <Text style={{ color: colors.textSecondary }}>{message}</Text> : null}
    </View>
  );
}
