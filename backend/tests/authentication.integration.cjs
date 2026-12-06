const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { before, after, test } = require('node:test');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = randomBytes(32).toString('hex');
delete process.env.EMAIL_USER;
delete process.env.EMAIL_PASS;
delete process.env.RESEND_API_KEY;
delete process.env.GOOGLE_SIGNIN_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_ID;

const User = require('../models/User');
const Doctor = require('../models/Doctor');
const challenges = require('../services/otpChallenge');
const auth = require('../middleware/authMiddleware');
const sessions = require('../services/jwtTokenService');
const authRoutes = require('../routes/authRoutes');
const tokenRoutes = require('../routes/authTokenRoutes');
const userRoutes = require('../routes/userRoutes');
const receptionistRoutes = require('../routes/receptionistRoutes');
const { sanitizeInputs } = require('../middleware/validateRequest');

const servers = [];
const password = 'Patient-pass1';
const database = `healthsync_auth_test_${randomBytes(8).toString('hex')}`;
const mongo = process.env.AUTH_TEST_MONGO_URI || 'mongodb://127.0.0.1:27017';

before(async () => {
  if (!/^mongodb:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(mongo)) {
    throw new Error('Use an isolated local MongoDB instance');
  }
  await mongoose.connect(mongo, { dbName: database, serverSelectionTimeoutMS: 5000 });
  for (let index = 0; index < 2; index++) {
    const app = express();
    app.use(express.json());
    app.use(sanitizeInputs);
    app.use('/auth', authRoutes);
    app.use('/auth/token', tokenRoutes);
    app.use('/users', userRoutes);
    app.use('/receptionists', receptionistRoutes);
    app.get('/patient', auth('patient'), (req, res) => res.json({ id: req.user.userId }));
    app.get('/admin', auth('admin'), (_req, res) => res.sendStatus(204));
    const server = await new Promise((resolve, reject) => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
      listener.on('error', reject);
    });
    servers.push(server);
  }
});

after(async () => {
  for (const server of servers) await new Promise(resolve => server.close(resolve));
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function request(path, body, token, serverIndex = 0) {
  const response = await fetch(`http://127.0.0.1:${servers[serverIndex].address().port}${path}`, {
    method: body === undefined ? 'GET' : path === '/users/change-password' ? 'PUT' : 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

test('registration requires a one-use proof tied to the recipient and assigns the patient role', async () => {
  const email = 'patient@healthsync.test';
  const payload = { name: 'Test Patient', email, password };
  assert.equal((await request('/auth/register', payload)).status, 400);
  const code = await challenges.issue(email, 'registration');
  const verified = await request('/auth/verify-registration-otp', { email, otp: code });
  assert.equal(verified.status, 200);
  assert.equal((await request('/auth/register', { ...payload, email: 'different@healthsync.test', proof: verified.body.proof })).status, 400);
  const registered = await request('/auth/register', { ...payload, role: 'admin', proof: verified.body.proof });
  assert.equal(registered.status, 201);
  assert.equal(registered.body.user.role, 'patient');
  assert.equal((await request('/admin', undefined, registered.body.token)).status, 403);
  assert.equal((await request('/auth/register', { ...payload, proof: verified.body.proof })).status, 400);
  const account = await User.findOne({ email }).select('+password');
  assert.equal(await bcrypt.compare(password, account.password), true);
  assert.equal(account.toJSON().password, undefined);
});

test('OTP attempts are capped and proof consumption is atomic', async () => {
  const email = 'attempts@healthsync.test';
  let code = await challenges.issue(email, 'registration');
  const wrong = code === '100000' ? '100001' : '100000';
  for (let index = 0; index < 5; index++) assert.equal((await challenges.verify(email, wrong, 'registration')).success, false);
  assert.equal((await challenges.verify(email, code, 'registration')).success, false);
  code = await challenges.issue(email, 'registration');
  const { proof } = await challenges.verify(email, code, 'registration');
  assert.equal(await challenges.consume(email, 'staff-registration', proof), false);
  assert.deepEqual((await Promise.all([
    challenges.consume(email, 'registration', proof),
    challenges.consume(email, 'registration', proof)
  ])).sort(), [false, true]);
});

test('patient login issues bounded tokens and rotation and logout apply across listeners', async () => {
  const email = 'patient@healthsync.test';
  const login = await request('/auth/login', { email, password });
  assert.equal(login.status, 200);
  const { token, refreshToken } = login.body;
  const claims = jwt.decode(token);
  assert.equal(claims.exp - claims.iat, 900);
  assert.equal((await request('/patient', undefined, token, 1)).status, 200);
  assert.equal((await request('/patient', undefined, refreshToken)).status, 401);
  const results = await Promise.all([
    request('/auth/token/refresh', { refreshToken }),
    request('/auth/token/refresh', { refreshToken }, undefined, 1)
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 401]);
  const replacement = results.find(result => result.status === 200).body;
  const separate = (await request('/auth/login', { email, password })).body;
  assert.equal((await request('/auth/logout', { refreshToken: separate.refreshToken }, token, 1)).status, 204);
  assert.equal((await request('/patient', undefined, replacement.token)).status, 401);
  assert.equal((await request('/auth/token/refresh', { refreshToken: replacement.refreshToken })).status, 401);
  assert.equal((await request('/patient', undefined, separate.token)).status, 200);
  assert.equal((await request('/auth/logout', { refreshToken: separate.refreshToken })).status, 204);
  assert.equal((await request('/patient', undefined, separate.token)).status, 401);
});

test('staff reset requires staff proof and a password reset invalidates existing sessions', async () => {
  const email = 'staff@healthsync.test';
  await User.create({ name: 'Staff', email, role: 'receptionist', password: await bcrypt.hash(password, 10) });
  const login = await request('/auth/clinic/login', { email, password });
  assert.equal(login.status, 200);
  const { token, refreshToken } = login.body;
  const newPassword = 'Another-pass2';
  const payload = { email, newPassword };
  assert.equal((await request('/auth/clinic/reset-password', payload)).status, 400);
  assert.equal((await request('/receptionists/reset-password', payload)).status, 400);
  const wrongCode = await challenges.issue(email, 'password-reset');
  const wrongProof = (await challenges.verify(email, wrongCode, 'password-reset')).proof;
  assert.equal((await request('/auth/clinic/reset-password', { ...payload, proof: wrongProof })).status, 400);
  assert.equal((await request('/auth/reset-password', { email, newPassword, proof: wrongProof })).status, 400);
  const code = await challenges.issue(email, 'clinic-password-reset');
  const { proof } = await challenges.verify(email, code, 'clinic-password-reset');
  assert.equal((await request('/auth/clinic/reset-password', { ...payload, proof })).status, 200);
  assert.equal((await request('/auth/token/validate', {}, token)).status, 401);
  assert.equal((await request('/auth/token/refresh', { refreshToken })).status, 401);
  assert.equal((await request('/auth/clinic/login', { email, password: newPassword })).status, 200);
});

test('doctor setup requires proof and login excludes password fields', async () => {
  const email = 'doctor@healthsync.test';
  await Doctor.create({
    name: 'Test Doctor', email, phone: '1234567890', specialization: 'General',
    clinicId: new mongoose.Types.ObjectId(), approvalStatus: 'approved', isActive: true
  });
  const payload = { email, password };
  assert.equal((await request('/auth/doctor/setup-password', payload)).status, 400);
  const otp = await challenges.issue(email, 'doctor-password-reset');
  assert.equal((await request('/auth/doctor/setup-password', { ...payload, otp })).status, 200);
  assert.equal((await Doctor.findOne({ email }).lean()).password, undefined);
  const doctor = await Doctor.findOne({ email }).select('+password');
  assert.equal(await bcrypt.compare(password, doctor.password), true);
  const login = await request('/auth/doctor/login', payload);
  assert.equal(login.status, 200);
  const validation = await request('/auth/token/validate', {}, login.body.token);
  assert.equal(validation.body.user.role, 'doctor');
  assert.equal(validation.body.user.id, doctor.id);
});

test('logout all and account status changes revoke access immediately', async () => {
  const email = 'other-patient@healthsync.test';
  const user = await User.create({ name: 'Other Patient', email, password: await bcrypt.hash(password, 10) });
  const create = () => sessions.createSession({ userId: user.id, role: 'patient' }, new Date());
  const first = await create();
  const second = await create();
  assert.equal((await request('/auth/token/logout-all', {}, first.token)).status, 204);
  assert.equal((await request('/patient', undefined, second.token)).status, 401);
  const third = await create();
  await User.updateOne({ _id: user.id }, { $set: { isActive: false } });
  assert.equal((await request('/patient', undefined, third.token)).status, 401);
});

test('sign-in throttling normalizes identity and applies across listeners', async () => {
  for (let index = 0; index < 6; index++) {
    const email = index % 2 ? '  LIMIT@healthsync.test ' : 'limit@healthsync.test';
    const result = await request('/auth/login', { email, password }, undefined, index % 2);
    assert.equal(result.status, index < 5 ? 400 : 429);
  }
});

test('authenticated password change preserves password characters and terminates the prior session', async () => {
  const email = 'change@healthsync.test';
  const rawPassword = '  Correct<Password>1  ';
  const nextPassword = '  New<Password>2  ';
  await User.create({ name: 'Password Change', email, password: await bcrypt.hash(rawPassword, 10) });
  const login = await request('/auth/login', { email, password: rawPassword });
  assert.equal(login.status, 200);
  const { token, refreshToken } = login.body;
  assert.equal((await request('/users/change-password', { currentPassword: rawPassword, newPassword: nextPassword }, token)).status, 200);
  assert.equal((await request('/patient', undefined, token)).status, 401);
  assert.equal((await request('/auth/token/refresh', { refreshToken })).status, 401);
  assert.equal((await request('/auth/login', { email, password: nextPassword })).status, 200);
});
