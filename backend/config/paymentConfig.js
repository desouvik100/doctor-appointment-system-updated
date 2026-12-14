const PLACEHOLDER_PATTERNS = [
  /your_/i,
  /placeholder/i,
  /changeme/i,
  /^rzp_(live|test)_your_/i,
];

function isPlaceholder(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

function validatePaymentConfiguration(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || 'development').toLowerCase();
  const isProduction = nodeEnv === 'production';
  const requestedEnabledRaw = env.USE_RAZORPAY_PAYMENTS;
  const requestedEnabled = requestedEnabledRaw === 'true';
  const keyId = typeof env.RAZORPAY_KEY_ID === 'string' ? env.RAZORPAY_KEY_ID.trim() : '';
  const keySecret = typeof env.RAZORPAY_KEY_SECRET === 'string' ? env.RAZORPAY_KEY_SECRET.trim() : '';
  const webhookSecret =
    typeof env.RAZORPAY_WEBHOOK_SECRET === 'string' ? env.RAZORPAY_WEBHOOK_SECRET.trim() : '';

  const isLiveKey = keyId.startsWith('rzp_live_');
  const isTestKey = keyId.startsWith('rzp_test_');
  const validKeyPrefix = isLiveKey || isTestKey;

  const detectedMode = isLiveKey ? 'live' : isTestKey ? 'test' : '';
  const modeRaw = typeof env.RAZORPAY_MODE === 'string' ? env.RAZORPAY_MODE.trim().toLowerCase() : '';
  const razorpayMode = modeRaw || detectedMode || 'test';

  const errors = [];

  if (keyId && !validKeyPrefix) {
    errors.push('RAZORPAY_KEY_ID must begin with rzp_live_ or rzp_test_.');
  }
  if (modeRaw && !['live', 'test'].includes(modeRaw)) {
    errors.push('RAZORPAY_MODE must be either "live" or "test".');
  }
  if (razorpayMode === 'live' && isTestKey) {
    errors.push('Conflicting Razorpay configuration: RAZORPAY_MODE is "live" with a test key.');
  }
  if (razorpayMode === 'test' && isLiveKey) {
    errors.push('Conflicting Razorpay configuration: RAZORPAY_MODE is "test" with a live key.');
  }

  const hasKeys = !isPlaceholder(keyId) && !isPlaceholder(keySecret) && validKeyPrefix;

  if (isProduction) {
    if (!requestedEnabled) {
      errors.push('USE_RAZORPAY_PAYMENTS must be "true" in production.');
    }
    if (razorpayMode !== 'live') {
      errors.push('RAZORPAY_MODE must be "live" in production.');
    }
    if (!isLiveKey || isPlaceholder(keyId)) {
      errors.push('Production requires a valid live RAZORPAY_KEY_ID (rzp_live_...).');
    }
    if (isPlaceholder(keySecret)) {
      errors.push('Production requires RAZORPAY_KEY_SECRET.');
    }
    if (isPlaceholder(webhookSecret)) {
      errors.push('Production requires RAZORPAY_WEBHOOK_SECRET.');
    }
  } else if (requestedEnabled && !hasKeys && nodeEnv !== 'test') {
    errors.push('USE_RAZORPAY_PAYMENTS is "true" but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are missing or placeholders.');
  }

  const isOperational =
    errors.length === 0 &&
    requestedEnabled &&
    hasKeys &&
    (!isProduction || (razorpayMode === 'live' && isLiveKey && !isPlaceholder(webhookSecret)));

  const allowSimulatedFallback =
    !isProduction && razorpayMode !== 'live' && requestedEnabledRaw === 'false';

  const enableLiveWalletTopup =
    !isProduction && !isLiveKey && razorpayMode !== 'live'
      ? env.ENABLE_LIVE_WALLET_TOPUP !== 'false'
      : env.ENABLE_LIVE_WALLET_TOPUP === 'true';

  const enableLiveDoctorPayouts =
    !isProduction && !isLiveKey && razorpayMode !== 'live'
      ? env.ENABLE_LIVE_DOCTOR_PAYOUTS !== 'false'
      : env.ENABLE_LIVE_DOCTOR_PAYOUTS === 'true';

  return {
    nodeEnv,
    isProduction,
    useRazorpayPayments: isOperational,
    razorpayMode,
    isLiveMode: razorpayMode === 'live' && isLiveKey,
    keyId: hasKeys ? keyId : null,
    keySecret: hasKeys ? keySecret : null,
    webhookSecret: !isPlaceholder(webhookSecret) ? webhookSecret : null,
    allowSimulatedFallback,
    enableLiveWalletTopup,
    enableLiveDoctorPayouts,
    isOperational,
    errors,
    currency: (env.CURRENCY || 'INR').toUpperCase(),
    platformFeePercentage: Number.isFinite(parseFloat(env.PLATFORM_FEE_PERCENTAGE))
      ? parseFloat(env.PLATFORM_FEE_PERCENTAGE)
      : 5,
    gstPercentage: Number.isFinite(parseFloat(env.GST_PERCENTAGE))
      ? parseFloat(env.GST_PERCENTAGE)
      : 0,
  };
}

const config = validatePaymentConfiguration(process.env);

if (config.errors.length > 0 && config.nodeEnv !== 'test') {
  console.error('❌ Payment configuration validation errors:');
  for (const msg of config.errors) {
    console.error(`   - ${msg}`);
  }
}

module.exports = {
  USE_RAZORPAY_PAYMENTS: config.useRazorpayPayments,
  RAZORPAY_KEY_ID: config.keyId,
  RAZORPAY_KEY_SECRET: config.keySecret,
  RAZORPAY_WEBHOOK_SECRET: config.webhookSecret,
  RAZORPAY_MODE: config.razorpayMode,
  IS_LIVE_MODE: config.isLiveMode,
  IS_OPERATIONAL: config.isOperational,
  CONFIG_ERRORS: config.errors,
  ALLOW_SIMULATED_FALLBACK: config.allowSimulatedFallback,
  ENABLE_LIVE_WALLET_TOPUP: config.enableLiveWalletTopup,
  ENABLE_LIVE_DOCTOR_PAYOUTS: config.enableLiveDoctorPayouts,

  USE_PAYU_PAYMENTS: process.env.USE_PAYU_PAYMENTS === 'true',
  PAYU_MERCHANT_KEY: process.env.PAYU_MERCHANT_KEY,
  PAYU_MERCHANT_SALT: process.env.PAYU_MERCHANT_SALT,
  PAYU_AUTH_HEADER: process.env.PAYU_AUTH_HEADER,
  PAYU_MODE: process.env.PAYU_MODE || 'test',
  PAYU_BASE_URL:
    process.env.PAYU_MODE === 'live' ? 'https://secure.payu.in' : 'https://test.payu.in',

  CURRENCY: config.currency,
  PLATFORM_FEE_PERCENTAGE: config.platformFeePercentage,
  GST_PERCENTAGE: config.gstPercentage,

  FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',
  BACKEND_URL: process.env.BACKEND_URL || 'http://localhost:5000',
  validatePaymentConfiguration,
};
