'use client';
import { Badge, Button, Card, Empty, ErrorState, Skeleton } from '@nexzware/ui';
import { ChevronDown, ExternalLink, MessageSquareQuote, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useCan, useGet } from '@/lib/api';
import { formatINR, label, tone } from '@/lib/format';
import type { DeskLead, Script, Timeline as TL } from '@/lib/types';
import { LeadFormDialog } from '../lead-ui';
import { Timeline } from '../timeline';

export function LeadPanels({ lead, error, empty }: { lead: DeskLead | null; error?: string; empty?: boolean }) {
  const can = useCan(), [edit, setEdit] = useState(false), [all, setAll] = useState(false), [script, setScript] = useState(false);
  const { data: tl } = useGet<TL>(lead ? `leads/${lead.id}/timeline` : null);
  const { data: talk } = useGet<Script>(script && lead ? `call-desk/leads/${lead.id}/script` : null);
  if (error) return <Card><ErrorState message={error} /></Card>;
  if (empty) return <Card className="flex-1"><Empty title="Nothing is due right now">Open All enquiries in the queue, change the product / service, or pick up an enquiry from the unassigned list.<br /></Empty><p className="pb-8 text-center"><Link href="/leads?tab=unassigned" className="text-sm font-semibold text-brand-ink hover:underline">Open unassigned enquiries</Link></p></Card>;
  const row = (k: string, v?: string | null) => <div className="min-w-0"><dt className="text-[13px] text-muted">{k}</dt><dd className="truncate text-[15px] font-semibold" title={v ?? undefined}>{v || 'Not set'}</dd></div>;
  return <>
    <Card className="shrink-0 px-4 py-3.5 xl:px-5">
      <div className="flex items-center justify-between gap-3 border-b pb-2.5"><h2 className="flex min-w-0 items-center gap-2 text-lg font-bold xl:text-xl">Lead details{lead && lead.status !== 'NEW' && <Badge tone={tone(lead.status)}>{label(lead.status)}</Badge>}</h2>
        <div className="flex items-center gap-4">{lead && <Link href={`/leads/${lead.id}`} aria-label="Open the full enquiry page" title="Open the full enquiry page" className="text-muted hover:text-brand-ink"><ExternalLink className="size-[18px]" /></Link>}{can('leads.edit') && <Button variant="link" className="gap-2 text-[15px]" disabled={!lead} onClick={() => setEdit(true)}><Pencil className="size-[18px]" />Edit</Button>}</div></div>
      {lead ? <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2.5 px-1">{row('Company', lead.company)}{row('Location', lead.city)}{row('Language', lead.language)}{row('Source', lead.source?.name)}{row('Product / Service', lead.service?.name)}{row('Budget', lead.budget ? formatINR(lead.budget) : null)}</dl> : <div className="mt-3 grid grid-cols-2 gap-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>}
      {lead && <div className="mt-2.5 border-t pt-2"><button type="button" aria-expanded={script} onClick={() => setScript(!script)} className="flex w-full items-center gap-2 text-left text-[13px] font-medium text-brand-ink"><MessageSquareQuote className="size-4" />Suggested script<ChevronDown className={`ml-auto size-4 transition-transform ${script ? 'rotate-180' : ''}`} /></button>{script && (talk ? <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[13px]">{talk.lines.map((l) => <li key={l}>{l}</li>)}{talk.campaign && <li className="whitespace-pre-line">{talk.campaign}</li>}</ol> : <Skeleton className="mt-2 h-20" />)}</div>}
    </Card>
    <Card className="px-4 py-3.5 lg:min-h-0 lg:flex-1 xl:px-5">
      <div className="mb-3 flex items-center justify-between border-b pb-2.5"><h2 className="text-lg font-bold xl:text-xl">Activity history</h2>{(tl?.length ?? 0) > 4 && <Button variant="link" size="sm" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${tl!.length}`}</Button>}</div>
      <Timeline items={lead ? tl : undefined} limit={all ? undefined : 4} compact />
    </Card>
    <LeadFormDialog open={edit} onOpenChange={setEdit} lead={lead as never} />
  </>;
}
