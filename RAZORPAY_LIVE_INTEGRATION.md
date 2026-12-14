# HealthSync Razorpay Live Payment Integration

## 1. Architecture Overview

HealthSync's payment pipeline uses server-authoritative order creation, strict cryptographic signature verification, Gateway API cross-checking, durable webhook deduplication, and integer-paise arithmetic across all payable flows:

- **Mobile Checkout Entry**: [mobile/src/services/paymentService.js](file:///D:/Startup-Project/doctor-appointment-system/mobile/src/services/paymentService.js) uses the official `react-native-razorpay` (`^3.0.0`, wrapping `com.razorpay:checkout:1.6.41`) Android SDK when running on a native development or release build, with an authenticated server-rendered WebView fallback in [RazorpayPaymentScreen.js](file:///D:/Startup-Project/doctor-appointment-system/mobile/src/screens/booking/RazorpayPaymentScreen.js) and shareable cross-device Payment Links (`POST /api/payments/create-payment-link`).
- **Server-Authoritative Order Creation**: `POST /api/payments/create-order` and [razorpayService.js](file:///D:/Startup-Project/doctor-appointment-system/backend/services/razorpayService.js) ignore all client-submitted amounts and recompute fees in integer paise (`calculateAuthoritativeAmountsInPaise` in [consultationFee.js](file:///D:/Startup-Project/doctor-appointment-system/backend/utils/consultationFee.js)) using trusted Doctor, Clinic, Coupon, WalletBalance, and Lab Catalog records.
- **Persistent Transaction & State Machine**: [PaymentTransaction.js](file:///D:/Startup-Project/doctor-appointment-system/backend/models/PaymentTransaction.js) and [paymentStates.js](file:///D:/Startup-Project/doctor-appointment-system/backend/utils/paymentStates.js) enforce canonical states:
  `CREATED`, `PENDING`, `AUTHORIZED`, `CAPTURED`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `PARTIALLY_REFUNDED`, `REFUNDED`, synchronized with legacy `Appointment.paymentStatus`.
- **Verification & Webhooks**: `POST /api/payments/verify`, `POST /api/payments/:appointmentId/reconcile`, and `POST /api/payments/webhook` verify HMAC-SHA256 signatures via `crypto.timingSafeEqual` (using the unparsed raw `Buffer` on webhooks), fetch live order/payment status from Razorpay APIs, deduplicate deliveries in MongoDB ([WebhookEvent.js](file:///D:/Startup-Project/doctor-appointment-system/backend/models/WebhookEvent.js)), and guard state transitions monotonically so out-of-order failure webhooks cannot overwrite captured payments.

## 2. Production Environment Configuration

Implemented in [paymentConfig.js](file:///D:/Startup-Project/doctor-appointment-system/backend/config/paymentConfig.js) (`validatePaymentConfiguration`):

| Variable | Live Production Value | Validation Rule |
|---|---|---|
| `NODE_ENV` | `production` | Enables strict live checks |
| `USE_RAZORPAY_PAYMENTS` | `true` | Must be `"true"` in production; simulated bypass is disabled |
| `RAZORPAY_MODE` | `live` | Must match `rzp_live_` key prefix |
| `RAZORPAY_KEY_ID` | `rzp_live_...` | Public Key ID; rejected if `rzp_test_` or placeholder |
| `RAZORPAY_KEY_SECRET` | Server secret | Never exposed to mobile, API, logs, or docs |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook secret | Required in production for raw-body verification |
| `ENABLE_LIVE_WALLET_TOPUP` | `false` (default) | Gates live wallet funding pending merchant eligibility |
| `ENABLE_LIVE_DOCTOR_PAYOUTS` | `false` (default) | Gates automated live doctor payouts pending eligibility |

## 3. Supported Flows & Queue Safety

1. **Doctor Consultations (In-Clinic & Online)**: Server assigns queue token on `POST /api/appointments` inside a conflict-checked transaction, creates an idempotent Razorpay order (`createOrder`), confirms strictly after verified `CAPTURED` status, and handles post-slot-expiry captures safely via `latePaymentNeedsResolution` recovery flagging when another patient booked the expired slot.
2. **Lab Test Bookings & Wallet Checkout**: [patientCheckoutRoutes.js](file:///D:/Startup-Project/doctor-appointment-system/backend/routes/patientCheckoutRoutes.js) and `/api/payments/create-lab-order` validate lab catalog item IDs and compute paise server-side.
3. **Cross-Device Payments**: Bound `payment_link` tied to a single `PaymentTransaction` without leaking patient medical details to external payers; capturing via any channel locks duplicate charges across other channels.
4. **Refunds**: [refundPolicyService.js](file:///D:/Startup-Project/doctor-appointment-system/backend/services/refundPolicyService.js) preserves the active 6-hour full-refund rule (`fullRefundHours: 6`) and delegates gateway refunds to `razorpayService.processRefund` with duplicate-refund prevention (`409 DUPLICATE_REFUND`) and webhook tracking (`refund.created`, `refund.processed`, `refund.failed`).
