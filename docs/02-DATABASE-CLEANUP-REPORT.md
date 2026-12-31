# 02 · Database cleanup report

31 December 2026 · database `nexzware_crm` on `localhost` (local development; no production database exists yet)

## How demo records are identified

A record is treated as demo or simulated **only** when the software itself marked it. Names, email addresses and dates are never enough on their own.

| Marker | Set by | Why it is reliable |
|---|---|---|
| User email ends `@demo.nexzware.local` | the demo seed | `.local` cannot receive mail; no real person signs up with it |
| Enquiry code `NXL-…` **and** phone `+9110…` | the demo seed | The app numbers real enquiries `ENQ-…`; `+91 10` is not an allocated Indian range. Both must match. (`+91 1…` alone is **not** safe: Delhi landlines are `+91 11…`. The README said otherwise and was corrected.) |
| `call_logs.is_simulated = true` | the mock telephony provider | No real call took place; the recording is a generated tone |

## Inventory before cleanup

| Check | Result |
|---|---|
| Organization | 1, "Nexzware", created by `npm run create-admin` (not the seed: the seed creates 19 users) |
| Users with the demo domain | 0 |
| Enquiries or customers with seed markers | 0 |
| Simulated calls | **1** (with 3 call events, 0 recording files) |
| Sandbox messages | 0 |
| Leftover databases of interrupted test runs on this server | 7 (`nexzware_test_…`); 6 older than 6 hours |

### Records kept because they are, or may be, genuine

| Record | Evidence | Decision |
|---|---|---|
| Super Admin `admin@…` | created by `create-admin`, signs in daily | **Kept**: authorized administrator |
| Telecaller account | created by the administrator on the Employees page | Kept |
| 1 enquiry / customer record with a valid Indian mobile number and the company's own email | typed in through the app; no seed marker | **Kept: ambiguous.** It looks like an internal test entry, but the evidence does not prove it. Delete it in the app if it is not a real customer. |
| 1 draft campaign | created in the app | Kept: ambiguous, same reason |
| 1 follow-up, 2 shifts, targets, sources, products, templates, 7 roles, 52 permissions, settings, 56 audit entries, 9 migration records | system configuration or genuine activity | Kept |

## Dry run

`npm run db:cleanup:dry-run` runs the delete inside a transaction, measures every table, and rolls back:

```
Demo seed: 0 demo user(s), 0 demo enquiry(ies).
Simulated calls (demo telephony): 1, with 0 generated recording file(s).
Sandbox messages (stored, never sent): 0 - kept, shown as Sandbox in the CRM.
Leftover test databases on this server: 6
Rows that would be removed:
  call_events              3
  call_logs                1
Dry run finished: the transaction was rolled back.
```

The call's outcome record (`call_dispositions`) is kept: its link to the call is set to empty, so the enquiry's history still shows what the telecaller recorded.

## Cleanup

`npm run db:cleanup:demo`, on the development database:

```
Backing up nexzware_crm on localhost to backups\nexzware_crm-2026-12-31T06-42-14.dump ...
Backup verified: restored into nexzware_crm_restore_check_…; 66 tables and 437 rows match. Size 278.2 KiB.
Removed 1 simulated call(s). Backup: backups\nexzware_crm-2026-12-31T06-42-14.dump
Dropped 6 leftover test database(s).
```

Second run (it must be safe to repeat): `Nothing to remove.`

## After cleanup

`npm run db:verify`:

```
ok    every foreign key and check constraint is validated, so no orphaned rows can exist
ok    no foreign-key enforcement is switched off
ok    9 migrations applied, none failed
ok    organization "Nexzware" has 1 active super administrator(s)
ok    7 roles, each with permissions
ok    no duplicate open enquiries for the same mobile number and product
ok    no reminders left scheduled for finished follow-ups
ok    no reminder is waiting more than an hour
ok    no open follow-ups on archived or merged enquiries
info  433 rows in 66 tables; leads 1, customers 0, follow-ups 1, users 2
All integrity checks passed.
```

| | Count |
|---|---|
| Demo / simulated records removed | 4 rows (1 simulated call, 3 call events) |
| Leftover test databases dropped | 6 |
| Genuine records preserved | 433 rows, including both user accounts, the enquiry, the follow-up and all configuration |

**Final check (end of the review).** `db:verify` passed again and the dry run found nothing to remove and no leftover test databases. The database then held 448 rows with 2 enquiries: the administrator account had added a new enquiry (`ENQ-000002`) and its follow-up through the running development app during the review, at 12:56 IST. That is genuine use; it was not touched.

## Safeguards in the tool (`scripts/db-tools.mjs`)

- A dry run unless `--execute` is given.
- Before any change it takes a backup **and restores it into a throwaway database to prove it is usable**; it stops if any table's row count differs.
- Against a production or non-local database, `--execute` also needs `--confirm=<database name>`.
- Seed data is never removed piecemeal: deals, quotations and invoices protect demo enquiries, and a seeded database has no genuine administrator. The tool says so and recommends a fresh database with `npm run create-admin`.
- Test databases younger than 6 hours are left alone, so a test run in progress is never broken.
- It deletes only by the markers above, in one transaction, and is safe to run again.

## Production startup cannot create demo data

| Path | Guard | Verified |
|---|---|---|
| `npm run db:seed` | throws when `NODE_ENV=production`; does nothing on a non-empty database | code review; the Docker production stack was started earlier with a refused seed ([TESTING_REPORT.md](TESTING_REPORT.md)) |
| API / worker start | never seed | code review of `apps/api/src/main.ts`, `apps/worker/src/main.ts` |
| Demo sign-in | configuration refuses `DEMO_LOGIN=true` in production | `NODE_ENV=production DEMO_LOGIN=true npm run start:production` → `DEMO_LOGIN must be false in production`, exit 1 |
| Test fixtures | the integration tests make their own database per run and drop it; browser tests use `nexzware_e2e` | |

## For the launch database

Do **not** copy this development database to the VPS. Start the production database empty: `npm run db:migrate`, then `npm run create-admin` ([09-ENVIRONMENT-SETUP.md](09-ENVIRONMENT-SETUP.md)). Run `npm run db:cleanup:dry-run` and `npm run db:verify` on it before launch; both must report nothing to remove and no problems.
