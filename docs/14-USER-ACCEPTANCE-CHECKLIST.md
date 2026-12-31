# 14 · User acceptance checklist

For the people who will use the CRM: one administrator, one team leader and two telecallers, on the **staging** copy, with invented customers whose phone numbers belong to the team (never real customers). Tick each line, note anything unclear, and sign at the end. Automated tests already cover these flows ([03](03-FUNCTIONAL-TEST-REPORT.md)); this check is about whether they suit your way of working.

Tester: ____________  Role: ____________  Date: ____________  Device / browser: ____________

## Sign-in and accounts (administrator)
- [ ] Sign in; turn on two-step verification in Profile; sign out and in again with the code
- [ ] Settings → Company: name, logo, address, phone, email are right on screen and on a quotation PDF
- [ ] Footer reads "Developed by Nexzware · Contact support" (Nexzware links to https://nexzware.com/); Contact & support shows https://nexzware.com/, +91 97910 70214, hello@nexzware.com and the Aminjikarai address
- [ ] Employees: add a telecaller with a role and a team; they can sign in
- [ ] Forgot password: the request reaches the administrator, who creates a reset link; the link works once
- [ ] Settings → Roles: decide whether telecallers may see full phone numbers (open decision, [07](07-ROLE-PERMISSION-MATRIX.md))
- [ ] Settings → Data retention: choose the recording retention period, then switch on automatic deletion (or decide to keep everything)
- [ ] Settings → Alerts: storage warnings at 70 / 80 / 90 %

## Enquiries (telecaller)
- [ ] Quick Add Enquiry (Alt+E) with only a name and mobile number
- [ ] The same mobile number again: the existing customer is shown before saving
- [ ] An enquiry for a product, for a service, and one with a typed product ("Other")
- [ ] More Details: email, company, city, budget, priority, preferred calling time
- [ ] Open the enquiry, add a note, change the status
- [ ] Search by name, mobile number and enquiry ID; filter by status and source; sort; next page
- [ ] A telecaller sees only their own enquiries; the number is masked if the role says so

## Follow-ups and reminders
- [ ] Schedule a follow-up 20 minutes ahead: it appears in the Calendar
- [ ] A reminder arrives 15 minutes before, and another at the time (bell, and push if allowed)
- [ ] Leave one unanswered: it turns Overdue after the grace period, and the team leader is alerted after the escalation time
- [ ] Reschedule one: only the new time is reminded
- [ ] Complete one and cancel one: they appear under Completed and Cancelled
- [ ] Dashboard counts (today, pending, overdue) match the Follow-ups tabs

## Calls (demo mode until Exotel is connected)
- [ ] Call Desk: place a call; it is labelled DEMO MODE; record the outcome and book a call back
- [ ] Do-not-call: mark a number; it can no longer be called

## Sales (manager and telecaller)
- [ ] Move an enquiry through the stages to Quotation; create a quotation, submit, approve, send, download the PDF
- [ ] Reject one quotation; mark one deal Lost with a reason
- [ ] Convert one: customer, invoice; issue the invoice; record a payment with a UTR reference; the invoice shows paid
- [ ] Cancel an unpaid invoice

## Team leader and manager
- [ ] Assign and re-assign enquiries; the employee is notified
- [ ] Deactivate a test employee: they are signed out at once; Hand over moves their work
- [ ] Reports: run three reports for this month; export to Excel and PDF
- [ ] Import the template file with five rows; duplicates are reported

## Devices
- [ ] A phone (Chrome on Android or Safari on iPhone): sign in, add an enquiry, complete a follow-up
- [ ] A laptop at 1366 × 768: the Call Desk fits without sideways scrolling

## Sign-off

| Name | Role | Accepted? | Notes | Signature |
|---|---|---|---|---|
| | | | | |
| | | | | |
