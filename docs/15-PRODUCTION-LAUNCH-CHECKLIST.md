# 15 · Production launch checklist

Exact commands for each server step: [16-HOSTINGER-BEGINNER-GUIDE.md](16-HOSTINGER-BEGINNER-GUIDE.md). Evidence and decision: [17-GO-NO-GO-REPORT.md](17-GO-NO-GO-REPORT.md).

Telecalling CRM on a Hostinger VPS. Work top to bottom; do not start a section before the one above it is ticked. ✅ = done and verified in this review · ☐ = still to do.

## A. Code and tests (done on the development PC, 31/12/2026)

- ✅ Type check and lint clean (`npm run typecheck`, `npm run lint`)
- ✅ All automated tests pass (`npm test`; browser suite in Chromium, Firefox and WebKit) — figures in [03](03-FUNCTIONAL-TEST-REPORT.md)
- ✅ No known open defect ([13](13-BUG-FIX-REPORT.md))
- ✅ `npm audit`: 0 vulnerabilities
- ✅ No secrets in the code ([05](05-SECURITY-REVIEW.md))
- ✅ Demo data removed from the development database, backup taken and its restore verified ([02](02-DATABASE-CLEANUP-REPORT.md))
- ✅ Project under Git: local repository, first commit `32bc519`, no remote (nothing pushed). Bundle for the server with `infrastructure/scripts/make-bundle.ps1` (packs committed files only)
- ☐ Run the CI workflow once and see it pass (needs a private remote repository; push only with the owner's approval)

## B. Decisions for the owner

- ☐ Recording retention: approve a written period, then (only then) switch on Settings → Data retention → **Delete call recordings automatically**. Until then nothing is deleted and recordings take 0.45–0.9 GB a day at 600 connected calls of 3 minutes (see [10](10-HOSTINGER-DEPLOYMENT.md)).
- ☐ Whether telecallers may see full phone numbers (the role permission `leads.view_phone`; without it numbers are masked everywhere, including exports)
- ☐ The development database's one enquiry ("Nazako") and one draft campaign: real or test? (Not copied to production either way.)
- ☐ Which integrations are needed on day one ([08](08-INTEGRATION-STATUS.md)). None is required to launch; calls then run in demo mode and must be dialled by hand.

## C. Server

- ☐ Hostinger VPS with Ubuntu 24.04, 2+ vCPU, 4 GB RAM ([VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md)), 50 GB disk. How many people it serves at once must be measured on it: the load figures in [06](06-PERFORMANCE-REPORT.md) come from a faster PC
- ☐ DNS A record for the CRM's address → the VPS (owner makes this change)
- ☐ SSH with keys; firewall allows 22, 80, 443 only
- ☐ `infrastructure/scripts/preflight.sh` passes
- ☐ `.env.production` written from `.env.production.example`: new `SESSION_SECRET` (`openssl rand -base64 48`), strong database and Redis passwords, `APP_URL` with https, `DEMO_LOGIN=false`, `NODE_ENV=production`. Kept on the server only; never in Git or chat.
- ☐ `deploy.sh` brings every container to healthy; migrations applied
- ☐ `ssl-init.sh`: Let's Encrypt certificate issued; `https://` opens with a padlock; `http://` redirects
- ☐ Create the first Super Admin with the `create-admin` command in [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md); sign in
- ☐ From any PC with Node.js: `node scripts/smoke.mjs https://<crm address>` passes all checks (health, headers, no demo accounts)
- ☐ Database checks pass on the server: `sudo docker compose --env-file .env.production -f docker-compose.prod.yml run --rm api node scripts/db-tools.mjs verify`, then the same with `cleanup` (a dry run: it only reports) shows nothing to remove. Add `-f infrastructure/compose/standalone.yml` if you deployed in standalone mode. (Not yet run inside the image.)

## D. Operations

- ☐ `install-cron.sh`: daily backup, certificate renewal, disk check; `crontab -l` shows them
- ☐ Off-site backup: rclone with encryption configured; one backup copied off-site
- ☐ **Restore test on the server**: restore last night's backup into a scratch database and run `db:verify` against it ([11](11-BACKUP-AND-RESTORE.md))
- ☐ **Rollback rehearsal**: deploy a second release, then `rollback.sh`, and confirm the CRM works ([12](12-ROLLBACK-PLAN.md))
- ☐ Disk alert levels in Settings → Alerts are 70 / 80 / 90 %
- ☐ Push notifications: Settings → Notifications → Send test, on one phone and one PC

## E. People

- ☐ Create employees, roles and teams in the CRM (no demo accounts are created in production)
- ☐ User acceptance test with one person per role ([14](14-USER-ACCEPTANCE-CHECKLIST.md)), on the production address, with a few real enquiries
- ☐ Sign-off by the owner

## F. Launch day

- ☐ Backup taken just before opening to users
- ☐ Watch `status.sh` and Settings → Alerts → Server health for the first day
- ☐ Agree who decides on a rollback and how they are reached

## G. After launch

- ☐ Connect integrations one at a time, each first with a test number or sandbox, never with real customers ([08](08-INTEGRATION-STATUS.md))
- ☐ Review disk use weekly until the recording growth rate is known
