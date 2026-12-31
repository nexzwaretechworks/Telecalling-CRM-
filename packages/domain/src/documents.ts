import PDFDocument from 'pdfkit';
import { contactLines, docBrand, pdfFooter, pdfHeader, pdfSignature, pdfText, type DocBrand } from './brand';
import { conflict, leadScope, need, notFound, userLite, type Ctx } from './core';
import { detail as dealDetail } from './deals';
import { invoice, quotation } from './sales';

const L = 48, W = 499;
const MODE: Record<string, string> = { CLASSROOM: 'Classroom', ONLINE: 'Online', HYBRID: 'Classroom + online' };
function start(title: string, author: string) {
  const doc = new PDFDocument({ size: 'A4', margin: L, bufferPages: true, info: { Title: title, Author: author } });
  const chunks: Buffer[] = []; doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  return { doc, finish: async (d: DocBrand) => { pdfFooter(doc, d, L); doc.end(); return done; } };
}
/** Bottom of the usable page: the footer needs the last 50 points. */
const LIMIT = 842 - 70;
function room(doc: PDFKit.PDFDocument, y: number, need: number) { if (y + need > LIMIT) { doc.addPage(); return L; } return y; }
function heading(doc: PDFKit.PDFDocument, d: DocBrand, y: number, text: string) {
  y = room(doc, y, 40);
  doc.fillColor(d.b.accentColor).font('Helvetica-Bold').fontSize(10.5).text(pdfText(text), L, y);
  return doc.y + 4;
}
function para(doc: PDFKit.PDFDocument, y: number, text: string, size = 9.5) {
  doc.font('Helvetica').fontSize(size);
  y = room(doc, y, Math.min(200, doc.heightOfString(pdfText(text), { width: W }) + 6));
  doc.fillColor('#344054').text(pdfText(text), L, y, { width: W, lineGap: 2 });
  return doc.y + 8;
}
function bullets(doc: PDFKit.PDFDocument, y: number, text: string, numbered = false) {
  text.split(/\r?\n/).map((l) => l.replace(/^\s*([-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean).forEach((l, i) => {
    doc.font('Helvetica').fontSize(9.5);
    y = room(doc, y, doc.heightOfString(pdfText(l), { width: W - 18 }) + 4);
    doc.fillColor('#344054').text(numbered ? `${i + 1}.` : '•', L + 2, y, { width: 14 }).text(pdfText(l), L + 18, y, { width: W - 18, lineGap: 1.5 });
    y = doc.y + 3;
  });
  return y + 6;
}
/** Two-column fact table. */
function facts(doc: PDFKit.PDFDocument, d: DocBrand, y: number, rows: [string, string][]) {
  for (const [k, v] of rows.filter(([, v]) => v)) {
    doc.font('Helvetica').fontSize(9.5);
    const h = Math.max(22, doc.heightOfString(pdfText(v), { width: W - 170 }) + 12);
    y = room(doc, y, h);
    doc.rect(L, y, 160, h).fill('#F2F5FB'); doc.rect(L + 160, y, W - 160, h).lineWidth(0.5).strokeColor('#E4E7EC').stroke();
    doc.fillColor(d.b.accentColor).font('Helvetica-Bold').fontSize(9).text(pdfText(k), L + 8, y + 6, { width: 148 });
    doc.fillColor('#101828').font('Helvetica').fontSize(9.5).text(pdfText(v), L + 168, y + 6, { width: W - 176 });
    y += h;
  }
  return y + 12;
}
function title(doc: PDFKit.PDFDocument, d: DocBrand, y: number, text: string, right?: string[]) {
  doc.fillColor('#101828').font('Helvetica-Bold').fontSize(15).text(pdfText(text), L, y, { width: 300, characterSpacing: 0.6 });
  const after = doc.y;
  if (right) doc.fillColor('#475467').font('Helvetica').fontSize(9).text(pdfText(right.join('\n')), L + 300, y + 2, { width: W - 300, align: 'right', lineGap: 1 });
  return Math.max(after, doc.y) + 12;
}
const total = (fee: unknown, tax: unknown) => Number(fee) * (1 + Number(tax) / 100);

// ---- fee quotation and invoice -------------------------------------------
interface DocLine { description: string; quantity: string; unitPrice: string; discountPct: string; taxRate: string; lineTotal: string }
export async function documentPdf(ctx: Ctx, kind: 'quotation' | 'invoice', id: string): Promise<{ name: string; data: Buffer }> {
  const d = await docBrand(ctx);
  let number: string, meta: string[][], to: (string | null)[], lines: DocLine[], totals: string[][], terms: string | null = null, stamp = '';
  if (kind === 'quotation') {
    const q = await quotation(ctx, id);
    number = q.number; terms = q.terms; stamp = q.status === 'DRAFT' || q.status === 'PENDING_APPROVAL' ? 'DRAFT - NOT APPROVED' : '';
    meta = [['Number', number], ['Date', d.day(q.createdAt)], ['Valid until', d.day(new Date(q.expiresAt.getTime() - 1000))], ['Customer ID', q.lead.code], ['Prepared by', q.createdBy?.name ?? '-']];
    to = [q.lead.name, q.lead.company, q.lead.address, q.lead.city, q.lead.email];
    lines = q.items.map((i) => ({ description: i.description, quantity: String(i.quantity), unitPrice: String(i.unitPrice), discountPct: String(i.discountPct), taxRate: String(i.taxRate), lineTotal: String(i.lineTotal) }));
    totals = [['Subtotal', String(q.subtotal)], ['Discount', `-${q.discount}`], ['GST', String(q.tax)], ['Total amount', String(q.total)]];
  } else {
    const i = await invoice(ctx, id);
    number = i.number; stamp = i.status === 'DRAFT' ? 'DRAFT' : i.status;
    meta = [['Number', number], ['Date', d.day(i.issuedAt ?? i.createdAt)], ['Due', d.day(i.dueAt)], ['Customer ID', i.customer.code]];
    to = [i.customer.name, i.customer.company, i.customer.address, i.customer.city, i.customer.email];
    lines = i.lines as unknown as DocLine[];
    totals = [['Subtotal', String(i.subtotal)], ['GST', String(i.tax)], ['Total amount', String(i.total)], ['Paid', String(i.paid)], ['Balance due', i.total.sub(i.paid).toFixed(2)]];
  }
  const { doc, finish } = start(`${kind === 'quotation' ? 'Quotation' : 'Invoice'} ${number}`, d.b.name);
  let y = pdfHeader(doc, d, L);
  y = title(doc, d, y, kind === 'quotation' ? 'QUOTATION' : 'INVOICE');
  if (stamp) { doc.fillColor('#DC2626').font('Helvetica-Bold').fontSize(9).text(stamp.replace('_', ' '), L, y - 8); y += 6; }
  const top = y;
  doc.fillColor('#667085').font('Helvetica').fontSize(9).text('Customer', L, y); doc.fillColor('#101828').font('Helvetica-Bold').fontSize(11).text(pdfText(to[0] ?? ''), L, y + 13, { width: 260 }); doc.font('Helvetica').fontSize(9.5).text(pdfText(to.slice(1).filter(Boolean).join('\n')), { width: 260 });
  const bottomTo = doc.y;
  meta.forEach(([k, v], i) => { doc.fillColor('#667085').font('Helvetica').fontSize(9).text(k, 330, top + i * 15); doc.fillColor('#101828').text(pdfText(v), 400, top + i * 15, { width: 147, align: 'right' }); });
  y = Math.max(bottomTo, top + meta.length * 15) + 18;
  const cols = [[L + 8, 205, 'left'], [265, 40, 'right'], [310, 80, 'right'], [392, 38, 'right'], [432, 35, 'right'], [467, 76, 'right']] as const;
  const m = (v: string) => d.money(v).replace(/^Rs\. |^[A-Z]{3}\s?/, '');
  const row = (cells: string[], bold = false) => cells.forEach((t, i) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).text(pdfText(t), cols[i][0], y + 7, { width: cols[i][1], align: cols[i][2] }));
  doc.rect(L, y, W, 24).fill(d.b.primaryColor); doc.fillColor('#FFFFFF'); row(['Product / Service / description', 'Qty', 'Fee', 'Disc %', 'GST %', 'Amount'], true); y += 24;
  for (const l of lines) {
    const h = Math.max(24, doc.font('Helvetica').fontSize(9).heightOfString(pdfText(l.description), { width: 205 }) + 14);
    if (y + h > LIMIT) { doc.addPage(); y = L; }
    doc.fillColor('#101828'); row([l.description, String(Number(l.quantity)), m(l.unitPrice), String(Number(l.discountPct)), String(Number(l.taxRate)), m(l.lineTotal)]);
    y += h; doc.moveTo(L, y).lineTo(L + W, y).strokeColor('#E4E7EC').lineWidth(0.5).stroke();
  }
  y = room(doc, y + 10, totals.length * 18 + 10);
  for (const [k, v] of totals) { const b = k === 'Total amount' || k === 'Balance due'; doc.font(b ? 'Helvetica-Bold' : 'Helvetica').fontSize(b ? 11 : 10).fillColor(b ? '#101828' : '#667085').text(k, 330, y, { width: 100 }); doc.fillColor('#101828').text(pdfText(d.money(v.replace('--', '-'))), 430, y, { width: 113, align: 'right' }); y += 18; }
  if (terms) { y = heading(doc, d, y + 14, 'Terms and conditions'); y = para(doc, y, terms, 9); }
  y = room(doc, y + 10, 110);
  pdfSignature(doc, d, y, L);
  return { name: `${number.replace(/\//g, '-')}.pdf`, data: await finish(d) };
}

// ---- course brochure -----------------------------------------------------
export async function courseBrochure(ctx: Ctx, id: string) {
  const c = await ctx.db.service.findFirst({ where: { id } });
  if (!c) throw notFound('Product / Service');
  if (c.brochureKey) return { name: c.brochureName ?? `${c.name}-brochure.pdf`, data: await ctx.deps.storage.get(c.brochureKey) };
  const d = await docBrand(ctx), { doc, finish } = start(`${c.name} - brochure`, d.b.name);
  let y = pdfHeader(doc, d, L);
  doc.fillColor(d.b.primaryColor).font('Helvetica-Bold').fontSize(9).text('BROCHURE', L, y, { characterSpacing: 1.2 });
  doc.fillColor('#101828').font('Helvetica-Bold').fontSize(22).text(pdfText(c.name), L, doc.y + 4, { width: W });
  y = doc.y + 10;
  if (c.description) y = para(doc, y, c.description, 10.5);
  y = facts(doc, d, y, [['Duration', c.duration ?? ''], ['Delivery mode', c.mode ? MODE[c.mode] ?? c.mode : ''], ['Price', d.money(c.unitPrice)], ['GST', `${Number(c.taxRate)}%`], ['Total amount', `${d.money(total(c.unitPrice, c.taxRate))} (including GST)`], ['Suitable for', c.eligibility ?? '']]);
  if (c.highlights) { y = heading(doc, d, y, 'Why this product / service'); y = bullets(doc, y, c.highlights); }
  if (c.syllabus) { y = heading(doc, d, y, 'What you will learn'); y = bullets(doc, y, c.syllabus, true); }
  const contact = [...contactLines(d.b), d.b.supportHours && `Office hours — ${d.b.supportHours}`].filter(Boolean).join('\n');
  doc.font('Helvetica').fontSize(9.5);
  const h = doc.heightOfString(pdfText(contact), { width: W - 28 }) + 44;
  y = room(doc, y + 4, h);
  doc.roundedRect(L, y, W, h, 6).fill('#F2F5FB');
  doc.fillColor(d.b.accentColor).font('Helvetica-Bold').fontSize(11).text('Talk to our sales team', L + 14, y + 12);
  doc.fillColor('#344054').font('Helvetica').fontSize(9.5).text(pdfText(contact), L + 14, doc.y + 4, { width: W - 28, lineGap: 1.5 });
  return { name: `${c.name.replace(/[^\w-]+/g, '-').replace(/-+/g, '-')}-brochure.pdf`, data: await finish(d) };
}

// ---- admission confirmation ----------------------------------------------
export async function admissionLetter(ctx: Ctx, dealId: string) {
  const a = await dealDetail(ctx, dealId);
  if (a.status !== 'WON') throw conflict('A confirmation letter is issued once the conversion is confirmed.');
  const lead = await ctx.db.lead.findFirstOrThrow({ where: { id: a.leadId }, select: { code: true, name: true, email: true, address: true, city: true, state: true } });
  const course = a.serviceId ? await ctx.db.service.findFirst({ where: { id: a.serviceId } }) : null;
  const d = await docBrand(ctx), ref = `ADM/${a.code}`, { doc, finish } = start(`Order confirmation ${ref}`, d.b.name);
  let y = pdfHeader(doc, d, L);
  y = title(doc, d, y, 'ORDER CONFIRMATION LETTER', [`Ref. No. ${ref}`, `Date ${d.day(a.closedAt ?? ctx.now)}`]);
  doc.fillColor('#667085').font('Helvetica').fontSize(9).text('To', L, y);
  doc.fillColor('#101828').font('Helvetica-Bold').fontSize(11).text(pdfText(lead.name), L, y + 13);
  doc.font('Helvetica').fontSize(9.5).fillColor('#344054').text(pdfText([lead.address, [lead.city, lead.state].filter(Boolean).join(', '), lead.email].filter(Boolean).join('\n')), { width: 300 });
  y = doc.y + 16;
  const courseName = course?.name ?? a.title;
  y = para(doc, y, `Dear ${lead.name},`, 10.5);
  y = para(doc, y, `We are pleased to confirm your order for ${courseName} with ${d.b.name}. Thank you! Your order details are given below.`, 10.5);
  const fee = a.finalValue ?? a.value;
  y = facts(doc, d, y, [['Customer ID', lead.code], ['Order number', a.code], ['Product / Service', courseName], ['Duration', course?.duration ?? ''], ['Delivery mode', course?.mode ? MODE[course.mode] ?? course.mode : ''], ['Total price', d.money(fee)], ['Date of order', d.day(a.closedAt ?? ctx.now)], ['Telecaller', a.owner?.name ?? '']]);
  y = para(doc, y, 'Please keep this letter for your records and quote your order number in all communication with us. Payment is due as per the plan agreed with us; a receipt is issued for every payment.', 9.5);
  y = para(doc, y, `For questions about classes, schedules or fees, contact us: ${contactLines(d.b).join(' · ')}.`, 9.5);
  y = para(doc, y, 'We wish you every success in your studies.', 10);
  y = room(doc, y + 6, 120);
  pdfSignature(doc, d, y, L);
  return { name: `Confirmation-${a.code}.pdf`, data: await finish(d) };
}

/** Confirmation for an admission recorded in Admissions: fees agreed, paid and balance. */
export async function admissionConfirmation(ctx: Ctx, admissionId: string) {
  need(ctx, 'deals.view');
  const a = await ctx.db.admission.findFirst({ where: { id: admissionId, lead: leadScope(ctx) }, include: { lead: { select: { code: true, name: true, email: true, city: true, state: true, address: true } }, student: { select: { code: true } }, service: true, counsellor: userLite } });
  if (!a) throw notFound('Conversion');
  const d = await docBrand(ctx), { doc, finish } = start(`Order confirmation ${a.code}`, d.b.name);
  let y = pdfHeader(doc, d, L);
  y = title(doc, d, y, 'ORDER CONFIRMATION', [`Order No. ${a.code}`, `Date ${d.day(a.admissionDate)}`]);
  doc.fillColor('#667085').font('Helvetica').fontSize(9).text('To', L, y);
  doc.fillColor('#101828').font('Helvetica-Bold').fontSize(11).text(pdfText(a.lead.name), L, y + 13);
  doc.font('Helvetica').fontSize(9.5).fillColor('#344054').text(pdfText([a.lead.address, [a.lead.city, a.lead.state].filter(Boolean).join(', '), a.lead.email].filter(Boolean).join('\n')), { width: 300 });
  y = doc.y + 16;
  const course = a.service?.name ?? 'the product / service';
  y = para(doc, y, `Dear ${a.lead.name},`, 10.5);
  y = para(doc, y, `We are pleased to confirm your order for ${course} with ${d.b.name}. Your order details are given below.`, 10.5);
  const balance = Number(a.agreedFee) - Number(a.amountPaid);
  y = facts(doc, d, y, [['Customer ID', a.student?.code ?? a.lead.code], ['Enquiry', a.lead.code], ['Product / Service', course], ['Time slot', a.batch ?? ''], ['Duration', a.service?.duration ?? ''], ['Price', d.money(a.courseFee)], ['Agreed amount', d.money(a.agreedFee)], ['Amount paid', d.money(a.amountPaid)], ['Balance', d.money(balance)], ['Telecaller', a.counsellor?.name ?? '']]);
  y = para(doc, y, 'Please keep this confirmation for your records and quote your order number in all communication with us. A receipt is issued for every payment.', 9.5);
  y = para(doc, y, `For questions about classes, schedules or fees, contact us: ${contactLines(d.b).join(' · ')}.`, 9.5);
  y = room(doc, y + 6, 120);
  pdfSignature(doc, d, y, L);
  return { name: `Confirmation-${a.code}.pdf`, data: await finish(d) };
}
