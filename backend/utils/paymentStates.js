const PAYMENT_STATES = Object.freeze({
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

const CANONICAL_STATES = Object.values(PAYMENT_STATES);

const TERMINAL_PAID_STATES = new Set([
  PAYMENT_STATES.CAPTURED,
  PAYMENT_STATES.REFUND_PENDING,
  PAYMENT_STATES.PARTIALLY_REFUNDED,
  PAYMENT_STATES.REFUNDED,
]);

const LEGACY_APPOINTMENT_STATUS_MAP = Object.freeze({
  [PAYMENT_STATES.CREATED]: 'pending',
  [PAYMENT_STATES.PENDING]: 'pending',
  [PAYMENT_STATES.AUTHORIZED]: 'pending',
  [PAYMENT_STATES.CAPTURED]: 'completed',
  [PAYMENT_STATES.FAILED]: 'failed',
  [PAYMENT_STATES.CANCELLED]: 'failed',
  [PAYMENT_STATES.REFUND_PENDING]: 'refund_requested',
  [PAYMENT_STATES.PARTIALLY_REFUNDED]: 'refunded',
  [PAYMENT_STATES.REFUNDED]: 'refunded',
});

const LEGACY_PAYMENT_MODEL_STATUS_MAP = Object.freeze({
  [PAYMENT_STATES.CREATED]: 'pending',
  [PAYMENT_STATES.PENDING]: 'processing',
  [PAYMENT_STATES.AUTHORIZED]: 'processing',
  [PAYMENT_STATES.CAPTURED]: 'completed',
  [PAYMENT_STATES.FAILED]: 'failed',
  [PAYMENT_STATES.CANCELLED]: 'failed',
  [PAYMENT_STATES.REFUND_PENDING]: 'completed',
  [PAYMENT_STATES.PARTIALLY_REFUNDED]: 'refunded',
  [PAYMENT_STATES.REFUNDED]: 'refunded',
});

function toLegacyAppointmentPaymentStatus(canonicalState) {
  return LEGACY_APPOINTMENT_STATUS_MAP[canonicalState] || 'pending';
}

function toLegacyPaymentStatus(canonicalState) {
  return LEGACY_PAYMENT_MODEL_STATUS_MAP[canonicalState] || 'pending';
}

function mapLegacyToCanonical(legacyStatus) {
  switch (String(legacyStatus || '').toLowerCase()) {
    case 'completed':
      return PAYMENT_STATES.CAPTURED;
    case 'failed':
      return PAYMENT_STATES.FAILED;
    case 'refund_requested':
      return PAYMENT_STATES.REFUND_PENDING;
    case 'refunded':
      return PAYMENT_STATES.REFUNDED;
    case 'processing':
      return PAYMENT_STATES.PENDING;
    default:
      return PAYMENT_STATES.CREATED;
  }
}

/**
 * Prevents late failure/cancel webhooks from downgrading a captured or refunded payment.
 */
function canTransitionPaymentState(currentState, nextState) {
  if (!CANONICAL_STATES.includes(nextState)) return false;
  if (!currentState || currentState === nextState) return true;

  if (TERMINAL_PAID_STATES.has(currentState)) {
    if (
      nextState === PAYMENT_STATES.CREATED ||
      nextState === PAYMENT_STATES.PENDING ||
      nextState === PAYMENT_STATES.AUTHORIZED ||
      nextState === PAYMENT_STATES.FAILED ||
      nextState === PAYMENT_STATES.CANCELLED
    ) {
      return false;
    }
    if (currentState === PAYMENT_STATES.REFUNDED && nextState !== PAYMENT_STATES.REFUNDED) {
      return false;
    }
  }

  return true;
}

module.exports = {
  PAYMENT_STATES,
  CANONICAL_STATES,
  TERMINAL_PAID_STATES,
  toLegacyAppointmentPaymentStatus,
  toLegacyPaymentStatus,
  mapLegacyToCanonical,
  canTransitionPaymentState,
};
