# Production

One server is enough for a team of about 100. These steps use Docker Compose with Nginx in front.

**For your own Linux VPS, follow [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md).** It has the full step-by-step guide, with server checks, deploy and rollback scripts, automatic HTTPS, daily and encrypted off-site backups, and storage planning. This page keeps the short reference and the AWS option.

## Scripts

| Script | Purpose |
|---|---|
| `infrastructure/scripts/preflight.sh` | Read-only server check |
| `infrastructure/scripts/deploy.sh` | Backup, build, start, verify, automatic rollback on failure |
| `infrastructure/scripts/ssl-init.sh` | First Let's Encrypt certificate (standalone mode); renewal is automatic |
| `infrastructure/scripts/backup.sh` | Verified database dump, optional encrypted off-site copy |
| `infrastructure/scripts/install-cron.sh` | Nightly backup in /etc/cron.d/nexzware-crm |
| `infrastructure/scripts/rollback.sh` | Back to an earlier release, optionally with the pre-deploy database |
| `infrastructure/scripts/restore.sh` | Restore a database dump (and files) |
| `infrastructure/scripts/status.sh` | Containers, disk, backups, certificate |

## Alerts and modules after install

- **Settings → Modules**: switch off what you do not use (for example Campaigns or Support tickets). Data is kept and comes back when you switch a module on.
- **Settings → Alerts**: check the thresholds, report times and holidays. Alerts arrive in the app and as push notifications. Times use the organization time zone (Asia/Kolkata).
- **Settings → Alerts → Server health** warns at 75, 85 and 95% disk use of the volume that holds uploads and recordings.
- Each person turns on push in **Profile → Notifications** on every device they use.

## On AWS with managed services

| Part | Service | Change |
|---|---|---|
| Database | RDS for PostgreSQL 16 | `DATABASE_URL=postgresql://...?sslmode=require` |
| Redis | ElastiCache (Valkey or Redis 7), `maxmemory-policy noeviction` | `REDIS_URL=rediss://...` |
| Files | S3 | `STORAGE_PROVIDER=s3`, see [ENVIRONMENT.md](ENVIRONMENT.md). Not needed at first: files stay on the VPS disk. |
| HTTPS | Application Load Balancer with an ACM certificate | `EDGE_MODE=behind-proxy`, with the 127.0.0.1 binding in infrastructure/compose/behind-proxy.yml changed to the private address the load balancer reaches. Allow port 80 only from the load balancer. Set the idle timeout to 120 seconds or more for live updates. |

You can run more than one `api` container. Live updates travel through Redis. The browser uses WebSocket only, so sticky sessions are not needed. Run two `worker` containers if you like: each reminder is still delivered once.

## Before real customers are called

1. Confirm with your provider and a legal adviser which number series, sender registration, calling hours, consent and do-not-call checks apply to your calls. In July 2026 TRAI clarified that promotional calls use the 140 series and that the 1600 series is for banking, financial and government service calls ([report](https://telanganatoday.com/trai-clarifies-rules-for-1600-and-140-number-series-to-prevent-misinformation)). The CRM gives you calling hours, a do-not-call list and consent records. It does **not** check the national DND register, and it does not make you compliant by itself.
2. India's DPDP Rules were notified in November 2025 with obligations phased in over 18 months ([PIB](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)). Settings, Privacy handles erasure requests, and Settings, Data retention deletes old data. Agree the periods with your adviser.
3. If you record calls, tell the customer.

## Go-live checklist

Done in the application:

- Follow-up reminders, overdue marking and two-level escalation, with breaks and meetings pausing the escalation clock
- 12 automated alerts with on/off switches and thresholds, team-scoped delivery, de-duplication, summaries and an hourly cap
- Module management with role limits, blocked pages and API, paused background jobs, and no data loss
- Web push, in-app notifications, lead import with preview and error report, exports of every record type, audit log, retention

Still to do on your side before real customers:

1. **Server and domain**: create the Linux server, point the domain at it and get the TLS certificate (steps above).
2. **Secrets**: generate a new `SESSION_SECRET`, `POSTGRES_PASSWORD` and VAPID keys for production. Do not reuse development values.
3. **Telephony**: an Exotel (or similar) account, a registered number series and the webhook address from WEBSITE_INTEGRATION.md. Until then calls are simulated (the "DEMO MODE" label).
4. **WhatsApp Business API / Telegram bot**: approved templates and tokens in Settings → Integrations, then `MESSAGING_LIVE=true`. Until then messages are sandboxed.
5. **Backups off the server**: `install-cron.sh` plus an encrypted rclone remote (VPS_DEPLOYMENT.md step 9), and one test restore.
6. **Monitoring**: an uptime check on `/api/v1/health/ready` (for example UptimeRobot) so you hear about a server outage, which the CRM itself cannot report.
7. **Legal**: the calling, consent and DPDP points in the next section.
8. **People**: create employees, teams and targets, enter holidays and leave, and have everyone turn on push notifications.
