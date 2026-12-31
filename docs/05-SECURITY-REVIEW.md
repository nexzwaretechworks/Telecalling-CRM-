# 05 · Security and privacy review

31 December 2026 · defensive configuration review, dependency audit and automated security regression tests. No attack tools were run and no outside system was probed.

## Results

| Control | Status | Evidence |
|---|---|---|
| Password storage | ✅ Argon2id; the hash is never returned by the API | `access.test.ts`: "stores Argon2id and never returns the hash" |
| Sign-in errors | ✅ Same answer and similar time for an unknown email and a wrong password (a decoy hash is checked) | `access.test.ts` |
| Brute force | ✅ Account lock after repeated failures (HTTP 429/423); sign-in limited to 60 attempts a minute per address; password-reset requests 5 per 5 minutes | `access.test.ts`, `@Limit` in `apps/api/src/controllers/auth.ts` |
| Two-step verification | ✅ TOTP, optional per user, enforced at sign-in when on | `access.test.ts` |
| Sessions | ✅ Random token in an **HttpOnly, SameSite=Lax** cookie, **Secure in production**; idle and absolute expiry; revoked on logout, password change and deactivation | `access.test.ts`, `launch.test.ts` |
| CSRF | ✅ Every change needs the `X-CSRF-Token` that only the CRM's own pages can read | `access.test.ts`, `apps/api/src/http.ts` |
| Request rate | ✅ 600 requests a minute per signed-in person, 30,000 per address | `apps/api/src/http.ts`; the load test with 250 people at once triggered no limit |
| CORS | ✅ Only the CRM's own address, with credentials; the public website form endpoint accepts any origin but **POST only, no cookies**, with a site key | `apps/api/src/app.ts` |
| Content Security Policy | ✅ **Added in this review** (production builds): scripts, styles, images, media, frames and connections only from the CRM's own address; no plugins; the CRM cannot be framed by other sites | `apps/web/next.config.mjs`; the browser tests pass with it in Chromium, Firefox and WebKit; they caught two regressions (document preview; a Firefox `eval` report from the validation library), both fixed ([13](13-BUG-FIX-REPORT.md)) |
| Caching of personal data | ✅ **Added in this review**: every API response carries `Cache-Control: no-store` and no ETag, so browsers and proxies do not keep CRM data | `apps/api/src/app.ts`; `launch.test.ts` |
| Other headers | ✅ HSTS (Nginx), X-Frame-Options DENY, nosniff, strict referrer, Permissions-Policy (camera off, microphone self), `X-Powered-By` removed; helmet on the API | `infrastructure/nginx/templates/https.conf.template`, `next.config.mjs` |
| HTTPS | ✅ Nginx with Let's Encrypt, HTTP→HTTPS redirect, renewal script | `infrastructure/scripts/ssl-init.sh`; the production stack was started once with a self-signed certificate in an earlier session ([TESTING_REPORT](TESTING_REPORT.md)), not repeated in this review (no Docker on this PC); **renewal not yet tried on the real server** |
| Input validation | ✅ Every body and query is checked with zod schemas on the server (`packages/validation`), including custom fields | integration tests send invalid input and expect 422 |
| SQL injection | ✅ Prisma parameterized queries; the few raw queries use tagged templates (parameters, not string building) | code review: `$queryRaw\`…${value}\`` only; `$executeRawUnsafe` appears only in test harness set-up |
| Output | ✅ React escapes output; no `dangerouslySetInnerHTML` with user data | code review |
| File uploads | ✅ Size limit per type (Settings → Uploads, default 10 MB; 50 MB brochures), allowed types checked by content, optional ClamAV scan, stored outside the web folder, served through signed expiring links | `storage.test.ts`, `packages/domain/src/files.ts` |
| Call recordings | ✅ Need `recordings.view`; links are signed and expire; simulated ones are labelled | `apps/api/src/controllers/desk.ts` |
| Phone numbers | ✅ Masked for roles without `leads.view_phone`, everywhere, including exports and the duplicate check | `universal.test.ts`, `access.test.ts` |
| Permissions on the server | ✅ Checked in the domain layer for every action, independent of the UI; organization isolation in every query | [07-ROLE-PERMISSION-MATRIX.md](07-ROLE-PERMISSION-MATRIX.md) |
| Provider keys | ✅ Stored encrypted (AES-GCM with a key derived from `SESSION_SECRET`) when entered in Settings → Integrations; never sent to the browser | `packages/domain/src/crypto.ts` |
| Errors | ✅ Production errors return a generic message and an error code; no stack traces | `ErrorFilter` in `apps/api/src/http.ts` |
| API documentation | ✅ Not served in production | `apps/api/src/app.ts`; `npm run test:smoke` checks it on an `https://` address |
| Demo shortcuts | ✅ No demo sign-in in production: the configuration refuses `DEMO_LOGIN=true`, the seed refuses production | `start:production` refused it in a test; smoke test checks `/auth/demo-accounts` is empty |
| Secrets in the code | ✅ None found. A scan for keys, tokens, private keys and passwords found only the test suite's fixed test secret. `.env`, `.env.production` and `backups/` are in `.gitignore`. | command in [03](03-FUNCTIONAL-TEST-REPORT.md#commands) |
| Secrets in the browser bundle | ✅ The only `NEXT_PUBLIC_` variable is the optional WebSocket address. The web-push **public** key is public by design. | `grep NEXT_PUBLIC_` |
| Source maps | ✅ Not published (`productionBrowserSourceMaps: false`) | `next.config.mjs` |
| Database exposure | ✅ PostgreSQL and Redis are on an internal Docker network with no published ports; firewall guide allows 22, 80, 443 only | `docker-compose.prod.yml`, [10](10-HOSTINGER-DEPLOYMENT.md) |
| Dependencies | ✅ `npm audit`: 0 known vulnerabilities (production and development) | 31/12/2026 |
| Audit trail | ✅ Sign-ins, settings, role, employee, money, quotation and data-export actions are written to `audit_logs`, read-only in the app | `flows.spec.ts` finds a changed setting in the audit log |
| Privacy | ✅ Consent records, do-not-call list (blocks calls and queue even after re-adding an enquiry), data export and erasure requests, retention settings | `calls.test.ts`, Settings → Privacy |
| Automatic deletion | ✅ **Changed in this review**: call recordings are no longer deleted after 90 days by default; deletion waits for an administrator to approve a retention period | `storage.test.ts` |

## Open items

| Item | Severity | Action |
|---|---|---|
| Not under version control | **High** (operational): no history, no review, no rollback of code | Create a private Git repository before launch |
| `script-src 'unsafe-inline'` in the CSP | Low | Needed by Next.js without per-request nonces. All other sources are locked to the CRM's own address, and React escapes output. Nonces can be added later. |
| `SESSION_SECRET` also derives the key for stored provider credentials | Low | Changing the secret makes stored provider keys unreadable; re-enter them in Settings → Integrations after a change. Keep the secret in the server's `.env.production` only. |
| Redis 5.0 on the development PC | Low (development only) | The production stack uses Redis 7 in Docker. BullMQ recommends ≥ 6.2. |
| Penetration test | Not done | A professional test is advisable before handling large volumes of customer data |
| Compliance (TRAI/TCCCPR, DPDP Act) | Not reviewed | Legal review before the first real call ([DEPLOYMENT.md](DEPLOYMENT.md)) |
