const express = require('express');
const mongoose = require('mongoose');
const Razorpay = require('razorpay');
const User = require('../models/User');
const { verifyToken } = require('../middleware/auth');
const { assertCompletedPatientProfile } = require('../middleware/profileCompletionMiddleware');
const { USE_RAZORPAY_PAYMENTS, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, IS_LIVE_MODE, ENABLE_LIVE_WALLET_TOPUP } = require('../config/paymentConfig');
const catalog = require('../config/patientLabCatalog');

const { createHash } = require('node:crypto');
const items = [...catalog.tests, ...catalog.packages];
const Checkout = mongoose.model('PatientCheckout', new mongoose.Schema({
  userId: mongoose.Schema.Types.ObjectId, purpose: String, method: String, amount: Number,
  items: [String], linkId: String, url: String, status: { type: String, default: 'pending' },
}, { timestamps: true }));
const router = express.Router();
router.post('/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !Buffer.isBuffer(req.body)) return res.sendStatus(503);
  const { createHmac, timingSafeEqual } = require('node:crypto');
  const signature = req.get('X-Razorpay-Signature') || '';
  const expected = createHmac('sha256', secret).update(req.body).digest();
  if (!/^[0-9a-f]{64}$/i.test(signature) || !timingSafeEqual(expected, Buffer.from(signature, 'hex'))) return res.sendStatus(401);
  try {
    const event = JSON.parse(req.body);
    if (event.event !== 'payment_link.paid') return res.sendStatus(204);
    const link = event.payload?.payment_link?.entity;
    if (!mongoose.isObjectIdOrHexString(link?.reference_id)) return res.sendStatus(204);
    const order = await Checkout.findOne({ _id: link.reference_id, method: 'razorpay' });
    if (!order) return res.sendStatus(204);
    if (order.linkId !== link.id || link.status !== 'paid' || link.currency !== 'INR' ||
        link.amount !== order.amount || link.amount_paid !== order.amount) return res.sendStatus(409);
    if (mongoose.connection.readyState === 1) {
      const WebhookEvent = require('../models/WebhookEvent');
      const headerEventId = req.get('X-Razorpay-Event-Id') || event.id;
      const fallbackHash = createHash('sha256')
        .update(`${event.event}:${link.id}:${link.status || ''}`)
        .digest('hex');
      const eventKey = headerEventId ? `rzp_evt_${headerEventId}` : `rzp_hash_${fallbackHash}`;
      try {
        await WebhookEvent.create({
          eventKey,
          eventName: event.event,
          entityId: link.id,
          status: 'processed',
          processedAt: new Date(),
        });
      } catch (dedupErr) {
        if (dedupErr?.code === 11000) return res.sendStatus(204);
      }
    }
    await settle(order.id, order.userId);
    res.sendStatus(204);
  } catch (error) { res.sendStatus(error instanceof SyntaxError ? 400 : 503); }
});
router.use(verifyToken);
router.get('/catalog', (_req, res) => res.json(Object.fromEntries(Object.entries(catalog).map(([group, rows]) =>
  [group, rows.map(row => ({ ...row, discount: Math.round(100 * (1 - row.price / row.originalPrice)) }))]))));

function gateway() {
  if (!USE_RAZORPAY_PAYMENTS || !RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) throw new Error('Payment gateway unavailable');
  return new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });
}

async function settle(id, userId) {
  await mongoose.connection.transaction(async session => {
    const order = await Checkout.findOneAndUpdate({ _id: id, userId, status: 'pending' },
      { status: 'confirmed' }, { new: true, session });
    if (!order || order.method === 'cod') return;
    const credit = order.purpose === 'wallet';
    if (!credit && order.method !== 'wallet') return;
    const amount = order.amount / 100;
    const query = { _id: userId };
    if (!credit) query.walletBalance = { $gte: amount };
    const user = await User.findOneAndUpdate(query, { $inc: { walletBalance: credit ? amount : -amount } }, { new: true, session });
    if (!user) throw new Error('Wallet balance unavailable or insufficient');
    await User.updateOne({ _id: userId }, { $push: { walletHistory: { type: credit ? 'credit' : 'debit', amount, referenceId: order._id,
      description: credit ? 'Wallet top-up via Razorpay' : 'Lab test booking', balanceAfter: user.walletBalance, createdAt: new Date() } } }, { session });
  });
}

router.post('/', async (req, res) => {
  if (!(await assertCompletedPatientProfile(req, res))) return;
  const { purpose, method, itemIds } = req.body;
  let amount;
  if (purpose === 'lab' && ['razorpay', 'wallet', 'cod'].includes(method)) {
    if (!Array.isArray(itemIds) || !itemIds.length || new Set(itemIds).size !== itemIds.length ||
      itemIds.some(id => !items.some(item => item._id === id))) return res.status(400).json({ message: 'Invalid lab cart' });
    amount = itemIds.reduce((sum, id) => sum + items.find(item => item._id === id).price * 100, 0);
  } else if (purpose === 'wallet' && method === 'razorpay') {
    if (IS_LIVE_MODE && !ENABLE_LIVE_WALLET_TOPUP) {
      return res.status(403).json({
        code: 'WALLET_TOPUP_DISABLED',
        message: 'Live wallet funding requires verified merchant wallet eligibility.',
      });
    }
    amount = req.body.amountPaise;
    if (!Number.isSafeInteger(amount) || amount < 1000 || amount > 5000000) return res.status(400).json({ message: 'Enter ₹10 to ₹50,000' });
  } else return res.status(400).json({ message: 'Invalid checkout' });
  const requestId = req.body.requestId;
  if (typeof requestId !== 'string' || !/^[a-z0-9-]{10,80}$/i.test(requestId)) return res.sendStatus(400);
  const id = createHash('sha256').update(String(req.user.id) + ':' + requestId).digest('hex').slice(0, 24);
  try {
    let order = await Checkout.findById(id);
    if (order && (order.method !== method || order.amount !== amount || order.purpose !== purpose ||
      JSON.stringify(order.items) !== JSON.stringify(purpose === 'lab' ? itemIds : []))) return res.sendStatus(409);
    if (order?.status === 'confirmed' || order?.url) return res.json({ id, amount, status: order.status, url: order.url });
    if (!order) order = await Checkout.create({ _id: id, userId: req.user.id, purpose, method, amount, items: purpose === 'lab' ? itemIds : [] });
    if (method === 'razorpay') {
      const link = await gateway().paymentLink.create({ amount, currency: 'INR', reference_id: String(order._id),
        description: purpose === 'wallet' ? 'HealthSync wallet top-up' : 'HealthSync lab tests' });
      order.linkId = link.id;
      order.url = link.short_url;
      await order.save();
    }
    if (method !== 'razorpay') await settle(order._id, req.user.id);
    res.json({ id: order.id, url: order.url, amount, status: order.url ? 'pending' : 'confirmed' });
  } catch (error) {
    res.status(error.message.includes('insufficient') ? 409 : 503).json({ message: error.message.includes('insufficient') ? 'Insufficient wallet balance' : 'Checkout unavailable. Please try again.' });
  }
});

router.get('/lab-history', async (req, res, next) => {
  try {
    const rows = await Checkout.find({ userId: req.user.id, purpose: 'lab', status: 'confirmed' }).sort({ createdAt: -1 }).lean();
    res.json(rows.map(row => ({ id: row._id, doctor: 'Lab collection', date: row.createdAt, createdAt: row.createdAt,
      title: row.items.map(id => items.find(item => item._id === id)?.name || id).join(', '),
      amount: row.amount / 100, status: row.method === 'cod' ? 'Pay at collection' : 'Paid' })));
  } catch (error) { next(error); }
});
router.get('/pending', async (req, res, next) => {
  try { res.json(await Checkout.find({ userId: req.user.id, purpose: req.query.purpose, method: 'razorpay', status: 'pending', url: { $ne: null } }).sort({ createdAt: -1 }).select('_id url amount items')); }
  catch (error) { next(error); }
});
router.post('/:id/confirm', async (req, res) => {
  try {
    const order = await Checkout.findOne({ _id: req.params.id, userId: req.user.id });
    if (!order) return res.sendStatus(404);
    if (order.status === 'pending' && order.linkId) {
      const link = await gateway().paymentLink.fetch(order.linkId);
      if (link.status === 'paid' && link.reference_id === order.id && link.currency === 'INR' &&
          link.amount_paid === order.amount && link.amount === order.amount) await settle(order.id, req.user.id);
      else {
        if (['expired', 'cancelled'].includes(link.status)) await Checkout.updateOne({ _id: order.id, status: 'pending' }, { status: link.status });
        return res.json({ status: link.status === 'paid' ? 'pending' : link.status });
      }
    }
    res.json({ status: (await Checkout.findById(order.id)).status, id: order.id, total: order.amount / 100, items: order.items });
  } catch { res.status(503).json({ message: 'Could not verify payment. Check again before paying.' }); }
});
module.exports = router;
