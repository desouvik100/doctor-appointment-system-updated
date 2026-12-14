import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
  Modal,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import apiClient from '../../services/api/apiClient';
import { getBalance, getTransactions } from '../../services/api/walletService';
import { getPaymentConfig } from '../../services/paymentService';
import PendingPayments from '../../components/common/PendingPayments';
import { EmptyState } from '../../components/common';
import {
  TransactionHistoryCard,
  PaymentActionButton,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const QUICK_AMOUNTS = [100, 200, 500, 1000, 2000];

const WalletScreen = ({ navigation, route }) => {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();

  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveTopupAllowed, setLiveTopupAllowed] = useState(true);
  const [addMoneyVisible, setAddMoneyVisible] = useState(route?.params?.action === 'addMoney');
  const [addAmount, setAddAmount] = useState('');
  const [adding, setAdding] = useState(false);
  const [revision, setRevision] = useState(0);

  const attempt = useRef({});
  const paying = useRef(false);

  const fetchWallet = useCallback(async () => {
    try {
      const [balRes, txnRes, cfg] = await Promise.all([
        getBalance(),
        getTransactions(),
        getPaymentConfig(),
      ]);
      setBalance(Number(balRes?.balance || 0));
      setTransactions(Array.isArray(txnRes?.transactions) ? txnRes.transactions : []);
      if (cfg.liveMode && !cfg.enableLiveWalletTopup) {
        setLiveTopupAllowed(false);
      } else {
        setLiveTopupAllowed(true);
      }
    } catch {
      // Keep prior view cleanly
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchWallet();
    }, [fetchWallet])
  );

  const handleAddMoney = async () => {
    if (paying.current) return;
    if (!liveTopupAllowed) {
      Alert.alert(
        'Wallet Top-Up Restricted',
        'Live wallet funding will be enabled once merchant wallet eligibility is verified.'
      );
      return;
    }

    const amountPaise = Math.round(Number(addAmount) * 100);
    if (
      !/^\d+(\.\d{1,2})?$/.test(addAmount.trim()) ||
      amountPaise < 1000 ||
      amountPaise > 5000000
    ) {
      Alert.alert('Invalid Amount', 'Enter ₹10 to ₹50,000 with up to two decimal places.');
      return;
    }

    paying.current = true;
    setAdding(true);
    try {
      const payload = { purpose: 'wallet', method: 'razorpay', amountPaise };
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
      setRevision((v) => v + 1);
      setAddMoneyVisible(false);
      if (data.url) {
        await Linking.openURL(data.url);
      }
    } catch (error) {
      Alert.alert(
        'Wallet Top-up',
        error?.response?.data?.message || error?.message || 'Unable to start wallet top-up.'
      );
    } finally {
      paying.current = false;
      setAdding(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: t.background }]}>
        <ActivityIndicator size="large" color={t.primary} />
      </View>
    );
  }

  const totalCredits = transactions
    .filter((tx) => tx.type === 'credit')
    .reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0);
  const totalDebits = transactions
    .filter((tx) => tx.type !== 'credit')
    .reduce((sum, tx) => sum + Math.abs(Number(tx.amount || 0)), 0);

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
        >
          <Ionicons name="arrow-back" size={20} color={t.heading} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: t.heading }]}>Health Wallet</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 32 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchWallet();
            }}
            tintColor={t.primary}
          />
        }
      >
        <View style={[styles.balanceCard, { backgroundColor: t.primary }]}>
          <Text style={styles.balanceLabel}>Available Balance</Text>
          <Text style={styles.balanceAmount}>{formatINR(balance)}</Text>
          <Text style={styles.balanceSubtext}>
            Usable on doctor consultations and lab tests
          </Text>
          <TouchableOpacity
            style={[styles.addMoneyBtn, !liveTopupAllowed && { opacity: 0.7 }]}
            onPress={() => {
              if (!liveTopupAllowed) {
                Alert.alert(
                  'Live Wallet Funding Unavailable',
                  'Refund credits and existing balance remain active. New live wallet top-ups await merchant eligibility approval.'
                );
                return;
              }
              setAddMoneyVisible(true);
            }}
            accessibilityRole="button"
          >
            <Ionicons name="add-circle-outline" size={18} color={t.primary} />
            <Text style={[styles.addMoneyBtnText, { color: t.primary }]}>Add Money</Text>
          </TouchableOpacity>
        </View>

        <PendingPayments purpose="wallet" revision={revision} onConfirmed={fetchWallet} />

        <View style={styles.statsRow}>
          <View style={[styles.statCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Ionicons name="arrow-down-circle-outline" size={22} color={t.success} />
            <Text style={[styles.statValue, { color: t.heading }]}>{formatINR(totalCredits)}</Text>
            <Text style={[styles.statLabel, { color: t.secondaryText }]}>Credited</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: t.card, borderColor: t.border }]}>
            <Ionicons name="arrow-up-circle-outline" size={22} color={t.primary} />
            <Text style={[styles.statValue, { color: t.heading }]}>{formatINR(totalDebits)}</Text>
            <Text style={[styles.statLabel, { color: t.secondaryText }]}>Spent</Text>
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: t.heading }]}>Wallet Ledger</Text>

        {transactions.length === 0 ? (
          <EmptyState
            icon="wallet-outline"
            title="No wallet transactions yet"
            message="Refund credits and wallet payments will appear here."
          />
        ) : (
          transactions.map((txn, idx) => (
            <TransactionHistoryCard
              key={txn._id || `${txn.createdAt}-${idx}`}
              description={txn.description}
              dateLabel={
                txn.createdAt
                  ? new Date(txn.createdAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : ''
              }
              amount={txn.amount}
              type={txn.type}
            />
          ))
        )}
      </ScrollView>

      <Modal
        visible={addMoneyVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAddMoneyVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View
            style={[
              styles.modalSheet,
              { backgroundColor: t.card, paddingBottom: Math.max(insets.bottom, 20) },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: t.heading }]}>Add Money to Wallet</Text>
              <TouchableOpacity
                onPress={() => setAddMoneyVisible(false)}
                style={styles.modalClose}
                accessibilityRole="button"
              >
                <Ionicons name="close" size={22} color={t.heading} />
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSubtitle, { color: t.secondaryText }]}>
              Enter an amount between ₹10 and ₹50,000
            </Text>

            <View
              style={[styles.amountInput, { backgroundColor: t.cardAlt, borderColor: t.border }]}
            >
              <Text style={[styles.rupeeSign, { color: t.heading }]}>₹</Text>
              <TextInput
                style={[styles.amountField, { color: t.heading }]}
                placeholder="0"
                placeholderTextColor={t.secondaryText}
                keyboardType="decimal-pad"
                value={addAmount}
                onChangeText={setAddAmount}
              />
            </View>

            <View style={styles.quickAmounts}>
              {QUICK_AMOUNTS.map((amt) => {
                const active = addAmount === String(amt);
                return (
                  <TouchableOpacity
                    key={amt}
                    style={[
                      styles.quickAmtBtn,
                      {
                        backgroundColor: active ? t.primaryTint : t.cardAlt,
                        borderColor: active ? t.primary : t.border,
                      },
                    ]}
                    onPress={() => setAddAmount(String(amt))}
                  >
                    <Text
                      style={[
                        styles.quickAmtText,
                        { color: active ? t.primary : t.heading },
                      ]}
                    >
                      ₹{amt}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <PaymentActionButton
              label="Proceed to Razorpay"
              iconName="lock-closed-outline"
              loading={adding}
              onPress={handleAddMoney}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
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
  scrollContent: { padding: 16 },
  balanceCard: {
    borderRadius: 18,
    padding: 24,
    marginBottom: 16,
    alignItems: 'center',
  },
  balanceLabel: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginBottom: 6 },
  balanceAmount: { fontSize: 38, fontWeight: '700', color: '#FFFFFF', marginBottom: 6 },
  balanceSubtext: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.85)',
    marginBottom: 16,
    textAlign: 'center',
  },
  addMoneyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 12,
  },
  addMoneyBtnText: { fontSize: 15, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  statCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 6,
  },
  statValue: { fontSize: 17, fontWeight: '700' },
  statLabel: { fontSize: 12 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 12 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  modalClose: { width: 48, height: 48, alignItems: 'flex-end', justifyContent: 'center' },
  modalSubtitle: { fontSize: 13, marginBottom: 16 },
  amountInput: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  rupeeSign: { fontSize: 22, fontWeight: '700', marginRight: 6 },
  amountField: { flex: 1, fontSize: 24, fontWeight: '700', paddingVertical: 12 },
  quickAmounts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  quickAmtBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  quickAmtText: { fontSize: 14, fontWeight: '600' },
});

export default WalletScreen;
