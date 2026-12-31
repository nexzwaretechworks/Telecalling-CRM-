'use client';
import { Badge, Button, cn, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { CALL_TIMES, CONTACT_METHODS, ENQUIRY_STATUSES, FOLLOW_UP_TYPES, PRIORITIES, PRIORITY_LABELS, type Priority } from '@nexzware/shared';
import { ChevronDown, Maximize2, MessageCircle, Minimize2, Paperclip, Phone, RotateCcw, UserCheck, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, fieldErrors, useCan, useDirectory, useLookups, useMe } from '@/lib/api';
import { dialable, DOC_NAME, fmtDate, fmtDateTime, statusName, toIso, typeName } from '@/lib/format';
import type { EnquiryPrefill } from '@/lib/quick';
import { useQueryClient } from '@tanstack/react-query';
import { QuickWhen } from './quick-when';
import { WhenFields } from './follow-up-ui';

interface Duplicate { id: string | null; code: string; name: string; student: { id: string; code: string; name: string; phone: string }; enquiries: { id: string; code: string; status: string; course: string | null; counsellor: string | null; createdAt: string; nextFollowUpAt?: string | null }[] }
const CUSTOM = '__custom';
const blank = () => ({
  name: '', phone: '', enquiryType: '', serviceId: '', customProduct: '', sourceId: '', remarks: '', day: '', time: '', type: 'CALL',
  email: '', company: '', altPhone: '', address: '', city: '', state: '', pincode: '', budget: '', priority: 'NORMAL', preferredContact: '', preferredCallTime: '',
  assignedToId: '', tags: '', status: 'NEW', custom: {} as Record<string, string>,
});
type Form = ReturnType<typeof blank>;
const REFRESH = ['leads', 'follow-ups', 'calendar', 'home', 'dashboard', 'students', 'notes'];
const NOTES_HINT = 'Enter customer requirements, conversation details, questions, feedback and next actions...';
/** Drafts are kept per employee on this device, so a closed tab or a dropped connection does not lose a half-typed enquiry. */
const draftKey = (userId: string) => `telecalling-crm:enquiry-draft:${userId}`;
const DRAFT_DAYS = 7;
const isDirty = (f: Form) => { const b = blank(); return (Object.keys(b) as (keyof Form)[]).some((k) => (k === 'custom' ? Object.values(f.custom).some(Boolean) : f[k] !== b[k])); };

/**
 * Quick Add Enquiry. Full name and mobile are the only required fields, so an enquiry is saved during the call.
 * A number that is already registered shows the existing customer, and the employee chooses: add another enquiry for them, or open the existing one.
 */
export function QuickEnquiry({ prefill, onClose }: { prefill: EnquiryPrefill; onClose: () => void }) {
  const can = useCan(), { data: me } = useMe(), { data: look } = useLookups(), { data: people } = useDirectory(), router = useRouter(), qc = useQueryClient();
  const userId = me?.user.id ?? '';
  const fromPrefill = !!(prefill.name || prefill.phone || prefill.remarks || prefill.noteId);
  const [f, setF] = useState<Form>(() => ({ ...blank(), name: prefill.name ?? '', phone: prefill.phone ?? '', remarks: prefill.remarks ?? '' }));
  const [more, setMore] = useState(false), [big, setBig] = useState(false), [err, setErr] = useState<Record<string, string>>({}), [dup, setDup] = useState<Duplicate | null>(null);
  const [files, setFiles] = useState<{ file: File; category: string }[]>([]), [busy, setBusy] = useState(false), [restored, setRestored] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null), followRef = useRef<HTMLDivElement>(null), sending = useRef(false), checked = useRef('');
  const enq = me?.enquiry;
  const types = useMemo(() => (enq?.types ?? []).filter((t) => !t.hidden || t.key === f.enquiryType), [enq?.types, f.enquiryType]);
  const sources = useMemo(() => (look?.sources ?? []).filter((s) => !s.hidden || s.id === f.sourceId), [look?.sources, f.sourceId]);
  const fields = useMemo(() => (enq?.customFields ?? []).filter((x) => !x.hidden), [enq?.customFields]);
  const priorityName = (p: string) => enq?.priorityLabels?.[p as Priority] ?? PRIORITY_LABELS[p] ?? p;
  const set = (p: Partial<Form>) => { setF((x) => ({ ...x, ...p })); if (p.phone !== undefined) setDup(null); };
  const dirty = isDirty(f);

  // Draft recovery: restore once on open (unless the drawer was opened with details already filled), then keep the draft up to date.
  useEffect(() => {
    if (!userId || fromPrefill) return;
    try {
      const raw = localStorage.getItem(draftKey(userId)); if (!raw) return;
      const d = JSON.parse(raw) as { at: number; form: Form };
      if (Date.now() - d.at > DRAFT_DAYS * 86_400_000) { localStorage.removeItem(draftKey(userId)); return; }
      if (d.form && isDirty({ ...blank(), ...d.form })) { setF({ ...blank(), ...d.form, custom: d.form.custom ?? {} }); setRestored(fmtDateTime(new Date(d.at).toISOString())); if (Object.values(d.form.custom ?? {}).some(Boolean) || d.form.email || d.form.company) setMore(true); }
    } catch { /* A damaged draft is ignored. */ }
  }, [userId, fromPrefill]);
  useEffect(() => {
    if (!userId) return;
    const t = setTimeout(() => { try { if (dirty) localStorage.setItem(draftKey(userId), JSON.stringify({ at: Date.now(), form: f })); } catch { /* Storage full or blocked: drafts are a convenience. */ } }, 400);
    return () => clearTimeout(t);
  }, [f, dirty, userId]);
  const clearDraft = () => { try { if (userId) localStorage.removeItem(draftKey(userId)); } catch { /* ignore */ } };
  useEffect(() => { nameRef.current?.focus(); }, []);

  // Duplicate check while typing: a full mobile number is looked up once, and the existing customer is shown before saving.
  useEffect(() => {
    const digits = f.phone.replace(/\D/g, '');
    if (digits.length < 10 || checked.current === digits) return;
    const t = setTimeout(() => {
      checked.current = digits;
      api<{ duplicate: Duplicate | null }>(`leads/check-phone?phone=${encodeURIComponent(f.phone)}`).then((r) => setDup(r.duplicate?.student ? r.duplicate : null)).catch(() => undefined);
    }, 350);
    return () => clearTimeout(t);
  }, [f.phone]);

  const close = () => { if (dirty && !confirm('Discard this enquiry? What you typed will be lost.')) return; clearDraft(); onClose(); };

  async function save(mode: 'close' | 'another' | 'follow', studentId?: string) {
    if (sending.current) return; // One submit at a time, even with a double click or Enter held down.
    const e: Record<string, string> = {};
    if (!f.name.trim()) e.name = 'Enter the full name';
    if (!f.phone.trim()) e.phone = 'Enter the mobile number';
    else if (f.phone.replace(/\D/g, '').length < 10) e.phone = 'Enter a 10-digit mobile number';
    if (f.serviceId === CUSTOM && !f.customProduct.trim()) e.customProduct = 'Type the product or service';
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = 'Enter a valid email';
    if (f.pincode.trim() && !/^[A-Za-z0-9 -]{3,10}$/.test(f.pincode.trim())) e.pincode = 'Enter a valid PIN code';
    for (const x of fields) if (x.required && !(f.custom[x.key] ?? '').trim()) e[`customFields.${x.key}`] = `Enter ${x.label}`;
    if (mode === 'follow' && (!f.day || !f.time)) e.followUpAt = 'Pick when to follow up';
    if ((f.day && !f.time) || (!f.day && f.time)) e.followUpAt = 'Pick both the date and the time';
    if (Object.keys(e).length) {
      setErr(e);
      if (Object.keys(e).some((k) => ['email', 'pincode'].includes(k) || k.startsWith('customFields.'))) setMore(true);
      if (e.followUpAt) followRef.current?.scrollIntoView({ block: 'center' });
      return;
    }
    setErr({}); setBusy(true); sending.current = true;
    const opt = (v: string) => v.trim() || undefined;
    const custom = Object.fromEntries(Object.entries(f.custom).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
    const body = {
      name: f.name.trim(), phone: f.phone.trim(), enquiryType: f.enquiryType || undefined,
      serviceId: f.serviceId && f.serviceId !== CUSTOM ? f.serviceId : undefined, customProduct: f.serviceId === CUSTOM ? opt(f.customProduct) : undefined,
      sourceId: f.sourceId || undefined, remarks: opt(f.remarks), followUpAt: f.day && f.time ? toIso(f.day, f.time) : undefined, followUpType: f.type,
      whatsapp: f.phone.trim(), email: opt(f.email), company: opt(f.company), altPhone: opt(f.altPhone), address: opt(f.address), city: opt(f.city), state: opt(f.state), pincode: opt(f.pincode),
      budget: f.budget || undefined, priority: f.priority as Priority, preferredContact: f.preferredContact || undefined, preferredCallTime: f.preferredCallTime || undefined,
      assignedToId: f.assignedToId || undefined, status: f.status, tags: f.tags.split(',').map((t) => t.trim()).filter(Boolean),
      interestLevel: (f.priority === 'HIGH' ? 'HOT' : 'WARM') as 'WARM', customFields: Object.keys(custom).length ? custom : undefined, studentId,
    };
    try {
      const lead = await api<{ id: string; code: string; name: string }>('leads', { body });
      for (const x of files) { const form = new FormData(); form.append('category', x.category); form.append('file', x.file); await api(`leads/${lead.id}/attachments`, { form }).catch((er: ApiError) => toast.error(`${x.file.name}: ${er.message}`)); }
      if (prefill.noteId) await api(`notes/${prefill.noteId}/link`, { body: { leadId: lead.id } }).catch(() => undefined);
      clearDraft();
      for (const k of REFRESH) void qc.invalidateQueries({ queryKey: [k] });
      toast.success(`Enquiry ${lead.code} saved for ${lead.name}`, { action: { label: 'Open', onClick: () => router.push(`/leads/${lead.id}`) } });
      if (mode === 'another') { setF(blank()); setFiles([]); setDup(null); setRestored(null); checked.current = ''; nameRef.current?.focus(); }
      else { onClose(); if (mode === 'follow') router.push(`/leads/${lead.id}?tab=follow-ups`); }
    } catch (er) {
      const x = er as ApiError, d = (x.details as { duplicate?: Duplicate } | undefined)?.duplicate;
      if (x.status === 409 && d?.student) { setDup(d); return; }
      const m = fieldErrors(x); if (Object.keys(m).length) { setErr(m); if (Object.keys(m).some((k) => !['name', 'phone', 'serviceId', 'customProduct', 'remarks', 'followUpAt', 'dueAt', 'enquiryType', 'sourceId'].includes(k))) setMore(true); } else toast.error(x.message);
    } finally { setBusy(false); sending.current = false; }
  }
  const telecallers = people?.filter((p) => p.mine && ['TELECALLER', 'TEAM_LEADER', 'SALES_EXECUTIVE', 'SUPER_ADMIN', 'MANAGEMENT'].includes(p.role)) ?? [];
  const hidden = new Set<string>(enq?.hiddenStatuses ?? []);
  const digits = dialable(f.phone), canDial = f.phone.replace(/\D/g, '').length >= 10;
  const onKey = (e: React.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void save(e.shiftKey ? 'another' : 'close'); } };
  const btn = 'whitespace-nowrap';
  return (
    <Dialog side className="max-w-2xl" open onOpenChange={(o) => !o && close()} title="Quick Add Enquiry"
      description={<>Only full name and mobile are required. <kbd className="rounded border px-1 text-[11px]">Alt+E</kbd> opens this anywhere, <kbd className="rounded border px-1 text-[11px]">Ctrl+Enter</kbd> saves.</>}
      footerClass="grid grid-cols-2 gap-2 sm:flex sm:flex-nowrap sm:items-center sm:justify-end"
      footer={<>
        <Button className={cn(btn, 'order-4 sm:order-1 sm:mr-auto')} variant="ghost" onClick={close}>Cancel</Button>
        <Button className={cn(btn, 'order-2')} variant="outline" loading={busy} onClick={() => void save('another')}>Save &amp; Add Another</Button>
        <Button className={cn(btn, 'order-3')} variant="outline" loading={busy} onClick={() => void save('follow')}>Save &amp; Schedule Follow-up</Button>
        <Button className={cn(btn, 'order-1 col-span-2 sm:order-4 sm:col-span-1 sm:min-w-28')} loading={busy} onClick={() => void save('close')}>Save</Button>
      </>}>
      <form className="space-y-4" onKeyDown={onKey} onSubmit={(e) => { e.preventDefault(); void save('close'); }} noValidate>
        {restored && <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-brand/30 bg-brand-soft px-3 py-2 text-[13px] text-brand-ink"><RotateCcw className="size-4" />Draft from {restored} restored.<button type="button" className="ml-auto font-medium underline" onClick={() => { setF(blank()); setRestored(null); clearDraft(); nameRef.current?.focus(); }}>Discard draft</button></div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full Name" required error={err.name}><Input ref={nameRef} value={f.name} autoComplete="off" maxLength={120} onChange={(e) => set({ name: e.target.value })} placeholder="Customer's full name" /></Field>
          <div className="flex min-w-0 items-start gap-1.5">
            <Field label="Mobile Number" required error={err.phone} className="flex-1"><Input value={f.phone} inputMode="tel" autoComplete="off" maxLength={20} onChange={(e) => set({ phone: e.target.value })} placeholder="98400 12345" /></Field>
            {canDial && <span className="mt-[26px] flex gap-1.5"><a href={`tel:+${digits}`} aria-label="Call this number" title="Call" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border hover:bg-subtle"><Phone className="size-4" /></a>
              <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" aria-label="Open WhatsApp chat" title="WhatsApp" className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border hover:bg-subtle"><MessageCircle className="size-4" /></a></span>}
          </div>
        </div>
        {dup && <DuplicateCard dup={dup} onAdd={() => void save('close', dup.student.id)} busy={busy} onNote={(id) => { clearDraft(); onClose(); router.push(`/leads/${id}?tab=notes`); }} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Enquiry Type" error={err.enquiryType}><Select value={f.enquiryType} onChange={(e) => set({ enquiryType: e.target.value })}><option value="">Choose a type</option>{types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</Select></Field>
          <Field label="Enquiry Source" error={err.sourceId}><Select value={f.sourceId} onChange={(e) => set({ sourceId: e.target.value })}><option value="">Manual entry (default)</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        </div>
        <Field label="Product / Service Interested In" error={err.serviceId}>
          <Select value={f.serviceId} onChange={(e) => set({ serviceId: e.target.value })}>
            <option value="">Choose a product or service</option>
            {look?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            {enq?.allowCustomProduct !== false && <option value={CUSTOM}>Other (type it)</option>}
          </Select>
        </Field>
        {f.serviceId === CUSTOM && <Field label="Product or service" required error={err.customProduct} hint="Saved on this enquiry only. The catalogue is not changed."><Input autoFocus value={f.customProduct} maxLength={120} onChange={(e) => set({ customProduct: e.target.value })} placeholder="What the customer asked for" /></Field>}
        <div className="relative">
          <Field label="Enquiry Notes" error={err.remarks} hint={`${f.remarks.length} / 4000. Saved with your name and the time; earlier notes are never overwritten.`}>
            <Textarea value={f.remarks} maxLength={4000} onChange={(e) => set({ remarks: e.target.value })} placeholder={NOTES_HINT} className={cn('resize-y leading-relaxed', big ? 'min-h-96' : 'min-h-36')} />
          </Field>
          <button type="button" onClick={() => setBig(!big)} aria-label={big ? 'Make the notes smaller' : 'Make the notes larger'} title={big ? 'Smaller' : 'Larger'} className="absolute -top-1 right-0 inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:bg-subtle hover:text-ink">{big ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}{big ? 'Smaller' : 'Larger'}</button>
        </div>
        <div ref={followRef} className="rounded-xl border bg-subtle p-3">
          <p className="mb-2 text-[13px] font-medium">Next Follow-up</p>
          <QuickWhen onPick={(day, time) => set({ day, time })} />
          <div className="mt-3"><WhenFields day={f.day} time={f.time} onDay={(day) => set({ day })} onTime={(time) => set({ time })} error={err.followUpAt ?? err.dueAt} /></div>
          {f.day && <div className="mt-3 flex items-end gap-2"><Field label="Type" className="flex-1"><Select value={f.type} onChange={(e) => set({ type: e.target.value })}>{FOLLOW_UP_TYPES.filter((t) => t !== 'MEETING' && t !== 'PAYMENT').map((t) => <option key={t} value={t}>{typeName(t)}</option>)}</Select></Field><Button variant="ghost" size="sm" onClick={() => set({ day: '', time: '' })}><X className="size-4" />No follow-up</Button></div>}
        </div>

        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-sm font-medium hover:bg-subtle">More Details<ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} /></button>
        {more && <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email" error={err.email}><Input type="email" value={f.email} maxLength={160} onChange={(e) => set({ email: e.target.value })} /></Field>
            <Field label="Company Name" error={err.company}><Input value={f.company} maxLength={160} onChange={(e) => set({ company: e.target.value })} /></Field>
            <Field label="Alternate Mobile" error={err.altPhone}><Input value={f.altPhone} inputMode="tel" maxLength={20} onChange={(e) => set({ altPhone: e.target.value })} /></Field>
            <Field label="City" error={err.city}><Input value={f.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="Address" error={err.address} className="sm:col-span-2"><Input value={f.address} maxLength={400} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label="State" error={err.state}><Input value={f.state} maxLength={80} onChange={(e) => set({ state: e.target.value })} /></Field>
            <Field label="PIN Code" error={err.pincode}><Input value={f.pincode} inputMode="numeric" maxLength={10} onChange={(e) => set({ pincode: e.target.value })} /></Field>
            <Field label="Expected Budget" error={err.budget}><Input value={f.budget} inputMode="decimal" onChange={(e) => set({ budget: e.target.value.replace(/[^\d.]/g, '') })} placeholder="Amount in ₹" /></Field>
            <Field label="Priority"><Select value={f.priority} onChange={(e) => set({ priority: e.target.value })}>{PRIORITIES.map((p) => <option key={p} value={p}>{priorityName(p)}</option>)}</Select></Field>
            <Field label="Preferred Contact Method"><Select value={f.preferredContact} onChange={(e) => set({ preferredContact: e.target.value })}><option value="">Any</option>{CONTACT_METHODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="Preferred Calling Time"><Select value={f.preferredCallTime} onChange={(e) => set({ preferredCallTime: e.target.value })}><option value="">Any time</option>{CALL_TIMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            {can('leads.assign') && <Field label="Assigned Employee"><Select value={f.assignedToId} onChange={(e) => set({ assignedToId: e.target.value })}><option value="">Leave unassigned</option>{telecallers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
            <Field label="Status"><Select value={f.status} onChange={(e) => set({ status: e.target.value })}>{ENQUIRY_STATUSES.filter((s) => !['CONVERTED', 'NOT_INTERESTED', 'CLOSED'].includes(s) && !hidden.has(s)).map((s) => <option key={s} value={s}>{statusName(s)}</option>)}</Select></Field>
            <Field label="Tags" hint="Separate with commas" error={err.tags} className="sm:col-span-2"><Input value={f.tags} maxLength={400} onChange={(e) => set({ tags: e.target.value })} placeholder="wholesale, repeat customer" /></Field>
            {fields.map((x) => {
              const v = f.custom[x.key] ?? '', put = (val: string) => set({ custom: { ...f.custom, [x.key]: val } }), error = err[`customFields.${x.key}`];
              return <Field key={x.key} label={x.label} required={x.required} error={error}>
                {x.type === 'select' ? <Select value={v} onChange={(e) => put(e.target.value)}><option value="">Choose</option>{x.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
                  : <Input type={x.type === 'date' ? 'date' : 'text'} inputMode={x.type === 'number' ? 'decimal' : undefined} value={v} maxLength={500} onChange={(e) => put(e.target.value)} />}
              </Field>;
            })}
          </div>
          <div>
            <p className="mb-1.5 text-[13px] font-medium">Attachments</p>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 py-3 text-sm text-muted hover:bg-subtle"><Paperclip className="size-4" />Add PDF, JPG, PNG, Word or Excel files<input type="file" multiple className="sr-only" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" onChange={(e) => { setFiles([...files, ...[...(e.target.files ?? [])].map((file) => ({ file, category: 'OTHER' }))]); e.target.value = ''; }} /></label>
            {files.length > 0 && <ul className="mt-2 space-y-1.5">{files.map((x, i) => <li key={i} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{x.file.name}</span><Select aria-label={`Category of ${x.file.name}`} wrapClass="w-40" className="h-8 text-xs" value={x.category} onChange={(e) => setFiles(files.map((y, j) => (j === i ? { ...y, category: e.target.value } : y)))}>{Object.entries(DOC_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select><Button variant="ghost" size="icon-sm" aria-label={`Remove ${x.file.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X className="size-4" /></Button></li>)}</ul>}
          </div>
        </div>}
        <button type="submit" className="hidden" />
      </form>
    </Dialog>
  );
}

function DuplicateCard({ dup, onAdd, onNote, busy }: { dup: Duplicate; onAdd: () => void; onNote: (leadId: string) => void; busy: boolean }) {
  return (
    <div role="alert" className="rounded-xl border border-warn bg-warn-soft p-3">
      <p className="flex items-center gap-2 font-semibold text-warn-ink"><UserCheck className="size-4 shrink-0" />{dup.student.name} ({dup.student.code}) is already registered with {dup.student.phone}</p>
      {dup.enquiries.length > 0 && <ul className="mt-2 space-y-1 text-sm">{dup.enquiries.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-2"><Link href={`/leads/${e.id}`} className="font-medium text-brand-ink underline">{e.code}</Link><span>{e.course ?? 'No product or service'}</span><Badge>{statusName(e.status)}</Badge><span className="text-xs text-muted">Created {fmtDate(e.createdAt)}{e.counsellor && ` · ${e.counsellor}`}{e.nextFollowUpAt && ` · next follow-up ${fmtDateTime(e.nextFollowUpAt)}`}</span></li>)}</ul>}
      <p className="mt-2 text-[13px] text-warn-ink">Nothing has been saved yet. Add another enquiry for the same customer, or open the existing enquiry to add a note.</p>
      <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" loading={busy} onClick={onAdd}>Add another enquiry</Button>{dup.enquiries[0] && <Button size="sm" variant="outline" onClick={() => onNote(dup.enquiries[0]!.id)}>Open and add a note</Button>}<Link href={`/students/${dup.student.id}`} className="inline-flex h-8 items-center px-2 text-sm text-brand-ink underline">View customer</Link></div>
    </div>
  );
}
