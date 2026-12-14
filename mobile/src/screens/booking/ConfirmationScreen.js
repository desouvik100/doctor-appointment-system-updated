import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useUser } from '../../context/UserContext';
import { useTheme } from '../../context/ThemeContext';
import { getPaymentReceipt } from '../../services/paymentService';
import {
  PaymentSuccessScreen,
  PaymentSummaryCard,
  PaymentReceipt,
  getPaymentTokens,
  formatINR,
} from '../../components/payment';

const ConfirmationScreen = ({ navigation, route }) => {
  const { isDarkMode } = useTheme();
  const t = getPaymentTokens(isDarkMode);
  const { booking } = route.params || {};
  const { setBookingDraft } = useUser();
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    setBookingDraft(null);
  }, [setBookingDraft]);

  useEffect(() => {
    if (!booking?.id) return;
    getPaymentReceipt(booking.id)
      .then((res) => {
        if (res.success && res.receipt) setReceipt(res.receipt);
      })
      .catch(() => {});
  }, [booking?.id]);

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    return d.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const docName = booking?.doctor?.name || 'Doctor';
  const cleanDocName = docName.startsWith('Dr.') ? docName : `Dr. ${docName}`;

  const handleShareBooking = async () => {
    try {
      await Share.share({
        message: [
          'HealthSync Appointment Confirmed',
          `Doctor: ${cleanDocName}`,
          `Date: ${formatDate(booking?.date)}`,
          booking?.time ? `Time: ${booking.time}` : null,
          booking?.queueNumber ? `Queue Token: #${booking.queueNumber}` : null,
          `Amount Paid: ${formatINR(booking?.amount || 0)}`,
          `Booking Reference: ${booking?.id || '-'}`,
        ]
          .filter(Boolean)
          .join('\n'),
      });
    } catch {
      // cancelled
    }
  };

  const dateTimeLabel = [formatDate(booking?.date), booking?.time || booking?.consultationWindow]
    .filter(Boolean)
    .join(' • ');

  return (
    <PaymentSuccessScreen
      title="Booking Confirmed"
      subtitle={`Your verified payment and appointment slot with ${cleanDocName} are confirmed.`}
      amount={booking?.amount ?? receipt?.totalAmount ?? 0}
      transactionRef={booking?.paymentId || receipt?.transactionReference}
      paymentMethod={booking?.paymentMethod || receipt?.paymentMethod || 'Razorpay'}
      dateTimeLabel={dateTimeLabel || undefined}
      bookingRef={booking?.id}
      queueNumber={booking?.queueNumber}
      downloadReceiptLabel="Share / Save Summary"
      onDownloadReceipt={handleShareBooking}
      viewAppointmentLabel="View Appointment & Live Queue"
      onViewAppointment={() => {
        if (booking?.id) {
          navigation.replace('AppointmentDetails', { appointmentId: booking.id });
        } else {
          navigation.reset({ index: 0, routes: [{ name: 'Main' }] });
        }
      }}
      onReturnHome={() => navigation.reset({ index: 0, routes: [{ name: 'Main' }] })}
    >
      <PaymentSummaryCard
        title={cleanDocName}
        subtitle={booking?.doctor?.specialization || 'Consultation'}
        dateLabel={formatDate(booking?.date)}
        timeLabel={booking?.time || booking?.consultationWindow}
        consultationType={booking?.consultationType}
        clinicName={booking?.doctor?.clinicName || 'HealthSync Partner Clinic'}
        patientName={booking?.patient?.name}
        queueNumber={booking?.queueNumber}
      />

      {receipt ? <PaymentReceipt receipt={receipt} /> : null}

      <View style={[styles.qrCard, { backgroundColor: t.card, borderColor: t.border }]}>
        <Text style={[styles.qrTitle, { color: t.heading }]}>Check-in QR Code</Text>
        <Text style={[styles.qrSubtitle, { color: t.secondaryText }]}>
          Present this code at clinic reception for quick check-in.
        </Text>
        <View style={styles.qrBox}>
          <QRCode
            value={JSON.stringify({
              bookingId: booking?.id,
              queueNumber: booking?.queueNumber,
            })}
            size={140}
          />
        </View>
        <TouchableOpacity style={styles.shareRow} onPress={handleShareBooking}>
          <Ionicons name="share-social-outline" size={18} color={t.primary} />
          <Text style={[styles.shareText, { color: t.primary }]}>Share Booking Summary</Text>
        </TouchableOpacity>
      </View>
    </PaymentSuccessScreen>
  );
};

const styles = StyleSheet.create({
  qrCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    marginBottom: 20,
  },
  qrTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  qrSubtitle: { fontSize: 12, textAlign: 'center', marginBottom: 14 },
  qrBox: { padding: 12, backgroundColor: '#FFFFFF', borderRadius: 12, marginBottom: 12 },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12 },
  shareText: { fontSize: 14, fontWeight: '600' },
});

export default ConfirmationScreen;
