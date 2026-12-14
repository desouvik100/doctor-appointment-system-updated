const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { OAuth2Client } = require('google-auth-library');

const authRoutes = require('../routes/authRoutes');
const userRoutes = require('../routes/userRoutes');
const appointmentRoutes = require('../routes/appointmentRoutes');
const patientCheckoutRoutes = require('../routes/patientCheckoutRoutes');
const { sanitizeInputs } = require('../middleware/validateRequest');
const challenges = require('../services/otpChallenge');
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

describe('Google Patient Registration, Linking Security, Profile Completion & Rate Limits', () => {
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
    app.use('/api/appointments', appointmentRoutes);
    app.use('/api/patient-checkout', patientCheckoutRoutes);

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
    expect(res.body.user.authProvider).toBe('google');
    expect(res.body.user.email).toBe('new.patient@gmail.com');
    expect(res.body.user.name).toBe('Aarav Sharma');
    expect(res.body.user.profileCompleted).toBe(false);

    const dbUser = await User.findById(res.body.user.id).select('+password');
    expect(dbUser.googleId).toBe('google-sub-1001');
    expect(dbUser.role).toBe('patient');
    expect(dbUser.authProvider).toBe('google');
    expect(dbUser.password).toBeTruthy();

    const loyalty = await LoyaltyPoints.findOne({ userId: dbUser._id });
    expect(loyalty).toBeTruthy();
    expect(loyalty.transactions).toHaveLength(1);
    expect(loyalty.transactions[0].points).toBe(100);
    expect(loyalty.availablePoints).toBe(135);
  });

  test('2. registers a verified non-@gmail.com Google account and uses immutable sub for established login', async () => {
    mockGoogleToken({
      'tok-external-google': {
        sub: 'google-sub-1002',
        email: 'priya.sen@outlook.com',
        email_verified: true,
        name: '   ',
      },
      'tok-external-renamed': {
        sub: 'google-sub-1002',
        email: 'priya.updated@outlook.com',
        email_verified: true,
        name: 'Priya Sen',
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

    // Subsequent sign-in matches by immutable Google sub even if email changed
    const loginBySub = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-external-renamed' },
    });
    expect(loginBySub.status).toBe(200);
    expect(loginBySub.body.isNewUser).toBe(false);
    expect(loginBySub.body.user.id).toBe(res.body.user.id);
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

  test('4. existing password-based patient cannot be auto-linked solely by matching email; requires explicit ownership verification', async () => {
    const hashedPassword = await bcrypt.hash('StrongPass123!', 10);
    const existing = await User.create({
      name: 'Original Name',
      email: 'manual.pat@gmail.com',
      password: hashedPassword,
      phone: '9876543210',
      role: 'patient',
      authProvider: 'local',
      termsAccepted: true,
      privacyPolicyAccepted: true,
      profileCompleted: true,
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

    // Auto-linking on /google-signin must be rejected
    const autoAttempt = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-link' },
    });
    expect(autoAttempt.status).toBe(409);
    expect(autoAttempt.body.code).toBe('ACCOUNT_LINK_VERIFICATION_REQUIRED');

    let unlinked = await User.findById(existing._id);
    expect(unlinked.googleId).toBeNull();

    // Linking with wrong password must fail
    const wrongPass = await httpRequest(server, 'POST', '/api/auth/google-link', {
      body: { idToken: 'tok-link', password: 'WrongPassword!' },
    });
    expect(wrongPass.status).toBe(401);
    expect(wrongPass.body.code).toBe('ACCOUNT_OWNERSHIP_VERIFICATION_FAILED');

    // Linking with verified current password succeeds without overwriting existing details
    const linked = await httpRequest(server, 'POST', '/api/auth/google-link', {
      body: { idToken: 'tok-link', password: 'StrongPass123!' },
    });
    expect(linked.status).toBe(200);
    expect(linked.body.linked).toBe(true);
    expect(linked.body.user.name).toBe('Original Name');
    expect(linked.body.user.phone).toBe('9876543210');

    const refreshed = await User.findById(existing._id).select('+password');
    expect(refreshed.googleId).toBe('google-sub-1004');
    expect(await bcrypt.compare('StrongPass123!', refreshed.password)).toBe(true);

    // Subsequent Google sign-in works via immutable sub
    const nextLogin = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-link' },
    });
    expect(nextLogin.status).toBe(200);
    expect(nextLogin.body.user.id).toBe(String(existing._id));
  });

  test('5. third-party non-Gmail account requires additional ownership verification (password or OTP proof) before linking', async () => {
    const hashedPassword = await bcrypt.hash('ThirdPartyPass1!', 10);
    const existing = await User.create({
      name: 'Yahoo Patient',
      email: 'alice@yahoo.com',
      password: hashedPassword,
      phone: '9876543222',
      role: 'patient',
      authProvider: 'local',
      termsAccepted: true,
      privacyPolicyAccepted: true,
    });

    mockGoogleToken({
      'tok-yahoo': {
        sub: 'google-sub-yahoo-1',
        email: 'alice@yahoo.com',
        email_verified: true,
        name: 'Alice Google',
      },
    });

    // Must NOT auto-link
    const autoAttempt = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-yahoo' },
    });
    expect(autoAttempt.status).toBe(409);
    expect(autoAttempt.body.code).toBe('ACCOUNT_LINK_VERIFICATION_REQUIRED');
    expect(autoAttempt.body.authoritativeGoogleEmail).toBe(false);

    // Must reject empty verification on /google-link
    const noProof = await httpRequest(server, 'POST', '/api/auth/google-link', {
      body: { idToken: 'tok-yahoo' },
    });
    expect(noProof.status).toBe(401);

    // Verify ownership via OTP challenge proof for third-party email
    const code = await challenges.issue('alice@yahoo.com', 'google-link');
    const verifiedOtp = await httpRequest(server, 'POST', '/api/auth/google-link/verify-otp', {
      body: { email: 'alice@yahoo.com', otp: code },
    });
    expect(verifiedOtp.status).toBe(200);
    expect(verifiedOtp.body.proof).toBeTruthy();

    const linked = await httpRequest(server, 'POST', '/api/auth/google-link', {
      body: { idToken: 'tok-yahoo', proof: verifiedOtp.body.proof },
    });
    expect(linked.status).toBe(200);
    expect(linked.body.linked).toBe(true);
    expect((await User.findById(existing._id)).googleId).toBe('google-sub-yahoo-1');
  });

  test('6. blocks role conflict and suspended accounts without E11000 or session issuance', async () => {
    const hashedPassword = await bcrypt.hash('AdminPass123!', 10);
    await User.create({
      name: 'Clinic Receptionist',
      email: 'staff.user@gmail.com',
      password: hashedPassword,
      role: 'receptionist',
      approvalStatus: 'approved',
    });
    await User.create({
      name: 'Suspended Patient',
      email: 'suspended.pat@gmail.com',
      password: hashedPassword,
      googleId: 'google-sub-suspended',
      role: 'patient',
      isActive: false,
      suspendReason: 'Policy violation',
    });

    mockGoogleToken({
      'tok-staff': {
        sub: 'google-sub-1005',
        email: 'staff.user@gmail.com',
        email_verified: true,
        name: 'Staff User',
      },
      'tok-suspended': {
        sub: 'google-sub-suspended',
        email: 'suspended.pat@gmail.com',
        email_verified: true,
        name: 'Suspended Patient',
      },
    });

    const staffRes = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-staff' },
    });
    expect(staffRes.status).toBe(403);
    expect(staffRes.body.code).toBe('ROLE_PORTAL_MISMATCH');

    const suspendedRes = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-suspended' },
    });
    expect(suspendedRes.status).toBe(403);
    expect(suspendedRes.body.suspended).toBe(true);
  });

  test('7. prevents duplicate accounts and duplicate rewards under concurrent requests', async () => {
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

  test('8. non-critical loyalty reward failure does not prevent registration', async () => {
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

  test('9. enforces profile completion on protected routes & persists phone, consent, and timestamps in MongoDB', async () => {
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
    expect(authRes.body.needsProfileCompletion).toBe(true);

    // Restoring session via /users/me still reports needsProfileCompletion=true
    const meBefore = await httpRequest(server, 'GET', '/api/users/me', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
    });
    expect(meBefore.status).toBe(200);
    expect(meBefore.body.needsProfileCompletion).toBe(true);

    // Incomplete Google patient is blocked from protected booking & checkout routes on backend
    const blockedApt = await httpRequest(server, 'POST', '/api/appointments', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
      body: {
        userId: authRes.body.user.id,
        doctorId: new mongoose.Types.ObjectId().toString(),
        clinicId: new mongoose.Types.ObjectId().toString(),
        date: '2099-01-01',
        time: '10:00',
        reason: 'Checkup',
      },
    });
    expect(blockedApt.status).toBe(403);
    expect(blockedApt.body.code).toBe('PROFILE_COMPLETION_REQUIRED');

    const blockedCheckout = await httpRequest(server, 'POST', '/api/patient-checkout', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
      body: { purpose: 'wallet', method: 'razorpay', amountPaise: 1000, requestId: 'req-1234567890' },
    });
    expect(blockedCheckout.status).toBe(403);
    expect(blockedCheckout.body.code).toBe('PROFILE_COMPLETION_REQUIRED');

    // Attempting completeProfile without consent is rejected
    const missingConsent = await httpRequest(server, 'PUT', '/api/users/profile', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
      body: { name: 'Meera Nair', phone: '9876543211', completeProfile: true },
    });
    expect(missingConsent.status).toBe(400);

    // Complete profile with valid phone and consent
    const updateRes = await httpRequest(server, 'PUT', '/api/users/profile', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
      body: {
        name: 'Meera Nair',
        phone: '9876543211',
        termsAccepted: true,
        privacyPolicyAccepted: true,
        completeProfile: true,
      },
    });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.success).toBe(true);
    expect(updateRes.body.needsProfileCompletion).toBe(false);
    expect(updateRes.body.user.phone).toBe('9876543211');
    expect(updateRes.body.user.termsAccepted).toBe(true);
    expect(updateRes.body.user.privacyPolicyAccepted).toBe(true);
    expect(updateRes.body.user.profileCompleted).toBe(true);

    // Verify MongoDB persistence of consent flags and timestamps
    const dbUser = await User.findById(authRes.body.user.id);
    expect(dbUser.phone).toBe('9876543211');
    expect(dbUser.termsAccepted).toBe(true);
    expect(dbUser.termsAcceptedAt).toBeInstanceOf(Date);
    expect(dbUser.privacyPolicyAccepted).toBe(true);
    expect(dbUser.privacyPolicyAcceptedAt).toBeInstanceOf(Date);
    expect(dbUser.profileCompleted).toBe(true);
    expect(dbUser.profileCompletedAt).toBeInstanceOf(Date);

    const meAfter = await httpRequest(server, 'GET', '/api/users/me', {
      headers: { Authorization: `Bearer ${authRes.body.token}` },
    });
    expect(meAfter.status).toBe(200);
    expect(meAfter.body.needsProfileCompletion).toBe(false);
  });

  test('10. loginLimiter still enforces perIdentity=5 for email/password login while allowing omitted email on Google auth', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await httpRequest(server, 'POST', '/api/auth/login', {
        body: { email: 'bruteforce@gmail.com', password: 'wrong-password' },
      });
      expect(res.status).toBe(400);
    }
    const sixth = await httpRequest(server, 'POST', '/api/auth/login', {
      body: { email: 'bruteforce@gmail.com', password: 'wrong-password' },
    });
    expect(sixth.status).toBe(429);

    // Different email on same IP is NOT blocked by bruteforce@gmail.com's perIdentity bucket,
    // and Google auth without email in body does not share an empty '' perIdentity=5 cap
    mockGoogleToken({
      'tok-ok': {
        sub: 'google-sub-rate-ok',
        email: 'rate.ok@gmail.com',
        email_verified: true,
        name: 'Rate OK',
      },
    });
    for (let i = 0; i < 6; i++) {
      const failGoogle = await httpRequest(server, 'POST', '/api/auth/google-signin', {
        body: { idToken: 'bad-token' },
      });
      expect(failGoogle.status).toBe(401);
    }
    const okGoogle = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-ok' },
    });
    expect(okGoogle.status).toBe(201);
  });

  test('11. preserves backward compatibility for legacy Google accounts created before authProvider/consent fields existed', async () => {
    const legacyPassword = await bcrypt.hash('legacy-random', 4);
    const legacy = await User.create({
      name: 'Legacy Google Patient',
      email: 'legacy.google@gmail.com',
      password: legacyPassword,
      googleId: 'google-sub-legacy',
      role: 'patient',
      isActive: true,
      // authProvider defaults to 'local', termsAccepted defaults to false, phone omitted
    });

    mockGoogleToken({
      'tok-legacy': {
        sub: 'google-sub-legacy',
        email: 'legacy.google@gmail.com',
        email_verified: true,
        name: 'Legacy Google Patient',
      },
    });

    const loginRes = await httpRequest(server, 'POST', '/api/auth/google-signin', {
      body: { idToken: 'tok-legacy' },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.isNewUser).toBe(false);
    expect(loginRes.body.needsProfileCompletion).toBe(false);
    expect(loginRes.body.user.id).toBe(String(legacy._id));
  });
});
