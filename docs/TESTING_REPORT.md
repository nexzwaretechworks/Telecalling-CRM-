# Testing report

30 December 2026, on Linux with Node.js 22.24, PostgreSQL 16, Redis and Chromium.

## Results

| Check | Result |
|---|---|
| Type checks (server, web, tests) | Pass |
| Lint | Pass |
| Production web build | Pass |
| Unit tests | 35 pass |
| Component tests (React Testing Library) | 10 pass |
| Integration tests (real PostgreSQL and Redis, HTTP requests) | 85 pass |
| Browser tests: tasks | 15 pass |
| Browser tests: layout and accessibility | 10 pass |
| `npm audit` | 0 known vulnerabilities |
| Docker images and production stack | Built and run once with HTTPS (see below) |
| Fresh copy with the README commands | Works |

## The complete workflow

`tests/integration/workflow.test.ts` runs the 29 steps from the brief with a controlled clock: administrator creates the team and telecaller, the team leader imports an Excel file, duplicates are found, leads are assigned, the telecaller makes a simulated call and saves *Call back tomorrow 11:00 AM*. Nothing is sent at 10:44, one reminder at 10:45, overdue at 11:10, escalation at 11:30. Rescheduling cancels the old reminders. Then interested, opportunity, demo, quotation with approval, negotiation, won, customer, invoice, onboarding, dashboard and full history.

## What else the integration tests prove

| Area | Examples |
|---|---|
| Sign-in | Argon2id, lockout, same answer for unknown email and wrong password, idle and revoked sessions, CSRF, two-step sign-in |
| Roles | 14 areas checked for all seven roles, writes beyond the role refused, own-lead and own-team limits |
| Organizations | Reading, changing, searching and referring to another organization's data refused |
| Races | Double click makes one call, two people cannot ring one customer, five claimers get one lead, five workers send one reminder, document numbers do not repeat |
| Calls | Duplicate, late and out-of-order events, hold time, a silent provider, transfer |
| Webhook | Wrong secret, replay, wrong order, unknown call |
| Reminders | Recovery after downtime, snooze, no reminder for finished work |
| Do not call | Blocked in the queue, for calls, and after the lead is deleted and added again |
| Money | Exact paise, overpayment refused, repeated payment counted once, no "paid" without a payment |
| Reports | Dashboard, report and list give the same numbers, all 15 reports in CSV, Excel and PDF |
| Assistant | Nothing changes before confirmation, no more rights than the user, asks before using an outside provider, survives a provider failure |

## Screens

All 23 pages were opened at 1920×1080, 1536×864, 1440×900, 1366×768, 1280×720, 1024×768, 768×1024 and 390×844. The test fails on sideways scrolling, controls outside the window, button text that does not fit, cut-off dates, script errors and failed requests. axe-core checks WCAG 2.1 A and AA rules in light and dark mode. Pictures are in [screenshots](screenshots).

Automated checks find only part of all accessibility problems. No test with a screen reader was made.

## Problems the tests found, now fixed

- The request limit counted a whole office as one person, because everyone shares one internet address. It now counts each signed-in person.
- Team leaders were offered employees of other teams in the assignment list.
- Dialogs did not return the keyboard focus after closing.
- An unknown service name from the website was lost.
- The header was 5 pixels too wide at 1280 pixels for team leaders.
- Follow-up date and time were cut off in narrow windows.
- 14 known vulnerabilities in dependencies.

## Production stack

`docker-compose.prod.yml` was started with a self-signed certificate: migrations, first administrator, secure cookie, HTTP redirect, live updates through Nginx, hidden API documentation, refused demo seed, and the backup script. A restore and a certificate renewal were not tried.

## Not tested

- `start.bat` on a real Windows computer. Its Node.js and Docker commands were run one by one on Linux.
- Any real provider: Exotel, WhatsApp, Telegram, S3, Groq, Gemini, OpenRouter, Ollama. Exotel, WhatsApp, Telegram and the AI client were tested against stand-ins.
- Voice input with real Tamil speech.
- Load with 100 people at the same time.
- Firefox and Safari.
- `npm run db:reset`: it deletes data, and Prisma asks for the owner's consent before an AI tool may run it.

## Run the tests

```bash
npm test                        # unit, component, integration
npx playwright install chromium
npm run dev                     # in another window, with demo data
npm run test:e2e                # changes demo data
```
