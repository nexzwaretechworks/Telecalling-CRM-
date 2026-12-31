# Administrator and team leader manual

![Overview](screenshots/overview.png)

## Roles

| Role | Sees | Main tasks |
|---|---|---|
| Super Admin | Everything | Settings, roles, integrations, audit logs |
| Management | The whole company | Dashboards, approvals, payments, reports |
| Team Leader | Own team | Import, assign, monitor, escalations |
| Telecaller | Own customers, numbers partly hidden | Calls and follow-ups |
| Sales Executive | Own deals | Demos, quotations, closing |
| Quality Analyst | Calls | Scoring and coaching |
| Customer Support | Customers and tickets | Onboarding, tickets |

**Settings, Roles and permissions** changes what each role may do. Changes apply at once. Super Admin always keeps every permission. The server checks each action, so hiding a button is never the only protection.

## Set up a new company

1. **Settings, Company**: everything about the company, in one place (see [Company details and branding](#company-details-and-branding)).
2. **Settings, Products & Services**: each product or service with its price, GST, duration and description. A new installation starts with six neutral examples (Standard Package, Premium Package and so on); rename, edit or deactivate them. The brochure PDF is built from these.
3. **Settings, Enquiries and sources**: everything specific to your business, with nothing hard-coded:
   - **Enquiry types**: the twelve defaults (General Enquiry to Others). Rename, reorder, add or stop offering a type. A type that is not offered stays on older enquiries and in reports.
   - **Enquiry statuses**: rename any status, or stop offering it.
   - **Priorities**: your names for Low, Normal and High.
   - **Typed products**: whether employees may type a product or service that is not in the catalogue.
   - **Custom fields**: extra details (text, number, date or a choice list), each optional or required. They appear under More Details, on the enquiry page and in exports.
   - **Enquiry sources**: add, rename, or stop offering a source. Sources are never deleted, because enquiries and reports refer to them. The four education sources from earlier versions are kept but not offered.
4. **Settings, Calling rules**: calling hours, days, attempts and retry times.
5. **Settings, Follow-ups**: reminder (15 minutes before), overdue (10 minutes after) and escalation (30 minutes after).
6. **Employees**: add people, then teams with a leader, then shifts. Enter languages and cities, because assignment uses them. Give each person the first password in private.
7. **Settings, Documents**: quotation and invoice number prefixes, and terms.
8. **Settings, Integrations**: provider keys, see [ENVIRONMENT.md](ENVIRONMENT.md). Restart the API and worker afterwards.

## Company details and branding

**Settings, Company** holds the company name, product name, tagline, website, phone, Telegram, email, office address, city line, office hours, optional GSTIN, currency, time zone, brand and accent colours, an extra PDF header line, the PDF footer, and the signatory's name and title. Below the form, a preview shows the top of a PDF as it will print.

Four images are uploaded on the same page: **logo**, **favicon**, **signature** and **seal**. They must be PNG or JPG; SVG is refused because it can carry scripts. The logo and favicon are public, because the sign-in page shows them. The signature and seal are only shown to administrators and printed on documents.

These details reach, with no code change:

| Where | What shows |
|---|---|
| Sign-in page | Logo, name, tagline, and the footer: © year and name, city line, Website · Email Support · phone |
| Every page | The same footer, with a link to **Contact & support** |
| Contact & support (menu **More**) | Phone, Telegram, email, website, office address and hours, with call, WhatsApp, Telegram and email buttons |
| PDFs | Letterhead (name, tagline, address, "Phone / Telegram", email, website, GSTIN) on quotations, invoices, product / service brochures, conversion letters and report PDFs; footer and page numbers on every page; signature and seal on quotations and letters |
| Excel exports | Five letterhead rows above the table. CSV files stay plain so other tools can read them |
| Message templates | `{{org_name}}`, `{{org_phone}}`, `{{org_telegram}}`, `{{org_email}}`, `{{org_website}}` and `{{org_address}}`, filled in when a WhatsApp or Telegram message is sent. `{{course}}` and `{{college}}` come from the enquiry |

Dates are shown as DD/MM/YYYY everywhere. Email is not built in: email links open your own mail program.

## Customer documents

- **Brochure**: **Settings, Products & Services**, then **Brochure** on a product / service. Anyone signed in can download it.
- **Quotation**: from **Quotations**, as before. The PDF carries the signature and seal.
- **Order confirmation letter**: open a confirmed conversion on **Conversions**, then **Conversion confirmation letter (PDF)**. It is only issued once the conversion is confirmed.

Send a document by downloading it and attaching it in WhatsApp; the **Brochure**, **Price quotation** and **Conversion confirmation** templates are ready for the message text.

## Bring in enquiries

**Leads, Import** accepts Excel and CSV up to 5,000 rows. Match the columns, look at the preview, then import. Duplicates, invalid numbers and do-not-call numbers are listed separately and never overwrite existing customers. You can download the rows with problems.

**Assign** works for one person, round robin, language, location, service or workload. Open follow-ups move with the customer. Telecallers can also claim leads from **Unassigned**.

**Possible duplicates** compares email, name and company. **Merge** keeps all calls, notes and deals of both.

## Watch the day

- **Overview**: select any figure to see the records behind it.
- **Monitoring**: who is on a call, available or on a break, live.
- **Follow-ups, By employee / By team**: overdue work. Escalations also arrive as notifications.
- **Attendance**: clock-in, breaks, lateness and working hours.

## Sales

The pipeline allows sensible steps only: up to three stages forward, one back, and **Won** only after a proposal. Losing needs a reason. Winning asks for the final value and then creates the customer, a draft invoice, an onboarding task and a handover to support.

Quotations go Draft, Pending approval, Approved, Sent, Accepted. The person who wrote a quotation cannot approve it without the approval permission. Only drafts and rejected quotations can be edited. After sending, create a new one.

An invoice becomes **Paid** only when confirmed payments cover it. Enter the bank or UPI reference. There is no online payment provider in this version.

## Quality

**Quality management** lists connected calls. Score each criterion and add coaching notes. The telecaller sees the review and acknowledges it. **Scorecard** changes the scorecard. Past reviews keep the old one.

## Reports

Fifteen reports with date, team, employee, campaign and service filters. **Export** gives Excel, CSV or PDF. Reports, dashboard and lists use the same calculation, and hovering a figure shows its definition.

## Modules and alerts

**Settings → Modules** switches optional parts of the CRM on and off: pipeline, calendar, campaigns, customers, quotations, payments, support tickets, attendance, live monitoring, quality, communication and the AI assistant. A switched-off module leaves the menu, its pages and API refuse access, and its background jobs stop. Nothing is deleted. Tick roles under a module to show it only to those roles; Super Admin always sees every enabled module.

**Settings → Alerts** controls the automated alerts. Each has an on/off switch and its own threshold:

| Alert | Default | Goes to |
|---|---|---|
| Missed follow-up escalation | 30 min after due | Team leader, then management |
| New lead not assigned | 15 working minutes | Team leader and admins |
| High-priority lead without a response | 15 working minutes | Agent, team leader and admins |
| Customer callback reminder | 10 min before | Agent (team leader if the agent is on leave) |
| Repeated unanswered calls | 3 in a row | Agent, team leader and admins |
| Quotation waiting for an answer | 3 days after sending | Owner, team leader and admins |
| Payment overdue | on the due date, then weekly | Deal owner, team leader and admins |
| Daily / weekly performance report | 19:30 daily, Saturday 19:00 | Team leaders (own team) and admins |
| Monthly target achievement | 50, 75 and 100% | Employee, team leader and admins |
| Server storage | 70, 85 and 95% full | Super Admin |
| Database backup failure | failed, or none for 26 h | Super Admin |
| Integration failures | 3 in 30 min | Super Admin |

"Working minutes" count only the calling window and days from Calling rules, minus holidays. Approved breaks, meetings and leave (Settings → Leave and holidays) never count as inactivity. Each alert is sent once; when many arrive together a person gets one summary, and nobody gets more than the hourly cap. The alert history at the bottom shows what went out.

**Settings → Data import and export** downloads follow-ups, calls, deals, customers, quotations, invoices and employees as Excel or CSV, and gives the lead import template.

## Privacy and safety

- **Settings, Privacy**: do-not-call list and erasure requests. Erasure replaces the personal details and keeps anonymous totals.
- **Settings, Data retention**: how long recordings, closed leads and notifications are kept.
- **Audit logs**: who changed what, also through the assistant. Entries cannot be edited or deleted, not even in the database.
- Two-step sign-in is in **Profile**. Turn it on for every administrator.
- Someone leaves: set the employee to inactive. They are signed out immediately. Then reassign their leads.
