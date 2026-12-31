'use client';
import { Button, DatePicker, Select } from '@nexzware/ui';
import { X } from 'lucide-react';
import { useCan, useDirectory, useLookups } from '@/lib/api';
import { today } from '@/lib/format';

type F = Record<string, string | undefined>;
export const RANGES = [['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'This week'], ['month', 'This month'], ['custom', 'Custom']] as const;
const w = 'w-[calc(50%-4px)] sm:w-40', c = 'h-9 text-[13px]';
export function RangeFilter({ f, set, fallback = 'today', any }: { f: F; set: (p: F) => void; fallback?: string; any?: string }) {
  const v = f.range ?? (any ? '' : fallback);
  return <>
    <Select aria-label="Period" wrapClass={w} className={c} value={v} onChange={(e) => set({ range: e.target.value || undefined, from: e.target.value === 'custom' ? f.from ?? today() : undefined, to: e.target.value === 'custom' ? f.to ?? today() : undefined })}>{any && <option value="">{any}</option>}{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
    {v === 'custom' && <><DatePicker className="h-9 w-40 text-[13px]" label="From" value={f.from ?? ''} onChange={(from) => set({ from, to: f.to && f.to < from ? from : f.to })} /><DatePicker className="h-9 w-40 text-[13px]" label="To" value={f.to ?? ''} min={f.from} onChange={(to) => set({ to })} /></>}
  </>;
}
/** The one filter row used by the dashboard, reports and history lists. */
export function Filters({ f, set, show = ['range', 'user', 'team', 'campaign', 'service'], fallback, any, userKey = 'userId', children }: { f: F; set: (p: F) => void; show?: string[]; fallback?: string; any?: string; userKey?: string; children?: React.ReactNode }) {
  const can = useCan(), { data: look } = useLookups(), { data: people } = useDirectory(), wide = can('scope.all') || can('scope.team');
  const pick = (key: string, name: string, all: string, items?: { id: string; name: string }[]) => <Select key={key} aria-label={name} wrapClass={w} className={c} value={f[key] ?? ''} onChange={(e) => set({ [key]: e.target.value || undefined })}><option value="">{all}</option>{items?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>;
  const used = Object.entries(f).some(([k, v]) => v && !['page', 'view', 'tab', 'report', 'sort', 'dir', 'id'].includes(k));
  return <div className="contents">
    {show.includes('range') && <RangeFilter f={f} set={set} fallback={fallback} any={any} />}
    {show.includes('user') && wide && pick(userKey, 'Employee', 'All employees', people?.filter((p) => p.mine))}
    {show.includes('team') && wide && pick('teamId', 'Team', 'All teams', look?.teams)}
    {show.includes('campaign') && pick('campaignId', 'Campaign', 'All campaigns', look?.campaigns)}
    {show.includes('service') && pick('serviceId', 'Product / Service', 'All products and services', look?.services)}
    {children}
    {used && <Button variant="ghost" size="sm" onClick={() => set(Object.fromEntries(Object.keys(f).filter((k) => !['view', 'tab', 'report'].includes(k)).map((k) => [k, undefined])))}><X className="size-4" />Clear</Button>}
  </div>;
}
