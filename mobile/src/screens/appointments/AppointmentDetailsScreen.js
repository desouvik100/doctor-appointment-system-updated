import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import dayjs from 'dayjs';
import { useTheme } from '../../context/ThemeContext';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import Card from '../../components/common/Card';
import Avatar from '../../components/common/Avatar';
import Button from '../../components/common/Button';
import CancelModal from './components/CancelModal';
import QueueTracker from './components/QueueTracker';
import { getAppointmentById, cancelAppointment, checkIn } from '../../services/api/appointmentService';
import {
  getPaymentReceipt,
  reconcilePayment,
  previewRefund,
  requestRefund,
} from '../../services/paymentService';
import { resolveDoctorFee } from '../../utils/doctorFee';
import {
  PaymentReceipt,
  RefundStatusCard,
  PaymentActionButton,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const AppointmentDetailsScreen = ({ navigation, route }) => {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const insets = useSafeAreaInsets();
  const { subscribe, isConnected } = useSocket();
  const { appointment, appointmentId } = route.params || {};

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [loading, setLoading] = useState(!appointment);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [appointmentData, setAppointmentData] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [refundPreview, setRefundPreview] = useState(null);

  const formatAppointment = (apt) => ({
    id: apt._id || apt.id,
    doctor: {
      id: apt.doctorId?._id || apt.doctorId || apt.doctor?._id || apt.doctor?.id,
      name: apt.doctorName || apt.doctor?.name || 'Doctor',
      specialty: apt.specialty || apt.doctor?.specialty || 'Specialist',
      fee:
        apt.paymentDetails?.amount ??
        apt.payment?.totalAmount ??
        resolveDoctorFee(apt.doctorId || apt.doctor || { fee: apt.fee }, apt.consultationType).amount,
      photo: apt.doctorPhoto || apt.doctor?.profilePhoto,
    },
    clinicId: apt.clinicId?._id || apt.clinicId || apt.clinic?._id || null,
    date: apt.date || apt.appointmentDate,
    time:
      apt.time || apt.timeSlot || apt.estimatedTime || dayjs(apt.appointmentDate).format('h:mm A'),
    type: apt.consultationType === 'online' || apt.type === 'video' ? 'video' : 'clinic',
    status: apt.status || 'pending',
    patient: {
      name: apt.patientName || apt.patient?.name || 'Patient',
      id: apt.userId?._id || apt.userId || apt.patient?._id,
    },
    queuePosition: apt.queueNumber ?? apt.tokenNumber ?? apt.queuePosition ?? null,
    estimatedWait: apt.estimatedWait || 15,
    clinicAddress: apt.clinicAddress || apt.clinic?.address || 'Clinic Address',
    clinicName: apt.clinicName || apt.clinic?.name,
    reason: apt.reason,
    paymentStatus: apt.paymentStatus || 'pending',
    canonicalPaymentStatus: apt.canonicalPaymentStatus || null,
    refundDetails: apt.refundDetails || null,
  });

  const fetchAppointment = useCallback(
    async (showSpinner = true) => {
      const id = appointmentId || appointment?._id || appointment?.id;
      if (!id) return;
      try {
        if (showSpinner) setLoading(true);
        const response = await getAppointmentById(id);
        const apt = response?.data || response;
        const formatted = formatAppointment(apt);
        setAppointmentData(formatted);

        if (formatted.paymentStatus === 'completed') {
          getPaymentReceipt(id)
            .then((r) => {
              if (r.success && r.receipt) setReceipt(r.receipt);
            })
            .catch(() => {});
        }
      } catch {
        if (showSpinner) {
          Alert.alert('Error', 'Failed to load appointment details');
          navigation.goBack();
        }
      } finally {
        if (showSpinner) setLoading(false);
      }
    },
    [appointmentId, appointment, navigation]
  );

  useEffect(() => {
    if (appointment) {
      setAppointmentData(formatAppointment(appointment));
      setLoading(false);
      fetchAppointment(false);
    } else if (appointmentId) {
      fetchAppointment(true);
    } else {
      setLoading(false);
    }
  }, [appointment, appointmentId, fetchAppointment]);

  useFocusEffect(
    useCallback(() => {
      if (appointmentId || appointment?._id || appointment?.id) {
        fetchAppointment(false);
      }
    }, [appointmentId, appointment, fetchAppointment])
  );

  useEffect(() => {
    if (!isConnected) return;
    const u1 = subscribe(SOCKET_EVENTS.APPOINTMENT_UPDATED, () => fetchAppointment(false));
    const u2 = subscribe(SOCKET_EVENTS.QUEUE_UPDATED, () => fetchAppointment(false));
    return () => {
      u1();
      u2();
    };
  }, [isConnected, subscribe, fetchAppointment]);

  const handleOpenCancel = async () => {
    if (appointmentData?.paymentStatus === 'completed') {
      const res = await previewRefund(appointmentData.id).catch(() => null);
      if (res?.success && res.preview) {
        setRefundPreview(res.preview);
      }
    }
    setShowCancelModal(true);
  };

  const handleCancel = async (reason) => {
    try {
      if (appointmentData?.paymentStatus === 'completed') {
        const res = await requestRefund(appointmentData.id, reason || 'Patient requested cancellation');
        if (res.success) {
          setShowCancelModal(false);
          Alert.alert(
            'Appointment Cancelled',
            res.message || 'Refund initiated according to the 6-hour cancellation policy.'
          );
          fetchAppointment(false);
          return;
        }
      }

      await cancelAppointment(appointmentData.id, reason);
      setShowCancelModal(false);
      Alert.alert('Appointment Cancelled', 'Your appointment has been cancelled.');
      navigation.goBack();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to cancel appointment');
    }
  };

  const handleCheckPayment = async () => {
    if (!appointmentData?.id) return;
    setCheckingPayment(true);
    try {
      const res = await reconcilePayment(appointmentData.id);
      if (res.verified) {
        Alert.alert('Payment Verified', 'Your payment is confirmed.');
      } else {
        Alert.alert(
          'Confirmation Pending',
          res.message || "We're confirming your payment. Please don't pay again."
        );
      }
      await fetchAppointment(false);
    } finally {
      setCheckingPayment(false);
    }
  };

  const handleReschedule = () => {
    navigation.navigate('SlotSelection', {
      doctor: {
        _id: appointmentData.doctor?.id,
        name: appointmentData.doctor?.name,
        specialty: appointmentData.doctor?.specialty,
      },
      rescheduleAppointmentId: appointmentData.id,
    });
  };

  const handleJoinCall = () => {
    navigation.navigate('VideoCall', {
      appointmentId: appointmentData.id,
      appointment: { _id: appointmentData.id, id: appointmentData.id, doctor: appointmentData.doctor },
      doctor: appointmentData.doctor,
      doctorName: appointmentData.doctor?.name,
    });
  };

  const handleCheckIn = async () => {
    try {
      await checkIn(appointmentData.id);
      Alert.alert('Check-in Successful', 'You have been checked in. Please wait for your turn.');
      fetchAppointment(false);
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to check in');
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: t.background }]}>
        <ActivityIndicator size="large" color={t.primary} />
        <Text style={[styles.loadingText, { color: t.secondaryText }]}>
          Loading appointment...
        </Text>
      </View>
    );
  }

  if (!appointmentData) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: t.background }]}>
        <Text style={[styles.errorText, { color: t.error }]}>Appointment not found</Text>
        <Button title="Go Back" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const paymentBadge =
    appointmentData.paymentStatus === 'completed'
      ? { text: 'Verified Paid', color: t.success, bg: t.successBg }
      : appointmentData.paymentStatus === 'refunded'
        ? { text: 'Refunded', color: t.success, bg: t.successBg }
        : appointmentData.paymentStatus === 'refund_requested'
          ? { text: 'Refund Pending', color: t.warning, bg: t.warningBg }
          : appointmentData.paymentStatus === 'failed'
            ? { text: 'Payment Failed', color: t.error, bg: t.errorBg }
            : ['AUTHORIZED', 'PENDING'].includes(appointmentData.canonicalPaymentStatus)
              ? { text: 'Payment Verification Pending', color: t.warning, bg: t.warningBg }
              : { text: 'Pending Payment', color: t.warning, bg: t.warningBg };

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
        <Text style={[styles.headerTitle, { color: t.heading }]}>Appointment Details</Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 24 },
        ]}
      >
        <View style={[styles.statusBanner, { backgroundColor: t.primary }]}>
          <Ionicons
            name={
              appointmentData.status === 'completed'
                ? 'checkmark-done-circle'
                : appointmentData.status === 'in_progress'
                  ? 'radio-button-on'
                  : appointmentData.status === 'confirmed'
                    ? 'checkmark-circle'
                    : appointmentData.status === 'cancelled'
                      ? 'close-circle'
                      : 'time-outline'
            }
            size={20}
            color="#FFFFFF"
          />
          <Text style={styles.statusText}>
            {appointmentData.status === 'completed'
              ? `Completed · Queue #${appointmentData.queuePosition || '-'}`
              : appointmentData.status === 'confirmed'
                ? `Confirmed · Queue #${appointmentData.queuePosition || '-'}`
                : appointmentData.status === 'cancelled'
                  ? 'Cancelled'
                  : `Pending Confirmation · Queue #${appointmentData.queuePosition || '-'}`}
          </Text>
        </View>

        <Card variant="gradient" style={styles.doctorCard}>
          <View style={styles.doctorRow}>
            <Avatar name={appointmentData.doctor?.name || 'Doctor'} size="large" />
            <View style={styles.doctorInfo}>
              <Text style={styles.doctorName}>{appointmentData.doctor?.name || 'Doctor'}</Text>
              <Text style={styles.specialty}>{appointmentData.doctor?.specialty || 'Specialist'}</Text>
            </View>
          </View>
        </Card>

        <View style={[styles.detailsCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <View style={styles.detailRow}>
            <Ionicons name="calendar-outline" size={18} color={t.primary} />
            <View style={styles.detailTexts}>
              <Text style={[styles.detailLabel, { color: t.secondaryText }]}>Date & Time</Text>
              <Text style={[styles.detailValue, { color: t.heading }]}>
                {dayjs(appointmentData.date).format('ddd, MMM D, YYYY')}
                {appointmentData.time ? ` · ${appointmentData.time}` : ''}
              </Text>
            </View>
          </View>

          <View style={[styles.detailRow, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Ionicons
              name={appointmentData.type === 'video' ? 'videocam-outline' : 'business-outline'}
              size={18}
              color={t.primary}
            />
            <View style={styles.detailTexts}>
              <Text style={[styles.detailLabel, { color: t.secondaryText }]}>Consultation Mode</Text>
              <Text style={[styles.detailValue, { color: t.heading }]}>
                {appointmentData.type === 'video' ? 'Online Video Call' : 'In-Clinic Visit'}
              </Text>
            </View>
          </View>

          <View style={[styles.detailRow, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Ionicons name="person-outline" size={18} color={t.primary} />
            <View style={styles.detailTexts}>
              <Text style={[styles.detailLabel, { color: t.secondaryText }]}>Patient</Text>
              <Text style={[styles.detailValue, { color: t.heading }]}>
                {appointmentData.patient?.name || 'Patient'}
              </Text>
            </View>
          </View>

          <View style={[styles.detailRow, { borderTopWidth: 1, borderTopColor: t.border }]}>
            <Ionicons name="document-text-outline" size={18} color={t.primary} />
            <View style={styles.detailTexts}>
              <Text style={[styles.detailLabel, { color: t.secondaryText }]}>Booking ID</Text>
              <Text style={[styles.detailValue, { color: t.heading }]} numberOfLines={1}>
                {appointmentData.id}
              </Text>
            </View>
          </View>
        </View>

        {appointmentData.type === 'clinic' &&
        ['confirmed', 'checked-in', 'in_progress', 'completed'].includes(appointmentData.status) ? (
          <QueueTracker
            appointmentId={appointmentData.id}
            clinicId={appointmentData.clinicId}
            doctorId={appointmentData.doctor?.id}
            initialPosition={appointmentData.queuePosition}
            initialWait={appointmentData.estimatedWait}
          />
        ) : null}

        {appointmentData.type === 'clinic' && appointmentData.status !== 'cancelled' ? (
          <View style={[styles.qrSection, { backgroundColor: t.card, borderColor: t.border }]}>
            <TouchableOpacity
              style={styles.qrHeader}
              onPress={() => setShowQR(!showQR)}
              accessibilityRole="button"
            >
              <Text style={[styles.qrTitle, { color: t.heading }]}>Check-in QR Code</Text>
              <Ionicons
                name={showQR ? 'chevron-up-outline' : 'chevron-down-outline'}
                size={20}
                color={t.secondaryText}
              />
            </TouchableOpacity>
            {showQR ? (
              <View style={styles.qrContainer}>
                <View style={styles.qrBox}>
                  <QRCode
                    value={JSON.stringify({
                      bookingId: appointmentData.id,
                      patientId: appointmentData.patient?.id,
                    })}
                    size={150}
                  />
                </View>
                <Text style={[styles.qrHint, { color: t.secondaryText }]}>
                  Show this at clinic reception for quick check-in.
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={[styles.paymentCard, { backgroundColor: t.card, borderColor: t.border }]}>
          <View style={styles.paymentRow}>
            <Text style={[styles.paymentLabel, { color: t.secondaryText }]}>Payable Amount</Text>
            <Text style={[styles.paymentValue, { color: t.heading }]}>
              {formatINR(appointmentData.doctor?.fee || 0)}
            </Text>
          </View>
          <View style={styles.paymentRow}>
            <Text style={[styles.paymentLabel, { color: t.secondaryText }]}>Payment Status</Text>
            <View style={[styles.statusPill, { backgroundColor: paymentBadge.bg }]}>
              <Text style={[styles.statusPillText, { color: paymentBadge.color }]}>
                {paymentBadge.text}
              </Text>
            </View>
          </View>

          {['pending', 'failed'].includes(appointmentData.paymentStatus) &&
          appointmentData.status !== 'cancelled' ? (
            <View style={{ marginTop: 12, gap: 10 }}>
              <PaymentActionButton
                label="Check Payment Status"
                variant="secondary"
                iconName="refresh-outline"
                loading={checkingPayment}
                onPress={handleCheckPayment}
              />
              <PaymentActionButton
                label="Complete Payment"
                iconName="card-outline"
                onPress={() =>
                  navigation.navigate('Payment', {
                    appointmentId: appointmentData.id,
                    doctor: appointmentData.doctor,
                    date: appointmentData.date,
                    time: appointmentData.time,
                    consultationType:
                      appointmentData.type === 'video' ? 'online' : 'in_person',
                    patient: appointmentData.patient,
                  })
                }
              />
            </View>
          ) : null}
        </View>

        {receipt ? <PaymentReceipt receipt={receipt} /> : null}

        {['refund_requested', 'refunded'].includes(appointmentData.paymentStatus) ||
        appointmentData.refundDetails?.refundId ? (
          <RefundStatusCard
            status={appointmentData.canonicalPaymentStatus || appointmentData.paymentStatus}
            refundAmount={appointmentData.refundDetails?.amount || 0}
            refundId={appointmentData.refundDetails?.refundId}
            reason={appointmentData.refundDetails?.reason}
            updatedAtLabel={
              appointmentData.refundDetails?.processedAt
                ? `Processed ${new Date(appointmentData.refundDetails.processedAt).toLocaleDateString('en-IN')}`
                : undefined
            }
          />
        ) : null}

        <View style={styles.actionButtons}>
          {appointmentData.type === 'video' && appointmentData.status === 'confirmed' ? (
            <Button title="Join Video Call" onPress={handleJoinCall} fullWidth size="large" />
          ) : null}
          {appointmentData.type === 'clinic' && appointmentData.status === 'confirmed' ? (
            <Button title="Check In" onPress={handleCheckIn} fullWidth size="large" />
          ) : null}
          {appointmentData.status === 'completed' ? (
            <Button
              title="Write Review"
              onPress={() => {
                navigation.navigate('DoctorProfile', {
                  doctorId: appointmentData.doctor?.id,
                  autoOpenReview: true,
                });
              }}
              fullWidth
              size="large"
            />
          ) : null}
          {appointmentData.status !== 'completed' && appointmentData.status !== 'cancelled' ? (
            <View style={styles.secondaryActions}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { borderColor: t.border, backgroundColor: t.card }]}
                onPress={handleReschedule}
              >
                <Text style={[styles.secondaryBtnText, { color: t.heading }]}>Reschedule</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.secondaryBtn, { borderColor: t.error, backgroundColor: t.errorBg }]}
                onPress={handleOpenCancel}
              >
                <Text style={[styles.cancelBtnText, { color: t.error }]}>Cancel Booking</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </ScrollView>

      <CancelModal
        visible={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onConfirm={handleCancel}
        refundAmount={refundPreview?.refundAmount ?? appointmentData.doctor?.fee ?? 0}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 20 },
  loadingText: { fontSize: 14, marginTop: 12 },
  errorText: { fontSize: 16, fontWeight: '600', marginBottom: 16 },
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
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 14,
    borderRadius: 14,
    marginBottom: 16,
  },
  statusText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  doctorCard: { padding: 16, marginBottom: 16 },
  doctorRow: { flexDirection: 'row', alignItems: 'center' },
  doctorInfo: { flex: 1, marginLeft: 12 },
  doctorName: { fontSize: 17, fontWeight: '700', color: '#FFFFFF' },
  specialty: { fontSize: 13, color: 'rgba(255,255,255,0.85)', marginTop: 2 },
  detailsCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 16, marginBottom: 16 },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  detailTexts: { flex: 1 },
  detailLabel: { fontSize: 12 },
  detailValue: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  qrSection: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 16 },
  qrHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  qrTitle: { fontSize: 15, fontWeight: '700' },
  qrContainer: { alignItems: 'center', marginTop: 12 },
  qrBox: { padding: 10, backgroundColor: '#FFFFFF', borderRadius: 12 },
  qrHint: { fontSize: 12, marginTop: 10, textAlign: 'center' },
  paymentCard: { borderRadius: 16, borderWidth: 1, padding: 16, marginBottom: 16, gap: 10 },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paymentLabel: { fontSize: 14 },
  paymentValue: { fontSize: 16, fontWeight: '700' },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  statusPillText: { fontSize: 12, fontWeight: '700' },
  actionButtons: { marginBottom: 24, gap: 12 },
  secondaryActions: { flexDirection: 'row', gap: 12 },
  secondaryBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontSize: 14, fontWeight: '600' },
  cancelBtnText: { fontSize: 14, fontWeight: '700' },
});

export default AppointmentDetailsScreen;
