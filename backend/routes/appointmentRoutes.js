const express = require('express');
const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const LoyaltyPoints = require('../models/LoyaltyPoints');
const OnlineSlot = require('../models/OnlineSlot');
const ClinicSlot = require('../models/ClinicSlot');
const { USE_RAZORPAY_PAYMENTS, validatePaymentConfiguration } = require('../config/paymentConfig');
const Clinic = require('../models/Clinic');
const { scheduleGoogleMeetGeneration } = require('../services/appointmentScheduler');
const TokenService = require('../services/tokenService');
const mongoose = require('mongoose');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');
const { requireCompletedPatientProfile } = require('../middleware/profileCompletionMiddleware');
const {
  validateObjectIdParam, 
 
  isValidObjectId 
} = require('../middleware/validateRequest');
const { verifyClinicAccess, filterByClinic, verifyDoctorAccess } = require('../middleware/clinicIsolation');
const cacheService = require('../services/cacheService');
const redisCache = require('../services/redisCache');
const {
  buildOccupiedAppointmentFilter,
  normalizeTime24,
  parseLocalDateBounds,
  getQueueSnapshot,
  allocateQueueSpot,
  invalidateQueueCache,
} = require('../services/unifiedQueueService'); 
const {
  emitAppointmentCreated,
  emitAppointmentUpdated,
  emitAppointmentCancelled,
  emitQueueUpdated,
  emitQueuePositionChanged,
} = require('../services/socketManager');
const { awardLoyaltyPoints } = require('../utils/loyaltyHelper');
const { resolveDoctorConsultationFee } = require('../utils/consultationFee');
const router = express.Router();

const getRequesterId = (user) => String(user?.id || user?.userId || user?._id || '');

const isAppointmentOwnerOrStaff = (user, appointment) => {
  if (!user || !appointment) return false;
  if (['admin', 'superadmin'].includes(user.role)) return true;
  const reqId = getRequesterId(user);
  const aptUserId = String(appointment.userId?._id || appointment.userId || '');
  const aptDoctorId = String(appointment.doctorId?._id || appointment.doctorId || '');
  const aptClinicId = String(appointment.clinicId?._id || appointment.clinicId || '');
  if (reqId && aptUserId === reqId) return true;
  if (user.role === 'doctor' && String(user.doctorId || reqId) === aptDoctorId) return true;
  if (['receptionist', 'clinic_staff'].includes(user.role) && user.clinicId && String(user.clinicId) === aptClinicId) {
    return true;
  }
  return false;
};

const isAppointmentClinicianOrAdmin = (user, appointment) => {
  if (!user || !appointment) return false;
  if (['admin', 'superadmin'].includes(user.role)) return true;
  const reqId = getRequesterId(user);
  const aptDoctorId = String(appointment.doctorId?._id || appointment.doctorId || '');
  const aptClinicId = String(appointment.clinicId?._id || appointment.clinicId || '');
  if (user.role === 'doctor' && String(user.doctorId || reqId) === aptDoctorId) return true;
  if (['receptionist', 'clinic_staff'].includes(user.role) && user.clinicId && String(user.clinicId) === aptClinicId) {
    return true;
  }
  return false;
};

const isTransactionUnsupportedError = (error) => {
  const msg = String(error?.message || '');
  return (
    error?.code === 20 ||
    error?.codeName === 'IllegalOperation' ||
    msg.includes('Transaction numbers are only allowed on a replica set member')
  );
};

async function runWithOptionalTransaction(fn) {
  let session = null;
  try {
    session = await mongoose.startSession();
    session.startTransaction();
    const result = await fn(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session?.inTransaction?.()) {
      await session.abortTransaction().catch(() => {});
    }
    if (isTransactionUnsupportedError(error)) {
      return fn(null);
    }
    throw error;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}


router.get('/', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const appointments = await Appointment.find()
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name address')
      .sort({ date: -1 });
    
    res.json(appointments);
  } catch (error) {
    // Quick fix: ignore this error for now
    console.log('Error fetching appointments:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
 
router.get('/my', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id;
   if (!userId) {
      return res.status(401).json({ success: false, message: 'Not authenticated' });
    }

    const { status } = req.query;
    const query = { userId };

    if (status === 'upcoming') {
      query.date = { $gte: new Date() };
      query.status = { $in: ['pending', 'confirmed', 'checked-in'] };
    } else if (status === 'past') {
      query.date = { $lt: new Date() };
   } else if (status === 'cancelled') {
      query.status = 'cancelled';
    }

    const appointments = await Appointment.find(query)
      .populate('doctorId', 'name specialization profilePhoto consultationFee')
      .populate('clinicId', 'name address city')
      .sort({ date: status === 'past' ? -1 : 1 })
      .limit(20);

  // This might be slow for 1000+ items
    const formattedAppointments = appointments.map(app => ({
      _id: app._id,
      id: app._id,
      date: app.date,
      time: app.time,
      status: app.status,
      type: app.consultationType || 'clinic',
      reason: app.reason,
      doctor: app.doctorId ? {
        _id: app.doctorId._id,
        name: app.doctorId.name,
        specialization: app.doctorId.specialization,
        photo: app.doctorId.profilePhoto,
        fee: app.doctorId.consultationFee
      } : null,
      clinic: app.clinicId ? {
        _id: app.clinicId._id,
        name: app.clinicId.name,
        address: app.clinicId.address,
        city: app.clinicId.city
      } : null,
      queueNumber: app.queueNumber,
      meetingLink: app.meetingLink,
      joinCode: app.joinCode
    }));

    res.json({ success: true, data: formattedAppointments });
  } catch (error) {
    console.error('Error fetching user appointments:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.get('/user/:userId', verifyToken, async (req, res) => {
  try {


    const tokenUserId = req.user.id?.toString() || req.user._id?.toString();
    const requestedUserId = req.params.userId?.toString();
    const isAllowed = req.user.role === 'admin' || 
                      req.user.role === 'receptionist' || 
                      req.user.role === 'doctor' ||
                      tokenUserId === requestedUserId;
    
    if (!isAllowed) {
      console.log('Access denied - token userId:', tokenUserId, 'requested userId:', requestedUserId, 'role:', req.user.role);
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const query = { userId: req.params.userId };
    if (req.user.role === 'receptionist' && req.user.clinicId) {
      query.clinicId = req.user.clinicId;
   }
    
    const appointments = await Appointment.find(query)
      .populate('doctorId', 'name specialization profilePhoto')
      .populate('clinicId', 'name address')
      .sort({ date: -1 });
    
    console.log(`Found ${appointments.length} appointments for user ${req.params.userId}`);
    res.json(appointments);
  } catch (error) {
    console.error('Error fetching user appointments:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/doctor/:doctorId', verifyToken, async (req, res) => {
  try {

    if (req.user.role !== 'admin' && req.user.role !== 'receptionist' && req.user.id !== req.params.doctorId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const appointments = await Appointment.find({ doctorId: req.params.doctorId })
     .populate('userId', 'name email phone')
      .populate('clinicId', 'name address')
      .sort({ date: -1 });
    
    res.json(appointments);
  } catch (error) {
    console.error('Error fetching doctor appointments:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/doctor/:doctorId/queue', verifyToken, verifyDoctorAccess, async (req, res) => {
  try {
    const { doctorId } = req.params;
    const { date, includeCompleted } = req.query;

    const { startOfDay, endOfDay } = parseLocalDateBounds(date);
    const statusList =
      includeCompleted === 'true' || includeCompleted === '1'
        ? ['pending', 'confirmed', 'in_progress', 'completed']
        : ['pending', 'confirmed', 'in_progress'];
    
    console.log(`📋 Fetching queue for doctor ${doctorId}`);
    console.log(`   Date range: ${startOfDay.toISOString()} to ${endOfDay.toISOString()}`);
    
    const appointments = await Appointment.find({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      status: { $in: statusList }
    })
     .populate('userId', 'name email phone profilePhoto')
      .populate('clinicId', 'name')
      .sort({ queueNumber: 1, tokenNumber: 1, time: 1 });
    
    console.log(`   Found ${appointments.length} appointments in queue`);
    
    res.json(appointments);
  } catch (error) {
    console.error('Error fetching doctor queue:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id/skip', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), async (req, res) => {
  try {
    const appointment = await Appointment.findById(req.params.id);

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentClinicianOrAdmin(req.user, appointment)) {
      return res.status(403).json({ message: 'Not authorized to reorder this queue' });
    }

    const spot = await allocateQueueSpot(
      appointment.doctorId,
      appointment.date,
      appointment.consultationType || 'in_person'
    );
    appointment.tokenNumber = spot.queueNumber;
    appointment.queueNumber = spot.queueNumber;
    appointment.notes = (appointment.notes || '') + ' [Skipped and moved to end of queue]';
    await appointment.save();
    await invalidateQueueCache(appointment.doctorId, appointment.date);

    res.json({ message: 'Patient moved to end of queue', appointment });
  } catch (error) {
    console.error('Error skipping patient:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/clinic/:clinicId', verifyTokenWithRole(['admin', 'receptionist', 'doctor']), verifyClinicAccess('clinicId'), async (req, res) => {
  try {
    const appointments = await Appointment.find({ clinicId: req.params.clinicId })
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization')
      .sort({ date: -1 });
    
    res.json(appointments);
  } catch (error) {
    console.error('Error fetching clinic appointments:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/check-availability', async (req, res) => {
  try {
    const { doctorId, date, time } = req.body;

    if (!doctorId || !date || !time) {
      return res.status(400).json({ message: 'Doctor ID, date, and time are required' });
    }

    const [year, month, day] = date.split('-').map(Number);
    const queryDate = new Date(year, month - 1, day);
 
    queryDate.setHours(0, 0, 0, 0);
    
    const startOfDay = new Date(queryDate);
    const endOfDay = new Date(queryDate);
    endOfDay.setHours(23, 59, 59, 999);
    const existingAppointment = await Appointment.findOne({
      doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      time,
      status: { $in: ['pending', 'confirmed', 'in_progress'] }
   });

    if (existingAppointment) {
      return res.json({
 
        available: false,
        message: 'Doctor is unavailable at this exact minute. Please choose another time.'
      });
    }

    return res.json({
      available: true,
     message: 'Time slot is available'
    });

  } catch (error) {
    console.error('Error checking availability:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/booked-times/:doctorId/:date', async (req, res) => {
  try {
    const { doctorId, date } = req.params;
    const occupiedFilter = buildOccupiedAppointmentFilter(doctorId, date);

    const appointments = await Appointment.find(occupiedFilter).select('time queueNumber tokenNumber');
    const bookedTimes = appointments.map(apt => normalizeTime24(apt.time)).filter(Boolean);

    res.json({
      bookedTimes,
      bookedCount: appointments.length,
      bookedQueueNumbers: appointments.map(a => Number(a.queueNumber || a.tokenNumber)).filter(Boolean),
    });

  } catch (error) {
    console.error('Error fetching booked times:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
router.get('/queue-info/:doctorId/:date', async (req, res) => {
  try {
    const { doctorId, date } = req.params;
    const { consultationType, fresh } = req.query;
    if (!isValidObjectId(doctorId)) {
      return res.status(400).json({ success: false, message: 'Invalid doctor ID format' });
    }
    if (typeof date !== 'string' || !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ success: false, message: 'Invalid date format. Expected YYYY-MM-DD' });
    }

    const cacheKey = `queue:${doctorId}:${date}:${consultationType || 'all'}`;
    const response = fresh
      ? await (async () => {
          const snap = await getQueueSnapshot(doctorId, date, consultationType || null);
          await cacheService.set(cacheKey, snap, 5, { jitterSeconds: 2 });
          return snap;
        })()
      : await cacheService.getOrSet(
          cacheKey,
          () => getQueueSnapshot(doctorId, date, consultationType || null),
          { ttlSeconds: 5, jitterSeconds: 2 }
        );

    res.json(response);

  } catch (error) {
    console.error('Error fetching queue info:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.get('/smart-queue/:doctorId/:date', async (req, res) => {
  try {
    const { doctorId, date } = req.params;
    const { queueNumber } = req.query;
    
    const smartQueueService = require('../services/smartQueueService');
    const result = await smartQueueService.getSmartQueueStatus(
      doctorId, 
      date, 
     queueNumber ? parseInt(queueNumber) : null
    );
    
    res.json(result);
  } catch (error) {
    console.error('Error fetching smart queue status:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});
router.get('/my-queue/:appointmentId', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.params;

    const apt = await Appointment.findById(appointmentId)
      .select('userId status consultationType date queueNumber tokenNumber doctorId')
      .lean();
    if (!apt) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }

    const reqUid = String(req.user?.id || req.user?.userId || '');
    if (req.user?.role === 'patient' && String(apt.userId) !== reqUid) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    if (apt.consultationType === 'online' || apt.consultationType === 'virtual') {
      return res.json({
        success: false,
        eligibleForClinicQueue: false,
        appointmentId,
        userStatus: apt.status || null,
        message: 'Video consultations do not participate in the in-clinic token queue.',
      });
    }

    const smartQueueService = require('../services/smartQueueService');
    const result = await smartQueueService.getUserQueueUpdate(appointmentId);

    res.json({
      ...result,
      eligibleForClinicQueue: true,
      appointmentId,
      userStatus: apt?.status || null,
      userCompleted: apt?.status === 'completed' || Boolean(result?.userCompleted),
    });
  } catch (error) {
    console.error('Error fetching user queue update:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.post('/', verifyToken, requireCompletedPatientProfile, async (req, res) => {
  const isPerformanceTest = process.env.PERFORMANCE_TEST === 'true';

  try {
    const { userId, doctorId, clinicId, date, time, reason, consultationType } = req.body;

    if (!userId || !doctorId || !clinicId || !date || !time || !reason) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    if (!isValidObjectId(userId) || !isValidObjectId(doctorId) || !isValidObjectId(clinicId)) {
      return res.status(400).json({ message: 'Invalid ID format' });
    }

    if (req.user?.role === 'patient' && getRequesterId(req.user) !== String(userId)) {
      return res.status(403).json({ message: 'Access denied: cannot create appointment for another user' });
    }

    if (consultationType && !['in_person', 'online'].includes(consultationType)) {
      return res.status(400).json({ message: 'Invalid consultation type. Must be "in_person" or "online"' });
    }

    const doctor = await Doctor.findById(doctorId);
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const clinic = await Clinic.findById(clinicId);
    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    const { appointmentDate, startOfDay, endOfDay } = parseLocalDateBounds(date);
    if (Number.isNaN(appointmentDate.getTime())) {
      return res.status(400).json({ message: 'Invalid appointment date' });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (appointmentDate < today) {
      return res.status(400).json({ message: 'Cannot book appointments in the past' });
    }

    const { calculateAuthoritativeAmounts } = require('../utils/consultationFee');
    const feeResult = resolveDoctorConsultationFee(doctor, consultationType || 'in_person');
    if (!feeResult.valid) {
      return res.status(400).json({ message: 'Doctor consultation fee is not configured or invalid' });
    }
    const { consultationFee, gst, platformFee, total: totalAmount } = calculateAuthoritativeAmounts(feeResult.amount);

    const runtimePayCfg = validatePaymentConfiguration(process.env);
    if (
      totalAmount > 0 &&
      !runtimePayCfg.useRazorpayPayments &&
      (runtimePayCfg.isProduction || runtimePayCfg.razorpayMode === 'live')
    ) {
      return res.status(503).json({
        message: 'Online payments are temporarily unavailable. Please try again later.',
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
      });
    }
    const requiresPayment = runtimePayCfg.useRazorpayPayments && totalAmount > 0;
    const paymentStatus = requiresPayment ? 'pending' : 'not_required';
    const appointmentStatus = requiresPayment ? 'pending_payment' : 'confirmed';

    const creationOutcome = await runWithOptionalTransaction(async (session) => {
      const existingQuery = Appointment.findOne({
        doctorId,
        date: { $gte: startOfDay, $lte: endOfDay },
        time: normalizeTime24(time) || time,
        status: { $in: ['pending', 'pending_payment', 'confirmed', 'in_progress'] }
      });
      if (session) existingQuery.session(session);
      const existingAppointment = await existingQuery;

      if (existingAppointment) {
        return {
          errorStatus: 409,
          payload: {
            message: 'This time slot is no longer available. Please choose another time.',
            conflict: true
          }
        };
      }

      const spot = await allocateQueueSpot(
        doctor,
        date,
        consultationType || 'in_person',
        time,
        session,
        { requireAvailableTime: true }
      );
      if (spot.isFull) {
        return {
          errorStatus: 400,
          payload: { message: 'Queue is full for this date.', isFull: true }
        };
      }
      if (spot.timeConflict) {
        return {
          errorStatus: 409,
          payload: {
            message: 'This time slot is no longer available. Please choose another time.',
            conflict: true
          }
        };
      }

      const appointmentData = {
        userId,
        doctorId,
        clinicId,
        date: appointmentDate,
        time: spot.assignedTime || time,
        queueNumber: spot.queueNumber,
        tokenNumber: spot.tokenNumber,
        estimatedArrivalTime: spot.estimatedArrivalTime,
        reason,
        consultationType: consultationType || 'in_person',
        status: appointmentStatus,
        paymentStatus: paymentStatus,
        payment: {
          consultationFee,
          platformFee,
          totalAmount,
          paymentStatus: paymentStatus
        }
      };

      const created = new Appointment(appointmentData);
      if (created.consultationType === 'online' && !isPerformanceTest) {
        created.generateJoinCode();
      }
      await created.save(session ? { session } : {});
      return { appointment: created };
    });

    if (creationOutcome.errorStatus) {
      return res.status(creationOutcome.errorStatus).json(creationOutcome.payload);
    }
    const appointment = creationOutcome.appointment;

    const doctorCode = doctor.specialization?.substring(0, 5).toUpperCase() || 'GEN';
    const tokenResult = await TokenService.generateTokenForAppointment(appointment._id, doctorCode);
    
    if (tokenResult.success) {
      console.log(`✅ Token generated for appointment ${appointment._id}: ${tokenResult.token}`);
    }

    if (appointment.consultationType === 'online' && !isPerformanceTest) {
      try {
        const { generateMeetingLink } = require('../services/googleMeetService');
        const { sendAppointmentEmail } = require('../services/emailService');
        
        console.log(`🔄 Generating Meet link immediately for appointment ${appointment._id}...`);
        console.log(`📧 Patient email: ${user.email || 'NOT SET'}`);
        console.log(`📧 Doctor email: ${doctor.email || 'NOT SET'}`);

        const meetResult = await generateMeetingLink({
          ...appointment.toObject(),
          userId: user,
          doctorId: doctor
        });
        
        if (meetResult.success) {
          appointment.googleMeetLink = meetResult.meetLink;
          appointment.googleEventId = meetResult.eventId || null;
          appointment.meetLinkGenerated = true;
          appointment.meetLinkGeneratedAt = new Date();
          appointment.meetingLink = meetResult.meetLink;
          appointment.meetingProvider = meetResult.provider || 'google-meet';

          if (meetResult.doctorLink) {
            appointment.doctorMeetLink = meetResult.doctorLink;
         }
          if (meetResult.patientLink) {
           appointment.patientMeetLink = meetResult.patientLink;
          }
          
         await appointment.save();
          
         console.log(`✅ Meet link generated: ${meetResult.meetLink} (Provider: ${meetResult.provider})`);
          console.log(`📧 Doctor email: ${doctor.email || 'NOT SET'}`);
         console.log(`📧 Patient email: ${user.email || 'NOT SET'}`);

          try {
            const populatedForEmail = await Appointment.findById(appointment._id)
              .populate('userId', 'name email phone')
              .populate('doctorId', 'name email specialization')
              .populate('clinicId', 'name address');
            
            await sendAppointmentEmail(populatedForEmail, 'patient');
            appointment.meetLinkSentToPatient = true;
            console.log(`✅ Email sent to patient: ${user.email}`);

            if (user.phone) {
              try {
                const { sendAppointmentConfirmationSMS } = require('../services/smsService');
               await sendAppointmentConfirmationSMS(appointment, user, doctor);
                console.log(`✅ SMS sent to patient: ${user.phone}`);
              } catch (smsError) {
                console.error(`❌ Failed to send SMS to patient:`, smsError.message);
              }

              try {
                const whatsappService = require('../services/whatsappService');
                const appointmentDate = new Date(appointment.date).toLocaleDateString('en-IN', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric'
                });
                await whatsappService.sendAppointmentConfirmation(user.phone, {
                  patientName: user.name,
                  doctorName: doctor.name,
                  date: appointmentDate,
                  time: appointment.time,
                  clinicName: populatedForEmail.clinicId?.name || 'HealthSync Clinic',
                  appointmentId: appointment._id.toString().slice(-8).toUpperCase()
                });
                console.log(`✅ WhatsApp sent to patient: ${user.phone}`);
              } catch (whatsappError) {
                console.error(`❌ Failed to send WhatsApp to patient:`, whatsappError.message);
              }
            }

            if (doctor.email) {
              try {
                await sendAppointmentEmail(populatedForEmail, 'doctor');
                appointment.meetLinkSentToDoctor = true;
                console.log(`✅ Email sent to doctor: ${doctor.email}`);
              } catch (doctorEmailError) {
                console.error(`❌ Failed to send email to doctor (${doctor.email}):`, doctorEmailError.message);
              }
            } else {
              console.warn(`⚠️ Doctor ${doctor.name} has no email configured - cannot send Meet link`);
            }
            
            await appointment.save();
         } catch (emailError) {
            console.error('❌ Error sending appointment emails:', emailError.message);
          }
        } else {
          console.error(`❌ Meet link generation failed: ${meetResult.error}`);
        }
      } catch (meetError) {
        console.error('❌ Error generating meet link:', meetError.message);
       scheduleGoogleMeetGeneration(appointment);
      }
    }
    
    const populatedAppointment = await Appointment.findById(appointment._id)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization consultationFee email')
      .populate('clinicId', 'name address');

 
    let invoiceResult = null;
    if (!isPerformanceTest) {
      try {
        const { generateAndSendInvoice } = require('../services/invoiceService');
        invoiceResult = await generateAndSendInvoice(
        populatedAppointment,
        populatedAppointment.userId,
        populatedAppointment.doctorId,
        populatedAppointment.clinicId,
        {
          consultationFee,
         platformFee,
          tax: gst,
          totalAmount,
          status: 'pending'
       }
      );
       if (invoiceResult.success) {
          console.log(`✅ Invoice ${invoiceResult.invoiceNumber} sent to ${populatedAppointment.userId?.email}`);

          appointment.invoiceNumber = invoiceResult.invoiceNumber;
          await appointment.save();
        }
      } catch (invoiceError) {
        console.error('❌ Invoice sending failed:', invoiceError.message);
      }
    }

    await invalidateQueueCache(doctorId, date);
    emitAppointmentCreated(populatedAppointment);
    
    res.status(201).json({
     ...populatedAppointment.toObject(),
      requiresPayment,
      testMode: !requiresPayment && runtimePayCfg.allowSimulatedFallback,
      paymentBreakdown: {
        consultationFee,
        gst,
        platformFee,
        totalAmount
      },
      token: tokenResult.token,
     tokenExpiredAt: tokenResult.expiresAt
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: 'Concurrent booking conflict detected. Please retry.', conflict: true });
    }
    console.error('Error creating appointment:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});


router.post('/queue-booking', verifyToken, async (req, res) => {
  let session = null;
  try {
    const { userId, doctorId, clinicId, date, reason, consultationType, urgencyLevel, reminderPreference, sendEstimatedTimeEmail } = req.body;

    console.log('QUEUE BOOKING BODY', JSON.stringify(req.body, null, 2));

    if (!userId || !doctorId || !date) {
      console.error('❌ Missing required fields:', { userId: !!userId, doctorId: !!doctorId, date: !!date });
      return res.status(400).json({ message: 'User, doctor and date are required', missing: { userId: !userId, doctorId: !doctorId, date: !date } });
    }

    if (typeof date !== 'string' || !date.match(/^\d{4}-\d{2}-\d{2}$/)) {
      console.error('❌ Invalid date format:', date);
      return res.status(400).json({ message: 'Invalid date format. Expected YYYY-MM-DD' });
    }

    const tokenUserId = req.user?.id?.toString() || req.user?.userId?.toString();
    const bodyUserId = userId?.toString();
    if (tokenUserId && bodyUserId && tokenUserId !== bodyUserId) {
      console.error('❌ userId mismatch — token:', tokenUserId, 'body:', bodyUserId);
      return res.status(403).json({ success: false, message: 'User ID mismatch. Please log in again.' });
    }

    const appointmentReason = reason || 'General Consultation';

    const doctor = await Doctor.findById(doctorId).populate('clinicId');
    if (!doctor) {
      return res.status(404).json({ message: 'Doctor not found' });
    }

   const resolvedClinicId = clinicId || (doctor.clinicId?._id || doctor.clinicId);
    if (!resolvedClinicId) {
      console.error('❌ Queue booking failed: No clinicId for doctor', doctorId);
      return res.status(400).json({ message: 'Unable to book appointment. Doctor clinic information is missing.' });
   }

    const clinic = await Clinic.findById(resolvedClinicId);
    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

   const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const [year, month, day] = date.split('-').map(Number);
    const appointmentDate = new Date(year, month - 1, day);
    appointmentDate.setHours(0, 0, 0, 0);

    const { startOfDay, endOfDay } = parseLocalDateBounds(appointmentDate);
    const appointmentConsultationType = consultationType || 'in_person';
    const isVirtual = appointmentConsultationType === 'online' || appointmentConsultationType === 'virtual';

    const { calculateAuthoritativeAmounts } = require('../utils/consultationFee');
    const feeResult = resolveDoctorConsultationFee(doctor, appointmentConsultationType);
    if (!feeResult.valid) {
      return res.status(400).json({ message: 'Doctor consultation fee is not configured or invalid' });
    }
    const { consultationFee, gst, platformFee, total: totalAmount } = calculateAuthoritativeAmounts(feeResult.amount);
    const isFreeConsult = totalAmount === 0;
    const requestedPaymentStatus = isFreeConsult ? 'not_required' : 'pending';
    const requestedStatus = isFreeConsult ? 'confirmed' : 'pending_payment';

    const VALID_PAYMENT_METHODS = ['card', 'upi', 'netbanking', 'wallet'];
    const rawPaymentMethod = req.body.paymentMethod || 'card';
    const safePaymentMethod = VALID_PAYMENT_METHODS.includes(rawPaymentMethod) ? rawPaymentMethod : 'card';

    const bookingOutcome = await runWithOptionalTransaction(async (txSession) => {
      const dupQuery = Appointment.findOne({
        userId,
        doctorId,
        date: { $gte: startOfDay, $lte: endOfDay },
        status: { $in: ['pending', 'pending_payment', 'confirmed', 'in_progress'] }
      });
      if (txSession) dupQuery.session(txSession);
      const duplicateAppointment = await dupQuery;

      if (duplicateAppointment) {
        console.warn(`⚠️ DUPLICATE BOOKING BLOCKED: User ${userId} already has an active appointment with Doctor ${doctorId} on ${date}`);
        return {
          errorStatus: 400,
          payload: {
            success: false,
            message: 'You already have an active appointment booked with this doctor for this day.'
          }
        };
      }

      const spot = await allocateQueueSpot(
        doctor,
        date,
        appointmentConsultationType,
        req.body.time,
        txSession
      );

      if (spot.isFull) {
        return {
          errorStatus: 400,
          payload: {
            message: `No ${isVirtual ? 'virtual consultation' : 'in-clinic'} slots available for this date. Please select another date.`,
            isFull: true,
            consultationType: appointmentConsultationType,
          }
        };
      }

      const qNum = spot.queueNumber;
      const estTime = spot.estimatedArrivalTime;
      const appointmentTime = spot.assignedTime || req.body.time || estTime;

      const appointmentData = {
        userId,
        doctorId,
        clinicId: resolvedClinicId,
        date: appointmentDate,
        time: appointmentTime,
        tokenNumber: qNum,
        queueNumber: qNum,
        estimatedArrivalTime: estTime,
        ...(req.body.slotId ? { slotId: req.body.slotId } : {}),
        ...(req.body.slotType ? { slotType: req.body.slotType } : {}),

        reason: appointmentReason,
        consultationType: appointmentConsultationType,
        urgencyLevel: urgencyLevel || 'normal',
        reminderPreference: reminderPreference || 'email',
        status: requestedStatus,
        paymentStatus: requestedPaymentStatus,
        payment: {
          consultationFee,
          gst,
          platformFee,
          totalAmount,
          paymentStatus: requestedPaymentStatus,
          paymentMethod: safePaymentMethod,
        },
      };

      const created = new Appointment(appointmentData);
      if (created.consultationType === 'online') {
        created.generateJoinCode();
      }
      await created.save(txSession ? { session: txSession } : {});
      return { appointment: created, queueNumber: qNum, estimatedTime: estTime };
    });

    if (bookingOutcome.errorStatus) {
      return res.status(bookingOutcome.errorStatus).json(bookingOutcome.payload);
    }

    const { appointment, queueNumber, estimatedTime } = bookingOutcome;
    await invalidateQueueCache(doctorId, date);
    console.log(`✅ Appointment saved: ${appointment._id} (Queue #${queueNumber})`);
    let tokenResult = { success: false, token: null };
    try {
     const doctorCode = doctor.specialization?.substring(0, 5).toUpperCase() || 'GEN';
     const TokenService = require('../services/tokenService');
      tokenResult = await TokenService.generateTokenForAppointment(appointment._id, doctorCode);
      console.log(`✅ Token generated: ${tokenResult.token}`);
    } catch (tokenError) {
      console.error('❌ Token generation failed (non-fatal):', tokenError.message);
    }

    if (requestedStatus !== 'pending_payment') {
      const userReminderPref = reminderPreference || 'email';
      
      if ((userReminderPref === 'email' || userReminderPref === 'both') && user.email && sendEstimatedTimeEmail) {
        try {
          const { sendQueueBookingEmail } = require('../services/emailService');
          await sendQueueBookingEmail({
            patientName: user.name,
            patientEmail: user.email,
            doctorName: doctor.name,
            specialization: doctor.specialization,
            clinicName: doctor.clinicId?.name || 'HealthSync Clinic',
            date: appointmentDate.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
            queueNumber,
            estimatedTime: formatTimeForEmail(estimatedTime),
            consultationType: consultationType || 'in_person',
            tokenNumber: tokenResult?.token || `Q${queueNumber}`
          });
          console.log(`✅ Queue booking email sent to ${user.email}`);
        } catch (emailError) {
          console.error('❌ Error sending queue booking email (non-fatal):', emailError.message);
        }
      }
      
      if ((userReminderPref === 'sms' || userReminderPref === 'both') && user.phone) {
        try {
          const { sendAppointmentConfirmationSMS } = require('../services/smsService');
         await sendAppointmentConfirmationSMS(
            { ...appointment.toObject(), time: estimatedTime },
            user,
            doctor
          );
         console.log(`✅ Queue booking SMS sent to ${user.phone}`);
       } catch (smsError) {
         console.error('❌ Error sending queue booking SMS (non-fatal):', smsError.message);
        }
        
        try {
          const whatsappService = require('../services/whatsappService');
          const formattedDate = appointmentDate.toLocaleDateString('en-IN', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
          });
          await whatsappService.sendAppointmentConfirmation(user.phone, {
            patientName: user.name,
            doctorName: doctor.name,
            date: formattedDate,
            time: estimatedTime || 'Queue-based',
            clinicName: doctor.clinicId?.name || 'HealthSync Clinic',
            appointmentId: appointment._id.toString().slice(-8).toUpperCase()
          });
          console.log(`✅ WhatsApp sent to patient: ${user.phone}`);
        } catch (whatsappError) {
          console.error('❌ Failed to send WhatsApp (non-fatal):', whatsappError.message);
        }
      }
    }

    let loyaltyResult = { success: false };
    try {
      loyaltyResult = await awardLoyaltyPoints(
        userId,
        'appointment',
        appointment._id,
        null,
        `Booked appointment with Dr. ${doctor.name}`
      );
    } catch (loyaltyError) {
      console.error('[LOYALTY] Unexpected throw (non-fatal):', loyaltyError.message);
    }

    let populatedAppointment;
    try {
      populatedAppointment = await Appointment.findById(appointment._id)
        .populate('userId', 'name email phone')
        .populate('doctorId', 'name specialization consultationFee email')
        .populate('clinicId', 'name address');
    } catch (populateError) {
      console.error('❌ Populate failed (non-fatal), using raw appointment:', populateError.message);
      populatedAppointment = appointment;
    }

    console.log(`✅ Queue booking completed successfully for appointment ${appointment._id}`);

    try {
      emitAppointmentCreated(populatedAppointment);
    } catch (socketError) {
      console.error('❌ Socket emit failed (non-fatal):', socketError.message);
    }

    res.status(201).json({
      success: true,
      ...populatedAppointment.toObject(),
      queueNumber,
      estimatedTime,
      token: tokenResult?.token || `Q${queueNumber}`,
      loyaltyPoints: loyaltyResult?.success ? {
        earned: loyaltyResult.points,
        tier: loyaltyResult.tier
      } : null
    });

  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: 'Concurrent booking conflict detected. Please retry.',
        conflict: true
      });
    }
    console.error('❌ Error creating queue booking:', error);
    res.status(500).json({
      success: false,
      message: 'Server error',
      error: error.message,
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});


router.post('/slot-booking', verifyToken, async (req, res) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { userId, doctorId, clinicId, slotId, slotType, date, time, reason, consultationType } = req.body;
    const tokenUserId = req.user?.id?.toString() || req.user?.userId?.toString();
    if (req.user?.role === 'patient' && tokenUserId && userId && String(userId) !== tokenUserId) {
      throw new Error('VALIDATION_ERROR: User ID mismatch');
    }

    console.log('📋 Slot-based booking request:', { userId, doctorId, slotId, slotType, consultationType });

    if (!userId || !doctorId || !slotId || !slotType || !date || !time) {
      throw new Error('Missing required fields: userId, doctorId, slotId, slotType, date, time');
    }

    if (slotType === 'online' && consultationType !== 'online') {
      throw new Error('VALIDATION_ERROR: Cannot book online slot for in-person appointment');
    }
    if (slotType === 'clinic' && consultationType === 'online') {
      throw new Error('VALIDATION_ERROR: Cannot book clinic slot for online appointment');
   }

    const doctor = await Doctor.findById(doctorId).populate('clinicId');
    if (!doctor) {
      throw new Error('Doctor not found');
    }

    const user = await User.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }

    let slot;
   if (slotType === 'online') {
      slot = await OnlineSlot.findOneAndUpdate(
        {
          _id: slotId,
          isBooked: false,
          isBlocked: false,
          slotType: 'online' 
        },
        {
          $set: {
            isBooked: true,
            bookedBy: userId,
            bookedAt: new Date()
          }
        },
        { new: true, session }
      );
      
      if (!slot) {
        throw new Error('Online slot is no longer available or invalid');
      }
    } else if (slotType === 'clinic') {
      slot = await ClinicSlot.findOneAndUpdate(
        {
          _id: slotId,
          isBooked: false,
          isBlocked: false,
          slotType: 'clinic' 
        },
        {
          $set: {
            isBooked: true,
            bookedBy: userId,
           bookedAt: new Date()
          }
        },
        { new: true, session }
      );
      
      if (!slot) {
        throw new Error('Clinic slot is no longer available or invalid');
      }
   } else {
      throw new Error('Invalid slot type. Must be "online" or "clinic"');
   }

    const [year, month, day] = date.split('-').map(Number);
    const appointmentDate = new Date(year, month - 1, day);
    appointmentDate.setHours(0, 0, 0, 0);

    const resolvedClinicId = clinicId || doctor.clinicId?._id || doctor.clinicId;
    if (resolvedClinicId) {
      const clinic = await Clinic.findById(resolvedClinicId);
      if (!clinic) {
        throw new Error('VALIDATION_ERROR: Clinic not found');
      }
 
    }

    const { resolveDoctorConsultationFee, calculateAuthoritativeAmounts } = require('../utils/consultationFee');
    const feeResult = resolveDoctorConsultationFee(doctor, consultationType);
    if (!feeResult.valid) {
      throw new Error('VALIDATION_ERROR: Doctor consultation fee is not configured or invalid');
    }
    const { consultationFee, gst, platformFee, total: totalAmount } = calculateAuthoritativeAmounts(feeResult.amount);

    const slotSpot = await allocateQueueSpot(doctor, date, consultationType || 'in_person', time, session);
    if (slotSpot.isFull) {
      throw new Error('Queue is full for this date');
    }

    const appointmentData = {
      userId,
      doctorId,
      clinicId: resolvedClinicId,
      date: appointmentDate,
      time: slotSpot.assignedTime || time,
      queueNumber: slotSpot.queueNumber,
      tokenNumber: slotSpot.tokenNumber,
      estimatedArrivalTime: slotSpot.estimatedArrivalTime,
      reason: reason || 'General Consultation',
      consultationType: consultationType,

      slotId: slotId,
      slotType: slotType,
      status: 'confirmed',
      paymentStatus: 'not_required',
      payment: {
        consultationFee,
        gst,
        platformFee,
        totalAmount,
        paymentStatus: 'not_required'
      }
    };

    const appointment = new Appointment(appointmentData);

    if (consultationType === 'online') {
      appointment.generateJoinCode();
    }

    await appointment.save({ session });

    if (slotType === 'online') {
      await OnlineSlot.findByIdAndUpdate(slotId, { appointmentId: appointment._id }, { session });
    } else {
      await ClinicSlot.findByIdAndUpdate(slotId, { appointmentId: appointment._id }, { session });
    }

    let tokenResult = { success: false, token: null };
   try {
     const doctorCode = doctor.specialization?.substring(0, 5).toUpperCase() || 'GEN';
      tokenResult = await TokenService.generateTokenForAppointment(appointment._id, doctorCode);
    } catch (tokenError) {
      console.error('Token generation failed:', tokenError.message);
    }

    await session.commitTransaction();
    await invalidateQueueCache(doctorId, date);
    const populatedAppointment = await Appointment.findById(appointment._id)
      .populate('userId', 'name email phone')
     .populate('doctorId', 'name specialization consultationFee email')
      .populate('clinicId', 'name address');

    console.log(`✅ Slot-based booking completed: ${appointment._id} (${slotType})`);

    emitAppointmentCreated(populatedAppointment);

    res.status(201).json({
      success: true,
      ...populatedAppointment.toObject(),
      slotType,
      slotId,
      token: tokenResult?.token || `SB${appointment._id.toString().slice(-6).toUpperCase()}`
   });

  } catch (error) {
    await session.abortTransaction();
    console.error('❌ Slot-based booking error:', error);

    if (error.message.startsWith('VALIDATION_ERROR:')) {
      return res.status(400).json({ 
        success: false, 
        message: error.message.replace('VALIDATION_ERROR: ', ''),
        validationError: true
      });
    }
    
    res.status(500).json({ 
      success: false, 
      message: error.message || 'Booking failed'
    });
  } finally {
    session.endSession();
  }
});


router.post('/walk-in', verifyTokenWithRole(['receptionist', 'doctor', 'admin']), async (req, res) => {
  try {
    const { 
      doctorId, 
     clinicId, 
      date, 
      reason,

      patientName,
      patientPhone,
      patientEmail,
 
      patientAge,
      patientGender,

      userId,

      addedBy,
      consultationType
    } = req.body;

    if (!doctorId || !date) {
      return res.status(400).json({ message: 'Doctor and date are required' });
    }

    if (!userId && !patientName) {
      return res.status(400).json({ message: 'Either user ID or patient name is required' });
    }

    const userRole = req.user?.role;
   const userClinicId = req.user?.clinicId;
    
    if (userRole !== 'admin') {
      const requesterDoctorId = String(req.user?.doctorId || req.user?.id || '');
      if (userRole === 'doctor' && requesterDoctorId !== String(doctorId)) {
        return res.status(403).json({ message: 'Doctors can only add patients to their own queue' });
      }

      if (userRole === 'receptionist' && clinicId && userClinicId) {
        if (userClinicId.toString() !== clinicId.toString()) {
          return res.status(403).json({ message: 'Access denied - you can only add patients to your clinic' });
        }
      }
    }

    const doctor = await Doctor.findById(doctorId);
    if (!doctor) {
     return res.status(404).json({ message: 'Doctor not found' });
 
    }

    if (userId) {
      const user = await User.findById(userId);
      if (!user) {
        return res.status(404).json({ message: 'User not found' });
      }
    }

    const resolvedClinicId = clinicId || doctor.clinicId;
    if (resolvedClinicId) {
      const clinic = await Clinic.findById(resolvedClinicId);
      if (!clinic) {
        return res.status(404).json({ message: 'Clinic not found' });
      }
   }

    const { appointmentDate } = parseLocalDateBounds(date);
    const walkInType = consultationType || 'in_person';
    const requestedWalkInTime = req.body.time || null;
    const walkInSpot = await allocateQueueSpot(
      doctor,
      date,
      walkInType,
      requestedWalkInTime,
      null,
      { requireAvailableTime: Boolean(requestedWalkInTime) }
    );

    if (walkInSpot.isFull) {
      return res.status(400).json({
        message: 'No slots available for this date.',
        isFull: true
      });
    }
    if (walkInSpot.timeConflict) {
      return res.status(409).json({
        message: 'This time slot is already booked. Please choose another time.',
        conflict: true
      });
    }

    const queueNumber = walkInSpot.queueNumber;
    const estimatedTime = walkInSpot.assignedTime || walkInSpot.estimatedArrivalTime;

    const appointmentData = {
      doctorId,
      clinicId: resolvedClinicId,
      date: appointmentDate,
      time: estimatedTime,
      queueNumber,
      tokenNumber: queueNumber,
      estimatedArrivalTime: estimatedTime,
      reason: reason || 'Walk-in Consultation',
      consultationType: walkInType,
      status: 'confirmed',
      paymentStatus: 'not_required',
      bookingSource: 'offline',
      isWalkIn: !userId,
      addedBy: getRequesterId(req.user) || addedBy || null
    };

    if (userId) {
      appointmentData.userId = userId;
    } else {

      appointmentData.walkInPatient = {
       name: patientName,
        phone: patientPhone,
        email: patientEmail,
        age: patientAge,
        gender: patientGender
      };

      let walkInUser = await User.findOne({ email: 'walkin@healthsyncpro.in' });
      if (!walkInUser) {
        const bcrypt = require('bcryptjs');
        walkInUser = new User({
          name: 'Walk-In Patient',
         email: 'walkin@healthsyncpro.in',
          password: await bcrypt.hash(require('crypto').randomBytes(32).toString('hex'), 10),
          role: 'patient',
          isActive: true,
          approvalStatus: 'approved'
        });
        await walkInUser.save();
     }
      appointmentData.userId = walkInUser._id;
    }

    const appointment = new Appointment(appointmentData);
    await appointment.save();

    const doctorCode = doctor.specialization?.substring(0, 5).toUpperCase() || 'GEN';
   const TokenService = require('../services/tokenService');
    const tokenResult = await TokenService.generateTokenForAppointment(appointment._id, doctorCode);

    const populatedAppointment = await Appointment.findById(appointment._id)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization consultationFee')
      .populate('clinicId', 'name address');

    await invalidateQueueCache(doctorId, date);
    emitAppointmentCreated(populatedAppointment);

    res.status(201).json({
      success: true,
      message: 'Walk-in patient added to queue',
      ...populatedAppointment.toObject(),
      queueNumber,
      tokenNumber: queueNumber,
      estimatedTime,
      token: tokenResult.token,
      bookingSource: 'offline'
    });

  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: 'Concurrent queue allocation conflict. Please retry.', conflict: true });
    }
    console.error('Error creating walk-in booking:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/doctor/:doctorId/today-queue', verifyToken, verifyDoctorAccess, async (req, res) => {
  try {
    const { doctorId } = req.params;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
   const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const appointments = await Appointment.find({
      doctorId,
      date: { $gte: today, $lt: tomorrow },
      status: { $in: ['pending', 'confirmed', 'in_progress'] }
    })
    .populate('userId', 'name email phone profilePhoto')
    .sort({ queueNumber: 1 });
    const queue = appointments.map(apt => ({
      _id: apt._id,
      queueNumber: apt.queueNumber,
     estimatedTime: apt.estimatedArrivalTime,
      status: apt.status,
  // NOTE: temporary workaround
      consultationType: apt.consultationType,
      reason: apt.reason,
      bookingSource: apt.bookingSource || 'online',
      isWalkIn: apt.isWalkIn,
      patient: apt.isWalkIn ? {
        name: apt.walkInPatient?.name,
        phone: apt.walkInPatient?.phone,
        age: apt.walkInPatient?.age,
        gender: apt.walkInPatient?.gender,
        isWalkIn: true
      } : {
        _id: apt.userId?._id,
        name: apt.userId?.name,
        email: apt.userId?.email,
        phone: apt.userId?.phone,
       profilePhoto: apt.userId?.profilePhoto,
        isWalkIn: false
      }
    }));

    const onlineCount = appointments.filter(a => a.bookingSource === 'online' || !a.bookingSource).length;
    const offlineCount = appointments.filter(a => a.bookingSource === 'offline').length;

    res.json({
      success: true,
      queue,
      stats: {
        total: appointments.length,
        online: onlineCount,
        offline: offlineCount,
        pending: appointments.filter(a => a.status === 'pending').length,
        confirmed: appointments.filter(a => a.status === 'confirmed').length,
        inProgress: appointments.filter(a => a.status === 'in_progress').length
      }
    });

  } catch (error) {
    console.error('Error fetching today queue:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

function formatTimeForEmail(time) {
  if (!time) return '';
  const [hours, minutes] = time.split(':');
  const hour = parseInt(hours);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  return `${hour12}:${minutes} ${ampm}`;
}

router.put('/:id/status', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), async (req, res) => {
  try {
    const { status } = req.body;
    const allowedStatuses = ['pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ message: 'Invalid appointment status' });
    }

    const existingAppointment = await Appointment.findById(req.params.id);
    if (!existingAppointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentClinicianOrAdmin(req.user, existingAppointment)) {
      return res.status(403).json({ message: 'Access denied: cannot update this appointment status' });
    }

    const previousStatus = existingAppointment.status;
    const updateData = { status };

    if (status === 'in_progress' && previousStatus !== 'in_progress') {
      updateData.consultationStartTime = existingAppointment.consultationStartTime || new Date();
      updateData.consultationStatus = 'in_progress';
    }

    if (status === 'completed') {
      updateData.consultationEndTime = new Date();
      updateData.consultationStatus = 'completed';
    }

    const appointment = await Appointment.findByIdAndUpdate(
      req.params.id,
      updateData,
      { new: true }
    )
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization consultationFee consultationSettings')
      .populate('clinicId', 'name address');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    if (status === 'completed' && appointment.consultationStartTime) {
     const durationMinutes = Math.round(
        (new Date() - new Date(appointment.consultationStartTime)) / 60000
      );
      console.log(`📊 Consultation completed: ${durationMinutes} minutes (Dr. ${appointment.doctorId?.name})`);
      await Appointment.findByIdAndUpdate(req.params.id, {
        consultationDuration: durationMinutes * 60
      });
    }

    if (status === 'completed' && previousStatus !== 'completed' && appointment.doctorId) {
      try {
        const DoctorWallet = require('../models/DoctorWallet');
        const wallet = await DoctorWallet.getOrCreateWallet(appointment.doctorId._id);

        const feeLookup = appointment.payment?.consultationFee !== undefined && appointment.payment?.consultationFee !== null
          ? { valid: true, amount: Number(appointment.payment.consultationFee) }
          : resolveDoctorConsultationFee(appointment.doctorId, appointment.consultationType || 'in_person');
        const consultationFee = feeLookup.valid ? feeLookup.amount : 0;

        if (consultationFee > 0) {
          const patientName = appointment.userId?.name || 'Patient';
          const { doctorEarning, commission } = wallet.addEarning(
            consultationFee,
            appointment._id,
            patientName,
            `Consultation with ${patientName} - ${appointment.consultationType === 'online' ? 'Online' : 'In-Clinic'}`
          );

          if (appointment.consultationType === 'online') {
            wallet.stats.onlineConsultations += 1;
          } else {
            wallet.stats.inClinicVisits += 1;
          }

          await wallet.save();

          console.log(`💰 Wallet updated for Dr. ${appointment.doctorId.name}:`);
          console.log(`   Consultation Fee: ₹${consultationFee}`);
          console.log(`   Doctor Earning: ₹${doctorEarning}`);
          console.log(`   Platform Commission: ₹${commission}`);
          console.log(`   New Balance: ₹${wallet.balance}`);
        }
      } catch (walletError) {
        console.error('Error updating doctor wallet:', walletError.message);
      }

      try {
        const { processQueueNotifications } = require('../services/queueNotificationService');
        const notificationResults = await processQueueNotifications(appointment.doctorId._id, 2);
        console.log(`🔔 Auto-notification triggered after completing patient:`);
        notificationResults.forEach(r => {
          if (r.notified) {
            console.log(`   ✅ Notified patient at position ${r.position}`);
          }
        });
      } catch (notifyError) {
        console.error('Error sending auto-notifications:', notifyError.message);
      }
    }

    if (status === 'in_progress' && appointment.doctorId) {
      try {
        const { processQueueNotifications } = require('../services/queueNotificationService');
        const notificationResults = await processQueueNotifications(appointment.doctorId._id, 2);
        console.log(`🔔 Auto-notification triggered after calling next patient:`);
        notificationResults.forEach(r => {
          if (r.notified) {
            console.log(`   ✅ Notified patient at position ${r.position}`);
          }
        });
      } catch (notifyError) {
        console.error('Error sending auto-notifications:', notifyError.message);
     }
    }

    await invalidateQueueCache(appointment.doctorId?._id || appointment.doctorId, appointment.date);

    try {
      const docId = (appointment.doctorId?._id || appointment.doctorId)?.toString();
      const clId = (appointment.clinicId?._id || appointment.clinicId || 'global')?.toString();
      const queueSnapshot = await getQueueSnapshot(
        docId,
        appointment.date,
        appointment.consultationType || null
      );
      emitAppointmentUpdated(appointment);
      emitQueueUpdated(clId, docId, {
        ...queueSnapshot,
        appointmentId: appointment._id,
        updatedStatus: status,
        updatedQueueNumber: appointment.queueNumber || appointment.tokenNumber,
      });

      const { startOfDay, endOfDay } = parseLocalDateBounds(appointment.date);
      const waitingApts = await Appointment.find({
        doctorId: docId,
        date: { $gte: startOfDay, $lte: endOfDay },
        status: { $in: ['pending', 'confirmed', 'in_progress', 'completed'] },
      }).select('_id userId queueNumber tokenNumber');

      const smartQueueService = require('../services/smartQueueService');
      for (const wApt of waitingApts) {
        if (!wApt.userId) continue;
        const userUpdate = await smartQueueService.getUserQueueUpdate(wApt._id);
        if (userUpdate?.success) {
          emitQueuePositionChanged(wApt.userId.toString(), userUpdate);
        }
      }
    } catch (socketErr) {
      console.error('Queue status broadcast warning (non-fatal):', socketErr.message);
    }

    res.json(appointment);
  } catch (error) {
   console.error('Error updating appointment status:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id', verifyToken, async (req, res) => {
  try {
    const existing = await Appointment.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, existing)) {
      return res.status(403).json({ message: 'Access denied: cannot modify this appointment' });
    }

    const patientAllowed = ['reason', 'patientNotes', 'notes', 'urgencyLevel', 'reminderPreference'];
    const clinicianAllowed = [...patientAllowed, 'doctorNotes', 'estimatedArrivalTime'];
    const allowedKeys = isAppointmentClinicianOrAdmin(req.user, existing) ? clinicianAllowed : patientAllowed;

    const updates = {};
    for (const key of allowedKeys) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    const appointment = await Appointment.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    )
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name address');

    await invalidateQueueCache(appointment.doctorId?._id || appointment.doctorId, appointment.date);
    emitAppointmentUpdated(appointment);

    res.json(appointment);
  } catch (error) {
    console.error('Error updating appointment:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id/cancel', verifyToken, async (req, res) => {
  try {
    const { reason, cancelledBy, notifyPatient = true, notifyDoctor = true, processRefund = true } = req.body;

    const appointment = await Appointment.findById(req.params.id)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name email specialization')
      .populate('clinicId', 'name');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, appointment)) {
      return res.status(403).json({ message: 'Access denied: cannot cancel another user appointment' });
    }

   if (['completed', 'cancelled'].includes(appointment.status)) {
      return res.status(400).json({ 
        message: `Cannot cancel an appointment that is already ${appointment.status}` 
      });
    }

    let refundResult = null;
    if (processRefund && appointment.paymentStatus === 'completed') {
      try {
        const refundPolicyService = require('../services/refundPolicyService');
        refundResult = await refundPolicyService.processRefund(
          appointment._id,
          cancelledBy || 'patient',
          reason || 'Appointment cancelled'
 
        );
        console.log(`💰 Refund processed: ${JSON.stringify(refundResult.refundCalculation)}`);
      } catch (refundError) {
        console.error('❌ Refund processing error:', refundError.message);

      }
    }

    appointment.status = 'cancelled';
    appointment.cancellationReason = reason || 'No reason provided';
    appointment.cancelledBy = cancelledBy || 'patient';
    appointment.cancelledAt = new Date();
    
    await appointment.save();

    const notifications = [];
    
    if (notifyPatient && appointment.userId?.email) {
      try {
        const { sendCancellationEmail } = require('../services/emailService');
        await sendCancellationEmail({
          recipientEmail: appointment.userId.email,
          recipientName: appointment.userId.name,
          recipientType: 'patient',
          doctorName: appointment.doctorId?.name,
          appointmentDate: appointment.date,
          appointmentTime: appointment.time,
          reason: appointment.cancellationReason,
          cancelledBy: appointment.cancelledBy,
          refundAmount: refundResult?.refundCalculation?.refundAmount,
          walletCredit: refundResult?.refundCalculation?.walletCredit
        });
        notifications.push({ type: 'patient', sent: true });
        console.log(`📧 Cancellation email sent to patient: ${appointment.userId.email}`);
      } catch (emailError) {
        console.error('Error sending patient cancellation email:', emailError.message);
        notifications.push({ type: 'patient', sent: false, error: emailError.message });
      }
    }
    
    if (notifyDoctor && appointment.doctorId?.email) {
      try {
        const { sendCancellationEmail } = require('../services/emailService');
        await sendCancellationEmail({
          recipientEmail: appointment.doctorId.email,
         recipientName: appointment.doctorId.name,
         recipientType: 'doctor',
          patientName: appointment.userId?.name || 'Patient',
          appointmentDate: appointment.date,
          appointmentTime: appointment.time,
          reason: appointment.cancellationReason,
          cancelledBy: appointment.cancelledBy
        });
        notifications.push({ type: 'doctor', sent: true });
        console.log(`📧 Cancellation email sent to doctor: ${appointment.doctorId.email}`);
     } catch (emailError) {
        console.error('Error sending doctor cancellation email:', emailError.message);
        notifications.push({ type: 'doctor', sent: false, error: emailError.message });
      }
    }

    console.log(`❌ Appointment ${appointment._id} cancelled:`);
   console.log(`   Reason: ${appointment.cancellationReason}`);
    console.log(`   Cancelled by: ${appointment.cancelledBy}`);

    await invalidateQueueCache(appointment.doctorId?._id || appointment.doctorId, appointment.date);
    emitAppointmentCancelled(appointment);

    try {
      const auditService = require('../services/auditService'); 
      await auditService.appointmentCancelled(appointment, req.user, reason, req);
    } catch (auditErr) { console.error('Audit log error:', auditErr.message); }
    
    res.json({
      success: true,
      message: 'Appointment cancelled successfully',
      appointment,
 
      notifications,
      refund: refundResult ? {
        processed: refundResult.refundProcessed,
        amount: refundResult.refundCalculation?.refundAmount,
        percentage: refundResult.refundCalculation?.refundPercentage,
        policy: refundResult.refundCalculation?.policyApplied,
        walletCredit: refundResult.refundCalculation?.walletCredit,
        walletCreditProcessed: refundResult.walletCreditProcessed
     } : null
    });
    
  } catch (error) {
    console.error('Error cancelling appointment:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.delete('/:id', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const appointment = await Appointment.findByIdAndDelete(req.params.id);
    
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    await invalidateQueueCache(appointment.doctorId, appointment.date);

    res.json({ message: 'Appointment deleted successfully' });
  } catch (error) {
    console.error('Error deleting appointment:', error);
   res.status(500).json({ message: 'Server error', error: error.message }); 
  }
});




router.post('/:id/generate-meeting', verifyToken, async (req, res) => {
  try {
    const appointment = await Appointment.findById(req.params.id)
      .populate('userId', 'name email')
      .populate('doctorId', 'name email specialization')
     .populate('clinicId', 'name address');
    
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    if (appointment.consultationType !== 'online') {
      return res.status(400).json({ message: 'This is not an online consultation' });
    }

    if (!appointment.joinCode) {
      appointment.generateJoinCode();
    }

    const { generateMeetingLink } = require('../services/googleMeetService');
    const { sendAppointmentEmail } = require('../services/emailService');
    
    console.log(`🔄 Generating Meet link for appointment ${appointment._id}...`);
    console.log(`📧 Patient email: ${appointment.userId?.email || 'NOT SET'}`);
    console.log(`📧 Doctor email: ${appointment.doctorId?.email || 'NOT SET'}`);
    
    const meetResult = await generateMeetingLink(appointment);
    
    if (meetResult.success) {
      appointment.googleMeetLink = meetResult.meetLink;
      appointment.googleEventId = meetResult.eventId || null;
      appointment.meetLinkGenerated = true;
      appointment.meetLinkGeneratedAt = new Date();
      appointment.meetingLink = meetResult.meetLink;
      appointment.meetingProvider = meetResult.provider || 'google-meet';

     if (meetResult.doctorLink) {
        appointment.doctorMeetLink = meetResult.doctorLink;
     }
      if (meetResult.patientLink) {
        appointment.patientMeetLink = meetResult.patientLink;
      }
      
      await appointment.save();
      
      console.log(`✅ Meet link generated: ${meetResult.meetLink} (Provider: ${meetResult.provider})`);

     const { sendEmails } = req.query;
      if (sendEmails !== 'false') {
        try {
          await sendAppointmentEmail(appointment, 'patient');
          appointment.meetLinkSentToPatient = true;
          console.log(`✅ Email sent to patient: ${appointment.userId.email}`);
          
          if (appointment.doctorId?.email) {
            await sendAppointmentEmail(appointment, 'doctor');
            appointment.meetLinkSentToDoctor = true;
            console.log(`✅ Email sent to doctor: ${appointment.doctorId.email}`);
          }
          
          await appointment.save();
       } catch (emailError) {
          console.error('❌ Error sending emails:', emailError.message);
        }
      }
      
      res.json({
        success: true,
        meetingLink: appointment.meetingLink,
        googleMeetLink: appointment.googleMeetLink,
        doctorMeetLink: appointment.doctorMeetLink,
        patientMeetLink: appointment.patientMeetLink,
        joinCode: appointment.joinCode,
        appointmentId: appointment._id,
        provider: meetResult.provider,
        emailsSent: {
          patient: appointment.meetLinkSentToPatient,
          doctor: appointment.meetLinkSentToDoctor
        }
      });
    } else {
      res.status(500).json({ 
        success: false, 
        message: 'Failed to generate meeting link' 
      });
    }
 
  } catch (error) {
    console.error('Error generating meeting:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id/check-access', verifyToken, async (req, res) => {
  try {
    const appointment = await Appointment.findById(req.params.id)
      .populate('userId', 'name email')
      .populate('doctorId', 'name specialization');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, appointment)) {
      return res.status(403).json({ message: 'Access denied' });
    }

    const accessCheck = appointment.isConsultationAccessible();

    res.json({
      ...accessCheck,
      appointment: {
        id: appointment._id,
        date: appointment.date,
        time: appointment.time,
        consultationType: appointment.consultationType,
        status: appointment.status,
        patient: appointment.userId,
        doctor: appointment.doctorId,
        meetingLink: accessCheck.accessible ? appointment.meetingLink : null,
        joinCode: accessCheck.accessible ? appointment.joinCode : null
     }
    });
  } catch (error) {
    console.error('Error checking access:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/:id/join', verifyToken, async (req, res) => {
  try {
    const { joinCode } = req.body;
    const appointment = await Appointment.findById(req.params.id)
      .populate('userId', 'name email')
      .populate('doctorId', 'name specialization');
    
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    if (appointment.joinCode && joinCode !== appointment.joinCode) {
      return res.status(403).json({ message: 'Invalid join code' });
    }

    const accessCheck = appointment.isConsultationAccessible();
    if (!accessCheck.accessible) {
     return res.status(403).json({ 
        message: accessCheck.reason,
        opensAt: accessCheck.opensAt
      });
    }

   if (appointment.status === 'confirmed') {
      appointment.status = 'in_progress';
      appointment.meetingStartTime = new Date();
      await appointment.save();
    }

    res.json({
      success: true,
      meetingLink: appointment.meetingLink,
      appointment: {
        id: appointment._id,
        patient: appointment.userId,
        doctor: appointment.doctorId,
       date: appointment.date,
 
        time: appointment.time,
        reason: appointment.reason
      }
   });
  } catch (error) {
    console.error('Error joining consultation:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/:id/end-consultation', verifyToken, async (req, res) => {
  try {
   const appointment = await Appointment.findById(req.params.id);
    
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }

    if (appointment.status !== 'in_progress') {
      return res.status(400).json({ message: 'Consultation is not in progress' });
    }

    appointment.status = 'completed';
    appointment.meetingEndTime = new Date();
    await appointment.save();

    res.json({
      success: true,
      message: 'Consultation ended successfully',
      duration: appointment.meetingEndTime - appointment.meetingStartTime
    });
  } catch (error) {
    console.error('Error ending consultation:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

 
router.get('/user/:userId/online-upcoming', verifyToken, async (req, res) => {
  try {
    if (req.user?.role === 'patient' && getRequesterId(req.user) !== String(req.params.userId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const now = new Date();
    const appointments = await Appointment.find({
      userId: req.params.userId,
      consultationType: 'online',
      status: { $in: ['confirmed', 'in_progress'] },
 
      date: { $gte: now }
   })
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name')
      .sort({ date: 1, time: 1 });
    const appointmentsWithAccess = appointments.map(apt => {
      const accessCheck = apt.isConsultationAccessible();
      return {
        ...apt.toObject(),
        accessInfo: accessCheck
      };
    });

    res.json(appointmentsWithAccess);
  } catch (error) {
    console.error('Error fetching online consultations:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
router.put('/:id/reschedule', verifyToken, async (req, res) => {
  try {
    const date = req.body.newDate || req.body.date;
    const time = req.body.newTime || req.body.time;
    const { reason } = req.body;

    if (!date || !time) {
      return res.status(400).json({ message: 'New date and time are required' });
    }

    const appointment = await Appointment.findById(req.params.id);
    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, appointment)) {
      return res.status(403).json({ message: 'Access denied: cannot reschedule this appointment' });
    }

    if (['completed', 'cancelled'].includes(appointment.status)) {
      return res.status(400).json({ message: 'Cannot reschedule completed or cancelled appointments' });
    }

    const { appointmentDate, startOfDay, endOfDay, dateStr } = parseLocalDateBounds(date);
    if (Number.isNaN(appointmentDate.getTime())) {
      return res.status(400).json({ message: 'Invalid target date' });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (appointmentDate < today) {
      return res.status(400).json({ message: 'Cannot reschedule to a past date' });
    }

    const normTime = normalizeTime24(time) || time;
    const slotConflict = await Appointment.findOne({
      _id: { $ne: appointment._id },
      doctorId: appointment.doctorId,
      date: { $gte: startOfDay, $lte: endOfDay },
      time: normTime,
      status: { $in: ['pending', 'pending_payment', 'confirmed', 'in_progress'] }
    });
    if (slotConflict) {
      return res.status(409).json({
        message: 'Target time slot is already booked. Please choose another time.',
        conflict: true
      });
    }

    const oldDate = appointment.date;
    const oldTime = appointment.time;
    const oldDateStr = parseLocalDateBounds(oldDate).dateStr;

    if (oldDateStr !== dateStr) {
      const doctorDoc = await Doctor.findById(appointment.doctorId);
      const newSpot = await allocateQueueSpot(
        doctorDoc || appointment.doctorId,
        dateStr,
        appointment.consultationType || 'in_person',
        normTime,
        null,
        { requireAvailableTime: true }
      );
      if (newSpot.isFull) {
        return res.status(400).json({ message: 'Queue is full on the requested date', isFull: true });
      }
      if (newSpot.timeConflict) {
        return res.status(409).json({ message: 'Target time slot is already booked.', conflict: true });
      }
      appointment.queueNumber = newSpot.queueNumber;
      appointment.tokenNumber = newSpot.tokenNumber;
      appointment.estimatedArrivalTime = newSpot.estimatedArrivalTime;
    }

    appointment.date = appointmentDate;
    appointment.time = normTime;
    appointment.rescheduledFrom = { date: oldDate, time: oldTime, reason: reason || 'Rescheduled by user', rescheduledAt: new Date() };
    appointment.rescheduledAt = new Date();
    if (appointment.status === 'pending') {
      appointment.status = 'pending';
    }

    await appointment.save();
    await invalidateQueueCache(appointment.doctorId, oldDate);
    await invalidateQueueCache(appointment.doctorId, appointmentDate);

    try {
      const auditService = require('../services/auditService');
      await auditService.appointmentRescheduled(appointment, { date: oldDate, time: oldTime }, req.user || { name: 'System', role: 'system' }, reason, req);
    } catch (auditErr) { console.error('Audit log error:', auditErr.message); }

    const updatedAppointment = await Appointment.findById(req.params.id)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name address');

    emitAppointmentUpdated(updatedAppointment);

    res.json({ message: 'Appointment rescheduled successfully', appointment: updatedAppointment });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({ message: 'Target slot or queue conflict. Please choose another slot.', conflict: true });
    }
    console.error('Error rescheduling appointment:', error);
    res.status(500).json({ message: 'Failed to reschedule appointment', error: error.message });
  }
});

router.put('/:id/notes', verifyToken, async (req, res) => {
  try {
    const existing = await Appointment.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, existing)) {
      return res.status(403).json({ message: 'Access denied' });
    }
    const { notes, noteType } = req.body;
    if (noteType === 'doctor' && !isAppointmentClinicianOrAdmin(req.user, existing)) {
      return res.status(403).json({ message: 'Only clinicians can update doctor notes' });
    }
    const updateField = noteType === 'doctor' ? 'doctorNotes' : 'patientNotes';

    const appointment = await Appointment.findByIdAndUpdate(
      req.params.id,
      { [updateField]: notes },
      { new: true }
    );

    res.json({ message: 'Notes updated', appointment });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

const queueNotificationService = require('../services/queueNotificationService');

router.get('/:id/queue-position', verifyToken, async (req, res) => {
  try {
    const queueInfo = await queueNotificationService.getQueuePosition(req.params.id);
    if (!queueInfo) {
      return res.status(404).json({ success: false, message: 'Appointment not found or not scheduled for today' });
    }
 
    res.json({ success: true, ...queueInfo });
  } catch (error) {
    console.error('Error getting queue position:', error);
   res.status(500).json({ success: false, message: 'Failed to get queue position' });
  }
});

router.get('/doctor/:doctorId/queue-estimates', async (req, res) => {
 
  try {
    const queue = await queueNotificationService.getQueueWithEstimates(req.params.doctorId);
    res.json({ success: true, queue });
  } catch (error) {
    console.error('Error getting queue estimates:', error);
    res.status(500).json({ success: false, message: 'Failed to get queue estimates' });
  }
});

router.post('/doctor/:doctorId/notify-queue', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), verifyDoctorAccess, async (req, res) => {
  try {
    const { notifyAtPosition = 3 } = req.body;
    const results = await queueNotificationService.processQueueNotifications(req.params.doctorId, notifyAtPosition);
    res.json({ success: true, results });
  } catch (error) {
    console.error('Error processing queue notifications:', error);
    res.status(500).json({ success: false, message: 'Failed to process notifications' });
  }
});

router.post('/:id/notify-patient', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), async (req, res) => {
  try {
    const existing = await Appointment.findById(req.params.id).select('doctorId clinicId');
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }
    if (!isAppointmentClinicianOrAdmin(req.user, existing)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const result = await queueNotificationService.checkAndNotifyPatient(req.params.id, 10);

    res.json({ success: true, ...result });
  } catch (error) {
    console.error('Error notifying patient:', error);
    res.status(500).json({ success: false, message: 'Failed to notify patient' });
  }
});




router.get('/admin/user/:userId/all', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { userId } = req.params;
    
    const appointments = await Appointment.find({ userId })
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name address')
      .sort({ date: -1 });
    
   const user = await User.findById(userId).select('name email phone');
    
    res.json({
     success: true,
      user,
      totalAppointments: appointments.length,
     appointments
    });
  } catch (error) {
    console.error('Error fetching user appointments:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.delete('/admin/user/:userId/all', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { userId } = req.params;
    const { reason } = req.body;

    const user = await User.findById(userId).select('name email');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
 
    }

    const appointmentCount = await Appointment.countDocuments({ userId });
    
    if (appointmentCount === 0) {
     return res.json({ 
        success: true, 
       message: 'No appointments found for this user',
        deletedCount: 0 
      });
    }

    const result = await Appointment.deleteMany({ userId });
    
    console.log(`🗑️ Admin deleted ${result.deletedCount} appointments for user ${user.name} (${user.email})`);
    console.log(`   Reason: ${reason || 'Not specified'}`);

    try {
     const aiSecurityService = require('../services/aiSecurityService');
      await aiSecurityService.createAlert({
        userId,
        userType: 'User',
        userName: user.name,
        userEmail: user.email,
        activityType: 'account_manipulation',
        severity: 'medium',
       confidenceScore: 100,
        description: `Admin deleted all appointments (${result.deletedCount} records)`,
        details: { 
          action: 'bulk_appointment_delete',
         deletedCount: result.deletedCount,
          reason: reason || 'Not specified'
        }
      });
    } catch (logError) {
      console.error('Failed to log security event:', logError);
    }
    
    res.json({
      success: true,
      message: `Successfully deleted ${result.deletedCount} appointments for ${user.name}`,
      deletedCount: result.deletedCount,
      user: { name: user.name, email: user.email }
    });
  } catch (error) {
 
    console.error('Error deleting user appointments:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.delete('/admin/bulk-delete', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { appointmentIds, reason } = req.body;
    
    if (!appointmentIds || !Array.isArray(appointmentIds) || appointmentIds.length === 0) {
     return res.status(400).json({ success: false, message: 'Appointment IDs array is required' });
    }

    const appointments = await Appointment.find({ _id: { $in: appointmentIds } })
      .populate('userId', 'name email')
     .populate('doctorId', 'name');
    
    if (appointments.length === 0) {
      return res.status(404).json({ success: false, message: 'No appointments found with provided IDs' });
    }

    const result = await Appointment.deleteMany({ _id: { $in: appointmentIds } });
    
    console.log(`🗑️ Admin bulk deleted ${result.deletedCount} appointments`);
    console.log(`   Reason: ${reason || 'Not specified'}`);
    
    res.json({
      success: true,
     message: `Successfully deleted ${result.deletedCount} appointments`,
      deletedCount: result.deletedCount,
      deletedAppointments: appointments.map(a => ({
        id: a._id,
        user: a.userId?.name,
        doctor: a.doctorId?.name,
        date: a.date,
        status: a.status
      }))
    });
  } catch (error) {
    console.error('Error bulk deleting appointments:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});
router.get('/admin/stats', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const [
      totalAppointments,
      todayAppointments,
      pendingAppointments,
      completedAppointments,
      cancelledAppointments,
      onlineAppointments,
      inPersonAppointments
    ] = await Promise.all([
      Appointment.countDocuments(),
      Appointment.countDocuments({ date: { $gte: today } }),
      Appointment.countDocuments({ status: 'pending' }),
      Appointment.countDocuments({ status: 'completed' }),
      Appointment.countDocuments({ status: 'cancelled' }),
      Appointment.countDocuments({ consultationType: 'online' }),
      Appointment.countDocuments({ consultationType: 'in_person' })
    ]);

    const revenueStats = await Appointment.aggregate([
     { $match: { status: 'completed' } },
      { $group: { 
        _id: null, 
        totalRevenue: { $sum: '$payment.totalAmount' },
        avgRevenue: { $avg: '$payment.totalAmount' },
        count: { $sum: 1 }
      }}
    ]);
    
    res.json({
      success: true,
      stats: {
        total: totalAppointments,
        today: todayAppointments,
        pending: pendingAppointments,
        completed: completedAppointments,
        cancelled: cancelledAppointments,
        online: onlineAppointments,
        inPerson: inPersonAppointments,
        revenue: revenueStats[0] || { totalRevenue: 0, avgRevenue: 0, count: 0 }
      }
    });
  } catch (error) {
    console.error('Error fetching appointment stats:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

router.get('/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'Invalid appointment ID' });
    }

    const appointment = await Appointment.findById(id)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization consultationFee')
      .populate('clinicId', 'name address');

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }
    if (!isAppointmentOwnerOrStaff(req.user, appointment)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    res.json(appointment);
  } catch (error) {
    console.error('Error fetching appointment:', error);
    res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
});

module.exports = router;
