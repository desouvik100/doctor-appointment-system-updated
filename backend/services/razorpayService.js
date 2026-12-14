const Razorpay = require('razorpay');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Coupon = require('../models/Coupon');
const Payment = require('../models/Payment');
const PaymentTransaction = require('../models/PaymentTransaction');
const WebhookEvent = require('../models/WebhookEvent');
const paymentConfig = require('../config/paymentConfig');
const {
  resolveDoctorConsultationFee,
  calculateAuthoritativeAmountsInPaise,
} = require('../utils/consultationFee');
const {
  PAYMENT_STATES,
  TERMINAL_PAID_STATES,
  toLegacyAppointmentPaymentStatus,
  toLegacyPaymentStatus,
  canTransitionPaymentState,
} = require('../utils/paymentStates');
const { invalidateQueueCache } = require('./unifiedQueueService');

const inFlightOrderLocks = new Map();
const inFlightVerifyLocks = new Map();
let injectedTestClient = null;

function buildError(message, statusCode = 400, code = 'PAYMENT_ERROR', extra = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function getRuntimeConfig() {
  if (typeof paymentConfig.validatePaymentConfiguration === 'function') {
    const validated = paymentConfig.validatePaymentConfiguration(process.env);
    return {
      useRazorpay: Boolean(validated.useRazorpayPayments),
      keyId: validated.keyId,
      keySecret: validated.keySecret,
      webhookSecret: validated.webhookSecret,
      mode: validated.razorpayMode,
      isLiveMode: validated.isLiveMode,
      isProduction: validated.isProduction,
      isOperational: validated.isOperational,
      allowSimulatedFallback: validated.allowSimulatedFallback,
      enableLiveWalletTopup: validated.enableLiveWalletTopup,
      enableLiveDoctorPayouts: validated.enableLiveDoctorPayouts,
      errors: validated.errors || [],
      currency: validated.currency || 'INR',
      platformFeePercentage: validated.platformFeePercentage ?? 5,
      gstPercentage: validated.gstPercentage ?? 0,
    };
  }

  return {
    useRazorpay: Boolean(paymentConfig.USE_RAZORPAY_PAYMENTS),
    keyId: paymentConfig.RAZORPAY_KEY_ID || null,
    keySecret: paymentConfig.RAZORPAY_KEY_SECRET || null,
    webhookSecret: paymentConfig.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || null,
    mode: paymentConfig.RAZORPAY_MODE || 'test',
    isLiveMode: Boolean(paymentConfig.IS_LIVE_MODE),
    isProduction: process.env.NODE_ENV === 'production',
    isOperational: Boolean(paymentConfig.USE_RAZORPAY_PAYMENTS && paymentConfig.RAZORPAY_KEY_ID && paymentConfig.RAZORPAY_KEY_SECRET),
    allowSimulatedFallback: process.env.NODE_ENV !== 'production' && paymentConfig.RAZORPAY_MODE !== 'live' && process.env.USE_RAZORPAY_PAYMENTS === 'false',
    enableLiveWalletTopup: Boolean(paymentConfig.ENABLE_LIVE_WALLET_TOPUP),
    enableLiveDoctorPayouts: Boolean(paymentConfig.ENABLE_LIVE_DOCTOR_PAYOUTS),
    errors: [],
    currency: paymentConfig.CURRENCY || 'INR',
    platformFeePercentage: paymentConfig.PLATFORM_FEE_PERCENTAGE ?? 5,
    gstPercentage: paymentConfig.GST_PERCENTAGE ?? 0,
  };
}

function getGatewayClient(cfg = getRuntimeConfig()) {
  if (!cfg.useRazorpay || !cfg.keyId || !cfg.keySecret) {
    throw buildError(
      'Online payments are temporarily unavailable. Please try again later.',
      503,
      'PAYMENT_GATEWAY_UNAVAILABLE',
      { configErrors: cfg.errors }
    );
  }
  if (injectedTestClient && process.env.NODE_ENV === 'test') {
    return injectedTestClient;
  }
  return new Razorpay({
    key_id: cfg.keyId,
    key_secret: cfg.keySecret,
  });
}

// Allows signature/status reconciliation of already-created orders/links when new charges are halted (USE_RAZORPAY_PAYMENTS=false)
function getReconciliationClient(cfg = getRuntimeConfig()) {
  if (injectedTestClient && process.env.NODE_ENV === 'test') {
    return injectedTestClient;
  }
  const hasModeMismatch =
    (cfg.mode === 'live' && cfg.keyId && !cfg.keyId.startsWith('rzp_live_')) ||
    (cfg.mode === 'test' && cfg.keyId && !cfg.keyId.startsWith('rzp_test_'));
  if (!cfg.keyId || !cfg.keySecret || hasModeMismatch) {
    throw buildError(
      'Online payments are temporarily unavailable. Please try again later.',
      503,
      'PAYMENT_GATEWAY_UNAVAILABLE',
      { configErrors: cfg.errors }
    );
  }
  return new Razorpay({
    key_id: cfg.keyId,
    key_secret: cfg.keySecret,
  });
}

async function runWithLock(lockMap, key, fn) {
  if (lockMap.has(key)) {
    return lockMap.get(key);
  }
  const promise = (async () => {
    try {
      return await fn();
    } finally {
      lockMap.delete(key);
    }
  })();
  lockMap.set(key, promise);
  return promise;
}

async function runWithOptionalTransaction(work) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    const msg = String(err?.message || '');
    const noTxnSupport =
      msg.includes('Transaction numbers are only allowed on a replica set member') ||
      msg.includes('does not support retryable writes') ||
      msg.includes('sessions');
    if (noTxnSupport) {
      return work(null);
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
}

function parseSlotDateTime(dateVal, timeStr) {
  if (!dateVal) return null;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return null;
  if (timeStr && typeof timeStr === 'string') {
    const clean = timeStr.trim();
    const ampm = clean.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (ampm) {
      let hours = parseInt(ampm[1], 10);
      const mins = parseInt(ampm[2], 10);
      const period = ampm[3].toUpperCase();
      if (period === 'PM' && hours < 12) hours += 12;
      if (period === 'AM' && hours === 12) hours = 0;
      d.setHours(hours, mins, 0, 0);
      return d;
    }
    const hm = clean.match(/^(\d{1,2}):(\d{2})$/);
    if (hm) {
      d.setHours(parseInt(hm[1], 10), parseInt(hm[2], 10), 0, 0);
      return d;
    }
  }
  d.setHours(23, 59, 59, 999);
  return d;
}

function constantTimeHexEqual(expectedHex, providedHex) {
  if (
    typeof expectedHex !== 'string' ||
    typeof providedHex !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(providedHex)
  ) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const providedBuf = Buffer.from(providedHex.toLowerCase(), 'hex');
  if (expectedBuf.length !== providedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

const startupConfig = getRuntimeConfig();
if (startupConfig.useRazorpay) {
  if (startupConfig.isLiveMode) {
    console.log('💳 Razorpay LIVE payments ENABLED');
    console.log(`   Key: ${startupConfig.keyId.substring(0, 15)}...`);
  } else if (startupConfig.nodeEnv !== 'test') {
    console.log('✅ Razorpay TEST payments ENABLED');
    console.log(`   Key: ${startupConfig.keyId.substring(0, 15)}...`);
  }
} else if (startupConfig.nodeEnv !== 'test') {
  console.warn('⚠️ Razorpay payments are not operational:', startupConfig.errors.join(' | ') || 'Disabled');
}

class RazorpayService {
  constructor() {
    this.currency = 'INR';
  }

  setGatewayClientForTesting(client) {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Test gateway client injection is only allowed in NODE_ENV=test');
    }
    injectedTestClient = client;
  }

  getPlatformRates(cfg = getRuntimeConfig()) {
    return {
      platformFeePercentage: cfg.platformFeePercentage,
      gstPercentage: cfg.gstPercentage,
    };
  }

  calculatePaymentBreakdown(consultationFee, options = {}) {
    const cfg = getRuntimeConfig();
    const amounts = calculateAuthoritativeAmountsInPaise(consultationFee, {
      platformRate: cfg.platformFeePercentage,
      gstRate: cfg.gstPercentage,
      discount: options.discount || 0,
      walletDeduction: options.walletDeduction || 0,
    });

    return {
      ...amounts,
      currency: this.currency,
    };
  }

  verifyPaymentSignature(orderId, paymentId, signature, secretOverride = null) {
    const cfg = getRuntimeConfig();
    const secret = secretOverride || cfg.keySecret;
    if (!secret || !orderId || !paymentId || !signature) return false;

    const body = `${orderId}|${paymentId}`;
    const expectedSignature = crypto.createHmac('sha256', secret).update(body).digest('hex');
    return constantTimeHexEqual(expectedSignature, signature);
  }

  verifyWebhookSignature(rawBody, signature, secretOverride = null) {
    const cfg = getRuntimeConfig();
    const secret = secretOverride || cfg.webhookSecret;
    if (!secret) {
      throw buildError('Webhook verification secret is not configured', 503, 'WEBHOOK_SECRET_MISSING');
    }
    if (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') {
      return false;
    }
    const expectedSignature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return constantTimeHexEqual(expectedSignature, signature);
  }

  async createOrder(appointmentId, userId, couponCode = null, options = {}) {
    const { useWallet = false, idempotencyKey = null, channel = 'native_sdk' } = options || {};
    const lockKey = `create:${appointmentId}`;

    return runWithLock(inFlightOrderLocks, lockKey, async () => {
      const cfg = getRuntimeConfig();

      if (!cfg.useRazorpay && !cfg.allowSimulatedFallback) {
        throw buildError(
          'Online payments are temporarily unavailable. Please try again later.',
          503,
          'PAYMENT_GATEWAY_UNAVAILABLE'
        );
      }

      if (!mongoose.Types.ObjectId.isValid(String(appointmentId))) {
        throw buildError('Invalid appointment ID', 400, 'INVALID_APPOINTMENT_ID');
      }

      const appointment = await Appointment.findById(appointmentId)
        .populate('doctorId', 'name consultationFee virtualConsultationFee consultationSettings isActive')
        .populate('clinicId', 'name isActive')
        .populate('userId', 'name email phone walletBalance');

      if (!appointment) {
        throw buildError('Appointment not found', 404, 'APPOINTMENT_NOT_FOUND');
      }

      if (String(appointment.userId?._id || appointment.userId) !== String(userId)) {
        throw buildError('Unauthorized access to appointment', 403, 'FORBIDDEN_APPOINTMENT_ACCESS');
      }

      if (appointment.status === 'cancelled') {
        throw buildError(
          'This appointment has been cancelled. Please book a new slot.',
          409,
          'APPOINTMENT_CANCELLED'
        );
      }

      if (
        appointment.paymentStatus === 'completed' ||
        TERMINAL_PAID_STATES.has(appointment.canonicalPaymentStatus)
      ) {
        throw buildError(
          'Payment for this appointment has already been completed.',
          409,
          'ALREADY_PAID'
        );
      }

      const slotDateTime = parseSlotDateTime(appointment.date, appointment.time);
      if (slotDateTime && slotDateTime.getTime() < Date.now() - 30 * 60 * 1000) {
        throw buildError(
          'This appointment slot has expired. Please select a new time slot.',
          409,
          'SLOT_EXPIRED'
        );
      }

      const feeResult = resolveDoctorConsultationFee(
        appointment.doctorId,
        appointment.consultationType
      );
      if (!feeResult.valid) {
        throw buildError('Doctor consultation fee is invalid or unavailable', 400, 'INVALID_FEE');
      }

      const consultationFee = feeResult.amount;
      if (consultationFee === 0) {
        appointment.paymentStatus = 'not_required';
        appointment.canonicalPaymentStatus = PAYMENT_STATES.CAPTURED;
        appointment.status = 'confirmed';
        appointment.payment = {
          ...(appointment.payment || {}),
          consultationFee: 0,
          gst: 0,
          platformFee: 0,
          totalAmount: 0,
          paymentStatus: 'not_required',
        };
        await appointment.save();
        await invalidateQueueCache(appointment.doctorId?._id || appointment.doctorId, appointment.date);
        return {
          freeConsultation: true,
          message: 'Free consultation confirmed without payment',
          appointmentId: String(appointment._id),
          amount: 0,
          amountInPaise: 0,
          currency: this.currency,
        };
      }

      const preDiscountBreakdown = this.calculatePaymentBreakdown(consultationFee);
      let couponDiscount = 0;
      let appliedCoupon = null;
      const normalizedCoupon =
        typeof couponCode === 'string' && couponCode.trim() ? couponCode.trim().toUpperCase() : null;

      if (normalizedCoupon) {
        const coupon = await Coupon.findOne({ code: normalizedCoupon });
        if (!coupon) {
          throw buildError('Invalid coupon code', 400, 'INVALID_COUPON');
        }
        const validation = coupon.isValid(userId, preDiscountBreakdown.consultationFee + preDiscountBreakdown.platformFee + preDiscountBreakdown.gst);
        if (!validation.valid) {
          throw buildError(validation.message || 'Coupon is not applicable', 400, 'INVALID_COUPON');
        }
        couponDiscount = coupon.calculateDiscount(
          preDiscountBreakdown.consultationFee + preDiscountBreakdown.platformFee + preDiscountBreakdown.gst
        );
        appliedCoupon = {
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
        };
      }

      const afterCouponBreakdown = this.calculatePaymentBreakdown(consultationFee, {
        discount: couponDiscount,
      });

      let walletDeductionRupees = 0;
      if (useWallet) {
        const availableWallet = Number(appointment.userId?.walletBalance || 0);
        if (availableWallet > 0) {
          const maxDeductible = Math.min(availableWallet, afterCouponBreakdown.total);
          walletDeductionRupees = Math.floor(maxDeductible * 100) / 100;
        }
      }

      const finalBreakdown = this.calculatePaymentBreakdown(consultationFee, {
        discount: couponDiscount,
        walletDeduction: walletDeductionRupees,
      });

      if (finalBreakdown.payablePaise === 0 && walletDeductionRupees > 0) {
        return this.settleWalletAppointment({
          appointment,
          userId,
          breakdown: finalBreakdown,
          appliedCoupon,
        });
      }

      if (finalBreakdown.payablePaise < 100) {
        throw buildError('Payable amount must be at least ₹1.00', 400, 'MIN_AMOUNT_REQUIRED');
      }

      if (cfg.allowSimulatedFallback && !injectedTestClient) {
        throw buildError(
          'Simulated payment confirmation is disabled in createOrder; use USE_RAZORPAY_PAYMENTS=true for gateway orders.',
          503,
          'PAYMENT_GATEWAY_DISABLED'
        );
      }

      if (idempotencyKey) {
        const existingByKey = await PaymentTransaction.findOne({ idempotencyKey });
        if (existingByKey) {
          if (
            String(existingByKey.userId) !== String(userId) ||
            String(existingByKey.appointmentId) !== String(appointmentId) ||
            existingByKey.amountInPaise !== finalBreakdown.payablePaise
          ) {
            throw buildError(
              'Conflicting payment request for idempotency key',
              409,
              'IDEMPOTENCY_CONFLICT'
            );
          }
          if (
            [PAYMENT_STATES.CREATED, PAYMENT_STATES.PENDING, PAYMENT_STATES.AUTHORIZED].includes(
              existingByKey.status
            ) &&
            existingByKey.razorpayOrderId
          ) {
            return this.formatOrderResponse(existingByKey, appointment, finalBreakdown, appliedCoupon, cfg);
          }
        }
      }

      const activeExisting = await PaymentTransaction.findOne({
        appointmentId,
        purpose: 'appointment',
        status: { $in: [PAYMENT_STATES.CREATED, PAYMENT_STATES.PENDING, PAYMENT_STATES.AUTHORIZED] },
      }).sort({ createdAt: -1 });

      const fourteenMinutesMs = 14 * 60 * 1000;
      if (
        activeExisting &&
        activeExisting.razorpayOrderId &&
        String(activeExisting.userId) === String(userId) &&
        activeExisting.amountInPaise === finalBreakdown.payablePaise &&
        activeExisting.currency === this.currency &&
        (activeExisting.breakdown?.couponCode || null) === (appliedCoupon?.code || null) &&
        Date.now() - new Date(activeExisting.createdAt).getTime() < fourteenMinutesMs
      ) {
        return this.formatOrderResponse(activeExisting, appointment, finalBreakdown, appliedCoupon, cfg);
      }

      if (activeExisting && activeExisting.status === PAYMENT_STATES.CREATED) {
        activeExisting.status = PAYMENT_STATES.CANCELLED;
        activeExisting.cancelledAt = new Date();
        await activeExisting.save();
      }

      const receipt = `apt_${String(appointmentId).slice(-12)}_${Date.now().toString(36)}`;
      const client = getGatewayClient(cfg);

      const orderOptions = {
        amount: finalBreakdown.payablePaise,
        currency: this.currency,
        receipt,
        notes: {
          purpose: 'appointment',
          appointmentId: String(appointmentId),
          userId: String(userId),
          doctorId: String(appointment.doctorId?._id || appointment.doctorId),
          clinicId: String(appointment.clinicId?._id || appointment.clinicId),
          couponCode: appliedCoupon?.code || '',
        },
      };

      const razorpayOrder = await client.orders.create(orderOptions);

      const transaction = await PaymentTransaction.create({
        purpose: 'appointment',
        userId,
        appointmentId,
        doctorId: appointment.doctorId?._id || appointment.doctorId,
        clinicId: appointment.clinicId?._id || appointment.clinicId,
        idempotencyKey: idempotencyKey || undefined,
        receipt,
        razorpayOrderId: razorpayOrder.id,
        amountInPaise: finalBreakdown.payablePaise,
        amount: finalBreakdown.total,
        currency: this.currency,
        breakdown: {
          consultationFeePaise: finalBreakdown.consultationFeePaise,
          platformFeePaise: finalBreakdown.platformFeePaise,
          gstPaise: finalBreakdown.gstPaise,
          discountPaise: finalBreakdown.discountPaise,
          walletDeductionPaise: finalBreakdown.walletDeductionPaise,
          payablePaise: finalBreakdown.payablePaise,
          couponCode: appliedCoupon?.code || null,
        },
        status: PAYMENT_STATES.CREATED,
        channel,
        metadata: {
          doctorName: appointment.doctorId?.name || 'Doctor',
          clinicName: appointment.clinicId?.name || 'HealthSync Clinic',
          consultationType: appointment.consultationType,
          slotDate: appointment.date,
          slotTime: appointment.time,
        },
      });

      appointment.razorpayOrderId = razorpayOrder.id;
      appointment.canonicalPaymentStatus = PAYMENT_STATES.CREATED;
      appointment.paymentStatus = 'pending';
      appointment.payment = {
        ...(appointment.payment || {}),
        consultationFee: finalBreakdown.consultationFee,
        gst: finalBreakdown.gst,
        platformFee: finalBreakdown.platformFee,
        totalAmount: finalBreakdown.total,
        paymentStatus: 'pending',
      };
      await appointment.save();

      return this.formatOrderResponse(transaction, appointment, finalBreakdown, appliedCoupon, cfg);
    });
  }

  formatOrderResponse(transaction, appointment, breakdown, appliedCoupon, cfg) {
    return {
      success: true,
      transactionId: String(transaction._id),
      orderId: transaction.razorpayOrderId,
      amount: breakdown.total,
      amountInPaise: transaction.amountInPaise,
      currency: transaction.currency,
      status: transaction.status,
      couponApplied: Boolean(appliedCoupon),
      couponDetails: appliedCoupon,
      breakdown: {
        consultationFee: breakdown.consultationFee,
        platformFee: breakdown.platformFee,
        gst: breakdown.gst,
        couponDiscount: breakdown.discount,
        walletDeduction: breakdown.walletDeduction,
        finalTotal: breakdown.total,
        payablePaise: transaction.amountInPaise,
      },
      keyId: cfg.keyId,
      prefill: {
        name: appointment.userId?.name || '',
        email: appointment.userId?.email || '',
        contact: appointment.userId?.phone || '',
      },
      appointmentId: String(appointment._id),
    };
  }

  async settleWalletAppointment({ appointment, userId, breakdown, appliedCoupon }) {
    const walletRupees = breakdown.walletDeduction;

    const updatedUser = await runWithOptionalTransaction(async (session) => {
      const user = await User.findOneAndUpdate(
        { _id: userId, walletBalance: { $gte: walletRupees } },
        [
          {
            $set: {
              walletBalance: { $subtract: ['$walletBalance', walletRupees] },
              walletHistory: {
                $concatArrays: [
                  { $ifNull: ['$walletHistory', []] },
                  [
                    {
                      type: 'debit',
                      amount: -walletRupees,
                      description: `Appointment payment with Dr. ${appointment.doctorId?.name || 'Doctor'}`,
                      referenceId: appointment._id,
                      referenceModel: 'Appointment',
                      balanceAfter: { $subtract: ['$walletBalance', walletRupees] },
                      createdAt: '$$NOW',
                    },
                  ],
                ],
              },
            },
          },
        ],
        { new: true, ...(session ? { session } : {}) }
      );

      if (!user) {
        throw buildError('Insufficient wallet balance', 409, 'INSUFFICIENT_WALLET');
      }

      appointment.paymentStatus = 'completed';
      appointment.canonicalPaymentStatus = PAYMENT_STATES.CAPTURED;
      appointment.status = 'confirmed';
      appointment.payment = {
        ...(appointment.payment || {}),
        consultationFee: breakdown.consultationFee,
        gst: breakdown.gst,
        platformFee: breakdown.platformFee,
        totalAmount: 0,
        paymentStatus: 'completed',
        paymentMethod: 'wallet',
        paidAt: new Date(),
      };
      appointment.paymentDetails = {
        amount: walletRupees,
        currency: 'INR',
        method: 'wallet',
        status: 'captured',
        paidAt: new Date(),
      };
      await appointment.save({ session: session || undefined });

      await PaymentTransaction.create(
        [
          {
            purpose: 'appointment',
            userId,
            appointmentId: appointment._id,
            doctorId: appointment.doctorId?._id || appointment.doctorId,
            clinicId: appointment.clinicId?._id || appointment.clinicId,
            receipt: `wal_${String(appointment._id).slice(-12)}_${Date.now().toString(36)}`,
            amountInPaise: 0,
            amount: walletRupees,
            currency: 'INR',
            breakdown: {
              consultationFeePaise: breakdown.consultationFeePaise,
              platformFeePaise: breakdown.platformFeePaise,
              gstPaise: breakdown.gstPaise,
              discountPaise: breakdown.discountPaise,
              walletDeductionPaise: breakdown.walletDeductionPaise,
              payablePaise: 0,
              couponCode: appliedCoupon?.code || null,
            },
            status: PAYMENT_STATES.CAPTURED,
            channel: 'wallet',
            method: 'wallet',
            capturedAt: new Date(),
          },
        ],
        { session: session || undefined }
      );

      if (appliedCoupon?.code) {
        await Coupon.updateOne(
          { code: appliedCoupon.code },
          {
            $inc: { usedCount: 1 },
            $push: { usedBy: { userId, appointmentId: appointment._id, usedAt: new Date() } },
          },
          { session: session || undefined }
        );
      }

      return user;
    });

    await invalidateQueueCache(appointment.doctorId?._id || appointment.doctorId, appointment.date);

    return {
      success: true,
      paidByWallet: true,
      appointmentId: String(appointment._id),
      amount: walletRupees,
      amountInPaise: 0,
      walletBalance: updatedUser.walletBalance,
      status: PAYMENT_STATES.CAPTURED,
    };
  }

  async createCrossDevicePaymentLink(appointmentId, userId, couponCode = null) {
    const cfg = getRuntimeConfig();
    const client = getGatewayClient(cfg);

    const orderResult = await this.createOrder(appointmentId, userId, couponCode, {
      channel: 'payment_link',
    });

    if (orderResult.freeConsultation || orderResult.paidByWallet) {
      return orderResult;
    }

    const tx = await PaymentTransaction.findById(orderResult.transactionId);
    if (!tx) {
      throw buildError('Payment transaction not found', 404, 'TRANSACTION_NOT_FOUND');
    }

    if (tx.razorpayPaymentLinkId && tx.razorpayPaymentLinkUrl && tx.amountInPaise === orderResult.amountInPaise) {
      return {
        success: true,
        transactionId: String(tx._id),
        appointmentId: String(appointmentId),
        orderId: tx.razorpayOrderId,
        linkId: tx.razorpayPaymentLinkId,
        url: tx.razorpayPaymentLinkUrl,
        amount: tx.amount,
        amountInPaise: tx.amountInPaise,
        currency: tx.currency,
        status: tx.status,
      };
    }

    const expireBy = Math.floor(Date.now() / 1000) + 15 * 60;
    const link = await client.paymentLink.create({
      amount: tx.amountInPaise,
      currency: tx.currency,
      reference_id: String(tx._id),
      expire_by: expireBy,
      description: 'HealthSync Consultation Payment',
      notes: {
        purpose: 'appointment_cross_device',
        appointmentId: String(appointmentId),
        transactionId: String(tx._id),
        razorpayOrderId: tx.razorpayOrderId,
      },
    });

    tx.razorpayPaymentLinkId = link.id;
    tx.razorpayPaymentLinkUrl = link.short_url;
    tx.status = PAYMENT_STATES.PENDING;
    await tx.save();

    await Appointment.updateOne(
      { _id: appointmentId },
      {
        $set: {
          razorpayPaymentLinkId: link.id,
          canonicalPaymentStatus: PAYMENT_STATES.PENDING,
        },
      }
    );

    return {
      success: true,
      transactionId: String(tx._id),
      appointmentId: String(appointmentId),
      orderId: tx.razorpayOrderId,
      linkId: link.id,
      url: link.short_url,
      amount: tx.amount,
      amountInPaise: tx.amountInPaise,
      currency: tx.currency,
      status: PAYMENT_STATES.PENDING,
      expiresAt: new Date(expireBy * 1000).toISOString(),
    };
  }

  async verifyPayment(paymentData, requester = null) {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      appointmentId,
    } = paymentData || {};

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !appointmentId) {
      throw buildError(
        'Order ID, payment ID, signature, and appointment ID are required',
        400,
        'MISSING_VERIFICATION_FIELDS'
      );
    }

    const lockKey = `verify:${appointmentId}:${razorpay_payment_id}`;
    return runWithLock(inFlightVerifyLocks, lockKey, async () => {
      const cfg = getRuntimeConfig();
      const client = getReconciliationClient(cfg);

      const isValidSignature = this.verifyPaymentSignature(
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        cfg.keySecret
      );
      if (!isValidSignature) {
        throw buildError('Payment verification failed - Invalid signature', 400, 'INVALID_SIGNATURE');
      }

      const appointment = await Appointment.findById(appointmentId)
        .populate('userId', 'name email phone')
        .populate('doctorId', 'name specialization consultationFee consultationSettings email')
        .populate('clinicId', 'name address');

      if (!appointment) {
        throw buildError('Appointment not found', 404, 'APPOINTMENT_NOT_FOUND');
      }

      if (
        requester &&
        requester.role === 'patient' &&
        String(appointment.userId?._id || appointment.userId) !== String(requester.id || requester.userId)
      ) {
        throw buildError('Access denied - you do not own this appointment', 403, 'FORBIDDEN');
      }

      let transaction = await PaymentTransaction.findOne({
        razorpayOrderId: razorpay_order_id,
        purpose: 'appointment',
      });
      if (!transaction) {
        transaction = await PaymentTransaction.findOne({
          appointmentId,
          purpose: 'appointment',
        }).sort({ createdAt: -1 });
      }

      if (transaction && transaction.appointmentId && String(transaction.appointmentId) !== String(appointment._id)) {
        throw buildError('Order ID belongs to another appointment', 409, 'ORDER_MISMATCH');
      }

      if (
        transaction &&
        transaction.razorpayOrderId &&
        transaction.razorpayOrderId !== razorpay_order_id
      ) {
        throw buildError('Order ID does not match appointment payment record', 409, 'ORDER_MISMATCH');
      }

      if (
        !transaction &&
        appointment.razorpayOrderId &&
        appointment.razorpayOrderId !== razorpay_order_id
      ) {
        throw buildError('Order ID does not match appointment record', 409, 'ORDER_MISMATCH');
      }

      const duplicatePayment = await PaymentTransaction.findOne({
        razorpayPaymentId: razorpay_payment_id,
        appointmentId: { $ne: appointment._id },
      });
      if (duplicatePayment) {
        throw buildError('Payment ID has already been used for another transaction', 409, 'PAYMENT_REPLAY');
      }

      if (
        appointment.paymentStatus === 'completed' ||
        (transaction && TERMINAL_PAID_STATES.has(transaction.status))
      ) {
        const existingPaidId =
          appointment.razorpayPaymentId ||
          transaction?.razorpayPaymentId ||
          null;
        if (existingPaidId && existingPaidId !== razorpay_payment_id) {
          const extraPayment = await client.payments.fetch(razorpay_payment_id);
          if (
            extraPayment &&
            extraPayment.id === razorpay_payment_id &&
            (!extraPayment.order_id || extraPayment.order_id === razorpay_order_id) &&
            String(extraPayment.currency || '').toUpperCase() === this.currency &&
            extraPayment.status === 'captured'
          ) {
            const flagRes = await this.flagAdditionalCapturedPayment({
              appointment,
              primaryTransaction: transaction,
              extraTransaction:
                transaction?.razorpayOrderId === razorpay_order_id ? null : transaction,
              extraPayment,
              channel: transaction?.channel || 'native_sdk',
            });
            return {
              success: true,
              verified: true,
              alreadyCompleted: true,
              duplicatePaymentDetected: true,
              requiresManualResolution: true,
              duplicatePaymentIds: flagRes.duplicatePaymentIds,
              canonicalStatus: appointment.canonicalPaymentStatus || PAYMENT_STATES.CAPTURED,
              appointment,
              paymentDetails: appointment.paymentDetails || {
                orderId: appointment.razorpayOrderId,
                paymentId: existingPaidId,
                amount: appointment.payment?.totalAmount || transaction?.amount || 0,
                currency: 'INR',
                method: appointment.paymentDetails?.method || transaction?.method || 'Razorpay',
              },
            };
          }
          throw buildError('Appointment already settled by another payment', 409, 'ALREADY_PAID');
        }
        return {
          success: true,
          verified: true,
          alreadyCompleted: true,
          canonicalStatus: appointment.canonicalPaymentStatus || PAYMENT_STATES.CAPTURED,
          appointment,
          paymentDetails: {
            orderId: razorpay_order_id,
            paymentId: razorpay_payment_id,
            amount: appointment.paymentDetails?.amount || transaction?.amount || 0,
            currency: 'INR',
            method: appointment.paymentDetails?.method || transaction?.method || 'Razorpay',
          },
        };
      }

      const payment = await client.payments.fetch(razorpay_payment_id);
      if (!payment || payment.id !== razorpay_payment_id) {
        throw buildError('Unable to fetch payment details from gateway', 502, 'GATEWAY_FETCH_FAILED');
      }

      if (payment.order_id && payment.order_id !== razorpay_order_id) {
        throw buildError('Gateway payment order_id mismatch', 409, 'ORDER_MISMATCH');
      }

      if (String(payment.currency || '').toUpperCase() !== this.currency) {
        throw buildError('Unexpected payment currency', 409, 'CURRENCY_MISMATCH');
      }

      const expectedPaise =
        transaction?.amountInPaise ??
        Math.round(Number(appointment.payment?.totalAmount || 0) * 100);

      if (!Number.isInteger(expectedPaise) || expectedPaise <= 0 || Number(payment.amount) !== expectedPaise) {
        throw buildError('Paid amount mismatch detected', 409, 'AMOUNT_MISMATCH');
      }

      if (payment.status === 'authorized' || payment.status === 'created') {
        const nextStatus =
          payment.status === 'authorized' ? PAYMENT_STATES.AUTHORIZED : PAYMENT_STATES.PENDING;
        if (transaction && canTransitionPaymentState(transaction.status, nextStatus)) {
          transaction.status = nextStatus;
          transaction.razorpayPaymentId = payment.id;
          transaction.razorpaySignatureVerified = true;
          await transaction.save();
        }
        await Appointment.updateOne(
          { _id: appointment._id, paymentStatus: { $ne: 'completed' } },
          {
            $set: {
              canonicalPaymentStatus: nextStatus,
              razorpayPaymentId: payment.id,
            },
          }
        );
        return {
          success: false,
          verified: false,
          pending: true,
          terminalFailure: false,
          canonicalStatus: nextStatus,
          message: "Payment Verification Pending. We're confirming your payment. Please don't pay again.",
        };
      }

      if (payment.status !== 'captured') {
        throw buildError(
          `Payment is in status "${payment.status}" and cannot confirm booking`,
          409,
          'PAYMENT_NOT_CAPTURED',
          { terminalFailure: payment.status === 'failed' }
        );
      }

      return this.settleCapturedAppointmentPayment({
        transaction,
        appointment,
        payment,
        signature: razorpay_signature,
        channel: transaction?.channel || 'native_sdk',
        client,
      });
    });
  }

  async settleCapturedAppointmentPayment({
    transaction,
    appointment,
    payment,
    signature = null,
    channel = 'native_sdk',
    client = null,
  }) {
    const resolvedAppointment =
      appointment ||
      (await Appointment.findById(transaction?.appointmentId)
        .populate('userId', 'name email phone')
        .populate('doctorId', 'name specialization consultationFee consultationSettings email')
        .populate('clinicId', 'name address'));

    if (!resolvedAppointment) {
      throw buildError('Appointment not found for captured payment', 404, 'APPOINTMENT_NOT_FOUND');
    }

    const expectedPaise =
      transaction?.amountInPaise ??
      Math.round(Number(resolvedAppointment.payment?.totalAmount || 0) * 100);

    if (
      String(payment.currency || '').toUpperCase() !== this.currency ||
      Number(payment.amount) !== expectedPaise ||
      payment.status !== 'captured'
    ) {
      throw buildError('Captured payment validation failed', 409, 'CAPTURE_VALIDATION_FAILED');
    }

    let slotExpiredDuringPayment = false;
    let nextAppointmentStatus = 'confirmed';

    if (resolvedAppointment.status === 'cancelled') {
      const startOfDay = new Date(resolvedAppointment.date);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(resolvedAppointment.date);
      endOfDay.setHours(23, 59, 59, 999);

      const conflicting = await Appointment.findOne({
        _id: { $ne: resolvedAppointment._id },
        doctorId: resolvedAppointment.doctorId?._id || resolvedAppointment.doctorId,
        date: { $gte: startOfDay, $lte: endOfDay },
        time: resolvedAppointment.time,
        status: { $in: ['pending', 'pending_payment', 'confirmed', 'in_progress'] },
      }).lean();

      if (conflicting) {
        slotExpiredDuringPayment = true;
        nextAppointmentStatus = 'cancelled';
      }
    }

    const paidAt = new Date();
    const txUpdate = {
      status: PAYMENT_STATES.CAPTURED,
      razorpayPaymentId: payment.id,
      razorpaySignatureVerified: Boolean(signature || transaction?.razorpaySignatureVerified),
      channel,
      method: payment.method || null,
      bank: payment.bank || null,
      walletName: payment.wallet || null,
      vpa: payment.vpa || null,
      capturedAt: paidAt,
      slotExpiredDuringPayment,
      requiresManualResolution: slotExpiredDuringPayment,
    };

    let updatedTx = transaction;
    if (transaction) {
      updatedTx = await PaymentTransaction.findOneAndUpdate(
        {
          _id: transaction._id,
          status: {
            $nin: [
              PAYMENT_STATES.CAPTURED,
              PAYMENT_STATES.REFUND_PENDING,
              PAYMENT_STATES.PARTIALLY_REFUNDED,
              PAYMENT_STATES.REFUNDED,
            ],
          },
        },
        { $set: txUpdate },
        { new: true }
      );
      if (!updatedTx) {
        const latestTx = await PaymentTransaction.findById(transaction._id);
        const settledPaymentId =
          latestTx?.razorpayPaymentId || resolvedAppointment.razorpayPaymentId || null;
        if (settledPaymentId && payment.id !== settledPaymentId) {
          const flagRes = await this.flagAdditionalCapturedPayment({
            appointment: resolvedAppointment,
            primaryTransaction: latestTx,
            extraPayment: payment,
            channel,
          });
          return {
            success: true,
            verified: true,
            alreadyCompleted: true,
            duplicatePaymentDetected: true,
            requiresManualResolution: true,
            duplicatePaymentIds: flagRes.duplicatePaymentIds,
            canonicalStatus: latestTx?.status || PAYMENT_STATES.CAPTURED,
            slotExpiredNeedsResolution: Boolean(latestTx?.slotExpiredDuringPayment),
            appointment: resolvedAppointment,
            paymentDetails: {
              orderId: resolvedAppointment.razorpayOrderId,
              paymentId: settledPaymentId,
              amount: Number(payment.amount) / 100,
              currency: payment.currency,
              method: payment.method,
              paidAt,
            },
          };
        }
        return {
          success: true,
          verified: true,
          alreadyCompleted: true,
          canonicalStatus: latestTx?.status || PAYMENT_STATES.CAPTURED,
          slotExpiredNeedsResolution: Boolean(latestTx?.slotExpiredDuringPayment),
          appointment: resolvedAppointment,
          paymentDetails: {
            orderId: resolvedAppointment.razorpayOrderId,
            paymentId: payment.id,
            amount: Number(payment.amount) / 100,
            currency: payment.currency,
            method: payment.method,
            paidAt,
          },
        };
      }
    }

    const updatedAppointment = await Appointment.findOneAndUpdate(
      { _id: resolvedAppointment._id, paymentStatus: { $ne: 'completed' } },
      {
        $set: {
          paymentStatus: 'completed',
          canonicalPaymentStatus: PAYMENT_STATES.CAPTURED,
          status: nextAppointmentStatus,
          latePaymentNeedsResolution: slotExpiredDuringPayment,
          razorpayPaymentId: payment.id,
          ...(signature ? { razorpaySignature: signature } : {}),
          paymentDetails: {
            razorpayOrderId: payment.order_id || resolvedAppointment.razorpayOrderId,
            razorpayPaymentId: payment.id,
            amount: Number(payment.amount) / 100,
            currency: payment.currency,
            method: payment.method,
            bank: payment.bank || null,
            wallet: payment.wallet || null,
            vpa: payment.vpa || null,
            status: 'captured',
            paidAt,
          },
          'payment.paymentStatus': 'completed',
          'payment.paymentId': payment.id,
          'payment.paymentMethod': ['card', 'upi', 'netbanking', 'wallet'].includes(payment.method)
            ? payment.method
            : 'upi',
          'payment.paidAt': paidAt,
        },
      },
      { new: true }
    );

    if (!updatedAppointment) {
      const currentAppt = await Appointment.findById(resolvedAppointment._id);
      const settledPaymentId = currentAppt?.razorpayPaymentId || null;
      let duplicateResult = null;
      if (settledPaymentId && payment.id !== settledPaymentId) {
        const primaryTx = await PaymentTransaction.findOne({
          appointmentId: resolvedAppointment._id,
          razorpayPaymentId: settledPaymentId,
        });
        duplicateResult = await this.flagAdditionalCapturedPayment({
          appointment: currentAppt || resolvedAppointment,
          primaryTransaction: primaryTx,
          extraTransaction: updatedTx && String(updatedTx._id) !== String(primaryTx?._id) ? updatedTx : null,
          extraPayment: payment,
          channel,
        });
      }
      return {
        success: true,
        verified: true,
        alreadyCompleted: true,
        duplicatePaymentDetected: Boolean(duplicateResult),
        requiresManualResolution: Boolean(
          duplicateResult || currentAppt?.latePaymentNeedsResolution
        ),
        duplicatePaymentIds: duplicateResult?.duplicatePaymentIds || [],
        canonicalStatus: currentAppt?.canonicalPaymentStatus || PAYMENT_STATES.CAPTURED,
        slotExpiredNeedsResolution: Boolean(currentAppt?.latePaymentNeedsResolution),
        appointment: currentAppt || resolvedAppointment,
        paymentDetails: {
          orderId: currentAppt?.razorpayOrderId || payment.order_id || resolvedAppointment.razorpayOrderId,
          paymentId: settledPaymentId || payment.id,
          amount: currentAppt?.paymentDetails?.amount ?? Number(payment.amount) / 100,
          currency: payment.currency,
          method: currentAppt?.paymentDetails?.method || payment.method,
        },
      };
    }

    try {
      const couponCode = updatedTx?.breakdown?.couponCode;
      if (couponCode) {
        await Coupon.updateOne(
          {
            code: couponCode,
            'usedBy.appointmentId': { $ne: resolvedAppointment._id },
          },
          {
            $inc: { usedCount: 1 },
            $push: {
              usedBy: {
                userId: resolvedAppointment.userId?._id || resolvedAppointment.userId,
                appointmentId: resolvedAppointment._id,
                usedAt: paidAt,
              },
            },
          }
        );
      }
    } catch (couponErr) {
      console.error('Coupon recording warning:', couponErr.message);
    }

    try {
      const payMethod = ['card', 'upi', 'netbanking', 'wallet'].includes(payment.method)
        ? payment.method
        : 'upi';
      await Payment.findOneAndUpdate(
        { paymentId: payment.id },
        {
          $setOnInsert: {
            appointmentId: resolvedAppointment._id,
            userId: resolvedAppointment.userId?._id || resolvedAppointment.userId,
            doctorId: resolvedAppointment.doctorId?._id || resolvedAppointment.doctorId,
            clinicId: resolvedAppointment.clinicId?._id || resolvedAppointment.clinicId,
            consultationType: resolvedAppointment.consultationType || 'in_person',
            consultationFee:
              (updatedTx?.breakdown?.consultationFeePaise ?? 0) / 100 ||
              resolvedAppointment.payment?.consultationFee ||
              0,
            gst:
              (updatedTx?.breakdown?.gstPaise ?? 0) / 100 || resolvedAppointment.payment?.gst || 0,
            platformFee:
              (updatedTx?.breakdown?.platformFeePaise ?? 0) / 100 ||
              resolvedAppointment.payment?.platformFee ||
              0,
            totalAmount: Number(payment.amount) / 100,
            paymentStatus: toLegacyPaymentStatus(PAYMENT_STATES.CAPTURED),
            paymentId: payment.id,
            paymentMethod: payMethod,
            transactionId: payment.id,
            paidAt,
          },
        },
        { upsert: true, new: true }
      );
    } catch (paymentRecordErr) {
      console.error('Payment ledger sync warning:', paymentRecordErr.message);
    }

    await invalidateQueueCache(
      resolvedAppointment.doctorId?._id || resolvedAppointment.doctorId,
      resolvedAppointment.date
    );

    if (
      channel !== 'payment_link' &&
      updatedTx?.razorpayPaymentLinkId &&
      client?.paymentLink?.cancel
    ) {
      client.paymentLink.cancel(updatedTx.razorpayPaymentLinkId).catch(() => {});
    }

    if (!slotExpiredDuringPayment) {
      try {
        const { awardLoyaltyPoints } = require('../utils/loyaltyHelper');
        await awardLoyaltyPoints(
          resolvedAppointment.userId?._id || resolvedAppointment.userId,
          'appointment',
          resolvedAppointment._id,
          null,
          `Booked appointment with Dr. ${resolvedAppointment.doctorId?.name || 'Doctor'}`
        );
      } catch (loyaltyErr) {
        console.error('Loyalty award warning:', loyaltyErr.message);
      }
    } else {
      try {
        const Notification = require('../models/Notification');
        await Notification.create({
          userId: resolvedAppointment.userId?._id || resolvedAppointment.userId,
          userType: 'patient',
          title: 'Payment Received After Slot Expiry',
          message:
            'Your payment was captured after the reserved slot expired and was booked by another patient. Please contact support or request an immediate refund.',
          type: 'payment_received',
          priority: 'high',
          data: {
            appointmentId: resolvedAppointment._id,
            paymentId: payment.id,
          },
        });
      } catch (notifErr) {
        console.error('Late payment notification warning:', notifErr.message);
      }
    }

    return {
      success: true,
      verified: true,
      canonicalStatus: PAYMENT_STATES.CAPTURED,
      slotExpiredNeedsResolution: slotExpiredDuringPayment,
      appointment: updatedAppointment,
      paymentDetails: {
        orderId: payment.order_id || resolvedAppointment.razorpayOrderId,
        paymentId: payment.id,
        amount: Number(payment.amount) / 100,
        currency: payment.currency,
        method: payment.method,
        paidAt,
      },
    };
  }

  async flagAdditionalCapturedPayment({
    appointment,
    primaryTransaction = null,
    extraTransaction = null,
    extraPayment,
    channel = 'native_sdk',
  }) {
    const apptId = appointment?._id || primaryTransaction?.appointmentId;
    const tag = `DUPLICATE_CAPTURED_PAYMENT:${extraPayment.id}`;

    if (
      extraTransaction &&
      extraTransaction._id &&
      String(extraTransaction._id) !== String(primaryTransaction?._id)
    ) {
      await PaymentTransaction.findOneAndUpdate(
        { _id: extraTransaction._id },
        {
          $set: {
            status: PAYMENT_STATES.CAPTURED,
            razorpayPaymentId: extraPayment.id,
            razorpaySignatureVerified: Boolean(extraTransaction.razorpaySignatureVerified),
            channel: extraTransaction.channel || channel,
            method: extraPayment.method || extraTransaction.method || null,
            capturedAt: extraTransaction.capturedAt || new Date(),
            requiresManualResolution: true,
            failureReason: tag,
          },
        }
      );
    }

    const primaryDoc =
      primaryTransaction ||
      (apptId
        ? await PaymentTransaction.findOne({ appointmentId: apptId, purpose: 'appointment' }).sort({
            createdAt: 1,
          })
        : null);

    const existingReason = String(primaryDoc?.failureReason || '');
    const mergedReason = existingReason.includes(tag)
      ? existingReason
      : [existingReason, tag].filter(Boolean).join('; ');

    if (primaryDoc?._id) {
      await PaymentTransaction.updateOne(
        { _id: primaryDoc._id },
        {
          $set: {
            requiresManualResolution: true,
            failureReason: mergedReason,
          },
        }
      );
    }

    if (apptId) {
      await Appointment.updateOne(
        { _id: apptId },
        {
          $set: {
            latePaymentNeedsResolution: true,
          },
        }
      );
    }

    if (apptId && !existingReason.includes(tag)) {
      try {
        const Notification = require('../models/Notification');
        await Notification.create({
          userId: appointment?.userId?._id || appointment?.userId,
          userType: 'patient',
          title: 'Additional Payment Flagged For Review',
          message:
            'We detected more than one captured payment for the same appointment. Your booking remains single and confirmed; the extra payment is flagged for manual resolution.',
          type: 'payment_received',
          priority: 'high',
          data: {
            appointmentId: apptId,
            paymentId: extraPayment.id,
          },
        });
      } catch {
        // Non-fatal alert failure
      }
    }

    const allFlaggedTxs = apptId
      ? await PaymentTransaction.find({ appointmentId: apptId, requiresManualResolution: true }).lean()
      : [];
    const ids = new Set([extraPayment.id]);
    for (const row of allFlaggedTxs) {
      const matches = String(row.failureReason || '').match(/DUPLICATE_CAPTURED_PAYMENT:([A-Za-z0-9_]+)/g) || [];
      for (const m of matches) {
        ids.add(m.replace('DUPLICATE_CAPTURED_PAYMENT:', ''));
      }
    }
    return { duplicatePaymentIds: Array.from(ids) };
  }

  async reconcileAppointmentPayment(identifier, requester = null) {
    const cfg = getRuntimeConfig();
    let appointmentId = null;
    let initialTx = null;

    if (/^[0-9a-fA-F]{24}$/.test(String(identifier))) {
      appointmentId = identifier;
    } else if (typeof identifier === 'string' && identifier.startsWith('order_')) {
      initialTx = await PaymentTransaction.findOne({ razorpayOrderId: identifier });
      if (initialTx?.appointmentId) {
        appointmentId = initialTx.appointmentId;
      } else {
        const apptByOrder = await Appointment.findOne({ razorpayOrderId: identifier }).select('_id');
        appointmentId = apptByOrder?._id || null;
      }
    }

    const appointment = appointmentId
      ? await Appointment.findById(appointmentId)
          .populate('userId', 'name email phone')
          .populate('doctorId', 'name specialization consultationFee consultationSettings email')
          .populate('clinicId', 'name address')
      : null;

    if (!appointment) {
      throw buildError('Appointment not found for reconciliation', 404, 'APPOINTMENT_NOT_FOUND');
    }

    if (
      requester &&
      requester.role === 'patient' &&
      String(appointment.userId?._id || appointment.userId) !== String(requester.id || requester.userId)
    ) {
      throw buildError('Access denied - you do not own this appointment', 403, 'FORBIDDEN');
    }

    const transactions = await PaymentTransaction.find({
      appointmentId: appointment._id,
      purpose: 'appointment',
    }).sort({ createdAt: -1 });
    const latestTx = initialTx || transactions[0] || null;
    const client = getReconciliationClient(cfg);

    // Check EVERY stored order for this appointment (handles retry-order overwrite and multiple captures safely)
    const candidateOrders = [];
    const seenOrderIds = new Set();
    for (const row of transactions) {
      if (row.razorpayOrderId && !seenOrderIds.has(row.razorpayOrderId)) {
        seenOrderIds.add(row.razorpayOrderId);
        candidateOrders.push({ orderId: row.razorpayOrderId, tx: row });
      }
    }
    if (appointment.razorpayOrderId && !seenOrderIds.has(appointment.razorpayOrderId)) {
      seenOrderIds.add(appointment.razorpayOrderId);
      candidateOrders.push({ orderId: appointment.razorpayOrderId, tx: latestTx });
    }

    const capturedMatches = [];
    let authorizedMatch = null;
    let sawExplicitFailure = false;
    let sawUnknownOrOpenOrder = false;

    for (const candidate of candidateOrders) {
      const paymentsResp = await client.orders.fetchPayments(candidate.orderId);
      const items = Array.isArray(paymentsResp?.items) ? paymentsResp.items : [];
      const validCaptured = items.filter((p) => p.status === 'captured');
      for (const cap of validCaptured) {
        capturedMatches.push({ payment: cap, tx: candidate.tx });
      }
      if (validCaptured.length === 0) {
        const authorizedPayment = items.find((p) => p.status === 'authorized');
        if (authorizedPayment) {
          authorizedMatch = { authorizedPayment, tx: candidate.tx };
        } else if (items.length > 0 && items.every((p) => p.status === 'failed')) {
          sawExplicitFailure = true;
        } else {
          sawUnknownOrOpenOrder = true;
        }
      }
    }

    const alreadyPaidTx = transactions.find((row) => TERMINAL_PAID_STATES.has(row.status)) || null;
    const isAlreadySettled = appointment.paymentStatus === 'completed' || Boolean(alreadyPaidTx);
    const settledPaymentId =
      appointment.razorpayPaymentId || alreadyPaidTx?.razorpayPaymentId || null;

    if (capturedMatches.length > 0) {
      let settlementResult = null;
      const primaryMatch =
        capturedMatches.find((m) => settledPaymentId && m.payment.id === settledPaymentId) ||
        capturedMatches[0];

      if (!isAlreadySettled) {
        settlementResult = await this.settleCapturedAppointmentPayment({
          transaction: primaryMatch.tx,
          appointment,
          payment: primaryMatch.payment,
          channel: primaryMatch.tx?.channel || 'native_sdk',
          client,
        });
      }

      const activePaymentId = settledPaymentId || primaryMatch.payment.id;
      const primaryTxDoc = alreadyPaidTx || primaryMatch.tx || latestTx;
      const extraCaptures = capturedMatches.filter((m) => m.payment.id !== activePaymentId);

      let duplicateFlagInfo = null;
      for (const extra of extraCaptures) {
        duplicateFlagInfo = await this.flagAdditionalCapturedPayment({
          appointment,
          primaryTransaction: primaryTxDoc,
          extraTransaction:
            extra.tx && String(extra.tx._id) !== String(primaryTxDoc?._id) ? extra.tx : null,
          extraPayment: extra.payment,
          channel: extra.tx?.channel || 'native_sdk',
        });
      }

      if (settlementResult) {
        return {
          ...settlementResult,
          duplicatePaymentDetected: Boolean(extraCaptures.length || settlementResult.duplicatePaymentDetected),
          requiresManualResolution: Boolean(
            extraCaptures.length || settlementResult.requiresManualResolution || settlementResult.slotExpiredNeedsResolution
          ),
          duplicatePaymentIds: duplicateFlagInfo?.duplicatePaymentIds || settlementResult.duplicatePaymentIds || [],
        };
      }

      const refreshedAppt = await Appointment.findById(appointment._id).lean();
      return {
        success: true,
        verified: true,
        alreadyCompleted: true,
        pending: false,
        terminalFailure: false,
        duplicatePaymentDetected: Boolean(extraCaptures.length),
        requiresManualResolution: Boolean(
          extraCaptures.length || refreshedAppt?.latePaymentNeedsResolution || primaryTxDoc?.requiresManualResolution
        ),
        duplicatePaymentIds: duplicateFlagInfo?.duplicatePaymentIds || [],
        canonicalStatus: primaryTxDoc?.status || appointment.canonicalPaymentStatus || PAYMENT_STATES.CAPTURED,
        paymentStatus: refreshedAppt?.paymentStatus || appointment.paymentStatus,
        status: refreshedAppt?.status || appointment.status,
        slotExpiredNeedsResolution: Boolean(
          refreshedAppt?.latePaymentNeedsResolution || primaryTxDoc?.slotExpiredDuringPayment
        ),
        appointment: refreshedAppt || appointment,
        paymentDetails: refreshedAppt?.paymentDetails || appointment.paymentDetails || null,
      };
    }

    if (isAlreadySettled) {
      return {
        success: true,
        verified: true,
        alreadyCompleted: true,
        pending: false,
        terminalFailure: false,
        requiresManualResolution: Boolean(
          appointment.latePaymentNeedsResolution || alreadyPaidTx?.requiresManualResolution
        ),
        canonicalStatus: alreadyPaidTx?.status || appointment.canonicalPaymentStatus || PAYMENT_STATES.CAPTURED,
        paymentStatus: appointment.paymentStatus,
        status: appointment.status,
        slotExpiredNeedsResolution: Boolean(
          appointment.latePaymentNeedsResolution || alreadyPaidTx?.slotExpiredDuringPayment
        ),
        appointment,
        paymentDetails: appointment.paymentDetails || null,
      };
    }

    if (authorizedMatch) {
      const { authorizedPayment, tx: authTx } = authorizedMatch;
      if (authTx && canTransitionPaymentState(authTx.status, PAYMENT_STATES.AUTHORIZED)) {
        authTx.status = PAYMENT_STATES.AUTHORIZED;
        authTx.razorpayPaymentId = authorizedPayment.id;
        await authTx.save();
      }
      return {
        success: false,
        verified: false,
        pending: true,
        terminalFailure: false,
        canonicalStatus: PAYMENT_STATES.AUTHORIZED,
        paymentStatus: 'pending',
        message: "Payment Verification Pending. We're confirming your payment. Please don't pay again.",
      };
    }

    const candidateLinks = [];
    const seenLinkIds = new Set();
    for (const row of transactions) {
      if (row.razorpayPaymentLinkId && !seenLinkIds.has(row.razorpayPaymentLinkId)) {
        seenLinkIds.add(row.razorpayPaymentLinkId);
        candidateLinks.push({ linkId: row.razorpayPaymentLinkId, tx: row });
      }
    }
    if (appointment.razorpayPaymentLinkId && !seenLinkIds.has(appointment.razorpayPaymentLinkId)) {
      seenLinkIds.add(appointment.razorpayPaymentLinkId);
      candidateLinks.push({ linkId: appointment.razorpayPaymentLinkId, tx: latestTx });
    }

    if (client.paymentLink?.fetch) {
      for (const candidateLink of candidateLinks) {
        const link = await client.paymentLink.fetch(candidateLink.linkId);
        if (
          link?.status === 'paid' &&
          link.reference_id === String(candidateLink.tx?._id) &&
          Number(link.amount_paid) === Number(candidateLink.tx?.amountInPaise) &&
          String(link.currency || '').toUpperCase() === this.currency
        ) {
          const paymentObj = {
            id: link.payments?.[0]?.payment_id || `plink_${link.id}`,
            order_id: candidateLink.tx?.razorpayOrderId || appointment.razorpayOrderId || null,
            amount: Number(link.amount_paid),
            currency: link.currency,
            method: 'payment_link',
            status: 'captured',
          };
          return this.settleCapturedAppointmentPayment({
            transaction: candidateLink.tx,
            appointment,
            payment: paymentObj,
            channel: 'payment_link',
            client,
          });
        }
        if (['expired', 'cancelled'].includes(link?.status)) {
          sawExplicitFailure = true;
        } else {
          sawUnknownOrOpenOrder = true;
        }
      }
    }

    const terminalFailure = sawExplicitFailure && !sawUnknownOrOpenOrder;
    return {
      success: false,
      verified: false,
      pending: !terminalFailure,
      terminalFailure,
      canonicalStatus: terminalFailure
        ? PAYMENT_STATES.FAILED
        : latestTx?.status || appointment.canonicalPaymentStatus || PAYMENT_STATES.PENDING,
      paymentStatus: appointment.paymentStatus,
      status: appointment.status,
      message: terminalFailure
        ? 'Gateway reported this payment attempt as failed or cancelled.'
        : "Payment Verification Pending. We're confirming your payment. Please don't pay again.",
    };
  }

  async investigatePaymentRecord(identifier, requester = null, { checkGateway = true } = {}) {
    const cleanId = String(identifier || '').trim();
    if (!cleanId) {
      throw buildError('Payment identifier is required', 400, 'INVALID_IDENTIFIER');
    }

    const requesterId = requester ? String(requester.id || requester.userId || requester._id || '') : '';
    const role = requester?.role || '';
    const isAdmin = ['admin', 'superadmin'].includes(role);
    const isReceptionist = ['receptionist', 'clinic_staff'].includes(role);
    const isPatient = role === 'patient';

    if (!requester || (!isAdmin && !isReceptionist && !isPatient)) {
      throw buildError('Access denied', 403, 'FORBIDDEN');
    }

    const orQuery = [
      { razorpayOrderId: cleanId },
      { razorpayPaymentId: cleanId },
      { razorpayPaymentLinkId: cleanId },
    ];
    if (/^[0-9a-fA-F]{24}$/.test(cleanId)) {
      orQuery.push({ _id: cleanId }, { appointmentId: cleanId });
    }

    const transactions = await PaymentTransaction.find({ $or: orQuery }).sort({ createdAt: -1 }).lean();
    let appointment = null;
    if (transactions[0]?.appointmentId) {
      appointment = await Appointment.findById(transactions[0].appointmentId)
        .select('userId clinicId date time status paymentStatus canonicalPaymentStatus queueNumber tokenNumber razorpayOrderId razorpayPaymentId payment.totalAmount latePaymentNeedsResolution')
        .lean();
    } else if (/^[0-9a-fA-F]{24}$/.test(cleanId)) {
      appointment = await Appointment.findById(cleanId)
        .select('userId clinicId date time status paymentStatus canonicalPaymentStatus queueNumber tokenNumber razorpayOrderId razorpayPaymentId payment.totalAmount latePaymentNeedsResolution')
        .lean();
    } else {
      appointment = await Appointment.findOne({
        $or: [
          { razorpayOrderId: cleanId },
          { razorpayPaymentId: cleanId },
          { razorpayPaymentLinkId: cleanId },
        ],
      })
        .select('userId clinicId date time status paymentStatus canonicalPaymentStatus queueNumber tokenNumber razorpayOrderId razorpayPaymentId payment.totalAmount latePaymentNeedsResolution')
        .lean();
    }

    const PatientCheckoutModel = mongoose.models.PatientCheckout;
    const checkout = PatientCheckoutModel
      ? await PatientCheckoutModel.findOne({
          $or: [
            ...(/^[0-9a-fA-F]{24}$/.test(cleanId) ? [{ _id: cleanId }] : []),
            { linkId: cleanId },
          ],
        }).lean()
      : null;

    if (!transactions.length && !appointment && !checkout) {
      throw buildError('No matching payment or booking record found', 404, 'PAYMENT_RECORD_NOT_FOUND');
    }

    const ownerId =
      appointment?.userId || transactions[0]?.userId || checkout?.userId || null;

    if (isPatient) {
      if (!ownerId || String(ownerId) !== requesterId) {
        throw buildError('Access denied - you do not own this payment record', 403, 'FORBIDDEN');
      }
    } else if (isReceptionist) {
      let staffClinicId = requester?.clinicId ? String(requester.clinicId) : null;
      if (!staffClinicId && requesterId) {
        const staffDoc = await User.findById(requesterId).select('clinicId').lean();
        staffClinicId = staffDoc?.clinicId ? String(staffDoc.clinicId) : null;
      }
      const targetClinicId = appointment?.clinicId
        ? String(appointment.clinicId)
        : transactions[0]?.clinicId
          ? String(transactions[0].clinicId)
          : null;
      if (!staffClinicId || !targetClinicId || staffClinicId !== targetClinicId) {
        throw buildError('Access denied - clinic mismatch', 403, 'FORBIDDEN');
      }
    }

    const relatedOrders = Array.from(
      new Set([
        ...(cleanId.startsWith('order_') ? [cleanId] : []),
        ...transactions.map((t) => t.razorpayOrderId).filter(Boolean),
        ...(appointment?.razorpayOrderId ? [appointment.razorpayOrderId] : []),
      ])
    );

    const webhookEvents = await WebhookEvent.find({
      $or: [
        { entityId: cleanId },
        { paymentId: cleanId },
        ...(relatedOrders.length ? [{ orderId: { $in: relatedOrders } }] : []),
      ],
    })
      .select('eventKey eventName entityId orderId paymentId status processedAt')
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    const gatewaySnapshot = { orders: [], payment: null, errors: [] };
    if (checkGateway) {
      try {
        const client = getReconciliationClient(getRuntimeConfig());
        for (const oid of relatedOrders) {
          try {
            const [orderInfo, orderPayments] = await Promise.all([
              client.orders.fetch(oid).catch(() => null),
              client.orders.fetchPayments(oid).catch(() => ({ items: [] })),
            ]);
            gatewaySnapshot.orders.push({
              orderId: oid,
              status: orderInfo?.status || null,
              amount: orderInfo?.amount ?? null,
              amountPaid: orderInfo?.amount_paid ?? null,
              currency: orderInfo?.currency || 'INR',
              payments: (orderPayments?.items || []).map((p) => ({
                id: p.id,
                status: p.status,
                amount: p.amount,
                currency: p.currency,
                method: p.method,
                errorCode: p.error_code || null,
                errorDescription: p.error_description || null,
              })),
            });
          } catch (err) {
            gatewaySnapshot.errors.push(`order ${oid}: ${err.message}`);
          }
        }
        if (cleanId.startsWith('pay_') && client.payments?.fetch) {
          const payInfo = await client.payments.fetch(cleanId).catch(() => null);
          if (payInfo) {
            gatewaySnapshot.payment = {
              id: payInfo.id,
              orderId: payInfo.order_id,
              status: payInfo.status,
              amount: payInfo.amount,
              currency: payInfo.currency,
              method: payInfo.method,
            };
          }
        }
      } catch (err) {
        gatewaySnapshot.errors.push(err.message);
      }
    }

    // Strict PII-safe projection: never expose email, phone, VPA, bank, notes, or credentials
    return {
      success: true,
      readOnly: true,
      identifier: cleanId,
      appointment: appointment
        ? {
            id: String(appointment._id),
            status: appointment.status,
            paymentStatus: appointment.paymentStatus,
            canonicalPaymentStatus: appointment.canonicalPaymentStatus || null,
            date: appointment.date,
            time: appointment.time,
            queueNumber: appointment.queueNumber || appointment.tokenNumber || null,
            clinicId: appointment.clinicId ? String(appointment.clinicId) : null,
            amount: appointment.payment?.totalAmount ?? null,
            latePaymentNeedsResolution: Boolean(appointment.latePaymentNeedsResolution),
            razorpayOrderId: appointment.razorpayOrderId || null,
            razorpayPaymentId: appointment.razorpayPaymentId || null,
          }
        : null,
      transactions: transactions.map((tx) => ({
        id: String(tx._id),
        purpose: tx.purpose,
        status: tx.status,
        amount: tx.amount,
        amountInPaise: tx.amountInPaise,
        currency: tx.currency,
        razorpayOrderId: tx.razorpayOrderId || null,
        razorpayPaymentId: tx.razorpayPaymentId || null,
        razorpayPaymentLinkId: tx.razorpayPaymentLinkId || null,
        method: tx.method || null,
        channel: tx.channel || null,
        requiresManualResolution: Boolean(tx.requiresManualResolution),
        slotExpiredDuringPayment: Boolean(tx.slotExpiredDuringPayment),
        failureReason: tx.failureReason || null,
        createdAt: tx.createdAt,
        capturedAt: tx.capturedAt || null,
      })),
      checkout: checkout
        ? {
            id: String(checkout._id),
            purpose: checkout.purpose,
            method: checkout.method,
            amount: checkout.amount,
            status: checkout.status,
            linkId: checkout.linkId || null,
            createdAt: checkout.createdAt,
          }
        : null,
      webhookEvents: webhookEvents.map((ev) => ({
        eventKey: ev.eventKey,
        eventName: ev.eventName,
        entityId: ev.entityId || null,
        orderId: ev.orderId || null,
        paymentId: ev.paymentId || null,
        status: ev.status,
        processedAt: ev.processedAt || null,
      })),
      gatewaySnapshot,
      canReconcileAppointment: Boolean(appointment?._id),
    };
  }

  async handleWebhook(rawBody, signature, headers = {}) {
    const cfg = getRuntimeConfig();

    if (!this.verifyWebhookSignature(rawBody, signature, cfg.webhookSecret)) {
      throw buildError('Invalid webhook signature', 401, 'INVALID_WEBHOOK_SIGNATURE');
    }

    const rawString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody);
    const event = JSON.parse(rawString);
    const eventName = event?.event;
    if (!eventName) {
      throw buildError('Missing webhook event name', 400, 'INVALID_WEBHOOK_PAYLOAD');
    }

    const paymentEntity = event.payload?.payment?.entity;
    const orderEntity = event.payload?.order?.entity;
    const linkEntity = event.payload?.payment_link?.entity;
    const refundEntity = event.payload?.refund?.entity;

    const entityId =
      refundEntity?.id || paymentEntity?.id || linkEntity?.id || orderEntity?.id || null;
    const headerEventId =
      headers['x-razorpay-event-id'] || headers['X-Razorpay-Event-Id'] || event.id;
    const fallbackKey = crypto
      .createHash('sha256')
      .update(`${eventName}:${entityId || ''}:${paymentEntity?.status || linkEntity?.status || refundEntity?.status || ''}`)
      .digest('hex');
    const eventKey = headerEventId ? `rzp_evt_${headerEventId}` : `rzp_hash_${fallbackKey}`;

    try {
      await WebhookEvent.create({
        eventKey,
        eventName,
        entityId,
        orderId: paymentEntity?.order_id || orderEntity?.id || null,
        paymentId: paymentEntity?.id || refundEntity?.payment_id || null,
        status: 'processing',
        payloadSummary: {
          event: eventName,
          entityId,
          status:
            refundEntity?.status ||
            paymentEntity?.status ||
            linkEntity?.status ||
            orderEntity?.status ||
            null,
        },
      });
    } catch (err) {
      if (err?.code === 11000) {
        return { received: true, duplicate: true, eventKey };
      }
      throw err;
    }

    let outcomeStatus = 'processed';

    try {
      switch (eventName) {
        case 'payment.captured': {
          const orderId = paymentEntity?.order_id;
          const paymentId = paymentEntity?.id;
          if (!orderId && !paymentId) {
            outcomeStatus = 'ignored';
            break;
          }
          const orClauses = [];
          if (orderId) orClauses.push({ razorpayOrderId: orderId });
          if (paymentId) orClauses.push({ razorpayPaymentId: paymentId });
          const tx = orClauses.length ? await PaymentTransaction.findOne({ $or: orClauses }) : null;
          if (tx) {
            await this.settleCapturedAppointmentPayment({
              transaction: tx,
              payment: paymentEntity,
              channel: tx.channel || 'native_sdk',
            });
          } else if (orderId) {
            const apt = await Appointment.findOne({ razorpayOrderId: orderId });
            if (apt) {
              await this.settleCapturedAppointmentPayment({
                transaction: null,
                appointment: apt,
                payment: paymentEntity,
                channel: 'native_sdk',
              });
            }
          }
          break;
        }

        case 'order.paid': {
          const orderId = orderEntity?.id || paymentEntity?.order_id;
          if (!orderId) {
            outcomeStatus = 'ignored';
            break;
          }
          const resolvedPayment = paymentEntity || {
            id: orderEntity?.notes?.payment_id || `ord_${orderId}`,
            order_id: orderId,
            amount: orderEntity?.amount_paid ?? orderEntity?.amount,
            currency: orderEntity?.currency || 'INR',
            status: 'captured',
            method: 'razorpay',
          };
          const tx = await PaymentTransaction.findOne({ razorpayOrderId: orderId });
          if (tx) {
            await this.settleCapturedAppointmentPayment({
              transaction: tx,
              payment: resolvedPayment,
              channel: tx.channel || 'native_sdk',
            });
          } else if (orderEntity?.notes?.appointmentId) {
            const apt = await Appointment.findById(orderEntity.notes.appointmentId);
            if (apt) {
              await this.settleCapturedAppointmentPayment({
                transaction: null,
                appointment: apt,
                payment: resolvedPayment,
                channel: 'native_sdk',
              });
            }
          }
          break;
        }

        case 'payment_link.paid': {
          if (!linkEntity) {
            outcomeStatus = 'ignored';
            break;
          }
          const tx = await PaymentTransaction.findOne({
            $or: [
              { razorpayPaymentLinkId: linkEntity.id },
              ...(mongoose.isObjectIdOrHexString(linkEntity.reference_id)
                ? [{ _id: linkEntity.reference_id }]
                : []),
            ],
          });

          if (tx) {
            if (
              linkEntity.status === 'paid' &&
              String(linkEntity.currency || '').toUpperCase() === this.currency &&
              Number(linkEntity.amount) === tx.amountInPaise &&
              Number(linkEntity.amount_paid) === tx.amountInPaise
            ) {
              const paymentObj = paymentEntity || {
                id: `plink_${linkEntity.id}`,
                order_id: tx.razorpayOrderId || null,
                amount: Number(linkEntity.amount_paid),
                currency: linkEntity.currency,
                status: 'captured',
                method: 'payment_link',
              };
              await this.settleCapturedAppointmentPayment({
                transaction: tx,
                payment: paymentObj,
                channel: 'payment_link',
              });
            } else {
              outcomeStatus = 'ignored';
            }
          } else if (mongoose.models.PatientCheckout && mongoose.isObjectIdOrHexString(linkEntity.reference_id)) {
            const Checkout = mongoose.models.PatientCheckout;
            const checkout = await Checkout.findOne({ _id: linkEntity.reference_id, method: 'razorpay' });
            if (
              checkout &&
              checkout.linkId === linkEntity.id &&
              linkEntity.status === 'paid' &&
              linkEntity.currency === 'INR' &&
              linkEntity.amount === checkout.amount &&
              linkEntity.amount_paid === checkout.amount
            ) {
              await runWithOptionalTransaction(async (session) => {
                const updated = await Checkout.findOneAndUpdate(
                  { _id: checkout._id, userId: checkout.userId, status: 'pending' },
                  { status: 'confirmed' },
                  { new: true, ...(session ? { session } : {}) }
                );
                if (updated && updated.purpose === 'wallet') {
                  const amountRupees = updated.amount / 100;
                  const user = await User.findOneAndUpdate(
                    { _id: updated.userId, 'walletHistory.referenceId': { $ne: updated._id } },
                    {
                      $inc: { walletBalance: amountRupees },
                      $push: {
                        walletHistory: {
                          type: 'credit',
                          amount: amountRupees,
                          referenceId: updated._id,
                          description: 'Wallet top-up via Razorpay',
                          createdAt: new Date(),
                        },
                      },
                    },
                    { new: true, ...(session ? { session } : {}) }
                  );
                }
              });
            }
          }
          break;
        }

        case 'payment.failed': {
          const orderId = paymentEntity?.order_id;
          if (!orderId) {
            outcomeStatus = 'ignored';
            break;
          }
          const tx = await PaymentTransaction.findOne({ razorpayOrderId: orderId });
          if (tx) {
            if (!canTransitionPaymentState(tx.status, PAYMENT_STATES.FAILED)) {
              outcomeStatus = 'ignored';
              break;
            }
            tx.status = PAYMENT_STATES.FAILED;
            tx.failedAt = new Date();
            tx.failureCode = paymentEntity?.error_code || null;
            tx.failureReason = paymentEntity?.error_description || 'Payment failed';
            await tx.save();
          }

          const apt = await Appointment.findOne({ razorpayOrderId: orderId });
          if (apt && apt.paymentStatus !== 'completed' && !TERMINAL_PAID_STATES.has(apt.canonicalPaymentStatus)) {
            apt.paymentStatus = 'failed';
            apt.canonicalPaymentStatus = PAYMENT_STATES.FAILED;
            if (apt.status === 'pending_payment') {
              apt.status = 'cancelled';
              apt.cancellationReason = 'Payment failed';
              apt.cancelledBy = 'system';
              apt.cancelledAt = new Date();
            }
            await apt.save();
          } else {
            outcomeStatus = 'ignored';
          }
          break;
        }

        case 'refund.created':
        case 'refund.processed':
        case 'refund.failed': {
          if (!refundEntity) {
            outcomeStatus = 'ignored';
            break;
          }
          await this.syncRefundWebhookEvent(eventName, refundEntity);
          break;
        }

        default:
          outcomeStatus = 'ignored';
      }

      await WebhookEvent.updateOne(
        { eventKey },
        { $set: { status: outcomeStatus, processedAt: new Date() } }
      );
      return { received: true, duplicate: false, status: outcomeStatus, eventName };
    } catch (err) {
      await WebhookEvent.deleteOne({ eventKey }).catch(() => {});
      throw err;
    }
  }

  async syncRefundWebhookEvent(eventName, refundEntity) {
    const paymentId = refundEntity.payment_id;
    const refundId = refundEntity.id;
    const refundAmountPaise = Number(refundEntity.amount || 0);
    const tx = await PaymentTransaction.findOne({ razorpayPaymentId: paymentId });

    if (tx) {
      const existingIdx = tx.refunds.findIndex((r) => r.refundId === refundId);
      if (eventName === 'refund.failed') {
        if (existingIdx >= 0) {
          tx.refunds[existingIdx].status = 'failed';
          tx.refunds[existingIdx].failedAt = new Date();
          tx.refunds[existingIdx].failureReason = refundEntity.failure_reason || 'Refund failed';
        }
        const anyProcessed = tx.refunds.some((r) => r.status === 'processed');
        tx.status = anyProcessed
          ? PAYMENT_STATES.PARTIALLY_REFUNDED
          : PAYMENT_STATES.CAPTURED;
      } else {
        const entryStatus = eventName === 'refund.processed' ? 'processed' : 'pending';
        if (existingIdx >= 0) {
          tx.refunds[existingIdx].status = entryStatus;
          if (entryStatus === 'processed') tx.refunds[existingIdx].processedAt = new Date();
        } else {
          tx.refunds.push({
            refundId,
            amountInPaise: refundAmountPaise,
            status: entryStatus,
            createdAt: new Date(),
            processedAt: entryStatus === 'processed' ? new Date() : null,
          });
        }

        const totalProcessedPaise = tx.refunds
          .filter((r) => r.status === 'processed')
          .reduce((sum, r) => sum + Number(r.amountInPaise || 0), 0);
        tx.refundedAmountInPaise = totalProcessedPaise;

        if (eventName === 'refund.processed') {
          tx.status =
            totalProcessedPaise >= tx.amountInPaise
              ? PAYMENT_STATES.REFUNDED
              : PAYMENT_STATES.PARTIALLY_REFUNDED;
        } else if (canTransitionPaymentState(tx.status, PAYMENT_STATES.REFUND_PENDING)) {
          tx.status = PAYMENT_STATES.REFUND_PENDING;
        }
      }
      await tx.save();
    }

    const apt = await Appointment.findOne({ razorpayPaymentId: paymentId });
    if (apt) {
      let nextCanonical = PAYMENT_STATES.REFUND_PENDING;
      if (eventName === 'refund.failed') {
        nextCanonical = PAYMENT_STATES.CAPTURED;
      } else if (eventName === 'refund.processed') {
        const totalPaise = tx?.amountInPaise ?? Math.round((apt.paymentDetails?.amount || 0) * 100);
        nextCanonical =
          refundAmountPaise >= totalPaise
            ? PAYMENT_STATES.REFUNDED
            : PAYMENT_STATES.PARTIALLY_REFUNDED;
      }

      apt.canonicalPaymentStatus = nextCanonical;
      apt.paymentStatus = toLegacyAppointmentPaymentStatus(nextCanonical);
      apt.refundDetails = {
        ...(apt.refundDetails || {}),
        refundId,
        amount: refundAmountPaise / 100,
        status: refundEntity.status || eventName.replace('refund.', ''),
        ...(eventName === 'refund.processed' ? { refundedAt: new Date(), processedAt: new Date() } : {}),
        ...(eventName === 'refund.failed' ? { error: refundEntity.failure_reason || 'Refund failed' } : {}),
      };
      await apt.save();
    }
  }

  async processRefund(appointmentId, reason = 'Appointment cancelled', options = {}) {
    const { amountInPaise = null, requestedBy = null } = options || {};
    const cfg = getRuntimeConfig();

    if (!cfg.useRazorpay && !injectedTestClient) {
      throw buildError(
        'Refund gateway is unavailable because Razorpay is not configured.',
        503,
        'PAYMENT_GATEWAY_UNAVAILABLE'
      );
    }

    const appointment = await Appointment.findById(appointmentId);
    if (!appointment || !appointment.razorpayPaymentId) {
      throw buildError('No captured Razorpay payment found for this appointment', 404, 'PAYMENT_NOT_FOUND');
    }

    if (
      appointment.paymentStatus === 'refunded' ||
      appointment.paymentStatus === 'refund_requested' ||
      [PAYMENT_STATES.REFUND_PENDING, PAYMENT_STATES.REFUNDED].includes(
        appointment.canonicalPaymentStatus
      )
    ) {
      throw buildError('A refund has already been initiated or completed for this appointment', 409, 'DUPLICATE_REFUND');
    }

    if (appointment.paymentStatus !== 'completed') {
      throw buildError('Cannot refund an incomplete payment', 409, 'PAYMENT_NOT_COMPLETED');
    }

    const tx = await PaymentTransaction.findOne({ razorpayPaymentId: appointment.razorpayPaymentId });
    if (tx && (tx.refunds.some((r) => r.status !== 'failed') || tx.status === PAYMENT_STATES.REFUNDED)) {
      throw buildError('Duplicate refund prevented', 409, 'DUPLICATE_REFUND');
    }

    const paidPaise =
      tx?.amountInPaise ?? Math.round(Number(appointment.paymentDetails?.amount || 0) * 100);
    const targetPaise =
      amountInPaise !== null && amountInPaise !== undefined ? Math.round(Number(amountInPaise)) : paidPaise;

    if (!Number.isInteger(targetPaise) || targetPaise <= 0 || targetPaise > paidPaise) {
      throw buildError('Invalid refund amount requested', 400, 'INVALID_REFUND_AMOUNT');
    }

    const client = getGatewayClient(cfg);
    const refund = await client.payments.refund(appointment.razorpayPaymentId, {
      amount: targetPaise,
      notes: {
        reason: reason || 'Appointment cancelled',
        appointmentId: String(appointmentId),
      },
    });

    const isProcessed = refund.status === 'processed';
    const nextCanonical = isProcessed
      ? targetPaise >= paidPaise
        ? PAYMENT_STATES.REFUNDED
        : PAYMENT_STATES.PARTIALLY_REFUNDED
      : PAYMENT_STATES.REFUND_PENDING;

    if (tx) {
      tx.status = nextCanonical;
      tx.refunds.push({
        refundId: refund.id,
        amountInPaise: targetPaise,
        status: isProcessed ? 'processed' : 'pending',
        reason: reason || 'Appointment cancelled',
        initiatedBy: requestedBy || undefined,
        createdAt: new Date(),
        processedAt: isProcessed ? new Date() : null,
      });
      if (isProcessed) {
        tx.refundedAmountInPaise = (tx.refundedAmountInPaise || 0) + targetPaise;
      }
      await tx.save();
    }

    appointment.paymentStatus = toLegacyAppointmentPaymentStatus(nextCanonical);
    appointment.canonicalPaymentStatus = nextCanonical;
    appointment.status = 'cancelled';
    appointment.refundDetails = {
      refundId: refund.id,
      amount: targetPaise / 100,
      reason,
      status: refund.status || 'pending',
      requestedAt: new Date(),
      ...(isProcessed ? { refundedAt: new Date(), processedAt: new Date() } : {}),
    };
    await appointment.save();

    return {
      success: true,
      refundId: refund.id,
      amount: targetPaise / 100,
      amountInPaise: targetPaise,
      status: refund.status || 'pending',
      canonicalStatus: nextCanonical,
    };
  }

  async getPaymentHistory(userId) {
    const transactions = await PaymentTransaction.find({ userId })
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name')
      .sort({ createdAt: -1 })
      .lean();

    if (transactions.length > 0) {
      return transactions.map((tx) => ({
        id: tx.appointmentId || tx._id,
        transactionId: tx._id,
        orderId: tx.razorpayOrderId,
        paymentId: tx.razorpayPaymentId,
        purpose: tx.purpose,
        doctor: tx.doctorId?.name || tx.metadata?.doctorName || 'HealthSync Service',
        specialization: tx.doctorId?.specialization || 'General',
        clinic: tx.clinicId?.name || tx.metadata?.clinicName || null,
        date: tx.metadata?.slotDate || tx.createdAt,
        time: tx.metadata?.slotTime || null,
        amount: tx.amount,
        amountInPaise: tx.amountInPaise,
        currency: tx.currency,
        status: tx.status,
        method: tx.method,
        paidAt: tx.capturedAt,
        refunds: tx.refunds,
      }));
    }

    const appointments = await Appointment.find({
      userId,
      paymentStatus: { $in: ['completed', 'refunded', 'refund_requested', 'failed'] },
    })
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name')
      .sort({ createdAt: -1 });

    return appointments.map((apt) => ({
      id: apt._id,
      doctor: apt.doctorId?.name || 'Unknown',
      specialization: apt.doctorId?.specialization || 'General',
      clinic: apt.clinicId?.name,
      date: apt.date,
      time: apt.time,
      amount: apt.paymentDetails?.amount || apt.payment?.totalAmount || 0,
      currency: apt.paymentDetails?.currency || this.currency,
      status: apt.canonicalPaymentStatus || apt.paymentStatus,
      method: apt.paymentDetails?.method,
      paidAt: apt.paymentDetails?.paidAt,
      refundDetails: apt.refundDetails,
    }));
  }

  getConfig() {
    const cfg = getRuntimeConfig();
    return {
      paymentsEnabled: cfg.useRazorpay,
      keyId: cfg.useRazorpay ? cfg.keyId : null,
      mode: cfg.mode,
      testMode: cfg.mode === 'test',
      liveMode: cfg.isLiveMode,
      isOperational: cfg.isOperational,
      enableLiveWalletTopup: cfg.enableLiveWalletTopup,
      enableLiveDoctorPayouts: cfg.enableLiveDoctorPayouts,
      currency: cfg.currency,
      platformFeePercentage: cfg.platformFeePercentage,
      gstPercentage: cfg.gstPercentage,
    };
  }
}

module.exports = new RazorpayService();
module.exports.getRuntimeConfig = getRuntimeConfig;
module.exports.getGatewayClient = getGatewayClient;
