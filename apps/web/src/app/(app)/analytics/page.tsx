'use client';
import { Card, cn, ErrorState, PageHead, Progress, Skeleton } from '@nexzware/ui';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarCheck, CalendarClock, CheckCircle2, Clock3, Handshake, IndianRupee, PhoneCall, PhoneMissed, Phone, Target, ThumbsUp, UserCheck, UserPlus, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { ChartCard } from '@/components/charts';
import { Filters } from '@/components/filters';
import { qs, useFilters, useGet, useMe } from '@/lib/api';
import { fmtTime, formatDuration, formatINR, formatINRShort } from '@/lib/format';
import type { Dashboard } from '@/lib/types';

const ICON: Record<string, LucideIcon> = { calls: Phone, connected: PhoneCall, incoming: ArrowDownLeft, outgoing: ArrowUpRight, missed: PhoneMissed, talk: Clock3, target: Target, totalLeads: Users, newLeads: UserPlus, assigned: UserCheck, interested: ThumbsUp, pending: CalendarClock, overdue: AlertTriangle, meetings: CalendarCheck, converted: Handshake, revenue: IndianRupee };
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }), day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export default function CallingAnalytics() {
  const [f, set] = useFilters(), { data: me } = useMe(), { data: d, error, refetch } = useGet<Dashboard>(`dashboard${qs(f)}`);
  const show = (k: Dashboard['kpis'][number]) => (k.format === 'duration' ? formatDuration(k.value) : k.format === 'percent' ? `${k.value}%` : k.format === 'inr' ? (k.value >= 100_000 ? formatINRShort(k.value) : formatINR(k.value)) : k.value.toLocaleString('en-IN'));
  const calls = [{ key: 'calls', label: 'Calls' }, { key: 'connected', label: 'Connected' }], c = d?.charts;
  return <>
    <PageHead title="Calling analytics" sub={d ? `Updated ${fmtTime(d.generatedAt)}. Select a figure to see its records.` : `Welcome, ${me?.user.name}`}><Filters f={f} set={set} /></PageHead>
    {error ? <Card><ErrorState message={error.message} onRetry={() => void refetch()} /></Card> : <>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
        {!d ? Array.from({ length: 16 }, (_, i) => <Skeleton key={i} className="h-[92px]" />) : d.kpis.map((k) => { const I = ICON[k.key] ?? Phone, bad = k.tone === 'danger' && k.value > 0; return (
          <Link key={k.key} href={k.href} className="group rounded-[14px] border bg-card px-3.5 py-3 shadow-card transition-colors hover:border-brand"><span className="flex items-start justify-between gap-1 text-[13px] leading-tight text-muted"><span>{k.label}</span><I className={cn('size-4 shrink-0', bad ? 'text-bad' : 'text-brand-ink')} aria-hidden /></span><span className={cn('mt-1.5 block text-2xl font-bold tracking-tight', bad && 'text-bad-ink')}>{show(k)}</span>{k.hint && <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted" title={k.hint}>{k.hint}</span>}</Link>); })}
      </div>
      {!c ? <div className="mt-3 grid gap-3 lg:grid-cols-2"><Skeleton className="h-72" /><Skeleton className="h-72" /></div> : <div className="mt-3 grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        <ChartCard title="Daily calls" sub={d!.range.from === d!.range.to ? 'Last 14 days' : undefined} kind="line" data={c.daily} x="day" xLabel="Day" fmtX={day} series={calls} />
        <ChartCard title="Weekly calls" sub="Last 8 weeks, by week start" data={c.weekly} x="week" xLabel="Week of" fmtX={day} series={calls} />
        <ChartCard title="Monthly revenue" sub="Final value of conversions confirmed" data={c.monthlySales} x="month" xLabel="Month" fmtX={month} fmt={formatINR} axis={formatINRShort} series={[{ key: 'value', label: 'Won' }]} />
        <ChartCard title="Enquiry conversion funnel" sub="Enquiries that reached each step" kind="rows" data={c.funnel} x="name" xLabel="Step" series={[{ key: 'value', label: 'Enquiries' }]} />
        <ChartCard title="Call outcomes" kind="rows" data={c.outcomes.slice(0, 8)} x="name" xLabel="Outcome" series={[{ key: 'value', label: 'Calls' }]} />
        <ChartCard title="Enquiry sources" kind="rows" data={c.sources.slice(0, 8)} x="name" xLabel="Source" series={[{ key: 'value', label: 'Enquiries' }]} />
        <ChartCard title="Employee performance" kind="rows" data={c.employees} x="name" xLabel="Employee" series={calls} empty="No calls in this period" />
        <ChartCard title="Campaign comparison" kind="rows" data={c.campaigns} x="name" xLabel="Campaign" series={calls} />
        <div className="grid min-w-0 content-start gap-3"><ChartCard title="Revenue forecast" sub="Open conversions, value times probability" kind="area" height={150} data={c.forecast} x="month" xLabel="Month" fmtX={month} fmt={formatINR} axis={formatINRShort} series={[{ key: 'value', label: 'Forecast' }]} />
          <Card className="p-4"><h2 className="font-semibold">Follow-up completion</h2><p className="mt-1 flex items-baseline gap-2"><span className="text-3xl font-bold">{c.followUps.rate}%</span><span className="text-[13px] text-muted">{c.followUps.done} of {c.followUps.due} due in this period</span></p><Progress className="mt-3" value={c.followUps.rate} label="Follow-up completion" tone={c.followUps.rate >= 80 ? 'ok' : 'brand'} /><p className="mt-2 flex items-center gap-1.5 text-xs text-muted"><CheckCircle2 className="size-3.5" />Cancelled follow-ups are not counted.</p></Card></div>
      </div>}
    </>}
  </>;
}
