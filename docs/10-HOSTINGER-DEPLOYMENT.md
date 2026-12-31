# 10 · Hostinger VPS deployment

The step-by-step guide is [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md). This page is the launch runbook: what is ready, what was verified, and the order of work. **Nothing has been deployed, no DNS was changed, and no running service was replaced.**

## Architecture on the VPS

```
Internet ──443/80──> Nginx (container, Let's Encrypt) ──> web (Next.js)  :3000
                                                     └──> api (NestJS)   :4000  /api, /ws
                     worker (BullMQ: reminders, alerts, retention)
                     postgres 16 ── internal network only, no published port
                     redis 7    ── internal network only, password protected
DATA_DIR=/srv/nexzware-crm: postgres/ redis/ storage/ backups/ letsencrypt/
```

Process management is Docker with `restart: unless-stopped` and health checks on every container (`docker-compose.prod.yml`). If a release does not become healthy, `deploy.sh` switches back to the previous one by itself. If the VPS already serves other sites through its own Nginx, use `infrastructure/compose/behind-proxy.yml` and `infrastructure/nginx/host-site.conf.example` instead of the built-in Nginx.

## What is ready, and how far it was verified

| Item | State | Verified here |
|---|---|---|
| Production Docker image, compose stack, migrations at start | ready | started once earlier with a self-signed certificate ([TESTING_REPORT.md](TESTING_REPORT.md)); not on this PC (no Docker) |
| `preflight.sh` (read-only server check), `deploy.sh`, `rollback.sh`, `restore.sh`, `backup.sh`, `install-cron.sh`, `ssl-init.sh`, `status.sh` | ready | shell syntax of all 11 scripts checked (`sh -n`); **not run on a Linux staging server** |
| Nginx HTTPS, HSTS, HTTP→HTTPS, WebSocket proxy, 30 MB upload limit | ready | config reviewed |
| Content Security Policy | **added** in this review (sent by the web app) | 101 browser tests on a production build, in Chromium, Firefox and WebKit |
| Health endpoints | `/api/v1/health` (live), `/api/v1/health/ready` (database + Redis) | `npm run test:smoke` |
| Firewall | guide: allow 22, 80, 443 only; never 5432 or 6379 | compose publishes no database port (checked) |
| Scheduled backups | daily 01:30 via `install-cron.sh`, 14 days local, encrypted off-site via rclone crypt | backup **and restore** verified on the development database ([11](11-BACKUP-AND-RESTORE.md)); off-site never run |
| Log rotation | weekly, 8 kept, compressed (`/etc/logrotate.d/nexzware-crm`); Docker logs capped | config reviewed |
| Disk, CPU, memory | `status.sh`; disk alerts to Super Admins at **70%, 80%, 90%** (changed from 70/85/95) | `alerts.test.ts` |
| Error monitoring | errors logged by each container (`docker compose logs`); integration failures, failed backups and storage alerts appear in Settings → Alerts → Server health | no outside error-tracking service (none chosen, to avoid cost) |
| File storage permissions | storage outside the web root, owned by the app user (uid 1000), served only through signed links | |
| Call recordings | local storage; copy of provider recordings optional; **no automatic deletion until approved** (new) | `storage.test.ts` |
| Rollback | `rollback.sh` (last 3 releases kept), optional database restore | [12](12-ROLLBACK-PLAN.md); not run on a server |

## Is 50 GB enough?

Measured: 100,000 enquiries with 20,000 follow-ups take **84 MB** of database. Database growth is small; **call recordings decide**.

| Item | Size |
|---|---|
| Ubuntu, Docker, 3 releases of images, build cache | 8–10 GB |
| Database after a year at 1,000 new enquiries a day, with calls and history | 2–5 GB (the enquiries alone ≈ 0.3 GB) |
| Local database backups, 14 days | 0.5–3 GB |
| Logs (capped) | < 0.5 GB |
| Free-space reserve (keep 20%) | 10 GB |
| **Left for recordings and documents** | **≈ 25–30 GB** |

Recordings: daily space = connected calls × average minutes × size per minute. Exotel recordings are MP3; at a typical 0.25–0.5 MB per minute (measure the first week's real files with `status.sh`):

| Connected calls a day | Minutes each | Per day | 30 days | 90 days |
|--:|--:|--:|--:|--:|
| 200 | 3 | 0.15–0.3 GB | 4.5–9 GB | 13–27 GB |
| 600 | 3 | 0.45–0.9 GB | 13–27 GB | 40–81 GB |
| 1,000 | 3 | 0.75–1.5 GB | 22–45 GB | 67–135 GB |

**Conclusion**: 50 GB is enough for the application, the database and backups for years, and for **about 30 days of recordings at 600 connected calls a day**. Longer retention needs one of: a shorter local period with longer off-site copies (`OFFSITE_KEEP_DAYS`), playing recordings from Exotel instead of keeping a copy (Settings → Data retention), a larger disk, or S3. These are estimates: no real recording has been made yet.

**Action before launch**: decide the recording retention period, then switch on automatic deletion in Settings → Data retention. Until you do, nothing is deleted, and the 70/80/90% warnings tell you when space runs low.

## Launch order

1. Create a private Git repository and commit (not yet done).
2. On a **staging** VPS or a fresh Hostinger snapshot: follow VPS_DEPLOYMENT.md sections 2–11 with a test domain. Run `preflight.sh`, `deploy.sh`, `npm run test:smoke -- https://staging-domain`, `backup.sh`, then `restore.sh` of that backup, then `rollback.sh`.
3. Fix anything staging shows. Run the load test there with small numbers ([06](06-PERFORMANCE-REPORT.md)).
4. On the production VPS: take a Hostinger snapshot, run the same steps with the real domain. **Ask the owner before changing DNS or replacing anything that runs on the VPS.**
5. `create-admin`, two-step verification, Settings → Company, Roles, Alerts, Data retention, Modules.
6. `npm run test:smoke -- https://crm-domain` (read-only) and [14-USER-ACCEPTANCE-CHECKLIST.md](14-USER-ACCEPTANCE-CHECKLIST.md).
7. Go through [15-PRODUCTION-LAUNCH-CHECKLIST.md](15-PRODUCTION-LAUNCH-CHECKLIST.md).
