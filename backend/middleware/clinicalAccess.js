const Appointment = require('../models/Appointment');
const User = require('../models/User');
const EMRSubscription = require('../models/EMRSubscription');

const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const admin = user => ['admin', 'superadmin'].includes(user?.role);
const clinicTeam = user => ['doctor', 'clinic', 'staff', 'clinic_staff', 'receptionist'].includes(user?.role);
const sameClinic = (user, clinic) => validId(clinic) &&
  (admin(user) || (clinicTeam(user) && String(user.clinicId) === clinic));
const forbidden = res => res.status(403).json({ success: false, message: 'Access denied' });

function clinicScope(req, res, next) {
  const ids = [req.params.clinicId, req.body?.clinicId, req.query.clinicId].filter(id => id !== undefined);
  if (!ids.length || !ids.every(id => id === ids[0]) || !sameClinic(req.user, ids[0])) return forbidden(res);
  return next();
}

function visitsFor(user) {
  const match = { clinicId: user.clinicId, status: { $in: ['confirmed', 'in_progress', 'completed'] } };
  if (user.role === 'doctor') match.doctorId = user.id;

  return match;
}

async function canReadPatient(user, patientId) {
  if (!validId(patientId) || !user) return false;
  if (admin(user)) return true;
  if (user.role === 'patient') return String(user.id) === patientId;
  if (!clinicTeam(user) || !validId(user.clinicId)) return false;
  if (await Appointment.exists({ ...visitsFor(user), userId: patientId })) return true;
  if (!await EMRSubscription.getActiveForClinic(user.clinicId)) return false;
  return !!await User.exists({ _id: patientId, role: 'patient', 'registeredClinics.clinicId': user.clinicId });
}

async function patientScope(req, res, next) {
  try {
    if (!await canReadPatient(req.user, req.params.patientId || req.params.id)) return forbidden(res);
    res.set('Cache-Control', 'private, no-store');
    return next();
  } catch (error) { return next(error); }
}

module.exports = { validId, admin, clinicTeam, sameClinic, clinicScope, patientScope, visitsFor, canReadPatient };
