# HealthSync Payment Security Audit

## Critical Defects Found & Remediated

1. **Test-Mode & Unverified Confirmation Bypasses**:
   - *Before*: `razorpayService.verifyPayment()` returned `{ success: true, testMode: true }` when Razorpay was disabled; `paymentRoutes.js` `/create-order`, `/verify`, and `/verify-by-order` included simulated confirmation branches; `RazorpayPaymentScreen.js` navigated directly to `BookingConfirmation` on `healthsync://payment-success` without server verification.
   - *Fix*: Removed production bypasses; [paymentConfig.js](file:///D:/Startup-Project/doctor-appointment-system/backend/config/paymentConfig.js) fails closed (`503 PAYMENT_GATEWAY_UNAVAILABLE`) when production credentials are missing, conflicting, or disabled. `RazorpayPaymentScreen.js` always calls server `POST /api/payments/:appointmentId/reconcile` before confirming.

2. **Broken & Bypassable Webhook Handler**:
   - *Before*: `/api/payments/webhook` in [paymentRoutes.js](file:///D:/Startup-Project/doctor-appointment-system/backend/routes/paymentRoutes.js) mounted `express.raw()` but computed HMAC over `JSON.stringify(req.body)` (a Node `Buffer`), skipped signature checks entirely when `signature` or `webhookSecret` was absent, stored deduplication only in an in-memory `Map`, and lacked `order.paid`, `payment_link.paid`, and `refund.failed` support.
   - *Fix*: Verified HMAC-SHA256 over the exact raw `Buffer` using `crypto.timingSafeEqual`, rejected missing secrets (`503`) and missing/invalid signatures (`401`), persisted idempotency keys in [WebhookEvent.js](file:///D:/Startup-Project/doctor-appointment-system/backend/models/WebhookEvent.js), and guarded all entity queries against empty `orderId`.

3. **Insufficient `verifyPayment` Cross-Checks**:
   - *Before*: `razorpayService.verifyPayment` fetched the Razorpay payment object without validating `payment.order_id`, `payment.amount`, `payment.currency === 'INR'`, `payment.status === 'captured'`, or patient ownership, and used non-constant-time `===` string comparison.
   - *Fix*: Enforced ownership checks, constant-time hex comparison, strict order/payment ID binding, exact integer paise equality (`Number(payment.amount) === expectedPaise`), `INR` currency check, `captured` status requirement (`AUTHORIZED` stays pending), and cross-appointment payment replay prevention.

4. **Client-Supplied Amounts on Lab Orders & Missing Role Checks on Refunds/Invoices**:
   - *Before*: `POST /api/payments/create-lab-order` trusted `req.body.amount` directly from the client; `POST /api/payments/refund` allowed any logged-in patient to bypass the 6-hour policy; `invoiceRoutes.js` endpoints were unauthenticated; `walletRoutes.js` had a `rawAmount` `ReferenceError` on doctor withdrawal requests and non-constant-time comparison on `/add/verify`.
   - *Fix*: Replaced `/create-lab-order` pricing with server-side catalog lookup; restricted `/api/payments/refund` to `['admin', 'receptionist']`; added `verifyToken` + ownership/role checks on all [invoiceRoutes.js](file:///D:/Startup-Project/doctor-appointment-system/backend/routes/invoiceRoutes.js) routes; fixed `rawAmount` and added live eligibility gates (`ENABLE_LIVE_WALLET_TOPUP`, `ENABLE_LIVE_DOCTOR_PAYOUTS`).

5. **Out-of-Order & Double-Spend Protections**:
   - Implemented `canTransitionPaymentState()` in [paymentStates.js](file:///D:/Startup-Project/doctor-appointment-system/backend/utils/paymentStates.js) so late `payment.failed` events cannot overwrite `CAPTURED` or `REFUND_*` states.
   - Added in-flight locks + `idempotencyKey` + conditional MongoDB `findOneAndUpdate` atomic transitions for appointments, coupons, wallet deductions, and refunds.
   - Zero card numbers, CVVs, UPI PINs, banking credentials, or Razorpay secrets are stored in MongoDB, logged, or embedded in mobile bundles.
