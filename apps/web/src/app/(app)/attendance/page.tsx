'use client';
import { Badge, Button, Card, PageHead } from '@nexzware/ui';
import { Coffee, LogIn, LogOut } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, Two } from '@/components/data-table';
import { Filters } from '@/components/filters';
import { api, qs, useAct, useCan, useFilters, useGet } from '@/lib/api';
import { fmtDate, fmtTime, hours } from '@/lib/format';
import type { AttendanceRow, TodayRecord } from '@/lib/types';

function MyDay() {
  const { data } = useGet<TodayRecord>('attendance/today'), r = data?.record, brk = r?.breaks.find((b) => !b.endAt), working = !!r && !r.clockOut, [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  const act = useAct<string>((a) => api(`attendance/${a}`, { method: 'POST' }), { ok: (_, a) => ({ in: 'You are clocked in', out: 'You are clocked out. See you tomorrow.', 'break-start': 'Break started', 'break-end': 'Welcome back' })[a], refresh: ['attendance', 'me', 'monitoring'] });
  const rest = r ? r.breaks.reduce((s, b) => s + (new Date(b.endAt ?? Date.now()).getTime() - new Date(b.startAt).getTime()), 0) : 0, worked = r ? Math.max(0, Math.floor((new Date(r.clockOut ?? Date.now()).getTime() - new Date(r.clockIn).getTime() - rest) / 60_000)) : 0;
  return <Card className="mb-3 flex flex-wrap items-center gap-x-8 gap-y-3 p-4"><div><p className="text-[13px] text-muted">My day</p><p className="font-semibold">{!data ? '-' : !r ? 'Not clocked in' : r.clockOut ? `Finished at ${fmtTime(r.clockOut)}` : brk ? `On a break since ${fmtTime(brk.startAt)}` : `Working since ${fmtTime(r.clockIn)}`}</p></div>{r && <><div><p className="text-[13px] text-muted">Worked</p><p className="tnum font-semibold">{hours(worked)}</p></div><div><p className="text-[13px] text-muted">Breaks</p><p className="tnum font-semibold">{hours(Math.floor(rest / 60_000))}</p></div></>}
    <div className="flex w-full gap-2 sm:ml-auto sm:w-auto">{!working ? <Button disabled={!data} loading={act.isPending} onClick={() => act.mutate('in')}><LogIn className="size-4" />{r ? 'Clock in again' : 'Clock in'}</Button> : <><Button variant="outline" loading={act.isPending} onClick={() => act.mutate(brk ? 'break-end' : 'break-start')}><Coffee className="size-4" />{brk ? 'End break' : 'Start break'}</Button><Button variant="outline" loading={act.isPending} onClick={() => act.mutate('out')}><LogOut className="size-4" />Clock out</Button></>}</div></Card>;
}
export default function Attendance() {
  const [f, set] = useFilters(), can = useCan(), { data, error, refetch } = useGet<AttendanceRow[]>(`attendance${qs(f)}`);
  return <><PageHead title="Attendance" sub="Clock in, breaks and working hours">{can('attendance.view') && <div className="flex flex-wrap gap-2"><Filters f={f} set={set} fallback="week" show={['range', 'user', 'team']} /></div>}</PageHead>{can('attendance.self') && <MyDay />}
    <Card><DataTable label="Attendance" error={error} onRetry={() => void refetch()} rows={data} empty="No attendance in this period" cols={[{ head: 'Employee', cell: (r) => <span className="font-medium"><Two a={r.user.name} b={r.code} /></span> }, { head: 'Date', cell: (r) => <span className="whitespace-nowrap">{fmtDate(`${r.day}T06:00:00Z`)}</span> }, { head: 'Shift', cell: (r) => r.shift ?? '-' }, { head: 'Clock in', cell: (r) => <span className="whitespace-nowrap">{fmtTime(r.clockIn)}</span> }, { head: 'Clock out', cell: (r) => <span className="whitespace-nowrap">{r.clockOut ? fmtTime(r.clockOut) : '-'}</span> }, { head: 'Breaks', right: true, cell: (r) => hours(r.breakMinutes) }, { head: 'Worked', right: true, cell: (r) => hours(r.workedMinutes) }, { head: 'Status', cell: (r) => <span className="flex gap-1.5">{r.lateMinutes > 0 && <Badge tone="warn">Late by {r.lateMinutes} min</Badge>}<Badge tone={r.clockOut ? 'neutral' : r.onBreak ? 'warn' : 'ok'}>{r.clockOut ? 'Finished' : r.onBreak ? 'On a break' : 'Working'}</Badge></span> }]} /></Card></>;
}
