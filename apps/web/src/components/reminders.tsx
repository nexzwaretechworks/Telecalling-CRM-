'use client';
import { Badge, Button, buttonClass, Menu, MenuItem } from '@nexzware/ui';
import { AlarmClock, CalendarClock, Check, ChevronLeft, ChevronRight, Phone, User, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useAct, useCan, useGet, useMe } from '@/lib/api';
import { useActiveCall, useStartCall } from '@/lib/desk';
import { ago, dialable, fmtRelative, isMasked, label, tone } from '@/lib/format';
import type { FollowUpDetail, Notice, Timeline } from '@/lib/types';
import { CompleteDialog, RescheduleDialog, useSnooze, type FuLite } from './follow-up-ui';

const KINDS: Record<string, string> = { FOLLOW_UP_REMINDER: 'Upcoming follow-up', FOLLOW_UP_DUE: 'Follow-up due now', FOLLOW_UP_OVERDUE: 'Follow-up overdue' };
/** Shows recent unread reminders. It never blocks the page, so an agent can finish what they are typing. */
export function ReminderPopup() {
  const { data } = useGet<{ items: Notice[] }>('notifications?pageSize=30', { refetchInterval: 60_000 });
  const [i, setI] = useState(0), [closed, setClosed] = useState<string[]>([]), [resched, setResched] = useState<FuLite | null>(null), [done, setDone] = useState<FuLite | null>(null);
  const byFollowUp = new Map<string, Notice>();
  for (const n of data?.items ?? []) if (KINDS[n.type] && !n.readAt && n.data?.followUpId && Date.now() - new Date(n.createdAt).getTime() < 2 * 3_600_000 && !byFollowUp.has(n.data.followUpId)) byFollowUp.set(n.data.followUpId, n);
  const list = [...byFollowUp.values()].filter((n) => !closed.includes(n.id)), n = list[Math.min(i, list.length - 1)];
  const read = useAct((id: string) => api(`notifications/${id}/read`, { method: 'POST' }), { refresh: ['notifications', 'me'] });
  const dismiss = (x: Notice) => { setClosed((c) => [...c, x.id]); read.mutate(x.id); };
  return <>
    {n && <ReminderCard key={n.id} n={n} at={Math.min(i, list.length - 1)} count={list.length} move={(d) => setI((x) => (Math.min(x, list.length - 1) + d + list.length) % list.length)} dismiss={() => dismiss(n)} onReschedule={setResched} onComplete={setDone} />}
    <RescheduleDialog item={resched} onClose={() => { setResched(null); }} />
    <CompleteDialog item={done} onClose={() => { setDone(null); }} />
  </>;
}
function ReminderCard({ n, at, count, move, dismiss, onReschedule, onComplete }: { n: Notice; at: number; count: number; move: (d: number) => void; dismiss: () => void; onReschedule: (f: FuLite) => void; onComplete: (f: FuLite) => void }) {
  const can = useCan(), connected = useMe().data?.telephony.connected !== false, router = useRouter(), { call } = useActiveCall(can('calls.make')), start = useStartCall(), snooze = useSnooze(dismiss);
  const { data: f } = useGet<FollowUpDetail>(`follow-ups/${n.data!.followUpId}`), { data: tl } = useGet<Timeline>(f ? `leads/${f.leadId}/timeline` : null);
  if (!f || f.status === 'COMPLETED' || f.status === 'CANCELLED') return null;
  const last = tl?.find((a) => ['OUTCOME', 'NOTE', 'ENQUIRY'].includes(a.type) && a.body);
  return (
    <section aria-label="Follow-up reminder" aria-live="assertive" className="animate-in fixed right-4 bottom-4 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-2xl border bg-card p-4 shadow-pop">
      <div className="flex items-center gap-2"><span className="flex size-9 items-center justify-center rounded-full bg-brand-soft text-brand-ink"><AlarmClock className="size-5" /></span>
        <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{KINDS[n.type]}</p><p className="text-xs text-muted">{ago(n.createdAt)}</p></div>
        {count > 1 && <div className="flex items-center text-xs text-muted"><Button variant="ghost" size="icon-sm" aria-label="Previous reminder" onClick={() => move(-1)}><ChevronLeft className="size-4" /></Button><span className="tnum">{at + 1}/{count}</span><Button variant="ghost" size="icon-sm" aria-label="Next reminder" onClick={() => move(1)}><ChevronRight className="size-4" /></Button></div>}
        <Button variant="ghost" size="icon-sm" aria-label="Dismiss reminder" onClick={dismiss}><X className="size-4" /></Button></div>
      <div className="mt-3 flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{f.lead.name}</p><p className="tnum truncate text-[13px] text-muted">{[f.lead.company, f.lead.phone].filter(Boolean).join(' · ')}</p></div><Badge tone={tone(f.priority)}>{label(f.priority)}</Badge></div>
      <dl className="mt-3 space-y-1.5 text-[13px]"><div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">Time</dt><dd className="font-medium">{fmtRelative(f.dueAt)}</dd></div>{f.notes && <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">Reason</dt><dd className="line-clamp-2">{f.notes}</dd></div>}{last && <div className="flex gap-2"><dt className="w-20 shrink-0 text-muted">Last time</dt><dd className="line-clamp-2">{last.body}</dd></div>}</dl>
      <div className="mt-4 grid grid-cols-2 gap-2">
        {!connected && f.type === 'CALL' && !f.lead.doNotCall && f.lead.phone && !isMasked(f.lead.phone) ? <a href={`tel:+${dialable(f.lead.phone)}`} className={buttonClass({ size: 'sm' })}><Phone className="size-4" />Dial</a> : connected && can('calls.make') && f.type === 'CALL' ? <Button size="sm" disabled={!!call || f.lead.doNotCall || start.isPending} title={call ? 'Finish your current call first' : undefined} onClick={() => start.mutate({ leadId: f.leadId }, { onSuccess: () => { dismiss(); router.push(`/call-desk?lead=${f.leadId}`); } })}><Phone className="size-4" />Call now</Button> : <Button size="sm" onClick={() => { dismiss(); router.push(`/leads/${f.leadId}`); }}>Open</Button>}
        <Button size="sm" variant="outline" onClick={() => onReschedule(f)}><CalendarClock className="size-4" />Reschedule</Button>
        <Menu align="start" trigger={<Button size="sm" variant="outline"><AlarmClock className="size-4" />Snooze</Button>}>{[5, 10, 15, 30].map((m) => <MenuItem key={m} onSelect={() => snooze.mutate({ id: f.id, minutes: m })}>{m} minutes</MenuItem>)}</Menu>
        <Button size="sm" variant="outline" onClick={() => onComplete(f)}><Check className="size-4" />Complete</Button>
      </div>
      <Link href={`/leads/${f.leadId}`} onClick={dismiss} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-ink hover:underline"><User className="size-4" />View customer</Link>
    </section>
  );
}
