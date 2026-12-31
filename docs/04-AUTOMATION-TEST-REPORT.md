# 04 · Automation test report

31 December 2026 · reminders, follow-up categories, alerts and scheduled jobs

## How time is tested

Automation is tested with a **controlled clock**, not by waiting. The integration harness (`tests/integration/harness.ts`) owns `now`; a test sets it with `w.at('2027-03-01', '09:00')` (a time in **Asia/Kolkata**) and then runs one pass of the reminder sweep with `w.reminders()`, exactly as the worker does every 15 seconds. Each run uses its own throw-away PostgreSQL database.

Reminders are rows in PostgreSQL, not timers in memory. Each one is also queued as a delayed job in Redis so it fires on time; the worker's sweep picks up any due row the queue missed. A failed send is retried a failure up to 5 times with growing waits. This is why a restart loses nothing (tested below).

Command: `npm run test:automation` (runs `workflow`, `alerts` and `launch`); the reminder tests in `enquiry`, `leads` and `calls` run with `npm run test:integration`.

## Results

All of the following pass in the final run (see [03](03-FUNCTIONAL-TEST-REPORT.md)).

### Follow-up reminders

| Scenario | Test | Result |
|---|---|---|
| First follow-up is scheduled with the enquiry, with its reminders | `enquiry` › schedules the first follow-up with the enquiry | ✅ |
| Reminder 15 minutes before, at the time, overdue after the grace period, repeated, then escalated to the team leader | `enquiry` › reminds 15 minutes before, at the time, overdue, again and then escalates | ✅ |
| Lock-screen notifications hide customer details unless the person opts in | `enquiry` › keeps student details off lock screens | ✅ |
| Snooze, then remind again | `leads` › snoozes, then reminds again | ✅ |
| Five workers race for the same reminder: delivered once | `leads` › delivers each reminder once when many workers race | ✅ |
| Server down for hours: catches up, without reminding about finished work | `leads` › catches up after the server was down | ✅ |
| Closing an enquiry, a sale or an admission stops its reminders | `enquiry` › closing stops the reminders; converts once, stops reminders | ✅ |
| Cancelling stops reminders; rescheduling moves reminders and the calendar entry | `launch` › cancelling and rescheduling update the calendar and stop obsolete reminders | ✅ |
| Do-not-contact customers get no follow-ups | `enquiry` › blocks follow-ups for a student who asked not to be contacted | ✅ |
| Times in the past are refused; overlaps warn but do not block | `leads` › refuses a time in the past; warns about overlaps | ✅ |
| Unanswered call is retried automatically, only inside calling hours | `calls` › retries an unanswered call by itself | ✅ |

### Follow-up categories

| Category | Rule | Test | Result |
|---|---|---|---|
| Today | due today (India time), still open | `launch` › lists each follow-up in the right category | ✅ |
| Tomorrow | due tomorrow (India time) | same | ✅ |
| Upcoming | due after today, open | same | ✅ |
| Overdue | missed, past the grace period | `launch` › turns a missed follow-up overdue after the grace period | ✅ |
| High priority | open, priority High | same as Today | ✅ |
| Completed | done, newest first | same | ✅ |
| Rescheduled | moved at least once | same | ✅ |
| Cancelled | **added in this review** | same, plus counts | ✅ |
| Day changes at midnight India time, not midnight UTC | 23:50 IST and 00:15 IST (still the previous day in UTC) | `launch` › changes day at midnight in India | ✅ (added in this review) |
| Dashboard Overdue figure equals the Overdue list, during the grace period and after | | `launch` | ✅ (was a defect, [13](13-BUG-FIX-REPORT.md) #3) |

### Alerts and scheduled jobs

| Scenario | Test | Result |
|---|---|---|
| Lead left unassigned: one alert to administrators, counting working time only | `alerts` | ✅ |
| No alerts outside working hours or on holidays | `alerts` | ✅ |
| High-priority lead goes to the team leader when the agent is on leave | `alerts` | ✅ |
| Alerts stay quiet while switched off | `alerts` | ✅ |
| Daily report sent once, after its time | `alerts` | ✅ |
| Disk warnings at 70 / 80 / 90 % | `alerts` | ✅ (defaults corrected) |
| Recordings are copied from the provider; never fetched from another address | `storage` | ✅ |
| **No recording is deleted by age until an administrator switches automatic deletion on** | `storage` (2 new tests) | ✅ (was a defect, [13](13-BUG-FIX-REPORT.md) #7) |
| Calls whose provider went silent are closed | `calls` | ✅ |

### Delivery speed measured under load

During the load test ([06](06-PERFORMANCE-REPORT.md)) 30 follow-ups were set to fall due at the same moment with 100,000 enquiries in the database (three runs). All 30 reminders were delivered each time; average delay after the due time **0.79–0.84 s**, worst **0.92 s** (each reminder is queued as a delayed job in Redis, which fires on time; the 15-second sweep of PostgreSQL is the safety net if Redis loses it).

## Not tested here

| Item | Why | What to do |
|---|---|---|
| Browser push notifications reaching a real phone or desktop | Needs a real browser subscription and the push service | On the server, Settings → Notifications → **Send test**, on one phone and one PC |
| Daily report and alerts by email or SMS | Not built: alerts go to the in-app bell and push | — |
| Cron jobs on the server (`install-cron.sh`: backup, renewal, disk check) | Needs the Linux server | Run `crontab -l` after deployment and check the next morning's backup |
| Clock or time-zone settings of the VPS | Needs the server | The CRM stores UTC and converts with the organization's time zone, so the server's own time zone does not matter; its clock must be synchronised (NTP) |
