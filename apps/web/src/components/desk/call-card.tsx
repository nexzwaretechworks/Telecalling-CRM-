'use client';
import { Button, buttonClass, cn, Input, Menu, MenuItem, MenuLabel, Popover, Skeleton } from '@nexzware/ui';
import { normalizePhone } from '@nexzware/shared';
import { ChevronDown, Delete, Grid3x3, Mic, MicOff, Pause, Phone, PhoneCall, PhoneIncoming, PhoneOff, Play } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, useAct, useCan, useMe } from '@/lib/api';
import { useCallSeconds, useControl, useDesk, useStartCall, type Scenario } from '@/lib/desk';
import { dialable, formatDuration, isMasked } from '@/lib/format';
import type { ActiveCall, CallRow, DeskLead, LeadPage } from '@/lib/types';
import { callStateLabel, TransferButton, Wave } from '../call-ui';
import { LeadFormDialog } from '../lead-ui';

const REASONS: Record<string, string> = { 'no-answer': 'No answer', busy: 'The line was busy', network: 'Network problem', cancelled: 'You cancelled the call', declined: 'You declined the call' };
const SCENARIOS: [Scenario, string][] = [['answer', 'Customer answers'], ['no_answer', 'No answer'], ['busy', 'Line is busy'], ['fail', 'Network failure']];
export function CallCard({ empty, lead, call, skew, lastCall, onPick }: { empty?: boolean; lead: DeskLead | null; call: ActiveCall | null; skew: number; lastCall: CallRow | null; onPick: (id: string) => void }) {
  const { data: me } = useMe(), ctl = useControl(), start = useStartCall(), sec = useCallSeconds(call, skew), cap = me?.telephony.capabilities, connected = me?.telephony.connected !== false, demo = connected && !!me?.telephony.isSimulated;
  const scenario = useDesk((s) => s.scenario), setScenario = useDesk((s) => s.setScenario);
  const incoming = useAct(() => api('calls/simulate-incoming', { body: { leadId: lead?.id } }), { refresh: ['calls'] });
  const state = call?.state ?? null, talking = state === 'CONNECTED' || state === 'ON_HOLD', wrap = state === 'AFTER_CALL_WORK';
  const other = !!call && !!lead && call.leadId !== lead.id;
  const canCall = !!lead && !call && !lead.doNotCall && !lead.phoneInvalid && !start.isPending;
  const act = (action: Parameters<typeof ctl.mutate>[0]['action']) => call && ctl.mutate({ id: call.id, action });
  const why = !lead ? '' : lead.doNotCall ? 'This customer is on the do-not-call list.' : lead.phoneInvalid ? 'This number is marked as wrong.' : '';
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const k = e.code;
      if (k === 'KeyC' && canCall && connected) { e.preventDefault(); start.mutate({ leadId: lead!.id }); }
      if (!call) return;
      if (k === 'KeyM' && state === 'CONNECTED' && cap?.mute) { e.preventDefault(); act(call.muted ? 'unmute' : 'mute'); }
      if (k === 'KeyH' && talking && cap?.hold) { e.preventDefault(); act(state === 'ON_HOLD' ? 'resume' : 'hold'); }
      if (k === 'KeyE' && !wrap && cap?.hangup) { e.preventDefault(); act('end'); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  });
  const name = call ? call.lead?.name ?? 'Unknown caller' : lead?.name, phone = call?.phone ?? lead?.phone;
  const dot = !call ? (lastCall ? 'bg-bad' : 'bg-white/50') : state === 'CONNECTED' ? 'bg-[#22c55e]' : wrap ? 'bg-white/60' : 'bg-warn';
  const title = call ? (state === 'RINGING' && call.direction === 'INBOUND' ? 'Incoming call' : callStateLabel(call.state)) : lastCall ? 'Not connected' : lead ? 'Ready to call' : 'No enquiry selected';
  const btn = 'h-12 min-w-0 flex-1 basis-[6.5rem] gap-2 px-2.5 text-[14px]';
  return (
    <section aria-label="Call" className="@container shrink-0 rounded-[14px] bg-gradient-to-br from-[#04122e] via-[#06193f] to-[#0a2a66] p-4 text-white shadow-card xl:p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2.5 text-[15px]" role="status"><span className={cn('size-3.5 rounded-full', dot, state === 'RINGING' && 'animate-pulse')} />{title}{call?.muted && <span className="rounded bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold">MUTED</span>}</p>
        <p className="tnum text-xl font-semibold" aria-label="Call time">{call?.connectedAt ? formatDuration(sec) : lastCall?.talkSeconds ? formatDuration(lastCall.talkSeconds) : '00:00'}</p>
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <div className="min-w-0">{name ? <p className="truncate text-2xl font-bold tracking-tight xl:text-[28px]">{name}</p> : empty ? <p className="text-xl font-semibold">Choose an enquiry to call</p> : <Skeleton className="h-8 w-44 bg-white/15" />}{empty && !phone ? <p className="mt-1 text-[15px] text-white/80">Select one from the queue, or use the dial pad.</p> : <p className="tnum mt-1 flex items-center gap-2 text-base text-white/90 xl:text-[17px]"><Phone className="size-[18px]" aria-hidden />{phone ?? ''}</p>}</div>
        <Wave still={state !== 'CONNECTED'} className="hidden h-[84px] shrink-0 @md:flex" />
      </div>
      {other && !wrap && <p className="mt-2 text-[13px] text-white/80">You are viewing {lead!.name}. <button type="button" className="font-semibold underline" onClick={() => onPick(call!.leadId!)}>Go to the caller</button></p>}
      {!call && lastCall && <p className="mt-2 text-[13px] text-white/85">{REASONS[lastCall.failureReason ?? ''] ?? lastCall.failureReason ?? 'The call ended before it connected'}. Save the outcome, or call again.</p>}
      {!call && why && <p className="mt-2 text-[13px] text-[#ffc9c9]">{why}</p>}
      {wrap && <p className="mt-2 text-[13px] text-white/85">Save the outcome to finish{other ? <>. <button type="button" className="font-semibold underline" onClick={() => onPick(call!.leadId!)}>Open {call!.lead?.name}</button></> : ' and take the next call.'}</p>}
      <div className="mt-5 flex flex-wrap gap-2.5 xl:gap-3">
        {talking ? <>
          <Button variant="glass" className={btn} aria-pressed={call!.muted} disabled={!cap?.mute || state !== 'CONNECTED' || ctl.isPending} title={cap?.mute ? 'Alt+M' : cap?.note} onClick={() => act(call!.muted ? 'unmute' : 'mute')}>{call!.muted ? <Mic className="size-[18px]" /> : <MicOff className="size-[18px]" />}{call!.muted ? 'Unmute' : 'Mute'}</Button>
          <Button variant="glass" className={btn} aria-pressed={state === 'ON_HOLD'} disabled={!cap?.hold || ctl.isPending} title={cap?.hold ? 'Alt+H' : cap?.note} onClick={() => act(state === 'ON_HOLD' ? 'resume' : 'hold')}>{state === 'ON_HOLD' ? <Play className="size-[18px]" /> : <Pause className="size-[18px]" />}{state === 'ON_HOLD' ? 'Resume' : 'Hold'}</Button>
          <TransferButton call={call!} className={btn} />
          <Button variant="danger" className={cn(btn, 'font-semibold')} disabled={!cap?.hangup || ctl.isPending} title={cap?.hangup ? 'Alt+E' : cap?.note} onClick={() => act('end')}><Phone className="size-[18px] rotate-[135deg] fill-current" strokeWidth={1} />End call</Button>
        </> : call && !wrap ? <Button variant="danger" className="h-12 flex-1" disabled={!cap?.hangup || ctl.isPending} title={cap?.hangup ? 'Alt+E' : cap?.note} onClick={() => act(call.direction === 'INBOUND' ? 'decline' : 'end')}><PhoneOff className="size-[18px]" />{call.direction === 'INBOUND' ? 'Decline' : 'Cancel call'}</Button>
          : <>
            {!connected ? (lead && !lead.doNotCall && !lead.phoneInvalid && lead.phone && !isMasked(lead.phone) ? <a href={`tel:+${dialable(lead.phone)}`} className={cn(buttonClass({}), 'h-12 flex-[2] basis-40 bg-[#15803d] text-[15px] font-semibold text-white hover:bg-[#166534]')} title="Calling from the CRM is not connected yet. This opens your phone's dialler."><PhoneCall className="size-[18px]" />Dial on your phone</a> : <p className="flex-[2] basis-40 self-center text-[13px] text-white/80">Calling from the CRM is not connected yet.</p>) : <Button className="h-12 flex-[2] basis-40 bg-[#15803d] text-[15px] font-semibold hover:bg-[#166534]" disabled={!canCall} loading={start.isPending} title="Alt+C" onClick={() => start.mutate({ leadId: lead!.id })}><PhoneCall className="size-[18px]" />{lastCall ? 'Call again' : 'Start call'}</Button>}
            {connected && <DialPad onPick={onPick} />}
            {demo && <Menu align="end" trigger={<Button variant="glass" className="h-12 px-3 text-[13px]" aria-label="Demo call options">Demo<ChevronDown className="size-4" /></Button>}><MenuLabel>What the simulated customer does</MenuLabel>{SCENARIOS.map(([k, t]) => <MenuItem key={k} onSelect={() => setScenario(k)}><span className={cn('size-2 rounded-full', scenario === k ? 'bg-brand' : 'bg-line-strong')} />{t}</MenuItem>)}<MenuLabel>Incoming</MenuLabel><MenuItem disabled={!!call} onSelect={() => incoming.mutate()}><PhoneIncoming />Simulate an incoming call</MenuItem></Menu>}
          </>}
      </div>
      {cap && !cap.mute && <p className="mt-3 text-xs text-white/75">{cap.note}</p>}
    </section>
  );
}

/** Finds the lead behind a typed number. Calls always belong to a lead, so an unknown number is added first. */
function DialPad({ onPick }: { onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false), [n, setN] = useState(''), [add, setAdd] = useState(false), can = useCan();
  const find = useAct(() => api<LeadPage>(`leads?pageSize=2&search=${encodeURIComponent(n.replace(/\D/g, '').slice(-10))}`), { onOk: (r) => { if (r.items[0]) { onPick(r.items[0].id); setOpen(false); setN(''); toast.success(`${r.items[0].name} selected`); } else if (can('leads.create')) setAdd(true); else toast.info('No customer has this number.'); } });
  const ok = normalizePhone(n) !== null;
  return <>
    <Popover label="Dial pad" align="center" open={open} onOpenChange={setOpen} className="w-64 p-4" trigger={<Button variant="glass" className="h-12 flex-1 basis-24 px-3 text-[14px]"><Grid3x3 className="size-[18px]" />Dial pad</Button>}>
      <div className="relative"><Input aria-label="Phone number" inputMode="tel" placeholder="+91" value={n} onChange={(e) => setN(e.target.value.replace(/[^\d+*# ]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter' && ok) find.mutate(); }} className="tnum h-11 pr-10 text-center text-lg" /><button type="button" aria-label="Delete last digit" onClick={() => setN(n.slice(0, -1))} className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted hover:bg-subtle"><Delete className="size-5" /></button></div>
      <div className="mt-3 grid grid-cols-3 gap-2">{[...'123456789*0#'].map((d) => <button key={d} type="button" onClick={() => setN(n + d)} className="h-11 rounded-[10px] border text-lg font-medium hover:bg-subtle">{d}</button>)}</div>
      <Button className="mt-3 w-full" disabled={!ok} loading={find.isPending} onClick={() => find.mutate()}>Find customer</Button>
      <p className="mt-2 text-xs text-muted">Opens the customer with this number, or lets you add a new enquiry.</p>
    </Popover>
    <LeadFormDialog open={add} onOpenChange={setAdd} phone={n} onSaved={(l) => { setOpen(false); setN(''); onPick(l.id); }} />
  </>;
}
