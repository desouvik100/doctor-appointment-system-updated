const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const cacheService = require('../services/cacheService');
const redisCache = require('../services/redisCache');
const sessions = require('../services/jwtTokenService');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const { allocateQueueSpot } = require('../services/unifiedQueueService');

const doctorRoutes = require('../routes/doctorRoutes');
const doctorControlRoutes = require('../routes/doctorControlRoutes');
const receptionistRoutes = require('../routes/receptionistRoutes');
const clinicRoutes = require('../routes/clinicRoutes');
const walletRoutes = require('../routes/walletRoutes');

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
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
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

describe('Sections 8, 9 & 10: Cache locking, atomic queue allocation & RBAC enforcement', () => {
  let mongod;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-rbac-tests';
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  }, 30000);

  beforeEach(async () => {
    await Promise.all([
      Doctor.deleteMany({}),
      Clinic.deleteMany({}),
      User.deleteMany({}),
      Appointment.deleteMany({}),
    ]);
  });

  describe('Section 8: Per-key cache locking & stampede prevention', () => {
    test('cacheService.getOrSet coalesces concurrent misses onto a single loader invocation without global locking', async () => {
      await cacheService.clearPattern('stampede:*');
      let callsA = 0;
      let callsB = 0;

      const resultsA = Promise.all(
        Array.from({ length: 12 }, () =>
          cacheService.getOrSet('stampede:keyA', async () => {
            callsA += 1;
            await new Promise((r) => setTimeout(r, 30));
            return { list: [1, 2, 3] };
          }, { ttlSeconds: 30, jitterSeconds: 0 })
        )
      );

      const resultsB = cacheService.getOrSet('stampede:keyB', async () => {
        callsB += 1;
        return { list: ['b'] };
      }, { ttlSeconds: 30, jitterSeconds: 0 });

      const [resA, resB] = await Promise.all([resultsA, resultsB]);
      expect(callsA).toBe(1);
      expect(callsB).toBe(1);
      resA.forEach((entry) => expect(entry).toEqual({ list: [1, 2, 3] }));
      expect(resB).toEqual({ list: ['b'] });
    });

    test('cacheService releaseLock enforces owner token & recovers on loader exception', async () => {
      const lockKey = 'lock:test-owner';
      const token = await cacheService.acquireLock(lockKey, 2000);
      expect(token).toBeTruthy();
      expect(await cacheService.acquireLock(lockKey, 2000)).toBeNull();
      expect(await cacheService.releaseLock(lockKey, 'wrong-token')).toBe(false);
      expect(await cacheService.acquireLock(lockKey, 2000)).toBeNull();
      expect(await cacheService.releaseLock(lockKey, token)).toBe(true);

      await cacheService.del('recover:key');
      await expect(
        cacheService.getOrSet('recover:key', async () => { throw new Error('boom'); })
      ).rejects.toThrow('boom');
      const recovered = await cacheService.getOrSet('recover:key', async () => ({ ok: true }));
      expect(recovered).toEqual({ ok: true });
    });

    test('redisCache.getOrSet coalesces concurrent misses', async () => {
      await redisCache.del('rc:stampede');
      let count = 0;
      const batch = await Promise.all(
        Array.from({ length: 8 }, () =>
          redisCache.getOrSet('rc:stampede', async () => {
            count += 1;
            await new Promise((r) => setTimeout(r, 20));
            return { cached: true };
          }, { ttlSeconds: 20, jitterSeconds: 0 })
        )
      );
      expect(count).toBe(1);
      batch.forEach((v) => expect(v).toEqual({ cached: true }));
    });
  });

  describe('Section 9: Concurrent queue allocation & doctor/patient shared queue', () => {
    test('simultaneous allocateQueueSpot requests never receive duplicate queue numbers and detect double booking', async () => {
      const clinic = await Clinic.create({ name: 'Care Clinic', address: 'Main St', city: 'Bankura', phone: '9999999999', isActive: true });
      const doctor = await Doctor.create({
        name: 'Dr. Queue',
        email: 'qdoc@example.com',
        phone: '9876543210',
        specialization: 'General',
        clinicId: clinic._id,
        consultationFee: 300,
        approvalStatus: 'approved',
        isActive: true,
      });

      const dateStr = '2027-05-20';
      const allocations = await Promise.all(
        Array.from({ length: 8 }, () => allocateQueueSpot(doctor, dateStr, 'in_person'))
      );
      const numbers = allocations.map((a) => a.queueNumber);
      expect(new Set(numbers).size).toBe(8);
      expect(numbers.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

      const patient = await User.create({ name: 'Pat One', email: 'p1@example.com', password: 'hashedpassword123', role: 'patient' });
      // Simulate doctor creating first slot at 10:00, patient requesting next slot conflicts at 10:00
      const doctorSpot = await allocateQueueSpot(doctor, '2027-05-21', 'in_person', '10:00', null, { requireAvailableTime: true });
      await Appointment.create({
        userId: patient._id,
        doctorId: doctor._id,
        clinicId: clinic._id,
        date: new Date(2027, 4, 21),
        time: doctorSpot.assignedTime,
        queueNumber: doctorSpot.queueNumber,
        tokenNumber: doctorSpot.tokenNumber,
        consultationType: 'in_person',
        status: 'confirmed',
      });

      const conflictCheck = await allocateQueueSpot(doctor, '2027-05-21', 'in_person', '10:00', null, { requireAvailableTime: true });
      expect(conflictCheck.timeConflict).toBe(true);

      const nextPatientSpot = await allocateQueueSpot(doctor, '2027-05-21', 'in_person', '10:30', null, { requireAvailableTime: true });
      expect(nextPatientSpot.timeConflict).toBe(false);
      expect(nextPatientSpot.queueNumber).toBe(doctorSpot.queueNumber + 1);
    });
  });

  describe('Section 10: Portal RBAC & atomic wallet debit', () => {
    let app;
    let server;

    beforeAll((done) => {
      app = express();
      app.use(express.json());
      app.use('/api/doctors', doctorRoutes);
      app.use('/api/doctor-control', doctorControlRoutes);
      app.use('/api/receptionists', receptionistRoutes);
      app.use('/api/clinics', clinicRoutes);
      app.use('/api/wallet', walletRoutes);
      server = app.listen(0, '127.0.0.1', done);
    });

    afterAll((done) => {
      server.close(done);
    });

    test('blocks unauthorized cross-portal mutations & patient PII leaks while allowing authorized roles', async () => {
      const clinic = await Clinic.create({ name: 'Sec Clinic', address: 'Rd', city: 'Kolkata', phone: '9999988888', isActive: true });
      const doctor = await Doctor.create({
        name: 'Dr. Owner',
        email: 'owner@example.com',
        phone: '9876500001',
        specialization: 'Cardiology',
        clinicId: clinic._id,
        consultationFee: 500,
        approvalStatus: 'approved',
        isActive: true,
      });
      const patient = await User.create({ name: 'Patient A', email: 'pa@example.com', password: 'hashedpassword123', role: 'patient', walletBalance: 100 });
      const admin = await User.create({ name: 'Admin A', email: 'adm@example.com', password: 'hashedpassword123', role: 'admin' });

      const patSession = await sessions.createSession({ userId: patient._id, role: 'patient' }, new Date());
      const docSession = await sessions.createSession({ userId: doctor._id, doctorId: doctor._id, role: 'doctor', clinicId: clinic._id }, new Date());
      const admSession = await sessions.createSession({ userId: admin._id, role: 'admin' }, new Date());

      const patHeader = { Authorization: `Bearer ${patSession.token}` };
      const docHeader = { Authorization: `Bearer ${docSession.token}` };
      const admHeader = { Authorization: `Bearer ${admSession.token}` };

      // 1. Unauthenticated access blocked on patients PII, staff status update, and clinic mutations
      expect((await httpRequest(server, 'GET', `/api/doctors/${doctor._id}/patients`)).status).toBe(401);
      expect((await httpRequest(server, 'PUT', `/api/receptionists/appointments/${new mongoose.Types.ObjectId()}/status`, { body: { status: 'completed' } })).status).toBe(401);
      expect((await httpRequest(server, 'POST', '/api/clinics', { body: { name: 'Rogue', city: 'X', address: 'Y', phone: '123' } })).status).toBe(401);

      // 2. Patient blocked from mutating doctor schedule/controls/presence, reading doctor patients, or managing clinics
      expect((await httpRequest(server, 'PUT', `/api/doctors/${doctor._id}/schedule`, { headers: patHeader, body: { consultationDuration: 15 } })).status).toBe(403);
      expect((await httpRequest(server, 'POST', `/api/doctors/${doctor._id}/heartbeat`, { headers: patHeader })).status).toBe(403);
      expect((await httpRequest(server, 'POST', `/api/doctor-control/pause-online/${doctor._id}`, { headers: patHeader, body: { paused: true } })).status).toBe(403);
      expect((await httpRequest(server, 'GET', `/api/doctors/${doctor._id}/patients`, { headers: patHeader })).status).toBe(403);
      expect((await httpRequest(server, 'POST', '/api/clinics', { headers: patHeader, body: { name: 'Rogue', city: 'X', address: 'Y', phone: '123' } })).status).toBe(403);

      // 3. Owning doctor succeeds on their own schedule/presence/patients; admin succeeds on clinic creation
      expect((await httpRequest(server, 'POST', `/api/doctors/${doctor._id}/heartbeat`, { headers: docHeader })).status).toBe(200);
      expect((await httpRequest(server, 'GET', `/api/doctors/${doctor._id}/patients`, { headers: docHeader })).status).toBe(200);
      expect((await httpRequest(server, 'POST', '/api/clinics', { headers: admHeader, body: { name: 'Legit Clinic', city: 'Durgapur', address: 'Main Rd', phone: '9876543211' } })).status).toBe(201);

      // 4. Atomic wallet pay: two concurrent ₹80 debits against ₹100 balance cannot double-spend
      const [pay1, pay2] = await Promise.all([
        httpRequest(server, 'POST', '/api/wallet/pay', { headers: patHeader, body: { amount: 80 } }),
        httpRequest(server, 'POST', '/api/wallet/pay', { headers: patHeader, body: { amount: 80 } }),
      ]);
      const statuses = [pay1.status, pay2.status].sort();
      expect(statuses).toEqual([200, 400]);
      const freshPatient = await User.findById(patient._id).lean();
      expect(freshPatient.walletBalance).toBe(20);
    });
  });
});
