# Progress

30 December 2026

## Working and tested

Module management (Settings → Modules: switch modules off or limit them to roles, with pages, API and background jobs blocked and data kept). Twelve automated alerts with thresholds, on/off switches, holidays and leave (Settings → Alerts, Settings → Leave and holidays), delivered in the app and by push. Exports of every record type and a lead import template (Settings → Data import and export). Backup status reporting from `infrastructure/backup.sh`. The test enquiry page was removed.

Sign-in with two-step codes, seven roles, employees, teams, shifts, attendance, leads with import, export, assignment and merging, Call Desk, follow-ups with reminders and escalation, calendar, pipeline, quotations with approval and PDF, customers, invoices and confirmed payments, support tickets, campaigns, monitoring, quality, 15 reports, website enquiries, notifications, built-in assistant, settings, encrypted integration keys, audit log, privacy tools, backups, Docker production stack.

## Education CRM redesign (31/12/2026)

- Wording across the app, notifications, reports and exports: enquiries, students, courses, admissions, fee quotations, counsellors. Database keys did not change, so history and reports carry over.
- Admission stages renamed by key: New Enquiry, Contacted, Interested, Eligible, Counselling Done, Demo Class / Campus Visit, Fee Quotation Sent, Fee Discussion, Admission Confirmed, Not Joined. Only stages that still had their original names changed.
- New enquiry sources: walk-in, YouTube, education fair, seminar, school or college visit, education portal.
- Courses have a duration, mode, eligibility, highlights and syllabus. Migration `20261231000100_education_courses`.
- Settings, Company: central company details, colours, PDF header and footer, signatory, currency, time zone, logo, favicon, signature and seal.
- Branding on the sign-in page, a footer on every page, a Contact & support page, PDF letterheads, Excel title rows and message template placeholders. Migration `20261231000200_education_wording` renamed the organization to "Nexzware" and replaced the hard-coded company name in templates with `{{org_name}}`. No rows were deleted.
- New documents: course brochure, admission confirmation letter.
- Tests: 156 pass (8 new in `tests/integration/branding.test.ts`). Lint and typechecks are clean.

## Course Enquiry CRM (31/12/2026)

The 31-section specification is implemented and checked: see [IMPLEMENTATION_REPORT.md](IMPLEMENTATION_REPORT.md).
- 178 unit and integration tests and 30 browser tests pass. Lint and type checks are clean.
- New: setup.bat and stop.bat, the counsellor manual, a Hostinger section in the VPS guide, and `npm run test:e2e:isolated`, which tests a separate copy without touching your data.
- Open: the role permissions decision (counsellors cannot see full numbers or convert by default), and a backup restore test on the server.

## Simulated

| Part | What happens |
|---|---|
| Calls | A pretend customer answers, is busy or does not pick up. Always marked DEMO MODE |
| Recordings | A generated sound instead of speech |
| WhatsApp, Telegram | Stored in the CRM, marked Sandbox, never sent |
| Employees, customers, phone numbers | Invented. The numbers cannot be dialled |

## Built, waiting for your account

| Part | You need | Cost |
|---|---|---|
| Real calls | Exotel account, KYC, ExoPhone, API key, public `https://` address | Paid |
| WhatsApp | Meta Business account, phone number ID, permanent token | Paid by Meta's rates |
| Telegram | Bot token | Free |
| Outside AI | Groq, Gemini, OpenRouter key, or Ollama on your computer | Free and paid plans |
| Transcription | Groq key | Free and paid plans |
| File storage | Private S3 bucket | Paid |
| Live system | Server, domain, certificate | Paid |

[ENVIRONMENT.md](ENVIRONMENT.md) says where to get each key. None of these was tried with a real account.

## Still open

- Put the code into a GitHub repository
- Production server, secrets, backups and monitoring: see the go-live checklist in [DEPLOYMENT.md](DEPLOYMENT.md#go-live-checklist)
- Add the form to nexzware.com ([WEBSITE_INTEGRATION.md](WEBSITE_INTEGRATION.md)). The live website was not touched
- Confirm calling rules with your provider and a legal adviser before the first real call
- First run of `start.bat` on Windows
- The items under "Not included" in [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md)
