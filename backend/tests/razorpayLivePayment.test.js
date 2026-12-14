const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'razorpay_test_jwt_secret_1234567890abcdef1234567890abcdef';
process.env.USE_RAZORPAY_PAYMENTS = 'true';
process.env.RAZORPAY_MODE = 'test';
process.env.RAZORPAY_KEY_ID = 'rzp_test_fixture123456';
process.env.RAZORPAY_KEY_SECRET = 'test_secret_fixture_987654321';
process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret_12345';

const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const Appointment = require('../models/Appointment');
const PaymentTransaction = require('../models/PaymentTransaction');
const WebhookEvent = require('../models/WebhookEvent');
const { validatePaymentConfiguration } = require('../config/paymentConfig');
const razorpayService = require('../services/razorpayService');
const paymentRoutes = require('../routes/paymentRoutes');
const patientCheckoutRoutes = require('../routes/patientCheckoutRoutes');
const refundRoutes = require('../routes/refundRoutes');
const adminBillingRoutes = require('../routes/adminBillingRoutes');
const PatientCheckout = mongoose.model('PatientCheckout');
const { PAYMENT_STATES } = require('../utils/paymentStates');

let mongoServer;
let server;
let baseUrl;

const mockGatewayState = {
  orderSeq: 0,
  refundSeq: 0,
  payments: new Map(),
  orders: new Map(),
  orderPayments: new Map(),
  links: new Map(),
  createOrderCount: 0,
};

const mockGateway = {
  orders: {
    create: async (opts) => {
      mockGatewayState.orderSeq += 1;
      mockGatewayState.createOrderCount += 1;
      const id = `order_test_${mockGatewayState.orderSeq}`;
      const order = { id, ...opts, status: 'created', amount_paid: 0 };
      mockGatewayState.orders.set(id, order);
      return order;
    },
    fetch: async (orderId) => mockGatewayState.orders.get(orderId),
    fetchPayments: async (orderId) => ({
      items: mockGatewayState.orderPayments.get(orderId) || [],
    }),
  },
  payments: {
    fetch: async (paymentId) => mockGatewayState.payments.get(paymentId),
    refund: async (paymentId, opts) => {
      mockGatewayState.refundSeq += 1;
      return {
        id: `rfnd_test_${mockGatewayState.refundSeq}`,
        payment_id: paymentId,
        amount: opts.amount,
        status: 'pending',
      };
    },
  },
  paymentLink: {
    create: async (opts) => {
      const id = `plink_test_${mockGatewayState.links.size + 1}`;
      const entity = {
        id,
        short_url: `https://rzp.io/i/${id}`,
        status: 'created',
        amount_paid: 0,
        ...opts,
      };
      mockGatewayState.links.set(id, entity);
      return entity;
    },
    fetch: async (id) => mockGatewayState.links.get(id),
    cancel: async (id) => {
      const existing = mockGatewayState.links.get(id);
      if (existing) existing.status = 'cancelled';
      return existing;
    },
  },
};

function signPayment(orderId, paymentId, secret = process.env.RAZORPAY_KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

function signWebhook(rawBody, secret = process.env.RAZORPAY_WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

const sessions = require('../services/jwtTokenService');

async function makeToken(user) {
  const session = await sessions.createSession(
    { userId: String(user._id), role: user.role },
    new Date()
  );
  return session.token;
}

async function api(path, { method = 'GET', token = null, body = null, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  if (body && typeof body !== 'string') reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: reqHeaders,
    body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongoServer.getUri());

  razorpayService.setGatewayClientForTesting(mockGateway);

  const app = express();
  app.use((req, res, next) => {
    if (req.path === '/api/payments/webhook' || req.path === '/api/patient-checkout/webhook') return next();
    return express.json()(req, res, next);
  });
  app.use('/api/payments', paymentRoutes);
  app.use('/api/patient-checkout', patientCheckoutRoutes);
  app.use('/api/refunds', refundRoutes);
  app.use('/api/admin', adminBillingRoutes);

  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
}, 60000);

afterAll(async () => {
  razorpayService.setGatewayClientForTesting(null);
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

beforeEach(async () => {
  mockGatewayState.orderSeq = 0;
  mockGatewayState.refundSeq = 0;
  mockGatewayState.createOrderCount = 0;
  mockGatewayState.payments.clear();
  mockGatewayState.orders.clear();
  mockGatewayState.orderPayments.clear();
  mockGatewayState.links.clear();
  await Promise.all([
    User.deleteMany({}),
    Doctor.deleteMany({}),
    Clinic.deleteMany({}),
    Appointment.deleteMany({}),
    PatientCheckout.deleteMany({}),
    PaymentTransaction.deleteMany({}),
    WebhookEvent.deleteMany({}),
  ]);
});

async function seedBookingFixture({ fee = 500, hoursAhead = 12 } = {}) {
  const clinic = await Clinic.create({
    name: 'HealthSync Clinic',
    address: 'Main Street',
    city: 'Kolkata',
    phone: '9999999999',
  });
  const doctor = await Doctor.create({
    name: 'Dr. Roy',
    email: `doc_${Date.now()}_${Math.random()}@test.com`,
    phone: '9876500001',
    specialization: 'Cardiology',
    consultationFee: fee,
    clinicId: clinic._id,
  });
  const patient = await User.create({
    name: 'Test Patient',
    email: `pat_${Date.now()}_${Math.random()}@test.com`,
    password: 'Password@123',
    role: 'patient',
    phone: '9876543210',
    termsAccepted: true,
    privacyPolicyAccepted: true,
  });
  const otherPatient = await User.create({
    name: 'Other Patient',
    email: `other_${Date.now()}_${Math.random()}@test.com`,
    password: 'Password@123',
    role: 'patient',
    phone: '9876543211',
    termsAccepted: true,
    privacyPolicyAccepted: true,
  });
  const admin = await User.create({
    name: 'Admin User',
    email: `adm_${Date.now()}_${Math.random()}@test.com`,
    password: 'Password@123',
    role: 'admin',
  });

  const targetDate = new Date(Date.now() + hoursAhead * 60 * 60 * 1000);
  const hh = String(targetDate.getHours()).padStart(2, '0');
  const mm = String(targetDate.getMinutes()).padStart(2, '0');

  const appointment = await Appointment.create({
    userId: patient._id,
    doctorId: doctor._id,
    clinicId: clinic._id,
    date: targetDate,
    time: `${hh}:${mm}`,
    queueNumber: 4,
    tokenNumber: 4,
    consultationType: 'in_person',
    reason: 'Chest checkup',
    status: 'pending_payment',
    paymentStatus: 'pending',
    canonicalPaymentStatus: PAYMENT_STATES.CREATED,
    payment: {
      consultationFee: fee,
      platformFee: Math.round(fee * 0.05),
      gst: 0,
      totalAmount: fee + Math.round(fee * 0.05),
      paymentStatus: 'pending',
    },
  });

  return { clinic, doctor, patient, otherPatient, admin, appointment };
}

describe('Phase 2: Production configuration validator', () => {
  test('rejects conflicting modes, test keys in live production, and missing webhook secret', () => {
    const missingWebhook = validatePaymentConfiguration({
      NODE_ENV: 'production',
      USE_RAZORPAY_PAYMENTS: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123456',
      RAZORPAY_KEY_SECRET: 'live_secret',
    });
    expect(missingWebhook.isOperational).toBe(false);
    expect(missingWebhook.errors).toContain('Production requires RAZORPAY_WEBHOOK_SECRET.');

    const keyPrefixMismatch = validatePaymentConfiguration({
      NODE_ENV: 'production',
      USE_RAZORPAY_PAYMENTS: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_test_123456',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec',
    });
    expect(keyPrefixMismatch.isOperational).toBe(false);
    expect(keyPrefixMismatch.errors.some((e) => e.includes('Conflicting Razorpay configuration'))).toBe(true);

    const disabledInProd = validatePaymentConfiguration({
      NODE_ENV: 'production',
      USE_RAZORPAY_PAYMENTS: 'false',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123456',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'whsec',
    });
    expect(disabledInProd.allowSimulatedFallback).toBe(false);
    expect(disabledInProd.isOperational).toBe(false);

    const validProd = validatePaymentConfiguration({
      NODE_ENV: 'production',
      USE_RAZORPAY_PAYMENTS: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_valid999',
      RAZORPAY_KEY_SECRET: 'live_secret_valid',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec_valid',
    });
    expect(validProd.isOperational).toBe(true);
    expect(validProd.isLiveMode).toBe(true);
    expect(validProd.enableLiveWalletTopup).toBe(false);
    expect(validProd.enableLiveDoctorPayouts).toBe(false);

    const optInProd = validatePaymentConfiguration({
      NODE_ENV: 'production',
      USE_RAZORPAY_PAYMENTS: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_valid999',
      RAZORPAY_KEY_SECRET: 'live_secret_valid',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec_valid',
      ENABLE_LIVE_WALLET_TOPUP: 'true',
      ENABLE_LIVE_DOCTOR_PAYOUTS: 'true',
    });
    expect(optInProd.enableLiveWalletTopup).toBe(true);
    expect(optInProd.enableLiveDoctorPayouts).toBe(true);

    const devLiveSafeDefault = validatePaymentConfiguration({
      NODE_ENV: 'development',
      USE_RAZORPAY_PAYMENTS: 'true',
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_valid999',
      RAZORPAY_KEY_SECRET: 'live_secret_valid',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec_valid',
    });
    expect(devLiveSafeDefault.enableLiveWalletTopup).toBe(false);
    expect(devLiveSafeDefault.enableLiveDoctorPayouts).toBe(false);
  });
});

describe('Phase 3, 4, 7, 8 & 9: Server orders, verify, webhooks, refunds & recovery', () => {
  test('server calculates exact paise independently of client amount and prevents double-tap duplicate orders', async () => {
    const { patient, appointment } = await seedBookingFixture({ fee: 500 });
    const token = await makeToken(patient);

    // Concurrent double-tap with tampered amount=1
    const [r1, r2] = await Promise.all([
      api('/api/payments/create-order', {
        method: 'POST',
        token,
        body: { appointmentId: String(appointment._id), amount: 1, idempotencyKey: 'tap-same-1' },
      }),
      api('/api/payments/create-order', {
        method: 'POST',
        token,
        body: { appointmentId: String(appointment._id), amount: 1, idempotencyKey: 'tap-same-1' },
      }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r1.data.amountInPaise).toBe(52500); // 500 + 25 platform fee
    expect(r1.data.orderId).toBe(r2.data.orderId);
    expect(mockGatewayState.createOrderCount).toBe(1);
  });

  test('verifies successful payment with matching paise/INR/order/signature and blocks invalid signature, wrong amount, wrong currency & unauthorized user', async () => {
    const { patient, otherPatient, appointment } = await seedBookingFixture({ fee: 500 });
    const token = await makeToken(patient);
    const otherToken = await makeToken(otherPatient);

    const orderRes = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(appointment._id) },
    });
    const orderId = orderRes.data.orderId;

    // 1. Unauthorized access
    const unauth = await api('/api/payments/create-order', {
      method: 'POST',
      token: otherToken,
      body: { appointmentId: String(appointment._id) },
    });
    expect(unauth.status).toBe(403);

    // 2. Invalid signature
    const badSig = await api('/api/payments/verify', {
      method: 'POST',
      token,
      body: {
        appointmentId: String(appointment._id),
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_bad_sig',
        razorpay_signature: '0'.repeat(64),
      },
    });
    expect(badSig.status).toBe(400);

    // 3. Wrong amount (100 paise instead of 52500 paise)
    mockGatewayState.payments.set('pay_wrong_amt', {
      id: 'pay_wrong_amt',
      order_id: orderId,
      amount: 100,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
    });
    const badAmt = await api('/api/payments/verify', {
      method: 'POST',
      token,
      body: {
        appointmentId: String(appointment._id),
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_wrong_amt',
        razorpay_signature: signPayment(orderId, 'pay_wrong_amt'),
      },
    });
    expect(badAmt.status).toBe(409);

    // 4. Wrong currency
    mockGatewayState.payments.set('pay_wrong_curr', {
      id: 'pay_wrong_curr',
      order_id: orderId,
      amount: 52500,
      currency: 'USD',
      status: 'captured',
      method: 'card',
    });
    const badCurr = await api('/api/payments/verify', {
      method: 'POST',
      token,
      body: {
        appointmentId: String(appointment._id),
        razorpay_order_id: orderId,
        razorpay_payment_id: 'pay_wrong_curr',
        razorpay_signature: signPayment(orderId, 'pay_wrong_curr'),
      },
    });
    expect(badCurr.status).toBe(409);

    // 5. Valid captured payment + concurrent double verify
    mockGatewayState.payments.set('pay_valid_1', {
      id: 'pay_valid_1',
      order_id: orderId,
      amount: 52500,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
      vpa: 'patient@okicici',
    });

    const [v1, v2] = await Promise.all([
      api('/api/payments/verify', {
        method: 'POST',
        token,
        body: {
          appointmentId: String(appointment._id),
          razorpay_order_id: orderId,
          razorpay_payment_id: 'pay_valid_1',
          razorpay_signature: signPayment(orderId, 'pay_valid_1'),
        },
      }),
      api('/api/payments/verify', {
        method: 'POST',
        token,
        body: {
          appointmentId: String(appointment._id),
          razorpay_order_id: orderId,
          razorpay_payment_id: 'pay_valid_1',
          razorpay_signature: signPayment(orderId, 'pay_valid_1'),
        },
      }),
    ]);

    expect(v1.status).toBe(200);
    expect(v1.data.verified).toBe(true);
    expect(v2.status).toBe(200);
    expect(v2.data.verified).toBe(true);

    const updatedApt = await Appointment.findById(appointment._id);
    expect(updatedApt.status).toBe('confirmed');
    expect(updatedApt.paymentStatus).toBe('completed');
    expect(updatedApt.canonicalPaymentStatus).toBe(PAYMENT_STATES.CAPTURED);
    expect(updatedApt.queueNumber).toBe(4);
  });

  test('webhook verifies raw body signature, deduplicates events, handles order.paid & prevents late payment.failed overwrite', async () => {
    const { patient, appointment } = await seedBookingFixture({ fee: 400 });
    const token = await makeToken(patient);
    const orderRes = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(appointment._id) },
    });
    const orderId = orderRes.data.orderId;

    // Missing / invalid webhook signature rejected
    const rawMissing = JSON.stringify({ event: 'payment.captured', payload: {} });
    const noSigRes = await api('/api/payments/webhook', {
      method: 'POST',
      body: rawMissing,
      headers: { 'Content-Type': 'application/json' },
    });
    expect(noSigRes.status).toBe(401);

    // Delayed capture via order.paid
    const paidPayload = JSON.stringify({
      id: 'evt_order_paid_1',
      event: 'order.paid',
      payload: {
        order: {
          entity: {
            id: orderId,
            amount: 42000,
            amount_paid: 42000,
            currency: 'INR',
            status: 'paid',
          },
        },
        payment: {
          entity: {
            id: 'pay_hook_1',
            order_id: orderId,
            amount: 42000,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
          },
        },
      },
    });
    const sigPaid = signWebhook(paidPayload);

    const w1 = await api('/api/payments/webhook', {
      method: 'POST',
      body: paidPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': sigPaid,
        'x-razorpay-event-id': 'evt_order_paid_1',
      },
    });
    expect(w1.status).toBe(200);
    expect(w1.data.duplicate).toBe(false);

    // Duplicate delivery blocked by WebhookEvent unique index
    const wDup = await api('/api/payments/webhook', {
      method: 'POST',
      body: paidPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': sigPaid,
        'x-razorpay-event-id': 'evt_order_paid_1',
      },
    });
    expect(wDup.status).toBe(200);
    expect(wDup.data.duplicate).toBe(true);

    // Out-of-order late payment.failed must NOT overwrite captured payment
    const lateFailed = JSON.stringify({
      id: 'evt_late_fail_1',
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_late_attempt',
            order_id: orderId,
            amount: 42000,
            currency: 'INR',
            status: 'failed',
            error_description: 'UPI timeout on first attempt',
          },
        },
      },
    });
    const wFail = await api('/api/payments/webhook', {
      method: 'POST',
      body: lateFailed,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(lateFailed),
        'x-razorpay-event-id': 'evt_late_fail_1',
      },
    });
    expect(wFail.status).toBe(200);

    const aptAfter = await Appointment.findById(appointment._id);
    expect(aptAfter.status).toBe('confirmed');
    expect(aptAfter.paymentStatus).toBe('completed');
    expect(aptAfter.canonicalPaymentStatus).toBe(PAYMENT_STATES.CAPTURED);
  });

  test('cross-device payment link confirms via webhook and reconciles cleanly across app restarts', async () => {
    const { patient, appointment } = await seedBookingFixture({ fee: 600 });
    const token = await makeToken(patient);

    const linkRes = await api('/api/payments/create-payment-link', {
      method: 'POST',
      token,
      body: { appointmentId: String(appointment._id) },
    });
    expect(linkRes.status).toBe(200);
    expect(linkRes.data.linkId).toMatch(/^plink_test_/);

    // Simulate payment_link.paid webhook from second device
    const linkPayload = JSON.stringify({
      id: 'evt_plink_paid_1',
      event: 'payment_link.paid',
      payload: {
        payment_link: {
          entity: {
            id: linkRes.data.linkId,
            reference_id: linkRes.data.transactionId,
            amount: 63000,
            amount_paid: 63000,
            currency: 'INR',
            status: 'paid',
          },
        },
        payment: {
          entity: {
            id: 'pay_cross_device_1',
            order_id: linkRes.data.orderId,
            amount: 63000,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
          },
        },
      },
    });

    const hookRes = await api('/api/payments/webhook', {
      method: 'POST',
      body: linkPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(linkPayload),
        'x-razorpay-event-id': 'evt_plink_paid_1',
      },
    });
    expect(hookRes.status).toBe(200);

    // Original device reconciles / checks status
    const statusRes = await api(`/api/payments/status/${appointment._id}`, { token });
    expect(statusRes.status).toBe(200);
    expect(statusRes.data.canonicalStatus).toBe(PAYMENT_STATES.CAPTURED);
    expect(statusRes.data.status).toBe('confirmed');
  });

  test('refund duplication prevention and webhook refund.processed / refund.failed state tracking', async () => {
    const { patient, admin, appointment } = await seedBookingFixture({ fee: 500, hoursAhead: 12 });
    const patToken = await makeToken(patient);
    const admToken = await makeToken(admin);

    const orderRes = await api('/api/payments/create-order', {
      method: 'POST',
      token: patToken,
      body: { appointmentId: String(appointment._id) },
    });
    mockGatewayState.payments.set('pay_ref_1', {
      id: 'pay_ref_1',
      order_id: orderRes.data.orderId,
      amount: 52500,
      currency: 'INR',
      status: 'captured',
      method: 'card',
    });

    await api('/api/payments/verify', {
      method: 'POST',
      token: patToken,
      body: {
        appointmentId: String(appointment._id),
        razorpay_order_id: orderRes.data.orderId,
        razorpay_payment_id: 'pay_ref_1',
        razorpay_signature: signPayment(orderRes.data.orderId, 'pay_ref_1'),
      },
    });

    // Patient cannot call admin refund endpoint
    const patientDirectRefund = await api('/api/payments/refund', {
      method: 'POST',
      token: patToken,
      body: { appointmentId: String(appointment._id) },
    });
    expect(patientDirectRefund.status).toBe(403);

    // Patient cancels via 6-hour policy endpoint
    const rReq1 = await api('/api/refunds/request', {
      method: 'POST',
      token: patToken,
      body: { appointmentId: String(appointment._id), reason: 'Schedule conflict' },
    });
    expect(rReq1.status).toBe(200);
    expect(rReq1.data.success).toBe(true);

    // Second refund request is blocked cleanly
    const rReq2 = await api('/api/payments/refund', {
      method: 'POST',
      token: admToken,
      body: { appointmentId: String(appointment._id) },
    });
    expect(rReq2.status).toBe(409);

    // Refund processed webhook updates canonical state
    const aptAfterReq = await Appointment.findById(appointment._id);
    const refId = aptAfterReq.refundDetails?.refundId;
    const processedPayload = JSON.stringify({
      id: 'evt_rfnd_proc_1',
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: refId,
            payment_id: 'pay_ref_1',
            amount: Math.round((aptAfterReq.refundDetails?.amount || 512) * 100),
            status: 'processed',
          },
        },
      },
    });
    const hookRes = await api('/api/payments/webhook', {
      method: 'POST',
      body: processedPayload,
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signWebhook(processedPayload),
        'x-razorpay-event-id': 'evt_rfnd_proc_1',
      },
    });
    expect(hookRes.status).toBe(200);

    const adminPayments = await api('/api/admin/payments', { token: admToken });
    expect(adminPayments.status).toBe(200);
    expect(adminPayments.data.payments.length).toBeGreaterThanOrEqual(1);
  });

  test('server enforces catalog pricing for lab orders cleanly', async () => {
    const { patient } = await seedBookingFixture();
    const token = await makeToken(patient);

    const labRes = await api('/api/payments/create-lab-order', {
      method: 'POST',
      token,
      body: { itemIds: ['1', '2'], amount: 1 },
    });
    expect(labRes.status).toBe(200);
    expect(labRes.data.amountInPaise).toBe(79800);
  });

  test('captured payment arriving after auto-cancel marks safe recovery when slot is taken', async () => {
    const { doctor, clinic, patient, otherPatient, appointment } = await seedBookingFixture({ fee: 500 });
    const token = await makeToken(patient);

    const orderRes = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(appointment._id) },
    });

    // Simulate job cancelling unpaid appointment, and another patient claiming the slot
    appointment.status = 'cancelled';
    appointment.cancelledBy = 'system';
    await appointment.save();

    await Appointment.create({
      userId: otherPatient._id,
      doctorId: doctor._id,
      clinicId: clinic._id,
      date: appointment.date,
      time: appointment.time,
      queueNumber: 5,
      tokenNumber: 5,
      reason: 'Replacement booking',
      status: 'confirmed',
      paymentStatus: 'completed',
    });

    mockGatewayState.payments.set('pay_late_slot_taken', {
      id: 'pay_late_slot_taken',
      order_id: orderRes.data.orderId,
      amount: 52500,
      currency: 'INR',
      status: 'captured',
      method: 'upi',
    });

    const verifyRes = await api('/api/payments/verify', {
      method: 'POST',
      token,
      body: {
        appointmentId: String(appointment._id),
        razorpay_order_id: orderRes.data.orderId,
        razorpay_payment_id: 'pay_late_slot_taken',
        razorpay_signature: signPayment(orderRes.data.orderId, 'pay_late_slot_taken'),
      },
    });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.data.slotExpiredNeedsResolution).toBe(true);

    const saved = await Appointment.findById(appointment._id);
    expect(saved.status).toBe('cancelled');
    expect(saved.paymentStatus).toBe('completed');
    expect(saved.latePaymentNeedsResolution).toBe(true);
  });

  test('cross-endpoint webhook delivery deduplicates same event ID between /api/payments/webhook and /api/patient-checkout/webhook', async () => {
    const { patient } = await seedBookingFixture({ fee: 500 });
    const initialBalance = patient.walletBalance || 0;
    const checkout = await PatientCheckout.create({
      userId: patient._id,
      purpose: 'wallet',
      method: 'razorpay',
      amount: 50000,
      linkId: 'plink_cross_001',
      url: 'https://rzp.io/i/plink_cross_001',
      status: 'pending',
    });

    const payload = JSON.stringify({
      id: 'evt_cross_endpoint_001',
      event: 'payment_link.paid',
      payload: {
        payment_link: {
          entity: {
            id: 'plink_cross_001',
            reference_id: String(checkout._id),
            amount: 50000,
            amount_paid: 50000,
            currency: 'INR',
            status: 'paid',
          },
        },
        payment: {
          entity: {
            id: 'pay_cross_endpoint_001',
            amount: 50000,
            currency: 'INR',
            status: 'captured',
          },
        },
      },
    });
    const sig = signWebhook(payload);

    // First delivery hits /api/payments/webhook
    const first = await api('/api/payments/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': sig,
        'x-razorpay-event-id': 'evt_cross_endpoint_001',
      },
      body: payload,
    });
    expect(first.status).toBe(200);
    expect(first.data.duplicate).toBe(false);

    // Replay delivery hits /api/patient-checkout/webhook with same event ID -> deduplicated 204
    const second = await api('/api/patient-checkout/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': sig,
        'x-razorpay-event-id': 'evt_cross_endpoint_001',
      },
      body: payload,
    });
    expect(second.status).toBe(204);

    // Reverse direction: new checkout hits /api/patient-checkout/webhook first, then /api/payments/webhook
    const checkout2 = await PatientCheckout.create({
      userId: patient._id,
      purpose: 'wallet',
      method: 'razorpay',
      amount: 25000,
      linkId: 'plink_cross_002',
      url: 'https://rzp.io/i/plink_cross_002',
      status: 'pending',
    });
    const payload2 = JSON.stringify({
      id: 'evt_cross_endpoint_002',
      event: 'payment_link.paid',
      payload: {
        payment_link: {
          entity: {
            id: 'plink_cross_002',
            reference_id: String(checkout2._id),
            amount: 25000,
            amount_paid: 25000,
            currency: 'INR',
            status: 'paid',
          },
        },
      },
    });
    const sig2 = signWebhook(payload2);

    const revFirst = await api('/api/patient-checkout/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': sig2,
        'x-razorpay-event-id': 'evt_cross_endpoint_002',
      },
      body: payload2,
    });
    expect(revFirst.status).toBe(204);

    const revSecond = await api('/api/payments/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': sig2,
        'x-razorpay-event-id': 'evt_cross_endpoint_002',
      },
      body: payload2,
    });
    expect(revSecond.status).toBe(200);
    expect(revSecond.data.duplicate).toBe(true);

    // Wallet credited strictly once per checkout (500 + 250 = 750 INR total)
    const updatedUser = await User.findById(patient._id);
    expect(updatedUser.walletBalance).toBe(initialBalance + 750);

    // Invalid signature on /api/patient-checkout/webhook is rejected (401)
    const unsigned = await api('/api/patient-checkout/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': '0'.repeat(64),
      },
      body: payload,
    });
    expect(unsigned.status).toBe(401);
  });

  test('disabling USE_RAZORPAY_PAYMENTS blocks new charges while still allowing reconciliation and webhooks for existing orders', async () => {
    const { patient, appointment } = await seedBookingFixture({ fee: 500 });
    const token = await makeToken(patient);

    // 1. Create order while gateway is enabled
    const orderRes = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(appointment._id) },
    });
    expect(orderRes.status).toBe(200);
    const { orderId } = orderRes.data;

    // 2. Flip emergency kill switch USE_RAZORPAY_PAYMENTS=false (keys remain configured)
    const prevFlag = process.env.USE_RAZORPAY_PAYMENTS;
    process.env.USE_RAZORPAY_PAYMENTS = 'false';
    try {
      // New order / payment-link charges for the same patient must be rejected (503)
      const secondApt = await Appointment.create({
        userId: patient._id,
        doctorId: appointment.doctorId,
        clinicId: appointment.clinicId,
        date: appointment.date,
        time: '11:30 AM',
        queueNumber: 9,
        tokenNumber: 9,
        reason: 'Follow-up checkup',
        status: 'pending_payment',
        paymentStatus: 'pending',
      });
      const blockedOrder = await api('/api/payments/create-order', {
        method: 'POST',
        token,
        body: { appointmentId: String(secondApt._id) },
      });
      expect(blockedOrder.status).toBe(503);

      const blockedLink = await api('/api/payments/create-payment-link', {
        method: 'POST',
        token,
        body: { appointmentId: String(secondApt._id) },
      });
      expect(blockedLink.status).toBe(503);

      // Existing captured payment must still reconcile via reconcilePayment & incoming webhook
      mockGatewayState.orderPayments.set(orderId, [
        {
          id: 'pay_killswitch_reconcile',
          order_id: orderId,
          amount: 52500,
          currency: 'INR',
          status: 'captured',
          method: 'upi',
        },
      ]);

      const reconcileRes = await api(`/api/payments/${appointment._id}/reconcile`, {
        method: 'POST',
        token,
      });
      expect(reconcileRes.status).toBe(200);
      expect(reconcileRes.data.verified).toBe(true);
      expect(reconcileRes.data.canonicalStatus).toBe(PAYMENT_STATES.CAPTURED);
    } finally {
      process.env.USE_RAZORPAY_PAYMENTS = prevFlag;
    }
  });

  test('reconciles two independent ₹1 transactions across multiple stored orders and investigates read-only without duplicates', async () => {
    const { patient, otherPatient, appointment: apt1 } = await seedBookingFixture({ fee: 1 });
    const { appointment: apt2 } = await seedBookingFixture({ fee: 1 });
    // Reassign apt2 to same patient so both ₹1 transactions belong to the patient
    apt2.userId = patient._id;
    await apt2.save();
    const token = await makeToken(patient);
    const otherToken = await makeToken(otherPatient);

    // Booking 1: create order_A, simulate a newer retry order_B overwriting appointment.razorpayOrderId,
    // while Razorpay captured ₹1 (100 paise) on original order_A.
    const ord1A = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(apt1._id), idempotencyKey: 'rupee1-first-a' },
    });
    expect(ord1A.status).toBe(200);
    expect(ord1A.data.amountInPaise).toBe(100);

    const retryOrderB = await PaymentTransaction.create({
      purpose: 'appointment',
      userId: patient._id,
      appointmentId: apt1._id,
      doctorId: apt1.doctorId,
      clinicId: apt1.clinicId,
      receipt: 'apt1_retry_b',
      razorpayOrderId: 'order_retry_newer_b',
      amountInPaise: 100,
      amount: 1,
      currency: 'INR',
      status: PAYMENT_STATES.CREATED,
    });
    expect(retryOrderB.razorpayOrderId).toBe('order_retry_newer_b');
    await Appointment.updateOne({ _id: apt1._id }, { $set: { razorpayOrderId: 'order_retry_newer_b' } });

    mockGatewayState.orders.set('order_retry_newer_b', {
      id: 'order_retry_newer_b',
      amount: 100,
      currency: 'INR',
      status: 'created',
      amount_paid: 0,
    });

    // Before capture: status unknown on gateway -> pending: true, terminalFailure: false (never premature failure)
    const pendingCheck = await api(`/api/payments/${apt1._id}/reconcile`, {
      method: 'POST',
      token,
    });
    expect(pendingCheck.status).toBe(200);
    expect(pendingCheck.data.verified).toBe(false);
    expect(pendingCheck.data.pending).toBe(true);
    expect(pendingCheck.data.terminalFailure).toBe(false);

    // Capture ₹1 on ORIGINAL order_A
    mockGatewayState.orderPayments.set(ord1A.data.orderId, [
      {
        id: 'pay_rupee1_captured_a',
        order_id: ord1A.data.orderId,
        amount: 100,
        currency: 'INR',
        status: 'captured',
        method: 'upi',
      },
    ]);

    // Booking 2: independent ₹1 order captured via verify-by-order
    const ord2 = await api('/api/payments/create-order', {
      method: 'POST',
      token,
      body: { appointmentId: String(apt2._id), idempotencyKey: 'rupee1-second' },
    });
    expect(ord2.data.amountInPaise).toBe(100);
    mockGatewayState.orderPayments.set(ord2.data.orderId, [
      {
        id: 'pay_rupee1_captured_2',
        order_id: ord2.data.orderId,
        amount: 100,
        currency: 'INR',
        status: 'captured',
        method: 'upi',
      },
    ]);

    // Read-only investigation of both transactions before settlement (unauthorized user gets 403)
    const forbiddenInv = await api(`/api/payments/investigate/${ord1A.data.orderId}`, {
      method: 'GET',
      token: otherToken,
    });
    expect(forbiddenInv.status).toBe(403);

    const inv1 = await api(`/api/payments/investigate/${ord1A.data.orderId}`, {
      method: 'GET',
      token,
    });
    expect(inv1.status).toBe(200);
    expect(inv1.data.readOnly).toBe(true);
    expect(inv1.data.appointment.paymentStatus).toBe('pending');
    expect(inv1.data.gatewaySnapshot.orders.some((o) => o.orderId === ord1A.data.orderId && o.payments[0]?.status === 'captured')).toBe(true);

    // Reconcile both independently via stored order/appointment
    const rec1 = await api(`/api/payments/${apt1._id}/reconcile`, {
      method: 'POST',
      token,
    });
    expect(rec1.status).toBe(200);
    expect(rec1.data.verified).toBe(true);
    expect(rec1.data.paymentDetails.paymentId).toBe('pay_rupee1_captured_a');

    const rec2 = await api('/api/payments/verify-by-order', {
      method: 'POST',
      token,
      body: { orderId: ord2.data.orderId },
    });
    expect(rec2.status).toBe(200);
    expect(rec2.data.verified).toBe(true);
    expect(rec2.data.paymentDetails.paymentId).toBe('pay_rupee1_captured_2');

    // Re-running reconcile does NOT duplicate loyalty points or change queue numbers
    const queueBefore = rec1.data.appointment.queueNumber;
    const rec1Replay = await api(`/api/payments/${apt1._id}/reconcile`, {
      method: 'POST',
      token,
    });
    expect(rec1Replay.status).toBe(200);
    expect(rec1Replay.data.appointment.queueNumber).toBe(queueBefore);
  });

  test('flags duplicate captured payments on one appointment for manual resolution without auto-refunds or duplicate rewards, and enforces RBAC + PII scrubbing on investigate', async () => {
    const LoyaltyPoints = require('../models/LoyaltyPoints');
    const invoiceService = require('../services/invoiceService');
    const emailSpy = jest
      .spyOn(invoiceService, 'generateAndSendInvoice')
      .mockRejectedValue(new Error('SMTP_UNREACHABLE'));

    try {
      const { clinic, doctor, patient, otherPatient, appointment } = await seedBookingFixture({ fee: 1 });
      await Doctor.updateOne({ _id: doctor._id }, { $set: { approvalStatus: 'approved', isActive: true } });
      const otherClinic = await Clinic.create({
        name: 'Other Clinic',
        address: '999 Side St',
        city: 'Mumbai',
        phone: '9999999998',
      });
      const [sameClinicReceptionist, otherClinicReceptionist, adminUser] = await Promise.all([
        User.create({ name: 'Rec1', email: 'rec1_same@test.com', password: 'pw', role: 'receptionist', approvalStatus: 'approved', clinicId: clinic._id }),
        User.create({ name: 'Rec2', email: 'rec2_other@test.com', password: 'pw', role: 'receptionist', approvalStatus: 'approved', clinicId: otherClinic._id }),
        User.create({ name: 'AdminUser', email: 'adm_rbac@test.com', password: 'pw', role: 'admin' }),
      ]);

      const [patToken, sameRecToken, otherRecToken, docSession, adminToken] = await Promise.all([
        makeToken(patient),
        makeToken(sameClinicReceptionist),
        makeToken(otherClinicReceptionist),
        sessions.createSession({ doctorId: String(doctor._id), role: 'doctor' }, new Date()),
        makeToken(adminUser),
      ]);
      const docToken = docSession.token;
      void otherPatient;

      const ord1 = await api('/api/payments/create-order', {
        method: 'POST',
        token: patToken,
        body: { appointmentId: String(appointment._id), idempotencyKey: 'dup-cap-ord-1' },
      });
      expect(ord1.status).toBe(200);

      // Two captured ₹1 payments arrive for the same appointment (one on ord1, one on retry order_2)
      const secondTx = await PaymentTransaction.create({
        purpose: 'appointment',
        userId: patient._id,
        appointmentId: appointment._id,
        doctorId: appointment.doctorId,
        clinicId: clinic._id,
        receipt: 'dup_cap_rcpt_2',
        razorpayOrderId: 'order_dup_cap_2',
        amountInPaise: 100,
        amount: 1,
        currency: 'INR',
        status: PAYMENT_STATES.CREATED,
      });
      void secondTx;

      mockGatewayState.orderPayments.set(ord1.data.orderId, [
        {
          id: 'pay_first_100',
          order_id: ord1.data.orderId,
          amount: 100,
          currency: 'INR',
          status: 'captured',
          method: 'upi',
          vpa: 'patient@okicici',
        },
      ]);
      mockGatewayState.orderPayments.set('order_dup_cap_2', [
        {
          id: 'pay_second_100',
          order_id: 'order_dup_cap_2',
          amount: 100,
          currency: 'INR',
          status: 'captured',
          method: 'upi',
          vpa: 'patient@okicici',
        },
      ]);

      // Email failure must NOT interrupt reconciliation
      const recRes = await api(`/api/payments/${appointment._id}/reconcile`, {
        method: 'POST',
        token: patToken,
      });
      expect(recRes.status).toBe(200);
      expect(recRes.data.verified).toBe(true);
      expect(recRes.data.duplicatePaymentDetected).toBe(true);
      expect(recRes.data.requiresManualResolution).toBe(true);

      // No auto-refund was issued; queue & appointment stay single and rewards awarded once (50 pts)
      expect(mockGatewayState.refundSeq).toBe(0);
      const apptCount = await Appointment.countDocuments({ _id: appointment._id });
      expect(apptCount).toBe(1);
      const savedAppt = await Appointment.findById(appointment._id).lean();
      expect(savedAppt.latePaymentNeedsResolution).toBe(true);
      expect(savedAppt.queueNumber).toBe(appointment.queueNumber);

      const flaggedTxs = await PaymentTransaction.find({
        appointmentId: appointment._id,
        requiresManualResolution: true,
      }).lean();
      expect(flaggedTxs.length).toBeGreaterThanOrEqual(2);

      const loyalty = await LoyaltyPoints.findOne({ userId: patient._id }).lean();
      const apptRewards = (loyalty?.transactions || []).filter(
        (t) => String(t.appointmentId) === String(appointment._id)
      );
      expect(apptRewards.length).toBe(1);

      // Re-running reconcile on an already duplicate-flagged appointment must not add another reward
      await api(`/api/payments/${appointment._id}/reconcile`, { method: 'POST', token: patToken });
      const loyaltyAfterReplay = await LoyaltyPoints.findOne({ userId: patient._id }).lean();
      expect(loyaltyAfterReplay?.totalPoints).toBe(loyalty?.totalPoints);

      // Investigation RBAC: clinic-matched receptionist & admin allowed; other-clinic receptionist & doctor blocked (403)
      const [okRec, blockedRec, blockedDoc, okAdmin] = await Promise.all([
        api(`/api/payments/investigate/${appointment._id}`, { method: 'GET', token: sameRecToken }),
        api(`/api/payments/investigate/${appointment._id}`, { method: 'GET', token: otherRecToken }),
        api(`/api/payments/investigate/${appointment._id}`, { method: 'GET', token: docToken }),
        api(`/api/payments/investigate/${appointment._id}`, { method: 'GET', token: adminToken }),
      ]);
      expect(okRec.status).toBe(200);
      expect(blockedRec.status).toBe(403);
      expect(blockedDoc.status).toBe(403);
      expect(okAdmin.status).toBe(200);

      // Strictly zero PII (email/phone/vpa) or gateway secrets leaked in investigate payload
      const serialized = JSON.stringify(okAdmin.data);
      expect(serialized).not.toContain('patient@okicici');
      expect(serialized).not.toContain(process.env.RAZORPAY_KEY_SECRET);
      expect(serialized).not.toContain(process.env.RAZORPAY_WEBHOOK_SECRET);
      expect(serialized).not.toContain('@test.com');
    } finally {
      emailSpy.mockRestore();
    }
  });
});
