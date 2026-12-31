'use client';
import { Avatar, Badge, Button, buttonClass, Card, CardHeader, cn, Dialog, Empty, ErrorState, Field, Input, Menu, MenuItem, MenuLine, Select, Skeleton, Textarea } from '@nexzware/ui';
import { BATCHES, CALL_TIMES, CONTACT_METHODS, ENQUIRY_STATUSES, INTEREST_LEVELS, LEARNING_MODES, PRIORITIES, PRIORITY_LABELS } from '@nexzware/shared';
import { ArrowLeft, CalendarClock, CalendarPlus, Check, BadgeCheck, Headphones, MessageCircle, MoreHorizontal, NotebookPen, Pencil, Phone, Plus } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ConvertDialog, payName, payTone } from '@/components/admission-ui';
import { CallsTable } from '@/components/calls-table';
import { Documents } from '@/components/documents';
import { CompleteDialog, FollowUpDialog, RescheduleDialog, type FuLite } from '@/components/follow-up-ui';
import { AssignDialog } from '@/components/lead-actions';
import { MessageDialog } from '@/components/message-dialog';
import { NoteView } from '@/components/note-editor';
import { Timeline } from '@/components/timeline';
import { useDesk } from '@/lib/desk';
import { api, fieldErrors, useAct, useCan, useFilters, useGet, useLookups, useMe } from '@/lib/api';
import { BATCH_NAME, dialable, fmtDate, fmtDateTime, fmtRelative, fmtShort, formatINR, isMasked, label, MODE_NAME, statusName, tone, typeName } from '@/lib/format';
import { useQuick } from '@/lib/quick';
import type { CallPage, LeadDetail, StudentProfile, Timeline as TL } from '@/lib/types';

const CUSTOM = '__custom';
const TABS = [['overview', 'Overview'], ['notes', 'Notes & History'], ['follow-ups', 'Follow-ups'], ['documents', 'Documents'], ['activity', 'Activity']] as const;
type Tab = (typeof TABS)[number][0];

/** The student profile, opened on one course enquiry. Personal details belong to the student; the rest to this enquiry. */
export default function LeadPage() {
  const { id } = useParams<{ id: string }>(), can = useCan(), router = useRouter(), quick = useQuick(), [f, set] = useFilters();
  const tab = (TABS.some(([k]) => k === f.tab) ? f.tab : 'overview') as Tab;
  const { data: l, error } = useGet<LeadDetail>(`leads/${id}`), { data: p } = useGet<StudentProfile>(l?.studentId ? `students/${l.studentId}` : null);
  const [dialog, setDialog] = useState<'edit' | 'follow' | 'assign' | 'message' | 'consent' | 'record' | 'erase' | 'status' | 'convert' | null>(null), close = () => setDialog(null);
  const del = useAct(() => api('leads/delete', { body: { leadIds: [id] } }), { ok: 'Enquiry deleted', refresh: ['leads', 'call-desk', 'dashboard', 'calls', 'me', 'follow-ups', 'calendar'], onOk: () => { useDesk.getState().forgetLeads([id]); router.push('/leads'); } });
  const archive = useAct(() => api('leads/archive', { body: { leadIds: [id] } }), { ok: 'Enquiry archived', refresh: ['leads'], onOk: () => router.push('/leads') });
  if (error) return <Card><ErrorState message={error.message} /></Card>;
  if (!l) return <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-96" /></div>;
  const s = l.student, phone = l.phone, wa = s?.whatsapp ?? phone, live = !l.archivedAt && l.status !== 'CONVERTED' && !['NOT_INTERESTED', 'CLOSED'].includes(l.status);
  const others = p?.enquiries.filter((e) => e.id !== l.id) ?? [];
  return <>
    <Link href="/leads" className="mb-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink"><ArrowLeft className="size-4" />Enquiries</Link>
    <Card className="mb-3 p-4">
      <div className="flex flex-wrap items-start gap-4">
        <Avatar name={l.name} className="size-14 text-lg" />
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-2xl font-bold tracking-tight">{l.name}</h1>
          <p className="text-sm text-muted">{[s?.code, l.code, l.service?.name ?? 'No product / service', l.assignedTo ? `Telecaller ${l.assignedTo.name}` : 'Unassigned'].filter(Boolean).join(' · ')}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5"><Badge tone={tone(l.status)}>{statusName(l.status)}</Badge><Badge tone={tone(l.interestLevel)}>{l.interestLevel === 'HOT' ? 'Hot' : l.interestLevel === 'COLD' ? 'Cold' : 'Warm'}</Badge>{l.admission && <Link href="/admissions"><Badge tone="ok"><BadgeCheck className="size-3" />{l.admission.code} · {payName(l.admission.paymentStatus)}</Badge></Link>}{s?.doNotContact && <Badge tone="bad">Do not contact</Badge>}{l.doNotCall && !s?.doNotContact && <Badge tone="bad">Do not call</Badge>}{l.archivedAt && <Badge tone="warn">Archived</Badge>}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isMasked(phone) && !l.doNotCall && <a href={`tel:+${dialable(phone)}`} className={buttonClass({ className: 'bg-ok hover:bg-ok/90' })}><Phone className="size-4" />Call</a>}
          {!isMasked(wa) && !s?.doNotContact && <a href={`https://wa.me/${dialable(wa)}`} target="_blank" rel="noreferrer" className={buttonClass({ variant: 'outline' })}><MessageCircle className="size-4" />WhatsApp</a>}
          <Button variant="outline" onClick={() => quick.openNote({ leadId: l.id, leadName: `${l.name} (${l.code})` })}><NotebookPen className="size-4" />Add note</Button>
          {can('followups.manage') && live && !s?.doNotContact && <Button variant="outline" onClick={() => setDialog('follow')}><CalendarPlus className="size-4" />Follow-up</Button>}
          {can('deals.manage') && live && <Button onClick={() => setDialog('convert')}><BadgeCheck className="size-4" />Mark as converted</Button>}
          <Menu trigger={<Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal className="size-4" /></Button>}>
            {can('leads.edit') && <MenuItem onSelect={() => setDialog('edit')}><Pencil />Edit details</MenuItem>}
            {can('leads.edit') && l.status !== 'CONVERTED' && <MenuItem onSelect={() => setDialog('status')}>Change status</MenuItem>}
            {can('leads.assign') && <MenuItem onSelect={() => setDialog('assign')}>Assign telecaller</MenuItem>}
            {can('calls.make') && !l.doNotCall && <MenuItem asChild><Link href={`/call-desk?lead=${l.id}`}><Headphones />Open in Call Desk</Link></MenuItem>}
            {can('messages.send') && <MenuItem onSelect={() => setDialog('message')}>Send a template message</MenuItem>}
            {can('leads.edit') && <MenuItem onSelect={() => setDialog('consent')}>Contact preference</MenuItem>}
            {can('leads.edit') && <MenuItem onSelect={() => setDialog('record')}>Record consent or opt-out</MenuItem>}
            {can('leads.edit') && <MenuItem onSelect={() => setDialog('erase')}>Request data erasure</MenuItem>}
            {can('leads.archive') && !l.archivedAt && <><MenuLine /><MenuItem tone="bad" onSelect={() => { if (confirm('Archive this enquiry? You can restore it later.')) archive.mutate(); }}>Archive enquiry</MenuItem></>}
            {can('leads.delete') && <><MenuLine /><MenuItem tone="bad" onSelect={() => { if (confirm(`Delete ${l.name} permanently? Its follow-ups, reminders, files and activity are removed too. This cannot be undone.`)) del.mutate(); }}>Delete enquiry</MenuItem></>}
          </Menu>
        </div>
      </div>
      {others.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-[13px]"><span className="text-muted">Other products and services:</span>{others.map((e) => <Link key={e.id} href={`/leads/${e.id}`} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 hover:border-brand"><span className="font-medium">{e.service?.name ?? 'No product / service'}</span><span className="text-muted">{statusName(e.status)}</span></Link>)}{can('leads.create') && <button type="button" onClick={() => quick.openEnquiry({ name: l.name, phone: isMasked(phone) ? '' : phone })} className="inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-1 text-brand-ink hover:border-brand"><Plus className="size-3.5" />Another product / service</button>}</div>}
    </Card>
    <div role="tablist" aria-label="Customer profile" className="mb-3 flex gap-1 overflow-x-auto border-b">{TABS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => set({ tab: k === 'overview' ? undefined : k }, true)} className={cn('-mb-px border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap', tab === k ? 'border-brand text-brand-ink' : 'border-transparent text-muted hover:text-ink')}>{t}</button>)}</div>
    {tab === 'overview' && <Overview l={l} p={p} />}
    {tab === 'notes' && <Notes l={l} p={p} />}
    {tab === 'follow-ups' && <FollowUps l={l} p={p} onNew={() => setDialog('follow')} />}
    {tab === 'documents' && <Card className="p-4"><Documents leadId={l.id} /></Card>}
    {tab === 'activity' && <Activity l={l} p={p} />}
    {dialog === 'edit' && <EditDialog l={l} onClose={close} />}
    <StatusDialog l={l} open={dialog === 'status'} onClose={close} />
    <FollowUpDialog open={dialog === 'follow'} onOpenChange={(o) => !o && close()} leadId={l.id} leadName={l.name} />
    <AssignDialog open={dialog === 'assign'} ids={[l.id]} onClose={close} />
    <MessageDialog open={dialog === 'message'} onClose={close} lead={{ id: l.id, name: l.name, company: l.company }} />
    <ConvertDialog open={dialog === 'convert'} onClose={close} lead={{ id: l.id, name: l.name, serviceId: l.serviceId, quotedFee: l.quotedFee, preferredBatch: l.preferredBatch }} />
    <ContactDialog l={l} open={dialog === 'consent'} onClose={close} />
    <EraseDialog id={l.id} open={dialog === 'erase'} onClose={close} />
    <ConsentDialog id={l.id} open={dialog === 'record'} onClose={close} />
  </>;
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className="space-y-2">{rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k} className="flex gap-3 text-sm"><dt className="w-36 shrink-0 text-muted">{k}</dt><dd className="min-w-0 font-medium break-words">{v}</dd></div>)}</dl>;
}
function Overview({ l, p }: { l: LeadDetail; p?: StudentProfile }) {
  const { data: me } = useMe(), custom = (l.customFields ?? {}) as Record<string, string>;
  const typeLabel = l.enquiryType ? me?.enquiry.types.find((t) => t.key === l.enquiryType)?.label ?? l.enquiryType : null;
  const extra = (me?.enquiry.customFields ?? []).filter((f) => custom[f.key]).map((f) => [f.label, custom[f.key]] as [string, string]);
  const s = l.student, open = p?.followUps.filter((f) => f.leadId === l.id && ['PENDING', 'OVERDUE'].includes(f.status)) ?? [], adm = p?.enquiries.find((e) => e.id === l.id)?.admission;
  return <div className="grid gap-3 lg:grid-cols-2">
    <Card className="p-4"><h2 className="mb-3 font-semibold">Customer</h2><Facts rows={[['Customer ID', s?.code], ['Mobile', <span key="p" className="tnum">{l.phone}</span>], ['WhatsApp', s?.whatsapp], ['Email', s?.email ?? l.email], ['Company', s?.college ?? l.company], ['Address', [l.address, l.city ?? s?.location, l.state, l.pincode].filter(Boolean).join(', ')], ['Preferred contact', l.preferredContact && CONTACT_METHODS.find((c) => c[0] === l.preferredContact)?.[1]], ['Best time to call', l.preferredCallTime && CALL_TIMES.find((c) => c[0] === l.preferredCallTime)?.[1]], ['Qualification / Role', s?.qualification], ['Experience', s?.experience]]} /></Card>
    <Card className="p-4"><h2 className="mb-3 font-semibold">This enquiry</h2><Facts rows={[['Enquiry ID', l.code], ['Enquiry type', typeLabel], ['Product / Service', l.service?.name ?? (l.customProduct && `${l.customProduct} (typed)`)], ['Expected budget', l.budget && formatINR(l.budget)], ['Quoted price', l.quotedFee && formatINR(l.quotedFee)], ['Priority', l.priority !== 'NORMAL' && (me?.enquiry.priorityLabels?.[l.priority] ?? PRIORITY_LABELS[l.priority])], ['Delivery mode', l.learningMode && MODE_NAME[l.learningMode]], ['Preferred slot', l.preferredBatch && BATCH_NAME[l.preferredBatch]], ['Source', l.source?.name], ...extra,
      ['Tags', l.tags.length > 0 && <span key="t" className="flex flex-wrap gap-1">{l.tags.map((t) => <Badge key={t} className="h-5">{t}</Badge>)}</span>], ['Telecaller', l.assignedTo?.name ?? 'Unassigned'], ['Next follow-up', l.nextFollowUpAt ? fmtRelative(l.nextFollowUpAt) : 'None'], ['Last contacted', l.lastContactedAt && fmtRelative(l.lastContactedAt)], ['Enquiry date', `${fmtDate(l.createdAt)}${l.createdBy ? ` by ${l.createdBy.name}` : ''}`]]} />{l.remarks && <p className="mt-3 border-t pt-3 text-sm whitespace-pre-line">{l.remarks}</p>}{l.closeReason && <p className="mt-3 rounded-lg bg-subtle px-3 py-2 text-[13px]">Closed: {l.closeReason}</p>}</Card>
    <Card className="p-4"><h2 className="mb-2 font-semibold">Open follow-ups</h2>{open.length ? <ul className="space-y-2">{open.map((f) => <li key={f.id}><Link href={`/follow-ups?id=${f.id}`} className="block rounded-lg bg-subtle px-3 py-2 hover:bg-brand-soft"><span className="flex items-center justify-between gap-2 text-sm font-medium">{fmtRelative(f.dueAt)}<Badge tone={tone(f.status)}>{label(f.status)}</Badge></span><span className="block truncate text-[13px] text-muted">{typeName(f.type)} · {f.assignedTo.name}{f.notes ? ` · ${f.notes}` : ''}</span></Link></li>)}</ul> : <p className="text-[13px] text-muted">Nothing is scheduled.</p>}</Card>
    {adm ? <Card className="p-4"><h2 className="mb-2 font-semibold">Conversion</h2><Facts rows={[['Conversion', adm.code], ['Product / Service', adm.service?.name], ['Date', fmtDate(adm.admissionDate)], ['Time slot', adm.batch], ['Agreed amount', formatINR(adm.agreedFee)], ['Paid', formatINR(adm.amountPaid)], ['Balance', formatINR(Number(adm.agreedFee) - Number(adm.amountPaid))], ['Payment', <Badge key="s" tone={payTone(adm.paymentStatus)}>{payName(adm.paymentStatus)}</Badge>]]} /><a className={buttonClass({ variant: 'outline', size: 'sm', className: 'mt-3' })} href={`/api/v1/admissions/${adm.id}/pdf`}>Confirmation PDF</a></Card>
      : l.deals.length > 0 && <Card className="p-4"><h2 className="mb-2 font-semibold">Conversion pipeline</h2><ul className="space-y-2">{l.deals.map((d) => <li key={d.id}><Link href={`/pipeline?deal=${d.id}`} className="block rounded-lg bg-subtle px-3 py-2 hover:bg-brand-soft"><span className="block truncate text-sm font-medium">{d.title}</span><span className="text-[13px] text-muted">{d.stage.name} · {formatINR(d.finalValue ?? d.value)}</span></Link></li>)}</ul></Card>}
  </div>;
}
function Notes({ l, p }: { l: LeadDetail; p?: StudentProfile }) {
  const [text, setText] = useState(''), [shared, setShared] = useState(true);
  const add = useAct(() => api('notes', { body: { title: '', body: text, leadId: l.id, isPrivate: !shared } }), { ok: 'Note added', refresh: ['students', 'notes', 'leads'], onOk: () => setText('') });
  return <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
    <div className="space-y-3">
      <Card className="p-4"><h2 className="mb-2 font-semibold">Add a note</h2><Textarea aria-label="Note" value={text} onChange={(e) => setText(e.target.value)} placeholder="What did the customer say? Use - for bullets and - [ ] for a checklist." /><div className="mt-2 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-[13px]"><input type="checkbox" className="size-4 accent-brand" checked={shared} onChange={(e) => setShared(e.target.checked)} />Share with the team</label><Button size="sm" disabled={!text.trim()} loading={add.isPending} onClick={() => add.mutate()}>Add note</Button></div></Card>
      {!p ? <Skeleton className="h-40" /> : !p.notes.length ? <Card><Empty title="No notes yet">Notes written here or in the notepad and linked to this customer appear here, newest first.</Empty></Card>
        : p.notes.map((n) => <Card key={n.id} className="p-4"><p className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted"><span className="font-medium text-ink">{n.owner?.name}</span>{fmtDateTime(n.updatedAt)}{n.lead && n.lead.id !== l.id && <Badge className="h-5">{n.lead.code}</Badge>}{n.isPrivate && <Badge className="h-5">Private</Badge>}{n.pinned && <Badge tone="brand" className="h-5">Pinned</Badge>}</p>{n.title && <p className="font-semibold">{n.title}</p>}<NoteView body={n.body} /></Card>)}
    </div>
    <Card className="p-4"><h2 className="mb-3 font-semibold">History</h2><Timeline items={p?.timeline.filter((a) => a.type === 'NOTE' || a.type === 'STATUS' || a.type === 'OUTCOME') as TL | undefined} compact /></Card>
  </div>;
}
function FollowUps({ l, p, onNew }: { l: LeadDetail; p?: StudentProfile; onNew: () => void }) {
  const can = useCan(), [done, setDone] = useState<FuLite | null>(null), [move, setMove] = useState<FuLite | null>(null);
  const rows = p?.followUps ?? [];
  return <Card>
    <CardHeader title="Follow-ups" sub="All follow-ups for this customer, newest first" action={can('followups.manage') && !l.student?.doNotContact && <Button size="sm" onClick={onNew}><CalendarPlus className="size-4" />Schedule</Button>} />
    {!p ? <Skeleton className="mx-4 mb-4 h-32" /> : !rows.length ? <Empty icon={<CalendarClock className="size-7" />} title="No follow-ups yet" /> : <ul className="divide-y border-t">{rows.map((f) => { const open = ['PENDING', 'OVERDUE'].includes(f.status); const lite = { id: f.id, dueAt: f.dueAt, version: f.version, lead: { name: l.name, status: l.status, interestLevel: l.interestLevel } }; return <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2 text-sm font-medium">{fmtShort(f.dueAt)}<Badge tone={tone(f.status)}>{label(f.status)}</Badge>{f.priority === 'HIGH' && <Badge tone="bad">High</Badge>}{f.lead.id !== l.id && <Badge className="h-5">{f.lead.code}</Badge>}</span><span className="block text-[13px] text-muted">{typeName(f.type)} · {f.assignedTo.name}{f.notes ? ` · ${f.notes}` : ''}</span>{f.completionRemarks && <span className="block text-[13px]">Outcome: {f.completionRemarks}</span>}</span>
      {open && can('followups.manage') && <span className="flex gap-1.5"><Button size="sm" variant="outline" onClick={() => setMove(lite)}>Reschedule</Button><Button size="sm" onClick={() => setDone(lite)}><Check className="size-4" />Complete</Button></span>}
    </li>; })}</ul>}
    <CompleteDialog item={done} onClose={() => setDone(null)} /><RescheduleDialog item={move} onClose={() => setMove(null)} />
  </Card>;
}
function Activity({ l, p }: { l: LeadDetail; p?: StudentProfile }) {
  const can = useCan(), { data: calls } = useGet<CallPage>(can('calls.view') ? `calls?leadId=${l.id}&pageSize=10` : null);
  return <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
    <Card className="p-4"><h2 className="mb-3 font-semibold">Timeline</h2><Timeline items={p?.timeline as TL | undefined} /></Card>
    <div className="space-y-3">
      {calls && calls.total > 0 && <Card><CardHeader title={`Calls (${calls.total})`} /><CallsTable rows={calls.items} /></Card>}
      {l.assignments.length > 0 && <Card className="p-4"><h2 className="mb-2 font-semibold">Assignment history</h2><ul className="space-y-1.5 text-[13px] text-muted">{l.assignments.map((a) => <li key={a.id}><span className="text-ink">{a.fromUser ? `${a.fromUser.name} to ${a.toUser?.name}` : a.toUser?.name}</span>, {label(a.method)}, {fmtShort(a.createdAt)}{a.reason && `. ${a.reason}`}</li>)}</ul></Card>}
      <Card className="p-4"><h2 className="mb-2 font-semibold">Contact consent</h2><p className="text-sm">Calls: <Badge tone={tone(l.consentStatus)}>{label(l.consentStatus)}</Badge></p>{l.consents.length > 0 && <ul className="mt-2 space-y-1 text-[13px] text-muted">{l.consents.slice(0, 5).map((c) => <li key={c.id}>{fmtShort(c.createdAt)}: {label(c.status)} for {label(c.channel)} ({c.source})</li>)}</ul>}</Card>
    </div>
  </div>;
}

function EditDialog({ l, onClose }: { l: LeadDetail; onClose: () => void }) {
  const can = useCan(), { data: look } = useLookups(), s = l.student, masked = isMasked(l.phone);
  const { data: me } = useMe(), enq = me?.enquiry;
  const [v, setV] = useState({
    name: l.name, phone: masked ? '' : l.phone, whatsapp: s?.whatsapp ?? '', email: s?.email ?? l.email ?? '', city: s?.location ?? l.city ?? '', qualification: s?.qualification ?? '', company: s?.college ?? l.company ?? '', experience: s?.experience ?? '',
    serviceId: l.serviceId ?? (l.customProduct ? CUSTOM : ''), customProduct: l.customProduct ?? '', quotedFee: l.quotedFee ? String(Number(l.quotedFee)) : '', learningMode: l.learningMode ?? '', preferredBatch: l.preferredBatch ?? '', sourceId: l.sourceId ?? '', interestLevel: l.interestLevel, remarks: l.remarks ?? '',
    enquiryType: l.enquiryType ?? '', address: l.address ?? '', state: l.state ?? '', pincode: l.pincode ?? '', budget: l.budget ? String(Number(l.budget)) : '', priority: l.priority as string, preferredContact: l.preferredContact ?? '', preferredCallTime: l.preferredCallTime ?? '', tags: l.tags.join(', '),
  }), [custom, setCustom] = useState<Record<string, string>>({ ...((l.customFields ?? {}) as Record<string, string>) }), [err, setErr] = useState<Record<string, string>>({});
  const fields = (enq?.customFields ?? []).filter((f) => !f.hidden || custom[f.key]);
  const legacy = { qualification: !!s?.qualification, experience: !!s?.experience, mode: !!l.learningMode, slot: !!l.preferredBatch };
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const save = useAct(() => api(`leads/${l.id}`, { method: 'PATCH', body: { ...v, phone: masked || !v.phone ? undefined : v.phone, whatsapp: v.whatsapp || null, email: v.email || null, city: v.city || null, qualification: v.qualification || null, company: v.company || null, experience: v.experience || null, serviceId: v.serviceId && v.serviceId !== CUSTOM ? v.serviceId : null, customProduct: v.serviceId === CUSTOM ? v.customProduct.trim() || null : null, quotedFee: v.quotedFee || null, learningMode: v.learningMode || null, preferredBatch: v.preferredBatch || null, sourceId: v.sourceId || undefined, remarks: v.remarks || null,
      enquiryType: v.enquiryType || null, address: v.address || null, state: v.state || null, pincode: v.pincode || null, budget: v.budget || null, priority: v.priority as 'NORMAL', preferredContact: v.preferredContact || null, preferredCallTime: v.preferredCallTime || null, tags: v.tags.split(',').map((t) => t.trim()).filter(Boolean),
      customFields: Object.fromEntries(Object.entries(custom).map(([k, x]) => [k, x.trim()])), version: l.version } }), { ok: 'Details saved', refresh: ['leads', 'students'], onOk: onClose, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const input = (k: keyof typeof v, name: string, extra: object = {}) => <Field label={name} error={err[k]}><Input value={v[k]} onChange={(e) => set({ [k]: e.target.value })} {...extra} /></Field>;
  return <Dialog side open onOpenChange={(o) => !o && onClose()} title="Edit details" description="Personal details are shared by all of this customer's product / service enquiries." footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
    <div className="grid gap-3 sm:grid-cols-2">
      {input('name', 'Full Name')}{can('leads.view_phone') ? input('phone', 'Mobile number', { inputMode: 'tel' }) : <Field label="Mobile number" hint="Hidden for your role"><Input value={l.phone} disabled /></Field>}
      {input('whatsapp', 'WhatsApp number', { inputMode: 'tel' })}{input('email', 'Email', { type: 'email' })}{input('company', 'Company Name')}{input('city', 'City')}
      <Field label="Address" className="sm:col-span-2" error={err.address}><Input value={v.address} onChange={(e) => set({ address: e.target.value })} /></Field>
      {input('state', 'State')}{input('pincode', 'PIN Code', { inputMode: 'numeric' })}
      {legacy.qualification && input('qualification', 'Qualification / Role')}{legacy.experience && input('experience', 'Experience')}
      <Field label="Enquiry Type" error={err.enquiryType}><Select value={v.enquiryType} onChange={(e) => set({ enquiryType: e.target.value })}><option value="">Not set</option>{(enq?.types ?? []).filter((t) => !t.hidden || t.key === v.enquiryType).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</Select></Field>
      <Field label="Product / Service"><Select value={v.serviceId} onChange={(e) => set({ serviceId: e.target.value })}><option value="">No product or service</option>{look?.services.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}{(enq?.allowCustomProduct !== false || v.serviceId === CUSTOM) && <option value={CUSTOM}>Other (type it)</option>}</Select></Field>
      {v.serviceId === CUSTOM && <Field label="Product or service" error={err.customProduct} className="sm:col-span-2"><Input value={v.customProduct} maxLength={120} onChange={(e) => set({ customProduct: e.target.value })} /></Field>}
      {input('budget', 'Expected Budget', { inputMode: 'decimal' })}{input('quotedFee', 'Quoted price', { inputMode: 'decimal' })}
      <Field label="Priority"><Select value={v.priority} onChange={(e) => set({ priority: e.target.value })}>{PRIORITIES.map((x) => <option key={x} value={x}>{enq?.priorityLabels?.[x] ?? PRIORITY_LABELS[x]}</option>)}</Select></Field>
      <Field label="Preferred Contact Method"><Select value={v.preferredContact} onChange={(e) => set({ preferredContact: e.target.value })}><option value="">Any</option>{CONTACT_METHODS.map(([k, x]) => <option key={k} value={k}>{x}</option>)}</Select></Field>
      <Field label="Preferred Calling Time"><Select value={v.preferredCallTime} onChange={(e) => set({ preferredCallTime: e.target.value })}><option value="">Any time</option>{CALL_TIMES.map(([k, x]) => <option key={k} value={k}>{x}</option>)}</Select></Field>
      {fields.map((f) => <Field key={f.key} label={f.label} required={f.required} error={err[`customFields.${f.key}`]}>{f.type === 'select' ? <Select value={custom[f.key] ?? ''} onChange={(e) => setCustom({ ...custom, [f.key]: e.target.value })}><option value="">Choose</option>{f.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select> : <Input type={f.type === 'date' ? 'date' : 'text'} inputMode={f.type === 'number' ? 'decimal' : undefined} value={custom[f.key] ?? ''} onChange={(e) => setCustom({ ...custom, [f.key]: e.target.value })} />}</Field>)}
      <Field label="Tags" hint="Separate with commas" className="sm:col-span-2" error={err.tags}><Input value={v.tags} onChange={(e) => set({ tags: e.target.value })} /></Field>
      {legacy.mode && <Field label="Delivery mode"><Select value={v.learningMode} onChange={(e) => set({ learningMode: e.target.value })}><option value="">Not decided</option>{LEARNING_MODES.map((m) => <option key={m} value={m}>{MODE_NAME[m]}</option>)}</Select></Field>}
      {legacy.slot && <Field label="Preferred slot"><Select value={v.preferredBatch} onChange={(e) => set({ preferredBatch: e.target.value })}><option value="">Not decided</option>{BATCHES.map((b) => <option key={b} value={b}>{BATCH_NAME[b]}</option>)}</Select></Field>}
      <Field label="Source"><Select value={v.sourceId} onChange={(e) => set({ sourceId: e.target.value })}>{look?.sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      <Field label="Interest level"><Select value={v.interestLevel} onChange={(e) => set({ interestLevel: e.target.value })}>{INTEREST_LEVELS.map((x) => <option key={x} value={x}>{x === 'HOT' ? 'Hot' : x === 'WARM' ? 'Warm' : 'Cold'}</option>)}</Select></Field>
      <Field label="Enquiry Notes" className="sm:col-span-2" error={err.remarks} hint="The earlier text is kept in the history when you change it."><Textarea value={v.remarks} className="min-h-28" onChange={(e) => set({ remarks: e.target.value })} /></Field>
    </div>
  </Dialog>;
}
function StatusDialog({ l, open, onClose }: { l: LeadDetail; open: boolean; onClose: () => void }) {
  const { data: me } = useMe(), [status, setStatus] = useState(l.status), [reason, setReason] = useState(''), [err, setErr] = useState(''), closes = status === 'NOT_INTERESTED' || status === 'CLOSED';
  useEffect(() => { if (open) { setStatus(l.status); setReason(''); setErr(''); } }, [open, l.status]);
  const save = useAct(() => api(`leads/${l.id}`, { method: 'PATCH', body: { status, reason: reason || undefined, version: l.version } }), { ok: 'Status changed', refresh: ['leads', 'students', 'follow-ups', 'home'], onOk: onClose });
  const hidden = new Set<string>(me?.enquiry.hiddenStatuses ?? []);
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Change status" description={l.name} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => (closes && !reason.trim() ? setErr('Give the reason for closing') : save.mutate())}>Save</Button></>}>
    <div className="space-y-3"><Field label="Status"><Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>{ENQUIRY_STATUSES.filter((x) => x !== 'CONVERTED' && (!hidden.has(x) || x === l.status)).map((x) => <option key={x} value={x}>{statusName(x)}</option>)}</Select></Field>
      {closes && <><Field label="Reason" required error={err}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example, bought from a competitor" /></Field><p className="text-[13px] text-warn-ink">Closing stops every reminder for this enquiry.</p></>}
      <p className="text-xs text-muted">To confirm a conversion use Mark as converted.</p></div>
  </Dialog>;
}
function ContactDialog({ l, open, onClose }: { l: LeadDetail; open: boolean; onClose: () => void }) {
  const [dnc, setDnc] = useState(!!l.student?.doNotContact), [reason, setReason] = useState('');
  useEffect(() => { if (open) { setDnc(!!l.student?.doNotContact); setReason(''); } }, [open, l.student?.doNotContact]);
  const save = useAct(() => api(`students/${l.studentId}`, { method: 'PATCH', body: { doNotContact: dnc, reason: reason || undefined } }), { ok: 'Contact preference saved', refresh: ['leads', 'students', 'follow-ups', 'home'], onOk: onClose });
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Contact preference" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} disabled={!l.studentId} onClick={() => save.mutate()}>Save</Button></>}>
    <div className="space-y-3"><label className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-brand" checked={dnc} onChange={(e) => setDnc(e.target.checked)} /><span><span className="font-medium">The customer asked not to be contacted</span><span className="block text-[13px] text-muted">Open follow-ups for every product / service are cancelled, and new ones cannot be scheduled.</span></span></label><Field label="What the customer said"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
  </Dialog>;
}
function EraseDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [text, setText] = useState(''), erase = useAct(() => api(`leads/${id}/erasure`, { body: { notes: text } }), { ok: 'Erasure request recorded for an administrator', onOk: onClose });
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Request data erasure" description="An administrator reviews the request before any personal data is removed." footer={<Button variant="danger" loading={erase.isPending} onClick={() => erase.mutate()}>Send request</Button>}><Field label="Details"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field></Dialog>;
}
function ConsentDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [c, setC] = useState({ status: 'GRANTED', channel: 'VOICE', text: '' });
  const save = useAct(() => api(`leads/${id}/consent`, { body: c }), { ok: 'Consent recorded', refresh: ['leads', 'students'], onOk: onClose });
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="Record consent or opt-out" footer={<Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button>}><div className="space-y-4"><div className="grid grid-cols-2 gap-3"><Field label="Channel"><Select value={c.channel} onChange={(e) => setC({ ...c, channel: e.target.value })}><option value="VOICE">Calls</option><option value="WHATSAPP">WhatsApp</option><option value="TELEGRAM">Telegram</option></Select></Field><Field label="Customer’s choice"><Select value={c.status} onChange={(e) => setC({ ...c, status: e.target.value })}><option value="GRANTED">Agreed</option><option value="DENIED">Did not agree</option><option value="WITHDRAWN">Opted out</option></Select></Field></div><Field label="What the customer said"><Textarea value={c.text} onChange={(e) => setC({ ...c, text: e.target.value })} /></Field>{c.status === 'WITHDRAWN' && c.channel === 'VOICE' && <p className="rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">This adds the number to the do-not-call list and cancels open follow-ups.</p>}</div></Dialog>;
}
