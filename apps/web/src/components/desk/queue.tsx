'use client';
import { Avatar, Badge, Button, Card, cn, Empty, ErrorState, Field, Popover, Select, Skeleton } from '@nexzware/ui';
import { LANGUAGES } from '@nexzware/shared';
import { Filter, X } from 'lucide-react';
import { fmtShort, fmtTime, dayOf, today } from '@/lib/format';
import type { Queue } from '@/lib/types';
import { SearchBox } from '../lead-ui';

export interface QueueFilter { tab: 'due' | 'all' | 'priority' | 'overdue'; search: string; serviceId: string | null; priority: string; language: string }
const TABS = { due: 'Due today', all: 'All enquiries', priority: 'High priority', overdue: 'Overdue' } as const;
export function QueuePanel({ queue, error, onRetry, filter, setFilter, selected, onPick, liveLead }: { queue?: Queue; error?: string; onRetry: () => void; filter: QueueFilter; setFilter: React.Dispatch<React.SetStateAction<QueueFilter>>; selected: string | null; onPick: (id: string) => void; liveLead: string | null }) {
  const set = (p: Partial<QueueFilter>) => setFilter((f) => ({ ...f, ...p })), n = queue?.counts, extra = filter.tab === 'priority' || filter.tab === 'overdue' ? filter.tab : null;
  const active = [filter.priority, filter.language, extra].filter(Boolean).length;
  return (
    <Card className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between px-4 pt-4 pb-3 xl:px-5"><h2 className="text-lg font-bold xl:text-xl">Call queue <span className="tnum font-semibold">({n?.all ?? 0})</span></h2>
        <Popover label="Queue filters" className="w-64 space-y-3 p-4" trigger={<Button variant="outline" size="icon" aria-label={`Filter the queue${active ? `, ${active} active` : ''}`} className="relative"><Filter className="size-5" />{active > 0 && <span className="absolute -top-1 -right-1 flex size-4 items-center justify-center rounded-full bg-brand text-[10px] font-semibold text-white">{active}</span>}</Button>}>
          <Field label="Show"><Select value={filter.tab} onChange={(e) => set({ tab: e.target.value as QueueFilter['tab'] })}>{Object.entries(TABS).map(([k, l]) => <option key={k} value={k}>{l} ({n?.[k] ?? 0})</option>)}</Select></Field>
          <Field label="Priority"><Select value={filter.priority} onChange={(e) => set({ priority: e.target.value })}><option value="">Any</option><option value="HIGH">High</option><option value="NORMAL">Normal</option><option value="LOW">Low</option></Select></Field>
          <Field label="Language"><Select value={filter.language} onChange={(e) => set({ language: e.target.value })}><option value="">Any</option>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select></Field>
          <Button variant="outline" size="sm" className="w-full" disabled={!active} onClick={() => set({ tab: 'due', priority: '', language: '' })}>Clear filters</Button>
        </Popover></div>
      <div className="px-4 xl:px-5">
        <SearchBox value={filter.search} onChange={(search) => set({ search })} placeholder="Search by name, company or phone" label="Search the call queue" className="[&_input]:h-11" />
        <div role="tablist" aria-label="Queue" className="mt-3 flex rounded-[10px] border border-line-strong">{(['due', 'all'] as const).map((t) => <button key={t} type="button" role="tab" aria-selected={filter.tab === t} onClick={() => set({ tab: t })} className={cn('tnum h-10 flex-1 rounded-[9px] px-1 text-[14px] font-medium whitespace-nowrap', filter.tab === t ? 'bg-brand-soft font-semibold text-brand-ink' : 'hover:bg-subtle')}>{TABS[t]} ({n?.[t] ?? 0})</button>)}</div>
        {((n?.overdue ?? 0) > 0 || extra || (queue?.dueElsewhere ?? 0) > 0) && <div className="mt-2 flex flex-wrap items-center gap-2">
          {extra && <button type="button" onClick={() => set({ tab: 'due' })}><Badge tone="brand">{TABS[extra]} ({n?.[extra] ?? 0})<X className="size-3" /><span className="sr-only">Clear</span></Badge></button>}
          {!extra && (n?.overdue ?? 0) > 0 && <button type="button" onClick={() => set({ tab: 'overdue' })}><Badge tone="bad">{n!.overdue} overdue</Badge></button>}
          {(queue?.dueElsewhere ?? 0) > 0 && <span className="text-xs text-muted">{queue!.dueElsewhere} more due in other services</span>}
        </div>}
      </div>
      <ul className="mt-3 min-h-0 flex-1 overflow-y-auto px-2 pb-2 xl:px-3" aria-label={TABS[filter.tab]}>
        {error ? <li><ErrorState message={error} onRetry={onRetry} /></li> : !queue ? Array.from({ length: 6 }, (_, i) => <li key={i} className="p-2"><Skeleton className="h-14" /></li>) : queue.items.length === 0 ? <li><Empty title={filter.search ? 'No matching enquiries' : filter.tab === 'due' ? 'Nothing more due today' : 'No enquiries here'}>{filter.search ? 'Try a different name, company or number.' : 'Open All enquiries to keep calling.'}</Empty></li>
          : queue.items.map((l, i) => {
            const on = l.id === selected, due = l.followUp?.dueAt;
            return <li key={l.id} className={cn('relative', !on && i < queue.items.length - 1 && queue.items[i + 1]?.id !== selected && 'border-b')}>
              {on && <span aria-hidden className="absolute inset-y-1 -left-1 w-1 rounded-full bg-brand" />}
              <button type="button" aria-current={on || undefined} onClick={() => onPick(l.id)} className={cn('flex w-full items-center gap-3 rounded-[10px] px-2 py-3 text-left xl:gap-4', on ? 'bg-brand-soft' : 'hover:bg-subtle')}>
                <Avatar name={l.name} index={i} className="size-11 text-[15px] xl:size-12 xl:text-base" />
                <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{l.name}</span><span className={cn('block truncate text-[13px]', on ? 'text-ink/80' : 'text-muted')}>{l.company ?? l.phone}</span></span>
                {liveLead === l.id && <span role="img" aria-label="On call" className="flex items-end gap-[3px]">{[8, 12, 17].map((h) => <span key={h} className="w-[5px] rounded-[1px] bg-ok" style={{ height: h }} />)}</span>}
                <span className="shrink-0 text-right"><span className={cn('tnum block text-[13px]', l.followUp?.status === 'OVERDUE' ? 'font-semibold text-bad-ink' : 'text-ink')}>{due ? (dayOf(due) === today() ? fmtTime(due) : fmtShort(due).split(',')[0]) : 'New'}</span>{l.followUp?.status === 'OVERDUE' ? <span className="text-[11px] text-bad-ink">Overdue</span> : l.priority === 'HIGH' ? <span className="text-[11px] font-medium text-warn-ink">High</span> : null}</span>
              </button>
            </li>;
          })}
      </ul>
    </Card>
  );
}
