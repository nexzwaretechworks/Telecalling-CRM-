# 13 · Bug fix report

31 December 2026 · pre-launch review of Telecalling CRM

Every defect below was found during this review by a test, a browser run or a reading of the code against the launch brief. Each one is fixed, and each fix is covered by an automated test that failed before the fix (or, for the browser-only defects, by the browser run that found it).

Two of the defects (6 and 10) were **introduced during this review** by the new Content-Security-Policy and caught by the browser suite before release. They are listed so the record is complete.

## Summary

| Severity | Found | Fixed | Open |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 2 | 2 | 0 |
| Medium | 6 | 6 | 0 |
| Low | 5 | 5 | 0 |
| **Total** | **13** | **13** | **0** |

Severity: **High** = could lose data or break a main task for every user; **Medium** = wrong result or security hardening missing; **Low** = cosmetic or wording.

## Defects

| # | Severity | Defect | Root cause | Fix | Test |
|---|---|---|---|---|---|
| 1 | Medium | The footer credit read "Developed by Nexzware" (the organization's name), not "Developed by Nexzware TechWorks" | The footer reused the organization name | New `DEVELOPER` constant in `packages/shared/src/company.ts`; footer uses it | `tests/e2e/branding.spec.ts`, `tests/integration/branding.test.ts` |
| 2 | Medium | Follow-ups had no **Cancelled** category | The view list stopped at Completed | `cancelled` view in `packages/domain/src/followups.ts`, query schema and the Follow-ups page tabs | `launch.test.ts` › follow-up categories |
| 3 | Medium | The dashboard's Overdue count included follow-ups still within the grace period, so it did not match the Overdue list | Dashboard counted `PENDING` past due as overdue | `packages/domain/src/home.ts` counts `OVERDUE` only, as the list does | `launch.test.ts` › dashboard equals list during grace and after |
| 4 | Low | Handing over an employee's work reported "0 follow-ups" even when follow-ups moved | Count was taken after the move | `packages/domain/src/people.ts` counts before moving | `launch.test.ts` › hand-over returns `{enquiries: 1, followUps: 1}` |
| 5 | Medium | The web app sent no Content-Security-Policy | Not configured | CSP in `apps/web/next.config.mjs` (production only); browser source maps off | `scripts/smoke.mjs` checks the header |
| 6 | High (regression) | The CSP `frame-src 'none'` broke the document preview | Too strict a first policy | `frame-src 'self'` | `tests/e2e/course-crm.spec.ts` (failed, then 16/16 passed) |
| 7 | **High** | Call recordings older than 90 days were **deleted automatically** without anyone approving a retention policy | Retention job deleted recordings whenever a period was set | New setting **"Delete call recordings automatically"**, off by default and for every new organization; the job deletes nothing until an administrator switches it on | `storage.test.ts` › 2 new tests |
| 8 | Low | Disk warnings at 70/85/95 % instead of 70/80/90 % | Old default | Defaults `[70, 80, 90]` | `alerts.test.ts` |
| 9 | Low | Follow-ups page 36 px wider than a 320 px phone screen | Category tabs could not scroll; page header did not shrink | Tabs scroll sideways; header wraps (`packages/ui/src/base.tsx`) | `pages.spec.ts` › every page fits 320×568 |
| 10 | Medium (regression) | In Firefox the CSP reported a blocked `eval` on every page | The validation library probes `eval` once to choose a fast path | `z.config({ jitless: true })` in `apps/web/src/components/providers.tsx` | Firefox browser run (13 failures, then 0) |
| 11 | Medium | API responses (including `/auth/me` and personal data) carried no `Cache-Control`, so a browser or proxy could keep and reuse them | Not configured | `Cache-Control: no-store` on every API response and ETags off (`apps/api/src/app.ts`) | `launch.test.ts` › cache header |
| 12 | Low | README said phone numbers starting `+91 1` are fake; Delhi landlines are `+91 11` | Wrong assumption | Wording fixed; cleanup requires `NXL-` code **and** `+9110` | `db-tools` dry run |
| 13 | Low | Empty follow-up lists gave no way to schedule one | Missing action | "Schedule follow-up" button in the empty state | covered by `pages.spec.ts` screenshots |

## Test gaps closed

New file `tests/integration/launch.test.ts` (18 tests) covers paths that had no test: an empty database after cleanup, the employee lifecycle over real HTTP sign-in (deactivation ends the session at once and blocks sign-in; an administrator cannot deactivate themselves), every follow-up category, rescheduling, notifications read/unread and privacy, and the negative sales paths (quotation rejected by a manager or by the customer, a lost deal needs a reason and cannot be reopened, a cancelled invoice refuses payment).

## Not defects, but decisions for the owner

| Item | Why it needs the owner |
|---|---|
| Whether telecallers see full phone numbers | A privacy choice; today they see them (needed to dial without telephony) |
| Recording retention | Switch "Delete call recordings automatically" on only after a written retention policy is approved |
| The one enquiry ("Nazako") and one draft campaign in the development database | They look real; they were kept. Delete them by hand if they are test entries |
