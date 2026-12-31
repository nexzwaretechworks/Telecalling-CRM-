'use client';
import { Badge, Button, Checkbox, cn, Dialog, Input, Skeleton } from '@nexzware/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Archive, Bold, CalendarPlus, Check, CheckSquare, Eye, Highlighter, History, List, ListOrdered, Loader2, Paperclip, PenLine, Pin, PinOff, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { api, ApiError, useAct, useGet, useMe } from '@/lib/api';
import { fmtDateTime, fmtTime } from '@/lib/format';
import { useQuick } from '@/lib/quick';
import type { NoteDetail, NoteRevision } from '@/lib/types';
import { FollowUpDialog } from './follow-up-ui';
import { LeadPicker } from './lead-ui';

/**
 * The notepad keeps a small, safe text format: **bold**, ==highlight==, "- " bullets, "1. " numbers and "- [ ] " checklists.
 * It is shown with React elements only, never as HTML, so a note can never run code.
 */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|==[^=]+==)/g).filter(Boolean).map((p, i) => p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p.startsWith('==') && p.endsWith('==') ? <mark key={i} className="rounded bg-[#fef08a] px-0.5 text-ink">{p.slice(2, -2)}</mark> : <Fragment key={i}>{p}</Fragment>);
}
export function NoteView({ body, onToggle, className }: { body: string; onToggle?: (line: number) => void; className?: string }) {
  const lines = body.split('\n'), out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!, check = l.match(/^\s*[-*] \[( |x)\] (.*)$/i), bullet = l.match(/^\s*[-*] (.*)$/), num = l.match(/^\s*(\d+)\. (.*)$/);
    if (check) { const at = i; out.push(<label key={i} className="flex items-start gap-2 py-0.5"><input type="checkbox" className="mt-1 size-4 accent-brand" checked={check[1]!.toLowerCase() === 'x'} disabled={!onToggle} onChange={() => onToggle?.(at)} /><span className={cn(check[1]!.toLowerCase() === 'x' && 'text-muted line-through')}>{inline(check[2]!)}</span></label>); }
    else if (bullet) out.push(<div key={i} className="flex gap-2 py-0.5"><span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink" />{<span>{inline(bullet[1]!)}</span>}</div>);
    else if (num) out.push(<div key={i} className="flex gap-2 py-0.5"><span className="tnum w-5 shrink-0 text-right text-muted">{num[1]}.</span><span>{inline(num[2]!)}</span></div>);
    else out.push(l.trim() ? <p key={i} className="py-0.5">{inline(l)}</p> : <div key={i} className="h-3" />);
  }
  return <div className={cn('text-sm leading-relaxed break-words', className)}>{out}</div>;
}
export const plain = (body: string) => body.replace(/\*\*|==/g, '').replace(/^\s*[-*] \[[ x]\] |^\s*[-*] |^\s*\d+\. /gim, '').trim();

type Status = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
/** A note with autosave. Without an id it creates the note on the first save and reports the new id. */
export function NoteEditor({ noteId, leadId, leadName, onCreated, autoFocus }: { noteId?: string; leadId?: string; leadName?: string; onCreated?: (id: string) => void; autoFocus?: boolean }) {
  const qc = useQueryClient(), quick = useQuick();
  const [id, setId] = useState(noteId), { data: note } = useGet<NoteDetail>(id ? `notes/${id}` : null, { staleTime: Infinity, refetchOnWindowFocus: false });
  const [title, setTitle] = useState(''), [body, setBody] = useState(''), [status, setStatus] = useState<Status>('idle'), [savedAt, setSavedAt] = useState<string | null>(null), [preview, setPreview] = useState(false);
  const [link, setLink] = useState<{ id: string; name: string } | null>(leadId ? { id: leadId, name: leadName ?? 'Enquiry' } : null), [shared, setShared] = useState(false);
  const [follow, setFollow] = useState(false), [history, setHistory] = useState(false);
  const version = useRef<number | undefined>(undefined), loaded = useRef<string | undefined>(undefined), area = useRef<HTMLTextAreaElement>(null), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), saving = useRef(false), again = useRef(false);
  const { data: me } = useMe(), readOnly = !!note && note.ownerId !== me?.user.id;
  useEffect(() => {
    if (note && loaded.current !== `${note.id}:${note.version}` && status !== 'dirty' && status !== 'saving') {
      loaded.current = `${note.id}:${note.version}`; version.current = note.version; setTitle(note.title); setBody(note.body); setShared(!note.isPrivate);
      setLink(note.lead ? { id: note.lead.id, name: `${note.lead.name} (${note.lead.code})` } : null); setSavedAt(note.updatedAt);
    }
  }, [note, status]);
  const refresh = useCallback(() => { for (const k of ['notes', 'students', 'leads']) void qc.invalidateQueries({ queryKey: [k] }); }, [qc]);
  const latest = useRef({ title, body, link, shared }); latest.current = { title, body, link, shared };
  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (saving.current) { again.current = true; return; }
    const v = latest.current;
    if (!id && !v.title.trim() && !v.body.trim()) { setStatus('idle'); return; }
    saving.current = true; setStatus('saving');
    try {
      const payload = { title: v.title, body: v.body, leadId: v.link?.id ?? null, isPrivate: !v.shared, version: version.current };
      const n = id ? await api<NoteDetail>(`notes/${id}`, { method: 'PATCH', body: payload }) : await api<NoteDetail>('notes', { body: payload });
      version.current = n.version; loaded.current = `${n.id}:${n.version}`;
      if (!id) { setId(n.id); onCreated?.(n.id); }
      qc.setQueryData(['notes', `notes/${n.id}`], (old: NoteDetail | undefined) => (old ? { ...old, ...n } : old));
      setSavedAt(new Date().toISOString()); setStatus(again.current ? 'dirty' : 'saved'); refresh();
    } catch (e) { setStatus('error'); toast.error((e as ApiError).message); }
    finally { saving.current = false; if (again.current) { again.current = false; void flush(); } }
  }, [id, onCreated, qc, refresh]);
  const change = (p: { title?: string; body?: string; link?: { id: string; name: string } | null; shared?: boolean }) => {
    if (p.title !== undefined) setTitle(p.title); if (p.body !== undefined) setBody(p.body); if (p.link !== undefined) setLink(p.link); if (p.shared !== undefined) setShared(p.shared);
    setStatus('dirty'); clearTimeout(timer.current); timer.current = setTimeout(() => void flush(), 900);
  };
  // Leaving with unsaved text asks first; closing the drawer saves straight away.
  useEffect(() => { const warn = (e: BeforeUnloadEvent) => { if (status === 'dirty' || status === 'saving' || status === 'error') { e.preventDefault(); } }; addEventListener('beforeunload', warn); return () => removeEventListener('beforeunload', warn); }, [status]);
  useEffect(() => () => { if (timer.current) { clearTimeout(timer.current); void flush(); } }, [flush]);

  const wrap = (mark: string) => { const t = area.current; if (!t) return; const [a, b] = [t.selectionStart, t.selectionEnd], sel = body.slice(a, b) || 'text'; const next = body.slice(0, a) + mark + sel + mark + body.slice(b); change({ body: next }); requestAnimationFrame(() => { t.focus(); t.setSelectionRange(a + mark.length, a + mark.length + sel.length); }); };
  const prefix = (kind: 'bullet' | 'number' | 'check') => {
    const t = area.current; if (!t) return; const a = t.selectionStart, start = body.lastIndexOf('\n', a - 1) + 1, endIdx = body.indexOf('\n', t.selectionEnd), end = endIdx < 0 ? body.length : endIdx;
    const lines = body.slice(start, end).split('\n').map((l, i) => { const bare = l.replace(/^\s*([-*] \[[ x]\] |[-*] |\d+\. )/i, ''); return kind === 'bullet' ? `- ${bare}` : kind === 'number' ? `${i + 1}. ${bare}` : `- [ ] ${bare}`; });
    change({ body: body.slice(0, start) + lines.join('\n') + body.slice(end) }); requestAnimationFrame(() => t.focus());
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); wrap('**'); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void flush(); return; }
    if (e.key !== 'Enter') return;
    // Enter continues a list; Enter on an empty item ends it.
    const t = e.currentTarget, a = t.selectionStart, start = body.lastIndexOf('\n', a - 1) + 1, line = body.slice(start, a), m = line.match(/^(\s*)([-*] \[[ x]\] |[-*] |(\d+)\. )(.*)$/i);
    if (!m) return;
    e.preventDefault();
    if (!m[4]!.trim()) { change({ body: body.slice(0, start) + body.slice(a) }); requestAnimationFrame(() => t.setSelectionRange(start, start)); return; }
    const next = m[3] ? `${Number(m[3]) + 1}. ` : /\[/.test(m[2]!) ? '- [ ] ' : '- ', ins = `\n${m[1]}${next}`;
    change({ body: body.slice(0, a) + ins + body.slice(t.selectionEnd) }); requestAnimationFrame(() => t.setSelectionRange(a + ins.length, a + ins.length));
  };
  const toggleLine = (i: number) => { const ls = body.split('\n'); ls[i] = ls[i]!.replace(/\[( |x)\]/i, (x) => (x.toLowerCase() === '[x]' ? '[ ]' : '[x]')); change({ body: ls.join('\n') }); };
  const pin = useAct((p: boolean) => api(`notes/${id}/pin`, { body: { pinned: p } }), { refresh: ['notes'], onOk: () => void qc.invalidateQueries({ queryKey: ['notes'] }) });
  const archive = useAct(() => api(`notes/${id}/archive`, { body: { archived: true } }), { ok: 'Note archived', refresh: ['notes'] });
  const upload = useAct(async (fl: FileList) => { for (const file of [...fl]) { const form = new FormData(); form.append('file', file); await api(`notes/${id}/attachments`, { form }); } }, { ok: 'File attached', onOk: () => void qc.invalidateQueries({ queryKey: ['notes'] }) });
  if (id && !note) return <Skeleton className="h-72" />;
  if (note && readOnly) return <div className="space-y-3"><p className="text-xs text-muted">Written by {note.owner?.name} · {fmtDateTime(note.updatedAt)}. Only the author can edit it.</p>{note.title && <p className="text-base font-semibold">{note.title}</p>}<NoteView body={note.body} /></div>;
  const label = status === 'saving' ? <span className="flex items-center gap-1"><Loader2 className="size-3.5 animate-spin" />Saving…</span> : status === 'dirty' ? 'Unsaved changes' : status === 'error' ? <button type="button" className="text-bad-ink underline" onClick={() => void flush()}>Not saved. Retry</button> : savedAt ? <span className="flex items-center gap-1"><Check className="size-3.5 text-ok" />Saved {fmtTime(savedAt)}</span> : 'Private note';
  const tool = (icon: ReactNode, name: string, fn: () => void) => <Button variant="ghost" size="icon-sm" aria-label={name} title={name} disabled={preview} onMouseDown={(e) => e.preventDefault()} onClick={fn}>{icon}</Button>;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span role="status" aria-live="polite" className="mr-auto">{label}</span>
        {note && <span>{note.owner?.name} · created {fmtDateTime(note.createdAt)}</span>}
      </div>
      <Input aria-label="Note title" value={title} onChange={(e) => change({ title: e.target.value })} placeholder="Title (optional)" className="h-11 text-base font-semibold" autoFocus={autoFocus && !id} />
      <div className="flex flex-wrap items-center gap-0.5 rounded-lg border bg-subtle p-1">
        {tool(<Bold className="size-4" />, 'Bold (Ctrl+B)', () => wrap('**'))}{tool(<Highlighter className="size-4" />, 'Highlight', () => wrap('=='))}{tool(<List className="size-4" />, 'Bullet list', () => prefix('bullet'))}{tool(<ListOrdered className="size-4" />, 'Numbered list', () => prefix('number'))}{tool(<CheckSquare className="size-4" />, 'Checklist', () => prefix('check'))}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setPreview(!preview)}>{preview ? <><PenLine className="size-4" />Edit</> : <><Eye className="size-4" />Preview</>}</Button>
      </div>
      {preview ? <div className="min-h-48 flex-1 overflow-y-auto rounded-lg border px-3 py-2"><NoteView body={body} onToggle={toggleLine} /></div>
        : <textarea ref={area} aria-label="Note" value={body} onChange={(e) => change({ body: e.target.value })} onKeyDown={onKey} onBlur={() => status === 'dirty' && void flush()} autoFocus={autoFocus && !!id} placeholder={'Type while you talk to the customer…\n- Bullet\n1. Numbered\n- [ ] Checklist'} className="min-h-48 w-full flex-1 resize-none rounded-lg border border-line-strong bg-card px-3 py-2 text-sm leading-relaxed outline-none focus:border-brand" />}
      <div className="space-y-2 rounded-lg border p-3">
        <p className="text-[13px] font-medium">Linked enquiry</p>
        <LeadPicker value={link} onChange={(l) => change({ link: l ? { id: l.id, name: l.name } : null, shared: l ? shared : false })} />
        {link ? <Checkbox label="Share with the team who can see this enquiry" checked={shared} onChange={(e) => change({ shared: e.target.checked })} /> : <p className="text-xs text-muted">Standalone notes are private to you. Notes are never sent to customers.</p>}
      </div>
      {id && note && <>
        {note.attachments.length > 0 && <ul className="space-y-1 text-sm">{note.attachments.map((a) => <li key={a.id}><a className="text-brand-ink underline" href={`/api/v1/attachments/${a.id}?inline=1`} target="_blank" rel="noreferrer">{a.name}</a></li>)}</ul>}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => pin.mutate(!note.pinned)}>{note.pinned ? <><PinOff className="size-4" />Unpin</> : <><Pin className="size-4" />Pin</>}</Button>
          <Button variant="outline" size="sm" disabled={!link} title={link ? undefined : 'Link an enquiry first'} onClick={() => setFollow(true)}><CalendarPlus className="size-4" />Add follow-up</Button>
          <Button variant="outline" size="sm" onClick={() => { void flush(); quick.closeNote(); quick.openEnquiry({ name: title.trim(), remarks: plain(body).slice(0, 1900), noteId: id }); }}><UserPlus className="size-4" />Convert to enquiry</Button>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium hover:bg-subtle"><Paperclip className="size-4" />Attach<input type="file" multiple className="sr-only" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" onChange={(e) => { if (e.target.files?.length) upload.mutate(e.target.files); e.target.value = ''; }} /></label>
          <Button variant="ghost" size="sm" onClick={() => setHistory(true)}><History className="size-4" />History{note._count.revisions > 0 && <Badge className="ml-1 h-5">{note._count.revisions}</Badge>}</Button>
          <Button variant="ghost" size="sm" className="text-bad-ink" onClick={() => { if (confirm('Archive this note? You can find archived notes later.')) archive.mutate(); }}><Archive className="size-4" />Archive</Button>
        </div>
        {link && <p className="text-xs text-muted">Linked to <Link className="text-brand-ink underline" href={`/leads/${link.id}`}>{link.name}</Link></p>}
      </>}
      <FollowUpDialog open={follow} onOpenChange={setFollow} leadId={link?.id} leadName={link?.name} />
      {id && <Revisions open={history} onOpenChange={setHistory} id={id} onRestored={(n) => { version.current = n.version; loaded.current = undefined; setStatus('idle'); void qc.invalidateQueries({ queryKey: ['notes'] }); }} />}
    </div>
  );
}

function Revisions({ open, onOpenChange, id, onRestored }: { open: boolean; onOpenChange: (o: boolean) => void; id: string; onRestored: (n: NoteDetail) => void }) {
  const { data } = useGet<NoteRevision[]>(open ? `notes/${id}/revisions` : null), [pick, setPick] = useState<NoteRevision | null>(null);
  const restore = useAct((revisionId: string) => api<NoteDetail>(`notes/${id}/restore`, { body: { revisionId } }), { ok: 'Earlier version restored', onOk: (n) => { onRestored(n); onOpenChange(false); } });
  return (
    <Dialog wide open={open} onOpenChange={onOpenChange} title="Note history" description="Earlier versions are kept for every save session. Restoring keeps the current text as a version too.">
      {!data ? <Skeleton className="h-40" /> : !data.length ? <p className="py-6 text-center text-sm text-muted">No earlier versions yet.</p> : <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <ul className="space-y-1">{data.map((r) => <li key={r.id}><button type="button" onClick={() => setPick(r)} className={cn('w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle', pick?.id === r.id && 'bg-brand-soft')}><span className="block font-medium">{fmtDateTime(r.createdAt)}</span><span className="text-xs text-muted">{r.editedBy?.name ?? 'Unknown'}</span></button></li>)}</ul>
        <div className="min-h-40 rounded-lg border p-3">{pick ? <><p className="mb-2 font-semibold">{pick.title || 'Untitled'}</p><NoteView body={pick.body} /><Button className="mt-4" size="sm" loading={restore.isPending} onClick={() => restore.mutate(pick.id)}>Restore this version</Button></> : <p className="text-sm text-muted">Choose a version to see it.</p>}</div>
      </div>}
    </Dialog>
  );
}
