'use client';
import { Badge, Card, PageHead } from '@nexzware/ui';
import { useRouter } from 'next/navigation';
import { DataTable, Two } from '@/components/data-table';
import { SearchBox } from '@/components/lead-ui';
import { qs, useFilters, useGet } from '@/lib/api';
import { countOf, fmtDate, formatINR, label, tone } from '@/lib/format';
import type { CustomerPage } from '@/lib/types';

export default function Customers() {
  const [f, set] = useFilters(), router = useRouter(), { data, error, refetch } = useGet<CustomerPage>(`customers${qs(f)}`);
  return <><PageHead title="Customers" sub={data ? `${countOf(data.total, 'customer')}. An enquiry becomes a customer when the conversion is confirmed.` : undefined} /><Card><div className="p-3"><SearchBox className="w-full sm:w-80 [&_input]:h-9" value={f.search} onChange={(search) => set({ search })} placeholder="Name, company, email or ID" /></div>
    <DataTable label="Customers" error={error} onRetry={() => void refetch()} rows={data?.items} page={data} onPage={(page) => set({ page })} onOpen={(r) => router.push(`/customers/${r.id}`)} empty="No customers yet" cols={[{ head: 'Customer', cell: (r) => <Two a={r.name} b={r.company ?? r.code} /> }, { head: 'Phone', cell: (r) => <span className="tnum whitespace-nowrap">{r.phone}</span> }, { head: 'City', cell: (r) => r.city ?? '-' }, { head: 'Status', cell: (r) => <Badge tone={tone(r.status)}>{label(r.status)}</Badge> }, { head: 'Conversions', right: true, cell: (r) => r._count.deals }, { head: 'Tickets', right: true, cell: (r) => r._count.tickets }, { head: 'Invoiced', right: true, cell: (r) => formatINR(r.billed) }, { head: 'Outstanding', right: true, cell: (r) => formatINR(r.outstanding) }, { head: 'Account owner', cell: (r) => r.owner?.name ?? '-' }, { head: 'Since', cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.createdAt)}</span> }]} /></Card></>;
}
