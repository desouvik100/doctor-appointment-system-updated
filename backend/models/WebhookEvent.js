const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    eventKey: {
      type: String,
      required: true,
      unique: true,
    },
    eventName: {
      type: String,
      required: true,
      index: true,
    },
    entityId: {
      type: String,
      default: null,
      index: true,
    },
    orderId: {
      type: String,
      default: null,
      index: true,
    },
    paymentId: {
      type: String,
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['processing', 'processed', 'ignored'],
      default: 'processing',
    },
    processedAt: {
      type: Date,
      default: null,
    },
    payloadSummary: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports =
  mongoose.models.WebhookEvent || mongoose.model('WebhookEvent', webhookEventSchema);
