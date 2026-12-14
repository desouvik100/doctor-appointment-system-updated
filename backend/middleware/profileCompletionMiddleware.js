const mongoose = require('mongoose');
const User = require('../models/User');

function isGooglePatientProfileIncomplete(user) {
  if (!user) return false;
  const role = String(user.role || 'patient').toLowerCase();
  if (role !== 'patient') return false;
  if (user.authProvider !== 'google') return false;
  const hasPhone = typeof user.phone === 'string' && user.phone.trim().length > 0;
  return !hasPhone || !user.termsAccepted || !user.privacyPolicyAccepted;
}

async function assertCompletedPatientProfile(req, res) {
  if (!req.user || String(req.user.role || 'patient').toLowerCase() !== 'patient') {
    return true;
  }
  const userId = req.user.id || req.user.userId || req.user.sub;
  if (!userId) {
    res.status(401).json({ success: false, message: 'Authentication required' });
    return false;
  }
  if (mongoose.connection.readyState !== 1 || !mongoose.isValidObjectId(String(userId))) {
    return true;
  }
  const user = await User.findById(userId)
    .select('role phone authProvider googleId termsAccepted privacyPolicyAccepted profileCompleted')
    .lean();
  if (!user) {
    res.status(404).json({ success: false, message: 'User not found' });
    return false;
  }
  if (isGooglePatientProfileIncomplete(user)) {
    res.status(403).json({
      success: false,
      code: 'PROFILE_COMPLETION_REQUIRED',
      message: 'Please complete your profile and accept the terms before continuing.'
    });
    return false;
  }
  return true;
}

async function requireCompletedPatientProfile(req, res, next) {
  try {
    const allowed = await assertCompletedPatientProfile(req, res);
    if (!allowed) return;
    return next();
  } catch (error) {
    console.error('Profile completion check error:', error?.name || 'Error');
    return res.status(503).json({ success: false, message: 'Unable to verify profile status' });
  }
}

module.exports = {
  isGooglePatientProfileIncomplete,
  assertCompletedPatientProfile,
  requireCompletedPatientProfile
};
