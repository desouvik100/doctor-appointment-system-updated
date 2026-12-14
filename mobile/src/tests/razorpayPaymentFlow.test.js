const fs = require('fs');
const path = require('path');
const babel = require('@babel/core');

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  Linking: { openURL: jest.fn(async () => true) },
}));

jest.mock('../utils/runtimeEnv', () => ({ isExpoGo: () => false }));

jest.mock('../config/env', () => ({
  API_URL: 'https://doctor-appointment-system-updated.onrender.com/api',
  API_TIMEOUT: 120000,
}));

const mockApi = {
  get: jest.fn(),
  post: jest.fn(),
};
jest.mock('../services/api/apiClient', () => ({
  __esModule: true,
  default: mockApi,
}));

const mockOpen = jest.fn();
jest.mock(
  'react-native-razorpay',
  () => ({
    __esModule: true,
    default: { open: mockOpen },
  }),
  { virtual: true }
);

const paymentService = require('../services/paymentService');

describe('Mobile Razorpay live checkout and UI compilation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('all redesigned payment components and screens parse cleanly with Babel', () => {
    const filesToParse = [
      'services/paymentService.js',
      'components/common/PendingPayments.js',
      'components/payment/paymentTheme.js',
      'components/payment/PaymentSummaryCard.js',
      'components/payment/FeeBreakdown.js',
      'components/payment/PaymentMethodCard.js',
      'components/payment/WalletBalanceCard.js',
      'components/payment/CouponInput.js',
      'components/payment/PaymentActionButton.js',
      'components/payment/PaymentProcessingScreen.js',
      'components/payment/PaymentSuccessScreen.js',
      'components/payment/PaymentFailureScreen.js',
      'components/payment/PaymentPendingScreen.js',
      'components/payment/TransactionHistoryCard.js',
      'components/payment/RefundStatusCard.js',
      'components/payment/PaymentReceipt.js',
      'components/payment/index.js',
      'screens/booking/PaymentScreen.js',
      'screens/booking/RazorpayPaymentScreen.js',
      'screens/booking/ConfirmDetailsScreen.js',
      'screens/booking/ConfirmationScreen.js',
      'screens/appointments/AppointmentDetailsScreen.js',
      'screens/services/LabTestPaymentScreen.js',
      'screens/services/LabTestConfirmationScreen.js',
      'screens/profile/WalletScreen.js',
      'screens/profile/PaymentMethodsScreen.js',
    ];

    for (const relPath of filesToParse) {
      const fullPath = path.join(__dirname, '..', relPath);
      const source = fs.readFileSync(fullPath, 'utf8');
      expect(() =>
        babel.transformSync(source, {
          filename: fullPath,
          presets: ['babel-preset-expo'],
          ast: false,
          code: false,
        })
      ).not.toThrow();
    }
  });

  test('createOrder forwards idempotencyKey and fails safely when gateway is unavailable', async () => {
    mockApi.post.mockResolvedValueOnce({
      data: {
        success: true,
        orderId: 'order_live_123',
        amount: 525,
        amountInPaise: 52500,
        currency: 'INR',
        keyId: 'rzp_live_public',
      },
    });

    const ok = await paymentService.createOrder('apt_1', 'usr_1', {
      couponCode: 'SAVE10',
      useWallet: true,
      idempotencyKey: 'idem_123',
    });
    expect(ok.success).toBe(true);
    expect(ok.orderId).toBe('order_live_123');
    expect(ok.amountInPaise).toBe(52500);
    expect(mockApi.post).toHaveBeenCalledWith(
      '/payments/create-order',
      expect.objectContaining({
        appointmentId: 'apt_1',
        couponCode: 'SAVE10',
        useWallet: true,
        idempotencyKey: 'idem_123',
      })
    );

    mockApi.post.mockRejectedValueOnce({
      response: { data: { code: 'PAYMENT_GATEWAY_UNAVAILABLE', message: 'Online payments are temporarily unavailable.' } },
    });
    const down = await paymentService.createOrder('apt_1', 'usr_1');
    expect(down.success).toBe(false);
    expect(down.code).toBe('PAYMENT_GATEWAY_UNAVAILABLE');
  });

  test('openNativeCheckout handles success, cancellation, and network interruption safely', async () => {
    mockOpen.mockResolvedValueOnce({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
    const success = await paymentService.openNativeCheckout({
      keyId: 'rzp_live_key',
      orderId: 'order_1',
      amountInPaise: 52500,
    });
    expect(success.status).toBe('GATEWAY_CALLBACK_RECEIVED');
    expect(success.razorpay_payment_id).toBe('pay_1');

    mockOpen.mockRejectedValueOnce({ code: 0, description: 'Payment cancelled by user' });
    const cancelled = await paymentService.openNativeCheckout({
      keyId: 'rzp_live_key',
      orderId: 'order_1',
      amountInPaise: 52500,
    });
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.cancelled).toBe(true);

    mockOpen.mockRejectedValueOnce({ code: 1, description: 'Network timeout while confirming payment' });
    const interrupted = await paymentService.openNativeCheckout({
      keyId: 'rzp_live_key',
      orderId: 'order_1',
      amountInPaise: 52500,
    });
    expect(interrupted.status).toBe('PENDING');
    expect(interrupted.networkInterrupted).toBe(true);
  });

  test('verifyPayment, reconcilePayment and createCrossDevicePaymentLink map server states accurately', async () => {
    mockApi.post.mockResolvedValueOnce({
      data: { success: true, verified: true, canonicalStatus: 'CAPTURED' },
    });
    const v = await paymentService.verifyPayment({
      appointmentId: 'apt_1',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
    expect(v.verified).toBe(true);

    mockApi.post.mockResolvedValueOnce({
      data: { success: true, verified: true, canonicalStatus: 'CAPTURED' },
    });
    const rec = await paymentService.reconcilePayment('apt_1');
    expect(rec.verified).toBe(true);

    mockApi.post.mockResolvedValueOnce({
      data: { success: true, linkId: 'plink_1', url: 'https://rzp.io/i/plink_1', amountInPaise: 52500 },
    });
    const link = await paymentService.createCrossDevicePaymentLink('apt_1');
    expect(link.url).toBe('https://rzp.io/i/plink_1');

    // Transient verification error must map to pending (never premature terminalFailure)
    mockApi.post.mockRejectedValueOnce(new Error('Network timeout'));
    const transientFail = await paymentService.verifyPayment({
      appointmentId: 'apt_1',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
    expect(transientFail.verified).toBe(false);
    expect(transientFail.pending).toBe(true);
    expect(transientFail.terminalFailure).toBe(false);

    // Deterministic signature rejection marks terminalFailure: true
    mockApi.post.mockRejectedValueOnce({
      response: { data: { code: 'INVALID_SIGNATURE', message: 'Invalid signature' } },
    });
    const badSig = await paymentService.verifyPayment({
      appointmentId: 'apt_1',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'bad',
    });
    expect(badSig.terminalFailure).toBe(true);
  });
});
