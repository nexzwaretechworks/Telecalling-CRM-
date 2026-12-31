'use client';
import { Button, Dialog, Progress, Select } from '@nexzware/ui';
import { ChevronRight, ListOrdered } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useGet, useLookups, useMe } from '@/lib/api';
import { useActiveCall, useDesk } from '@/lib/desk';
import type { CallPage, DeskLead, Queue } from '@/lib/types';
import { CallCard } from './call-card';
import { LeadPanels } from './lead-panels';
import { OutcomePanel } from './outcome';
import { QueuePanel, type QueueFilter } from './queue';

const KEY = 'nx-desk-service';
export function CallDesk() {
  const params = useSearchParams(), { data: me } = useMe(), { data: look } = useLookups();
  const [filter, setFilter] = useState<QueueFilter>({ tab: 'due', search: '', serviceId: null, priority: '', language: '' });
  const [picked, setPicked] = useState<string | null>(params.get('lead')), [queueOpen, setQueueOpen] = useState(false);
  // Opens on the last service used. The first time, that is the agent's own service if they handle exactly one.
  useEffect(() => { if (me && filter.serviceId === null) { const own = me.user.serviceIds; let saved: string | null = null; try { saved = localStorage.getItem(`${KEY}:${me.user.id}`); } catch { /* private mode */ } setFilter((f) => ({ ...f, serviceId: saved ?? (own.length === 1 ? own[0]! : '') })); } }, [me, filter.serviceId]);
  const setService = (serviceId: string) => { setFilter((f) => ({ ...f, serviceId })); try { localStorage.setItem(`${KEY}:${me!.user.id}`, serviceId); } catch { /* private mode */ } };
  useEffect(() => { const l = params.get('lead'); if (l) setPicked(l); }, [params]);

  const query = new URLSearchParams(Object.entries({ ...filter, serviceId: filter.serviceId ?? '' }).filter(([, v]) => v) as [string, string][]).toString();
  const { data: queue, error, refetch } = useGet<Queue>(filter.serviceId === null ? null : `call-desk/queue?${query}`);
  const { data: progress } = useGet<{ calls: number; target: number }>('call-desk/progress');
  const { call, skew } = useActiveCall(), last = useDesk((s) => s.last);
  const waiting = !call && last ? last : null;
  const { data: recent } = useGet<CallPage>(waiting ? `calls?leadId=${waiting.leadId}&pageSize=3` : null, { staleTime: 0 });
  // A call that ended without connecting is not "active" any more, but its outcome still has to be recorded.
  const lastCall = useMemo(() => (waiting ? recent?.items.find((c) => c.id === waiting.id && !c.outcome) ?? null : null), [recent, waiting]);

  const leadId = picked ?? call?.leadId ?? lastCall?.lead?.id ?? queue?.items[0]?.id ?? null;
  const { data: lead, error: leadError } = useGet<DeskLead>(leadId ? `call-desk/leads/${leadId}` : null);
  const shown = lead && lead.id === leadId ? lead : null;
  const pick = useCallback((id: string) => { setPicked(id); setQueueOpen(false); }, []);
  const next = () => { const items = queue?.items ?? [], i = items.findIndex((l) => l.id === leadId), n = items.filter((l) => l.id !== leadId)[Math.max(0, i)] ?? items.find((l) => l.id !== leadId); setPicked(n?.id ?? null); };
  const forLead = call && call.leadId === leadId ? call : null;
  const panel = <QueuePanel queue={queue} error={error?.message} onRetry={() => void refetch()} filter={filter} setFilter={setFilter} selected={leadId} onPick={pick} liveLead={call && call.state !== 'AFTER_CALL_WORK' ? call.leadId : null} />;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-68px-2rem)] lg:min-h-[600px]">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 px-1 sm:gap-x-4 sm:px-2">
        <h1 className="text-[26px] font-bold tracking-tight sm:text-[32px]">Call desk</h1>
        <ChevronRight className="hidden size-5 sm:block" aria-hidden />
        <Select aria-label="Product / Service" value={filter.serviceId ?? ''} onChange={(e) => setService(e.target.value)} wrapClass="w-48 sm:w-60" className="h-11 text-[15px]"><option value="">All products and services</option>{look?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
        <Button variant="outline" className="lg:hidden" onClick={() => setQueueOpen(true)}><ListOrdered className="size-4" />Queue ({queue?.counts.all ?? 0})</Button>
        <div className="w-full sm:ml-auto sm:w-60"><p className="tnum mb-1.5 flex items-baseline gap-4 text-[15px]"><span className="font-semibold">Today</span><span><b className="font-semibold">{progress?.calls ?? 0}</b> / {progress?.target ?? 0} calls</span></p><Progress className="h-2.5" label="Calls made today against the target" value={progress ? (progress.calls / Math.max(1, progress.target)) * 100 : 0} /></div>
      </div>
      <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[minmax(0,1fr)_340px] lg:grid-cols-[minmax(250px,28fr)_minmax(0,37fr)_minmax(320px,32fr)] 2xl:gap-4">
        <div className="hidden min-h-0 lg:block">{panel}</div>
        <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-y-auto lg:rounded-[14px]">
          <CallCard empty={!leadId && !!queue} lead={shown} call={call} skew={skew} lastCall={lastCall?.lead?.id === leadId ? lastCall : null} onPick={pick} />
          <LeadPanels lead={shown} error={leadError?.message} empty={!leadId && !!queue} />
        </div>
        <OutcomePanel key={leadId ?? 'none'} lead={shown} call={forLead} lastCallId={lastCall?.lead?.id === leadId ? lastCall?.id : undefined} busyElsewhere={!!call && !forLead} onNext={next} onSaved={() => setPicked((p) => p ?? leadId)} />
      </div>
      <Dialog open={queueOpen} onOpenChange={setQueueOpen} side title="Call queue"><div className="h-[calc(100dvh-7rem)]">{queueOpen && panel}</div></Dialog>
    </div>
  );
}
