# HealthSync - Doctor Appointment System

A healthcare management platform for clinic-based appointment scheduling, patient records, and telemedicine consultations.

**Production:** [healthsyncpro.in](https://healthsyncpro.in)  
**API:** [doctor-appointment-system-updated.onrender.com](https://doctor-appointment-system-updated.onrender.com/api/health)  
**Documentation:** [/api/docs](https://doctor-appointment-system-updated.onrender.com/api/docs)

---

## Architecture

```
doctor-appointment-system/
├── frontend/          # React web application
├── backend/           # Node.js REST API
├── healthsync-pro/    # React Native mobile app
└── render.yaml        # Deployment configuration
```

---

## Setup

### Backend
```bash
cd backend
npm install
cp .env.example .env
npm run dev
```

### Frontend
```bash
cd frontend
npm install
cp .env.example .env
npm start
```

### Mobile
```bash
cd healthsync-pro
npm install
npx react-native run-android
```

---

## User Roles

| Role | Endpoint |
|------|----------|
| Patient | `/login` |
| Doctor | `/doctor-login` |
| Staff | `/clinic-login` |
| Admin | `/admin-login` |

---

## Technology Stack

**Frontend:** React 18, Tailwind CSS, Socket.IO  
**Backend:** Node.js, Express, MongoDB, JWT  
**Mobile:** React Native 0.73, Firebase  
**Services:** Razorpay, Twilio, Cloudinary, Google Meet API

---

## Deployment

**Frontend:** Vercel (automatic from `main` branch)  
**Backend:** Render (configured via `render.yaml`)  
**Mobile:** Android APK/AAB, iOS via Xcode

---

## Security

- The API issues 15-minute access JWTs and rotating refresh credentials with a seven-day absolute session lifetime. MongoDB stores refresh credential hashes and session state.
- Send the access token in the bearer header. Send the current refresh credential as `{ "refreshToken": "…" }` to `POST /api/auth/token/refresh` and replace both credentials with the response.
- `POST /api/auth/logout` revokes the session identified by the access token or current refresh credential. `POST /api/auth/token/logout-all` revokes all sessions for the authenticated account.
- Registration and password recovery use expiring, one-use email verification. Access validation checks the current account and session.
- The browser keeps credentials in memory for the current page. Reloading the page requires signing in again. The mobile app uses Keychain-backed credential storage.
- Set `JWT_SECRET` to a freshly generated random value of at least 32 bytes. Existing tokens from the previous format require a fresh sign-in. Before rotating a key used as an encryption fallback, pin the existing encryption key as `ENCRYPTION_KEY` to preserve access to encrypted data. Set `TRUST_PROXY_HOPS` only when the backend is reachable exclusively through that many trusted proxy hops.
- Google sign-in accepts server-verified Google credentials for Gmail or Google Workspace accounts. Facebook and Apple sign-in are unavailable.
- Run the focused integration suite with `node --test tests/authentication.integration.cjs` from `backend` against an isolated local MongoDB. Set `AUTH_TEST_MONGO_URI` for a non-default local port.

---

## API

Health check: `GET /api/health`  
Full documentation: `/api/docs`

Authentication required via `Authorization: Bearer <token>` header.

---

## License

MIT License - see [LICENSE](LICENSE) file.
