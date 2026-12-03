# NEEDNEST Security Audit & Hardening Report

**Audit Date:** 2026-12-01  
**Scope:** Full-stack codebase (`backend/`, `frontend/`, Prisma SQLite/PostgreSQL schemas, environment configuration, file uploads, authentication, RBAC, payment gateway integration, and API security).

---

## 1. Vulnerabilities Discovered & Remediated

| # | Severity | Finding | Location | Remediation Implemented |
|---|----------|---------|----------|-------------------------|
| 1 | **Critical** | Exposed live `GEMINI_API_KEY` (and malformed leading quote) plus weak static `JWT_SECRET` in local `backend/.env` | `backend/.env` | Cleared exposed `GEMINI_API_KEY` (`""`), fixed formatting, generated a new 48-byte CSPRNG `JWT_SECRET`, and documented mandatory key rotation below. |
| 2 | **Critical** | Hardcoded fallback `JWT_SECRET` (`neednest-dev-fallback-secret-change-me`) & no production startup validation | `backend/src/middleware/auth.js`, `backend/src/server.js` | Created `backend/src/config/env.js` (`validateStartupEnv`, `getJwtSecret`). Removed static fallback secret; production now refuses startup if `JWT_SECRET` is missing, weak, or `< 32` chars; dev/test falls back only to an ephemeral CSPRNG secret. |
| 3 | **Critical** | Unauthenticated Razorpay sandbox payment bypass (`simulateTestSuccess: true`) & hardcoded fallback payment/webhook secrets | `backend/src/routes/payments.js` | Moved config to `getRazorpayConfig()` using ephemeral runtime secrets when unconfigured, blocked sandbox creation/simulation (`503`/`403`) in `production`, validated verified NGOs on order creation, omitted `razorpaySignature` from responses, and enforced constant-time `crypto.timingSafeEqual` HMAC checks using captured `req.rawBody` on `/webhook`. |
| 4 | **High** | Public static exposure of sensitive Beneficiary & NGO documents via `/uploads` and missing file content validation | `backend/src/middleware/upload.js`, `backend/src/app.js`, `backend/src/routes/ngoOps.js`, `backend/src/routes/beneficiary.js` | Added binary **magic-byte signature inspection** (`validateMagicBytes`: JPEG, PNG, WebP, PDF) deleting invalid files; isolated private verification/beneficiary files into `backend/private_docs/`; created RBAC-enforced `backend/src/routes/files.js` (`GET /api/files/documents/:filename`) with UUID regex & path-traversal boundary checks. |
| 5 | **High** | Overly permissive CORS in non-production, disabled Helmet CSP, & SVG XSS reflection hygiene | `backend/src/app.js` | Restricted non-prod CORS to configured `FRONTEND_URL` plus `localhost`/`127.0.0.1` only (explicit `FRONTEND_URL` in prod; unknown origins rejected with `403`); enabled strict Helmet CSP (`frame-ancestors 'none'`, `object-src 'none'`), `Permissions-Policy`, `X-Content-Type-Options: nosniff`, `x-powered-by` disabled; escaped XML entities & added strict SVG CSP on `/api/placeholder-image/:category`. |
| 6 | **High** | Missing JWT revocation on logout, password change, user suspension, or role change | `backend/prisma/schema.prisma`, `backend/src/middleware/auth.js`, `backend/src/routes/auth.js`, `backend/src/routes/admin.js` | Added `tokenVersion Int @default(0)` to `User` (SQLite & PostgreSQL schemas), pinned JWT `HS256`, `issuer: 'neednest-api'`, `audience: 'neednest-web'`, `24h` expiry, and `tv` claim; incremented `tokenVersion` on `/logout`, `/password`, and Admin user status/role mutations. |
| 7 | **High** | Public listing status filter leak (`?status=FLAGGED`/`REMOVED`) & cross-NGO IDOR on beneficiary/distribution endpoints | `backend/src/routes/listings.js`, `backend/src/routes/beneficiary.js`, `backend/src/routes/ngoOps.js`, `backend/src/routes/needs.js`, `backend/src/routes/ngos.js` | Restricted public `GET /api/listings` statuses to `AVAILABLE`, `PARTIALLY_CLAIMED`, `COMPLETED`; removed unauthenticated `includePending=true` on `GET /api/ngos`; enforced volunteer/request/beneficiary ownership checks in `POST /api/ngo/distributions` & `ngo-accept`; restricted Smart Match feedback to involved donor/need owner/admin. |
| 8 | **Medium** | CSV formula injection risk in Admin exports & unsafe URL schemes (`javascript:`) in listing/NGO inputs and frontend links | `backend/src/routes/admin.js`, `backend/src/routes/listings.js`, `backend/src/routes/needs.js`, `backend/src/routes/ngos.js`, `backend/src/routes/auth.js`, `frontend/src/api/client.js` | Prefixed spreadsheet formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` in CSV export; enforced `http(s)://` / safe local upload URL checks in Zod schemas and `resolveMediaUrl()`; added `openProtectedDocument()` Blob fetcher for authenticated document previews and cross-tab session invalidation in `AuthContext.jsx`. |
| 9 | **Medium** | Weak password policy, email enumeration timing variance on login, & production error leakage | `backend/src/routes/auth.js`, `backend/src/app.js` | Required letter + digit + min 8 chars on user passwords, `12`-round bcrypt in runtime, dummy bcrypt verify on unknown email, tightened global JSON body limit (`1mb` default, `4mb` on `/api/ai/classify`), generic `500` error strings in production, and rate limiting on `/auth`, `/payments`, `/ai`, `/complaints`, `/support`. |
| 10 | **Low** | Malformed duplicate variable in `frontend/.env.example` & missing `backend/private_docs` / zip `.gitignore` rules | `frontend/.env.example`, `.gitignore`, `backend/.env.example` | Fixed `frontend/.env.example` placeholder formatting and excluded `backend/private_docs/*` and `NEEDNEST-project.zip` in `.gitignore`. |

---

## 2. Files Modified / Added

- **Added:** `backend/src/config/env.js`, `backend/src/routes/files.js`, `backend/tests/securityAudit.test.js`, `SECURITY_AUDIT_REPORT.md`
- **Modified (Backend):** `backend/src/app.js`, `backend/src/server.js`, `backend/src/middleware/auth.js`, `backend/src/middleware/upload.js`, `backend/src/routes/auth.js`, `backend/src/routes/listings.js`, `backend/src/routes/beneficiary.js`, `backend/src/routes/ngoOps.js`, `backend/src/routes/payments.js`, `backend/src/routes/needs.js`, `backend/src/routes/ngos.js`, `backend/src/routes/admin.js`, `backend/prisma/schema.prisma`, `backend/prisma/schema.postgresql.prisma`, `backend/.env`, `backend/.env.example`, `backend/tests/platformIntegration.test.js`
- **Modified (Frontend & Root):** `frontend/src/api/client.js`, `frontend/src/context/AuthContext.jsx`, `frontend/src/pages/AdminDashboardPage.jsx`, `frontend/src/pages/ProfilePage.jsx`, `frontend/.env.example`, `.gitignore`

---

## 3. Tests Performed & Results

All verification checks were executed after the final security changes:

- **`npm test` (Backend Vitest, `--no-file-parallelism`):** **4/4 files passed, 26/26 tests passed**
  - `tests/securityAudit.test.js` (**9/9 passed**): verified `401` on unauthenticated protected routes; `401` on tampered/expired/logged-out JWTs; `403` RBAC blocks on Admin/CSV endpoints; IDOR & hidden `FLAGGED` listing block; SQL injection payloads safely handled; XSS URL scheme rejection & SVG entity stripping; magic-byte rejection of HTML-as-PNG + oversized upload rejection + private document RBAC & path-traversal rejection; `429` auth rate limiting; `403` untrusted CORS rejection; production startup failure without strong `JWT_SECRET` & production payment sandbox block; CSV formula escaping.
  - `tests/platformIntegration.test.js` (**5/5 passed**)
  - `tests/api.test.js` (**7/7 passed**)
  - `tests/smartMatching.test.js` (**5/5 passed**)
- **`npm test` (Frontend Vitest):** **1/1 file passed, 10/10 tests passed** (`src/tests/app.test.jsx`)
- **`npm run build` (Vite Production Build):** **Passed (`0` errors)**
- **`npm --prefix backend run db:seed`:** **Passed (`seeded: true`)**

---

## 4. Remaining Risks & Manual Actions

1. **Dependency Registry Audit (`npm audit`):** Outbound TLS to `registry.npmjs.org` disconnected in this offline/sandboxed environment (`npm audit` returned network socket disconnect). Note that `multer` is currently `^1.4.5-lts.2` in `backend/package.json` — run `npm --prefix backend audit && npm --prefix frontend audit` in a connected CI environment and consider upgrading `multer` to `^2.0.x` if advisories apply.
2. **Legacy Archive Notice:** Check any existing zip backups such as `NEEDNEST-project.zip` at project root and delete/regenerate them so copies of the old `backend/.env` are not retained or shared.
3. **Token Storage Model (`localStorage`):** Tokens continue to be stored in `localStorage` for SPA cross-origin compatibility (`VITE_API_BASE_URL` across Vercel/Render) while protected by `Authorization: Bearer` headers (immune to CSRF), strict CSP/XSS controls, `24h` expiry, and server-side `tokenVersion` revocation. For highest-security single-domain deployments, migrate to `HttpOnly; Secure; SameSite=Lax` cookies with CSRF double-submit tokens.

---

## 5. Credentials Requiring Immediate Manual Rotation

- **`GEMINI_API_KEY`**: A real Google Gemini key was present in `backend/.env` prior to this audit (and potentially archived in local backups). **Revoke and regenerate it in Google AI Studio / Google Cloud Console immediately**, then supply the new key only via deployment secrets or local untracked `backend/.env`.
- **`JWT_SECRET`**: Local `backend/.env` has been rotated automatically; ensure production hosts (`Render` / `Railway` / `Fly.io`) use a newly generated `>= 64`-character random secret.

---

## 6. Production Deployment Security Checklist

- [ ] Set `NODE_ENV=production` on the backend host.
- [ ] Set `JWT_SECRET` to a cryptographically random value (`>= 64` characters) and `JWT_EXPIRES_IN="24h"`.
- [ ] Set `FRONTEND_URL` to exact HTTPS production origin(s) (never `*`).
- [ ] Configure `DATABASE_URL` with PostgreSQL + TLS (`?sslmode=require`) and run `npm --prefix backend run db:deploy:pg`.
- [ ] Configure live/test `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` (sandbox simulation is disabled in production).
- [ ] Restrict `VITE_GOOGLE_MAPS_API_KEY` by HTTP referrer in Google Cloud Console if enabled.
- [ ] Store `backend/uploads` and `backend/private_docs` on persistent encrypted storage outside public web root.
- [ ] Run `npm --prefix backend audit` and `npm --prefix frontend audit` in CI before each release.
