import { inflateSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import type { Test } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatDay, formatMoney } from '@nexzware/shared';
import { World, type Client } from './harness';

let w: World;
beforeAll(async () => {
  w = await World.create('Nexzware');
  const { a, s } = await company();
  await a.put('admin/settings', { ...s.settings, branding: { ...s.settings.branding, signatoryName: 'R. Priya' }, documents: { ...s.settings.documents, gstin: '33ABCDE1234F1Z5' } });
});
afterAll(async () => { await w.close(); });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const cookie = async (k = 'admin') => `nx_session=${(await w.as(k)).token}`;
/** Upload as one session: the CSRF token belongs to it. */
const upload = (c: Client, kind: string, data: Buffer, name: string) => w.http().post(`/api/v1/admin/branding/${kind}`).set('Cookie', `nx_session=${c.token}`).set('X-CSRF-Token', c.csrf).attach('file', data, name);
const binary = (r: Test) => r.buffer(true).parse((res, cb) => { const b: Buffer[] = []; res.on('data', (c: Buffer) => b.push(c)); res.on('end', () => cb(null, Buffer.concat(b))); });
/** The words a PDF prints: pdfkit writes base-font text as hex strings inside compressed streams. */
function pdfWords(pdf: Buffer) {
  const s = pdf.toString('latin1'), out: string[] = [];
  // pdfkit writes "stream\n" and "\nendstream". No optional \r: compressed data may itself end in byte 0x0D.
  for (const m of s.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let body: string; try { body = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1'); } catch { continue; }
    for (const t of body.matchAll(/\[([^\]]*)\]\s*TJ/g)) out.push([...t[1]!.matchAll(/<([0-9a-fA-F]+)>/g)].map((h) => Buffer.from(h[1]!, 'hex').toString('latin1')).join(''));
  }
  // Base fonts use WinAnsi: these bytes are dashes, quotes and the bullet.
  const win: Record<string, string> = { '\x91': '‘', '\x92': '’', '\x93': '“', '\x94': '”', '\x95': '•', '\x96': '–', '\x97': '—' };
  return out.join('\n').replace(/[\x91-\x97]/g, (c) => win[c]!);
}
async function company() {
  const a = await w.as('admin'), s = await a.get('admin/settings');
  await a.put('admin/organization', { name: 'Nexzware', website: 'https://nexzware.com/', phone: '+91 97910 70214', email: 'hello@nexzware.com', address: '32/20, Railway Colony 3rd Street, Aminjikarai, Chennai 600 029, India', timezone: 'Asia/Kolkata', currency: 'INR' });
  return { a, s };
}

describe('company branding', () => {
  it('starts from the Nexzware details and shows them before sign-in', async () => {
    await company();
    const r = await w.http().get('/api/v1/public/brand');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'Nexzware', productName: 'Telecalling CRM', tagline: '', phone: '+91 97910 70214', telegram: '+91 97910 70214', email: 'hello@nexzware.com', website: 'https://nexzware.com/', location: 'Chennai, Tamil Nadu, India', logo: null });
    expect(r.body).not.toHaveProperty('gstin'); expect(r.body).not.toHaveProperty('publicKey');
  });
  it('saves company settings and keeps uploads when the form is saved', async () => {
    const { a, s } = await company();
    const up = await upload(a, 'logo', PNG, 'logo.png');
    expect(up.status).toBe(201);
    // A form saved with a stale copy must not drop the logo.
    await a.put('admin/settings', { ...s.settings, branding: { ...s.settings.branding, primaryColor: '#0A7C66', signatoryName: 'R. Priya', assets: {} }, documents: { ...s.settings.documents, gstin: '33ABCDE1234F1Z5' } });
    const me = await a.get('auth/me');
    expect(me.brand).toMatchObject({ primaryColor: '#0A7C66', signatoryName: 'R. Priya' }); expect(me.brand.assets.logo).toBeTruthy(); expect(me.brand).not.toHaveProperty('gstin');
    const logo = await binary(w.http().get(`/api/v1/public/brand/logo`));
    expect(logo.status).toBe(200); expect(logo.headers['content-type']).toBe('image/png'); expect(Buffer.compare(logo.body as Buffer, PNG)).toBe(0);
    await a.put('admin/settings', { ...s.settings, branding: { ...s.settings.branding, primaryColor: 'blue' } }, 422);
  });
  it('accepts only real PNG or JPG images, and keeps the signature private', async () => {
    const a = await w.as('admin');
    const svg = await upload(a, 'signature', Buffer.from('<svg onload="alert(1)"/>'), 'sig.png');
    expect(svg.status).toBe(422);
    expect((await upload(a, 'signature', PNG, 'sig.png')).status).toBe(201);
    expect((await w.http().get('/api/v1/public/brand/signature')).status).toBe(404);
    expect((await w.http().get('/api/v1/admin/branding/signature').set('Cookie', await cookie('caller'))).status).toBe(403);
    expect((await w.http().get('/api/v1/admin/branding/signature').set('Cookie', await cookie())).status).toBe(200);
    expect((await upload(await w.as('caller'), 'logo', PNG, 'l.png')).status).toBe(403);
  });
});

describe('documents carry the company letterhead', () => {
  it('prints the course brochure with fee, duration and contacts', async () => {
    const a = await w.as('admin');
    const c = await a.post('services', { name: 'Data Analytics', description: 'Python, statistics and machine learning', unitPrice: 50000, taxRate: 18, duration: '6 months', mode: 'HYBRID', eligibility: 'Any degree', highlights: 'Live projects\nPlacement support', syllabus: 'Python\nStatistics\nMachine learning' });
    const r = await binary(w.http().get(`/api/v1/services/${c.id}/brochure`).set('Cookie', await cookie('caller')));
    expect(r.status).toBe(200); expect(r.headers['content-type']).toBe('application/pdf');
    const t = pdfWords(r.body as Buffer);
    for (const x of ['NEXZWARE', 'Telecalling CRM', 'Phone / Telegram — +91 97910 70214', 'Email — hello@nexzware.com', 'Website — https://nexzware.com/', 'Data Analytics', '6 months', 'Rs. 59,000.00', 'Placement support', 'GSTIN — 33ABCDE1234F1Z5']) expect(t).toContain(x);
  });
  it('issues an admission letter only for a confirmed admission, signed and dated DD/MM/YYYY', async () => {
    const lead = await w.lead();
    const stage = (k: string) => w.prisma.pipelineStage.findFirstOrThrow({ where: { organizationId: w.orgId, key: k } });
    const course = await w.prisma.service.findFirstOrThrow({ where: { organizationId: w.orgId, name: 'Data Analytics' } });
    const open = await w.prisma.deal.create({ data: { organizationId: w.orgId, code: 'ADM-T1', leadId: lead.id, title: 'Data Analytics', serviceId: course.id, value: 59000, stageId: (await stage('NEGOTIATION')).id } });
    expect((await w.http().get(`/api/v1/deals/${open.id}/admission-letter`).set('Cookie', await cookie())).status).toBe(409);
    await w.prisma.deal.update({ where: { id: open.id }, data: { status: 'WON', stageId: (await stage('DEAL_WON')).id, closedAt: w.now, finalValue: 59000 } });
    const r = await binary(w.http().get(`/api/v1/deals/${open.id}/admission-letter`).set('Cookie', await cookie()));
    expect(r.status).toBe(200);
    const t = pdfWords(r.body as Buffer);
    for (const x of ['ORDER CONFIRMATION LETTER', 'ADM/ADM-T1', formatDay(w.now), lead.name, 'Data Analytics', 'Rs. 59,000.00', 'R. Priya', 'For Nexzware', 'Page 1 of 1']) expect(t).toContain(x);
  });
  it('prints the quotation with neutral business wording', async () => {
    const a = await w.as('admin'), lead = await w.lead();
    const q = await a.post('quotations', { leadId: lead.id, expiresOn: '2027-03-20', items: [{ description: 'Data Science', quantity: 1, unitPrice: 50000, discountPct: 0, taxRate: 18 }] });
    const t = pdfWords((await binary(w.http().get(`/api/v1/quotations/${q.id}/pdf`).set('Cookie', await cookie()))).body as Buffer);
    expect(t).not.toMatch(/FEE QUOTATION|Student/);
    for (const x of ['NEXZWARE', 'QUOTATION', 'Customer', 'Total amount', 'Rs. 59,000.00', '20/03/2027']) expect(t).toContain(x);
  });
  it('heads Excel exports with the company details, and leaves CSV plain', async () => {
    const xl = await binary(w.http().get('/api/v1/data/export/followUps?format=xlsx').set('Cookie', await cookie()));
    expect(xl.status).toBe(200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(xl.body as ArrayBuffer); const ws = wb.worksheets[0]!;
    expect(ws.getCell('A1').value).toBe('NEXZWARE'); expect(String(ws.getCell('A3').value)).toContain('Aminjikarai'); expect(String(ws.getCell('A4').value)).toContain('hello@nexzware.com');
    expect(ws.getRow(7).getCell(1).value).toBe('Follow-up ID');
    const csv = await w.http().get('/api/v1/data/export/followUps?format=csv').set('Cookie', await cookie());
    expect(csv.text.replace(/^\uFEFF/, '').startsWith('Follow-up ID,Enquiry ID,Customer')).toBe(true);
  });
});

describe('formats', () => {
  it('writes dates as DD/MM/YYYY in India time and money in rupees', () => {
    expect(formatDay(new Date('2027-01-04T20:00:00Z'))).toBe('05/01/2027');
    expect(formatMoney(123456.5, 'INR', true)).toBe('Rs. 1,23,456.50'); expect(formatMoney(10, 'INR')).toBe('₹10.00'); expect(formatMoney(10, 'USD', true)).toMatch(/^USD\s?10\.00$/);
  });
});
