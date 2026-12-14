# GOOGLE_CLOUD_MIGRATION.md - Google Cloud & Firebase Consolidation Plan

## Target Primary Project
- **Project ID**: `healthsync-611cc`
- **Project Number**: `703204659246`
- **Package Name**: `com.healthsync.app`

---

## 1. Migration Assessment & Dependency Matrix

| Service | File Path | Current Reference | Target Project | Migration Requirement | Risk of Removal | Verification Status |
|---|---|---|---|---|---|---|
| Mobile Google Auth | `mobile/src/config/env.js` | `703204659246` | `healthsync-611cc` | None (Already configured) | Low | VERIFIED AND PASSED |
| Android Google Services | `mobile/android/app/google-services.json` | `healthsync-611cc` | `healthsync-611cc` | None (Already configured) | Low | VERIFIED AND PASSED |
| Expo Configuration | `mobile/app.json` | `healthsync-611cc` | `healthsync-611cc` | None (Already configured) | Low | VERIFIED AND PASSED |
| Release SHA-1 | Google Cloud / Firebase | `04:E5:9B:...` | `healthsync-611cc` | Registered manually by user | None | VERIFIED AND PASSED |
| Debug SHA-1 | Google Cloud / Firebase | `5E:8F:16:...` | `healthsync-479706` | Unbind from `479706` -> Add to `611cc` | Low | REQUIRES MANUAL ACTION |
| Local Machine Debug SHA-1 | Google Cloud / Firebase | `0E:D4:51:...` | `healthsync-479706` | Unbind from `479706` -> Add to `611cc` | Low | REQUIRES MANUAL ACTION |

---

## 2. Step-by-Step Migration & Consolidation Checklist

- [x] Verify local repository references (`google-services.json`, `env.js`, `app.json` point to `healthsync-611cc`).
- [ ] Log in to [Firebase Console](https://console.firebase.google.com/) -> Select `healthsync-479706`.
- [ ] Remove SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` from `healthsync-479706`.
- [ ] Remove SHA-1 `0E:D4:51:34:DB:C9:9C:AE:90:F4:84:D4:CB:10:2C:F0:BF:BE:65:15` from `healthsync-479706`.
- [ ] Select `healthsync-611cc` -> Add SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` and `0E:D4:51:34:DB:C9:9C:AE:90:F4:84:D4:CB:10:2C:F0:BF:BE:65:15`.
- [ ] Save changes.

---

## 3. Rollback Procedure
If Google OAuth returns errors after changing Firebase settings:
1. Re-add the SHA-1 fingerprints to `healthsync-479706`.
2. Keep `healthsync-611cc` active for release builds with SHA-1 `04:E5:9B:6F:42:5E:9D:29:2C:72:A9:2F:68:13:6B:4A:61:FA:44:7B`.
