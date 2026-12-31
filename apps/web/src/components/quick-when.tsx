'use client';
import { cn } from '@nexzware/ui';
import { addDay, fromNow, today } from '@/lib/format';

/** One-tap follow-up times. Day choices keep the usual 11:00 AM; the pickers below can change it. */
export const QUICK_TIMES: [label: string, pick: () => { day: string; time: string }][] = [
  ['15 min', () => fromNow(15)], ['30 min', () => fromNow(30)], ['1 hour', () => fromNow(60)], ['Tomorrow', () => ({ day: addDay(today(), 1), time: '11:00' })],
  ['2 days', () => ({ day: addDay(today(), 2), time: '11:00' })], ['3 days', () => ({ day: addDay(today(), 3), time: '11:00' })], ['Next week', () => ({ day: addDay(today(), 7), time: '11:00' })],
];
export function QuickWhen({ onPick, className }: { onPick: (day: string, time: string) => void; className?: string }) {
  return <div role="group" aria-label="Quick follow-up times" className={cn('flex flex-wrap gap-1.5', className)}>{QUICK_TIMES.map(([l, pick]) => <button key={l} type="button" onClick={() => { const v = pick(); onPick(v.day, v.time); }} className="h-8 rounded-full border bg-card px-3 text-[13px] font-medium hover:border-brand hover:text-brand-ink">{l}</button>)}</div>;
}
