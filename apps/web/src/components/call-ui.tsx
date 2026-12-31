'use client';
import { Avatar, Button, cn, Dialog, Popover } from '@nexzware/ui';
import { ArrowUpRight, CornerUpRight, Mic, MicOff, Pause, Phone, PhoneIncoming, PhoneOff, Play, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useAct, useDirectory, useMe } from '@/lib/api';
import { useCallSeconds, useControl, useDesk, useDismissCall } from '@/lib/desk';
import { formatDuration, label } from '@/lib/format';
import type { ActiveCall } from '@/lib/types';

const BARS = [10, 14, 20, 34, 58, 40, 16, 12, 30, 52, 74, 100, 78, 56, 34, 18, 26, 46, 66, 44, 22, 14, 10, 14];
export function Wave({ still, className }: { still?: boolean; className?: string }) {
  return <div aria-hidden data-still={still || undefined} className={cn('nx-wave flex h-20 items-center gap-[5px]', className)}>{BARS.map((h, i) => <span key={i} className="w-1 rounded-full bg-gradient-to-b from-[#1fb6ff] to-[#1272ff]" style={{ height: `${h}%`, animationDelay: `${(i * 137) % 900}ms` }} />)}</div>;
}

const STATE: Record<string, string> = { DIALING: 'Dialing', RINGING: 'Ringing', CONNECTED: 'Live call', ON_HOLD: 'On hold', TRANSFERRING: 'Transferring', AFTER_CALL_WORK: 'Call ended' };
export const callStateLabel = (s: string) => STATE[s] ?? label(s);

export function TransferButton({ call, className }: { call: ActiveCall; className?: string }) {
  const [open, setOpen] = useState(false);
  const { data: people } = useDirectory(), { data: me } = useMe();
  const go = useAct((userId: string) => api(`calls/${call.id}/transfer`, { body: { userId } }), { ok: 'Call transferred. Save the outcome to finish.', refresh: ['calls', 'call-desk', 'me'], onOk: () => setOpen(false) });
  const cap = me?.telephony.capabilities, free = (people ?? []).filter((p) => p.status === 'AVAILABLE' && p.id !== me?.user.id && ['TELECALLER', 'TEAM_LEADER', 'SALES_EXECUTIVE', 'CUSTOMER_SUPPORT'].includes(p.role));
  const ready = cap?.transfer && (call.state === 'CONNECTED' || call.state === 'ON_HOLD');
  return (
    <Popover label="Transfer call" open={open} onOpenChange={setOpen} align="center" className="w-72 p-2" trigger={<Button variant="glass" className={className} disabled={!ready} title={cap?.transfer ? undefined : cap?.note}><CornerUpRight className="size-[18px]" />Transfer</Button>}>
      <p className="px-2 pt-1 pb-2 text-sm font-semibold">Transfer to an available colleague</p>
      {free.length === 0 && <p className="px-2 pb-2 text-[13px] text-muted">Nobody is available right now.</p>}
      <div className="max-h-64 overflow-y-auto">{free.map((p) => <button key={p.id} type="button" disabled={go.isPending} onClick={() => go.mutate(p.id)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-subtle"><Avatar name={p.name} className="size-8" /><span className="min-w-0"><span className="block truncate text-sm font-medium">{p.name}</span><span className="block truncate text-xs text-muted">{p.roleName}{p.languages.length ? ` · ${p.languages.join(', ')}` : ''}</span></span></button>)}</div>
    </Popover>
  );
}

/** Keeps the running call in view on every page except the Call Desk itself. */
export function ActiveCallBar({ call, skew }: { call: ActiveCall | null; skew: number }) {
  const path = usePathname(), ctl = useControl(), { data: me } = useMe(), sec = useCallSeconds(call, skew);
  const dismiss = useDismissCall(), [confirm, setConfirm] = useState(false), drafts = useDesk((s) => s.drafts);
  if (!call || path.startsWith('/call-desk') || (call.direction === 'INBOUND' && call.state === 'RINGING')) return null;
  const cap = me?.telephony.capabilities, act = (action: Parameters<typeof ctl.mutate>[0]['action']) => ctl.mutate({ id: call.id, action });
  const talking = call.state === 'CONNECTED' || call.state === 'ON_HOLD', done = call.state === 'AFTER_CALL_WORK', href = call.leadId ? `/call-desk?lead=${call.leadId}` : '/call-desk';
  const draft = call.leadId ? drafts[call.leadId] : undefined, unsaved = !!(draft && (draft.notes?.trim() || draft.outcome));
  const close = () => dismiss.mutate(call.id, { onSuccess: () => { setConfirm(false); if (call.leadId) useDesk.getState().clearDraft(call.leadId); } });
  return (
    <div role="region" aria-label="Current call" className="bg-navy text-white">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 lg:px-6">
        <span className="flex items-center gap-2 text-sm"><span className={cn('size-2.5 rounded-full', done ? 'bg-warn' : call.state === 'ON_HOLD' ? 'bg-warn' : 'bg-[#22c55e]')} />{callStateLabel(call.state)}</span>
        <Link href={href} className="min-w-0 truncate font-semibold hover:underline">{call.lead?.name ?? call.phone}</Link>
        <span className="tnum text-sm">{formatDuration(sec)}</span>
        
        <div className="ml-auto flex items-center gap-2">
          {talking && <><Button variant="glass" size="icon-sm" aria-label={call.muted ? 'Unmute' : 'Mute'} title={cap?.mute ? undefined : cap?.note} disabled={!cap?.mute || call.state !== 'CONNECTED'} onClick={() => act(call.muted ? 'unmute' : 'mute')}>{call.muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}</Button>
            <Button variant="glass" size="icon-sm" aria-label={call.state === 'ON_HOLD' ? 'Resume' : 'Hold'} title={cap?.hold ? undefined : cap?.note} disabled={!cap?.hold} onClick={() => act(call.state === 'ON_HOLD' ? 'resume' : 'hold')}>{call.state === 'ON_HOLD' ? <Play className="size-4" /> : <Pause className="size-4" />}</Button></>}
          {!done && <Button variant="danger" size="sm" disabled={!cap?.hangup || ctl.isPending} title={cap?.hangup ? undefined : cap?.note} onClick={() => act('end')}><PhoneOff className="size-4" />End</Button>}
          {(!done || call.leadId) && <Link href={href} className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-white px-3 text-[13px] font-medium text-[#0b1f46]">{done ? 'Save outcome' : 'Open Call Desk'}<ArrowUpRight className="size-4" /></Link>}
          {done && <Button variant="glass" size="icon-sm" aria-label="Close ended call" title="Close without saving an outcome" disabled={dismiss.isPending} onClick={() => (unsaved || call.leadId ? setConfirm(true) : close())}><X className="size-4" /></Button>}
        </div>
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm} title="Close this call without an outcome?"
        description={unsaved ? 'Your unsaved outcome notes for this call will be discarded.' : 'The call stays in the call history, but no outcome will be recorded for it.'}
        footer={<><Button variant="outline" onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" loading={dismiss.isPending} onClick={close}>Close call</Button></>} />
    </div>
  );
}

export function IncomingCall({ call }: { call: ActiveCall | null }) {
  const ctl = useControl(), router = useRouter();
  if (!call || call.direction !== 'INBOUND' || call.state !== 'RINGING') return null;
  const name = call.lead?.name ?? 'Unknown caller';
  return (
    <div role="alertdialog" aria-label={`Incoming call from ${name}`} className="animate-in fixed top-20 left-1/2 z-[60] w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 rounded-2xl bg-navy p-5 text-white shadow-pop">
      <div className="flex items-center gap-4"><span className="flex size-12 animate-[nx-ring_1.2s_infinite] items-center justify-center rounded-full bg-[#16a34a]"><PhoneIncoming className="size-6" /></span>
        <div className="min-w-0"><p className="flex items-center gap-2 text-[13px] text-white/80">Incoming call</p><p className="truncate text-lg font-semibold">{name}</p><p className="tnum truncate text-sm text-white/80">{call.lead?.company ? `${call.lead.company} · ` : ''}{call.phone}</p></div></div>
      <div className="mt-4 grid grid-cols-2 gap-3"><Button variant="danger" disabled={ctl.isPending} onClick={() => ctl.mutate({ id: call.id, action: 'decline' })}><PhoneOff className="size-4" />Decline</Button>
        <Button className="bg-[#15803d] hover:bg-[#166534]" disabled={ctl.isPending} onClick={() => ctl.mutate({ id: call.id, action: 'accept' }, { onSuccess: () => router.push(call.leadId ? `/call-desk?lead=${call.leadId}` : '/call-desk') })}><Phone className="size-4" />Accept</Button></div>
    </div>
  );
}
