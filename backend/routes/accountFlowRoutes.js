const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const challenge = require('../services/otpChallenge');
const emailService = require('../services/emailService');
const { validEmail, validPassword, changePassword } = require('../services/accountCredentials');
const { otpLimiter, registrationLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
const accounts = {
  patient: { model: User, roles: ['patient'], purpose: 'password-reset' },
  doctor: { model: Doctor, purpose: 'doctor-password-reset' },
  staff: { model: User, roles: ['receptionist', 'clinic'], purpose: 'clinic-password-reset' },
  admin: { model: User, roles: ['admin'], purpose: 'admin-password-reset' }
};
const resetMessage = 'If an account exists for this portal, a password reset code has been sent.';

router.param('role', (req, res, next, role) => {
  if (!Object.hasOwn(accounts, role)) return res.status(400).json({ message: 'Unknown account portal' });
  req.accountFlow = accounts[role];
  next();
});

router.post('/:role/reset/send', otpLimiter, async (req, res) => {
  try {
    if (!validEmail(req.body.email)) return res.status(400).json({ message: 'Enter a valid email address' });
    const email = req.body.email.trim().toLowerCase();
    const { model, roles, purpose } = req.accountFlow;
    const account = await model.findOne({ email, ...(roles ? { role: { $in: roles } } : {}) });
    if (account) await emailService.sendOTP(email, purpose);
    return res.json({ success: true, message: resetMessage });
  } catch (error) {
    return res.status(503).json({ message: 'Unable to send a code. Please try again later.' });
  }
});

router.post('/:role/reset/verify', otpLimiter, async (req, res) => {
  try {
    if (!validEmail(req.body.email) || !/^\d{6}$/.test(String(req.body.otp || ''))) {
      return res.status(400).json({ message: 'Enter your email and six-digit code' });
    }
    const result = await challenge.verify(req.body.email, req.body.otp, req.accountFlow.purpose);
    return res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    return res.status(503).json({ message: 'Verification is unavailable. Please try again.' });
  }
});

router.post('/:role/reset/complete', otpLimiter, (req, res) => {
  const { model, roles, purpose } = req.accountFlow;
  return changePassword(model, purpose, roles)(req, res);
});

router.post('/:role/registration/send', otpLimiter, async (req, res) => {
  if (!['doctor', 'staff'].includes(req.params.role)) {
    return res.status(403).json({ message: 'Registration is not available for this portal' });
  }
  try {
    if (!validEmail(req.body.email)) return res.status(400).json({ message: 'Enter a valid email address' });
    const email = req.body.email.trim().toLowerCase();
    if (await req.accountFlow.model.exists({ email })) {
      return res.status(409).json({ message: 'An application or account already exists. Sign in or contact your administrator.' });
    }
    await emailService.sendOTP(email, `${req.params.role}-registration`);
    return res.json({ success: true, message: 'Verification code sent to your email.' });
  } catch (error) {
    return res.status(503).json({ message: 'Unable to send a code. Please try again later.' });
  }
});

router.post('/:role/registration/verify', otpLimiter, async (req, res) => {
  if (!['doctor', 'staff'].includes(req.params.role)) return res.sendStatus(403);
  try {
    if (!validEmail(req.body.email)) return res.status(400).json({ message: 'Enter a valid email address' });
    const result = await challenge.verify(req.body.email, req.body.otp, `${req.params.role}-registration`);
    return res.status(result.success ? 200 : 400).json(result);
  } catch (error) {
    return res.status(503).json({ message: 'Verification is unavailable. Please try again.' });
  }
});

router.post('/doctor/registration/complete', registrationLimiter, async (req, res) => {
  try {
    const { email, password, proof, name, phone, specialization, qualification, registrationNumber, clinicId } = req.body;
    const fields = [name, phone, specialization, qualification, registrationNumber];
    if (!validEmail(email) || !validPassword(password) || fields.some(value => typeof value !== 'string' || !value.trim() || value.length > 200)) {
      return res.status(400).json({ message: 'Complete your professional details and use a password of 8–72 bytes.' });
    }
    if (typeof clinicId !== 'string' || !/^[a-f\d]{24}$/i.test(clinicId) || !await Clinic.exists({ _id: clinicId, isActive: true })) {
      return res.status(400).json({ message: 'Select an active clinic. Contact support if your clinic is missing.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (await Doctor.exists({ email: normalizedEmail })) return res.status(409).json({ message: 'An account or application already exists.' });
    if (!await challenge.consume(email, 'doctor-registration', proof)) return res.status(400).json({ message: 'Verify your email again before submitting.' });
    const doctor = await Doctor.create({
      name: name.trim(), email: normalizedEmail, phone: phone.trim(), specialization: specialization.trim(),
      qualification: qualification.trim(), registrationNumber: registrationNumber.trim(), clinicId,
      password: await bcrypt.hash(password, 12), approvalStatus: 'pending', isActive: true
    });
    return res.status(201).json({ success: true, id: doctor.id, approvalStatus: 'pending', message: 'Application submitted. Your administrator must approve it before you can sign in.' });
  } catch (error) {
    return res.status(error.code === 11000 ? 409 : 500).json({ message: error.code === 11000 ? 'An account already exists.' : 'Unable to submit your application. Please try again.' });
  }
});

module.exports = router;
