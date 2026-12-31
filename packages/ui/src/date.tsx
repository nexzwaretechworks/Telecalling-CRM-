'use client';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, cn, Input } from './base';
import { Popover } from './overlay';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');
const shift = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const showDay = (v: string) => { const [y, m, d] = v.split('-').map(Number); return y ? `${pad(d!)} ${MONTHS[m! - 1]!.slice(0, 3)} ${y}` : ''; };
export const showTime = (v: string) => { const [h, m] = v.split(':').map(Number); return Number.isFinite(h) ? `${pad(h! % 12 || 12)}:${pad(m!)} ${h! < 12 ? 'AM' : 'PM'}` : ''; };
const trigger = 'flex h-11 w-full min-w-0 items-center gap-2.5 rounded-[10px] border border-line-strong bg-card px-3 text-left text-sm transition-colors hover:border-muted aria-[invalid=true]:border-bad disabled:opacity-50';
type Extra = { id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; 'aria-required'?: boolean; disabled?: boolean; className?: string };

export function DatePicker({ value, onChange, min, today = localToday(), label = 'Date', className, ...p }: { value: string; onChange: (v: string) => void; min?: string; today?: string; label?: string } & Extra) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) setFocus(value || today); }, [open, value, today]);
  useEffect(() => { if (open) grid.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus(); }, [open, focus]);
  const month = focus.slice(0, 7), first = `${month}-01`;
  const start = shift(first, -((new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7));
  const [y, m] = month.split('-').map(Number);
  const go = (n: number) => { const d = new Date(Date.UTC(y!, m! - 1 + n, 1)); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); setFocus(`${d.toISOString().slice(0, 8)}${pad(Math.min(last, +focus.slice(8)))}`); };
  const pick = (d: string) => { onChange(d); setOpen(false); };
  const keys: Record<string, () => void> = { ArrowLeft: () => setFocus(shift(focus, -1)), ArrowRight: () => setFocus(shift(focus, 1)), ArrowUp: () => setFocus(shift(focus, -7)), ArrowDown: () => setFocus(shift(focus, 7)), PageUp: () => go(-1), PageDown: () => go(1) };
  return (
    <Popover label={`Choose ${label.toLowerCase()}`} align="start" open={open} onOpenChange={setOpen} className="p-3"
      trigger={<button type="button" className={cn(trigger, className)} aria-label={`${label}: ${value ? showDay(value) : 'not set'}`} {...p}><Calendar className="size-[18px] shrink-0 text-muted" /><span className={cn('min-w-0 flex-1 truncate', !value && 'text-muted')}>{value ? showDay(value) : 'Select date'}</span><ChevronDown className="size-4 shrink-0 text-muted" /></button>}>
      <div className="mb-2 flex items-center justify-between"><Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => go(-1)}><ChevronLeft className="size-4" /></Button><span aria-live="polite" className="text-sm font-semibold">{MONTHS[m! - 1]} {y}</span><Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => go(1)}><ChevronRight className="size-4" /></Button></div>
      <div ref={grid} className="grid grid-cols-7 gap-0.5 text-center" onKeyDown={(e) => { const k = keys[e.key]; if (k) { e.preventDefault(); k(); } }}>
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => <span key={d} aria-hidden className="py-1 text-xs text-muted">{d}</span>)}
        {Array.from({ length: 42 }, (_, i) => shift(start, i)).map((d) => <button key={d} type="button" data-day={d} aria-label={showDay(d)} aria-pressed={d === value} tabIndex={d === focus ? 0 : -1} disabled={!!min && d < min} onClick={() => pick(d)}
          className={cn('tnum size-9 rounded-lg text-[13px] hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-35', !d.startsWith(month) && 'text-muted', d === today && 'font-bold text-brand-ink', d === value && 'bg-brand font-semibold text-white hover:bg-brand')}>{+d.slice(8)}</button>)}
      </div>
      <div className="mt-2 flex gap-2 border-t pt-2">{[['Today', 0], ['Tomorrow', 1], ['Next week', 7]].map(([l, n]) => <Button key={l} variant="ghost" size="sm" className="flex-1 px-1" onClick={() => pick(shift(today, n as number))}>{l}</Button>)}</div>
    </Popover>
  );
}

/** Reads what people type: "11", "11:30", "4:15 pm", "1630". */
export function parseTime(s: string): string | null {
  const m = /^\s*(\d{1,2})(?:[:. ]?(\d{2}))?\s*([ap])?\.?m?\.?\s*$/i.exec(s);
  if (!m) return null;
  let h = +m[1]!; const min = +(m[2] ?? 0), ap = m[3]?.toLowerCase();
  if (min > 59 || h > 23 || (ap && (h > 12 || h === 0))) return null;
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
  return `${pad(h)}:${pad(min)}`;
}
const SLOTS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);
export function TimePicker({ value, onChange, label = 'Time', className, ...p }: { value: string; onChange: (v: string) => void; label?: string } & Extra) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const near = value || '10:00';
  useEffect(() => { if (open) { setText(''); requestAnimationFrame(() => list.current?.querySelector(`[data-slot="${near.slice(0, 3)}${pad(Math.floor(+near.slice(3) / 15) * 15)}"]`)?.scrollIntoView({ block: 'center' })); } }, [open, near]);
  const typed = parseTime(text);
  const pick = (v: string) => { onChange(v); setOpen(false); };
  return (
    <Popover label={`Choose ${label.toLowerCase()}`} align="start" open={open} onOpenChange={setOpen} className="w-48 p-2"
      trigger={<button type="button" className={cn(trigger, className)} aria-label={`${label}: ${value ? showTime(value) : 'not set'}`} {...p}><Clock className="size-[18px] shrink-0 text-muted" /><span className={cn('min-w-0 flex-1 truncate', !value && 'text-muted')}>{value ? showTime(value) : 'Select time'}</span><ChevronDown className="size-4 shrink-0 text-muted" /></button>}>
      <Input aria-label="Type a time" placeholder="Type, e.g. 4:15 pm" value={text} className="mb-2 h-9" aria-invalid={!!text && !typed} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && typed) { e.preventDefault(); pick(typed); } if (e.key === 'ArrowDown') { e.preventDefault(); (list.current?.querySelector('[aria-pressed=true]') as HTMLElement ?? list.current?.querySelector(`[data-slot="${near}"]`) ?? list.current?.firstElementChild as HTMLElement)?.focus(); } }} />
      <div ref={list} className="max-h-56 overflow-y-auto" onKeyDown={(e) => { const t = document.activeElement; if (e.key === 'ArrowDown') { e.preventDefault(); (t?.nextElementSibling as HTMLElement)?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (t?.previousElementSibling as HTMLElement)?.focus(); } }}>
        {SLOTS.map((s) => <button key={s} type="button" data-slot={s} aria-pressed={s === value} onClick={() => pick(s)} className={cn('tnum block h-8 w-full rounded-lg px-2.5 text-left text-sm hover:bg-subtle', s === value && 'bg-brand-soft font-semibold text-brand-ink')}>{showTime(s)}</button>)}
      </div>
    </Popover>
  );
}
