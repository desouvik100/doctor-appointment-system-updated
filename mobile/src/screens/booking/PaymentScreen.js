import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  AppState,
  BackHandler,
  Share,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { useUser } from '../../context/UserContext';
import apiClient, { ensureFreshSession } from '../../services/api/apiClient';
import {
  getPaymentConfig,
  calculatePayment,
  createOrder,
  createCrossDevicePaymentLink,
  openNativeCheckout,
  verifyPayment,
  reconcilePayment,
  validateCoupon,
  openExternalPaymentLink,
  isNativeRazorpayAvailable,
  PAYMENT_STATES,
} from '../../services/paymentService';
import { resolveDoctorFee, calculateFeeBreakdown } from '../../utils/doctorFee';
import {
  UpiAppIcon,
  PaymentSummaryCard,
  FeeBreakdown,
  PaymentMethodCard,
  WalletBalanceCard,
  CouponInput,
  PaymentActionButton,
  PaymentProcessingScreen,
  PaymentFailureScreen,
  PaymentPendingScreen,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const UPI_APPS = [
  { id: 'gpay', label: 'Google Pay' },
  { id: 'phonepe', label: 'PhonePe' },
  { id: 'paytm', label: 'Paytm' },
  { id: 'bhim', label: 'BHIM' },
];

const PaymentScreen = ({ navigation, route }) => {
  const { user } = useUser();
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();

  const {
    doctor,
    date,
    time,
    consultationWindow,
    queueNumber,
    consultationType,
    patient,
    appointmentId,
    reason,
    pendingBooking,
  } = route.params || {};

  const createdAppointmentId = useRef(appointmentId || null);
  const confirmedQueueRef = useRef(queueNumber || null);
  const confirmedTimeRef = useRef(time || null);
  const idempotencyKeyRef = useRef(`pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  const payingRef = useRef(false);
  const pollTimerRef = useRef(null);

  const [checkoutPhase, setCheckoutPhase] = useState('checkout');
  const [selectedMethod, setSelectedMethod] = useState('upi');
  const [selectedUpiApp, setSelectedUpiApp] = useState('gpay');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState(null);
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [walletBalance, setWalletBalance] = useState(0);
  const [useWallet, setUseWallet] = useState(false);
  const [gatewayConfig, setGatewayConfig] = useState({ paymentsEnabled: true, loaded: false });
  const [serverBreakdown, setServerBreakdown] = useState(null);
  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [failureMessage, setFailureMessage] = useState('');
  const [shareableLinkUrl, setShareableLinkUrl] = useState(null);

  const resolvedFee = resolveDoctorFee(doctor, consultationType || pendingBooking?.consultationType);
  const fallbackBreakdown = calculateFeeBreakdown(
    pendingBooking?.consultationFee ?? resolvedFee.amount,
    { discount: couponDiscount }
  );

  const consultationFee = serverBreakdown?.consultationFee ?? fallbackBreakdown.consultationFee ?? 0;
  const platformFee =
    serverBreakdown?.platformFee ??
    (pendingBooking?.platformFee !== undefined && pendingBooking?.platformFee !== null
      ? Number(pendingBooking.platformFee)
      : fallbackBreakdown.platformFee);
  const gstAmount = serverBreakdown?.gst ?? fallbackBreakdown.gst ?? 0;
  const discountAmount = serverBreakdown?.discount ?? couponDiscount;
  const subtotalBeforeWallet = Math.max(0, consultationFee + platformFee + gstAmount - discountAmount);
  const walletDeduction =
    serverBreakdown?.walletDeduction ??
    (useWallet ? Math.min(walletBalance, subtotalBeforeWallet) : 0);
  const totalPayable =
    serverBreakdown?.total ?? Math.max(0, subtotalBeforeWallet - walletDeduction);

  const navigateToSuccess = useCallback(
    (result, methodUsed) => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      navigation.replace('BookingConfirmation', {
        booking: {
          id: createdAppointmentId.current,
          doctor,
          date,
          time: confirmedTimeRef.current || time,
          consultationWindow: consultationWindow || pendingBooking?.consultationWindow,
          queueNumber: result?.appointment?.queueNumber || confirmedQueueRef.current || queueNumber,
          consultationType,
          patient,
          amount: result?.paymentDetails?.amount ?? totalPayable,
          paymentMethod: result?.paymentDetails?.method || methodUsed,
          paymentId: result?.paymentDetails?.paymentId || null,
          paidAt: result?.paymentDetails?.paidAt || new Date().toISOString(),
        },
      });
    },
    [
      navigation,
      doctor,
      date,
      time,
      consultationWindow,
      pendingBooking,
      queueNumber,
      consultationType,
      patient,
      totalPayable,
    ]
  );

  const checkAppointmentStatus = useCallback(
    async ({ silent = false } = {}) => {
      const apptId = createdAppointmentId.current;
      if (!apptId) return;
      if (!silent) setCheckingStatus(true);
      try {
        const result = await reconcilePayment(apptId);
        if (result.verified) {
          if (result.slotExpiredNeedsResolution) {
            setCheckoutPhase('failed');
            setFailureMessage(
              'Payment was captured after your slot expired and was assigned to another patient. Please contact support or request an immediate refund.'
            );
            return;
          }
          navigateToSuccess(result, selectedMethod);
          return;
        }
        if (
          !silent &&
          (result.terminalFailure ||
            result.canonicalStatus === PAYMENT_STATES.FAILED ||
            result.canonicalStatus === PAYMENT_STATES.CANCELLED)
        ) {
          setCheckoutPhase('failed');
          setFailureMessage(result.message || 'Payment could not be completed.');
        }
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [navigateToSuccess, selectedMethod]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const [cfg, balRes] = await Promise.all([
        getPaymentConfig(),
        apiClient.get('/wallet/balance').catch(() => ({ data: { balance: 0 } })),
      ]);
      if (!active) return;
      setGatewayConfig({ ...cfg, loaded: true });
      setWalletBalance(Number(balRes?.data?.balance || 0));

      if (createdAppointmentId.current) {
        const calc = await calculatePayment(createdAppointmentId.current);
        if (active && calc.success) {
          setServerBreakdown(calc);
          if (typeof calc.walletBalance === 'number') setWalletBalance(calc.walletBalance);
        }
      }
    })();

    return () => {
      active = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && checkoutPhase === 'pending' && createdAppointmentId.current) {
        checkAppointmentStatus({ silent: true });
      }
    });
    return () => sub.remove();
  }, [checkoutPhase, checkAppointmentStatus]);

  useEffect(() => {
    if (checkoutPhase !== 'pending' || !createdAppointmentId.current) return undefined;
    pollTimerRef.current = setTimeout(() => {
      checkAppointmentStatus({ silent: true });
    }, 5000);
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, [checkoutPhase, checkAppointmentStatus]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (checkoutPhase === 'processing') return true;
      if (checkoutPhase === 'pending' || checkoutPhase === 'failed') {
        setCheckoutPhase('checkout');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [checkoutPhase]);

  const refreshServerCalculation = async (nextCouponCode, nextUseWallet) => {
    if (!createdAppointmentId.current) return;
    const calc = await calculatePayment(createdAppointmentId.current, {
      couponCode: nextCouponCode,
      useWallet: nextUseWallet,
    });
    if (calc.success) setServerBreakdown(calc);
  };

  const handleApplyCoupon = async () => {
    const code = couponCode.trim().toUpperCase();
    if (!code) {
      setCouponError('Please enter a coupon code.');
      return;
    }
    setCouponLoading(true);
    setCouponError('');
    try {
      const res = await validateCoupon(code, consultationFee + platformFee + gstAmount);
      if (res.success && res.coupon) {
        setAppliedCoupon(res.coupon);
        setCouponDiscount(Number(res.discount || 0));
        await refreshServerCalculation(res.coupon.code, useWallet);
      } else {
        setCouponError(res.error || 'Coupon is invalid or expired.');
      }
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = async () => {
    setAppliedCoupon(null);
    setCouponDiscount(0);
    setCouponCode('');
    setCouponError('');
    await refreshServerCalculation(null, useWallet);
  };

  const handleToggleWallet = async () => {
    const next = !useWallet;
    setUseWallet(next);
    await refreshServerCalculation(appliedCoupon?.code || null, next);
  };

  const ensureAppointmentCreated = async (userId) => {
    if (createdAppointmentId.current) {
      return createdAppointmentId.current;
    }

    const docId = doctor?._id || doctor?.id || pendingBooking?.doctorId;
    const clinicId =
      doctor?.clinicId?._id || doctor?.clinicId || pendingBooking?.clinicId;

    if (!docId || !clinicId) {
      throw new Error('Doctor or clinic information is incomplete.');
    }

    const res = await apiClient.post('/appointments', {
      userId,
      doctorId: docId,
      clinicId,
      date: date || pendingBooking?.date,
      time: time || pendingBooking?.time || '09:00',
      reason: reason || pendingBooking?.reason || 'General Consultation',
      consultationType: consultationType || pendingBooking?.consultationType || 'in_person',
      patient,
    });

    const created = res?.data;
    const newId = created?._id || created?.id || created?.appointment?._id;
    if (!newId) {
      throw new Error(created?.message || 'Unable to reserve appointment slot.');
    }

    createdAppointmentId.current = newId;
    confirmedQueueRef.current = created?.queueNumber || created?.tokenNumber || confirmedQueueRef.current;
    confirmedTimeRef.current = created?.time || confirmedTimeRef.current;
    return newId;
  };

  const handleShareCrossDeviceLink = async (url) => {
    if (!url) return;
    try {
      await Share.share({
        message: `Complete your HealthSync consultation payment securely: ${url}`,
        url,
      });
    } catch {
      // cancelled
    }
  };

  const handlePayment = async () => {
    if (payingRef.current || loading) return;

    const userId = user?.id || user?._id || user?.userId;
    if (!userId) {
      Alert.alert('Session Required', 'Please sign in again to complete your booking.');
      return;
    }

    if (totalPayable > 0 && gatewayConfig.loaded && !gatewayConfig.paymentsEnabled) {
      Alert.alert(
        'Payments Unavailable',
        'Online payments are temporarily unavailable. Please try again later.'
      );
      return;
    }

    payingRef.current = true;
    setLoading(true);
    setFailureMessage('');

    try {
      await ensureFreshSession();
      const activeApptId = await ensureAppointmentCreated(userId);

      if (selectedMethod === 'cross_device') {
        const linkRes = await createCrossDevicePaymentLink(
          activeApptId,
          appliedCoupon?.code || null
        );
        if (!linkRes.success) {
          throw new Error(linkRes.error || 'Could not create payment link');
        }
        if (linkRes.freeConsultation || linkRes.paidByWallet) {
          navigateToSuccess(linkRes, 'wallet');
          return;
        }
        setShareableLinkUrl(linkRes.url);
        setCheckoutPhase('pending');
        await handleShareCrossDeviceLink(linkRes.url);
        return;
      }

      const orderRes = await createOrder(activeApptId, userId, {
        couponCode: appliedCoupon?.code || null,
        useWallet,
        idempotencyKey: idempotencyKeyRef.current,
        channel: isNativeRazorpayAvailable() ? 'native_sdk' : 'webview',
      });

      if (!orderRes.success) {
        throw new Error(orderRes.error || 'Could not initiate payment order');
      }

      if (orderRes.freeConsultation || orderRes.paidByWallet) {
        navigateToSuccess(
          {
            appointment: { queueNumber: confirmedQueueRef.current },
            paymentDetails: {
              amount: orderRes.amount || 0,
              method: orderRes.freeConsultation ? 'free' : 'wallet',
              paidAt: new Date().toISOString(),
            },
          },
          orderRes.freeConsultation ? 'free' : 'wallet'
        );
        return;
      }

      if (isNativeRazorpayAvailable()) {
        setCheckoutPhase('processing');
        const checkoutResult = await openNativeCheckout({
          keyId: orderRes.keyId,
          orderId: orderRes.orderId,
          amountInPaise: orderRes.amountInPaise,
          currency: orderRes.currency,
          prefill: orderRes.prefill,
          doctorName: doctor?.name || '',
          upiApp: selectedMethod === 'upi' ? selectedUpiApp : null,
        });

        if (checkoutResult.status === 'GATEWAY_CALLBACK_RECEIVED') {
          const verifiedRes = await verifyPayment({
            appointmentId: activeApptId,
            razorpay_order_id: checkoutResult.razorpay_order_id,
            razorpay_payment_id: checkoutResult.razorpay_payment_id,
            razorpay_signature: checkoutResult.razorpay_signature,
          });

          if (verifiedRes.verified) {
            if (verifiedRes.slotExpiredNeedsResolution) {
              setCheckoutPhase('failed');
              setFailureMessage(
                'Payment was captured after the slot expired. Please contact support or request an immediate refund.'
              );
              return;
            }
            navigateToSuccess(verifiedRes, selectedMethod);
            return;
          }
        }

        // Always reconcile stored order against backend before showing any failure screen
        // (protects UPI app-switch / transient verify errors from false "Payment Not Completed").
        const reconciled = await reconcilePayment(activeApptId);
        if (reconciled.verified) {
          if (reconciled.slotExpiredNeedsResolution) {
            setCheckoutPhase('failed');
            setFailureMessage(
              'Payment was captured after your reserved slot expired. Please contact support or request an immediate refund.'
            );
            return;
          }
          navigateToSuccess(reconciled, selectedMethod);
          return;
        }

        if (
          reconciled.terminalFailure ||
          checkoutResult.status === PAYMENT_STATES.CANCELLED
        ) {
          if (reconciled.terminalFailure || checkoutResult.cancelled) {
            setCheckoutPhase('failed');
            setFailureMessage(
              reconciled.message ||
                checkoutResult.message ||
                'Payment was cancelled before completion. No charge was confirmed.'
            );
            return;
          }
        }

        setCheckoutPhase('pending');
        return;
      }

      setLoading(false);
      payingRef.current = false;
      navigation.navigate('RazorpayPayment', {
        orderId: orderRes.orderId,
        keyId: orderRes.keyId,
        amount: orderRes.amount,
        appointmentId: activeApptId,
        doctor,
        date: date || pendingBooking?.date,
        time: confirmedTimeRef.current || time || pendingBooking?.time,
        consultationWindow: consultationWindow || pendingBooking?.consultationWindow,
        queueNumber: confirmedQueueRef.current || queueNumber,
        consultationType: consultationType || pendingBooking?.consultationType,
        patient,
        method: selectedMethod,
        upiApp: selectedMethod === 'upi' ? selectedUpiApp : null,
      });
    } catch (error) {
      if (createdAppointmentId.current) {
        const recovered = await reconcilePayment(createdAppointmentId.current);
        if (recovered.verified && !recovered.slotExpiredNeedsResolution) {
          navigateToSuccess(recovered, selectedMethod);
          return;
        }
        if (!recovered.terminalFailure) {
          setCheckoutPhase('pending');
          return;
        }
      }
      setCheckoutPhase('failed');
      setFailureMessage(
        error?.response?.data?.message ||
          error?.message ||
          'Something went wrong initiating payment.'
      );
    } finally {
      payingRef.current = false;
      setLoading(false);
    }
  };

  if (checkoutPhase === 'processing') {
    return <PaymentProcessingScreen />;
  }

  if (checkoutPhase === 'pending') {
    return (
      <PaymentPendingScreen
        amount={totalPayable}
        checking={checkingStatus}
        onCheckStatus={() => checkAppointmentStatus({ silent: false })}
        onShareLink={shareableLinkUrl ? () => handleShareCrossDeviceLink(shareableLinkUrl) : null}
        onRetry={() => {
          if (shareableLinkUrl) {
            openExternalPaymentLink(shareableLinkUrl);
          } else {
            setCheckoutPhase('checkout');
          }
        }}
        onGoBack={() => navigation.reset({ index: 0, routes: [{ name: 'Main' }] })}
      />
    );
  }

  if (checkoutPhase === 'failed') {
    return (
      <PaymentFailureScreen
        message={failureMessage}
        onRetry={() => {
          setCheckoutPhase('checkout');
          handlePayment();
        }}
        onCheckStatus={
          createdAppointmentId.current ? () => checkAppointmentStatus({ silent: false }) : null
        }
        onGoBack={() => setCheckoutPhase('checkout')}
      />
    );
  }

  const formatDateLabel = (dateStr) => {
    if (!dateStr) return '';
    const parsed = new Date(dateStr);
    if (Number.isNaN(parsed.getTime())) return String(dateStr);
    return parsed.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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
        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: t.heading }]}>Secure Checkout</Text>
          <View style={styles.secureRow}>
            <Ionicons name="shield-checkmark" size={13} color={t.success} />
            <Text style={[styles.secureLabel, { color: t.success }]}>Razorpay Verified</Text>
          </View>
        </View>
        <View style={{ width: 48 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 110 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {gatewayConfig.loaded && !gatewayConfig.paymentsEnabled && totalPayable > 0 ? (
            <View
              style={[styles.alertBanner, { backgroundColor: t.errorBg, borderColor: t.error }]}
            >
              <Ionicons name="warning-outline" size={20} color={t.error} />
              <Text style={[styles.alertText, { color: t.error }]}>
                Online payments are temporarily unavailable. Please try again later.
              </Text>
            </View>
          ) : null}

          <PaymentSummaryCard
            title={
              doctor?.name?.startsWith('Dr.')
                ? doctor.name
                : `Dr. ${doctor?.name || 'Doctor'}`
            }
            subtitle={doctor?.specialization || 'Medical Consultation'}
            dateLabel={formatDateLabel(date || pendingBooking?.date)}
            timeLabel={confirmedTimeRef.current || time || pendingBooking?.time}
            consultationType={consultationType || pendingBooking?.consultationType}
            clinicName={doctor?.clinicId?.name || doctor?.clinicName}
            patientName={patient?.name || user?.name}
            queueNumber={confirmedQueueRef.current || queueNumber}
          />

          <FeeBreakdown
            consultationFee={consultationFee}
            platformFee={platformFee}
            gst={gstAmount}
            discount={discountAmount}
            walletDeduction={walletDeduction}
            finalPayable={totalPayable}
          />

          <CouponInput
            code={couponCode}
            onChangeCode={setCouponCode}
            appliedCoupon={appliedCoupon}
            discount={discountAmount}
            loading={couponLoading}
            error={couponError}
            onApply={handleApplyCoupon}
            onRemove={handleRemoveCoupon}
          />

          {walletBalance > 0 ? (
            <WalletBalanceCard
              balance={walletBalance}
              useWallet={useWallet}
              onToggleWallet={handleToggleWallet}
              payableAmount={subtotalBeforeWallet}
            />
          ) : null}

          <Text style={[styles.sectionTitle, { color: t.heading }]}>Choose Payment Method</Text>

          <PaymentMethodCard
            iconName="phone-portrait-outline"
            title="UPI Apps (Instant)"
            subtitle="Google Pay, PhonePe, Paytm, BHIM or any UPI ID"
            badge="Zero Fee"
            selected={selectedMethod === 'upi'}
            onPress={() => setSelectedMethod('upi')}
          >
            {selectedMethod === 'upi' ? (
              <View style={styles.upiGrid}>
                {UPI_APPS.map((app) => {
                  const active = selectedUpiApp === app.id;
                  return (
                    <TouchableOpacity
                      key={app.id}
                      style={[
                        styles.upiChip,
                        {
                          borderColor: active ? t.primary : t.border,
                          backgroundColor: active ? t.primaryTint : t.cardAlt,
                        },
                      ]}
                      onPress={() => setSelectedUpiApp(app.id)}
                      accessibilityRole="button"
                    >
                      <UpiAppIcon appId={app.id} size={28} />
                      <Text
                        style={[
                          styles.upiLabel,
                          { color: active ? t.primary : t.heading },
                        ]}
                        numberOfLines={1}
                      >
                        {app.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </PaymentMethodCard>

          <PaymentMethodCard
            iconName="card-outline"
            title="Cards & Net Banking"
            subtitle="Debit Card, Credit Card, Netbanking & Wallets"
            selected={selectedMethod === 'razorpay'}
            onPress={() => setSelectedMethod('razorpay')}
          />

          <PaymentMethodCard
            iconName="share-social-outline"
            title="Pay on Another Device"
            subtitle="Generate a secure payment link for family or another phone"
            badge="Cross-Device"
            selected={selectedMethod === 'cross_device'}
            onPress={() => setSelectedMethod('cross_device')}
          />
        </ScrollView>
      </KeyboardAvoidingView>

      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: t.card,
            borderTopColor: t.border,
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={styles.footerTop}>
          <View>
            <Text style={[styles.footerLabel, { color: t.secondaryText }]}>Final Payable</Text>
            <Text style={[styles.footerAmount, { color: t.heading }]}>
              {formatINR(totalPayable)}
            </Text>
          </View>
          <View style={styles.footerSecurePill}>
            <Ionicons name="lock-closed" size={14} color={t.primary} />
            <Text style={[styles.footerSecureText, { color: t.secondaryText }]}>
              256-bit TLS
            </Text>
          </View>
        </View>

        <PaymentActionButton
          label={
            selectedMethod === 'cross_device'
              ? `Create Payment Link (${formatINR(totalPayable)})`
              : totalPayable === 0
                ? 'Confirm Booking'
                : `Pay ${formatINR(totalPayable)}`
          }
          loading={loading}
          disabled={
            loading || (totalPayable > 0 && gatewayConfig.loaded && !gatewayConfig.paymentsEnabled)
          }
          iconName={selectedMethod === 'cross_device' ? 'link-outline' : 'lock-closed-outline'}
          onPress={handlePayment}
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
  headerCenter: { alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  secureRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  secureLabel: { fontSize: 12, fontWeight: '600' },
  scrollContent: { padding: 16 },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 16,
  },
  alertText: { flex: 1, fontSize: 13, fontWeight: '600', lineHeight: 18 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginTop: 4, marginBottom: 12 },
  upiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  upiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    minHeight: 48,
    minWidth: '47%',
    flexGrow: 1,
  },
  upiLabel: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  footerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  footerLabel: { fontSize: 12 },
  footerAmount: { fontSize: 20, fontWeight: '700' },
  footerSecurePill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerSecureText: { fontSize: 12, fontWeight: '600' },
});

export default PaymentScreen;
