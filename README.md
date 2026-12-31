# Telecalling CRM

Telecalling CRM, developed by [Nexzware](https://nexzware.com/): product / service enquiries, quick enquiry entry, a digital notepad, follow-ups with reminders that cannot be forgotten, a calendar, products and services, conversions, documents, imports, exports and reports. The earlier telecalling tools (call desk, pipeline, quotations, support, quality) are kept under **Other tools** and can be switched off in Settings → Modules.

![Dashboard](docs/screenshots/dashboard.png)

## Start on Windows

1. Install [Node.js 22.12 or newer](https://nodejs.org) and [Docker Desktop](https://www.docker.com/products/docker-desktop/), and start Docker Desktop.
2. Double-click `setup.bat` once. It installs everything, creates the notification keys, and asks whether to create your administrator account or load invented demo data.
3. Double-click `start.bat` to open the CRM at http://localhost:3000. Double-click `stop.bat` to close it; your data is kept.

The first start takes a few minutes. [docs/WINDOWS_INSTALL.md](docs/WINDOWS_INSTALL.md) covers common problems.

## Start by hand

```bash
cp .env.example .env     # then set SESSION_SECRET to 32 or more random characters
npm install
docker compose up -d     # PostgreSQL and Redis
npm run db:migrate
npm run db:seed          # demo data: 19 employees, 500 leads, 50 deals
npm run dev
```

| Address | What |
|---|---|
| http://localhost:3000 | The CRM |
| http://localhost:4000/api/docs | API documentation (development only) |

All demo accounts use the password `Nexzware@123`. Demo phone numbers start with `+91 10`, a range no Indian phone uses (Delhi landlines are `+91 11`), and demo calls are simulated, so nobody can be called by accident. Never load demo data into a live system: see [docs/02-DATABASE-CLEANUP-REPORT.md](docs/02-DATABASE-CLEANUP-REPORT.md).

## What works without any account

Calls, WhatsApp and Telegram run in a clearly marked demo or sandbox mode. The CRM does not send email or SMS. Nothing leaves your computer until you add credentials **and** switch the provider on. See [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md).

## Documents

| For | Read |
|---|---|
| Telecallers | [Telecaller manual](docs/COUNSELLOR_MANUAL.md) |
| Call desk users | [Telecaller manual](docs/TELECALLER_MANUAL.md) |
| Administrators and team leaders | [Administrator manual](docs/ADMIN_MANUAL.md) |
| Installing | [Windows](docs/WINDOWS_INSTALL.md), [environment and API keys](docs/ENVIRONMENT.md), [Hostinger or any VPS](docs/VPS_DEPLOYMENT.md), [production overview](docs/DEPLOYMENT.md) |
| Website team | [Website enquiry form](docs/WEBSITE_INTEGRATION.md) |
| Developers | [API](docs/API.md), [testing report](docs/TESTING_REPORT.md) |
| Everyone | [Implementation report](docs/IMPLEMENTATION_REPORT.md), [branding report](docs/BRANDING_REPORT.md), [universal CRM report](docs/UNIVERSAL_CRM_REPORT.md), [progress and what is still open](docs/PROGRESS.md), [known limitations](docs/KNOWN_LIMITATIONS.md) |

## How it is built

```
apps/web        Next.js interface
apps/api        NestJS REST API, live updates (WebSocket at /ws)
apps/worker     BullMQ worker: reminders, escalations, messages, simulated calls, clean-up
packages/       shared rules, validation, database (Prisma), business logic (domain), UI components, configuration
integrations/   telephony, whatsapp, telegram, ai
infrastructure/ Docker and Nginx
tests/          unit, integration, web, e2e
```

Business rules live in `packages/domain`. The API and the worker both call it, so a rule exists once. PostgreSQL is the source of truth for every reminder. Redis only wakes the worker on time, and a sweep every 15 seconds delivers anything Redis lost.

## Commands

| Command | Does |
|---|---|
| `npm test` | Unit, component and integration tests. Needs PostgreSQL and Redis. Creates and removes its own database. |
| `npm run test:e2e:isolated` | Browser tests on a separate copy (database `nexzware_e2e`, ports 3100 and 4100). Your own data and running servers are not touched. First run `npx playwright install chromium`. |
| `npm run test:e2e` | The same tests against a copy you already run with demo data. |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run build`, `npm start` | Production build and start |
| `npm run create-admin` | First administrator on an empty production database |
| `npm run db:reset` | **Deletes all data** and recreates an empty development database |
