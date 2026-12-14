# HealthSync Live Payment Deployment Checklist

## 1. Render Backend Environment Variables

Configure these exact environment variables in the Render Dashboard for service `healthsync-backend` ([render.yaml](file:///D:/Startup-Project/doctor-appointment-system/render.yaml), `autoDeploy: true`, `healthCheckPath: /api/health`):

- `NODE_ENV=production`
- `USE_RAZORPAY_PAYMENTS=true`
- `RAZORPAY_MODE=live`
- `RAZORPAY_KEY_ID=<your rzp_live_... key id>`
- `RAZORPAY_KEY_SECRET=<your live key secret>`
- `RAZORPAY_WEBHOOK_SECRET=<your live webhook signing secret>`
- `CURRENCY=INR`
- `PLATFORM_FEE_PERCENTAGE=5` (or your configured integer/decimal rate)
- `GST_PERCENTAGE=0` (or configured tax percentage)
- `BACKEND_URL=https://doctor-appointment-system-updated.onrender.com`
- Optional gated flags (keep `false` or unset until merchant eligibility is verified in Razorpay Dashboard):
  - `ENABLE_LIVE_WALLET_TOPUP=false`
  - `ENABLE_LIVE_DOCTOR_PAYOUTS=false`

## 2. Razorpay Live Dashboard Webhook Configuration

Verified route mounts in [server.js](file:///D:/Startup-Project/doctor-appointment-system/backend/server.js):
- `app.use('/api/payments', require('./routes/paymentRoutes'))`
- `app.use('/api/patient-checkout', require('./routes/patientCheckoutRoutes'))`
- Both paths skip `express.json()` in `server.js` so `express.raw()` receives the exact unparsed JSON bytes for HMAC verification.

**Primary Webhook URL**:
`https://doctor-appointment-system-updated.onrender.com/api/payments/webhook`

**Secondary Checkout / Lab & Wallet Payment Link Webhook URL**:
`https://doctor-appointment-system-updated.onrender.com/api/patient-checkout/webhook`

**Required Event Subscriptions (Razorpay Live Mode)**:
1. `payment.captured`
2. `payment.failed`
3. `order.paid`
4. `payment_link.paid`
5. `refund.created`
6. `refund.processed`
7. `refund.failed`

Use the exact same Webhook Secret value entered into Render's `RAZORPAY_WEBHOOK_SECRET`.

## 3. Git Review & Selective Staging List

Current branch: `main` (currently `0` ahead / `0` behind `origin/main` at `bea6806`).

**Excluded Files (DO NOT COMMIT)**:
- `mobile/android/.gitignore`
- `mobile/android/app/build.gradle`
- `mobile/android/build.gradle`
- `mobile/android/local.properties`
- Any `.env*`, keystores (`*.keystore`, `*.jks`), `keystore.properties`, or generated `*.apk`

**Selective Staging & Push Commands (Run Only After Explicit User Approval)**:

```powershell
git add -- `
  RAZORPAY_LIVE_INTEGRATION.md `
  PAYMENT_SECURITY_AUDIT.md `
  PAYMENT_UI_AUDIT.md `
  PAYMENT_DEVICE_TESTING.md `
  PAYMENT_DEPLOYMENT_CHECKLIST.md `
  backend/config/paymentConfig.js `
  backend/jobs/appointmentJobs.js `
  backend/middleware/profileCompletionMiddleware.js `
  backend/models/Appointment.js `
  backend/models/PaymentTransaction.js `
  backend/models/User.js `
  backend/models/WebhookEvent.js `
  backend/routes/adminBillingRoutes.js `
  backend/routes/appointmentRoutes.js `
  backend/routes/authRoutes.js `
  backend/routes/invoiceRoutes.js `
  backend/routes/patientCheckoutRoutes.js `
  backend/routes/paymentRoutes.js `
  backend/routes/refundRoutes.js `
  backend/routes/userRoutes.js `
  backend/routes/walletRoutes.js `
  backend/services/invoiceService.js `
  backend/services/razorpayService.js `
  backend/services/refundPolicyService.js `
  backend/tests/googleRegistration.test.js `
  backend/tests/razorpayLivePayment.test.js `
  backend/utils/consultationFee.js `
  backend/utils/paymentStates.js `
  mobile/package.json `
  mobile/package-lock.json `
  mobile/plugins/withHealthSyncAndroid.js `
  mobile/android/app/proguard-rules.pro `
  mobile/android/app/src/main/AndroidManifest.xml `
  mobile/src/components/common/PendingPayments.js `
  mobile/src/components/payment/ `
  mobile/src/context/UserContext.js `
  mobile/src/navigation/AppNavigator.js `
  mobile/src/navigation/RoleBasedNavigator.js `
  mobile/src/screens/appointments/AppointmentDetailsScreen.js `
  mobile/src/screens/auth/CompleteProfileScreen.js `
  mobile/src/screens/auth/LinkGoogleAccountScreen.js `
  mobile/src/screens/auth/LoginScreen.js `
  mobile/src/screens/auth/RegisterScreen.js `
  mobile/src/screens/booking/ConfirmDetailsScreen.js `
  mobile/src/screens/booking/ConfirmationScreen.js `
  mobile/src/screens/booking/PaymentScreen.js `
  mobile/src/screens/booking/RazorpayPaymentScreen.js `
  mobile/src/screens/profile/PaymentMethodsScreen.js `
  mobile/src/screens/profile/WalletScreen.js `
  mobile/src/screens/services/LabTestConfirmationScreen.js `
  mobile/src/screens/services/LabTestPaymentScreen.js `
  mobile/src/services/api/apiClient.js `
  mobile/src/services/api/walletService.js `
  mobile/src/services/paymentService.js `
  mobile/src/services/socialAuthService.js `
  mobile/src/tests/googleSignUpFlow.test.js `
  mobile/src/tests/razorpayPaymentFlow.test.js

git diff --cached --stat
git commit -m "Harden Google registration, payment security, live Razorpay SDK, and payment UI"
git push origin main
```

## 4. Rollback Procedure

1. In Render Dashboard, trigger **Manual Deploy -> Deploy previous commit (`bea6806`)** or revert on Git (`git revert <commit> && git push origin main`).
2. During any emergency payment incident, temporarily set `USE_RAZORPAY_PAYMENTS=false` in Render with `NODE_ENV=production` — [paymentConfig.js](file:///D:/Startup-Project/doctor-appointment-system/backend/config/paymentConfig.js) fails closed (`503 PAYMENT_GATEWAY_UNAVAILABLE`) so zero fake confirmations or unpaid bookings can be created.
3. For Android release APKs/AABs, build release binaries with `mobile/android/keystore.properties` (never committed) using the `-keep class com.razorpay.**` ProGuard rules in [proguard-rules.pro](file:///D:/Startup-Project/doctor-appointment-system/mobile/android/app/proguard-rules.pro).
