const mongoose = require('mongoose');
const { CANONICAL_STATES, PAYMENT_STATES } = require('../utils/paymentStates');

const refundEntrySchema = new mongoose.Schema(
  {
    refundId: { type: String, required: true },
    amountInPaise: { type: Number, required: true },
    status: {
      type: String,
      enum: ['created', 'pending', 'processed', 'failed'],
      default: 'pending',
    },
    reason: { type: String, default: '' },
    initiatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    failureReason: { type: String, default: null },
  },
  { _id: false }
);

const paymentTransactionSchema = new mongoose.Schema(
  {
    purpose: {
      type: String,
      enum: ['appointment', 'lab', 'wallet_topup'],
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      default: null,
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      default: null,
      index: true,
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Clinic',
      default: null,
    },
    checkoutId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    idempotencyKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    receipt: {
      type: String,
      required: true,
      unique: true,
    },
    razorpayOrderId: {
      type: String,
      unique: true,
      sparse: true,
    },
    razorpayPaymentId: {
      type: String,
      unique: true,
      sparse: true,
    },
    razorpayPaymentLinkId: {
      type: String,
      unique: true,
      sparse: true,
    },
    razorpayPaymentLinkUrl: {
      type: String,
      default: null,
    },
    razorpaySignatureVerified: {
      type: Boolean,
      default: false,
    },
    amountInPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (v) => Number.isInteger(v) && v >= 0,
        message: 'amountInPaise must be a non-negative integer',
      },
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
      trim: true,
    },
    breakdown: {
      consultationFeePaise: { type: Number, default: 0 },
      platformFeePaise: { type: Number, default: 0 },
      gstPaise: { type: Number, default: 0 },
      discountPaise: { type: Number, default: 0 },
      walletDeductionPaise: { type: Number, default: 0 },
      payablePaise: { type: Number, default: 0 },
      couponCode: { type: String, default: null },
    },
    status: {
      type: String,
      enum: CANONICAL_STATES,
      default: PAYMENT_STATES.CREATED,
      index: true,
    },
    channel: {
      type: String,
      enum: ['native_sdk', 'webview', 'payment_link', 'wallet', 'free'],
      default: 'native_sdk',
    },
    method: { type: String, default: null },
    bank: { type: String, default: null },
    walletName: { type: String, default: null },
    vpa: { type: String, default: null },
    capturedAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    failureCode: { type: String, default: null },
    failureReason: { type: String, default: null },
    cancelledAt: { type: Date, default: null },
    refunds: { type: [refundEntrySchema], default: [] },
    refundedAmountInPaise: { type: Number, default: 0 },
    metadata: {
      doctorName: String,
      clinicName: String,
      consultationType: String,
      slotDate: Date,
      slotTime: String,
      itemIds: [String],
    },
    slotExpiredDuringPayment: { type: Boolean, default: false },
    requiresManualResolution: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

paymentTransactionSchema.index({ userId: 1, createdAt: -1 });
paymentTransactionSchema.index({ appointmentId: 1, status: 1 });
paymentTransactionSchema.index({ status: 1, createdAt: -1 });

module.exports =
  mongoose.models.PaymentTransaction ||
  mongoose.model('PaymentTransaction', paymentTransactionSchema);
