import type { Prisma } from '@nexzware/database';
import { dateKey, formatDayTime, type ModuleKey, type Permission } from '@nexzware/shared';
import { brand } from './brand';
import { audit, DomainError, forbidden, invalid, leadScope, showPhone, visibleUsers, type Ctx } from './core';
import { dealScope } from './deals';
import { toCsv, toXlsx, type Cell } from './exporters';

/** Settings → Data: one place to download each kind of record, respecting permissions, modules and data scope. */
export const EXPORTS = {
  followUps: { title: 'Follow-ups', permission: 'followups.manage', module: undefined },
  calls: { title: 'Call history', permission: 'calls.view', module: undefined },
  deals: { title: 'Conversions', permission: 'deals.view', module: 'pipeline' },
  customers: { title: 'Customers', permission: 'customers.view', module: 'customers' },
  quotations: { title: 'Quotations', permission: 'quotations.view', module: 'quotations' },
  invoices: { title: 'Invoices', permission: 'payments.view', module: 'payments' },
  employees: { title: 'Employees', permission: 'employees.view', module: undefined },
} satisfies Record<string, { title: string; permission: Permission; module?: ModuleKey }>;
export type ExportKind = keyof typeof EXPORTS;
const MAX = 50_000;

export function available(ctx: Ctx) {
  return (Object.entries(EXPORTS) as [ExportKind, (typeof EXPORTS)[ExportKind]][]).filter(([, d]) => ctx.user.permissions.has(d.permission)).map(([key, d]) => ({ key, title: d.title }));
}
export async function exportData(ctx: Ctx, kind: string, format: 'csv' | 'xlsx', range: { from?: string; to?: string } = {}) {
  const def = EXPORTS[kind as ExportKind];
  if (!def) throw new DomainError(404, 'NOT_FOUND', 'Unknown export.');
  if (!ctx.user.permissions.has(def.permission)) throw forbidden();
  const day = (d: Date | null | undefined) => (d ? formatDayTime(d, ctx.tz) : '');
  const at = (s: string, end = false) => { const d = new Date(`${s}T00:00:00Z`); if (Number.isNaN(d.getTime())) throw invalid('Use YYYY-MM-DD.', end ? 'to' : 'from'); if (end) d.setUTCDate(d.getUTCDate() + 1); return d; };
  const created = range.from || range.to ? { createdAt: { ...(range.from ? { gte: at(range.from) } : {}), ...(range.to ? { lt: at(range.to, true) } : {}) } } : {};
  const users = visibleUsers(ctx), mine = (field: string) => (users ? { [field]: { in: users } } : {});
  let head: string[] = [], rows: Cell[][] = [];
  switch (kind as ExportKind) {
    case 'followUps': {
      const list = await ctx.db.followUp.findMany({ where: { ...created, ...mine('assignedToId') } as Prisma.FollowUpWhereInput, include: { lead: { select: { code: true, name: true, phone: true } }, assignedTo: { select: { name: true } }, team: { select: { name: true } } }, orderBy: { dueAt: 'desc' }, take: MAX });
      head = ['Follow-up ID', 'Enquiry ID', 'Customer', 'Phone', 'Type', 'Priority', 'Status', 'Due', 'Assigned to', 'Team', 'Notes', 'Rescheduled', 'Completed', 'Completion remarks', 'Escalated'];
      rows = list.map((f) => [f.code, f.lead.code, f.lead.name, showPhone(ctx, f.lead.phone), f.type, f.priority, f.status, day(f.dueAt), f.assignedTo.name, f.team?.name, f.notes, f.rescheduleCount, day(f.completedAt), f.completionRemarks, day(f.escalatedAt)]);
      break;
    }
    case 'calls': {
      const list = await ctx.db.callLog.findMany({ where: { ...(range.from || range.to ? { startedAt: created.createdAt } : {}), ...mine('userId') } as Prisma.CallLogWhereInput, include: { lead: { select: { code: true, name: true } }, user: { select: { name: true } } }, orderBy: { startedAt: 'desc' }, take: MAX });
      head = ['Started', 'Direction', 'Enquiry ID', 'Customer', 'Phone', 'Agent', 'State', 'Outcome', 'Talk (s)', 'Hold (s)', 'Missed', 'Failure reason'];
      rows = list.map((c) => [day(c.startedAt), c.direction, c.lead?.code, c.lead?.name, showPhone(ctx, c.phone), c.user?.name, c.state, c.outcome, c.talkSeconds, c.holdSeconds, c.missed ? 'Yes' : 'No', c.failureReason]);
      break;
    }
    case 'deals': {
      const list = await ctx.db.deal.findMany({ where: { AND: [dealScope(ctx), created] }, include: { lead: { select: { code: true, name: true } }, stage: { select: { name: true } }, owner: { select: { name: true } }, service: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: MAX });
      head = ['Conversion ID', 'Title', 'Enquiry ID', 'Customer', 'Product / Service', 'Stage', 'Status', 'Fee (INR)', 'Final price (INR)', 'Probability %', 'Telecaller', 'Expected closing', 'Closed', 'Loss reason', 'Created'];
      rows = list.map((d) => [d.code, d.title, d.lead.code, d.lead.name, d.service?.name, d.stage.name, d.status, Number(d.value), d.finalValue ? Number(d.finalValue) : '', d.probability, d.owner?.name, day(d.expectedCloseAt), day(d.closedAt), d.lossReason, day(d.createdAt)]);
      break;
    }
    case 'customers': {
      const list = await ctx.db.customer.findMany({ where: { ...created, ...(users ? { OR: [{ ownerId: { in: users } }, { lead: leadScope(ctx) }] } : {}) } as Prisma.CustomerWhereInput, orderBy: { createdAt: 'desc' }, take: MAX });
      head = ['Customer ID', 'Name', 'Company', 'Phone', 'Email', 'City', 'State', 'Status', 'Created'];
      rows = list.map((c) => [c.code, c.name, c.company, showPhone(ctx, c.phone), c.email, c.city, c.state, c.status, day(c.createdAt)]);
      break;
    }
    case 'quotations': {
      const list = await ctx.db.quotation.findMany({ where: { ...created, lead: leadScope(ctx) }, include: { lead: { select: { code: true, name: true } }, createdBy: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: MAX });
      head = ['Number', 'Enquiry ID', 'Customer', 'Status', 'Subtotal (INR)', 'Discount (INR)', 'GST (INR)', 'Total (INR)', 'Expires', 'Sent', 'Created by', 'Created'];
      rows = list.map((q) => [q.number, q.lead.code, q.lead.name, q.status, Number(q.subtotal), Number(q.discount), Number(q.tax), Number(q.total), day(q.expiresAt), day(q.sentAt), q.createdBy?.name, day(q.createdAt)]);
      break;
    }
    case 'invoices': {
      const list = await ctx.db.invoice.findMany({ where: created, include: { customer: { select: { code: true, name: true } } }, orderBy: { createdAt: 'desc' }, take: MAX });
      head = ['Number', 'Customer ID', 'Customer', 'Status', 'Subtotal (INR)', 'GST (INR)', 'Total (INR)', 'Paid (INR)', 'Balance (INR)', 'Issued', 'Due'];
      rows = list.map((i) => [i.number, i.customer.code, i.customer.name, i.status, Number(i.subtotal), Number(i.tax), Number(i.total), Number(i.paid), Number(i.total) - Number(i.paid), day(i.issuedAt), day(i.dueAt)]);
      break;
    }
    case 'employees': {
      const list = await ctx.db.user.findMany({ where: { ...(users ? { id: { in: users } } : {}) }, include: { role: { select: { name: true } }, employee: { select: { code: true, department: true, status: true } }, teamMember: { select: { team: { select: { name: true } } } } }, orderBy: { name: 'asc' }, take: MAX });
      head = ['Employee ID', 'Name', 'Email', 'Phone', 'Role', 'Team', 'Department', 'Active', 'Last sign-in'];
      rows = list.map((u) => [u.employee?.code, u.name, u.email, u.phone, u.role.name, u.teamMember?.team.name, u.employee?.department, u.isActive ? 'Yes' : 'No', day(u.lastLoginAt)]);
      break;
    }
  }
  await audit(ctx, 'data.exported', def.title, null, undefined, { kind, count: rows.length, format, ...range });
  const name = `${kind.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}-${dateKey(ctx.now, ctx.tz)}.${format}`;
  return { name, data: format === 'csv' ? toCsv(head, rows) : await toXlsx(def.title, head, rows, { b: await brand(ctx), title: def.title, now: ctx.now }) };
}
/** A ready-to-fill enquiry import sheet, with the column names the importer recognises. */
export async function importTemplate(format: 'csv' | 'xlsx') {
  const head = ['Name', 'Company', 'Phone', 'Alternate phone', 'Email', 'Address', 'City', 'State', 'Language', 'Product / Service', 'Budget', 'Priority', 'Remarks'];
  const rows: Cell[][] = [['Priya Example', 'Example Enterprises', '+91 10000 99902', '', 'priya@example.com', '12 Example Road', 'Chennai', 'Tamil Nadu', 'Tamil', 'Standard Package', 75000, 'HIGH', 'Asked for a callback after 4 pm']];
  return { name: `enquiry-import-template.${format}`, data: format === 'csv' ? toCsv(head, rows) : await toXlsx('Enquiries', head, rows) };
}
