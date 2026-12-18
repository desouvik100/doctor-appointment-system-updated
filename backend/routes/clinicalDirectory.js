const router = require('express').Router();
const { verifyTokenWithRole } = require('../middleware/auth');
const { patientScope, visitsFor, validId } = require('../middleware/clinicalAccess');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Subscription = require('../services/emrSubscriptionService');
const EMRVisit = require('../models/EMRVisit');
const LabReport = require('../models/LabReport');
const Prescription = require('../models/Prescription');

router.use(verifyTokenWithRole(['doctor', 'clinic', 'staff', 'clinic_staff', 'receptionist']));
router.use((req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  if (!validId(req.user.clinicId)) return res.status(403).json({ code: 'CLINIC_REQUIRED' });
  next();
});

router.get('/directory', async (req, res, next) => {
  try {
    const { clinicId } = req.user;
    const plan = await Subscription.getActiveSubscription(clinicId);
    if (!plan) return res.json({ subscription: null, patients: [], total: 0 });
    const page = Math.max(1, Math.min(10000, parseInt(req.query.page, 10) || 1));
    const limit = 25;
    const ids = await Appointment.distinct('userId', visitsFor(req.user));
    const filter = { role: 'patient', $or: [{ _id: { $in: ids } }, { 'registeredClinics.clinicId': clinicId }] };
    const term = String(req.query.search || '').trim().slice(0, 80);
    if (term) {
      const literal = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$and = [{ $or: [{ name: literal }, { phone: literal },
        { registeredClinics: { $elemMatch: { clinicId, clinicPatientId: literal } } }] }];
    }
    const [rows, total] = await Promise.all([
      User.find(filter).select('name gender age registeredClinics').sort({ name: 1, _id: 1 })
        .skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ]);
    const patients = rows.map(({ registeredClinics, ...row }) => ({
      ...row, clinicPatientId: registeredClinics?.find(c => String(c.clinicId) === clinicId)?.clinicPatientId,
    }));
    res.json({ subscription: { plan: plan.planName || plan.plan, expiryDate: plan.expiryDate },
      patients, total, page, pages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});

router.get('/chart/:patientId', patientScope, async (req, res, next) => {
  try {
    const { patientId } = req.params;
    const doctor = req.user.role === 'doctor';
    const fields = 'name age gender dateOfBirth phone email address emergencyContact bloodGroup createdAt';
    const user = await User.findOne({ _id: patientId, role: 'patient' })
      .select(fields + (doctor ? ' allergies chronicConditions vitalsHistory' : '')).lean();
    if (!user) return res.sendStatus(404);
    const visitFilter = { patientId, clinicId: req.user.clinicId };
    if (doctor) visitFilter.doctorId = req.user.id;
    const encounters = await EMRVisit.find(visitFilter)
      .select('visitDate visitType status appointmentId' + (doctor ? ' chiefComplaint diagnosis.description vitalSigns' : ''))
      .sort({ visitDate: -1 }).limit(30).lean();
    const linked = new Set(encounters.map(row => String(row.appointmentId)));
    if (!doctor) {
      delete user.vitalsHistory;
      const bookings = await Appointment.find({ userId: patientId, clinicId: req.user.clinicId })
        .select('date time status').sort({ date: -1 }).limit(30).lean();
      const visits = [
        ...encounters.map(row => ({ _id: row._id, date: row.visitDate, type: row.visitType, status: row.status })),
        ...bookings.filter(row => !linked.has(String(row._id))).map(row => ({ ...row, type: 'appointment' })),
      ].sort((a,b) => new Date(b.date) - new Date(a.date));
      return res.json({ user, visits });
    }
    const [visits, prescriptions, labs] = await Promise.all([
      Appointment.find({ ...visitsFor(req.user), userId: patientId }).select('date reason status').sort({ date: -1 }).limit(30).lean(),
      Prescription.find({ patientId, doctorId: req.user.id }).select('createdAt medicines.name').sort({ createdAt: -1 }).limit(30).lean(),
      LabReport.find({ patientId, clinicId: req.user.clinicId }).select('createdAt testName status').sort({ createdAt: -1 }).limit(30).lean(),
    ]);
    const records = [
      ...encounters.map(row => ({ _id: row._id, date: row.visitDate, type: 'EMR', title: row.chiefComplaint || row.visitType,
        notes: row.diagnosis?.map(item => item.description).filter(Boolean).join(', ') || row.status })),
      ...visits.filter(v => !linked.has(String(v._id))).map(v => ({ _id: v._id, date: v.date, type: 'Visit', title: v.reason || 'Consultation', notes: v.status })),
      ...prescriptions.map(p => ({ _id: p._id, date: p.createdAt, type: 'Prescription', title: p.medicines?.map(m => m.name).filter(Boolean).join(', ') || 'Prescription' })),
      ...labs.map(l => ({ _id: l._id, date: l.createdAt, type: 'Lab', title: l.testName, notes: l.status })),
    ].sort((a,b) => new Date(b.date) - new Date(a.date));
    const { vitalsHistory = [], ...profile } = user;
    for (const visit of encounters) {
      const signs = visit.vitalSigns;
      if (!signs) continue;
      const bp = signs.bloodPressure;
      const readings = { hr: signs.pulse, temp: signs.temperature, sugar: signs.bloodSugar,
        weight: signs.weight, height: signs.height, spo2: signs.spo2, respiratoryRate: signs.respiratoryRate,
        bmi: { value: signs.bmi }, bp: bp?.systolic != null && bp.diastolic != null
          ? { value: [bp.systolic, bp.diastolic].join('/'), unit: bp.unit } : null };
      for (const [type, reading] of Object.entries(readings)) {
        if (reading?.value != null) vitalsHistory.push({ type, value: String(reading.value), unit: reading.unit,
          recordedAt: signs.recordedAt || visit.visitDate, source: 'Clinic visit' });
      }
    }
    const vitals = {};
    for (const row of vitalsHistory.sort((a,b) => new Date(b.recordedAt) - new Date(a.recordedAt))) {
      if (row.value && !vitals[row.type]) vitals[row.type] = { value: row.value, unit: row.unit, recordedAt: row.recordedAt, source: row.source || 'Patient record' };
    }
    res.json({ user: profile, records, vitals });
  } catch (error) { next(error); }
});
module.exports = router;
