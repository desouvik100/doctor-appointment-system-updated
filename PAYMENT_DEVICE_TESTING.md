# HealthSync Physical Device Verification & User-Supervised Live Payment Plan

## 1. Pixel 6a Environment & Package Verification

Verified directly via ADB (`adb-2C121JEGR06084-e4VGuZ._adb-tls-connect._tcp`) before and after installation:

- **Device**: Google Pixel 6a (`bluejay`), Android API 36 runtime compatibility (`targetSdk=36`, `minSdk=24`)
- **Application ID**: `com.healthsync.app` (`versionCode=1`, `versionName=1.0.0`, `DEBUGGABLE` variant)
- **Signing Identity Preserved**:
  - Installed Package SHA-256 (`dumpsys package com.healthsync.app`): `B9CB4297F786133C0BA527EF36D95142D91B7AEC99B9C87F3AFE85A335D973AE`
  - Newly Built APK SHA-256 (`apksigner verify --print-certs`): `b9cb4297f786133c0ba527ef36d95142d91b7aec99b9c87f3afe85a335d973ae` (`CN=HealthSync Dev`)
- **Upgrade Method**: In-place update via `adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk` (zero uninstall, app data and Google Sign-In state preserved).
- **Native Modules Verified in APK Build**: `react-native-razorpay@3.0.0` (`com.razorpay:checkout:1.6.41`, `play-services-wallet-18.1.3`) compiled cleanly under React Native `0.88.1` New Architecture (`fabric: true`).
- **UPI App Visibility (`AndroidManifest.xml`)**: Added `<queries>` entries for `upi` scheme, Google Pay, PhonePe, Paytm, BHIM, Slice, CRED, and MobiKwik.

## 2. Observed Device Verification

- **Passed on Pixel 6a**:
  - Updated APK installed cleanly (`Success`) without removing existing app data.
  - Metro bundler (`adb reverse tcp:8081 tcp:8081`) served updated JS bundle (`index.js`) to the app with `fabric: true`.
  - Cold restart rendered Home & Auth flows smoothly without native module crashes, WebView crashes, or JS exceptions.
  - Automated unit/component compilation verified all 14 payment components and 9 updated payment screens compile cleanly under `babel-preset-expo` and pass ESLint with zero errors.
- **Not Yet Executed (Requires Backend Deployment & User Supervision)**:
  - Live real-money Razorpay checkout (UPI Intent, GPay/PhonePe/Paytm, Card, Net Banking) against production Render after deploying updated backend & configuring live keys/webhooks.

## 3. User-Supervised Live Payment Test Script (After Render Deployment)

1. Sign in as a test patient on Pixel 6a (`com.healthsync.app`).
2. Select a doctor/slot (prefer low-fee synthetic consultation) -> verify `ConfirmDetailsScreen` displays 6-hour cancellation policy and exact fee breakdown.
3. On `PaymentScreen`: verify server-calculated breakdown, test coupon input validation, verify UPI app selection opens official native Razorpay checkout sheet (`#00796B` theme).
4. **Cancel test**: Press Android Back / dismiss checkout -> confirm `PaymentFailureScreen` appears without confirming the appointment; tap `Check Payment Status` -> confirm still unpaid.
5. **Live payment test**: Complete ₹X UPI payment in GPay/PhonePe -> verify return to HealthSync shows `PaymentProcessingScreen` -> backend `POST /api/payments/verify` confirms `CAPTURED` -> transitions to `ConfirmationScreen` with verified transaction ID, queue number, and receipt.
6. **Cross-device test**: Book another low-fee slot, select `Pay on Another Device`, share generated payment link to a second device, pay there, and confirm the Pixel 6a updates automatically via foreground/polling reconciliation (`POST /api/payments/:id/reconcile`).
7. **Admin & Webhook check**: Confirm `/api/payments/webhook` received `payment.captured` & `order.paid` with HTTP 200 in Razorpay Dashboard, and verify record appears under `GET /api/admin/payments`.
