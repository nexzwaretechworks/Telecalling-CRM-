'use client';
import { Button, Card, Checkbox, cn, Field, Input, Segmented, Select, Textarea } from '@nexzware/ui';
import { LANGUAGES, OUTCOME_RULES, type Outcome } from '@nexzware/shared';
import { Ban, CalendarDays, Check, ChevronDown, FileText, Hash, Languages, MonitorPlay, PhoneCall, PhoneMissed, PowerOff, ThumbsUp, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, fieldErrors, useAct, useDirectory, useMe } from '@/lib/api';
import { useDesk, type Draft } from '@/lib/desk';
import { addDay, fmtShort, toIso, today } from '@/lib/format';
import type { ActiveCall, DeskLead } from '@/lib/types';
import { PRIORITY_OPTIONS, WhenFields } from '../follow-up-ui';

const MAIN: [Outcome, LucideIcon, string][] = [['INTERESTED', ThumbsUp, 'text-ok'], ['CALL_BACK', CalendarDays, 'text-brand-ink'], ['NO_ANSWER', PhoneMissed, 'text-bad'], ['BUSY', PhoneCall, 'text-warn'], ['NOT_INTERESTED', Ban, 'text-violet'], ['DO_NOT_CALL', Ban, 'text-muted']];
const MORE: [Outcome, LucideIcon, string][] = [['DEMO_REQUESTED', MonitorPlay, 'text-violet'], ['QUOTATION_REQUESTED', FileText, 'text-brand-ink'], ['WRONG_NUMBER', Hash, 'text-bad'], ['SWITCHED_OFF', PowerOff, 'text-warn'], ['LANGUAGE_ISSUE', Languages, 'text-ok']];
const REASONS = ['Price is too high', 'Already has a vendor', 'No requirement now', 'Not the decision maker', 'Requirement not a fit', 'Other'];
const START: Omit<Draft, 'day'> = { outcome: 'CALL_BACK', notes: '', time: '11:00', priority: 'NORMAL', remind: true, reason: '', value: '', language: '', duration: '45', ownerId: '', location: '' };

export function OutcomePanel({ lead, call, lastCallId, busyElsewhere, onNext, onSaved }: { lead: DeskLead | null; call: ActiveCall | null; lastCallId?: string; busyElsewhere: boolean; onNext: () => void; onSaved: () => void }) {
  const { data: me } = useMe(), { data: people } = useDirectory();
  const saved = useDesk((s) => (lead ? s.drafts[lead.id] : undefined)), { setDraft, clearDraft, setLast } = useDesk.getState();
  const d: Draft = { ...START, day: addDay(today(), 1), language: lead?.language ?? '', value: lead?.budget ? String(Number(lead.budget)) : '', ...saved };
  const set = (p: Partial<Draft>) => { if (lead) setDraft(lead.id, p); setErr({}); };
  const [err, setErr] = useState<Record<string, string>>({}), [more, setMore] = useState(() => MORE.some(([o]) => o === saved?.outcome)), rule = OUTCOME_RULES[d.outcome], [custom, setCustom] = useState(false);
  const callId = call?.id ?? lastCallId, alreadySaved = !!call?.outcome, live = !!call && call.state !== 'AFTER_CALL_WORK', ringing = call?.state === 'DIALING' || call?.state === 'RINGING';
  const auto = rule.followUp === 'auto', showWhen = rule.followUp === 'required' || (auto && custom) || !!rule.meeting;
  const save = useAct<{ next: boolean }, { message: string; overlaps?: { title: string; startAt: string }[] }>(() => {
    const at = showWhen ? toIso(d.day, d.time) : undefined;
    return api('call-desk/outcome', { body: { leadId: lead!.id, callId, outcome: d.outcome, notes: d.notes, reason: d.reason || undefined, priority: d.priority, remind: d.remind, followUpAt: rule.meeting ? undefined : at, dealValue: ['INTERESTED', 'QUOTATION_REQUESTED', 'DEMO_REQUESTED'].includes(d.outcome) ? d.value : undefined, language: d.outcome === 'LANGUAGE_ISSUE' ? d.language : undefined, meeting: rule.meeting ? { startAt: at, durationMin: d.duration, ownerId: d.ownerId || undefined, location: d.location } : undefined } });
  }, {
    refresh: ['call-desk', 'calls', 'leads', 'follow-ups', 'calendar', 'deals', 'dashboard', 'me', 'notifications'],
    onOk: (r, v) => {
      const when = showWhen ? ` for ${fmtShort(toIso(d.day, d.time))}` : '';
      toast.success(`${r.message}${d.outcome === 'CALL_BACK' ? when : ''}`);
      if (r.overlaps?.length) toast.warning(`This overlaps with ${r.overlaps[0]!.title} at ${fmtShort(r.overlaps[0]!.startAt)}.`, { duration: 8000 });
      clearDraft(lead!.id); if (!live) setLast(null); if (v.next) onNext(); else onSaved();
    },
    onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } },
  });
  const blocked = !lead || alreadySaved || ringing || busyElsewhere;
  const note = alreadySaved ? 'The outcome is saved. End the call when you are done.' : ringing ? 'You can save once the call connects or ends.' : busyElsewhere ? 'Finish your current call before saving another enquiry.' : null;
  const go = (next: boolean) => { if (!blocked && !save.isPending) { setErr({}); save.mutate({ next }); } };
  const ref = useRef(go); useEffect(() => { ref.current = go; });
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.altKey && e.code === 'KeyS') { e.preventDefault(); ref.current(false); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const tile = ([o, I, c]: (typeof MAIN)[number]) => { const on = d.outcome === o; return (
    <button key={o} type="button" role="radio" aria-checked={on} disabled={!lead} onClick={() => set({ outcome: o })} className={cn('flex h-[52px] min-w-0 items-center gap-2.5 rounded-[10px] border px-3 text-left text-[14px] font-medium transition-colors disabled:opacity-60 2xl:h-14 2xl:gap-3 2xl:px-4 2xl:text-[15px]', on ? 'border-brand bg-brand text-white' : 'border-line-strong bg-card hover:bg-subtle')}><I className={cn('size-[22px] shrink-0', on ? 'text-white' : c)} strokeWidth={1.9} aria-hidden /><span className="min-w-0 flex-1 leading-tight">{OUTCOME_RULES[o].label}</span>{on && <span className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-white text-brand"><Check className="size-4 text-[#1246e8]" strokeWidth={3} /></span>}</button>); };
  const main = d.outcome === 'CALL_BACK' ? 'Save follow-up' : rule.meeting ? 'Schedule demo' : 'Save outcome';
  return (
    <Card className="flex min-h-0 flex-col">
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 pt-4 pb-3 xl:px-5">
        <h2 className="text-lg font-bold xl:text-xl">Call outcome</h2>
        <div role="radiogroup" aria-label="Call outcome" className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">{MAIN.map(tile)}</div>
          {more && <div className="grid grid-cols-2 gap-2.5">{MORE.map(tile)}</div>}
        </div>
        <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="flex items-center gap-1.5 text-[13px] font-medium text-brand-ink">{more ? 'Fewer outcomes' : 'More outcomes'}<ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} /></button>
        {rule.reason && <div><p className="mb-1.5 text-[15px] font-semibold">Closing reason</p><Select aria-label="Closing reason" value={REASONS.includes(d.reason) || !d.reason ? d.reason : 'Other'} onChange={(e) => set({ reason: e.target.value })} aria-invalid={!!err.reason}><option value="">Choose a reason</option>{REASONS.map((r) => <option key={r}>{r}</option>)}</Select>{err.reason && <p role="alert" className="mt-1 text-[13px] text-bad-ink">{err.reason}</p>}</div>}
        <div><label htmlFor="desk-notes" className="mb-1.5 block text-[15px] font-semibold">Notes</label><Textarea id="desk-notes" className="min-h-[84px] text-[15px]" placeholder="What did the customer say?" value={d.notes} disabled={!lead} onChange={(e) => set({ notes: e.target.value })} />{err.notes && <p role="alert" className="mt-1 text-[13px] text-bad-ink">{err.notes}</p>}</div>
        {d.outcome === 'DO_NOT_CALL' && <p className="rounded-[10px] bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">This number will be blocked for every future call and campaign, and open follow-ups will be cancelled.</p>}
        {d.outcome === 'WRONG_NUMBER' && <p className="rounded-[10px] bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">The number will be marked invalid and removed from calling queues.</p>}
        {d.outcome === 'LANGUAGE_ISSUE' && <Field label="Customer prefers" error={err.language} hint="The enquiry moves to a colleague who speaks this language."><Select value={d.language} onChange={(e) => set({ language: e.target.value })}><option value="">Choose a language</option>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></Field>}
        {auto && <div className="rounded-[10px] bg-subtle px-3 py-2.5"><p className="text-[13px] text-muted">A retry is scheduled automatically within calling hours.</p><Checkbox className="mt-1 text-[13px]" label="Choose the retry time myself" checked={custom} onChange={(e) => setCustom(e.target.checked)} /></div>}
        {['INTERESTED', 'QUOTATION_REQUESTED', 'DEMO_REQUESTED'].includes(d.outcome) && <Field label="Expected value (₹)" error={err.dealValue}><Input inputMode="decimal" value={d.value} onChange={(e) => set({ value: e.target.value })} /></Field>}
        {showWhen && <div><p className="mb-1.5 text-[15px] font-semibold">{rule.meeting ? 'Demo date and time' : 'Follow-up'}</p><WhenFields dayLabel={rule.meeting ? 'Demo date' : 'Follow-up date'} timeLabel={rule.meeting ? 'Demo time' : 'Follow-up time'} day={d.day} time={d.time} onDay={(day) => set({ day })} onTime={(time) => set({ time })} error={err.followUpAt ?? err.meeting ?? err['meeting.startAt']} /></div>}
        {rule.meeting && <div className="grid grid-cols-2 gap-3"><Field label="Duration"><Select value={d.duration} onChange={(e) => set({ duration: e.target.value })}>{[30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} minutes</option>)}</Select></Field><Field label="Telecaller"><Select value={d.ownerId} onChange={(e) => set({ ownerId: e.target.value })}><option value="">Choose for me</option>{people?.filter((p) => p.role === 'SALES_EXECUTIVE').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field><Field label="Meeting link or place" className="col-span-2"><Input value={d.location} onChange={(e) => set({ location: e.target.value })} /></Field></div>}
        {showWhen && !rule.meeting && <><div><p className="mb-1.5 text-[15px] font-semibold">Priority</p><Segmented label="Priority" value={d.priority} onChange={(priority) => set({ priority })} options={PRIORITY_OPTIONS} /></div>
          <Checkbox className="text-[15px]" label={`Remind me ${me?.followUp.reminderMinutes ?? 15} minutes before`} checked={d.remind} onChange={(e) => set({ remind: e.target.checked })} /></>}
      </div>
      <div className="px-4 pt-1 pb-3 xl:px-5">
        {(note || err['']) && <p role="status" className="mb-2 text-[13px] text-muted">{note ?? err['']}</p>}
        <Button size="lg" className="h-[52px] w-full text-base" disabled={blocked} loading={save.isPending} title="Alt+S" onClick={() => go(false)}>{main}</Button>
        <Button variant="ghost" size="sm" className="mt-1.5 w-full text-brand-ink" disabled={blocked || live} title={live ? 'End the call first' : undefined} onClick={() => go(true)}>Save and next enquiry</Button>
      </div>
    </Card>
  );
}
