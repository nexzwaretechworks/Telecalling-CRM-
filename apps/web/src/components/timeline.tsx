'use client';
import { cn, Empty, Skeleton, type Tone } from '@nexzware/ui';
import { Bell, CalendarClock, CalendarDays, FileText, IndianRupee, Laptop, Mail, Pencil, Phone, ShieldAlert, Sparkles, StickyNote, UserPlus, type LucideIcon } from 'lucide-react';
import { fmtRelative } from '@/lib/format';
import type { Timeline as TL } from '@/lib/types';

const KIND: Record<string, [LucideIcon, Tone]> = { CALL: [Phone, 'brand'], OUTCOME: [CalendarDays, 'violet'], ENQUIRY: [Laptop, 'ok'], CREATED: [UserPlus, 'ok'], FOLLOW_UP: [CalendarClock, 'warn'], NOTE: [StickyNote, 'warn'], ASSIGNMENT: [UserPlus, 'brand'], STATUS: [Sparkles, 'violet'], EDIT: [Pencil, 'neutral'], COMPLIANCE: [ShieldAlert, 'bad'], MEETING: [CalendarDays, 'violet'], QUOTATION: [FileText, 'brand'], PAYMENT: [IndianRupee, 'ok'], MESSAGE: [Mail, 'brand'] };
const BOX: Record<Tone, string> = { brand: 'bg-brand-soft text-brand-ink', ok: 'bg-ok-soft text-ok-ink', warn: 'bg-warn-soft text-warn-ink', bad: 'bg-bad-soft text-bad-ink', violet: 'bg-violet-soft text-violet-ink', neutral: 'bg-subtle text-muted' };
export function Timeline({ items, limit, compact }: { items?: TL; limit?: number; compact?: boolean }) {
  if (!items) return <div className="space-y-3"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>;
  if (!items.length) return <Empty title="No activity yet">Calls, notes and follow-ups will appear here.</Empty>;
  const rows = limit ? items.slice(0, limit) : items;
  return <ol>{rows.map((a, i) => { const [I, t] = KIND[a.type] ?? [Bell, 'neutral' as Tone]; return (
    <li key={a.id} className={cn('relative flex gap-4', compact ? 'pb-4' : 'pb-5')}>
      <span aria-hidden className="relative flex w-3 shrink-0 justify-center"><span className={cn('z-10 mt-4 size-2.5 rounded-full', i === 0 ? 'bg-brand' : 'bg-line-strong')} />{(i < rows.length - 1 || compact) && <span className="absolute top-7 -bottom-3 w-0.5 bg-line" />}</span>
      <span aria-hidden className={cn('flex size-11 shrink-0 items-center justify-center rounded-[10px]', BOX[t])}><I className="size-5" /></span>
      <div className="min-w-0"><p className="text-[15px] font-semibold">{a.title}</p><p className="text-[13px] text-muted">{fmtRelative(a.occurredAt)}{a.actor && !compact ? ` · ${a.actor.name}` : ''}</p>{a.body && <p className="mt-0.5 text-[13px] break-words whitespace-pre-line text-ink/85">{a.body}</p>}</div>
    </li>); })}</ol>;
}
