# HealthSync Pro account flows

Prepared from patient-services commit `e4876d6` on branch `fix/pro-account-flows`. No remote branch, deployment or GitHub main branch was changed.

## Behaviour

| Portal | Registration | Password recovery |
| --- | --- | --- |
| Patient | Existing email OTP registration remains available | Email, OTP verification, new password, return to patient login |
| Doctor | Professional details, active clinic selection, email OTP, pending application, administrator approval | Role-specific email OTP, new password, return to doctor login; also supports accounts awaiting initial password setup |
| Staff | Name, phone, active clinic selection, email OTP, pending application, administrator approval | Role-specific email OTP, new password, return to staff login |
| Admin | Administrator provisioning only; no public signup | Role-specific email OTP, new password, return to admin login |

OTP verification here is for registration and recovery. It is not passwordless login or a second factor on every login. Nonfunctional doctor ID-card, biometric and OTP-login buttons have been replaced by the registration action.

Pending or rejected accounts do not become approved when their password is reset. Administrators must confirm the applicant's identity, credentials and clinic assignment before approval. New mobile staff applications retain the requested clinic so the existing admin approval action can complete the process. Older staff applications without a clinic must have one assigned by the approving administrator.

## Changed files

| Files | Fix |
| --- | --- |
| `backend/routes/accountFlowRoutes.js` | Role-specific send, verify and complete recovery routes; doctor/staff registration challenges; verified doctor applications; validation and neutral unknown-account recovery responses |
| `backend/routes/authRoutes.js` | Mount account flows; validate and retain staff clinic selection while keeping pending approval |
| `backend/routes/doctorRoutes.js` | Require proof for public registration, preserve authenticated admin provisioning, exclude pending doctors from public discovery and change its cache key |
| `backend/routes/receptionistRoutes.js` | Restrict pending list, approval, rejection and doctor assignment to admins; require active clinic before approval; restrict rejection update to a receptionist |
| `backend/services/auditService.js` | Persist doctor/staff approval and rejection records using the actual AuditLog schema and authenticated actor |
| `backend/models/User.js`, `backend/models/Doctor.js` | Remove conflicting nonunique email indexes; retain the email fields' unique indexes |
| `frontend/src/components/DoctorAuth.js` | Add email verification to web doctor registration so the strengthened API does not strand web users |
| `mobile/src/screens/auth/AccountFlowScreen.js` | Shared registration/recovery forms, real server verification, resend timer, editable details, loading/error states, approval confirmation and correct portal return |
| `mobile/src/navigation/AppNavigator.js` | Route patient recovery and Pro account actions to the new flow |
| `mobile/src/screens/auth/DoctorLoginScreen.js`, `StaffLoginScreen.js`, `AdminLoginScreen.js` | Wire recovery links, doctor/staff application links and accurate email labels; explain admin provisioning |
| `mobile/src/components/common/Button.js` | Accept both existing `title` props and child labels so auth buttons display their text |
| `mobile/src/services/api/apiClient.js` | Return expected auth validation failures to forms without a React Native development error overlay |
| `backend/tests/accountFlows.integration.cjs`, `mobile/src/tests/sessionRefresh.test.js` | Add role-flow, authorization, OTP lifecycle, audit and error-handling coverage |

The existing OTP service provides hashed codes, ten-minute expiry, five failed verification attempts and one-use proofs. The existing credential service hashes passwords and updates the session-revocation timestamp. The new flows reuse both services.

## Configuration and validation

Validation completed on 10 December 2026:

- Backend Jest: 28 suites, 418 tests passed, including payment regression coverage.
- Authentication integration: 18 tests passed against isolated MongoDB 7.0.24, including the existing patient/session suite and new role-flow suite.
- Mobile Jest: 2 suites, 7 tests passed.
- Expo: Android and iOS Hermes exports passed, approximately 6.8 MB each.
- All 17 changed JavaScript files parsed; Git whitespace check passed with CRLF handling enabled.
- Actual email delivery, real-device interaction, and live deployment were not exercised.

Configure the backend's existing email provider: `RESEND_API_KEY` and an authorized `RESEND_FROM_EMAIL`, or `EMAIL_USER` and `EMAIL_PASS` for SMTP. Keep credentials on the backend. The mobile app must point to that backend; this branch does not change your local API URL, Razorpay settings, home-screen conflict resolution or unified queue service.

Tests use isolated local MongoDB databases and a fake email transport that issues real database-backed challenges. They do not send real email. Run the authentication integration tests with an isolated local MongoDB server:

```cmd
cd backend
set AUTH_TEST_MONGO_URI=mongodb://127.0.0.1:27018
node --test tests/accountFlows.integration.cjs tests/authentication.integration.cjs
```

The test runner deletes only its randomly named test databases. Do not point it at production.

Before production deployment, verify actual email delivery, Android/iOS keyboard and autofill behaviour, signup approval on the intended clinic, and login after reset on a real device. Expo exports validate bundling, not these device or delivery behaviours.

## Integrating into the Windows project

Your last shared status showed unresolved conflicts in `backend/routes/paymentRoutes.js`, `mobile/src/config/env.js` and `mobile/src/screens/home/HomeScreen.js`. Those local conflicts must be resolved and your existing queue work saved before merging another branch. Do not reset, clean or select one entire side merely to make Git proceed. Do not use `git add .`: the earlier status also contained unrelated untracked files named `cd`, `cls`, `git`, `main` and `FETCH_HEAD`.

Once `git status --short` is clean, extract the downloaded ZIP and import the branch:

```cmd
cd /d D:\Startup-Project\doctor-appointment-system
tar -xf "%USERPROFILE%\Downloads\HealthSync-pro-account-flows.zip" -C "%TEMP%"
git fetch "%TEMP%\HealthSync-pro-account-flows.bundle" refs/heads/fix/pro-account-flows:refs/heads/review/pro-account-flows
git switch -c review/pro-account-integration
git merge --no-ff review/pro-account-flows
```

If Git reports conflicts, stop there and inspect them; preserve your local booking/queue work. The bundle includes only the new commits after `e4876d6`, which your last log already contained.

Restart the backend and mobile bundler in separate terminals using your existing environment settings:

```cmd
cd /d D:\Startup-Project\doctor-appointment-system\backend
npm run dev
```

```cmd
cd /d D:\Startup-Project\doctor-appointment-system\mobile
npx expo start -c
```

There are no dependency changes. After review and successful local testing, you can choose to merge into local main:

```cmd
git switch main
git merge --ff-only review/pro-account-integration
```

Publishing is a separate decision. After approving the result, fetch the remote and inspect any changes before running `git push origin main`. Never force-push to resolve a rejected push. No GitHub publishing has been performed for this change.
