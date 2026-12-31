'use client';
import { Button, Checkbox, DatePicker, Dialog, Field, Segmented, Select, Textarea, TimePicker } from '@nexzware/ui';
import { ENQUIRY_STATUSES, FOLLOW_UP_TYPES, INTEREST_LEVELS, titleCase, type Priority } from '@nexzware/shared';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, fieldErrors, useAct, useCan, useDirectory, useMe } from '@/lib/api';
import { addDay, dayOf, fmtShort, fromNow, statusName, timeOf, toIso, today, typeName } from '@/lib/format';
import { QuickWhen } from './quick-when';
import { LeadPicker } from './lead-ui';

const REFRESH = ['follow-ups', 'calendar', 'call-desk', 'leads', 'students', 'home', 'dashboard', 'notifications', 'deals', 'monitoring'];
type Overlap = { title: string; startAt: string }[];
const warnOverlap = (r: unknown) => { const o = (r as { overlaps?: Overlap })?.overlaps; if (o?.length) toast.warning(`This overlaps with ${o[0]!.title} at ${fmtShort(o[0]!.startAt)}.`, { duration: 8000 }); };
export const PRIORITY_OPTIONS: { value: Priority; label: string }[] = [{ value: 'LOW', label: 'Low' }, { value: 'NORMAL', label: 'Normal' }, { value: 'HIGH', label: 'High' }];

export function WhenFields({ day, time, onDay, onTime, error, dayLabel = 'Date', timeLabel = 'Time' }: { day: string; time: string; onDay: (v: string) => void; onTime: (v: string) => void; error?: string; dayLabel?: string; timeLabel?: string }) {
  return <div className="@container"><div className="grid grid-cols-1 gap-3 @[21.5rem]:grid-cols-2"><DatePicker label={dayLabel} value={day} onChange={onDay} min={today()} today={today()} aria-invalid={!!error} /><TimePicker label={timeLabel} value={time} onChange={onTime} aria-invalid={!!error} /></div>{error && <p role="alert" className="mt-1 text-[13px] text-bad-ink">{error}</p>}</div>;
}

export function FollowUpDialog({ open, onOpenChange, leadId, leadName, day: startDay }: { open: boolean; onOpenChange: (o: boolean) => void; leadId?: string; leadName?: string; day?: string }) {
  const can = useCan(), { data: me } = useMe(), { data: people } = useDirectory();
  const blank = { lead: leadId ? { id: leadId, name: leadName ?? '' } : null, day: startDay ?? addDay(today(), 1), time: '11:00', type: 'CALL', priority: 'NORMAL' as Priority, notes: '', remind: true, assignedToId: '', durationMin: '15' };
  const [f, setF] = useState<Omit<typeof blank, 'lead'> & { lead: { id: string; name: string } | null }>(blank);
  const [err, setErr] = useState<Record<string, string>>({});
  // Resets only when the dialog opens: the other values are its starting point.
  useEffect(() => { if (open) { setF(blank); setErr({}); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = useAct(() => api('follow-ups', { body: { leadId: f.lead!.id, dueAt: toIso(f.day, f.time), type: f.type, priority: f.priority, notes: f.notes, remind: f.remind, durationMin: f.durationMin, assignedToId: f.assignedToId || undefined } }), { ok: 'Follow-up saved', refresh: REFRESH, onOk: (r) => { warnOverlap(r); onOpenChange(false); }, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr({ ...m, dueAt: m.dueAt ?? m.followUpAt ?? '' }); return true; } } });
  const submit = () => { if (!f.lead) { setErr({ leadId: 'Choose a customer' }); return; } setErr({}); save.mutate(); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Schedule follow-up" description={leadName} footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button loading={save.isPending} onClick={submit}>Save follow-up</Button></>}>
      <div className="space-y-4">
        {!leadId && <Field label="Customer" required error={err.leadId}><LeadPicker value={f.lead} onChange={(lead) => set({ lead })} /></Field>}
        <div><p className="mb-1.5 text-[13px] font-medium">Date and time</p><QuickWhen className="mb-3" onPick={(day, time) => set({ day, time })} /><WhenFields day={f.day} time={f.time} onDay={(day) => set({ day })} onTime={(time) => set({ time })} error={err.dueAt} /></div>
        <div className="grid grid-cols-2 gap-3"><Field label="Type"><Select value={f.type} onChange={(e) => set({ type: e.target.value })}>{FOLLOW_UP_TYPES.filter((t) => t !== 'MEETING' && t !== 'PAYMENT').map((t) => <option key={t} value={t}>{typeName(t)}</option>)}</Select></Field><Field label="Duration"><Select value={f.durationMin} onChange={(e) => set({ durationMin: e.target.value })}>{[10, 15, 30, 45, 60].map((n) => <option key={n} value={n}>{n} minutes</option>)}</Select></Field></div>
        <div><p className="mb-1.5 text-[13px] font-medium">Priority</p><Segmented label="Priority" value={f.priority} onChange={(priority) => set({ priority })} options={PRIORITY_OPTIONS} /></div>
        {can('followups.reassign') && <Field label="Assign to"><Select value={f.assignedToId} onChange={(e) => set({ assignedToId: e.target.value })}><option value="">Me</option>{people?.filter((p) => p.mine && p.id !== me?.user.id).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.roleName})</option>)}</Select></Field>}
        <Field label="Notes" error={err.notes}><Textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="What should happen in this follow-up?" /></Field>
        <Checkbox label={`Remind me ${me?.followUp.reminderMinutes ?? 15} minutes before`} checked={f.remind} onChange={(e) => set({ remind: e.target.checked })} />
      </div>
    </Dialog>
  );
}

export interface FuLite { id: string; dueAt: string; version?: number; lead?: { name: string; status?: string; interestLevel?: string } | null }
export function RescheduleDialog({ item, onClose, to }: { item: FuLite | null; onClose: () => void; to?: { day: string; time: string } }) {
  const [day, setDay] = useState(''), [time, setTime] = useState(''), [reason, setReason] = useState(''), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (item) { setDay(to?.day ?? (dayOf(item.dueAt) > today() ? dayOf(item.dueAt) : addDay(today(), 1))); setTime(to?.time ?? timeOf(item.dueAt)); setReason(''); setErr({}); } }, [item, to]);
  const save = useAct(() => api(`follow-ups/${item!.id}/reschedule`, { body: { dueAt: toIso(day, time), reason, version: item!.version } }), { ok: 'Follow-up rescheduled', refresh: REFRESH, onOk: (r) => { warnOverlap(r); onClose(); }, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title="Reschedule follow-up" description={item && `${item.lead?.name ?? ''} · now ${fmtShort(item.dueAt)}`} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => (reason.trim() ? save.mutate() : setErr({ reason: 'Give a reason' }))}>Reschedule</Button></>}>
      <div className="space-y-4"><WhenFields day={day} time={time} onDay={setDay} onTime={setTime} error={err.dueAt} /><Field label="Reason" required error={err.reason}><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example, the customer asked for a later time" /></Field></div>
    </Dialog>
  );
}
const OUTCOMES: [string, string][] = [['INTERESTED', 'Interested'], ['CALL_BACK', 'Call back'], ['NO_ANSWER', 'No answer'], ['BUSY', 'Busy'], ['SWITCHED_OFF', 'Switched off'], ['DEMO_REQUESTED', 'Demo requested'], ['JOINING', 'Ready to buy'], ['NOT_INTERESTED', 'Not interested'], ['WRONG_NUMBER', 'Wrong number']];
/** Outcome → the status and next step a counsellor usually picks. Every value can still be changed. */
const SUGGEST: Record<string, { status?: string; next?: number }> = { INTERESTED: { status: 'INTERESTED', next: 2 }, CALL_BACK: { next: 1 }, NO_ANSWER: { status: 'NO_ANSWER', next: 1 }, BUSY: { next: 0 }, SWITCHED_OFF: { status: 'NO_ANSWER', next: 1 }, DEMO_REQUESTED: { status: 'DEMO_SCHEDULED', next: 2 }, JOINING: { status: 'FEES_DISCUSSION', next: 1 }, NOT_INTERESTED: { status: 'NOT_INTERESTED' }, WRONG_NUMBER: { status: 'CLOSED' } };
/** Completes a follow-up: outcome, notes, interest, status and the next follow-up are saved together. Cancel asks only for a reason. */
export function CompleteDialog({ item, onClose, cancel }: { item: FuLite | null; onClose: () => void; cancel?: boolean }) {
  const { data: me } = useMe();
  const [v, setV] = useState({ outcome: '', remarks: '', interestLevel: '', status: '', next: false, day: '', time: '', type: 'CALL' }), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (item) { setV({ outcome: '', remarks: '', interestLevel: item.lead?.interestLevel ?? '', status: item.lead?.status ?? '', next: false, day: addDay(today(), 1), time: '11:00', type: 'CALL' }); setErr({}); } }, [item]);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const closing = v.status === 'NOT_INTERESTED' || v.status === 'CLOSED';
  const pickOutcome = (o: string) => { const s = SUGGEST[o] ?? {}; set({ outcome: o, ...(s.status ? { status: s.status } : {}), ...(s.next !== undefined && !['NOT_INTERESTED', 'CLOSED'].includes(s.status ?? '') ? { next: true, ...(s.next === 0 ? fromNow(60) : { day: addDay(today(), s.next), time: '11:00' }) } : { next: false }) }); };
  const save = useAct(() => api(`follow-ups/${item!.id}/${cancel ? 'cancel' : 'complete'}`, { body: cancel ? { remarks: v.remarks } : { outcome: v.outcome || undefined, remarks: v.remarks || undefined, interestLevel: v.interestLevel || undefined, status: v.status || undefined, next: v.next && !closing ? { dueAt: toIso(v.day, v.time), type: v.type } : undefined } }), { ok: cancel ? 'Follow-up cancelled' : 'Follow-up completed', refresh: [...REFRESH, 'home', 'students'], onOk: (r) => { warnOverlap((r as { next?: unknown }).next); onClose(); }, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr({ ...m, dueAt: m['next.dueAt'] ?? m.next ?? '' }); return true; } } });
  const submit = () => { if (closing && !v.remarks.trim()) { setErr({ remarks: 'Write why the enquiry is being closed' }); return; } if (cancel && !v.remarks.trim()) { setErr({ remarks: 'Give a reason' }); return; } save.mutate(); };
  const hidden = new Set<string>(me?.enquiry.hiddenStatuses ?? []);
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title={cancel ? 'Cancel follow-up' : 'Complete follow-up'} description={item?.lead?.name} footer={<><Button variant="outline" onClick={onClose}>Back</Button><Button variant={cancel ? 'danger' : 'primary'} loading={save.isPending} onClick={submit}>{cancel ? 'Cancel follow-up' : 'Save'}</Button></>}>
      {cancel ? <Field label="Reason" required error={err.remarks}><Textarea value={v.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="Why is it no longer needed?" /></Field> : <div className="space-y-4">
        <div><p className="mb-1.5 text-[13px] font-medium">Outcome</p><div role="radiogroup" aria-label="Outcome" className="flex flex-wrap gap-1.5">{OUTCOMES.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={v.outcome === k} onClick={() => pickOutcome(k)} className={`h-8 rounded-full border px-3 text-[13px] font-medium ${v.outcome === k ? 'border-brand bg-brand-soft text-brand-ink' : 'hover:bg-subtle'}`}>{l}</button>)}</div></div>
        <Field label={closing ? 'Reason for closing' : 'Notes'} required={closing} error={err.remarks}><Textarea value={v.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="What did the customer say?" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Interest level"><Select value={v.interestLevel} onChange={(e) => set({ interestLevel: e.target.value })}><option value="">Keep</option>{INTEREST_LEVELS.map((l) => <option key={l} value={l}>{titleCase(l)}</option>)}</Select></Field>
          <Field label="Enquiry status"><Select value={v.status} onChange={(e) => set({ status: e.target.value })}>{ENQUIRY_STATUSES.filter((s) => s !== 'CONVERTED' && (!hidden.has(s) || s === item?.lead?.status)).map((s) => <option key={s} value={s}>{statusName(s)}</option>)}</Select></Field>
        </div>
        {!closing && <div className="rounded-xl border p-3"><Checkbox label="Schedule the next follow-up" checked={v.next} onChange={(e) => set({ next: e.target.checked })} />
          {v.next && <div className="mt-3 space-y-3"><QuickWhen onPick={(day, time) => set({ day, time })} /><WhenFields day={v.day} time={v.time} onDay={(day) => set({ day })} onTime={(time) => set({ time })} error={err.dueAt} /><Field label="Type"><Select value={v.type} onChange={(e) => set({ type: e.target.value })}>{FOLLOW_UP_TYPES.filter((t) => t !== 'MEETING' && t !== 'PAYMENT').map((t) => <option key={t} value={t}>{typeName(t)}</option>)}</Select></Field></div>}</div>}
        {closing && <p className="text-[13px] text-warn-ink">Closing stops every reminder for this enquiry.</p>}
      </div>}
    </Dialog>
  );
}
export const useSnooze = (onOk?: () => void) => useAct<{ id: string; minutes: number }>(({ id, minutes }) => api(`follow-ups/${id}/snooze`, { body: { minutes } }), { ok: (_, v) => `You will be reminded again in ${v.minutes} minutes`, refresh: ['follow-ups', 'students', 'notifications'], onOk });
