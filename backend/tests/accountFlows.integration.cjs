const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { before, beforeEach, after, test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const challenge = require('../services/otpChallenge');
const email = require('../services/emailService');
const sent = [];
let deliveryFails = false;
email.sendOTP = async (address, purpose) => {
  if (deliveryFails) throw new Error('Provider unavailable');
  sent.push({ address, purpose, code: await challenge.issue(address, purpose) });
};
const sessions = require('../services/jwtTokenService');
const authRoutes = require('../routes/authRoutes');
const staffRoutes = require('../routes/receptionistRoutes');
const doctorRoutes = require('../routes/doctorRoutes');
let server, base, clinic, adminToken;
const oldPassword = 'Old-password1';
const newPassword = 'New-password2';
const mongo = process.env.AUTH_TEST_MONGO_URI || 'mongodb://127.0.0.1:27018';
before(async () => {
  assert.match(mongo, /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+$/);
  await mongoose.connect(mongo, { dbName: `healthsync_account_test_${randomBytes(8).toString('hex')}` });
  await Promise.all([User.init(), Doctor.init()]);
  clinic = await Clinic.create({ name: 'Test Clinic', address: 'Test street', city: 'Bankura', phone: '9999999999', isActive: true });
  const admin = await User.create({ name: 'Admin', email: 'admin@healthsync.test', role: 'admin', password: await bcrypt.hash(oldPassword, 4) });
  adminToken = (await sessions.createSession({ userId: admin.id, role: 'admin' }, new Date())).token;
  const app = express();
  app.use(express.json());
  app.use('/auth', authRoutes);
  app.use('/staff', staffRoutes);
  app.use('/doctors', doctorRoutes);
  server = await new Promise(resolve => { const listener = app.listen(0, '127.0.0.1', () => resolve(listener)); });
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(async () => { await mongoose.model('AuthRateCounter').deleteMany({}); sent.length = 0; deliveryFails = false; });
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});
async function request(path, body, method = 'POST', token) {
  const response = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

for (const role of ['patient', 'doctor', 'staff', 'admin']) {
  test(`${role}: reset verifies OTP, changes only its account and revokes sessions`, async () => {
    const address = `${role}-reset@healthsync.test`;
    const Model = role === 'doctor' ? Doctor : User;
    const account = await Model.create({ name: 'Reset Test', email: address, password: await bcrypt.hash(oldPassword, 4), role: role === 'staff' ? 'receptionist' : role, approvalStatus: 'approved', clinicId: clinic.id, phone: '9999999999', specialization: 'General Medicine' });
    const identity = role === 'doctor' ? { doctorId: account.id, role } : { userId: account.id, role: account.role };
    const token = (await sessions.createSession(identity, new Date())).token;
    const path = `/auth/account/${role}/reset`;
    assert.equal((await request(path + '/send', { email: address.toUpperCase() })).status, 200);
    assert.equal(sent.length, 1);
    assert.equal((await request(path + '/verify', { email: address, otp: '000000' })).status, 400);
    const verified = await request(path + '/verify', { email: address, otp: sent[0].code });
    assert.equal(verified.status, 200);
    const otherRole = role === 'patient' ? 'admin' : 'patient';
    assert.equal((await request(`/auth/account/${otherRole}/reset/complete`, { email: address, proof: verified.data.proof, newPassword })).status, 400);
    assert.equal((await request(path + '/complete', { email: address, proof: verified.data.proof, newPassword })).status, 200);
    const updated = await Model.findById(account.id).select('+password');
    assert.equal(await bcrypt.compare(newPassword, updated.password), true);
    assert.equal(updated.approvalStatus, 'approved');
    await assert.rejects(() => sessions.verifyAccessToken(token));
    assert.equal((await request(path + '/complete', { email: address, proof: verified.data.proof, newPassword })).status, 400);
  });
}

test('unknown accounts receive a neutral response; delivery errors and invalid roles do not report success', async () => {
  assert.equal((await request('/auth/account/doctor/reset/send', { email: 'absent@healthsync.test' })).status, 200);
  assert.equal(sent.length, 0);
  assert.equal((await request('/auth/account/root/reset/send', { email: 'admin@healthsync.test' })).status, 400);
  deliveryFails = true;
  assert.equal((await request('/auth/account/admin/reset/send', { email: 'admin@healthsync.test' })).status, 503);
  assert.equal((await request('/auth/account/admin/registration/send', { email: 'new@healthsync.test' })).status, 403);
});

test('doctor registration requires a verified email, active clinic and administrator approval', async () => {
  const address = 'new-doctor@healthsync.test';
  const body = { email: address, password: oldPassword, name: 'Doctor', phone: '9999999999', specialization: 'General Medicine', qualification: 'MBBS', registrationNumber: 'TEST123', clinicId: clinic.id, approvalStatus: 'approved', role: 'admin' };
  const path = '/auth/account/doctor/registration';
  assert.equal((await request(path + '/complete', body)).status, 400);
  assert.equal((await request('/doctors', body)).status, 400);
  assert.equal((await request(path + '/send', { email: address })).status, 200);
  const verified = await request(path + '/verify', { email: address, otp: sent[0].code });
  const registered = await request(path + '/complete', { ...body, proof: verified.data.proof });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.approvalStatus, 'pending');
  assert.equal(registered.data.token, undefined);
  const listing = await request('/doctors', undefined, 'GET');
  assert.equal(listing.status, 200);
  assert.equal(listing.data.some(doctor => doctor._id === registered.data.id), false);
  assert.equal((await request('/auth/doctor/login', { email: address, password: oldPassword })).status, 403);
  assert.equal((await request(`/doctors/${registered.data.id}/approve`, {}, 'PUT')).status, 401);
  assert.equal((await request(`/doctors/${registered.data.id}/approve`, {}, 'PUT', adminToken)).status, 200);
  assert.ok(await mongoose.model('AuditLog').exists({ entityId: registered.data.id, description: 'doctor_approved', userRole: 'admin' }));
  assert.equal((await request('/auth/doctor/login', { email: address, password: oldPassword })).status, 200);
  assert.equal((await request(path + '/complete', { ...body, proof: verified.data.proof })).status, 409);
});

test('staff registration remains pending until an admin assigns a clinic and approves it', async () => {
  const address = 'new-staff@healthsync.test';
  await request('/auth/account/staff/registration/send', { email: address });
  const verified = await request('/auth/account/staff/registration/verify', { email: address, otp: sent[0].code });
  const result = await request('/auth/receptionist/register', { email: address, name: 'Staff', password: oldPassword, clinicName: 'Test Clinic', proof: verified.data.proof, approvalStatus: 'approved', role: 'admin' });
  assert.equal(result.status, 201);
  assert.equal(result.data.user.role, 'receptionist');
  assert.equal(result.data.user.approvalStatus, 'pending');
  const path = `/staff/${result.data.user.id}/approve`;
  assert.equal((await request(path, { clinicId: clinic.id }, 'PUT')).status, 401);
  assert.equal((await request(path, {}, 'PUT', adminToken)).status, 400);
  assert.equal((await request('/auth/clinic/login', { email: address, password: oldPassword })).status, 403);
  assert.equal((await request(path, { clinicId: clinic.id }, 'PUT', adminToken)).status, 200);
  assert.ok(await mongoose.model('AuditLog').exists({ entityId: result.data.user.id, description: 'staff_approved', userRole: 'admin' }));
  const login = await request('/auth/clinic/login', { email: address, password: oldPassword });
  assert.equal(login.status, 200);
  assert.equal((await request('/staff/pending', undefined, 'GET', login.data.token)).status, 403);
});

test('resend invalidates old codes; expiration and attempt limits are enforced', async () => {
  const address = 'codes@healthsync.test';
  const old = await challenge.issue(address, 'doctor-registration');
  const current = await challenge.issue(address, 'doctor-registration');
  if (old !== current) assert.equal((await challenge.verify(address, old, 'doctor-registration')).success, false);
  for (let attempt = 0; attempt < 5; attempt++) await challenge.verify(address, '000000', 'doctor-registration');
  assert.equal((await challenge.verify(address, current, 'doctor-registration')).success, false);
  const expired = await challenge.issue(address, 'doctor-registration');
  await mongoose.model('AuthChallenge').updateMany({}, { $set: { expiresAt: new Date(0) } });
  assert.equal((await challenge.verify(address, expired, 'doctor-registration')).success, false);
});

test('verified staff clinic requests survive approval without an extra clinic parameter', async () => {
  const address = 'clinic-staff@healthsync.test';
  await request('/auth/account/staff/registration/send', { email: address });
  const verified = await request('/auth/account/staff/registration/verify', { email: address, otp: sent[0].code });
  const registered = await request('/auth/receptionist/register', { email: address, name: 'Clinic Staff', password: oldPassword, clinicName: 'Untrusted label', clinicId: clinic.id, proof: verified.data.proof });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.user.clinicName, clinic.name);
  assert.equal((await request(`/staff/${registered.data.user.id}/approve`, {}, 'PUT', adminToken)).status, 200);
  const login = await request('/auth/clinic/login', { email: address, password: oldPassword });
  assert.equal(login.status, 200);
  assert.equal(login.data.user.clinicId, clinic.id);
});

test('administrator provisioning still works; public registration cannot omit verification', async () => {
  const body = { name: 'Provisioned Doctor', email: 'provisioned@healthsync.test', phone: '9999999999', specialization: 'General Medicine', clinicId: clinic.id };
  assert.equal((await request('/doctors', body)).status, 400);
  assert.equal((await request('/doctors', body, 'POST', adminToken)).status, 201);
});
