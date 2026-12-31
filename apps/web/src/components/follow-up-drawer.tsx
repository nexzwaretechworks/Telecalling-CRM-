'use client';
import { Badge, Button, buttonClass, Dialog, ErrorState, Field, Menu, MenuItem, Select, Skeleton } from '@nexzware/ui';
import { AlarmClock, CalendarClock, Check, Phone, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, useAct, useCan, useDirectory, useGet } from '@/lib/api';
import { fmtRelative, fmtShort, label, tone } from '@/lib/format';
import type { FollowUpDetail } from '@/lib/types';
import { CompleteDialog, RescheduleDialog, useSnooze } from './follow-up-ui';

const KIND: Record<string, string> = { PRE: 'Reminder before', DUE: 'Reminder when due', OVERDUE: 'Marked overdue', ESCALATION: 'Escalate to the team leader', ESCALATION_2: 'Escalate to management' };
export function FollowUpDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const can = useCan(), { data: f, error } = useGet<FollowUpDetail>(id ? `follow-ups/${id}` : null), { data: people } = useDirectory(), snooze = useSnooze();
  const [act, setAct] = useState<'move' | 'done' | 'cancel' | null>(null), open = !!f && ['PENDING', 'OVERDUE'].includes(f.status);
  const reassign = useAct((userId: string) => api(`follow-ups/${id}/reassign`, { body: { userId } }), { ok: 'Follow-up reassigned', refresh: ['follow-ups', 'students', 'calendar'] });
  const shown = f?.id === id ? f : undefined;
  return <><Dialog side open={!!id} onOpenChange={(o) => !o && onClose()} title={shown ? shown.lead.name : 'Follow-up'} description={shown && [shown.lead.company, shown.lead.phone, shown.code].filter(Boolean).join(' · ')}>
    {error ? <ErrorState message={error.message} /> : !shown ? <Skeleton className="h-64" /> : <div className="space-y-5">
      <div className="rounded-xl bg-subtle p-4"><div className="flex flex-wrap items-center gap-2"><Badge tone={tone(shown.status)}>{label(shown.status)}</Badge><Badge tone={tone(shown.priority)}>{label(shown.priority)} priority</Badge>{shown.escalatedAt && <Badge tone="bad">Escalated</Badge>}{shown.rescheduleCount > 0 && <Badge tone="violet">Rescheduled {shown.rescheduleCount === 1 ? 'once' : `${shown.rescheduleCount} times`}</Badge>}</div><p className="mt-3 text-lg font-semibold">{fmtRelative(shown.dueAt)}</p><p className="text-[13px] text-muted">{label(shown.type)}, {shown.durationMin} minutes, with {shown.assignedTo.name}</p>{shown.previousDueAt && <p className="text-[13px] text-muted">Before: {fmtShort(shown.previousDueAt)}{shown.rescheduleReason && ` (${shown.rescheduleReason})`}</p>}{shown.notes && <p className="mt-2 text-sm whitespace-pre-line">{shown.notes}</p>}{shown.completionRemarks && <p className="mt-2 text-sm">Remarks: {shown.completionRemarks}</p>}</div>
      <div className="flex flex-wrap gap-2">{open && <>{can('calls.make') && !shown.lead.doNotCall && <Link className={buttonClass()} href={`/call-desk?lead=${shown.leadId}`}><Phone className="size-4" />Call now</Link>}<Button variant="outline" onClick={() => setAct('move')}><CalendarClock className="size-4" />Reschedule</Button><Menu align="start" trigger={<Button variant="outline"><AlarmClock className="size-4" />Snooze</Button>}>{[5, 10, 15, 30, 60].map((m) => <MenuItem key={m} onSelect={() => snooze.mutate({ id: shown.id, minutes: m })}>{m} minutes</MenuItem>)}</Menu><Button variant="outline" onClick={() => setAct('done')}><Check className="size-4" />Complete</Button><Button variant="ghost" className="text-bad-ink" onClick={() => setAct('cancel')}><X className="size-4" />Cancel</Button></>}<Link className={buttonClass({ variant: 'ghost' })} href={`/leads/${shown.leadId}`}>View customer</Link></div>
      {open && can('followups.reassign') && <Field label="Assigned to"><Select value={shown.assignedToId} disabled={reassign.isPending} onChange={(e) => reassign.mutate(e.target.value)}>{people?.filter((p) => p.mine || p.id === shown.assignedToId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.roleName})</option>)}</Select></Field>}
      <section><h3 className="mb-2 font-semibold">Reminders</h3><ul className="space-y-1.5 text-[13px]">{shown.reminders.filter((r) => r.status !== 'CANCELLED').map((r) => <li key={r.id} className="flex justify-between gap-3"><span>{KIND[r.kind]}</span><span className="text-muted">{fmtShort(r.fireAt)}, {r.status === 'SENT' ? 'done' : 'waiting'}</span></li>)}{!shown.reminders.some((r) => r.status !== 'CANCELLED') && <li className="text-muted">None waiting</li>}</ul></section>
      <section><h3 className="mb-2 font-semibold">History</h3><ol className="space-y-2.5 border-l-2 pl-4 text-[13px]">{shown.history.map((h) => <li key={h.id}><span className="font-medium">{label(h.action)}</span> <span className="text-muted">{fmtShort(h.createdAt)}, {h.actor?.name ?? 'System'}</span>{h.fromDueAt && h.toDueAt && <span className="block text-muted">{fmtShort(h.fromDueAt)} to {fmtShort(h.toDueAt)}</span>}{h.note && <span className="block">{h.note}</span>}</li>)}</ol></section>
    </div>}
  </Dialog><RescheduleDialog item={act === 'move' ? shown ?? null : null} onClose={() => setAct(null)} /><CompleteDialog item={act === 'done' || act === 'cancel' ? shown ?? null : null} cancel={act === 'cancel'} onClose={() => setAct(null)} /></>;
}
