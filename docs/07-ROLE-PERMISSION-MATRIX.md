# 07 · Role and permission matrix

Generated from the code (`packages/shared/src/permissions.ts`) on 31 December 2026, so it shows what the system actually enforces. Administrators can change a role's permissions in Settings → Roles; this table shows the defaults every new organization gets.

## Roles

The brief lists Super Admin, Admin, Manager, Team Leader, Telecaller and Quality Checker. The system has seven roles; "Admin" is covered by **Super Admin**, "Manager" by **Management** and "Quality Checker" by **Quality Analyst**. There is no separate Admin role.

## Which records a person sees

| Scope | Roles | Sees |
|---|---|---|
| `scope.all` | Super Admin, Management | Every record in their organization |
| `scope.team` | Team Leader | Their teams' members and their own records |
| own records | Telecaller, Sales Executive, Customer Support, Quality Analyst | Records assigned to them; Quality Analysts see the calls they may review |

Every organization's data is separate: each database query is filtered by organization in `forOrganization()`, and the tests try to read, change, search and refer to another organization's records (all refused).

## Default permissions

| Permission | What it allows | Super Admin | Mgmt | Team Lead | Telecaller | Sales | Quality | Support |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `scope.all` | See records across the organization | ✔ | ✔ | · | · | · | ✔ | · |
| `scope.team` | See records of led teams | ✔ | · | ✔ | · | · | · | · |
| `leads.view` | View enquiries | ✔ | ✔ | ✔ | ✔ | ✔ | · | ✔ |
| `leads.create` | Add enquiries | ✔ | ✔ | ✔ | ✔ | ✔ | · | · |
| `leads.edit` | Edit enquiries | ✔ | ✔ | ✔ | ✔ | ✔ | · | · |
| `leads.assign` | Assign and reassign enquiries | ✔ | ✔ | ✔ | · | · | · | · |
| `leads.claim` | Claim enquiries from the unassigned queue | ✔ | · | ✔ | ✔ | · | · | · |
| `leads.import` | Import enquiries | ✔ | ✔ | ✔ | · | · | · | · |
| `leads.export` | Export enquiries | ✔ | ✔ | ✔ | · | · | · | · |
| `leads.archive` | Archive enquiries | ✔ | ✔ | ✔ | · | · | · | · |
| `leads.delete` | Delete enquiries permanently (refused for enquiries with a conversion, quotation or admission) | ✔ | · | · | · | · | · | · |
| `leads.merge` | Merge duplicate enquiries | ✔ | ✔ | ✔ | · | · | · | · |
| `leads.view_phone` | See full phone numbers | ✔ | ✔ | ✔ | · | ✔ | · | ✔ |
| `calls.make` | Use the Call Desk | ✔ | · | ✔ | ✔ | ✔ | · | ✔ |
| `calls.view` | View call history | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `recordings.listen` | Play call recordings | ✔ | ✔ | ✔ | · | · | ✔ | · |
| `followups.manage` | Create and complete follow-ups | ✔ | ✔ | ✔ | ✔ | ✔ | · | ✔ |
| `followups.reassign` | Reassign follow-ups | ✔ | ✔ | ✔ | · | · | · | · |
| `deals.view` | View the conversions | ✔ | ✔ | ✔ | ✔ | ✔ | · | · |
| `deals.manage` | Move and edit conversions | ✔ | ✔ | · | · | ✔ | · | · |
| `meetings.manage` | Schedule meetings | ✔ | ✔ | ✔ | · | ✔ | · | · |
| `quotations.view` | View quotations | ✔ | ✔ | · | · | ✔ | · | · |
| `quotations.manage` | Create and send quotations | ✔ | ✔ | · | · | ✔ | · | · |
| `quotations.approve` | Approve quotations | ✔ | ✔ | · | · | · | · | · |
| `payments.view` | View invoices and payments | ✔ | ✔ | · | · | ✔ | · | · |
| `payments.manage` | Issue invoices and confirm payments | ✔ | ✔ | · | · | · | · | · |
| `customers.view` | View customers | ✔ | ✔ | ✔ | · | ✔ | · | ✔ |
| `customers.manage` | Edit customers | ✔ | ✔ | · | · | · | · | ✔ |
| `tickets.view` | View support tickets | ✔ | ✔ | · | · | · | · | ✔ |
| `tickets.manage` | Manage support tickets | ✔ | · | · | · | · | · | ✔ |
| `campaigns.view` | View campaigns | ✔ | ✔ | ✔ | ✔ | · | · | · |
| `campaigns.manage` | Create and control campaigns | ✔ | ✔ | ✔ | · | · | · | · |
| `employees.view` | View employees and teams | ✔ | ✔ | ✔ | · | · | ✔ | · |
| `employees.manage` | Add and edit employees | ✔ | · | · | · | · | · | · |
| `teams.manage` | Manage teams | ✔ | · | · | · | · | · | · |
| `targets.manage` | Set targets | ✔ | ✔ | ✔ | · | · | · | · |
| `attendance.self` | Clock in and out | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `attendance.view` | View attendance of others | ✔ | ✔ | ✔ | · | · | · | · |
| `monitoring.view` | Open live monitoring | ✔ | ✔ | ✔ | · | · | · | · |
| `quality.view` | View quality reviews | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | · |
| `quality.review` | Evaluate calls | ✔ | · | · | · | · | ✔ | · |
| `quality.configure` | Edit the scorecard | ✔ | · | · | · | · | · | · |
| `messages.view` | View communication history | ✔ | ✔ | ✔ | ✔ | ✔ | · | ✔ |
| `messages.send` | Send messages to customers | ✔ | ✔ | ✔ | ✔ | ✔ | · | ✔ |
| `templates.manage` | Edit message templates | ✔ | ✔ | · | · | · | · | · |
| `reports.view` | View reports | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `reports.export` | Export reports | ✔ | ✔ | ✔ | · | · | · | · |
| `ai.use` | Use the AI assistant | ✔ | ✔ | ✔ | ✔ | ✔ | · | ✔ |
| `settings.manage` | Change organization settings | ✔ | · | · | · | · | · | · |
| `integrations.manage` | Configure integrations | ✔ | · | · | · | · | · | · |
| `roles.manage` | Edit roles and permissions | ✔ | · | · | · | · | · | · |
| `audit.view` | View audit logs | ✔ | · | · | · | · | · | · |
| `privacy.manage` | Handle consent, suppression and erasure requests | ✔ | · | · | · | · | · | · |

| Role | Name in the app | Permissions |
|---|---|--:|
| SUPER_ADMIN | Super Admin | 53 of 53 |
| MANAGEMENT | Management | 39 of 53 |
| TEAM_LEADER | Team Leader | 32 of 53 |
| TELECALLER | Telecaller | 15 of 53 |
| SALES_EXECUTIVE | Sales Executive | 20 of 53 |
| QUALITY_ANALYST | Quality Analyst | 8 of 53 |
| CUSTOMER_SUPPORT | Customer Support | 14 of 53 |

## How it is enforced

- **On the server, for every request.** The UI hides what a role may not do, but the API checks the permission again (`need(ctx, '…')` in `packages/domain`) and the record scope in the database query. A hidden button is never the only protection.
- **Full phone numbers** need `leads.view_phone`; without it the API returns a masked number (for example `+91 97XXX 70214`) in lists, details, exports, search results and the duplicate check.
- **Exports and downloads** need `leads.export` / `reports.export`; recordings need `recordings.view`, and recording links are signed and expire.
- **Deactivated employees**: every session is revoked at once, sign-in is refused, and Hand over moves their open enquiries and follow-ups to a colleague.

## Automated evidence

| Test | What it proves |
|---|---|
| `tests/integration/access.test.ts` | 14 areas checked for all seven roles; writes beyond a role refused; own-lead and own-team limits; another organization's data refused for read, change, search and reference; idle, expired and revoked sessions end; CSRF; lockout; two-step sign-in |
| `tests/integration/launch.test.ts` | Employee created through the API signs in, sees an assigned enquiry, is notified; their team leader sees it, a telecaller of another team does not; deactivation ends the live session and blocks sign-in; an admin cannot deactivate themselves; one employee cannot mark another's notification as read |
| `tests/e2e/flows.spec.ts` | In the browser: access control per role on the real pages |

Run them: `npm run test:permissions`.

## Open decision for the owner

By default **telecallers cannot see full phone numbers** (`leads.view_phone`) or confirm conversions (`deals.manage`); they call from the Call Desk, which dials without showing the number. This was raised before and is still open. Change it in Settings → Roles if your telecallers should dial from their own phones.
