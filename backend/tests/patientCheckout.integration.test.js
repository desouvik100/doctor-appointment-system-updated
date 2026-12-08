const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const User = require('../models/User');
const mockPatient = new mongoose.Types.ObjectId();
jest.mock('../middleware/auth', () => ({ verifyToken: (req, res, next) => { req.user = { id: String(mockPatient) }; next(); } }));
jest.mock('../config/paymentConfig', () => ({ USE_RAZORPAY_PAYMENTS: true, RAZORPAY_KEY_ID: 'test', RAZORPAY_KEY_SECRET: 'secret' }));
const mockLinks = new Map();
jest.mock('razorpay', () => jest.fn(() => ({ paymentLink: {
  create: async options => {
    const id = 'plink_' + options.reference_id;
    mockLinks.set(id, { ...options, id, status: 'created', amount_paid: 0 });
    return { id, short_url: 'https://example.org/' + id };
  },
  fetch: async id => mockLinks.get(id),
} })));
const router = require('../routes/patientCheckoutRoutes');
let db, server, base;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await User.collection.insertOne({ _id: mockPatient, walletBalance: 1000, walletHistory: [] });
  const app = express();
  app.use((req, res, next) => req.path === '/webhook' ? next() : express.json()(req, res, next));
  app.use(router);
  server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  base = 'http://127.0.0.1:' + server.address().port;
}, 60000);
afterAll(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); if (db) await db.stop(); });
async function post(path, body) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}
test('wallet-funded lab checkout charges exactly once and produces a real receipt', async () => {
  const body = { requestId:'checkout-lab-wallet', purpose:'lab', method:'wallet',itemIds:['1'] };
  const first = await post('/',body);
  expect(first.data.status).toBe('confirmed');
  expect((await post('/',body)).data.id).toBe(first.data.id);
  expect((await User.findById(mockPatient)).walletBalance).toBe(701);
  const receipts = await (await fetch(base + '/lab-history')).json();
  expect(receipts[0]).toMatchObject({id:first.data.id,amount:299,status:'Paid'});
});
test('top-up credits only after settlement and concurrent confirmations apply once', async () => {
  const initial = (await User.findById(mockPatient)).walletBalance;
  const { data } = await post('/', { requestId:'checkout-wallet-topup', purpose:'wallet',method:'razorpay',amountPaise:1055 });
  expect((await post('/'+data.id+'/confirm',{})).data.status).toBe('created');
  Object.assign(mockLinks.get('plink_'+data.id), {status:'paid', amount_paid:1055});
  const confirmed = await Promise.all([post('/'+data.id+'/confirm',{}),post('/'+data.id+'/confirm',{})]);
  expect(confirmed.map(r=>r.data.status)).toEqual(['confirmed','confirmed']);
  expect((await User.findById(mockPatient)).walletBalance).toBeCloseTo(initial + 10.55);
});

test('a signed payment-link webhook credits a closed app once across redelivery', async () => {
  process.env.RAZORPAY_WEBHOOK_SECRET = 'fixture-only';
  try {
    const start = (await User.findById(mockPatient)).walletBalance;
    const { data } = await post('/', { requestId:'checkout-webhook', purpose:'wallet',method:'razorpay', amountPaise:2500 });
    const entity = { ...mockLinks.get('plink_'+data.id), status:'paid',amount_paid:2500 };
    const body = JSON.stringify({event:'payment_link.paid',payload:{payment_link:{entity}}});
    const signature = require('node:crypto').createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex');
    const send = value => fetch(base+'/webhook', {method:'POST',body,headers:{'Content-Type':'application/json','X-Razorpay-Signature':value}});
    expect((await send('invalid')).status).toBe(401);
    expect((await send(signature)).status).toBe(204);
    expect((await send(signature)).status).toBe(204);
    expect((await User.findById(mockPatient)).walletBalance).toBeCloseTo(start + 25);
  } finally { delete process.env.RAZORPAY_WEBHOOK_SECRET; }
});
