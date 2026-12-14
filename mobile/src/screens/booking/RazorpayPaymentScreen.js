import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  Alert,
  TouchableOpacity,
  Linking,
  BackHandler,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { getAuthToken } from '../../services/api/apiClient';
import {
  reconcilePayment,
  getCheckoutFallbackUrl,
  PAYMENT_STATES,
} from '../../services/paymentService';
import {
  PaymentProcessingScreen,
  PaymentPendingScreen,
  PaymentFailureScreen,
  getPaymentTokens,
} from '../../components/payment';

const RazorpayPaymentScreen = ({ navigation, route }) => {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();
  const {
    orderId,
    amount,
    appointmentId,
    doctor,
    date,
    time,
    consultationWindow,
    queueNumber,
    consultationType,
    patient,
    method,
    upiApp,
  } = route.params || {};

  const [phase, setPhase] = useState('webview');
  const [authToken, setAuthToken] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [failureMessage, setFailureMessage] = useState('');
  const webViewRef = useRef(null);

  useEffect(() => {
    getAuthToken()
      .then((token) => setAuthToken(token))
      .catch(() => {});
  }, []);

  const verifyWithServer = useCallback(async () => {
    if (!appointmentId) {
      setPhase('failed');
      setFailureMessage('Booking reference is missing. Please return to appointments.');
      return;
    }

    setPhase('verifying');
    setCheckingStatus(true);
    try {
      const result = await reconcilePayment(appointmentId);
      if (result.verified) {
        if (result.slotExpiredNeedsResolution) {
          setPhase('failed');
          setFailureMessage(
            'Payment was captured after your reserved slot expired and was booked by another patient. Please contact support or request an immediate refund.'
          );
          return;
        }
        navigation.replace('BookingConfirmation', {
          booking: {
            id: appointmentId,
            doctor,
            date,
            time,
            consultationWindow,
            queueNumber: result.appointment?.queueNumber || queueNumber,
            consultationType,
            patient,
            amount: result.paymentDetails?.amount || amount,
            paymentMethod: result.paymentDetails?.method || method || 'razorpay',
            paymentId: result.paymentDetails?.paymentId || null,
            paidAt: result.paymentDetails?.paidAt || new Date().toISOString(),
          },
        });
        return;
      }

      if (
        result.canonicalStatus === PAYMENT_STATES.FAILED ||
        result.canonicalStatus === PAYMENT_STATES.CANCELLED
      ) {
        setPhase('failed');
        setFailureMessage(result.message || 'Payment could not be completed.');
      } else {
        setPhase('pending');
      }
    } catch (err) {
      setPhase('pending');
    } finally {
      setCheckingStatus(false);
    }
  }, [appointmentId, navigation, doctor, date, time, consultationWindow, queueNumber, consultationType, patient, amount, method]);

  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (!url?.startsWith('healthsync://')) return;
      if (url.includes('payment-success') || url.includes('payment-pending')) {
        verifyWithServer();
      } else if (url.includes('payment-failed')) {
        setPhase('failed');
        setFailureMessage('Payment was cancelled before completion. No charge was confirmed.');
      }
    });
    return () => sub.remove();
  }, [verifyWithServer]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (phase === 'verifying') return true;
      if (phase === 'webview') {
        Alert.alert('Cancel Payment?', 'Are you sure you want to leave checkout?', [
          { text: 'Stay', style: 'cancel' },
          { text: 'Leave', style: 'destructive', onPress: () => navigation.goBack() },
        ]);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [phase, navigation]);

  const checkoutUrl = getCheckoutFallbackUrl(orderId, appointmentId, {
    doctorName: doctor?.name,
    method,
    upiApp,
  });

  const handleNavigationChange = (navState) => {
    const { url } = navState || {};
    if (!url) return true;

    if (url.startsWith('healthsync://')) {
      if (url.includes('payment-success') || url.includes('payment-pending')) {
        verifyWithServer();
      } else if (url.includes('payment-failed')) {
        setPhase('failed');
        setFailureMessage('Payment was cancelled or declined.');
      }
      return false;
    }
    return true;
  };

  if (phase === 'verifying') {
    return <PaymentProcessingScreen />;
  }

  if (phase === 'pending') {
    return (
      <PaymentPendingScreen
        amount={amount}
        checking={checkingStatus}
        onCheckStatus={verifyWithServer}
        onGoBack={() => navigation.navigate('Main')}
      />
    );
  }

  if (phase === 'failed') {
    return (
      <PaymentFailureScreen
        message={failureMessage}
        onRetry={() => setPhase('webview')}
        onCheckStatus={verifyWithServer}
        onGoBack={() => navigation.goBack()}
      />
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: t.background }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: t.card,
            borderBottomColor: t.border,
            paddingTop: Math.max(insets.top, 16) + 8,
          },
        ]}
      >
        <TouchableOpacity
          style={[styles.closeBtn, { backgroundColor: t.cardAlt, borderColor: t.border }]}
          onPress={() => {
            Alert.alert('Cancel Payment', 'Are you sure you want to cancel checkout?', [
              { text: 'Continue Payment', style: 'cancel' },
              { text: 'Cancel', style: 'destructive', onPress: () => navigation.goBack() },
            ]);
          }}
          accessibilityRole="button"
          accessibilityLabel="Close checkout"
        >
          <Ionicons name="close" size={20} color={t.heading} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: t.heading }]}>Razorpay Checkout</Text>
          <View style={styles.subRow}>
            <Ionicons name="lock-closed" size={12} color={t.success} />
            <Text style={[styles.headerSub, { color: t.success }]}>Verified Gateway Session</Text>
          </View>
        </View>
        <TouchableOpacity
          style={[styles.closeBtn, { backgroundColor: t.cardAlt, borderColor: t.border }]}
          onPress={verifyWithServer}
          accessibilityRole="button"
          accessibilityLabel="Refresh payment status"
        >
          <Ionicons name="refresh" size={18} color={t.primary} />
        </TouchableOpacity>
      </View>

      {authToken ? (
        <WebView
          ref={webViewRef}
          source={{ uri: checkoutUrl, headers: { Authorization: `Bearer ${authToken}` } }}
          onShouldStartLoadWithRequest={handleNavigationChange}
          javaScriptEnabled
          domStorageEnabled
          startInLoadingState
          renderLoading={() => (
            <View style={[styles.loadingContainer, { backgroundColor: t.background }]}>
              <ActivityIndicator size="large" color={t.primary} />
              <Text style={[styles.loadingText, { color: t.secondaryText }]}>
                Loading secure checkout...
              </Text>
            </View>
          )}
          onError={() => {
            setPhase('failed');
            setFailureMessage(
              'Could not load the payment gateway. Please check your connection or verify status.'
            );
          }}
        />
      ) : (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={t.primary} />
        </View>
      )}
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
  closeBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  headerCenter: { alignItems: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '700' },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  headerSub: { fontSize: 11, fontWeight: '600' },
  loadingContainer: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  loadingText: { fontSize: 14, marginTop: 12 },
});

export default RazorpayPaymentScreen;
