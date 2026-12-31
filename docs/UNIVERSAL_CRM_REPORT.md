# Universal Telecalling CRM: implementation report

Telecalling CRM has changed from a course-enquiry CRM into an enquiry and telecalling CRM that any business can use. Existing records, follow-ups, logins and permissions are unchanged. Nothing was deleted.

## What changed for users

### Wording
The wording changed on every screen, and in reports, exports, PDFs, notifications, search and error messages. Internal keys, table names and API paths did not change, so integrations and saved data keep working.

| Before | Now |
|---|---|
| Student Name | Full Name |
| Student / Student Details | Customer / Contact Details |
| Courses | Products & Services |
| Course Interested | Product / Service Interested In |
| Admissions / Admission Confirmed | Conversions / Converted |
| Counsellor | Telecaller |
| Enquiries by Course | Enquiries by Product / Service |
| Admissions by Month | Monthly Conversions |
| Fee, fee quotation, batch, learning mode | Price, quotation, time slot, delivery mode |
| College / School | Company |

Customer-facing PDFs are now headed Quotation, Invoice, Brochure and Order Confirmation.

### Quick Add Enquiry (Alt+E)
- **Main fields:** Full Name and Mobile Number (required), then Enquiry Type, Enquiry Source, Product / Service Interested In, Enquiry Notes and Next Follow-up.
- **Typed product:** choose **Other (type it)** to save a product or service that is not in the catalogue. Only that enquiry gets the typed name; the catalogue does not change. An admin can turn this off.
- **Notes:**
  - A large notes area that can be made larger, with the requested placeholder and a character count.
  - Each note is saved with the employee's name and the time.
  - Editing an enquiry's notes keeps the earlier text in its history.
- **Draft recovery:** a half-typed enquiry is kept on the device for the signed-in employee only. It is restored when the drawer is opened again, and removed after a save, after Discard, or after 7 days.
- **Duplicates:** once a full mobile number is typed, the drawer shows the existing customer, their enquiries, who handles them and the next follow-up, before anything is saved. Choose **Add another enquiry** or **Open and add a note**.
- **Call and WhatsApp buttons** appear beside a complete mobile number.
- **More Details** (closed by default): Email, Company Name, Alternate Mobile, Address, City, State, PIN Code, Expected Budget, Priority, Preferred Contact Method, Preferred Calling Time, Assigned Employee, Status, Tags, Attachments and the admin's custom fields.
- **Footer:**
  - Cancel, Save & Add Another, Save & Schedule Follow-up and Save fit on one line on desktop. Save is the primary button.
  - On a phone, Save spans the full width above the other buttons.
  - The footer stays fixed while the form scrolls.
- **Saving:** Ctrl+Enter saves; Ctrl+Shift+Enter saves and adds another. One submission is sent at a time, so a double click cannot save twice. Fields are checked before sending.

### Enquiry page and list
- The enquiry page shows and edits the new fields: type, typed product, budget, priority, contact preferences, PIN code, tags and custom fields.
- Older course fields (qualification, delivery mode, time slot) show only on records that already have them.
- The enquiry list:
  - has an **Enquiry type** filter;
  - shows typed products;
  - finds enquiries by typed product or tag.

### Dashboard
- **Cards:** Total Enquiries, New Today, Today's Follow-ups, Pending, Overdue, Interested Customers, Total Conversions and Conversion Rate.
- **Lists and charts:** Recent Enquiries (with type and product), Enquiries by Product / Service (typed products included), Enquiries by Source and Monthly Conversions.
- **Employee Performance** (this month): enquiries, conversions, follow-ups done and conversion rate. It lists only the employees the signed-in person is allowed to see.

### Reports and exports
- **New report:** Enquiries by type.
- **Enquiry exports (CSV, Excel, PDF):**
  - New columns: enquiry type, PIN code, preferred contact, preferred calling time, tags, created by, and one column per custom field.
  - Status and priority use the admin's names.
- **Import template:**
  - Columns are now Full Name, Mobile Number, Company, City, PIN Code, Enquiry Type, Product / Service, Quoted Price, Budget, Tags and so on.
  - Files made with the old course template still import.
  - Unknown products are kept as typed products.

### Settings, Enquiries and sources (admin)
- **Enquiry types:** the 12 requested types by default. Rename, reorder, add or stop offering a type.
- **Enquiry statuses:** rename any status, or stop offering it.
- **Priorities:** set your own names for Low, Normal and High.
- **Typed products:** allow or block them.
- **Custom fields:** text, number, date or choice list; required or optional; offered or not. They are checked on the server too.
- **Sources:** add, rename, or stop offering one. Sources are never deleted.
- **Reminder settings:** unchanged, under Follow-ups. Reminders still go out 15 minutes before and at the due time, then the overdue, repeat and escalation steps follow.

### Look
- The Telecalling CRM logo and blue brand are kept, with a new teal accent colour.
- Sidebar icons are neutral: Package for Products & Services, a badge for Conversions.

## New installations
New installations start with neutral data; existing installations keep their own data.
- **Catalogue:** Standard Package, Premium Package, Installation and Setup, Annual Maintenance Contract, Consultation, Custom Solution.
- **Message templates:** neutral wording, with the `{{product}}` placeholder (`{{course}}` still works).
- **Sources:** Incoming Call and Outgoing Call come first.
- **Hidden sources:** the four education sources are kept but not offered.
- **Quotation terms:** neutral wording.

## Database migration
`packages/database/prisma/migrations/20261231000500_universal_enquiry/migration.sql` only adds and renames. It deletes nothing.

- **New columns in `leads`:** `enquiry_type`, `custom_product`, `pincode`, `preferred_contact`, `preferred_call_time` (all optional), plus `tags` (an empty list by default) and an index on `(organization_id, enquiry_type)`.
- **New column in `lead_sources`:** `hidden` (false by default).
- **Missing sources** are added for each company: Incoming Call, Outgoing Call, WhatsApp, Website, Facebook, Instagram, Google Ads, Email, Walk-in, Referral, Other. Existing keys are left alone.
- **Renamed, only where the name was still the old default:** "Incoming call" to "Incoming Call", and "Referral (student / parent)" to "Referral". The same applies to stage names: Eligible becomes Qualified, Counselling Done becomes Requirement Discussed, and so on, up to Not Joined becoming Lost. Names an admin chose are kept.
- **Hidden, not deleted:** the education sources (Education fair, Seminar / workshop, School / college visit, Education portal). They stay on older enquiries and in reports.

New settings (enquiry types, priority names, typed products, custom fields) live in the existing settings record and get their defaults automatically.

**Applied to:**
- The isolated test database, from a fresh setup.
- The local development database `nexzware_crm`. It was backed up first to `backups/nexzware_crm-before-universal-2026-12-31.dump`; the `backups` folder is ignored by Git. Afterwards it still had its 1 enquiry, the 4 education sources were hidden, the stages had neutral names, and Outgoing Call had been added.
- **Not** applied to the VPS. Nothing was deployed.

## New API
| Endpoint | Purpose |
|---|---|
| `GET /api/v1/leads/check-phone?phone=` | Duplicate check while typing. Needs `leads.create`. Changes nothing, and masks the number for roles without `leads.view_phone`. |
| `PATCH /api/v1/sources/:id` with `{ hidden }` | Offer a source in forms or stop offering it (`settings.manage`). Renaming works as before. |
| `GET /api/v1/leads?enquiryType=&tag=` | New list filters (exports accept them too). |
| `GET /api/v1/home` | Now also returns `cards.interested`, `bySource` and `team`. |

## Files changed
- **Database:** `packages/database/prisma/schema.prisma`, the new migration.
- **Shared:**
  - `packages/shared/src/constants.ts`: enquiry types, contact methods, calling times, priority names, custom field kinds, legacy sources, neutral stage names.
  - `packages/shared/src/modules.ts` and `packages/shared/src/permissions.ts`: wording only; keys unchanged.
- **Validation:** `packages/validation/src/index.ts`: new enquiry fields, settings for types, priorities and custom fields, source visibility, filters.
- **Domain (`packages/domain/src/`):**
  - `leads.ts`: new fields, tags, custom field and enquiry type checks, kept note history, `checkPhone`, search, filters, export columns.
  - `home.ts`: dashboard figures.
  - `analytics.ts`: Enquiries by type report, typed products.
  - `imports.ts`: new template, old columns still accepted.
  - `sales.ts`: hiding sources.
  - `settings.ts`: defaults.
  - `documents.ts`: customer-facing PDF wording.
  - `messaging.ts`: `{{product}}`.
  - `seed/base.ts` and `seed/seed.ts`: neutral starting data.
  - `core.ts`, `data-export.ts`, and wording in `admissions.ts`, `ai.ts`, `alerts.ts`, `calls.ts`, `deals.ts`, `followups.ts`, `meetings.ts`, `outcomes.ts`, `students.ts`, `support.ts`, `website.ts`.
- **API:** `apps/api/src/controllers/leads.ts` (check-phone) and `apps/api/src/controllers/operations.ts` (source visibility, `hidden` in lookups). `education.ts` has wording changes only.
- **UI kit:** `packages/ui/src/overlay.tsx` (optional dialog width and footer layout), `packages/ui/src/theme.css` (teal accent).
- **Web:**
  - `components/quick-enquiry.tsx`: rewritten.
  - `components/enquiry-settings.tsx`: rewritten.
  - `app/(app)/overview/page.tsx`: the dashboard.
  - `app/(app)/leads/[id]/page.tsx` and `app/(app)/leads/page.tsx`.
  - `components/shell.tsx`: sidebar icons and labels.
  - `lib/types.ts`.
  - Wording only in the remaining pages and components listed by the file scan: admissions, analytics, assistant, calendar, calls, campaigns, communication, contact, courses, customers, employees, follow-ups, notes, payments, pipeline, profile, quotations, reports, settings, students, support, layout, manifest and their components.
- **Tests:**
  - New: `tests/integration/universal.test.ts` (9 tests).
  - Updated: `tests/integration/enquiry.test.ts`, `branding.test.ts`, `alerts.test.ts`.
  - Updated, with 2 new tests: `tests/e2e/course-crm.spec.ts` (Quick Add on desktop and on a phone). Also updated: `tests/e2e/flows.spec.ts`.
- **Docs:** `README.md`, `docs/ADMIN_MANUAL.md`, `docs/COUNSELLOR_MANUAL.md` (now the telecaller enquiry manual), this report.

## Test results (31/12/2026)
| Check | Result |
|---|---|
| TypeScript: all packages (`tsc -b`), web app, tests | Pass |
| ESLint, whole repository | Pass, 0 problems |
| Unit and integration tests (`npm test`) | 187 of 187 pass, in 13 files; was 178 before the 9 new tests |
| Browser tests on a fresh production build (`npm run test:e2e:isolated`) | 44 of 44 pass |

The browser tests include accessibility checks in light and dark themes, every page at 8 screen sizes from 1920×1080 down to 390×844, the new Quick Add tests, conversion, import, export and access control.

Regressions found and fixed during testing:
- The demo seed assumed 8 catalogue items.
- The Mobile Number label no longer pointed at its input after the call buttons were added. This was an accessibility bug, found by the tests.
- Three integration tests and one browser test still expected the old wording or the old import columns.

## Limitations and notes
- **Existing data is not reworded.**
  - The local database still has its earlier course catalogue, templates and permission descriptions. The migration renames only the defaults listed above.
  - Rename or deactivate old courses under **Products & Services**, and edit templates under **Communication**.
  - Old enquiries keep their qualification, delivery mode and time slot values; those fields show only where a value exists.
- **Some internal names still say "course" or "admission".** Code, database tables, API paths (`/admissions`, `/courses`), permission keys and enquiry numbers (`ADM/...` on letters) were kept on purpose, so links and integrations do not break. Only people reading the code or the API see them.
- **Role permissions are unchanged.**
  - Telecallers still cannot see full numbers (`leads.view_phone`) or confirm conversions (`deals.manage`). On their screens the call and WhatsApp buttons appear only where the number is visible.
  - The question of changing this, asked earlier, is still open.
- **Drafts stay on one device.** They are kept in the browser, for one employee, on one device. They do not move between devices.
- **Leftover test databases.** The local PostgreSQL server has several leftover `nexzware_test_…` databases from earlier interrupted test runs. They were not removed.
