import { COMPANY } from '@nexzware/shared';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { formatDayTime } from '@nexzware/shared';
import { contactLines, pdfFooter, pdfHeader, pdfText, type Brand, type DocBrand } from './brand';

export type Cell = string | number | null | undefined;
/** Prefixes cells that a spreadsheet would run as a formula. */
const safe = (v: Cell) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && !/^\+\d[\dX ]+$/.test(v) ? `'${v}` : v ?? '');
export function toCsv(head: string[], rows: Cell[][]): Buffer {
  const q = (v: Cell) => { const s = String(safe(v)); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return Buffer.from('\uFEFF' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n'), 'utf8');
}
/** With a brand, the sheet opens with the company's letterhead above the table. Import templates leave it out, so their first row stays the header. */
export async function toXlsx(sheet: string, head: string[], rows: Cell[][], brand?: { b: Brand; title: string; now: Date }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook(); wb.creator = brand?.b.productName ?? COMPANY.productName; if (brand) wb.company = brand.b.name;
  const top = brand ? 6 : 0, argb = (hex: string) => `FF${hex.slice(1).toUpperCase()}`, fill = argb(brand?.b.primaryColor ?? '#2563EB');
  const ws = wb.addWorksheet(sheet.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), { views: [{ state: 'frozen', ySplit: top + 1 }] });
  if (brand) {
    const { b } = brand, span = Math.max(head.length, 4);
    const line = (r: number, v: string, font: Partial<ExcelJS.Font>) => { ws.mergeCells(r, 1, r, span); const c = ws.getCell(r, 1); c.value = v; c.font = font; c.alignment = { vertical: 'middle' }; };
    line(1, b.name.toUpperCase(), { bold: true, size: 16, color: { argb: fill } });
    line(2, b.tagline || b.productName, { bold: true, size: 10, color: { argb: argb(b.accentColor) } });
    line(3, b.address, { size: 9, color: { argb: 'FF475467' } });
    line(4, contactLines(b).join('   ·   '), { size: 9, color: { argb: 'FF475467' } });
    line(5, `${brand.title} — generated ${formatDayTime(brand.now, b.timezone)}`, { bold: true, size: 10 });
    ws.getRow(1).height = 24;
  }
  ws.getRow(top + 1).values = head;
  ws.getRow(top + 1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; });
  rows.forEach((r, i) => { ws.getRow(top + 2 + i).values = r.map(safe); });
  head.forEach((h, i) => { ws.getColumn(i + 1).width = Math.min(45, Math.max(h.length + 3, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length + 2))); });
  if (rows.length) ws.autoFilter = { from: { row: top + 1, column: 1 }, to: { row: top + 1, column: head.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function toPdf(title: string, subtitle: string, head: string[], rows: Cell[][], brand?: DocBrand): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: head.length > 5 ? 'landscape' : 'portrait', margin: 36, bufferPages: true, info: { Title: title, Author: brand?.b.name } });
  const chunks: Buffer[] = []; doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  const W = doc.page.width - 72, bottom = doc.page.height - 56, color = brand?.b.primaryColor ?? '#2563EB';
  const weight = head.map((h, i) => Math.min(30, Math.max(h.length, ...rows.slice(0, 100).map((r) => String(r[i] ?? '').length)) + 2)), sum = weight.reduce((a, b) => a + b, 0), w = weight.map((x) => (x / sum) * W);
  const text = (v: Cell) => pdfText(v);
  if (brand) doc.y = pdfHeader(doc, brand, 36);
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#0F172A').text(pdfText(title), 36, doc.y); doc.font('Helvetica').fontSize(9).fillColor('#667085').text(pdfText(subtitle)).moveDown();
  let y = doc.y;
  const row = (cells: Cell[], bold: boolean) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(text(c), { width: w[i] - 8 }))) + 8;
    if (y + h > bottom) { doc.addPage(); y = 36; if (!bold) row(head, true); doc.font('Helvetica').fontSize(8); }
    if (bold) doc.rect(36, y, W, h).fill(color);
    let x = 36; cells.forEach((c, i) => { doc.fillColor(bold ? '#FFFFFF' : '#101828').text(text(c), x + 4, y + 4, { width: w[i] - 8 }); x += w[i]; });
    y += h; if (!bold) doc.moveTo(36, y).lineTo(36 + W, y).lineWidth(0.4).strokeColor('#E4E7EC').stroke();
  };
  row(head, true); rows.forEach((r) => row(r, false));
  if (!rows.length) doc.fillColor('#667085').text('No records in this period.', 40, y + 8);
  if (brand) pdfFooter(doc, brand, 36);
  doc.end();
  return done;
}
