import ExcelJS from 'exceljs';
import type { Prisma } from '@nexzware/database';
import { BATCHES, INTEREST_LEVELS, LEARNING_MODES, LEAD_STATUSES, normalizePhone, STATUS_LABELS, zonedToUtc } from '@nexzware/shared';
import { z, type importCommitInput } from '@nexzware/validation';
import { activity, assertRefs, audit, conflict, forbidden, inTx, invalid, need, notFound, notify, visibleUsers, type Ctx } from './core';
import { addFollowUp } from './followups';
import { toCsv, toXlsx } from './exporters';
import { assignOne, cleanTags, insertLead, isSuppressed, makePicker, scoreLead } from './leads';

const FIELDS: Record<string, string[]> = {
  name: ['name', 'student name', 'student', 'enquiry name', 'customer name', 'customer', 'full name', 'contact name'], company: ['company', 'college / school', 'college', 'school', 'institution', 'company name', 'organisation', 'organization', 'business'], phone: ['phone', 'phone number', 'mobile', 'mobile number', 'primary phone', 'primary phone number', 'contact', 'contact number'],
  altPhone: ['alternate phone', 'alternate phone number', 'alt phone', 'phone 2'], email: ['email', 'email id', 'email address', 'e-mail'], address: ['address'], city: ['city', 'location'], state: ['state'], language: ['language', 'preferred language'], service: ['service', 'product / service', 'product / service interested in', 'product / service interested', 'product', 'products and services', 'course', 'course interested', 'course name', 'programme', 'program', 'service required', 'requirement'], budget: ['budget', 'fee budget', 'estimated budget'], priority: ['priority'], remarks: ['remarks', 'notes', 'comments', 'message'],
  whatsapp: ['whatsapp', 'whatsapp number', 'whatsapp no'], qualification: ['qualification', 'education', 'degree'], experience: ['experience', 'work experience'], fee: ['product / service fees', 'price', 'quoted price', 'course fees', 'course fee', 'fees', 'fee', 'quoted fee'],
  mode: ['learning mode', 'mode', 'mode of study'], batch: ['batch', 'preferred batch', 'batch preference'], source: ['enquiry source', 'source', 'lead source'], interest: ['interest level', 'interest'], status: ['status', 'enquiry status'],
  enquiryType: ['enquiry type', 'type of enquiry', 'type'], pincode: ['pin code', 'pincode', 'pin', 'postal code', 'zip', 'zip code'], tags: ['tags', 'tag', 'labels'],
  counsellor: ['counsellor', 'counselor', 'assigned to', 'telecaller', 'employee'], followUpDate: ['follow-up date', 'follow up date', 'followup date', 'next follow-up', 'next follow up'], followUpTime: ['follow-up time', 'follow up time', 'followup time'],
};
const key = (v: string) => v.trim().toUpperCase().replace(/[\s-]+/g, '_');
const pickEnum = <T extends readonly string[]>(list: T, v?: string): T[number] | undefined => { if (!v) return undefined; const k = key(v); return list.find((x) => x === k || x.startsWith(k)); };
const statusOf = (v?: string) => { if (!v) return undefined; const k = key(v); return (LEAD_STATUSES as readonly string[]).includes(k) ? (k as (typeof LEAD_STATUSES)[number]) : (Object.entries(STATUS_LABELS).find(([, l]) => key(l) === k)?.[0] as (typeof LEAD_STATUSES)[number] | undefined); };
/** DD/MM/YYYY (Indian order), YYYY-MM-DD, or an Excel date; time as 10:30 AM or 14:30. Read in the company time zone. */
export function parseWhen(date: string | undefined, time: string | undefined, tz: string): Date | null | undefined {
  if (!date) return undefined;
  let d: string | null = null; const m = date.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/), iso = date.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) d = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; else if (iso) d = `${iso[1]}-${iso[2]}-${iso[3]}`;
  const real = d ? new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))) : null;
  // 31/02 must fail, not roll over into March.
  if (!d || !real || real.toISOString().slice(0, 10) !== d) return null;
  let t = '10:00';
  if (time) { const x = time.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i); if (!x) return null; let h = +x[1]; const min = x[2] ?? '00', ap = x[3]?.[0].toLowerCase(); if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0; if (h > 23 || +min > 59) return null; t = `${String(h).padStart(2, '0')}:${min}`; }
  return zonedToUtc(d, t, tz);
}
type Row = { row: number; status: 'valid' | 'duplicate' | 'invalid'; problem?: string; data: Record<string, string> };
const MAX_ROWS = 5000;

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"') quoted = true; else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}
async function readTable(name: string, buf: Buffer): Promise<string[][]> {
  if (/\.csv$/i.test(name)) return parseCsv(buf.toString('utf8'));
  if (/\.xls$/i.test(name)) throw invalid('Old Excel 97-2003 (.xls) files cannot be read. In Excel choose File → Save As → Excel Workbook (.xlsx), then upload that file.', 'file');
  if (!/\.xlsx$/i.test(name) || buf.subarray(0, 2).toString() !== 'PK') throw invalid('Upload a .xlsx or .csv file.', 'file');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw invalid('This Excel file could not be read. Save it again as .xlsx.', 'file'); }
  const rows: string[][] = [];
  wb.worksheets[0]?.eachRow((r) => { const cells: string[] = []; for (let i = 1; i <= r.cellCount; i++) cells.push(r.getCell(i).text?.toString().trim() ?? ''); if (cells.some(Boolean)) rows.push(cells); });
  return rows;
}
export async function preview(ctx: Ctx, fileName: string, buf: Buffer) {
  need(ctx, 'leads.import');
  const table = await readTable(fileName, buf);
  if (table.length < 2) throw invalid('The file has no data rows.', 'file');
  if (table.length - 1 > MAX_ROWS) throw invalid(`Import at most ${MAX_ROWS} rows at a time.`, 'file');
  const head = table[0].map((h) => h.trim().toLowerCase().replace(/[_*]/g, ' ').trim());
  const col = Object.fromEntries(Object.entries(FIELDS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (col.name < 0 || col.phone < 0) throw invalid('The first row must have at least the columns "Name" and "Phone".', 'file');
  const phones = table.slice(1).map((r) => normalizePhone(r[col.phone]));
  const existing = new Map((await ctx.db.lead.findMany({ where: { phone: { in: phones.filter((p): p is string => Boolean(p)) }, archivedAt: null, mergedIntoId: null }, select: { phone: true, code: true } })).map((l) => [l.phone, l.code]));
  const seen = new Map<string, number>();
  const rows: Row[] = table.slice(1).map((r, i) => {
    const data = Object.fromEntries(Object.entries(col).filter(([, c]) => c >= 0 && r[c]?.trim()).map(([k, c]) => [k, r[c].trim().slice(0, 2000)])), row = i + 2, phone = phones[i];
    const bad = (problem: string): Row => ({ row, status: 'invalid', problem, data });
    if (!data.name) return bad('Name is missing');
    if (!phone) return bad(data.phone ? `"${data.phone}" is not a valid phone number` : 'Phone is missing');
    if (data.email && !z.email().safeParse(data.email).success) return bad(`"${data.email}" is not a valid email`);
    if (data.budget && !/^[\d,.\s₹]+$/.test(data.budget)) return bad('Budget is not a number');
    if (data.fee && !/^[\d,.\s₹]+$/.test(data.fee)) return bad('Price is not a number');
    if (data.whatsapp && !normalizePhone(data.whatsapp)) return bad(`"${data.whatsapp}" is not a valid WhatsApp number`);
    if (parseWhen(data.followUpDate, data.followUpTime, ctx.tz) === null) return bad('Follow-up date or time is not valid. Use DD/MM/YYYY and 10:30 AM');
    if (existing.has(phone)) return { row, status: 'duplicate', problem: `Already in the CRM as ${existing.get(phone)}`, data };
    if (seen.has(phone)) return { row, status: 'duplicate', problem: `Same number as row ${seen.get(phone)}`, data };
    seen.set(phone, row);
    return { row, status: 'valid', data };
  });
  const n = (s: Row['status']) => rows.filter((r) => r.status === s).length;
  const imp = await ctx.db.leadImport.create({ data: { organizationId: ctx.orgId, fileName: fileName.slice(0, 200), totalRows: rows.length, validRows: n('valid'), duplicateRows: n('duplicate'), invalidRows: n('invalid'), rows: rows as unknown as Prisma.InputJsonValue, createdById: ctx.user.id } });
  return { id: imp.id, fileName: imp.fileName, total: rows.length, valid: imp.validRows, duplicate: imp.duplicateRows, invalid: imp.invalidRows, rows: rows.slice(0, 200) };
}
async function load(ctx: Ctx, id: string) { const imp = await ctx.db.leadImport.findFirst({ where: { id, createdById: ctx.user.id } }); if (!imp) throw notFound('Import'); return { ...imp, rows: imp.rows as unknown as Row[] }; }
export async function commit(ctx: Ctx, id: string, opts: z.output<typeof importCommitInput>) {
  need(ctx, 'leads.import');
  await assertRefs(ctx, opts);
  const imp = await load(ctx, id);
  const v = visibleUsers(ctx);
  if (opts.assignMethod) need(ctx, 'leads.assign');
  if (opts.userId && v && !v.includes(opts.userId)) throw forbidden('You can only assign leads to your own team.');
  return inTx(ctx, async (c) => {
    const claimed = await c.db.leadImport.updateMany({ where: { id, status: 'PREVIEW' }, data: { status: 'IMPORTED', committedAt: c.now } });
    if (!claimed.count) throw conflict('This file has already been imported.');
    const [services, source] = [await c.db.service.findMany(), await c.db.leadSource.findFirst({ where: { key: 'excel' } })];
    const pick = opts.assignMethod ? await makePicker(c, opts.assignMethod, opts) : null;
    const res = { created: 0, skipped: 0, updated: 0, suppressed: 0, followUps: 0, pastFollowUps: 0 }, per: Record<string, number> = {};
    const [sources, staff] = [await c.db.leadSource.findMany(), await c.db.user.findMany({ where: { isActive: true, ...(v ? { id: { in: v } } : {}) }, select: { id: true, name: true, email: true } })];
    // An enquiry type matches by key or by its name in Settings; anything else is left empty rather than guessed.
    const typeOf = (x?: string) => { if (!x) return undefined; const k = x.trim().toLowerCase(); return c.settings.enquiry.types.find((t) => t.key.toLowerCase() === k || t.label.toLowerCase() === k)?.key; };
    const v2 = (d: Record<string, string>) => ({ enquiryType: typeOf(d.enquiryType), pincode: d.pincode && /^[A-Za-z0-9 -]{3,10}$/.test(d.pincode) ? d.pincode : undefined, tags: d.tags ? (cleanTags(d.tags.split(/[,;]/)) ?? []).slice(0, 20).map((t) => t.slice(0, 30)) : undefined, interestLevel: pickEnum(INTEREST_LEVELS, d.interest), learningMode: pickEnum(LEARNING_MODES, d.mode), preferredBatch: pickEnum(BATCHES, d.batch), quotedFee: d.fee ? Number(d.fee.replace(/[^\d.]/g, '')) || undefined : undefined });
    const counsellorOf = (d: Record<string, string>) => d.counsellor ? staff.find((u) => u.email.toLowerCase() === d.counsellor.toLowerCase() || u.name.toLowerCase() === d.counsellor.toLowerCase())?.id : undefined;
    for (const r of imp.rows.filter((x) => x.status === 'valid' || (opts.duplicates === 'update' && x.status === 'duplicate' && x.problem?.startsWith('Already')))) {
      const d = r.data, phone = normalizePhone(d.phone)!;
      const existing = await c.db.lead.findFirst({ where: { phone, archivedAt: null, mergedIntoId: null }, orderBy: { createdAt: 'desc' } });
      if (existing && opts.duplicates === 'skip') { res.skipped++; continue; }
      if (existing) {
        // Update mode fills in what the file adds. It never moves a converted enquiry backwards.
        const extra = v2(d), st = statusOf(d.status);
        await c.db.lead.update({ where: { id: existing.id }, data: { email: existing.email ?? d.email, company: existing.company ?? d.company?.slice(0, 160), city: existing.city ?? d.city?.slice(0, 80), ...Object.fromEntries(Object.entries(extra).filter(([, x]) => x !== undefined)), ...(st && st !== 'CONVERTED' && existing.status !== 'CONVERTED' && st !== 'NOT_INTERESTED' && st !== 'CLOSED' ? { status: st } : {}), version: { increment: 1 } } });
        await activity(c, existing.id, 'EDIT', `Updated from ${imp.fileName}`, d.remarks ?? null);
        res.updated++; continue;
      }
      const blocked = await isSuppressed(c, phone);
      const lead = await insertLead(c, {
        name: d.name.slice(0, 120), phone, company: d.company?.slice(0, 160), altPhone: d.altPhone, email: d.email, address: d.address?.slice(0, 400), city: d.city?.slice(0, 80), state: d.state?.slice(0, 80), language: d.language?.slice(0, 40), remarks: d.remarks,
        serviceId: services.find((s) => s.name.toLowerCase() === d.service?.toLowerCase())?.id,
        customProduct: d.service && !services.some((s) => s.name.toLowerCase() === d.service.toLowerCase()) ? d.service.slice(0, 120) : undefined, budget: d.budget ? Number(d.budget.replace(/[^\d.]/g, '')) || undefined : undefined, priority: ({ high: 'HIGH', low: 'LOW' } as const)[d.priority?.toLowerCase() as 'high'] ?? 'NORMAL',
        sourceId: (d.source ? sources.find((s) => s.name.toLowerCase() === d.source.toLowerCase() || s.key === d.source.toLowerCase().replace(/\s+/g, '_'))?.id : undefined) ?? source?.id, campaignId: opts.campaignId,
        whatsapp: d.whatsapp, qualification: d.qualification?.slice(0, 120), experience: d.experience?.slice(0, 120), ...v2(d),
      }, `Imported from ${imp.fileName}`);
      const st = statusOf(d.status);
      if (st && st !== 'NEW' && st !== 'CONVERTED') await c.db.lead.update({ where: { id: lead.id }, data: { status: st, ...(st === 'NOT_INTERESTED' || st === 'CLOSED' ? { closeReason: d.remarks ?? 'Closed before import' } : {}), score: scoreLead({ ...lead, status: st }) } });
      const counsellor = counsellorOf(d);
      if (counsellor && !blocked && (await assignOne(c, lead, counsellor, 'MANUAL', 'Import', true))) per[counsellor] = (per[counsellor] ?? 0) + 1;
      const when = parseWhen(d.followUpDate, d.followUpTime, c.tz), owner = counsellor ?? lead.assignedToId;
      if (when && !blocked && st !== 'NOT_INTERESTED' && st !== 'CLOSED') {
        if (when <= c.now) res.pastFollowUps++;
        else { const to = owner ?? (await c.db.lead.findFirst({ where: { id: lead.id }, select: { assignedToId: true } }))?.assignedToId ?? c.user.id!; await addFollowUp(c, { leadId: lead.id, assignedToId: to, dueAt: when, notes: d.remarks ?? 'Imported follow-up' }); res.followUps++; }
      }
      if (opts.campaignId && !blocked) await c.db.campaignLead.create({ data: { organizationId: c.orgId, campaignId: opts.campaignId, leadId: lead.id } });
      if (blocked) res.suppressed++;
      else if (pick && !counsellor) { const to = await pick(lead); if (to && (await assignOne(c, lead, to, opts.assignMethod!, 'Import', true))) per[to] = (per[to] ?? 0) + 1; }
      res.created++;
    }
    for (const [u, n] of Object.entries(per)) await notify(c, [u], { type: 'LEAD_ASSIGNED', title: `${n} imported leads assigned to you`, link: '/leads?assignedToId=me' });
    await audit(c, 'lead.imported', 'LeadImport', id, undefined, { ...res, file: imp.fileName });
    return res;
  });
}
export async function errorReport(ctx: Ctx, id: string) {
  const imp = await load(ctx, id);
  return toCsv(['Row', 'Status', 'Problem', 'Name', 'Company', 'Phone', 'Email'], imp.rows.filter((r) => r.status !== 'valid').map((r) => [r.row, r.status, r.problem ?? '', r.data.name ?? '', r.data.company ?? '', r.data.phone ?? '', r.data.email ?? '']));
}
export const TEMPLATE_HEAD = ['Full Name', 'Mobile Number', 'WhatsApp Number', 'Email', 'Company', 'City', 'PIN Code', 'Enquiry Type', 'Product / Service', 'Quoted Price', 'Budget', 'Enquiry Source', 'Interest Level', 'Status', 'Telecaller', 'Tags', 'Follow-up Date', 'Follow-up Time', 'Remarks'];
/** Sample values only: an invented name and a number from the unused 10000 range. */
export const template = () => toXlsx('Enquiries', TEMPLATE_HEAD, [['Arun Example', '+91 10000 99901', '+91 10000 99901', 'arun@example.com', 'Example Traders', 'Chennai', '600001', 'Pricing Enquiry', 'Premium Package', 45000, 50000, 'Instagram', 'Hot', 'Interested', '', 'wholesale', '15/01/2027', '11:00 AM', 'Wants a price for 10 units']]);
