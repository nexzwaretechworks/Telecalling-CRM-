'use client';
import { Badge, Card, Dialog, PageHead, Select } from '@nexzware/ui';
import { useState } from 'react';
import { DataTable, Rows } from '@/components/data-table';
import { Filters } from '@/components/filters';
import { SearchBox } from '@/components/lead-ui';
import { qs, useFilters, useGet } from '@/lib/api';
import { fmtDateTime, label } from '@/lib/format';
import type { AuditPage } from '@/lib/types';

const ENTITIES = ['Lead', 'CallLog', 'FollowUp', 'Deal', 'Quotation', 'Invoice', 'Customer', 'Campaign', 'User', 'Team', 'Role', 'Organization', 'IntegrationSetting', 'SupportTicket', 'QualityReview', 'SuppressionEntry', 'DataRequest'];
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._]/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
export default function AuditLogs() {
  const [f, set] = useFilters(), { data, error, refetch } = useGet<AuditPage>(`admin/audit-logs${qs(f)}`), [open, setOpen] = useState<AuditPage['items'][number] | null>(null);
  return <><PageHead title="Audit logs" sub="Who changed what, and when. Entries cannot be edited or deleted here." /><Card><div className="flex flex-wrap gap-2 p-3"><SearchBox className="w-full sm:w-64 [&_input]:h-9" value={f.search} onChange={(search) => set({ search })} placeholder="Action or person" /><Filters f={f} set={set} any="Any time" show={['range', 'user']} userKey="actorId"><Select aria-label="Record type" wrapClass="w-44" className="h-9 text-[13px]" value={f.entity ?? ''} onChange={(e) => set({ entity: e.target.value })}><option value="">Any record</option>{ENTITIES.map((e) => <option key={e} value={e}>{words(e)}</option>)}</Select><Select aria-label="Made with AI" wrapClass="w-40" className="h-9 text-[13px]" value={f.viaAi ?? ''} onChange={(e) => set({ viaAi: e.target.value })}><option value="">Person or AI</option><option value="true">With the AI assistant</option></Select></Filters></div>
    <DataTable label="Audit logs" error={error} onRetry={() => void refetch()} rows={data?.items} page={data} onPage={(page) => set({ page })} onOpen={setOpen} empty="No entries match" cols={[{ head: 'Action', cell: (r) => words(r.action) }, { head: 'Record', cell: (r) => words(r.entity) }, { head: 'By', cell: (r) => <span className="flex items-center gap-2">{r.actor?.name ?? 'System'}{r.viaAi && <Badge tone="violet">AI assistant</Badge>}</span> }, { head: 'Date', cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span> }, { head: 'IP address', cell: (r) => r.ip ?? '-' }]} /></Card>
    <Dialog wide open={!!open} onOpenChange={(o) => !o && setOpen(null)} title={open ? words(open.action) : ''}>{open && <div className="space-y-4"><Rows items={[['By', open.actor?.name ?? 'System'], ['Date', fmtDateTime(open.createdAt)], ['Record', words(open.entity)], ['Record ID', open.entityId], ['IP address', open.ip]]} />{(['before', 'after'] as const).map((k) => open[k] && <div key={k}><h3 className="mb-1 text-sm font-semibold">{label(k)}</h3><pre tabIndex={0} className="max-h-60 overflow-auto rounded-xl bg-subtle p-3 text-xs">{JSON.stringify(open[k], null, 2)}</pre></div>)}</div>}</Dialog></>;
}
