# 03 · Functional test report

31 December 2026 · final run on the development PC after all fixes in [13](13-BUG-FIX-REPORT.md)

Every figure here comes from a run on this date. Nothing marked ✅ was assumed: it was executed and passed. Tests ran on throw-away copies (their own databases, Redis database and ports); the developer's running copy and the development database were never used by a test.

## Final results

| Suite | Command | Passed | Failed | Notes |
|---|---|--:|--:|---|
| Type check | `npm run typecheck` | ✅ | 0 errors | all workspaces |
| Lint | `npm run lint` | ✅ | 0 problems | |
| Unit, component and integration tests | `npm test` | **220** | 0 | 15 files; also 220/220 on Node 22.24 (the production runtime) |
| Browser tests, production build | `E2E_BROWSERS=firefox,webkit npm run test:e2e:isolated` | **111** | 0 | Chromium, Firefox, WebKit; rerun after the sign-in page redesign (110/111 on the full run; the one Firefox failure was a race in the audit-log test, fixed and rerun green in all three browsers, see below) |
| Dependency audit | `npm audit` | ✅ | 0 vulnerabilities | production and development dependencies |
| Smoke test against the running app | `npm run test:smoke` | 8 checks | 0 | read-only |
| Database integrity | `npm run db:verify` | all checks | 0 | development database |

### Unit, component and integration tests by file

| File | What it covers | Passed |
|---|---|--:|
| `tests/unit/shared.test.ts` | India time and calling hours, phone numbers and masking, money, KPIs, outcome rules, input validation | 22 / 22 |
| `tests/unit/integrations.test.ts` | Exotel requests and callbacks, WhatsApp and Telegram providers, AI answer checking, the built-in command parser | 13 / 13 |
| `tests/web/components.test.tsx` | call outcome panel, website enquiry form, dialogs and error messages for screen readers | 10 / 10 |
| `tests/integration/access.test.ts` | sign-in, Argon2id, lock-out, two-step sign-in, sessions, CSRF, every role's permissions, organization isolation, audit log, secret encryption | 31 / 31 |
| `tests/integration/enquiry.test.ts` | quick enquiry, duplicates, follow-up completion, reminder timeline, admissions, notes, documents, import, password reset, dashboard, hand-over | 22 / 22 |
| `tests/integration/leads.test.ts` | duplicates, assignment races, editing, export, snooze, catch-up after downtime, website form, erasure | 20 / 20 |
| `tests/integration/sales.test.ts` | pipeline rules, money and document numbering, PDFs, payments, reports, quality, support, messages, attendance, AI assistant | 19 / 19 |
| `tests/integration/launch.test.ts` | **new**: empty database, employee lifecycle, every follow-up category, India midnight, notifications, rejected/lost/cancelled sales, no caching of API answers, deleting enquiries, calling switched off in production | 24 / 24 |
| `tests/integration/alerts.test.ts` | module switches, alerts, working hours, leave, daily report, exports | 14 / 14 |
| `tests/integration/calls.test.ts` | call states, do-not-call, calling hours, outcomes, Exotel webhooks | 14 / 14 |
| `tests/integration/universal.test.ts` | enquiry types, custom fields, duplicates and sources, dashboard | 9 / 9 |
| `tests/integration/branding.test.ts` | product name, company details, footer | 8 / 8 |
| `tests/integration/storage.test.ts` | recordings, retention, **no deletion without approval** | 6 / 6 |
| `tests/integration/workflow.test.ts` | one 29-step journey: Excel import → calls → follow-ups → quotation → payment → won customer | 1 / 1 |
| `tests/unit/config.test.ts` | **new**: production settings refuse demo sign-in, weak or example secrets, CHANGE_ME placeholders, plain http | 7 / 7 |
| **Total** | | **220 / 220** |

### Browser tests

| Spec | Chromium | Firefox | WebKit (Safari engine) |
|---|--:|--:|--:|
| `setup.ts` (signs in each test person) | 8 | — | — |
| `flows.spec.ts`: sign-in, calls, enquiries, import, reschedule, navigation, reports, payments, settings, dark mode, deleting an enquiry | 15 | 15 | 15 |
| `pages.spec.ts`: every page at 11 screen sizes, plus accessibility (WCAG 2.1 AA, axe) light and dark | 13 | 13 | 13 |
| `course-crm.spec.ts`: employee created and assigned, quick enquiry, notes, documents, duplicates, export, import, conversion, privacy between telecallers | 8 | — | — |
| `branding.spec.ts`: logo, footer, contact details; **new**: sign-in page at 320×640, 390×844, 768×1024, 1366×768, 1440×900, 1920×1080 (no sideways scroll, form not covered by the background) and still background for reduced motion | 11 | — | — |
| **Total: 111 passed, 0 failed** | 55 | 28 | 28 |

Sign-in page redesign (31/12/2026): the first full run had 5 failures because the animated background drew through the browser's software renderer (no GPU in headless test browsers) and starved the page. Fixed in the product, not the tests: software renderers and slow devices now get the still image. The audit-log test assumed its entry was the newest row while other browsers wrote entries at the same moment; it now looks among the newest rows.

Screen sizes checked on every page (no sideways scrolling, no cut-off text, no control outside the window): 1920×1080, 1536×864, 1440×900, 1366×768, 1280×720, 1024×768, 768×1024, 414×896, 390×844, 375×667, 320×568.

"Edge" is the Chromium engine and is covered by the Chromium run; it was not run as a separate browser. Real phones were not used: the phone sizes are emulated.

## Business workflows

| Workflow | Covered by | Result |
|---|---|---|
| 1 · Enquiry: create with name and mobile only, numbering, duplicate check, assignment, first follow-up, close with reason | `enquiry`, `leads`, `flows` (browser) | ✅ |
| 2 · Follow-up automation: reminders before/at/after, escalation, snooze, reschedule, cancel, all 8 categories, India time | `enquiry`, `leads`, `launch`; details in [04](04-AUTOMATION-TEST-REPORT.md) | ✅ |
| 3 · Sales: deal, quotation, approval, invoice, payment, won; **and** rejected quotation, lost deal, cancelled invoice | `sales`, `workflow`, `launch` | ✅ |
| 4 · Employee lifecycle: create, role and team, sign in, receive work, deactivate (session ends at once), hand over, self-deactivation refused | `launch`, `enquiry`, `access` | ✅ |
| 5 · Notifications: created on assignment, opens the record, unread count, privacy between employees | `launch` | ✅ |
| Empty database after cleanup: every figure 0, no invented data; first real enquiry gets `ENQ-000001` | `launch` | ✅ |

## Commands

| Need | Command |
|---|---|
| Everything that runs on one PC | `npm run test:all` |
| Unit / integration only | `npm run test:unit`, `npm run test:integration` |
| Permissions, automation, database | `npm run test:permissions`, `npm run test:automation`, `npm run test:database` |
| Browser tests (production build, own database and ports) | `npm run test:e2e:isolated`; add `E2E_BROWSERS=firefox,webkit` for the other engines |
| Accessibility only | `npm run test:accessibility` |
| Load test (synthetic data, own database, removed afterwards) | `npm run test:performance` ([06](06-PERFORMANCE-REPORT.md)) |
| Smoke test of a running copy (read-only) | `npm run test:smoke` or `node scripts/smoke.mjs https://<address>` |

Secret scan used for [05](05-SECURITY-REVIEW.md) (outside `node_modules`, build output, `.env` and backups):

```bash
grep -rInE "BEGIN [A-Z ]*PRIVATE KEY|AKIA[0-9A-Z]{16}|sk_live_|ghp_[A-Za-z0-9]{30}|xox[bp]-|AIza[0-9A-Za-z_-]{35}|(password|secret|api[_-]?key|token)[\"']?\s*[:=]\s*[\"'][^\"'\$<{ ]{12,}" \
  --exclude-dir={node_modules,.next,dist,test-results,playwright-report,backups,.e2e-logs,screenshots} --exclude=.env --exclude=package-lock.json .
```

Result: no keys or real passwords. It finds only passwords of throw-away test accounts in `tests/`, and the documented demo password in `docs/API.md` (demo accounts exist only when the demo seed is loaded, which is refused when `NODE_ENV=production`).

## Not tested (needs the server, real services or people)

| Item | Why not | Where it is tracked |
|---|---|---|
| Deployment, HTTPS certificate, cron jobs, restore and rollback **on the VPS** | No server access in this review; no Docker on this PC | [15](15-PRODUCTION-LAUNCH-CHECKLIST.md) C–D |
| Real phone calls (Exotel), WhatsApp, Telegram, AI provider | No credentials; never tested against real customers | [08](08-INTEGRATION-STATUS.md) |
| Push notifications on a real device | Needs a real browser subscription | [04](04-AUTOMATION-TEST-REPORT.md) |
| Real phones and tablets, Safari on iOS, Edge as its own browser | Emulated sizes and engines only | [14](14-USER-ACCEPTANCE-CHECKLIST.md) |
| User acceptance by each role | Needs the people who will use it | [14](14-USER-ACCEPTANCE-CHECKLIST.md) |
| The CI workflow | No Git repository, so it has never run | [15](15-PRODUCTION-LAUNCH-CHECKLIST.md) A |
