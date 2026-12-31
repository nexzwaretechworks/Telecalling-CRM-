'use client';
import { Card, ErrorState, PageHead, Pager, Select } from '@nexzware/ui';
import { OUTCOMES } from '@nexzware/shared';
import { CallsTable } from '@/components/calls-table';
import { Filters } from '@/components/filters';
import { SearchBox } from '@/components/lead-ui';
import { qs, useFilters, useGet } from '@/lib/api';
import { countOf, label } from '@/lib/format';
import type { CallPage } from '@/lib/types';

export default function Calls() {
  const [f, set] = useFilters(), { data, error, refetch } = useGet<CallPage>(`calls${qs(f)}`);
  const kind = f.missed ? 'missed' : f.connected === 'true' ? 'connected' : f.direction ?? '';
  return <>
    <PageHead title="Call history" sub={data && countOf(data.total, 'call')} />
    <Card><div className="flex flex-wrap items-center gap-2 border-b p-3"><SearchBox className="w-full sm:w-64 [&_input]:h-9" value={f.search} onChange={(search) => set({ search })} placeholder="Customer, company or phone" />
      <Filters f={f} set={set} any="Any time"><Select aria-label="Call type" wrapClass="w-40" className="h-9 text-[13px]" value={kind} onChange={(e) => { const v = e.target.value; set({ direction: v === 'INBOUND' || v === 'OUTBOUND' ? v : undefined, missed: v === 'missed' ? 'true' : undefined, connected: v === 'connected' ? 'true' : undefined }); }}><option value="">All calls</option><option value="INBOUND">Incoming</option><option value="OUTBOUND">Outgoing</option><option value="connected">Connected</option><option value="missed">Missed</option></Select><Select aria-label="Outcome" wrapClass="w-44" className="h-9 text-[13px]" value={f.outcome ?? ''} onChange={(e) => set({ outcome: e.target.value })}><option value="">Any outcome</option>{OUTCOMES.map((o) => <option key={o} value={o}>{label(o)}</option>)}</Select></Filters></div>
      {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : <><CallsTable rows={data?.items} />{data && <Pager page={data.page} pages={data.pages} total={data.total} onPage={(page) => set({ page }, true)} />}</>}</Card>
  </>;
}
