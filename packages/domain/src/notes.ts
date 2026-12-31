import type { Prisma } from '@nexzware/database';
import type { noteQuery, noteSave, noteToEnquiry } from '@nexzware/validation';
import type { z } from 'zod';
import { activity, conflict, inTx, leadScope, need, notFound, page, paging, userLite, type Ctx } from './core';
import * as leads from './leads';

/**
 * Counsellor notepad. A note belongs to its author. A standalone note is private. A note linked to an enquiry can be
 * shared with everyone who may see that enquiry. Notes are internal: nothing here is ever sent to a student.
 */
const include = { owner: userLite, lead: { select: { id: true, code: true, name: true } }, student: { select: { id: true, code: true, name: true } }, _count: { select: { attachments: true, revisions: true } } } satisfies Prisma.NoteInclude;
/** Autosaves within this window update the same revision instead of adding one per keystroke pause. */
const REVISION_GAP_MS = 10 * 60_000;
const KEEP_REVISIONS = 50;

export function visibleWhere(ctx: Ctx): Prisma.NoteWhereInput {
  return { OR: [{ ownerId: ctx.user.id! }, { isPrivate: false, lead: leadScope(ctx) }] };
}
export async function getNote(ctx: Ctx, id: string, edit = false) {
  const n = await ctx.db.note.findFirst({ where: { AND: [{ id }, visibleWhere(ctx)] } });
  if (!n) throw notFound('Note');
  if (edit && n.ownerId !== ctx.user.id) throw conflict('Only the author can edit this note. Add your own note instead.');
  return n;
}
export async function list(ctx: Ctx, q: z.output<typeof noteQuery>) {
  const and: Prisma.NoteWhereInput[] = [{ archivedAt: null }, q.scope === 'mine' && !q.leadId && !q.studentId ? { ownerId: ctx.user.id! } : visibleWhere(ctx)];
  if (q.leadId) and.push({ leadId: q.leadId });
  if (q.studentId) and.push({ studentId: q.studentId });
  if (q.pinned !== undefined) and.push({ pinned: q.pinned });
  if (q.search) and.push({ OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { body: { contains: q.search, mode: 'insensitive' } }] });
  const where = { AND: and };
  const [items, total] = await Promise.all([ctx.db.note.findMany({ where, include, orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }], ...paging(q) }), ctx.db.note.count({ where })]);
  return page(items, total, q);
}
export async function detail(ctx: Ctx, id: string) {
  const n = await getNote(ctx, id);
  return ctx.db.note.findFirstOrThrow({ where: { id: n.id }, include: { ...include, attachments: { where: { replacedAt: null }, include: { uploadedBy: userLite }, orderBy: { createdAt: 'desc' } } } });
}
async function link(c: Ctx, leadId: string | null | undefined) {
  if (!leadId) return { leadId: null, studentId: null };
  need(c, 'leads.view');
  const l = await leads.getLead(c, leadId);
  return { leadId: l.id, studentId: l.studentId };
}
export async function create(ctx: Ctx, input: z.output<typeof noteSave>) {
  return inTx(ctx, async (c) => {
    const ref = await link(c, input.leadId);
    const n = await c.db.note.create({ data: { organizationId: c.orgId, ownerId: c.user.id!, title: input.title, body: input.body, pinned: input.pinned ?? false, isPrivate: ref.leadId ? (input.isPrivate ?? false) : true, ...ref, createdAt: c.now } });
    if (ref.leadId && !n.isPrivate) await activity(c, ref.leadId, 'NOTE', 'Note added', summary(n));
    return c.db.note.findFirstOrThrow({ where: { id: n.id }, include });
  });
}
/** Saves with an optimistic version check, so two open tabs cannot overwrite each other. */
export async function save(ctx: Ctx, id: string, input: z.output<typeof noteSave>) {
  return inTx(ctx, async (c) => {
    const n = await getNote(c, id, true);
    if (input.version !== undefined && input.version !== n.version) throw conflict('This note was changed in another window. Reload it to see the latest text.');
    const ref = input.leadId === undefined ? { leadId: n.leadId, studentId: n.studentId } : await link(c, input.leadId);
    const contentChanged = input.title !== n.title || input.body !== n.body;
    if (contentChanged && (n.title || n.body)) {
      const last = await c.db.noteRevision.findFirst({ where: { noteId: n.id }, orderBy: { createdAt: 'desc' } });
      if (!last || c.now.getTime() - last.createdAt.getTime() > REVISION_GAP_MS) {
        await c.db.noteRevision.create({ data: { organizationId: c.orgId, noteId: n.id, version: n.version, title: n.title, body: n.body, editedById: c.user.id, createdAt: c.now } });
        const old = await c.db.noteRevision.findMany({ where: { noteId: n.id }, orderBy: { createdAt: 'desc' }, skip: KEEP_REVISIONS, select: { id: true } });
        if (old.length) await c.db.noteRevision.deleteMany({ where: { id: { in: old.map((r) => r.id) } } });
      }
    }
    const isPrivate = ref.leadId ? (input.isPrivate ?? n.isPrivate) : true;
    const { count } = await c.db.note.updateMany({ where: { id: n.id, version: n.version }, data: { title: input.title, body: input.body, pinned: input.pinned ?? n.pinned, isPrivate, ...ref, version: { increment: 1 } } });
    if (!count) throw conflict('This note was changed in another window. Reload it to see the latest text.');
    if (ref.leadId && ref.leadId !== n.leadId && !isPrivate) await activity(c, ref.leadId, 'NOTE', 'Note linked', summary({ title: input.title, body: input.body }));
    return c.db.note.findFirstOrThrow({ where: { id: n.id }, include });
  });
}
export async function pin(ctx: Ctx, id: string, pinned: boolean) {
  const n = await getNote(ctx, id, true);
  await ctx.db.note.update({ where: { id: n.id }, data: { pinned } });
  return { pinned };
}
export async function setArchived(ctx: Ctx, id: string, archived: boolean) {
  const n = await getNote(ctx, id, true);
  await ctx.db.note.update({ where: { id: n.id }, data: { archivedAt: archived ? ctx.now : null } });
  return { archived };
}
export async function revisions(ctx: Ctx, id: string) {
  const n = await getNote(ctx, id);
  return ctx.db.noteRevision.findMany({ where: { noteId: n.id }, include: { editedBy: userLite }, orderBy: { createdAt: 'desc' } });
}
/** Puts an earlier text back. The current text becomes a revision first, so a restore can be undone. */
export async function restore(ctx: Ctx, id: string, revisionId: string) {
  const n = await getNote(ctx, id, true);
  const r = await ctx.db.noteRevision.findFirst({ where: { id: revisionId, noteId: n.id } });
  if (!r) throw notFound('Revision');
  return inTx(ctx, async (c) => {
    await c.db.noteRevision.create({ data: { organizationId: c.orgId, noteId: n.id, version: n.version, title: n.title, body: n.body, editedById: c.user.id, createdAt: c.now } });
    await c.db.note.update({ where: { id: n.id }, data: { title: r.title, body: r.body, version: { increment: 1 } } });
    return c.db.note.findFirstOrThrow({ where: { id: n.id }, include });
  });
}
/** Creates an enquiry from a call jotted down in the notepad, then links the note to it. */
export async function toEnquiry(ctx: Ctx, id: string, input: z.output<typeof noteToEnquiry>) {
  const n = await getNote(ctx, id, true);
  const lead = await leads.create(ctx, { name: input.name, phone: input.phone, serviceId: input.serviceId ?? undefined, remarks: summary(n) || undefined, followUpAt: input.followUpAt, priority: 'NORMAL' });
  await ctx.db.note.update({ where: { id: n.id }, data: { leadId: lead.id, studentId: lead.studentId } });
  return { lead, noteId: n.id };
}
/** Links a note to an enquiry, for example after Quick Add Enquiry was opened from the note. */
export async function linkTo(ctx: Ctx, id: string, leadId: string) {
  const n = await getNote(ctx, id, true), ref = await link(ctx, leadId);
  await ctx.db.note.update({ where: { id: n.id }, data: ref });
  return { ok: true };
}
export function summary(n: { title: string; body: string }) {
  const text = n.body.replace(/\*\*|==|^\s*[-*] \[[ x]\] |^\s*[-*] |^\s*\d+\. /gm, '').trim();
  return [n.title, text].filter(Boolean).join(': ').slice(0, 400);
}
