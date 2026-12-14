const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const razorpayService = require('../services/razorpayService');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const PaymentTransaction = require('../models/PaymentTransaction');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');
const { requireCompletedPatientProfile } = require('../middleware/profileCompletionMiddleware');
const { resolveDoctorConsultationFee } = require('../utils/consultationFee');
const { PAYMENT_STATES } = require('../utils/paymentStates');
const labCatalog = require('../config/patientLabCatalog');

const LAB_CATALOG_ITEMS = [...(labCatalog.tests || []), ...(labCatalog.packages || [])];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveRequesterId(user) {
  return String(user?.id || user?.userId || user?._id || '');
}

function handleRouteError(res, error, fallbackMessage) {
  const statusCode = error?.statusCode || 500;
  return res.status(statusCode).json({
    success: false,
    code: error?.code || 'PAYMENT_ERROR',
    message: statusCode >= 500 ? fallbackMessage : error?.message || fallbackMessage,
  });
}

async function dispatchPostVerificationComms(appointmentId, result) {
  if (
    !result?.success ||
    result?.alreadyCompleted ||
    result?.duplicatePaymentDetected ||
    result?.slotExpiredNeedsResolution ||
    mongoose.connection.readyState !== 1
  ) {
    return;
  }
  try {
    const { generateAndSendInvoice } = require('../services/invoiceService');
    const populatedAppointment = await Appointment.findById(appointmentId)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization consultationFee consultationSettings email')
      .populate('clinicId', 'name address');

    if (!populatedAppointment) return;

    try {
      const { emitAppointmentUpdated } = require('../services/socketManager');
      emitAppointmentUpdated(populatedAppointment);
    } catch {
      // non-fatal
    }

    if (populatedAppointment.userId?.email) {
      const breakdown = razorpayService.calculatePaymentBreakdown(
        populatedAppointment.payment?.consultationFee ??
          result.paymentDetails?.amount ??
          0
      );
      const invoiceResult = await generateAndSendInvoice(
        populatedAppointment,
        populatedAppointment.userId,
        populatedAppointment.doctorId,
        populatedAppointment.clinicId,
        {
          consultationFee: breakdown.consultationFee,
          platformFee: breakdown.platformFee,
          tax: breakdown.gst,
          totalAmount: result.paymentDetails?.amount || breakdown.total,
          status: 'paid',
          paymentMethod: result.paymentDetails?.method || 'Razorpay',
          transactionId: result.paymentDetails?.paymentId,
        }
      );

      if (invoiceResult?.success && invoiceResult?.invoiceNumber) {
        populatedAppointment.invoiceNumber = invoiceResult.invoiceNumber;
        await populatedAppointment.save();
      }
    }
  } catch (err) {
    console.error('Post-verification notification error:', err.message);
  }
}

router.post('/webhook', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: 'Raw JSON payload required' });
    }
    const signature = req.get('X-Razorpay-Signature') || '';
    const result = await razorpayService.handleWebhook(req.body, signature, req.headers);
    return res.status(200).json({ status: 'ok', ...result });
  } catch (error) {
    const statusCode = error?.statusCode || (error instanceof SyntaxError ? 400 : 500);
    console.error('❌ Webhook error:', error.message);
    return res.status(statusCode).json({ error: error.message || 'Webhook processing failed' });
  }
});

router.get('/config', (_req, res) => {
  res.json(razorpayService.getConfig());
});

router.get('/calculate/:appointmentId', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const { couponCode, useWallet } = req.query;

    const appointment = await Appointment.findById(appointmentId).populate('doctorId');
    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }

    const requesterId = resolveRequesterId(req.user);
    if (req.user.role === 'patient' && String(appointment.userId) !== requesterId) {
      return res.status(403).json({ success: false, message: 'Access denied - you do not own this appointment' });
    }

    const feeResult = resolveDoctorConsultationFee(appointment.doctorId, appointment.consultationType);
    if (!feeResult.valid) {
      return res.status(400).json({ success: false, message: 'Doctor consultation fee is invalid or unavailable' });
    }

    const baseBreakdown = razorpayService.calculatePaymentBreakdown(feeResult.amount);
    let discount = 0;
    if (typeof couponCode === 'string' && couponCode.trim()) {
      const coupon = await Coupon.findOne({ code: couponCode.trim().toUpperCase() });
      if (coupon) {
        const validation = coupon.isValid(appointment.userId, baseBreakdown.total);
        if (validation.valid) {
          discount = coupon.calculateDiscount(baseBreakdown.total);
        }
      }
    }

    let walletDeduction = 0;
    let walletBalance = 0;
    if (useWallet === 'true' || useWallet === '1') {
      const user = await User.findById(appointment.userId).select('walletBalance').lean();
      walletBalance = Number(user?.walletBalance || 0);
      const afterDiscount = razorpayService.calculatePaymentBreakdown(feeResult.amount, { discount });
      walletDeduction = Math.min(walletBalance, afterDiscount.total);
    }

    const finalBreakdown = razorpayService.calculatePaymentBreakdown(feeResult.amount, {
      discount,
      walletDeduction,
    });
    const cfg = razorpayService.getConfig();

    res.json({
      success: true,
      paymentsEnabled: cfg.paymentsEnabled,
      testMode: cfg.testMode,
      liveMode: cfg.liveMode,
      appointmentId,
      doctorName: appointment.doctorId?.name,
      walletBalance,
      ...finalBreakdown,
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to calculate payment breakdown');
  }
});

router.post('/create-lab-order', verifyToken, requireCompletedPatientProfile, async (req, res) => {
  try {
    const { itemIds, idempotencyKey } = req.body || {};
    if (
      !Array.isArray(itemIds) ||
      itemIds.length === 0 ||
      new Set(itemIds).size !== itemIds.length ||
      itemIds.some((id) => !LAB_CATALOG_ITEMS.some((item) => item._id === id))
    ) {
      return res.status(400).json({ success: false, message: 'Valid lab catalog itemIds are required' });
    }

    const totalInPaise = itemIds.reduce((sum, id) => {
      const item = LAB_CATALOG_ITEMS.find((entry) => entry._id === id);
      return sum + Math.round(Number(item.price) * 100);
    }, 0);

    if (totalInPaise < 100) {
      return res.status(400).json({ success: false, message: 'Order total must be at least ₹1' });
    }

    const cfg = razorpayService.getRuntimeConfig ? razorpayService.getRuntimeConfig() : razorpayService.getConfig();
    if (!cfg.paymentsEnabled && !cfg.useRazorpay) {
      return res.status(503).json({
        success: false,
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
        message: 'Online payments are temporarily unavailable. Please try again later.',
      });
    }

    const userId = resolveRequesterId(req.user);
    const keyHash = idempotencyKey
      ? `lab_${userId}_${idempotencyKey}`
      : undefined;

    if (keyHash) {
      const existing = await PaymentTransaction.findOne({ idempotencyKey: keyHash });
      if (existing && existing.razorpayOrderId) {
        return res.json({
          success: true,
          transactionId: String(existing._id),
          orderId: existing.razorpayOrderId,
          amount: existing.amount,
          amountInPaise: existing.amountInPaise,
          currency: existing.currency,
          keyId: cfg.keyId,
        });
      }
    }

    const rzp = razorpayService.getGatewayClient();

    const receipt = `lab_${userId.slice(-8)}_${Date.now().toString(36)}`;
    const order = await rzp.orders.create({
      amount: totalInPaise,
      currency: 'INR',
      receipt,
      notes: {
        purpose: 'lab',
        userId,
        itemIds: itemIds.join(','),
      },
    });

    const tx = await PaymentTransaction.create({
      purpose: 'lab',
      userId,
      idempotencyKey: keyHash,
      receipt,
      razorpayOrderId: order.id,
      amountInPaise: totalInPaise,
      amount: totalInPaise / 100,
      currency: 'INR',
      status: PAYMENT_STATES.CREATED,
      metadata: { itemIds },
    });

    res.json({
      success: true,
      transactionId: String(tx._id),
      orderId: order.id,
      amount: totalInPaise / 100,
      amountInPaise: totalInPaise,
      currency: order.currency || 'INR',
      keyId: cfg.keyId || process.env.RAZORPAY_KEY_ID,
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create lab order');
  }
});

router.post('/create-order', verifyToken, requireCompletedPatientProfile, async (req, res) => {
  try {
    const { appointmentId, userId, couponCode, useWallet = false, idempotencyKey = null, channel = 'native_sdk' } = req.body || {};
    const requesterId = resolveRequesterId(req.user);

    if (!appointmentId) {
      return res.status(400).json({ success: false, message: 'Appointment ID is required' });
    }

    if (req.user.role === 'patient' && userId && String(userId) !== requesterId) {
      return res.status(403).json({ success: false, message: 'Access denied - userId mismatch' });
    }

    const effectiveUserId = userId && req.user.role !== 'patient' ? String(userId) : requesterId;
    const orderData = await razorpayService.createOrder(appointmentId, effectiveUserId, couponCode, {
      useWallet: Boolean(useWallet),
      idempotencyKey,
      channel,
    });

    res.json(orderData);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create payment order');
  }
});

router.post('/create-payment-link', verifyToken, requireCompletedPatientProfile, async (req, res) => {
  try {
    const { appointmentId, couponCode = null } = req.body || {};
    if (!appointmentId) {
      return res.status(400).json({ success: false, message: 'Appointment ID is required' });
    }
    const requesterId = resolveRequesterId(req.user);
    const result = await razorpayService.createCrossDevicePaymentLink(
      appointmentId,
      requesterId,
      couponCode
    );
    res.json(result);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to create cross-device payment link');
  }
});

router.post('/verify', verifyToken, async (req, res) => {
  try {
    const result = await razorpayService.verifyPayment(req.body, req.user);
    res.json({
      ...result,
      message: result.slotExpiredNeedsResolution
        ? 'Payment captured after slot expiry. Please contact support or request an immediate refund.'
        : result.success
          ? 'Payment verified successfully'
          : result.message || "Payment Verification Pending. We're confirming your payment. Please don't pay again.",
    });
    const apptId = result?.appointment?._id || req.body?.appointmentId;
    if (apptId) {
      setImmediate(() => dispatchPostVerificationComms(apptId, result).catch(() => {}));
    }
  } catch (error) {
    return handleRouteError(res, error, 'Payment verification failed');
  }
});

router.post('/verify-by-order', verifyToken, async (req, res) => {
  try {
    const { appointmentId, orderId, razorpay_order_id } = req.body || {};
    const lookupKey = appointmentId || orderId || razorpay_order_id;
    if (!lookupKey) {
      return res.status(400).json({ success: false, message: 'appointmentId or orderId is required' });
    }
    const result = await razorpayService.reconcileAppointmentPayment(lookupKey, req.user);
    res.json(result);
    const apptId = result?.appointment?._id || appointmentId;
    if (apptId) {
      setImmediate(() => dispatchPostVerificationComms(apptId, result).catch(() => {}));
    }
  } catch (error) {
    return handleRouteError(res, error, 'Payment reconciliation failed');
  }
});

router.post('/:appointmentId/reconcile', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const result = await razorpayService.reconcileAppointmentPayment(appointmentId, req.user);
    res.json(result);
    const apptId = result?.appointment?._id || appointmentId;
    if (apptId) {
      setImmediate(() => dispatchPostVerificationComms(apptId, result).catch(() => {}));
    }
  } catch (error) {
    return handleRouteError(res, error, 'Payment reconciliation failed');
  }
});

router.get('/investigate/:identifier', verifyToken, async (req, res) => {
  try {
    const checkGateway = req.query.checkGateway !== 'false';
    const report = await razorpayService.investigatePaymentRecord(
      req.params.identifier,
      req.user,
      { checkGateway }
    );
    return res.json(report);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to investigate payment record');
  }
});

router.get('/status/:appointmentId', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const appointment = await Appointment.findById(appointmentId)
      .select(
        'userId doctorId paymentStatus canonicalPaymentStatus status queueNumber tokenNumber paymentDetails payment razorpayOrderId razorpayPaymentId razorpayPaymentLinkId latePaymentNeedsResolution'
      )
      .lean();

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }

    const requesterId = resolveRequesterId(req.user);
    if (req.user.role === 'patient' && String(appointment.userId) !== requesterId) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const tx = await PaymentTransaction.findOne({ appointmentId, purpose: 'appointment' })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      appointmentId,
      canonicalStatus:
        tx?.status || appointment.canonicalPaymentStatus || PAYMENT_STATES.CREATED,
      paymentStatus: appointment.paymentStatus,
      status: appointment.status,
      queueNumber: appointment.queueNumber || appointment.tokenNumber || null,
      orderId: tx?.razorpayOrderId || appointment.razorpayOrderId || null,
      paymentId: tx?.razorpayPaymentId || appointment.razorpayPaymentId || null,
      amount: appointment.paymentDetails?.amount ?? appointment.payment?.totalAmount ?? tx?.amount ?? 0,
      currency: appointment.paymentDetails?.currency || tx?.currency || 'INR',
      method: tx?.method || appointment.paymentDetails?.method || null,
      paidAt: tx?.capturedAt || appointment.paymentDetails?.paidAt || null,
      slotExpiredNeedsResolution: Boolean(
        appointment.latePaymentNeedsResolution || tx?.slotExpiredDuringPayment
      ),
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch payment status');
  }
});

router.get('/receipt/:appointmentId', verifyToken, async (req, res) => {
  try {
    const { appointmentId } = req.params;
    const appointment = await Appointment.findById(appointmentId)
      .populate('userId', 'name email phone')
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name address')
      .lean();

    if (!appointment) {
      return res.status(404).json({ success: false, message: 'Receipt not found' });
    }

    const requesterId = resolveRequesterId(req.user);
    if (
      req.user.role === 'patient' &&
      String(appointment.userId?._id || appointment.userId) !== requesterId
    ) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const tx = await PaymentTransaction.findOne({ appointmentId, purpose: 'appointment' })
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      receipt: {
        receiptNumber: tx?.receipt || appointment.invoiceNumber || `HS-${String(appointmentId).slice(-8).toUpperCase()}`,
        appointmentId: String(appointment._id),
        status: tx?.status || appointment.canonicalPaymentStatus || appointment.paymentStatus,
        orderId: tx?.razorpayOrderId || appointment.razorpayOrderId || null,
        paymentId: tx?.razorpayPaymentId || appointment.razorpayPaymentId || null,
        method: tx?.method || appointment.paymentDetails?.method || 'Razorpay',
        currency: 'INR',
        amount: tx?.amount ?? appointment.paymentDetails?.amount ?? appointment.payment?.totalAmount ?? 0,
        breakdown: {
          consultationFee:
            (tx?.breakdown?.consultationFeePaise ?? 0) / 100 || appointment.payment?.consultationFee || 0,
          platformFee:
            (tx?.breakdown?.platformFeePaise ?? 0) / 100 || appointment.payment?.platformFee || 0,
          gst: (tx?.breakdown?.gstPaise ?? 0) / 100 || appointment.payment?.gst || 0,
          discount: (tx?.breakdown?.discountPaise ?? 0) / 100 || 0,
          walletDeduction: (tx?.breakdown?.walletDeductionPaise ?? 0) / 100 || 0,
        },
        paidAt: tx?.capturedAt || appointment.paymentDetails?.paidAt || null,
        doctorName: appointment.doctorId?.name || 'Doctor',
        specialization: appointment.doctorId?.specialization || '',
        clinicName: appointment.clinicId?.name || 'HealthSync Clinic',
        patientName: appointment.userId?.name || 'Patient',
        date: appointment.date,
        time: appointment.time,
        queueNumber: appointment.queueNumber || appointment.tokenNumber || null,
      },
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch receipt');
  }
});

router.get('/history', verifyToken, async (req, res) => {
  try {
    const userId = resolveRequesterId(req.user);
    const payments = await razorpayService.getPaymentHistory(userId);
    res.json({ success: true, payments });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch payment history');
  }
});

router.get('/history/:userId', verifyToken, async (req, res) => {
  const requesterId = resolveRequesterId(req.user);
  if (
    !['admin', 'superadmin'].includes(req.user.role) &&
    requesterId !== String(req.params.userId)
  ) {
    return res.sendStatus(403);
  }
  try {
    const payments = await razorpayService.getPaymentHistory(req.params.userId);
    res.json({ success: true, payments });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to fetch payment history');
  }
});

router.post('/refund', verifyTokenWithRole(['admin', 'receptionist']), async (req, res) => {
  try {
    const { appointmentId, reason, amountInPaise } = req.body || {};
    if (!appointmentId) {
      return res.status(400).json({ success: false, message: 'Appointment ID is required' });
    }
    const result = await razorpayService.processRefund(appointmentId, reason, {
      amountInPaise,
      requestedBy: resolveRequesterId(req.user),
    });
    res.json({
      message: 'Refund initiated successfully',
      ...result,
    });
  } catch (error) {
    return handleRouteError(res, error, 'Failed to process refund');
  }
});

router.get('/razorpay-cancel', (req, res) => {
  const { appointmentId } = req.query;
  return res.redirect(
    `healthsync://payment-failed?error=${encodeURIComponent('Payment cancelled')}&appointmentId=${encodeURIComponent(appointmentId || '')}`
  );
});

router.get('/mobile-checkout/:orderId', verifyToken, async (req, res) => {
  try {
    const { orderId } = req.params;
    const { appointmentId, doctorName, method, upiApp } = req.query;

    const cfg = razorpayService.getConfig();
    if (!cfg.paymentsEnabled || !cfg.keyId) {
      return res.status(503).send('Online payments are temporarily unavailable.');
    }

    const tx = await PaymentTransaction.findOne({ razorpayOrderId: orderId }).lean();
    const appt = appointmentId
      ? await Appointment.findById(appointmentId)
          .populate('userId', 'name email phone')
          .populate('doctorId', 'name')
          .lean()
      : null;

    if (!appt && !tx) {
      return res.status(404).send('Order not found');
    }

    const ownerId = String(tx?.userId || appt?.userId?._id || appt?.userId || '');
    const requesterId = resolveRequesterId(req.user);
    if (req.user.role === 'patient' && ownerId !== requesterId) {
      return res.status(403).send('Access denied');
    }

    if (appt?.razorpayOrderId && appt.razorpayOrderId !== orderId) {
      return res.status(403).send('Order ID mismatch');
    }

    const amountPaise = tx?.amountInPaise ?? Math.round((appt?.payment?.totalAmount || 0) * 100);
    const displayDoctor = escapeHtml(
      appt?.doctorId?.name || doctorName || 'Doctor'
    );
    const authToken = req.headers.authorization || '';
    const safeOrderId = escapeHtml(orderId);
    const safeApptId = escapeHtml(appointmentId || tx?.appointmentId || '');
    const safeKeyId = escapeHtml(cfg.keyId);
    const safeName = escapeHtml(appt?.userId?.name || '');
    const safeEmail = escapeHtml(appt?.userId?.email || '');
    const safeContact = escapeHtml(appt?.userId?.phone || '');
    const preferredMethod = escapeHtml(method || '');
    const upiAppMap = { gpay: 'google_pay', phonepe: 'phonepe', paytm: 'paytm', bhim: 'bhim' };
    const preferredUpiApp = escapeHtml(upiAppMap[upiApp] || '');

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>HealthSync Secure Checkout</title>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #F8FAFC; color: #102A2A; margin: 0; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: #fff; border-radius: 16px; padding: 24px; max-width: 400px; width: 100%; border: 1px solid #E2E8F0; text-align: center; }
    .brand { color: #00796B; font-size: 18px; font-weight: 700; margin-bottom: 8px; }
    .doc { color: #64748B; font-size: 14px; margin-bottom: 16px; }
    .amt { font-size: 32px; font-weight: 700; color: #102A2A; margin-bottom: 20px; }
    .btn { background: #00796B; color: #fff; border: none; border-radius: 12px; width: 100%; height: 54px; font-size: 16px; font-weight: 600; cursor: pointer; }
    .btn-sec { background: transparent; color: #64748B; border: 1px solid #CBD5E1; border-radius: 12px; width: 100%; height: 48px; font-size: 15px; margin-top: 12px; cursor: pointer; }
    .msg { color: #DC2626; font-size: 13px; margin-top: 12px; min-height: 18px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">HealthSync Checkout</div>
    <div class="doc">Consultation with ${displayDoctor}</div>
    <div class="amt">₹${(amountPaise / 100).toFixed(2).replace(/\\.00$/, '')}</div>
    <button class="btn" id="payBtn" onclick="startCheckout()">Pay Securely</button>
    <button class="btn-sec" onclick="window.location.href='healthsync://payment-failed?error=cancelled&appointmentId=${safeApptId}'">Cancel</button>
    <div class="msg" id="errMsg"></div>
  </div>
  <script>
    function showErr(m) { document.getElementById('errMsg').textContent = m; }
    function startCheckout() {
      if (typeof Razorpay === 'undefined') { showErr('Unable to load Razorpay Checkout.'); return; }
      var options = {
        key: '${safeKeyId}',
        amount: ${amountPaise},
        currency: 'INR',
        name: 'HealthSync',
        description: 'Medical Consultation',
        order_id: '${safeOrderId}',
        prefill: { name: '${safeName}', email: '${safeEmail}', contact: '${safeContact}' },
        theme: { color: '#00796B' },
        handler: function (response) {
          fetch('/api/payments/verify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': ${JSON.stringify(authToken)}
            },
            body: JSON.stringify({
              appointmentId: '${safeApptId}',
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            })
          })
          .then(function(r) { return r.json().then(function(d) { return { ok: r.ok, d: d }; }); })
          .then(function(res) {
            if (res.ok && res.d && res.d.verified) {
              window.location.href = 'healthsync://payment-success?appointmentId=${safeApptId}&verified=1';
            } else {
              window.location.href = 'healthsync://payment-pending?appointmentId=${safeApptId}';
            }
          })
          .catch(function() {
            window.location.href = 'healthsync://payment-pending?appointmentId=${safeApptId}';
          });
        },
        modal: {
          ondismiss: function () {
            window.location.href = 'healthsync://payment-failed?error=cancelled&appointmentId=${safeApptId}';
          }
        }
      };
      var rzp = new Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        showErr((resp && resp.error && resp.error.description) || 'Payment failed');
      });
      rzp.open();
    }
    window.addEventListener('load', function() { setTimeout(startCheckout, 250); });
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error) {
    return handleRouteError(res, error, 'Failed to render checkout');
  }
});

module.exports = router;
