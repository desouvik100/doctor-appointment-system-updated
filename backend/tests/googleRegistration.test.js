const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { OAuth2Client } = require('google-auth-library');

const authRoutes = require('../routes/authRoutes');
const userRoutes = require('../routes/userRoutes');
const { sanitizeInputs } = require('../middleware/validateRequest');
const User = require('../models/User');
const LoyaltyPoints = require('../models/LoyaltyPoints');

const httpRequest = (server, method, path, { headers = {}, body = null } = {}) =>
  new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: {
          ...(payload
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: raw ? JSON.parse(raw) : null });
          } catch {
            resolve({ status: res.statusCode, body: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });

describe('Google Patient Registration & Account Linking', () => {
  let mongod;
  let server;
  let verifySpy;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-google-auth-tests';
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());

    const app = express();
    app.use(express.json());
    app.use(sanitizeInputs);
    app.use('/api/auth', authRoutes);
    app.use('/api/users', userRoutes);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
  }, 60000);

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      LoyaltyPoints.deleteMany({}),
      mongoose.connection.collection('authsessions').deleteMany({}).catch(() => {}),
      mongoose.connection.collection('authratecounters').deleteMany({}).catch(() => {}),
    ]);
    if (verifySpy) verifySpy.mockRestore();
  });

  const mockGoogleToken = (tokenMap) => {
    verifySpy = jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockImplementation(async ({ idToken }) => {
        const profile = tokenMap[idToken];
        if (!profile) throw new Error('Invalid token');
        return { getPayload: () => profile };
      });
  };

  test('1. registers a brand-new Gmail patient, forces patient role, creates session, awards 100 bonus points once', async () => {
    mockGoogleToken({
      'tok-new-gmail': {
        sub: 'google-sub-1001',
        email: 'New.Patient@gmail.com',
        email_verified: true,
        name: '  Aarav Sharma  ',
        picture: 'https://lh3.googleusercontent.com/a/avatar1',
      },
    });

    const res = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: {
        idToken: 'tok-new-gmail',
        role: 'admin', // Attempt privilege escalation — must be ignored
        userType: 'doctor',
      },
    });

    expect(res.status).toBe(201);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.needsProfileCompletion).toBe(true);
    expect(res.body.token).toBeTruthy();
    expect(res.body.refreshToken).toBeTruthy();
    expect(res.body.user.role).toBe('patient');
    expect(res.body.user.email).toBe('new.patient@gmail.com');
    expect(res.body.user.name).toBe('Aarav Sharma');

    const dbUser = await User.findById(res.body.user.id).select('+password');
    expect(dbUser.googleId).toBe('google-sub-1001');
    expect(dbUser.role).toBe('patient');
    expect(dbUser.password).toBeTruthy();

    const loyalty = await LoyaltyPoints.findOne({ userId: dbUser._id });
    expect(loyalty).toBeTruthy();
    expect(loyalty.transactions).toHaveLength(1);
    expect(loyalty.transactions[0].points).toBe(100);
    expect(loyalty.availablePoints).toBe(135); // 100 welcome + 10 First Steps + 25 Century achievements
  });

  test('2. registers a verified non-@gmail.com Google account and falls back cleanly when name is blank', async () => {
    mockGoogleToken({
      'tok-external-google': {
        sub: 'google-sub-1002',
        email: 'priya.sen@outlook.com',
        email_verified: true,
        name: '   ',
      },
    });

    const res = await httpRequest(server, 'POST', '/api/auth/google', {
      body: { idToken: 'tok-external-google' },
    });

    expect(res.status).toBe(201);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.user.email).toBe('priya.sen@outlook.com');
    expect(res.body.user.name).toBe('priya.sen');
    expect(res.body.user.role).toBe('patient');
  });

  test('3. existing Google patient signing in via signup or login returns isNewUser=false without duplicating account or rewards', async () => {
    mockGoogleToken({
      'tok-existing': {
        sub: 'google-sub-1003',
        email: 'existing.pat@gmail.com',
        email_verified: true,
        name: 'Existing Patient',
      },
    });

    const first = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-existing' },
    });
    expect(first.status).toBe(201);
    expect(first.body.isNewUser).toBe(true);

    const second = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-existing' },
    });
    expect(second.status).toBe(200);
    expect(second.body.isNewUser).toBe(false);
    expect(second.body.user.id).toBe(first.body.user.id);

    const usersCount = await User.countDocuments({ email: 'existing.pat@gmail.com' });
    expect(usersCount).toBe(1);
    const loyalty = await LoyaltyPoints.findOne({ userId: first.body.user.id });
    expect(loyalty.transactions).toHaveLength(1);
    expect(loyalty.availablePoints).toBe(135);
  });

  test('4. existing email/password patient safely links googleId without overwriting name, phone, or password', async () => {
    const hashedPassword = await bcrypt.hash('StrongPass123!', 10);
    const existing = await User.create({
      name: 'Original Name',
      email: 'manual.pat@gmail.com',
      password: hashedPassword,
      phone: '9876543210',
      role: 'patient',
      termsAccepted: true,
      privacyPolicyAccepted: true,
    });

    mockGoogleToken({
      'tok-link': {
        sub: 'google-sub-1004',
        email: 'manual.pat@gmail.com',
        email_verified: true,
        name: 'Different Google Name',
        picture: 'https://lh3.googleusercontent.com/a/newpic',
      },
    });

    const res = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-link' },
    });

    expect(res.status).toBe(200);
    expect(res.body.isNewUser).toBe(false);
    expect(res.body.needsProfileCompletion).toBe(false);
    expect(res.body.user.name).toBe('Original Name');
    expect(res.body.user.phone).toBe('9876543210');

    const refreshed = await User.findById(existing._id).select('+password');
    expect(refreshed.googleId).toBe('google-sub-1004');
    expect(await bcrypt.compare('StrongPass123!', refreshed.password)).toBe(true);
  });

  test('5. blocks role conflict when email belongs to admin/receptionist without E11000 or overwrite', async () => {
    const hashedPassword = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Clinic Receptionist',
      email: 'staff.user@gmail.com',
      password: hashedPassword,
      role: 'receptionist',
      approvalStatus: 'approved',
    });

    mockGoogleToken({
      'tok-staff': {
        sub: 'google-sub-1005',
        email: 'staff.user@gmail.com',
        email_verified: true,
        name: 'Staff User',
      },
    });

    const res = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-staff' },
    });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ROLE_PORTAL_MISMATCH');
  });

  test('6. prevents duplicate accounts and duplicate rewards under concurrent requests', async () => {
    mockGoogleToken({
      'tok-concurrent': {
        sub: 'google-sub-1006',
        email: 'concurrent.pat@gmail.com',
        email_verified: true,
        name: 'Concurrent Patient',
      },
    });

    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        httpRequest(server, 'POST', '/api/auth/google-signin', {
          body: { idToken: 'tok-concurrent' },
        })
      )
    );

    responses.forEach((r) => {
      expect([200, 201]).toContain(r.status);
      expect(r.body.token).toBeTruthy();
      expect(r.body.user.role).toBe('patient');
    });

    const count = await User.countDocuments({ email: 'concurrent.pat@gmail.com' });
    expect(count).toBe(1);

    const user = await User.findOne({ email: 'concurrent.pat@gmail.com' });
    const loyaltyCount = await LoyaltyPoints.countDocuments({ userId: user._id });
    expect(loyaltyCount).toBe(1);
    const loyalty = await LoyaltyPoints.findOne({ userId: user._id });
    expect(loyalty.transactions).toHaveLength(1);
    expect(loyalty.availablePoints).toBe(135);
  });

  test('7. non-critical loyalty reward failure does not prevent registration', async () => {
    const loyaltySpy = jest
      .spyOn(LoyaltyPoints.prototype, 'save')
      .mockRejectedValueOnce(new Error('Loyalty DB temporary failure'));

    mockGoogleToken({
      'tok-loyalty-fail': {
        sub: 'google-sub-1007',
        email: 'resilient.pat@gmail.com',
        email_verified: true,
        name: 'Resilient Patient',
      },
    });

    const res = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-loyalty-fail' },
    });
    loyaltySpy.mockRestore();

    expect(res.status).toBe(201);
    expect(res.body.isNewUser).toBe(true);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.email).toBe('resilient.pat@gmail.com');
  });

  test('8. completes Google patient profile with phone and consent via PUT /api/users/profile', async () => {
    mockGoogleToken({
      'tok-profile': {
        sub: 'google-sub-1008',
        email: 'complete.pat@gmail.com',
        email_verified: true,
        name: 'Meera Nair',
      },
    });

    const authRes = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-profile' },
    });
    expect(authRes.status).toBe(201);

    const updateRes = await httpRequest(server, 'PUT', '/api/users/profile', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
      body: {
        name: 'Meera Nair',
        phone: '9876543211',
        termsAccepted: true,
        privacyPolicyAccepted: true,
      },
    });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.user.phone).toBe('9876543211');
    expect(updateRes.body.user.termsAccepted).toBe(true);
    expect(updateRes.body.user.privacyPolicyAccepted).toBe(true);
  });
});
