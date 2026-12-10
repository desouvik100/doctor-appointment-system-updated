import { palette } from '../../theme/palette';


import React, { useState, useEffect, useCallback } from 'react';
// import moment from 'moment';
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
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import QRCode from 'react-native-qrcode-svg';
import { useTheme } from '../../context/ThemeContext';
import { useSocket, SOCKET_EVENTS } from '../../context/SocketContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { shadows } from '../../theme/shadows';
import Card from '../../components/common/Card';
import Avatar from '../../components/common/Avatar';
import Button from '../../components/common/Button';
import CancelModal from './components/CancelModal';
import QueueTracker from './components/QueueTracker';
import { getAppointmentById, cancelAppointment, checkIn } from '../../services/api/appointmentService';
import { resolveDoctorFee } from '../../utils/doctorFee';
import dayjs from 'dayjs';

const AppointmentDetailsScreen = ({ navigation, route }) => {
  const { colors, isDarkMode } = useTheme();
  const { subscribe, isConnected } = useSocket();
  const styles = React.useMemo(() => makeStyles(colors), [colors]);


  const { appointment, appointmentId } = route.params || {};
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [loading, setLoading] = useState(!appointment);
  const [appointmentData, setAppointmentData] = useState(null);

  const fetchAppointment = useCallback(async (showSpinner = true) => {
    const id = appointmentId || appointment?._id || appointment?.id;
    if (!id) return;
    try {
      if (showSpinner) setLoading(true);
      const response = await getAppointmentById(id);
      const apt = response?.data || response;
      setAppointmentData(formatAppointment(apt));
    } catch (error) {
      if (showSpinner) {
        Alert.alert('Error', 'Failed to load appointment details');
        navigation.goBack();
      }
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, [appointmentId, appointment]);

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
  }, [appointment, appointmentId]);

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
    return () => { u1(); u2(); };
  }, [isConnected, subscribe, fetchAppointment]);

  const formatAppointment = (apt) => ({
   id: apt._id || apt.id,
    doctor: {
      id: apt.doctorId?._id || apt.doctorId || apt.doctor?._id || apt.doctor?.id,
      name: apt.doctorName || apt.doctor?.name || 'Doctor',
      specialty: apt.specialty || apt.doctor?.specialty || 'Specialist',
      fee: resolveDoctorFee(apt.doctorId || apt.doctor || { fee: apt.fee }, apt.consultationType).amount,
      photo: apt.doctorPhoto || apt.doctor?.profilePhoto,
    },
    clinicId: apt.clinicId?._id || apt.clinicId || apt.clinic?._id || null,
   date: apt.date || apt.appointmentDate,
    time: apt.time || apt.timeSlot || apt.estimatedTime || dayjs(apt.appointmentDate).format('h:mm A'),
    type: apt.consultationType === 'online' || apt.type === 'video' ? 'video' : 'clinic',
   status: apt.status || 'pending',
   patient: {
      name: apt.patientName || apt.patient?.name || 'Patient',

      id: apt.userId || apt.patient?._id,
    },
     queuePosition: apt.queueNumber ?? apt.tokenNumber ?? apt.queuePosition ?? null,
   estimatedWait: apt.estimatedWait || 15,
    clinicAddress: apt.clinicAddress || apt.clinic?.address || 'Clinic Address',
    clinicName: apt.clinicName || apt.clinic?.name,
    reason: apt.reason,
    paymentStatus: apt.paymentStatus || 'pending',
  });

  const formatDate = (dateStr) => {
    return dayjs(dateStr).format('dddd, MMMM D, YYYY');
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

  const handleCancel = async (reason) => {
    try {
      await cancelAppointment(appointmentData.id, reason);
  // TODO: add error boundary here
      setShowCancelModal(false);
      Alert.alert('Appointment Cancelled', 'Your appointment has been cancelled. Refund will be processed within 3-5 business days.');
      navigation.goBack();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to cancel appointment');
    }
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
     fetchAppointment();
    } catch (error) {
      Alert.alert('Error', error.message || 'Failed to check in');
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Loading appointment...</Text>
      </View>
    );
  }

  if (!appointmentData) {
    return (
      <View style={[styles.container, styles.loadingContainer]}>
        <Text style={styles.errorText}>Appointment not found</Text>
        <Button title="Go Back" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
         <Text style={styles.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Appointment Details</Text>
        <View style={styles.placeholder} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <LinearGradient
          colors={
            appointmentData.status === 'completed' || appointmentData.status === 'confirmed'
              ? (colors.gradientPrimary || [palette.mint, palette.teal])
              : (colors.gradientSecondary || [palette.iris, palette.deepIris])
          }
          style={styles.statusBanner}
        >
          <Ionicons
            name={
              appointmentData.status === 'completed'
                ? 'checkmark-done-circle'
                : appointmentData.status === 'in_progress'
                  ? 'radio-button-on'
                  : appointmentData.status === 'confirmed'
                    ? 'checkmark-circle'
                    : 'time-outline'
            }
            size={20}
            color="#FFFFFF"
            style={{ marginRight: 8 }}
          />
          <Text style={styles.statusText}>
            {appointmentData.status === 'completed'
              ? `Appointment Completed (Queue #${appointmentData.queuePosition})`
              : appointmentData.status === 'in_progress'
                ? `In Consultation Now (Queue #${appointmentData.queuePosition})`
                : appointmentData.status === 'confirmed'
                  ? `Confirmed · Queue #${appointmentData.queuePosition}`
                  : `Pending · Queue #${appointmentData.queuePosition}`}
          </Text>
        </LinearGradient>
        <Card variant="gradient" style={styles.doctorCard}>
          <View style={styles.doctorRow}>
            <Avatar name={appointmentData.doctor?.name || 'Doctor'} size="large" />
            <View style={styles.doctorInfo}>
              <Text style={styles.doctorName}>{appointmentData.doctor?.name || 'Doctor'}</Text>
              <Text style={styles.specialty}>{appointmentData.doctor?.specialty || 'Specialist'}</Text>
            </View>
          </View>
        </Card>
        <Card variant="default" style={styles.detailsCard}>
          <View style={styles.detailRow}>
           <View style={styles.detailItem}>
             <Ionicons name="calendar-outline" size={18} color={colors.primary} style={styles.detailIcon} />
              <View>
                <Text style={styles.detailLabel}>Date</Text>
                <Text style={styles.detailValue}>{formatDate(appointmentData.date)}</Text>
              </View>
            </View>
          </View>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
              <Ionicons name="ticket-outline" size={18} color={colors.primary} style={styles.detailIcon} />
              <View>
                <Text style={styles.detailLabel}>Your Queue Number</Text>
                <Text style={[styles.detailValue, { color: colors.primary }]}>Queue #{appointmentData.queuePosition}</Text>
              </View>
            </View>
          </View>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
             <Text style={styles.detailIcon}>{appointmentData.type === 'video' ? '📹' : '🏥'}</Text>
              <View>
                <Text style={styles.detailLabel}>Consultation Type</Text>
                <Text style={styles.detailValue}>
                  {appointmentData.type === 'video' ? 'Video Call' : 'Clinic Visit'}
                </Text>
              </View>
            </View>
          </View>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
              <Text style={styles.detailIcon}>👤</Text>
              <View>
               <Text style={styles.detailLabel}>Patient</Text>
                <Text style={styles.detailValue}>{appointmentData.patient?.name || 'Patient'}</Text>
              </View>

            </View>
          </View>
          <View style={styles.detailRow}>
            <View style={styles.detailItem}>
              <Text style={styles.detailIcon}>🆔</Text>
              <View>
                <Text style={styles.detailLabel}>Booking ID</Text>
                <Text style={styles.detailValue}>{appointmentData.id}</Text>
              </View>
            </View>
          </View>
        </Card>
        {appointmentData.type === 'clinic' && ['confirmed', 'checked-in', 'in_progress', 'completed'].includes(appointmentData.status) && (
          <QueueTracker
            appointmentId={appointmentData.id}
            clinicId={appointmentData.clinicId}
            doctorId={appointmentData.doctor?.id}
            initialPosition={appointmentData.queuePosition}
            initialWait={appointmentData.estimatedWait}
          />
        )}
        {appointmentData.type === 'clinic' && (
          <Card variant="default" style={styles.qrSection}>
            <TouchableOpacity style={styles.qrHeader} onPress={() => setShowQR(!showQR)}>
              <Text style={styles.qrTitle}>Check-in QR Code</Text>
              <Text style={styles.qrToggle}>{showQR ? '▲' : '▼'}</Text>
            </TouchableOpacity>
            {showQR && (
              <View style={styles.qrContainer}>
                <QRCode
                  value={JSON.stringify({ bookingId: appointmentData.id, patientId: appointmentData.patient?.id })}

                  size={150}
                  backgroundColor="white"
                  color={colors.background}
                />
                <Text style={styles.qrHint}>Show this at the clinic for quick check-in</Text>
              </View>
            )}
          </Card>
        )}
        {appointmentData.type === 'clinic' && (
          <Card variant="default" style={styles.addressCard}>
            <View style={styles.addressHeader}>
              <Text style={styles.addressIcon}>📍</Text>
              <Text style={styles.addressTitle}>Clinic Location</Text>
            </View>
            <Text style={styles.addressText}>{appointmentData.clinicAddress}</Text>
            <TouchableOpacity style={styles.directionsBtn}>
              <Text style={styles.directionsBtnText}>Get Directions</Text>
            </TouchableOpacity>
          </Card>
        )}
        <Card variant="default" style={styles.paymentCard}>
          <View style={styles.paymentRow}>
            <Text style={styles.paymentLabel}>Consultation Fee</Text>
            <Text style={styles.paymentValue}>₹{appointmentData.doctor?.fee || 0}</Text>
          </View>
          <View style={styles.paymentRow}>
            <Text style={styles.paymentLabel}>Payment Status</Text>
            <Text style={styles.paymentPaid}>✓ Paid</Text>
          </View>
        </Card>
       <View style={styles.actionButtons}>
         {appointmentData.type === 'video' && appointmentData.status === 'confirmed' && (
            <Button title="Join Video Call" onPress={handleJoinCall} fullWidth size="large" />
          )}
          {appointmentData.type === 'clinic' && appointmentData.status === 'confirmed' && (
            <Button title="Check In" onPress={handleCheckIn} fullWidth size="large" />
          )}
          {appointmentData.status === 'completed' && (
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

          )}
          {appointmentData.status !== 'completed' && appointmentData.status !== 'cancelled' && (
            <View style={styles.secondaryActions}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={handleReschedule}>
                <Text style={styles.secondaryBtnText}>Reschedule</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.secondaryBtn, styles.cancelBtn]} onPress={() => setShowCancelModal(true)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>


      <CancelModal
        visible={showCancelModal}
        onClose={() => setShowCancelModal(false)}
        onConfirm={handleCancel}
        refundAmount={appointmentData.doctor?.fee || 0}
      />
    </View>
  );
};

const makeStyles = (colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  loadingContainer: {
    alignItems: 'center',

    justifyContent: 'center'
  },
  loadingText: {
    ...typography.bodyMedium,
    color: colors.textSecondary,
    marginTop: spacing.md
  },
  errorText: {
    ...typography.bodyLarge,
    color: colors.error,
    marginBottom: spacing.lg
  },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.xl, paddingTop: spacing.xxl, paddingBottom: spacing.lg,
  },
  backBtn: {
    width: 44, height: 44, borderRadius: borderRadius.lg, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.surfaceBorder,
  },
  backIcon: { fontSize: 20, color: colors.textPrimary },
  headerTitle: { ...typography.headlineMedium, color: colors.textPrimary },
  placeholder: { width: 44 },
  scrollContent: { paddingHorizontal: spacing.xl, paddingBottom: spacing.huge },
  statusBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    padding: spacing.md, borderRadius: borderRadius.lg, marginBottom: spacing.xl,
  },
  statusIcon: { fontSize: 18, color: 'white', marginRight: spacing.sm },
  statusText: { ...typography.labelMedium, color: 'white' },
  doctorCard: { padding: spacing.lg, marginBottom: spacing.lg },
  doctorRow: { flexDirection: 'row', alignItems: 'center' },
  doctorInfo: { flex: 1, marginLeft: spacing.md },
  doctorName: { ...typography.headlineSmall, color: '#fff' },
  specialty: { ...typography.bodyMedium, color: 'rgba(255,255,255,0.7)' },
  detailsCard: { padding: spacing.lg, marginBottom: spacing.lg },
  detailRow: { marginBottom: spacing.md },
  detailItem: { flexDirection: 'row', alignItems: 'center' },
  detailIcon: { fontSize: 20, marginRight: spacing.md, width: 30 },
  detailLabel: { ...typography.labelSmall, color: colors.textMuted },
  detailValue: { ...typography.bodyMedium, color: colors.textPrimary },
  qrSection: { padding: spacing.lg, marginBottom: spacing.lg },
  qrHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  qrTitle: { ...typography.headlineSmall, color: colors.textPrimary },
  qrToggle: { fontSize: 12, color: colors.textMuted },
  qrContainer: { alignItems: 'center', marginTop: spacing.lg },
  qrHint: { ...typography.labelSmall, color: colors.textMuted, marginTop: spacing.md },
  addressCard: { padding: spacing.lg, marginBottom: spacing.lg },
  addressHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  addressIcon: { fontSize: 18, marginRight: spacing.sm },
  addressTitle: { ...typography.headlineSmall, color: colors.textPrimary },
  addressText: { ...typography.bodyMedium, color: colors.textSecondary, marginBottom: spacing.md },
  directionsBtn: { alignSelf: 'flex-start' },
  directionsBtnText: { ...typography.labelMedium, color: colors.primary },
  paymentCard: { padding: spacing.lg, marginBottom: spacing.xl },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.sm },
  paymentLabel: { ...typography.bodyMedium, color: colors.textSecondary },
  paymentValue: { ...typography.bodyMedium, color: colors.textPrimary, fontWeight: '600' },
  paymentPaid: { ...typography.labelMedium, color: colors.success },
  actionButtons: { marginBottom: spacing.xl },
  secondaryActions: { flexDirection: 'row', gap: spacing.md, marginTop: spacing.md },
  secondaryBtn: {
    flex: 1, paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center',
    borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface,
  },
  secondaryBtnText: { ...typography.labelMedium, color: colors.textSecondary },
  cancelBtn: { borderColor: colors.error, backgroundColor: 'rgba(239, 68, 68, 0.1)' },
  cancelBtnText: { ...typography.labelMedium, color: colors.error },
});

export default AppointmentDetailsScreen;
