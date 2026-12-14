import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import { getBalance } from '../../services/api/walletService';
import { getPaymentHistory } from '../../services/paymentService';
import {
  UpiAppIcon,
  TransactionHistoryCard,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const SUPPORTED_UPI = [
  { id: 'gpay', name: 'Google Pay' },
  { id: 'phonepe', name: 'PhonePe' },
  { id: 'paytm', name: 'Paytm' },
  { id: 'bhim', name: 'BHIM' },
];

const PaymentMethodsScreen = ({ navigation }) => {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();
  const { subscribe, isConnected } = useSocket();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [walletBalance, setWalletBalance] = useState(0);
  const [payments, setPayments] = useState([]);

  const fetchData = useCallback(async () => {
    try {
      const [balanceData, historyData] = await Promise.all([
        getBalance().catch(() => ({ balance: 0 })),
        getPaymentHistory().catch(() => ({ payments: [] })),
      ]);
      setWalletBalance(Number(balanceData?.balance || 0));
      setPayments(Array.isArray(historyData?.payments) ? historyData.payments : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    if (!isConnected) return;
    const unsub = subscribe(SOCKET_EVENTS.WALLET_TRANSACTION, (data) => {
      if (data?.balance !== undefined) setWalletBalance(Number(data.balance));
      fetchData();
    });
    return () => unsub();
  }, [isConnected, subscribe, fetchData]);

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: t.background }]}>
        <ActivityIndicator size="large" color={t.primary} />
      </View>
    );
  }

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
          onPress={() => navigation.goBack()}
          style={[styles.backBtn, { backgroundColor: t.cardAlt, borderColor: t.border }]}
          accessibilityRole="button"
        >
          <Ionicons name="arrow-back" size={20} color={t.heading} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: t.heading }]}>Payments & Methods</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 32 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await fetchData();
              setRefreshing(false);
            }}
            tintColor={t.primary}
          />
        }
      >
        <View style={[styles.walletCard, { backgroundColor: t.primary }]}>
          <View style={styles.walletHeader}>
            <Text style={styles.walletLabel}>HealthSync Wallet Balance</Text>
            <Ionicons name="wallet-outline" size={22} color="#FFFFFF" />
          </View>
          <Text style={styles.walletBalance}>{formatINR(walletBalance)}</Text>
          <TouchableOpacity
            style={styles.manageBtn}
            onPress={() => navigation.navigate('Wallet')}
            accessibilityRole="button"
          >
            <Text style={[styles.manageBtnText, { color: t.primary }]}>Manage Wallet</Text>
            <Ionicons name="chevron-forward" size={16} color={t.primary} />
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { color: t.heading }]}>Supported Payment Options</Text>
        <View style={[styles.infoCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <Text style={[styles.infoHeading, { color: t.heading }]}>
            Razorpay Verified Checkout
          </Text>
          <Text style={[styles.infoSub, { color: t.secondaryText }]}>
            HealthSync never stores your card numbers, CVV, or UPI PINs.
          </Text>
          <View style={styles.upiRow}>
            {SUPPORTED_UPI.map((app) => (
              <View
                key={app.id}
                style={[styles.upiTile, { backgroundColor: t.cardAlt, borderColor: t.border }]}
              >
                <UpiAppIcon appId={app.id} size={32} />
                <Text style={[styles.upiName, { color: t.heading }]} numberOfLines={1}>
                  {app.name}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: t.heading }]}>Recent Payments</Text>
        {payments.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Ionicons name="receipt-outline" size={32} color={t.secondaryText} />
            <Text style={[styles.emptyText, { color: t.secondaryText }]}>
              No completed payments yet.
            </Text>
          </View>
        ) : (
          payments.map((p, idx) => (
            <TransactionHistoryCard
              key={p.transactionId || p.id || idx}
              description={p.doctor || 'HealthSync Payment'}
              dateLabel={
                p.date ? new Date(p.date).toLocaleDateString('en-IN') : ''
              }
              amount={p.amount}
              type={String(p.status).includes('REFUND') ? 'credit' : 'debit'}
              status={p.status}
              method={p.method}
            />
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { justifyContent: 'center', alignItems: 'center' },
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
  walletCard: { borderRadius: 18, padding: 20, marginBottom: 20 },
  walletHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  walletLabel: { fontSize: 14, color: 'rgba(255,255,255,0.85)' },
  walletBalance: { fontSize: 34, fontWeight: '700', color: '#FFFFFF', marginBottom: 16 },
  manageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#FFFFFF',
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
  },
  manageBtnText: { fontSize: 14, fontWeight: '700' },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  infoCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 20 },
  infoHeading: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  infoSub: { fontSize: 13, lineHeight: 18, marginBottom: 14 },
  upiRow: { flexDirection: 'row', gap: 8 },
  upiTile: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    alignItems: 'center',
    gap: 6,
  },
  upiName: { fontSize: 11, fontWeight: '600' },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: { fontSize: 14 },
});

export default PaymentMethodsScreen;
