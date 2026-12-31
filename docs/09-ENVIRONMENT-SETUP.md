# 09 · Environment setup

## Three environments

| | Development (your PC) | Test (automatic) | Production (Hostinger VPS) |
|---|---|---|---|
| Settings file | `.env` (from `.env.example`) | made by the test runners | `.env.production` (from `.env.production.example`), on the server only |
| Database | `nexzware_crm` | `nexzware_test_<time>` per run (dropped after), `nexzware_e2e` for browser tests, `nexzware_perf` for load tests (dropped after) | `nexzware_crm` in the Docker `postgres` container, no published port |
| `NODE_ENV` | `development` | `test` / `development` | `production` (enforced checks: no demo sign-in, a real session secret) |
| Demo data | optional: `npm run db:seed` | each test creates its own synthetic organization | **never**: the seed refuses production |
| Telephony and messages | demo mode and sandbox | stand-ins | demo/sandbox until credentials are added and switched on |

## Development PC (Windows, no Docker)

Already set up on this PC: Node.js, PostgreSQL 18 as a Windows service, and portable Redis in `%LOCALAPPDATA%\Redis`, which must be started by hand (`redis-server.exe redis.windows.conf`) before `npm run dev` or tests.

```
copy .env.example .env        # then set SESSION_SECRET to 32+ random characters
npm install
npm run db:migrate
npm run create-admin          # with ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME set; or npm run db:seed for demo data
npm run dev                   # http://localhost:3000
```

## Production values

| Variable | Required | Notes |
|---|---|---|
| `DOMAIN`, `APP_URL`, `API_URL` | yes | `https://` address of the CRM |
| `SESSION_SECRET` | yes | `openssl rand -hex 32`. Also encrypts provider keys saved in Settings; changing it means re-entering them. |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD` | yes | `openssl rand -hex 24` each |
| `LETSENCRYPT_EMAIL` | yes | certificate expiry notices |
| `DATA_DIR` | yes | default `/srv/nexzware-crm`: database, Redis, documents, recordings, backups |
| `NODE_ENV=production`, `DEMO_LOGIN=false` | yes | The API refuses to start otherwise |
| `DEFAULT_TIMEZONE` | yes | `Asia/Kolkata` |
| `VAPID_*` | for push | new keys for production: `npx web-push generate-vapid-keys` |
| `TELEPHONY_*`, `WHATSAPP_*`, `TELEGRAM_BOT_TOKEN`, `MESSAGING_LIVE` | when the accounts exist | [08-INTEGRATION-STATUS.md](08-INTEGRATION-STATUS.md) |
| `OFFSITE_REMOTE` | strongly advised | an rclone **crypt** remote for encrypted off-site backups |
| `BACKUP_KEEP_DAYS` (14), `OFFSITE_KEEP_DAYS` (30) | optional | |
| `*_MEM_LIMIT`, `PG_*` | optional | Container memory limits; defaults suit a 4 GB VPS. The API used up to 659 MB under the heaviest load test against its 768 MB limit: raise `API_MEM_LIMIT` to `1g` if the VPS has 8 GB. |
| `DATABASE_POOL_MAX` | optional | default 15 per process |

Check a settings file without starting anything: `NODE_ENV=production node scripts/start-production.mjs` stops with a list of problems if any value is invalid.

## First administrator on the empty production database

`deploy.sh` runs the migrations. Then, once:

```
cd /opt/nexzware-crm
sudo docker compose --env-file .env.production -f docker-compose.prod.yml -f infrastructure/compose/standalone.yml \
  run --rm -e ADMIN_EMAIL=you@yourcompany.com -e ADMIN_NAME="Your Name" -e ADMIN_PASSWORD='a long password' \
  api node packages/domain/dist/seed/create-admin.js
history -c
```

(Use `infrastructure/compose/behind-proxy.yml` instead of `standalone.yml` if the VPS already runs Nginx for other sites: [VPS_DEPLOYMENT.md, section 4](VPS_DEPLOYMENT.md#4-choose-how-the-crm-reaches-the-internet).)

It refuses to run when an organization already exists. Then sign in, set up two-step verification, and fill in Settings → Company.

## Commands

| Command | Does | Safe on production? |
|---|---|---|
| `npm run lint`, `npm run typecheck` | static checks | n/a |
| `npm test` | unit, component and integration tests on their own throwaway database | does not touch any real database |
| `npm run test:unit` / `test:integration` / `test:api` | parts of the above | same |
| `npm run test:permissions` | role, scope, organization and session tests | same |
| `npm run test:automation` | reminders, overdue, escalation, alerts, the full workflow, with a simulated clock | same |
| `npm run test:e2e:isolated` | browser tests on an isolated copy and a production build (`E2E_BROWSERS=firefox,webkit` adds those engines) | same |
| `npm run test:accessibility` | the axe-core checks only | same |
| `npm run test:performance` | load test on its own throwaway database | refuses `NODE_ENV=production` and non-local databases |
| `npm run test:smoke [-- https://crm.example.com]` | read-only checks of a running copy | **yes**, read-only |
| `npm run test:database` = `npm run db:verify` | read-only integrity checks of the configured database | **yes**, read-only |
| `npm run test:all` | lint, types, tests, browser tests | does not touch any real database |
| `npm run build`, `npm run start:production` | production build; start with configuration checks (without Docker) | |
| `npm run db:migrate` | apply migrations | yes, after a backup (`deploy.sh` backs up first) |
| `npm run db:backup` | `pg_dump`, then a restore test into a throwaway database | yes |
| `npm run db:cleanup:dry-run` | shows demo/simulated records and leftover test databases; changes nothing | yes |
| `npm run db:cleanup:demo` | removes them after a verified backup; a live database also needs `-- --confirm=<database name>` | only after reading the dry run |
| `npm run db:reset` | **deletes all data** | **never** |

## Continuous integration

`.github/workflows/ci.yml` runs audit, lint, types, migrations, all tests, the integrity check and the browser tests on every push and pull request, with throwaway PostgreSQL and Redis and a generated session secret. It uses no repository secrets and never deploys. **It has not run yet**: the project is not in a Git repository.
