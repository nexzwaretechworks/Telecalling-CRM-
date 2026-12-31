# 01 · Project audit

Telecalling CRM · production readiness review · 31 December 2026

## Baseline, before any change

| Item | Finding |
|---|---|
| Version control | **The project folder is not a Git repository.** There is no commit history, no remote and no record of who changed what. `.gitignore` is ready. This is a launch blocker (see [15-PRODUCTION-LAUNCH-CHECKLIST.md](15-PRODUCTION-LAUNCH-CHECKLIST.md)). |
| Machine | Windows 11, Node.js 26.15, PostgreSQL 18.6 (native service), Redis 5.0.14 (portable build), 12 CPU cores, 31 GB RAM. No Docker. |
| Connected database | `nexzware_crm` on `localhost:5432`: the **local development database**. No production database exists or is reachable from this machine. Nothing has been deployed to the VPS. |
| Running services | The developer's own API and web servers on ports 4000 and 3000. All tests ran on separate copies (ports 3100, 4100, 4200 and throwaway databases), so the running copy was not disturbed. |
| Type checks | Pass (`npm run typecheck`) |
| Lint | Pass, 0 problems (`npm run lint`) |
| Unit, component, integration tests | 187 of 187 pass, 13 files (`npm test`), before this review's changes. After: 208 of 208, 14 files ([03](03-FUNCTIONAL-TEST-REPORT.md)) |
| Dependency audit | 0 known vulnerabilities (`npm audit`) |

## What the system is

| Part | Technology | Size |
|---|---|---|
| `apps/web` | Next.js 16 (React), Tailwind | 29 page groups (dashboard, enquiries, Call Desk, calls, follow-ups, calendar, pipeline, quotations, customers, payments, campaigns, support, quality, monitoring, attendance, reports, analytics, assistant, notes, communication, employees, settings, audit log, profile, contact, and the older admissions/students/courses pages under their new names) |
| `apps/api` | NestJS REST API + Socket.IO live updates at `/ws` | 211 routes in 9 controllers; OpenAPI at `/api/docs` in development only |
| `apps/worker` | BullMQ worker | Queues: reminders, call simulator, messages/push, maintenance (15 s reminder sweep, 10 min housekeeping, 1 min alerts, 02:30 retention) |
| `packages/domain` | Business rules, shared by API and worker | One place for every rule |
| `packages/database` | Prisma 7 + PostgreSQL | 65 tables, 9 migrations |
| `integrations/` | Telephony (mock, Exotel), WhatsApp Cloud API, Telegram, AI (Ollama, Groq, Gemini, OpenRouter + built-in parser) | |
| `infrastructure/` | Docker image, production compose, Nginx (HTTPS), deploy / rollback / backup / restore / preflight / status scripts | |

## Background jobs and automation

| Job | Trigger | Durability |
|---|---|---|
| Follow-up reminders (15 min before, due, overdue, repeat, escalation, second escalation) | Delayed BullMQ job per reminder | Every reminder is a row in PostgreSQL. A sweep every 15 s delivers anything Redis lost; it also runs at worker start ("N reminders recovered"). 5 attempts, exponential back-off, failed jobs kept 7 days. A reminder whose follow-up changed (version check) or finished is cancelled instead of sent. |
| Alerts (12 kinds, incl. storage, backup age, integration failures) | Every minute | Deduplicated by key per day |
| Housekeeping: quotation expiry, stale calls, session clean-up | Every 10 minutes | Idempotent |
| Retention (recordings and data past their retention date) | 02:30 Asia/Kolkata | Only what the admin's retention setting allows |
| Message and push delivery | Queue | 5 attempts; marked failed after the last |

## Demo, mock and development-only items

| Item | Where | Production status |
|---|---|---|
| Demo seed (19 employees, 500 enquiries, shared password) | `npm run db:seed` | Refuses to run when `NODE_ENV=production`; refuses any non-empty database. |
| Demo sign-in (pick a role) | `/auth/demo-accounts`, `/auth/demo-login` | Off unless `DEMO_LOGIN=true`; the configuration refuses to start production with it on; only lists `@demo.nexzware.local` accounts. Verified off by `npm run test:smoke`. |
| Mock telephony ("DEMO MODE" calls, generated tone recordings) | `TELEPHONY_PROVIDER=mock` | The default until Exotel credentials are set. Every simulated call is marked `is_simulated` and labelled DEMO MODE on screen. |
| Messaging sandbox | `MESSAGING_LIVE=false` | Messages are stored and labelled Sandbox, never sent. |
| API documentation | `/api/docs` | Not served in production. |
| Hard-coded dashboard figures or chart values | none found | Every dashboard number is a database query (`packages/domain/src/home.ts`). Verified with an empty database: all zero ([03](03-FUNCTIONAL-TEST-REPORT.md)). |
| Mock API responses | none found outside the mock telephony provider and the sandbox | |
| Console output | 2 start-up lines (API, worker). No secrets. | Kept |
| Source maps in the browser | Off (`productionBrowserSourceMaps: false`) | |

## Not implemented (honestly absent, not faked)

Payment gateway (payments are confirmed by a person with a reference), email and SMS (removed earlier at the owner's request), self-service password reset by email (the request goes to an administrator, and the screen says so), external calendar sync (the calendar is internal), WebRTC browser calling, predictive dialling, national DND scrubbing. See [08-INTEGRATION-STATUS.md](08-INTEGRATION-STATUS.md).

## Defects found during this review

All are listed with root cause, fix and regression test in [13-BUG-FIX-REPORT.md](13-BUG-FIX-REPORT.md): 13 defects, all fixed (2 of them introduced and caught during this review).

## Recovery plan used before any database change

1. Full `pg_dump` of `nexzware_crm`: `backups/nexzware_crm-pre-launch-2026-12-31.dump` (285 KB).
2. Restore test into a throwaway database `nexzware_restore_check`; the row count of every table compared: 66 tables, 437 rows, identical fingerprint. The throwaway database was then dropped.
3. Dry run of the cleanup, inside a transaction that was rolled back.
4. The cleanup tool takes and verifies a second backup itself before it changes anything (`backups/nexzware_crm-2026-12-31T06-42-14.dump`).
5. To undo: `pg_restore --clean --if-exists -d nexzware_crm backups/nexzware_crm-pre-launch-2026-12-31.dump`.
