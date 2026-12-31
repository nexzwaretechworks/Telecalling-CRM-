# Implementation report: Nexzware Connect, Course Enquiry CRM

31 December 2026. This covers the "Course Enquiry CRM" specification (31 sections) applied to the existing Nexzware Connect CRM. Nothing has been deployed to a live server.

## Summary

The course enquiry workflow works end to end on a local copy: sign in, quick enquiry, notes, follow-ups with reminders, documents, import, export, admissions and reports. Every step stores its data in PostgreSQL, and automated tests check each one (see [Tests](#tests)).

Two settings in the standard roles still block parts of the specification and need your decision. See [Decisions needed](#decisions-needed).

## Completed features

| Area | What works |
|---|---|
| Branding | Nexzware Connect, subtitle "Course Enquiry CRM", Chennai contact details, Asia/Kolkata, INR, DD/MM/YYYY and 12-hour time. Colours #2563EB / #0F172A / #F8FAFC, Inter font, Lucide icons. Settings → Company changes logo, colours, PDF header and footer |
| Navigation | Collapsible sidebar: Dashboard, Enquiries, Follow-ups, Calendar, Quick Notes, Courses, Admissions, Reports; Administration: Employees, Settings. Earlier modules are under **Other tools** and can be switched off in Settings → Modules |
| Sign-in | "Welcome Back", email or employee ID, show/hide password, remember me, forgot password with a reset link, rate limiting, two-step codes, Argon2id |
| Dashboard | Six cards with real counts, today's follow-ups with Call / Add note / Complete, upcoming reminders, mini calendar, notepad, recent enquiries, enquiries by course, admissions by month, conversion % |
| Quick enquiry | Alt+E drawer; only name and mobile required; ENQ-000001 numbering; More Details; Save / Save & Add Another / Save & Schedule Follow-up; duplicate mobile shows the existing student and changes nothing; several courses per student |
| Notepad | Rich text (bullets, numbers, checklists, bold, highlight), autosave indicator, pin, search, revision history, attachments, follow-up from a note, convert to enquiry, unsaved-changes guard, private by default |
| Enquiries | Filters, bulk assign / status / archive, import, export to CSV, Excel **and PDF**, quick actions (tel:, WhatsApp click-to-chat, note, follow-up, view, edit, convert) |
| Student profile | Overview, Notes & History, Follow-ups, Documents, Activity |
| Statuses | The 10 statuses, Hot/Warm/Cold, renamable and hideable by admins, reason required to close, reminders stop on convert or close |
| Follow-ups | 7 types, 8 tabs, quick times, completion saved in one transaction, reschedule with reason, Do Not Contact blocks routine follow-ups |
| Reminders | 15 min before, at time, overdue +15, repeat +30, escalation +60, all configurable; in-app, Web Push and sound; deduplicated, retried, recovered after restarts; lock-screen privacy option; UTC storage |
| Calendar | Day, week, month and agenda views; click to create; drag with confirmation; employee and course filters |
| Courses | Fee, discounted fee, mode, batches, next batch date, brochure PDF; the 9 seed courses; quoted fee never changes the course fee |
| Import | CSV and XLSX with preview, validation, duplicate detection (skip or update), error report, history; imported follow-ups get reminders |
| Documents | PDF, JPG, PNG, DOCX, XLSX; categories; upload progress; preview; rename; versions; 10 MB default limit (configurable); private storage with authorised download only; optional ClamAV scanning |
| Admissions | Fee, agreed, paid, balance, payment status; Convert sets Converted and stops reminders; no duplicate admissions; confirmation PDF |
| Reports | The 9 required reports with filters, conversion = converted ÷ enquiries in the cohort × 100 (0 when there are none), CSV / Excel / PDF |
| Settings | Company, employees (deactivate and hand over open work), roles, courses, statuses, sources, reminder timings, alerts, upload limits, storage warnings at 70/85/95%, backups status, audit log |
| Windows | `setup.bat` (first-time install, VAPID keys, administrator or demo data), `start.bat`, `stop.bat` |

## Fixed during the final check

- **Phone privacy:** an enquiry's page sent the student's full WhatsApp number to roles that may only see masked numbers. It is now masked the same way as the mobile. A new integration test covers it.
- **Follow-up lists:** after scheduling, rescheduling, completing or snoozing a follow-up, the student's Follow-ups tab kept its old list until the page was reloaded. It now refreshes at once.
- **Demo data:** `npm run db:seed` crashed on an empty database because it looked for course names from before the course catalogue change.
- **Accessibility:**
  - Grey secondary text was 4.34:1 on light grey backgrounds. It is now #5F6F86, at least 4.67:1.
  - The green Call button was 3.3:1. It now uses a tinted style at 4.79:1.
  - The selected queue row in the call desk had low-contrast grey text.
  - Fixed screen-reader labels that did not match visible text: the logo link, the search button and the mini calendar days.
  - The colour-code fields in Settings now have labels.
- **Spec gaps:**
  - Enquiry export had no PDF.
  - Disk warnings were at 75% instead of 70%.
  - Some screens still said "telecaller".

## Decisions needed

The standard roles still carry the earlier call-centre rules:

| Role (name in the app) | Spec name | Full phone numbers | Convert to admission |
|---|---|---|---|
| Telecaller | Counsellor | No: numbers are masked, so **Call** and **WhatsApp** are hidden | No |
| Team Leader | Team Leader | Yes | No |
| Management, Sales Executive | — | Yes | Yes |

The specification expects counsellors to call students from their own phone and to convert enquiries. An administrator can change this today in **Settings → Roles**: give "Telecaller" the permissions **See full phone numbers** and **Move and edit admissions**, and give "Team Leader" **Move and edit admissions**. The role can also be renamed "Counsellor" there.

I can make that the default for new installations, and add a migration that grants it on your current database. Nothing would be removed. I have not done this, because it lets more people see full phone numbers.

## Tests

Run on 31 December 2026 on Windows 11 with PostgreSQL 18 and Redis 5.0.14 (a Windows build; BullMQ recommends 6.2 or newer, and the production stack uses Redis 7).

| Check | Result |
|---|---|
| Type checks: libraries, API, worker, web, tests | Pass |
| Lint (`npm run lint`) | Pass |
| Unit, component and integration tests (`npm test`, real PostgreSQL and Redis) | 178 pass in 12 files |
| Browser tests (`npm run test:e2e:isolated`), production web build | 30 pass: 20 workflows, every page at 8 screen sizes from 390 to 1920 wide, accessibility in light and dark |

### The specification's test list

| # | Test | How it is checked | Result |
|---|---|---|---|
| 1 | Admin creates a counsellor and assigns an enquiry | Browser: admin creates the account and assigns; the counsellor signs in and sees it | Pass |
| 2 | Quick entry | Browser: Alt+E, name, mobile, course, Save | Pass |
| 3 | Conversation notes | Browser: note saved and shown on Notes & History | Pass |
| 4 | Schedule a callback | Browser and integration | Pass |
| 5 | Reminder at the configured time | Integration: 15 min before, at time, overdue, repeat and escalation, to the minute | Pass |
| 6 | Overdue and escalation | Integration | Pass |
| 7 | Rescheduling cancels old reminders | Browser (reschedule with reason) and integration (old reminders cancelled) | Pass |
| 8 | Completing stops notifications | Browser (complete) and integration (no reminders left) | Pass |
| 9 | CSV and Excel import | Browser: 2 valid rows imported, the invalid row reported; integration: Excel template | Pass |
| 10 | PDF upload, preview, download | Browser | Pass |
| 11 | Export to CSV, Excel and PDF | Browser: all three files downloaded | Pass |
| 12 | Convert to admission | Browser (as Management, see Decisions needed) and integration | Pass |
| 13 | No access to other counsellors' students | Browser (404 for another counsellor's student) and integration (teams and organizations) | Pass |
| 14 | Survives restarts | Integration: reminders caught up after downtime, without repeats | Pass |
| 15 | Desktop and mobile | Browser: every page at 8 sizes, no overflow, no script errors | Pass |
| 16 | Duplicate student | Browser: the existing student is shown and nothing changes | Pass |
| 17 | Backup restore | `infrastructure/scripts/backup.sh` and `restore.sh` exist and the backup ran once on the production stack (TESTING_REPORT.md). **A restore was not tried**: it needs Linux and Docker, which this Windows computer does not have | Not verified |

## Files created and changed

**Created:**
- `setup.bat`, `stop.bat`
- `docs/COUNSELLOR_MANUAL.md`, `docs/IMPLEMENTATION_REPORT.md`
- `tests/e2e/course-crm.spec.ts`, `tests/e2e/run-isolated.mjs`
- Migrations `20261231000300_students_notes_admissions` and `20261231000400_course_catalog`
- Web: `components/quick-enquiry.tsx`, `quick-note.tsx`, `note-editor.tsx`, `documents.tsx`, `admission-ui.tsx`, `enquiry-settings.tsx`, `quick-when.tsx`, `reminders.tsx`; pages `courses`, `admissions`, `notes`, `students/[id]`, `reset-password`
- Domain: `notes.ts`, `students.ts`, `admissions.ts`

**Changed:**
- Database schema, validation, permissions labels, settings, enquiries, follow-ups, imports, reports, alerts
- API controllers for enquiries, education, operations
- Web pages: dashboard, enquiries, student profile, follow-ups, calendar, reports, employees, settings, profile, sign-in
- Shell, theme, `next.config.mjs`, `eslint.config.mjs`, `package.json`, `.gitignore`
- Docs: README, Windows guide, VPS guide (Hostinger section), admin manual
- Integration tests for enquiries and alerts; the existing browser tests, updated to the new screens

## Known limitations

- **Stack:** the specification lists Vite, Express, pg-boss and Socket.IO for a new project. The existing, working equivalents were kept, as the specification allows: Next.js, NestJS, BullMQ and WebSocket. BullMQ needs **Redis**, so the "no separate Redis" goal is not met. Redis runs inside the same Docker stack on the VPS, with no extra cost.
- **.xls files** (Excel 97-2003) are refused with a message asking to save as .xlsx. CSV and XLSX work.
- **ClamAV** scanning works only when `CLAMAV_HOST` is set. Without it, uploads are checked by type and content but not scanned.
- **Courses on your database:** the IT services from the earlier setup are still listed next to the new courses. Archive the ones you don't want in Courses.
- **Role names** were not renamed (Telecaller is the spec's Counsellor).
- **Local `.env`:** your `.env` sets the follow-up grace and escalation minutes itself. It overrides the values in Settings until you remove those lines.
- **Disk warning levels:** if you had already saved Settings → Alerts, your saved storage levels (75/85/95) stay until you change them.
- **Calls and messages:** never sent automatically. Call opens the phone dialler and WhatsApp opens click-to-chat.

## Configuration still required

| Item | Where |
|---|---|
| Your administrator account | `setup.bat` option 1, or `npm run create-admin` on the server |
| VAPID keys | Created by `setup.bat`; on the server `npx web-push generate-vapid-keys` (VPS guide, step 5) |
| Company logo | Settings → Company |
| Domain and SSL certificate | VPS guide, steps 4 and 8 |
| Off-site backup destination and encryption key | VPS guide, step 9 |
| ClamAV (optional) | `CLAMAV_HOST` in `.env` |

## Startup commands

Windows, first time: `setup.bat`. Then every day: `start.bat`, and `stop.bat` when finished.

By hand:

```bash
npm install
docker compose up -d          # PostgreSQL and Redis
npm run db:migrate
npm run create-admin          # with ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME set; or npm run db:seed for demo data
npm run dev                   # http://localhost:3000
```

Production on the VPS: follow [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md) (`preflight.sh`, then `deploy.sh`, then `ssl-init.sh`).

## Production readiness

Ready for a supervised first deployment on the VPS once these are done:

1. The role decision above.
2. A restore test on the server (VPS guide, step 15).
3. The go-live checklist in [DEPLOYMENT.md](DEPLOYMENT.md#go-live-checklist).

Not yet done: deployment, a live HTTPS certificate on your domain, an off-site backup run, and a restore test.
