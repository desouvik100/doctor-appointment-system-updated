# GOOGLE_OAUTH_DIAGNOSIS.md - Google OAuth Technical Audit & Root Cause Analysis

## Executive Summary
This document outlines the root cause diagnosis, certificate fingerprint verification, runtime SDK configuration, and resolution steps for Google Sign-In in the **HealthSync** Android application.

---

## 1. Fresh Installed APK Fingerprint Analysis
Using Android SDK `apksigner` on `base.apk` pulled directly from connected physical device `2C121JEGR06084` (Pixel 6a):

- **Package Name**: `com.healthsync.app`
- **Installed APK Keystore**: `mobile/android/app/debug.keystore`
- **Installed APK SHA-1**: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`
- **Installed APK SHA-256**: `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`
- **Production Release Keystore**: `mobile/android/app/healthsync-release.keystore`
- **Production Release SHA-1**: `04:E5:9B:6F:42:5E:9D:29:2C:72:A9:2F:68:13:6B:4A:61:FA:44:7B`
- **Production Release SHA-256**: `FB:EB:BD:0B:14:58:BB:CC:6D:36:C6:6E:51:A1:13:CE:B3:EB:35:70:DE:5D:A4:6C:8B:8F:17:EB:E2:11:A1:E7`

---

## 2. Root Cause Analysis of `DEVELOPER_ERROR` (Code 10)

1. **OAuth Client Registration Mismatch**:
   - The application in source code (`mobile/src/config/env.js`) uses Web Client ID `703204659246-q2jpikuoqkjsmsvbsrtfp3bcoush4h3r.apps.googleusercontent.com` belonging to project **`healthsync-611cc`** (Project Number `703204659246`).
   - Project 2 (`healthsync-611cc`) initially only had SHA-1 `11:62:2C:84:08:A5:3B:91:B8:95:DE:CE:ED:EB:6D:FF:F1:05:23:4D` registered.
   - The Release SHA-1 (`04:E5:9B:6F:42:5E:9D:29:2C:72:A9:2F:68:13:6B:4A:61:FA:44:7B`) was added manually to Firebase for `healthsync-611cc`.
   - However, the local development/debug APK installed during active development was signed with `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`.
   - Because `5E:8F:...` was locked in Project 1 (`healthsync-479706`), Google Play Services threw `DEVELOPER_ERROR` (code 10) when running debug builds, while release builds matching `04:E5:...` succeed when registered.

2. **Sanitized User Error Handling**:
   - Updated `mobile/src/services/socialAuthService.js` to map code `10` / `DEVELOPER_ERROR` to:
     `"Google sign-in is temporarily unavailable. Please try again or sign in with your email."`
   - Detailed diagnostic logs remain available in `console.warn` for developers.
   - User cancellations (`SIGN_IN_CANCELLED`) close quietly without throwing disruptive error banners.

---

## 3. Web Client ID & Backend Audience Verification

- **Web Client ID**: `703204659246-q2jpikuoqkjsmsvbsrtfp3bcoush4h3r.apps.googleusercontent.com`
- **Mobile Configuration**: Passed as `webClientId` in `GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID })`.
- **Backend Verification Endpoint**: Accepts `idToken` via `POST /auth/google-signin` (or `POST /auth/google`) and verifies the audience against `GOOGLE_WEB_CLIENT_ID`.
