'use client';
import { Badge, Button, buttonClass, Card, Empty, ErrorState, PageHead, Pager, Select, Skeleton, Table, TableWrap, Td, Th } from '@nexzware/ui';
import { PAYMENT_STATUSES } from '@nexzware/shared';
import { FileText, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AdmissionEditDialog, payName, payTone } from '@/components/admission-ui';
import { Filters } from '@/components/filters';
import { qs, useCan, useFilters, useGet } from '@/lib/api';
import { countOf, fmtDate, formatINR } from '@/lib/format';
import type { AdmissionPage, AdmissionRow } from '@/lib/types';

/** Confirmed admissions with the fee agreed, paid and still due. */
export default function Admissions() {
  const [f, set] = useFilters(), can = useCan(), [edit, setEdit] = useState<AdmissionRow | null>(null);
  const { data, error, refetch } = useGet<AdmissionPage>(`admissions${qs(f)}`), t = data?.totals;
  return <>
    <PageHead title="Conversions" sub={data ? countOf(data.total, 'conversion') : undefined} />
    {t && <div className="mb-4 grid gap-3 sm:grid-cols-3">{([['Agreed amounts', t.agreed], ['Collected', t.paid], ['Balance due', t.balance]] as const).map(([k, v]) => <Card key={k} className="p-4"><p className="text-[13px] text-muted">{k}</p><p className="tnum mt-1 text-xl font-semibold">{formatINR(v)}</p></Card>)}</div>}
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Filters f={f} set={set} show={['range', 'user', 'service']} any="Any date" userKey="counsellorId">
          <Select aria-label="Payment status" wrapClass="w-[calc(50%-4px)] sm:w-40" className="h-9 text-[13px]" value={f.paymentStatus ?? ''} onChange={(e) => set({ paymentStatus: e.target.value || undefined })}><option value="">Any payment</option>{PAYMENT_STATUSES.map((p) => <option key={p} value={p}>{payName(p)}</option>)}</Select>
        </Filters>
      </div>
      {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : !data ? <div className="space-y-2 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11" />)}</div>
        : !data.items.length ? <Empty title="No conversions yet">Convert an enquiry from the customer profile when the customer confirms.</Empty>
          : <TableWrap label="Conversions"><Table><thead><tr><Th>Conversion</Th><Th>Customer</Th><Th>Product / Service</Th><Th>Time slot</Th><Th className="text-right">Agreed</Th><Th className="text-right">Paid</Th><Th className="text-right">Balance</Th><Th>Payment</Th><Th>Telecaller</Th><Th>Date</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
            <tbody>{data.items.map((a) => <tr key={a.id} className="hover:bg-subtle">
              <Td className="tnum font-medium whitespace-nowrap">{a.code}</Td>
              <Td><Link href={`/leads/${a.lead.id}`} className="font-medium hover:text-brand-ink">{a.lead.name}</Link><span className="block text-xs text-muted">{a.lead.code}</span></Td>
              <Td className="whitespace-nowrap">{a.service?.name ?? '-'}</Td><Td>{a.batch ?? '-'}</Td>
              <Td className="tnum text-right whitespace-nowrap">{formatINR(String(a.agreedFee))}</Td><Td className="tnum text-right whitespace-nowrap">{formatINR(String(a.amountPaid))}</Td><Td className="tnum text-right font-medium whitespace-nowrap">{formatINR(a.balance)}</Td>
              <Td><Badge tone={payTone(a.paymentStatus)}>{payName(a.paymentStatus)}</Badge></Td>
              <Td className="whitespace-nowrap">{a.counsellor?.name ?? '-'}</Td><Td className="whitespace-nowrap">{fmtDate(a.admissionDate)}</Td>
              <Td className="text-right whitespace-nowrap"><a href={`/api/v1/admissions/${a.id}/pdf`} className={buttonClass({ variant: 'ghost', size: 'icon-sm' })} aria-label={`Confirmation PDF for ${a.code}`} title="Confirmation PDF"><FileText className="size-4" /></a>{can('deals.manage') && <Button variant="ghost" size="icon-sm" aria-label={`Update ${a.code}`} title="Record payment" onClick={() => setEdit(a)}><Pencil className="size-4" /></Button>}</Td>
            </tr>)}</tbody></Table></TableWrap>}
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} onPage={(page) => set({ page }, true)} />}
    </Card>
    <AdmissionEditDialog item={edit} onClose={() => setEdit(null)} />
  </>;
}
