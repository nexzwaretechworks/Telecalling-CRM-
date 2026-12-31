# 17 · Final release preparation: GO / NO-GO report

31 December 2026 · Telecalling CRM · target: Hostinger VPS, Ubuntu 24.04, 50 GB

## Decision

**GO for deployment to the VPS. Not yet GO for staff use.**

All local preparation is complete and verified. The application, its configuration and its deployment scripts are ready. Opening the CRM to staff waits on steps that can only happen on the server (deployment, HTTPS certificate, restore and rollback practice) and on user acceptance by each role. Nothing has been deployed, no DNS changed, nothing pushed.

## Evidence for each check

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | Git repository and local commit | ✅ | Repository created on branch `main`; first commit `32bc519` (356 files, the tested code); release-preparation commit on top. No remote, nothing pushed. `.env`, `backups/`, `node_modules`, build output and test output are ignored. Shell scripts are stored with LF line endings and executable. |
| 2a | No demo data in production | ✅ | The demo seed refuses `NODE_ENV=production` (`seed/run.ts`). Production-mode run on a fresh database: after `create-admin`, `db-tools verify` reports "no demo accounts, demo enquiries or simulated calls"; the demo-accounts endpoint returns 0. **New:** `verify` now fails in production if demo data exists (proved against the seeded test database: FAIL, exit 1). |
| 2b | No dummy accounts | ✅ | Production starts with one organization and the administrator you create; employees are added by hand. Demo sign-in is refused by configuration (`DEMO_LOGIN must be false`), by preflight and by the smoke test. |
| 2c | No fake statistics | ✅ | Every figure is counted from the database. Production-mode run: dashboard `{ total: 0, newToday: 0, todayFollowUps: 0, pending: 0, overdue: 0, admissions: 0, interested: 0 }`; the first enquiry is `ENQ-000001`. **New:** simulated calls are refused in production, so no invented call figures or recordings can appear (see 7). |
| 2d | No hard-coded credentials | ✅ | Secret scan of all tracked files: no keys, tokens or real passwords. Only the demo-seed password (development only, refused in production) and throw-away test passwords. Example env files contain only `CHANGE_ME` placeholders. |
| 3 | Production configuration | ✅ | The app refuses to start with: demo sign-in on, a short or example `SESSION_SECRET`, **any `CHANGE_ME` placeholder (new)**, **an `APP_URL` without https (new)**, missing Exotel or S3 credentials when those are chosen. 7 unit tests (`config.test.ts`), including one feeding `.env.production.example` unchanged and expecting refusal. `preflight.sh` checks the same on the server, plus file permissions and password lengths. |
| 4 | Hostinger compatibility (Ubuntu 24.04, 50 GB) | ✅ with notes | Docker images on `node:22-bookworm`; **all 220 tests pass on Node 22.24** and the production web build succeeds on Node 22. Memory limits total about 3.3 GB (fits 4 GB RAM with the 4 GB swap the guide adds). Disk: application, database and backups need a few GB; recordings decide the rest (about 30 days at 600 connected calls a day, [10](10-HOSTINGER-DEPLOYMENT.md)). `preflight.sh` checks OS, CPU, RAM, swap, disk, Docker version, ports, DNS and clock. |
| 5 | Deployment scripts: PostgreSQL, Nginx, HTTPS, start-up, automatic restart | ✅ reviewed, ⚠ not run on Linux | `docker-compose.prod.yml`: PostgreSQL 16 and Redis 7 on an internal network (no published ports), `restart: unless-stopped` and health checks on every service, logs capped at 50 MB per container. `deploy.sh`: preflight, typed confirmation, backup before update, tagged release, health wait, automatic switch-back on failure. `ssl-init.sh` + certbot container: Let's Encrypt with automatic renewal; Nginx adds HSTS, HTTP→HTTPS. All 11 scripts pass `sh -n`. **Fixed:** the Windows bundle script packed the working folder, including `backups/` (real data); it now packs committed files only (`git archive`). `.dockerignore` now also excludes backups and test data. |
| 6 | Backup, restore, rollback, logging, disk monitoring | ✅ reviewed and tested locally, ⚠ not on the server | Nightly `pg_dump` with checksum, 14 days local, optional encrypted off-site copy (rclone crypt enforced). Restore takes a safety backup first and checks the checksum. Rollback keeps the last 3 releases. Logrotate weekly, 8 kept. In-app disk alerts to Super Admins at 70/80/90 % (preflight wording corrected from 70/85/95). Backup and verified restore were tested on this PC ([11](11-BACKUP-AND-RESTORE.md)). |
| 7 | Unavailable integrations safely disabled | ✅ | **Calling (fixed in this step):** with no Exotel account, production previously ran the call *simulator*, which would have created fake calls, a generated "recording" and call statistics. Now the API refuses (409, "Calling from the CRM is not connected yet…"), `/auth/me` reports `connected: false`, and the Call Desk and reminders show **Dial on your phone** (a `tel:` link). Proved in a production-mode run and by `launch.test.ts`. **WhatsApp/Telegram:** `MESSAGING_LIVE=false` keeps messages in the CRM marked Sandbox; nothing is sent. **AI:** `AI_PROVIDER=none` uses the built-in parser. **Push:** off until VAPID keys are set. **S3:** not used (local storage). Preflight prints the state of each. |
| 8 | Clean first-admin creation | ✅ | `create-admin` now asks for the password on the terminal (hidden, typed twice) instead of taking it on the command line, so it never lands in shell history. Tested on fresh databases: creates the organization and Super Admin; refuses a second run; refuses a weak password; explains a missing email or missing terminal; leaves nothing half-created after a failure. (The hidden prompt itself needs a real terminal and was not exercised here.) |
| 9 | Beginner deployment guide | ✅ | [16-HOSTINGER-BEGINNER-GUIDE.md](16-HOSTINGER-BEGINNER-GUIDE.md): PC → DNS → VPS → Docker → settings → preflight → deploy → HTTPS → admin → backups → checks → restore and rollback practice, with exact commands; commands checked against the scripts. [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) remains the full reference. |
| 10 | Regression after these changes | ✅ | 220/220 unit and integration tests (Node 26 and Node 22); 111/111 browser tests in Chromium, Firefox and WebKit after the sign-in page redesign; typecheck and lint clean; `db:verify` passes on the development database. |

### Production-mode run on this PC (31/12/2026)

API, worker and web started with `NODE_ENV=production`, `DEMO_LOGIN=false`, on a throw-away database (dropped afterwards):

| Check | Result |
|---|---|
| Smoke test, production rules | 9 of 10 ok. The one failure is HSTS, which Nginx adds on the server (`https.conf.template` line 23), so it is expected without Nginx. |
| Sign-in | 201; cookie `Secure` and `HttpOnly` |
| Calling | `connected: false`; starting a call → 409 with the "dial from your phone" message |
| Dashboard on a new database | all zeros |
| First enquiry | `ENQ-000001` |
| Demo accounts | 0 |
| `db-tools verify` | all checks passed, no demo data |

## What still needs the server or people

| Step | Who | Guide |
|---|---|---|
| Point the domain at the VPS | owner (hPanel) | [16](16-HOSTINGER-BEGINNER-GUIDE.md) step 2 |
| Build and start on the VPS: `preflight.sh`, `deploy.sh`, `ssl-init.sh` | owner, or me with your approval | steps 10–12 |
| Docker image build on Linux (never built in this review: no Docker on this PC) | first `deploy.sh` | step 11 |
| Create the administrator; nightly backups | owner | steps 13–14 |
| Smoke test with HTTPS (expect 10/10), `db-tools verify` on the server | owner | step 15 |
| Restore practice and rollback practice on the server | owner | steps 16–17 |
| User acceptance by one person per role | owner and staff | [14](14-USER-ACCEPTANCE-CHECKLIST.md) |
| Recording retention policy, telecaller phone visibility | owner | [15](15-PRODUCTION-LAUNCH-CHECKLIST.md) B |
| Off-site encrypted backups (rclone) | owner | [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) step 9 |

When the server steps pass, the decision becomes **GO for staff use**.

## Known limits

- **Capacity on the VPS is unmeasured.** On this PC: no errors up to 250 people at once, with the 95th-percentile response time at 1.4–2.5 s for 50k–100k enquiries ([06](06-PERFORMANCE-REPORT.md)). A 2–4 vCPU VPS will be slower; measure it in the first week.
- **No in-CRM calling until Exotel is bought and tested.** Staff dial from their phones and record outcomes on follow-ups.
- **Push notifications** need VAPID keys and a test on a real phone.
