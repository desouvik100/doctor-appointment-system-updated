import { palette } from '../../theme/palette';


import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, ActivityIndicator } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, borderRadius } from '../../theme/typography';
import shadows from '../../theme/shadows';
import Avatar from '../../components/common/Avatar';
import doctorService from '../../services/api/doctorService';
import { resolveDoctorFee, calculateFeeBreakdown, formatFeeAmount } from '../../utils/doctorFee';

const ConfirmDetailsScreen = ({ navigation, route }) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    doctor,
    doctorId,
    clinicId,
    date,
    time,
    queueNumber,
    consultationType,
    patient,
    pendingBooking,
  } = route.params || {};

  const [currentDoctor, setCurrentDoctor] = useState(doctor || null);
  const resolvedDoctorId = doctorId || doctor?._id || doctor?.id || pendingBooking?.doctorId;
  const [loading, setLoading] = useState(!doctor && !!resolvedDoctorId);

  const hasCompleteDoctor = Boolean(currentDoctor?._id || currentDoctor?.id);
  useEffect(() => {
    const fetchDoctor = async () => {
      if (!resolvedDoctorId) return;
      try {
        setLoading(true);
        const res = await doctorService.getDoctorById(resolvedDoctorId);
        const resolved = res.doctor || res.data || res;
        setCurrentDoctor(resolved);
      } catch (err) {
        console.error('Failed to fetch doctor in ConfirmDetailsScreen:', err);
      } finally {
        setLoading(false);
      }
    };
    if (!hasCompleteDoctor) {
      fetchDoctor();
    }
  }, [resolvedDoctorId, hasCompleteDoctor]);

  const activeDoc = currentDoctor || doctor;

  if (loading) {
   return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={{ color: colors.textSecondary, marginTop: 10 }}>Loading doctor details...</Text>
      </View>
    );
  }

  if (!activeDoc && !resolvedDoctorId) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', padding: 20 }]}>
        <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
        <Text style={{ color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', textAlign: 'center', marginBottom: 20 }}>Doctor Information Missing</Text>
        <TouchableOpacity
          style={{ backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 }}
         onPress={() => navigation.goBack()}
        >
          <Text style={{ color: '#fff', fontWeight: 'bold' }}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const resolvedFee = resolveDoctorFee(activeDoc, consultationType);
  const feeBreakdown = calculateFeeBreakdown(
    pendingBooking?.consultationFee ?? resolvedFee.amount
  );
  const feeAvailable = feeBreakdown.valid;
  const consultationFee = feeBreakdown.consultationFee ?? 0;
  const platformFee =
    pendingBooking?.platformFee !== undefined && pendingBooking?.platformFee !== null
      ? Number(pendingBooking.platformFee)
      : feeBreakdown.platformFee;
  const totalPayable =
    pendingBooking?.amount !== undefined && pendingBooking?.amount !== null
      ? Number(pendingBooking.amount)
      : consultationFee + platformFee;

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    });
  };

  const formatDisplayTime = (timeStr) => {
    if (!timeStr) return 'Queue Slot';
    if (timeStr.includes('AM') || timeStr.includes('PM')) return timeStr;
    const parts = String(timeStr).split(':');
    if (parts.length < 2) return timeStr;
    const h = parseInt(parts[0], 10);
    const m = parts[1];
    if (Number.isNaN(h)) return timeStr;
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${m} ${suffix}`;
  };

  const displayClinicName =
    activeDoc?.clinicId?.name || activeDoc?.clinicName || activeDoc?.hospitalName || 'HealthSync Partner Clinic';
  const displayClinicAddress =
    [
      activeDoc?.clinicId?.address || activeDoc?.clinicAddress,
      activeDoc?.clinicId?.city || activeDoc?.city,
    ]
      .filter(Boolean)
      .join(', ') || 'Clinic address confirmed after booking';

  const handleProceed = () => {
    navigation.navigate('Payment', {
      doctor: activeDoc || doctor || {},
      doctorId: resolvedDoctorId,
      clinicId: clinicId || activeDoc?.clinicId?._id || activeDoc?.clinicId || null,
      date,
      time,
      queueNumber,
      consultationType,
      patient,
      pendingBooking,
    });
  };

  const displayWindow = pendingBooking?.consultationWindow || route.params?.consultationWindow || null;
  const appointmentDetails = [
    {
      icon: 'calendar-outline',
      label: displayWindow ? 'Date & Doctor Hours' : 'Date',
      value: displayWindow ? `${formatDate(date)} · ${displayWindow}` : `${formatDate(date)}`,
    },
    { icon: consultationType === 'online' ? 'videocam-outline' : 'medkit-outline', label: 'Consultation', value: consultationType === 'online' ? 'Online Video Consultation' : 'In-Person Clinic Visit' },
    { icon: 'ticket-outline', label: 'Your Queue Number', value: `#${queueNumber}` },
    { icon: 'person-outline', label: 'Patient Name', value: patient?.name || 'Self' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />
      <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]}
        style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
       <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
         <Text style={styles.headerTitle}>Confirm Details</Text>
          <Text style={styles.headerSub}>Verify details before payment</Text>
        </View>
        <View style={{ width: 36 }} />
      </LinearGradient>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.stepProgressRow}>
          <View style={[styles.stepDot, { backgroundColor: colors.primary }]}>
            <Text style={styles.stepCheck}>✓</Text>
          </View>

          <View style={[styles.stepLine, { backgroundColor: colors.primary }]} />
          <View style={[styles.stepDot, { backgroundColor: colors.primary }]}>
            <Text style={styles.stepCheck}>✓</Text>
          </View>
          <View style={[styles.stepLine, { backgroundColor: colors.primary }]} />
          <View style={[styles.stepDot, { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.surface }]} />
          <View style={[styles.stepLine, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider }]} />
          <View style={[styles.stepDot, { borderColor: colors.textMuted, borderWidth: 1, backgroundColor: colors.surface }]} />
        </View>
        <View style={styles.stepLabelRow}>
          <Text style={[styles.stepLabelText, { color: colors.primary }]}>Type</Text>
          <Text style={[styles.stepLabelText, { color: colors.primary }]}>Date</Text>
          <Text style={[styles.stepLabelText, { color: colors.primary, fontWeight: '700' }]}>Verify</Text>
          <Text style={[styles.stepLabelText, { color: colors.textMuted }]}>Pay</Text>
        </View>
        <View style={[styles.sectionCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>YOUR DOCTOR</Text>
          <View style={styles.doctorRow}>
            <Avatar imageUrl={activeDoc?.profilePhoto} name={activeDoc?.name} size="large" showBorder={false} />
            <View style={styles.doctorInfo}>
              <View style={styles.doctorNameRow}>
                <Text style={[styles.doctorName, { color: colors.textPrimary }]}>
                  {activeDoc?.name?.startsWith('Dr.') ? activeDoc?.name : `Dr. ${activeDoc?.name || 'Doctor'}`}
                </Text>
                <View style={[styles.verifiedBadge, { backgroundColor: colors.primary + '15' }]}>
                  <Text style={[styles.verifiedText, { color: colors.primary }]}>✔ Verified</Text>
                </View>
              </View>
              <Text style={[styles.doctorSpecialty, { color: colors.primary }]}>
                {activeDoc?.specialization || activeDoc?.specialty || 'Specialist'}
              </Text>
              <Text style={[styles.doctorExp, { color: colors.textMuted }]}>
                {[
                  activeDoc?.experience > 0 ? `🎓 ${activeDoc.experience} yrs exp` : null,
                  activeDoc?.rating > 0 ? `⭐ ${Number(activeDoc.rating).toFixed(1)}` : '⭐ New Clinician',
                  activeDoc?.qualification || null,
                ].filter(Boolean).join(' · ')}
              </Text>
            </View>
         </View>
        </View>
        <View style={[styles.sectionCard, { backgroundColor: colors.surface }]}>
         <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>APPOINTMENT SUMMARY</Text>
          {appointmentDetails.map(({ icon, label, value }) => (
            <View key={label} style={[styles.detailItemRow, { borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.04)' : palette.wash }]}>
              <View style={styles.detailLabelColumn}>
                <Ionicons name={icon} size={16} color={colors.primary} style={{ marginRight: 6 }} />
                <Text style={[styles.detailLabelText, { color: colors.textMuted }]}>{label}</Text>
             </View>
              <Text style={[styles.detailValueText, { color: colors.textPrimary }]}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={[styles.sectionCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>CLINIC & VENUE DETAILS</Text>
          {consultationType === 'online' ? (
            <View style={styles.clinicRow}>
              <View style={[styles.clinicIconBox, { backgroundColor: colors.primary + '15' }]}>
                <Ionicons name="videocam-outline" size={22} color={colors.primary} />
              </View>
              <View style={styles.clinicInfo}>
               <Text style={[styles.clinicNameText, { color: colors.textPrimary }]}>Video Consultation Room</Text>
                <Text style={[styles.clinicAddressText, { color: colors.textSecondary }]}>
                  A secure Google Meet/Zoom consultation link will be sent to your phone and email 15 mins before the session.
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.clinicRow}>
              <View style={[styles.clinicIconBox, { backgroundColor: colors.primary + '15' }]}>
                <Ionicons name="medkit-outline" size={22} color={colors.primary} />
              </View>
              <View style={styles.clinicInfo}>
                <Text style={[styles.clinicNameText, { color: colors.textPrimary }]}>
                  {displayClinicName}
                </Text>
                <Text style={[styles.clinicAddressText, { color: colors.textSecondary }]}>
                  {displayClinicAddress}
                </Text>
              </View>
            </View>
          )}
        </View>
        <View style={[styles.sectionCard, { backgroundColor: colors.surface }]}>
          <Text style={[styles.sectionHeading, { color: colors.textSecondary }]}>TRANSPARENT PRICING</Text>

          <View style={styles.pricingItemRow}>
            <Text style={[styles.pricingLabelText, { color: colors.textSecondary }]}>Doctor Consultation Fee</Text>
            <Text style={[styles.pricingValueText, { color: colors.textPrimary }]}>
              {feeAvailable ? formatFeeAmount(consultationFee) : 'Fee unavailable'}
            </Text>
          </View>

          <View style={styles.pricingItemRow}>
            <Text style={[styles.pricingLabelText, { color: colors.textSecondary }]}>Booking & Platform Fee</Text>
            <Text style={[styles.pricingValueText, { color: colors.textPrimary }]}>
              {feeAvailable ? (platformFee === 0 ? '₹0' : formatFeeAmount(platformFee)) : '—'}
            </Text>
          </View>

          <View style={[styles.pricingDivider, { backgroundColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider || '#E5E7EB' }]} />

          <View style={styles.pricingTotalRow}>
            <Text style={[styles.totalLabelText, { color: colors.textPrimary }]}>Total Payable Amount</Text>
            <Text style={[styles.totalValueText, { color: colors.primary }]}>
              {feeAvailable ? formatFeeAmount(totalPayable) : 'Fee unavailable'}
            </Text>
         </View>
        </View>
        <View style={[styles.trustPillBox, { backgroundColor: colors.success + '08', borderColor: colors.success + '30' }]}>
          <Ionicons name="shield-checkmark-outline" size={22} color={colors.success} style={{ marginRight: 10 }} />
          <View style={styles.trustMessageInfo}>
            <Text style={[styles.trustTitleText, { color: colors.success }]}>Razorpay Verified Secure Checkout</Text>
            <Text style={[styles.trustSubtext, { color: colors.textMuted }]}>
              Payments are processed securely with server-verified Razorpay orders.
            </Text>
          </View>
        </View>
        <View style={[styles.cancellationBox, { backgroundColor: colors.surface }]}>
          <Text style={[styles.cancellationTitleText, { color: colors.textPrimary }]}>Cancellation & Refund Policy</Text>
          <Text style={[styles.cancellationDescText, { color: colors.textSecondary }]}>
            • Full refund (less 2.5% gateway processing fee) if cancelled 6+ hours before appointment.
          </Text>
          <Text style={[styles.cancellationDescText, { color: colors.textSecondary }]}>
            • 50% refund if cancelled less than 6 hours before scheduled time.
          </Text>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
      <View style={[styles.bottomBar, { backgroundColor: colors.surface, borderTopColor: isDarkMode ? 'rgba(255,255,255,0.06)' : colors.divider || palette.wash }]}>
        <View style={styles.bottomPriceRow}>
          <View>
            <Text style={[styles.bottomPriceLabel, { color: colors.textMuted }]}>Total Payable</Text>
            <Text style={[styles.bottomPriceVal, { color: colors.textPrimary }]}>
              {feeAvailable ? formatFeeAmount(totalPayable) : 'Fee unavailable'}
            </Text>
         </View>
          <TouchableOpacity
            style={[styles.proceedBtnContainer, !feeAvailable && { opacity: 0.5 }]}
            onPress={handleProceed}
            disabled={!feeAvailable}
            activeOpacity={0.85}
          >
            <LinearGradient colors={colors.gradientPrimary || [palette.mint, palette.teal]} style={styles.proceedBtnGradient}>
              <Text style={[styles.proceedBtnText, { color: colors.textInverse }]}>
                Proceed to Payment →
              </Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
        <TouchableOpacity style={styles.changeDetailsBtn} onPress={() => navigation.goBack()}>
          <Text style={[styles.changeDetailsText, { color: colors.textSecondary }]}>Modify Appointment Details</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backIcon: { fontSize: 18, color: '#fff', fontWeight: '700' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { color: '#fff', ...typography.headlineMedium, fontWeight: '800' },
  headerSub: { color: 'rgba(255,255,255,0.75)', ...typography.labelSmall, marginTop: 2 },


  scrollContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.md },

  stepProgressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xxl,
  },
  stepDot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  stepCheck: { color: '#FFF', fontSize: 10, fontWeight: '900' },
  stepLine: { flex: 1, height: 2 },
  stepLabelRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.xl + 4, marginBottom: spacing.lg },
  stepLabelText: { fontSize: 11, fontWeight: '500' },

  sectionCard: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  sectionHeading: {
   ...typography.labelSmall,
   fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: spacing.md,
  },

  doctorRow: { flexDirection: 'row', alignItems: 'center' },
  doctorInfo: { flex: 1, marginLeft: spacing.md },
  doctorNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  doctorName: { ...typography.bodyLarge, fontWeight: '800' },
  verifiedBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  verifiedText: { fontSize: 9, fontWeight: '700' },
  doctorSpecialty: { ...typography.bodySmall, fontWeight: '600', marginTop: 2 },
  doctorExp: { ...typography.labelSmall, marginTop: 3 },

  detailItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
   borderBottomWidth: 1,
  },
  detailLabelColumn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  detailIcon: { fontSize: 16 },
  detailLabelText: { ...typography.bodyMedium },
  detailValueText: { ...typography.bodyMedium, fontWeight: '600' },

  clinicRow: { flexDirection: 'row', alignItems: 'center' },

  clinicIconBox: { width: 44, height: 44, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  clinicEmoji: { fontSize: 20 },
  clinicInfo: { flex: 1 },
  clinicNameText: { ...typography.bodyLarge, fontWeight: '700', marginBottom: 2 },
  clinicAddressText: { ...typography.bodySmall, lineHeight: 18 },

  pricingItemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.sm },
  pricingLabelText: { ...typography.bodyMedium },

  pricingValueText: { ...typography.bodyMedium, fontWeight: '600' },
  pricingDivider: { height: 1, marginVertical: spacing.md },
  pricingTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 2 },
  totalLabelText: { ...typography.bodyLarge, fontWeight: '800' },
  totalValueText: { fontSize: 22, fontWeight: '700' },

  trustPillBox: { flexDirection: 'row', alignItems: 'flex-start', borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.md },
  trustLockIcon: { fontSize: 20, marginRight: spacing.sm, marginTop: 1 },
  trustMessageInfo: { flex: 1 },
  trustTitleText: { ...typography.labelSmall, fontWeight: '800' },
  trustSubtext: { ...typography.bodySmall, fontSize: 11, lineHeight: 16, marginTop: 2 },

  cancellationBox: { borderRadius: borderRadius.lg, padding: spacing.lg, marginBottom: spacing.xl },
  cancellationTitleText: { ...typography.bodyMedium, fontWeight: '700', marginBottom: spacing.sm },
  cancellationDescText: { ...typography.bodySmall, lineHeight: 18, marginBottom: 2 },

  bottomBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.lg,
    borderTopWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.05, shadowRadius: 10, elevation: 6,
  },
  bottomPriceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  bottomPriceLabel: { ...typography.labelSmall, textTransform: 'uppercase', letterSpacing: 0.3 },
  bottomPriceVal: { ...typography.headlineMedium, fontWeight: '700', lineHeight: 28 },
  proceedBtnContainer: { flex: 1.3, borderRadius: borderRadius.lg, overflow: 'hidden', marginLeft: spacing.xl },
  proceedBtnGradient: { paddingVertical: spacing.lg, alignItems: 'center', justifyContent: 'center' },
  proceedBtnText: { ...typography.bodyLarge, fontWeight: '800' },
  changeDetailsBtn: { alignItems: 'center', paddingVertical: spacing.xs, marginTop: spacing.sm },
  changeDetailsText: { ...typography.labelMedium, fontWeight: '600' },
});

export default ConfirmDetailsScreen;
