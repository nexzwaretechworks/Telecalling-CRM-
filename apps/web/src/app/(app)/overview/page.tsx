'use client';
import { Badge, Button, Card, CardHeader, cn, Empty, ErrorState, Skeleton } from '@nexzware/ui';
import { AlarmClock, BadgeCheck, CalendarCheck, CalendarClock, Check, ChevronLeft, ChevronRight, ClipboardList, NotebookPen, Percent, Phone, Sparkles, UserPlus, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ChartCard } from '@/components/charts';
import { CompleteDialog, type FuLite } from '@/components/follow-up-ui';
import { plain } from '@/components/note-editor';
import { useCan, useGet, useMe } from '@/lib/api';
import { addDay, dialable, fmtRelative, fmtTime, isMasked, statusName, timeZone, today, tone, typeName } from '@/lib/format';
import { useQuick } from '@/lib/quick';
import type { Home, NotePage } from '@/lib/types';

const CARDS: [key: keyof Home['cards'], label: string, href: string, icon: LucideIcon, danger?: boolean][] = [
  ['total', 'Total Enquiries', '/leads', Users], ['newToday', 'New Today', '/leads?range=today', UserPlus], ['todayFollowUps', "Today's Follow-ups", '/follow-ups?view=today', CalendarCheck],
  ['pending', 'Pending Follow-ups', '/follow-ups?view=upcoming', ClipboardList], ['overdue', 'Overdue Follow-ups', '/follow-ups?view=overdue', AlarmClock, true],
  ['interested', 'Interested Customers', '/leads?status=INTERESTED,DEMO_SCHEDULED,FEES_DISCUSSION', Sparkles], ['admissions', 'Total Conversions', '/admissions', BadgeCheck],
];
const greet = () => { const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: timeZone() }).format(new Date())); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });

export default function Dashboard() {
  const { data: me } = useMe(), { data: d, error, refetch } = useGet<Home>('home', { refetchInterval: 60_000 }), quick = useQuick(), can = useCan();
  const typeLabel = (k?: string | null) => (k ? me?.enquiry.types.find((t) => t.key === k)?.label ?? null : null);
  const [done, setDone] = useState<FuLite | null>(null);
  return <>
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="text-2xl font-bold tracking-tight">{greet()}, {me?.user.name.split(' ')[0]}</h1><p className="text-[13px] text-muted">{new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: me?.organization.timezone }).format(new Date())}. Select a figure to see its records.</p></div>
    </div>
    {error ? <Card><ErrorState message={error.message} onRetry={() => void refetch()} /></Card> : <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {CARDS.map(([k, l, href, I, danger]) => { const v = d?.cards[k]; return <Link key={k} href={href} className={cn('rounded-xl border bg-card p-4 shadow-card transition-colors hover:border-brand', danger && !!v && 'border-bad/40')}>
          <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">{l}<I className={cn('size-[18px]', danger && v ? 'text-bad' : 'text-brand')} aria-hidden /></span>
          {d ? <span className={cn('tnum mt-2 block text-[28px] leading-none font-bold', danger && v ? 'text-bad-ink' : 'text-ink')}>{v!.toLocaleString('en-IN')}</span> : <Skeleton className="mt-2 h-7 w-16" />}
        </Link>; })}
        <Link href="/analytics" className="rounded-xl border bg-card p-4 shadow-card transition-colors hover:border-brand">
          <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-muted">Conversion Rate<Percent className="size-[18px] text-accent" aria-hidden /></span>
          {d ? <span className="tnum mt-2 block text-[28px] leading-none font-bold text-ink">{d.conversion.rate}%</span> : <Skeleton className="mt-2 h-7 w-16" />}
        </Link>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_340px]">
        <Card className="min-w-0">
          <CardHeader title="Today's follow-ups" sub="Due today and still open, overdue first" action={<Link href="/follow-ups?view=today" className="text-sm font-medium text-brand-ink hover:underline">Open all</Link>} />
          {!d ? <div className="space-y-2 px-4 pb-4"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : !d.today.length ? <Empty icon={<CalendarCheck className="size-7" />} title="Nothing due today">New follow-ups appear here as soon as they are scheduled.</Empty>
            : <ul className="divide-y border-t">{d.today.map((f) => { const late = new Date(f.dueAt).getTime() < Date.now(); return <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <span className={cn('tnum w-[70px] shrink-0 text-sm font-semibold', late ? 'text-bad-ink' : 'text-ink')}>{fmtTime(f.dueAt)}{late && <span className="block text-[11px] font-medium">Overdue</span>}</span>
              <span className="min-w-0 flex-1"><Link href={`/leads/${f.lead.id}`} className="block truncate font-medium hover:text-brand-ink">{f.lead.name}</Link><span className="block truncate text-[13px] text-muted">{[typeName(f.type), f.lead.service?.name, f.assignedTo.name !== me?.user.name ? f.assignedTo.name : null].filter(Boolean).join(' · ')}</span></span>
              <Badge tone={tone(f.lead.interestLevel)}>{f.lead.interestLevel}</Badge>
              <span className="flex gap-1.5">
                {!isMasked(f.lead.phone) && <a href={`tel:+${dialable(f.lead.phone)}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ok-soft px-2.5 text-[13px] font-medium text-ok-ink hover:opacity-90" aria-label={`Call ${f.lead.name}`}><Phone className="size-3.5" />Call</a>}
                <Button size="sm" variant="outline" className="h-8" onClick={() => quick.openNote({ leadId: f.lead.id, leadName: `${f.lead.name} (${f.lead.code})` })}><NotebookPen className="size-3.5" /><span className="max-sm:sr-only">Add note</span></Button>
                <Button size="sm" variant="outline" className="h-8" onClick={() => setDone({ id: f.id, dueAt: f.dueAt, lead: { name: f.lead.name, interestLevel: f.lead.interestLevel } })}><Check className="size-3.5" /><span className="max-sm:sr-only">Complete</span></Button>
              </span>
            </li>; })}</ul>}
        </Card>
        <div className="grid min-w-0 content-start gap-4">
          <MiniCalendar days={d?.calendarDays ?? []} />
          <Card><CardHeader title="Upcoming reminders" />
            {!d ? <Skeleton className="mx-4 mb-4 h-24" /> : !d.upcoming.length ? <p className="px-4 pb-4 text-sm text-muted">No upcoming follow-ups.</p> : <ul className="space-y-2.5 px-4 pb-4">{d.upcoming.map((f) => <li key={f.id} className="flex items-start gap-2.5 text-sm"><CalendarClock className="mt-0.5 size-4 shrink-0 text-brand" /><span className="min-w-0"><Link href={`/follow-ups?id=${f.id}`} className="block truncate font-medium hover:text-brand-ink">{f.lead.name}</Link><span className="text-[13px] text-muted">{fmtRelative(f.dueAt)} · {typeName(f.type)}</span></span></li>)}</ul>}
          </Card>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <Card className="min-w-0"><CardHeader title="Recent enquiries" action={<Link href="/leads" className="text-sm font-medium text-brand-ink hover:underline">All enquiries</Link>} />
          {!d ? <Skeleton className="mx-4 mb-4 h-40" /> : !d.recent.length ? <Empty title="No enquiries yet" action={<Button size="sm" onClick={() => quick.openEnquiry()}><UserPlus className="size-4" />Add the first one</Button>} /> : <ul className="divide-y border-t">{d.recent.map((l) => <li key={l.id}><Link href={`/leads/${l.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-subtle"><span className="min-w-0 flex-1"><span className="block truncate font-medium">{l.name}</span><span className="block truncate text-[13px] text-muted">{[l.service?.name ?? l.customProduct ?? 'No product or service', typeLabel(l.enquiryType), fmtRelative(l.createdAt)].filter(Boolean).join(' · ')}</span></span><Badge tone={tone(l.status)}>{statusName(l.status)}</Badge></Link></li>)}</ul>}
        </Card>
        {d ? <ChartCard title="Enquiries by Product / Service" kind="rows" data={d.byCourse.slice(0, 8)} x="course" xLabel="Product / Service" series={[{ key: 'count', label: 'Enquiries' }]} empty="No enquiries yet" /> : <Skeleton className="h-72" />}
        {d ? <ChartCard title="Enquiries by Source" kind="rows" data={d.bySource.slice(0, 8)} x="source" xLabel="Source" series={[{ key: 'count', label: 'Enquiries' }]} empty="No enquiries yet" /> : <Skeleton className="h-72" />}
        {d ? <ChartCard title="Monthly Conversions" sub="Last 6 months" data={d.monthlyAdmissions} x="month" xLabel="Month" fmtX={monthName} series={[{ key: 'count', label: 'Conversions' }]} empty="No conversions in the last 6 months" /> : <Skeleton className="h-72" />}
        <div className="grid min-w-0 content-start gap-4">
          <Card className="p-4"><h2 className="font-semibold">Conversion</h2>
            {d ? <><p className="mt-1 flex items-baseline gap-2"><span className="tnum text-3xl font-bold">{d.conversion.rate}%</span><span className="text-[13px] text-muted">{d.conversion.converted} of {d.conversion.total} enquiries converted</span></p><div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle"><div className="h-full rounded-full bg-ok" style={{ width: `${Math.min(100, d.conversion.rate)}%` }} /></div><p className="mt-2 text-xs text-muted">Converted enquiries ÷ all open and closed enquiries × 100.</p></> : <Skeleton className="mt-2 h-16" />}
          </Card>
          <NotepadCard />
        </div>
      </div>
      {d && d.team.length > 0 && <Card className="mt-4 min-w-0"><CardHeader title="Employee Performance" sub="This month: enquiries assigned, conversions and follow-ups completed" action={can('reports.view') ? <Link href="/analytics" className="text-sm font-medium text-brand-ink hover:underline">Reports</Link> : undefined} />
        <div className="overflow-x-auto border-t"><table className="w-full min-w-[520px] text-sm"><thead><tr className="text-left text-[13px] text-muted"><th scope="col" className="px-4 py-2 font-medium">Employee</th><th scope="col" className="px-4 py-2 text-right font-medium">Enquiries</th><th scope="col" className="px-4 py-2 text-right font-medium">Conversions</th><th scope="col" className="px-4 py-2 text-right font-medium">Follow-ups done</th><th scope="col" className="px-4 py-2 text-right font-medium">Conversion rate</th></tr></thead>
          <tbody className="divide-y">{d.team.map((t) => <tr key={t.id}><td className="px-4 py-2 font-medium">{t.name}</td><td className="tnum px-4 py-2 text-right">{t.enquiries}</td><td className="tnum px-4 py-2 text-right">{t.conversions}</td><td className="tnum px-4 py-2 text-right">{t.followUpsDone}</td><td className="tnum px-4 py-2 text-right">{t.rate}%</td></tr>)}</tbody></table></div>
      </Card>}
    </>}
    <CompleteDialog item={done} onClose={() => setDone(null)} />
  </>;
}

function NotepadCard() {
  const { data } = useGet<NotePage>('notes?pageSize=3'), quick = useQuick();
  return <Card><CardHeader title="Quick notepad" action={<Button size="sm" variant="outline" onClick={() => quick.openNote()}><NotebookPen className="size-4" />New note</Button>} />
    {!data ? <Skeleton className="mx-4 mb-4 h-20" /> : !data.items.length ? <p className="px-4 pb-4 text-sm text-muted">Jot down what customers ask while you talk. Alt+N opens a note anywhere.</p>
      : <ul className="space-y-1 px-2 pb-3">{data.items.map((n) => <li key={n.id}><button type="button" onClick={() => quick.openNote({ id: n.id })} className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-subtle"><span className="block truncate text-sm font-medium">{n.title || plain(n.body).split('\n')[0] || 'Untitled note'}</span><span className="block text-xs text-muted">{fmtRelative(n.updatedAt)}</span></button></li>)}</ul>}
  </Card>;
}

function MiniCalendar({ days }: { days: string[] }) {
  const router = useRouter(), t = today(), [month, setMonth] = useState(t.slice(0, 7));
  const first = `${month}-01`, start = new Date(`${first}T00:00:00Z`).getUTCDay(), lead = (start + 6) % 7, count = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const has = new Set(days), cells = [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, i) => addDay(first, i))];
  const shift = (n: number) => { const d = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  return <Card className="p-4">
    <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{new Date(`${first}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</h2><span className="flex gap-1"><Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => shift(-1)}><ChevronLeft className="size-4" /></Button><Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => shift(1)}><ChevronRight className="size-4" /></Button></span></div>
    <div className="grid grid-cols-7 gap-0.5 text-center text-xs">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <span key={i} className="py-1 font-medium text-muted">{x}</span>)}
      {cells.map((c, i) => c ? <button key={c} type="button" onClick={() => router.push(`/calendar?date=${c}`)} aria-label={`${Number(c.slice(8))}, ${c.split('-').reverse().join('/')}${has.has(c) ? ', has follow-ups' : ''}`} className={cn('relative flex h-8 items-center justify-center rounded-lg text-[13px] hover:bg-subtle', c === t && 'bg-brand font-semibold text-white hover:bg-brand-strong')}>{+c.slice(8)}{has.has(c) && <span className={cn('absolute bottom-1 size-1 rounded-full', c === t ? 'bg-white' : 'bg-brand')} />}</button> : <span key={`e${i}`} />)}
    </div>
    <p className="mt-2 text-xs text-muted">Dots mark days with open follow-ups this month.</p>
  </Card>;
}
