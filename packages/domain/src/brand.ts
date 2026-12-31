import { mergeSettings } from './settings';
import { COMPANY, formatDay, formatMoney } from '@nexzware/shared';
import { BRAND_ASSETS, type BrandAsset, type OrgSettings } from '@nexzware/validation';
import { audit, invalid, need, notFound, type Ctx, type Deps } from './core';

/** Everything a page, a document or an export needs to show the company. One place, so a change in Settings reaches all of them. */
export interface Brand {
  name: string; productName: string; tagline: string; website: string; phone: string; telegram: string; email: string; address: string; location: string; gstin: string;
  primaryColor: string; accentColor: string; pdfHeader: string; pdfFooter: string; signatoryName: string; signatoryTitle: string; supportHours: string;
  timezone: string; currency: string; dateFormat: 'DD/MM/YYYY'; assets: Partial<Record<BrandAsset, string>>;
}
interface OrgRow { id: string; name: string; website: string | null; phone: string | null; email: string | null; address: string | null; timezone: string; currency: string }
export function brandFrom(o: OrgRow, s: OrgSettings): Brand {
  const b = s.branding;
  return {
    name: o.name, productName: b.productName, tagline: b.tagline, website: o.website ?? '', phone: o.phone ?? '', telegram: b.telegram, email: o.email ?? '', address: o.address ?? '', location: b.location, gstin: s.documents.gstin,
    primaryColor: b.primaryColor, accentColor: b.accentColor, pdfHeader: b.pdfHeader, pdfFooter: b.pdfFooter, signatoryName: b.signatoryName, signatoryTitle: b.signatoryTitle, supportHours: b.supportHours,
    timezone: o.timezone, currency: o.currency, dateFormat: 'DD/MM/YYYY', assets: b.assets,
  };
}
export async function brand(ctx: Ctx) { return brandFrom(await ctx.deps.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } }), ctx.settings); }

/** The single organization of this installation, for pages shown before sign-in. Only details meant for the public. */
export async function publicBrand(deps: Deps) {
  const o = await deps.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } });
  if (!o) return { name: COMPANY.name, productName: COMPANY.productName, tagline: COMPANY.tagline, website: COMPANY.website, phone: COMPANY.phone, telegram: COMPANY.telegram, email: COMPANY.email, address: COMPANY.address, location: COMPANY.location, supportHours: '', primaryColor: COMPANY.primaryColor, accentColor: COMPANY.accentColor, logo: null, favicon: null };
  const b = brandFrom(o, mergeSettings(o.settings, deps.env));
  return { name: b.name, productName: b.productName, tagline: b.tagline, website: b.website, phone: b.phone, telegram: b.telegram, email: b.email, address: b.address, location: b.location, supportHours: b.supportHours, primaryColor: b.primaryColor, accentColor: b.accentColor, logo: b.assets.logo ?? null, favicon: b.assets.favicon ?? null };
}

// ---- images ---------------------------------------------------------------
const PUBLIC_ASSETS: BrandAsset[] = ['logo', 'favicon'];
const key = (orgId: string, kind: BrandAsset) => `${orgId}/branding/${kind}`;
const sniff = (b: Buffer) => (b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : null);
const isAsset = (k: string): k is BrandAsset => (BRAND_ASSETS as readonly string[]).includes(k);

async function setStamp(ctx: Ctx, kind: BrandAsset, stamp: string | null) {
  const o = await ctx.deps.prisma.organization.findUniqueOrThrow({ where: { id: ctx.orgId } }), s = mergeSettings(o.settings, ctx.deps.env);
  const assets = { ...s.branding.assets }; if (stamp) assets[kind] = stamp; else delete assets[kind];
  await ctx.deps.prisma.organization.update({ where: { id: ctx.orgId }, data: { settings: { ...s, branding: { ...s.branding, assets } } as object } });
}
/** PNG or JPG only, checked by content. SVG is refused because it can carry scripts. */
export async function uploadAsset(ctx: Ctx, kind: string, data: Buffer) {
  need(ctx, 'settings.manage');
  if (!isAsset(kind)) throw notFound('Image');
  const mime = sniff(data);
  if (!mime) throw invalid('Upload a PNG or JPG image.', 'file');
  if (data.length > (kind === 'favicon' ? 256 : 1024) * 1024) throw invalid(kind === 'favicon' ? 'Use an icon under 256 KB.' : 'Use an image under 1 MB.', 'file');
  await ctx.deps.storage.put(key(ctx.orgId, kind), data, mime);
  const stamp = ctx.now.getTime().toString(36);
  await setStamp(ctx, kind, stamp);
  await audit(ctx, 'branding.asset_uploaded', 'Organization', ctx.orgId, undefined, { kind, size: data.length });
  return { kind, stamp };
}
export async function removeAsset(ctx: Ctx, kind: string) {
  need(ctx, 'settings.manage');
  if (!isAsset(kind)) throw notFound('Image');
  await ctx.deps.storage.remove(key(ctx.orgId, kind));
  await setStamp(ctx, kind, null);
  await audit(ctx, 'branding.asset_removed', 'Organization', ctx.orgId, undefined, { kind });
}
/** Logo and favicon are public. Signature and seal only reach documents and the people who manage settings. */
export async function readAsset(deps: Deps, kind: string, ctx?: Ctx): Promise<{ data: Buffer; mime: string } | null> {
  if (!isAsset(kind)) throw notFound('Image');
  if (!PUBLIC_ASSETS.includes(kind) && !ctx) throw notFound('Image');
  if (ctx && !PUBLIC_ASSETS.includes(kind)) need(ctx, 'settings.manage');
  const orgId = ctx?.orgId ?? (await deps.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } }))?.id;
  if (!orgId) return null;
  try { const data = await deps.storage.get(key(orgId, kind)); return { data, mime: sniff(data) ?? 'application/octet-stream' }; } catch { return null; }
}
async function images(ctx: Ctx, b: Brand) {
  const one = async (k: BrandAsset) => (b.assets[k] ? ctx.deps.storage.get(key(ctx.orgId, k)).catch(() => null) : null);
  const [logo, signature, seal] = await Promise.all([one('logo'), one('signature'), one('seal')]);
  return { logo, signature, seal };
}

// ---- documents ------------------------------------------------------------
/** Base PDF fonts cover Latin-1 and common punctuation. Anything else would print as garbage. */
export const pdfText = (v: unknown) => String(v ?? '').replace(/₹/g, 'Rs. ').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\n]/g, '?');
export interface DocBrand { b: Brand; img: Awaited<ReturnType<typeof images>>; day: (d: Date | string | null | undefined) => string; money: (v: unknown) => string }
export async function docBrand(ctx: Ctx): Promise<DocBrand> {
  const b = await brand(ctx);
  return { b, img: await images(ctx, b), day: (d) => formatDay(d, b.timezone), money: (v) => formatMoney(v as number, b.currency, true) };
}
/** "Phone / Telegram — …" when both are the same number, as on the company letterhead. */
export function contactLines(b: Brand) {
  const out: string[] = [];
  if (b.phone && b.phone === b.telegram) out.push(`Phone / Telegram — ${b.phone}`);
  else { if (b.phone) out.push(`Phone — ${b.phone}`); if (b.telegram) out.push(`Telegram — ${b.telegram}`); }
  if (b.email) out.push(`Email — ${b.email}`);
  if (b.website) out.push(`Website — ${b.website}`);
  return out;
}
/** Letterhead at the top of the first page. Returns where the content starts. */
export function pdfHeader(doc: PDFKit.PDFDocument, d: DocBrand, left = 48): number {
  const { b } = d, W = doc.page.width - left * 2, top = 40;
  let x = left;
  if (d.img.logo) { try { doc.image(d.img.logo, left, top, { fit: [64, 64] }); x = left + 76; } catch { /* unreadable image: letterhead without it */ } }
  const w = W - (x - left);
  doc.fillColor(b.primaryColor).font('Helvetica-Bold').fontSize(20).text(pdfText(b.name.toUpperCase()), x, top, { width: w, characterSpacing: 1.5 });
  if (b.tagline || b.productName) doc.fillColor(b.accentColor).font('Helvetica-Bold').fontSize(9.5).text(pdfText(b.tagline || b.productName), x, doc.y + 1, { width: w });
  doc.fillColor('#475467').font('Helvetica').fontSize(8.5);
  const lines = [b.address, ...contactLines(b), b.gstin && `GSTIN — ${b.gstin}`, b.pdfHeader].filter(Boolean);
  doc.text(pdfText(lines.join('\n')), x, doc.y + 3, { width: w, lineGap: 1 });
  const y = Math.max(doc.y, top + 64) + 8;
  doc.moveTo(left, y).lineTo(left + W, y).lineWidth(1.5).strokeColor(b.primaryColor).stroke();
  return y + 14;
}
/** Footer and page numbers on every page. Needs a document made with bufferPages: true, called just before end(). */
export function pdfFooter(doc: PDFKit.PDFDocument, d: DocBrand, left = 48) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const W = doc.page.width - left * 2, y = doc.page.height - 34, keep = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.moveTo(left, y - 6).lineTo(left + W, y - 6).lineWidth(0.5).strokeColor('#D0D5DD').stroke();
    doc.fillColor('#667085').font('Helvetica').fontSize(7.5).text(pdfText(d.b.pdfFooter || `${d.b.name} · ${d.b.website}`), left, y, { width: W - 70, lineBreak: false });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left + W - 70, y, { width: 70, align: 'right', lineBreak: false });
    doc.page.margins.bottom = keep;
  }
}
/** Signature and seal block for letters and quotations. */
export function pdfSignature(doc: PDFKit.PDFDocument, d: DocBrand, y: number, left = 48) {
  const W = doc.page.width - left * 2, x = left + W - 200;
  if (d.img.seal) { try { doc.image(d.img.seal, x - 110, y, { fit: [90, 90] }); } catch { /* skip */ } }
  if (d.img.signature) { try { doc.image(d.img.signature, x + 20, y + 6, { fit: [160, 54] }); } catch { /* skip */ } }
  const ly = y + 64;
  doc.moveTo(x, ly).lineTo(x + 200, ly).lineWidth(0.5).strokeColor('#98A2B3').stroke();
  doc.fillColor('#101828').font('Helvetica-Bold').fontSize(9.5).text(pdfText(d.b.signatoryName || 'Authorised signatory'), x, ly + 5, { width: 200, align: 'center' });
  doc.fillColor('#667085').font('Helvetica').fontSize(8.5).text(pdfText([d.b.signatoryTitle, `For ${d.b.name}`].filter(Boolean).join('\n')), x, doc.y + 1, { width: 200, align: 'center' });
  return doc.y + 10;
}
