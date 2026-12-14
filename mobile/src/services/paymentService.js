import { Linking } from 'react-native';
import apiClient from './api/apiClient';
import { API_URL } from '../config/env';
import { isExpoGo } from '../utils/runtimeEnv';

const BACKEND_URL = API_URL.replace('/api', '');

let RazorpayCheckoutModule = null;
try {
  // Optional require so Jest and Expo Go still load cleanly when native binary is absent.
  const loaded = require('react-native-razorpay');
  RazorpayCheckoutModule = loaded?.default || loaded;
} catch {
  RazorpayCheckoutModule = null;
}

export const PAYMENT_STATES = Object.freeze({
  CREATED: 'CREATED',
  PENDING: 'PENDING',
  AUTHORIZED: 'AUTHORIZED',
  CAPTURED: 'CAPTURED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  REFUND_PENDING: 'REFUND_PENDING',
  PARTIALLY_REFUNDED: 'PARTIALLY_REFUNDED',
  REFUNDED: 'REFUNDED',
});

export const isNativeRazorpayAvailable = () =>
  !isExpoGo() && typeof RazorpayCheckoutModule?.open === 'function';

export const getPaymentConfig = async () => {
  try {
    const response = await apiClient.get('/payments/config');
    const data = response?.data || {};
    return {
      success: true,
      paymentsEnabled: Boolean(data.paymentsEnabled),
      keyId: data.keyId || null,
      mode: data.mode || (data.liveMode ? 'live' : 'test'),
      testMode: Boolean(data.testMode),
      liveMode: Boolean(data.liveMode),
      isOperational: Boolean(data.isOperational),
      enableLiveWalletTopup: Boolean(data.enableLiveWalletTopup),
      currency: data.currency || 'INR',
      platformFeePercentage: data.platformFeePercentage ?? 5,
      gstPercentage: data.gstPercentage ?? 0,
    };
  } catch (e) {
    return {
      success: false,
      paymentsEnabled: false,
      keyId: null,
      testMode: false,
      liveMode: false,
      isOperational: false,
      enableLiveWalletTopup: false,
      currency: 'INR',
      error: e?.message || 'Unable to fetch payment configuration',
    };
  }
};

export const calculatePayment = async (appointmentId, { couponCode, useWallet } = {}) => {
  try {
    const params = {};
    if (couponCode) params.couponCode = couponCode;
    if (useWallet) params.useWallet = 'true';
    const response = await apiClient.get(`/payments/calculate/${appointmentId}`, { params });
    return {
      success: true,
      ...response.data,
    };
  } catch (error) {
    return {
      success: false,
      error: error?.response?.data?.message || error?.message || 'Failed to calculate breakdown',
    };
  }
};

export const createOrder = async (appointmentId, userId, optionsOrCoupon = null) => {
  try {
    const options =
      typeof optionsOrCoupon === 'string'
        ? { couponCode: optionsOrCoupon }
        : optionsOrCoupon || {};

    const response = await apiClient.post('/payments/create-order', {
      appointmentId,
      userId,
      couponCode: options.couponCode || null,
      useWallet: Boolean(options.useWallet),
      idempotencyKey: options.idempotencyKey || null,
      channel: options.channel || (isNativeRazorpayAvailable() ? 'native_sdk' : 'webview'),
    });

    const data = response?.data || {};

    if (data.freeConsultation || data.paidByWallet) {
      return {
        success: true,
        freeConsultation: Boolean(data.freeConsultation),
        paidByWallet: Boolean(data.paidByWallet),
        appointmentId,
        amount: data.amount || 0,
        amountInPaise: 0,
        walletBalance: data.walletBalance,
        status: data.status || PAYMENT_STATES.CAPTURED,
      };
    }

    if (!data.orderId || !data.keyId) {
      throw new Error(data.message || 'Online payments are temporarily unavailable.');
    }

    return {
      success: true,
      transactionId: data.transactionId || null,
      orderId: data.orderId,
      amount: data.amount || 0,
      amountInPaise: data.amountInPaise || Math.round((data.amount || 0) * 100),
      currency: data.currency || 'INR',
      keyId: data.keyId,
      prefill: data.prefill || {},
      breakdown: data.breakdown || {},
      couponApplied: Boolean(data.couponApplied),
      couponDetails: data.couponDetails || null,
      status: data.status || PAYMENT_STATES.CREATED,
    };
  } catch (error) {
    return {
      success: false,
      code: error?.response?.data?.code || 'ORDER_CREATION_FAILED',
      error: error?.response?.data?.message || error?.message || 'Failed to create payment order',
    };
  }
};

export const createCrossDevicePaymentLink = async (appointmentId, couponCode = null) => {
  try {
    const response = await apiClient.post('/payments/create-payment-link', {
      appointmentId,
      couponCode: couponCode || null,
    });
    return {
      success: true,
      ...response.data,
    };
  } catch (error) {
    return {
      success: false,
      code: error?.response?.data?.code || 'PAYMENT_LINK_FAILED',
      error:
        error?.response?.data?.message ||
        error?.message ||
        'Could not create shareable payment link',
    };
  }
};

export const buildRazorpayCheckoutOptions = ({
  keyId,
  orderId,
  amountInPaise,
  currency = 'INR',
  prefill = {},
  description = 'Medical Consultation',
  doctorName = '',
  upiApp = null,
}) => {
  const cleanPrefill = {
    name: prefill.name || '',
    email: prefill.email || '',
    contact: prefill.contact || '',
  };

  const options = {
    description: doctorName ? `${description} - ${doctorName}` : description,
    currency,
    key: keyId,
    amount: String(amountInPaise),
    order_id: orderId,
    name: 'HealthSync',
    prefill: cleanPrefill,
    theme: { color: '#00796B' },
    retry: { enabled: true, max_count: 2 },
  };

  const upiAppPackages = {
    gpay: 'com.google.android.apps.nbu.paisa.user',
    phonepe: 'com.phonepe.app',
    paytm: 'net.one97.paytm',
    bhim: 'in.org.npci.upiapp',
  };

  if (upiApp && upiAppPackages[upiApp]) {
    options.config = {
      display: {
        preferences: {
          show_default_blocks: true,
        },
      },
    };
  }

  return options;
};

export const classifyCheckoutError = (err) => {
  const rawDesc = String(
    err?.description || err?.error?.description || err?.message || ''
  ).toLowerCase();
  const code = err?.code ?? err?.error?.code;

  if (
    code === 0 ||
    code === 2 ||
    rawDesc.includes('cancel') ||
    rawDesc.includes('dismiss') ||
    rawDesc.includes('back') ||
    rawDesc.includes('closed')
  ) {
    return {
      status: PAYMENT_STATES.CANCELLED,
      cancelled: true,
      message: 'Payment was cancelled before completion. No charge was confirmed.',
    };
  }

  if (rawDesc.includes('network') || rawDesc.includes('timeout') || rawDesc.includes('internet')) {
    return {
      status: PAYMENT_STATES.PENDING,
      networkInterrupted: true,
      message:
        'Connection was interrupted during checkout. Let us verify your payment status before trying again.',
    };
  }

  return {
    status: PAYMENT_STATES.FAILED,
    cancelled: false,
    message:
      err?.description ||
      err?.error?.description ||
      err?.message ||
      'Payment could not be completed. Please try again.',
  };
};

export const openNativeCheckout = async (params) => {
  if (!isNativeRazorpayAvailable()) {
    return {
      status: 'UNAVAILABLE',
      unavailable: true,
      message: 'Native Razorpay checkout is unavailable in this build.',
    };
  }

  const options = buildRazorpayCheckoutOptions(params);
  try {
    const response = await RazorpayCheckoutModule.open(options);
    return {
      status: 'GATEWAY_CALLBACK_RECEIVED',
      razorpay_order_id: response?.razorpay_order_id || params.orderId,
      razorpay_payment_id: response?.razorpay_payment_id,
      razorpay_signature: response?.razorpay_signature,
    };
  } catch (err) {
    return classifyCheckoutError(err);
  }
};

export const verifyPayment = async (paymentData) => {
  try {
    const response = await apiClient.post('/payments/verify', paymentData);
    const data = response?.data || {};
    const verified = Boolean(data.verified);
    const terminalFailure = Boolean(data.terminalFailure);

    return {
      success: Boolean(data.success),
      verified,
      pending: data.pending !== undefined ? Boolean(data.pending) : !verified && !terminalFailure,
      terminalFailure,
      canonicalStatus:
        data.canonicalStatus || (verified ? PAYMENT_STATES.CAPTURED : PAYMENT_STATES.PENDING),
      slotExpiredNeedsResolution: Boolean(data.slotExpiredNeedsResolution),
      appointment: data.appointment || null,
      paymentDetails: data.paymentDetails || null,
      message: data.message || '',
    };
  } catch (error) {
    const errData = error?.response?.data || {};
    const code = errData.code || 'VERIFICATION_FAILED';
    const deterministicRejectCodes = new Set([
      'INVALID_SIGNATURE',
      'ORDER_MISMATCH',
      'AMOUNT_MISMATCH',
      'CURRENCY_MISMATCH',
      'PAYMENT_REPLAY',
      'ALREADY_PAID',
    ]);
    const terminalFailure = Boolean(errData.terminalFailure) || deterministicRejectCodes.has(code);
    return {
      success: false,
      verified: false,
      pending: !terminalFailure,
      terminalFailure,
      canonicalStatus: terminalFailure ? PAYMENT_STATES.FAILED : PAYMENT_STATES.PENDING,
      code,
      error:
        errData.message ||
        error?.message ||
        "We're confirming your payment. Please don't pay again.",
    };
  }
};

export const reconcilePayment = async (appointmentId) => {
  try {
    const response = await apiClient.post(`/payments/${appointmentId}/reconcile`);
    const data = response?.data || {};
    const verified = Boolean(data.verified);
    const terminalFailure = Boolean(data.terminalFailure);
    return {
      success: Boolean(data.success),
      verified,
      pending: data.pending !== undefined ? Boolean(data.pending) : !verified && !terminalFailure,
      terminalFailure,
      canonicalStatus: data.canonicalStatus || PAYMENT_STATES.PENDING,
      slotExpiredNeedsResolution: Boolean(data.slotExpiredNeedsResolution),
      appointment: data.appointment || null,
      paymentDetails: data.paymentDetails || null,
      message: data.message || '',
    };
  } catch (error) {
    return {
      success: false,
      verified: false,
      pending: true,
      terminalFailure: false,
      canonicalStatus: PAYMENT_STATES.PENDING,
      error:
        error?.response?.data?.message ||
        error?.message ||
        "We're confirming your payment. Please don't pay again.",
    };
  }
};

export const getPaymentStatus = async (appointmentId) => {
  try {
    const response = await apiClient.get(`/payments/status/${appointmentId}`);
    const data = response?.data || {};

    return {
      success: true,
      canonicalStatus: data.canonicalStatus || PAYMENT_STATES.CREATED,
      paymentStatus: data.paymentStatus || 'pending',
      status: data.status || 'pending',
      queueNumber: data.queueNumber || null,
      orderId: data.orderId || null,
      paymentId: data.paymentId || null,
      amount: data.amount ?? 0,
      currency: data.currency || 'INR',
      method: data.method || null,
      paidAt: data.paidAt || null,
      slotExpiredNeedsResolution: Boolean(data.slotExpiredNeedsResolution),
    };
  } catch (error) {
    return {
      success: false,
      paymentStatus: 'unknown',
      error: error?.response?.data?.message || error?.message,
    };
  }
};

export const getPaymentReceipt = async (appointmentId) => {
  try {
    const response = await apiClient.get(`/payments/receipt/${appointmentId}`);
    return {
      success: true,
      receipt: response.data?.receipt || null,
    };
  } catch (error) {
    return {
      success: false,
      receipt: null,
      error: error?.response?.data?.message || error?.message || 'Unable to load receipt',
    };
  }
};

export const getPaymentHistory = async (userId = null) => {
  try {
    const endpoint = userId ? `/payments/history/${userId}` : '/payments/history';
    const response = await apiClient.get(endpoint);
    const data = response?.data || {};
    return {
      success: true,
      payments: Array.isArray(data.payments) ? data.payments : [],
    };
  } catch (error) {
    return {
      success: false,
      payments: [],
      error: error?.response?.data?.message || error?.message,
    };
  }
};

export const requestRefund = async (appointmentId, reason) => {
  try {
    const response = await apiClient.post('/refunds/request', {
      appointmentId,
      reason,
    });
    const data = response?.data || {};
    return {
      success: Boolean(data.success),
      refundDetails: data.refundDetails || null,
      appointmentCancelled: Boolean(data.appointmentCancelled),
      message: data.message || 'Refund request submitted',
    };
  } catch (error) {
    return {
      success: false,
      error: error?.response?.data?.message || error?.message || 'Refund request failed',
    };
  }
};

export const previewRefund = async (appointmentId) => {
  try {
    const response = await apiClient.get(`/refunds/preview/${appointmentId}`);
    return {
      success: Boolean(response?.data?.success),
      preview: response?.data?.preview || null,
    };
  } catch (error) {
    return {
      success: false,
      preview: null,
      error: error?.response?.data?.message || error?.message,
    };
  }
};

export const validateCoupon = async (code, amount) => {
  try {
    const response = await apiClient.post('/coupons/validate', {
      code: code.trim().toUpperCase(),
      amount,
    });
    const data = response?.data || {};
    return {
      success: Boolean(data.success),
      coupon: data.coupon || null,
      discount: data.discount || 0,
      finalAmount: data.finalAmount,
    };
  } catch (error) {
    return {
      success: false,
      error: error?.response?.data?.message || error?.message || 'Invalid coupon code',
    };
  }
};

export const openExternalPaymentLink = async (url) => {
  if (!url) return { success: false, error: 'Invalid payment URL' };
  try {
    await Linking.openURL(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error?.message || 'Unable to open payment link' };
  }
};

export const getCheckoutFallbackUrl = (orderId, appointmentId, params = {}) => {
  const qs = new URLSearchParams({
    appointmentId: appointmentId || '',
    ...(params.doctorName ? { doctorName: params.doctorName } : {}),
    ...(params.method ? { method: params.method } : {}),
    ...(params.upiApp ? { upiApp: params.upiApp } : {}),
  });
  return `${BACKEND_URL}/api/payments/mobile-checkout/${orderId}?${qs.toString()}`;
};

export default {
  PAYMENT_STATES,
  isNativeRazorpayAvailable,
  getPaymentConfig,
  calculatePayment,
  createOrder,
  createCrossDevicePaymentLink,
  buildRazorpayCheckoutOptions,
  classifyCheckoutError,
  openNativeCheckout,
  verifyPayment,
  reconcilePayment,
  getPaymentStatus,
  getPaymentReceipt,
  getPaymentHistory,
  requestRefund,
  previewRefund,
  validateCoupon,
  openExternalPaymentLink,
  getCheckoutFallbackUrl,
};
