import { randomUUID } from 'node:crypto';
import { Socket } from 'node:net';
import { DOC_CATEGORIES } from '@nexzware/shared';
import { activity, audit, conflict, invalid, need, notFound, userLite, type Ctx } from './core';
import { getLead } from './leads';
import { getNote } from './notes';

type Category = (typeof DOC_CATEGORIES)[number];
/** Type is decided by the file's first bytes, never by the name or the browser's claim. */
const TYPES: { ext: RegExp; mime: string; ok: (b: Buffer) => boolean }[] = [
  { ext: /\.pdf$/i, mime: 'application/pdf', ok: (b) => b.subarray(0, 5).toString() === '%PDF-' }, { ext: /\.png$/i, mime: 'image/png', ok: (b) => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])) },
  { ext: /\.jpe?g$/i, mime: 'image/jpeg', ok: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff }, { ext: /\.xlsx$/i, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ok: (b) => b.subarray(0, 2).toString() === 'PK' },
  { ext: /\.docx$/i, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ok: (b) => b.subarray(0, 2).toString() === 'PK' }, { ext: /\.(txt|csv)$/i, mime: 'text/plain', ok: (b) => !b.subarray(0, 4000).includes(0) },
];
export const MAX_UPLOAD_MB = 50;
const cleanName = (name: string) => name.replace(/[^\w.\- ()]/g, '_').slice(0, 150);

/** Streams the file to clamd (INSTREAM). Returns null when clean, or the signature name. */
export function clamScan(host: string, port: number, data: Buffer, timeoutMs = 30_000): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const s = new Socket(); let out = '';
    s.setTimeout(timeoutMs, () => { s.destroy(); reject(new Error('Virus scanner timed out')); });
    s.on('error', reject);
    s.on('data', (d) => { out += d.toString(); });
    s.on('end', () => { const r = out.replace(/\0/g, '').trim(); if (/OK$/.test(r)) resolve(null); else if (/FOUND$/.test(r)) resolve(r.replace(/^stream:\s*/, '').replace(/\s*FOUND$/, '')); else reject(new Error(`Virus scanner error: ${r}`)); });
    s.connect(port, host, () => {
      s.write('zINSTREAM\0');
      for (let i = 0; i < data.length; i += 64 * 1024) { const chunk = data.subarray(i, i + 64 * 1024), len = Buffer.alloc(4); len.writeUInt32BE(chunk.length); s.write(len); s.write(chunk); }
      s.end(Buffer.alloc(4));
    });
  });
}
/** Checks type, size and, when scanning is on, viruses. An infected file is kept in quarantine for the admin, never attached. */
async function check(ctx: Ctx, name: string, data: Buffer) {
  const t = TYPES.find((x) => x.ext.test(name));
  if (!t || !data.length || !t.ok(data)) throw invalid('Upload a PDF, PNG, JPG, Word (.docx), Excel (.xlsx), CSV or text file.', 'file');
  const mb = ctx.settings.enquiry.uploadMb;
  if (data.length > mb * 1024 * 1024) throw invalid(`Files can be at most ${mb} MB.`, 'file');
  let scanStatus = 'SKIPPED';
  if (ctx.settings.enquiry.scanUploads) {
    const host = ctx.deps.env.CLAMAV_HOST;
    if (!host) throw conflict('Virus scanning is switched on but no scanner is set up. Ask the administrator to set CLAMAV_HOST.');
    const found = await clamScan(host, ctx.deps.env.CLAMAV_PORT, data).catch(() => { throw conflict('The virus scanner is not responding. Try again in a minute.'); });
    if (found) {
      const key = `${ctx.orgId}/quarantine/${randomUUID()}`;
      await ctx.deps.storage.put(key, data, 'application/octet-stream');
      await audit(ctx, 'file.quarantined', 'Attachment', null, undefined, { name: cleanName(name), signature: found, storageKey: key });
      throw invalid(`This file was blocked by the virus scanner (${found}).`, 'file');
    }
    scanStatus = 'CLEAN';
  }
  return { mime: t.mime, scanStatus };
}
export interface Target { leadId?: string; noteId?: string }
async function access(ctx: Ctx, a: { leadId: string | null; noteId: string | null }, edit: boolean) {
  if (a.leadId) { if (edit) need(ctx, 'leads.edit'); await getLead(ctx, a.leadId); }
  else if (a.noteId) await getNote(ctx, a.noteId, edit);
  else throw notFound('File');
}
export async function attach(ctx: Ctx, target: Target, name: string, data: Buffer, category: Category = 'OTHER') {
  await access(ctx, { leadId: target.leadId ?? null, noteId: target.noteId ?? null }, true);
  const { mime, scanStatus } = await check(ctx, name, data);
  const storageKey = `${ctx.orgId}/${target.leadId ? `leads/${target.leadId}` : `notes/${target.noteId}`}/${randomUUID()}`;
  await ctx.deps.storage.put(storageKey, data, mime);
  const a = await ctx.db.attachment.create({ data: { organizationId: ctx.orgId, leadId: target.leadId ?? null, noteId: target.noteId ?? null, category, name: cleanName(name), mime, size: data.length, storageKey, scanStatus, uploadedById: ctx.user.id } });
  if (a.leadId) await activity(ctx, a.leadId, 'FILE', `File added: ${a.name}`, null, { category });
  return { id: a.id, name: a.name, size: a.size, category: a.category, version: a.version };
}
async function load(ctx: Ctx, id: string, edit = false) {
  const a = await ctx.db.attachment.findFirst({ where: { id } });
  if (!a) throw notFound('File');
  await access(ctx, a, edit);
  return a;
}
/** Current files of an enquiry, with how many earlier versions each has. */
export async function listForLead(ctx: Ctx, leadId: string) {
  await getLead(ctx, leadId);
  return ctx.db.attachment.findMany({ where: { leadId, replacedAt: null }, include: { uploadedBy: userLite }, orderBy: { createdAt: 'desc' } });
}
export async function versions(ctx: Ctx, id: string) {
  let a = await load(ctx, id);
  const chain = [a];
  while (a.previousId) { const p = await ctx.db.attachment.findFirst({ where: { id: a.previousId } }); if (!p) break; chain.push(p); a = p; }
  return chain.map((x) => ({ id: x.id, name: x.name, version: x.version, size: x.size, createdAt: x.createdAt, current: !x.replacedAt }));
}
/** Uploads a new version. The old one stays downloadable from the version list. */
export async function replace(ctx: Ctx, id: string, name: string, data: Buffer) {
  const old = await load(ctx, id, true);
  if (old.replacedAt) throw conflict('Replace the current version of this file.');
  const { mime, scanStatus } = await check(ctx, name, data);
  const storageKey = `${ctx.orgId}/${old.leadId ? `leads/${old.leadId}` : `notes/${old.noteId}`}/${randomUUID()}`;
  await ctx.deps.storage.put(storageKey, data, mime);
  const a = await ctx.db.attachment.create({ data: { organizationId: ctx.orgId, leadId: old.leadId, noteId: old.noteId, category: old.category, name: cleanName(name), mime, size: data.length, storageKey, scanStatus, version: old.version + 1, previousId: old.id, uploadedById: ctx.user.id } });
  await ctx.db.attachment.update({ where: { id: old.id }, data: { replacedAt: ctx.now } });
  if (a.leadId) await activity(ctx, a.leadId, 'FILE', `File replaced: ${a.name} (version ${a.version})`);
  return { id: a.id, name: a.name, size: a.size, category: a.category, version: a.version };
}
export async function update(ctx: Ctx, id: string, input: { name?: string; category?: Category }) {
  const a = await load(ctx, id, true);
  const name = input.name ? cleanName(input.name) : a.name;
  const n = await ctx.db.attachment.update({ where: { id: a.id }, data: { name, category: input.category ?? a.category } });
  if (a.leadId && name !== a.name) await activity(ctx, a.leadId, 'FILE', `File renamed: ${a.name} → ${name}`);
  return { id: n.id, name: n.name, category: n.category };
}
export async function readAttachment(ctx: Ctx, id: string) {
  const a = await load(ctx, id);
  return { ...a, data: await ctx.deps.storage.get(a.storageKey) };
}
/** Removes the file and its earlier versions. */
export async function removeAttachment(ctx: Ctx, id: string) {
  const a = await load(ctx, id, true);
  const chain = await versions(ctx, id);
  await ctx.db.attachment.updateMany({ where: { previousId: { in: chain.map((x) => x.id) } }, data: { previousId: null } });
  for (const v of chain) { const row = await ctx.db.attachment.findFirst({ where: { id: v.id } }); if (!row) continue; await ctx.db.attachment.delete({ where: { id: row.id } }); await ctx.deps.storage.remove(row.storageKey); }
  if (a.leadId) await activity(ctx, a.leadId, 'FILE', `File removed: ${a.name}`);
}
