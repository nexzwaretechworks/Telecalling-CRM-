'use client';
import { Badge, Button, Card, Checkbox, cn, DatePicker, Dialog, ErrorState, Field, Input, Progress, Select, Skeleton, TimePicker } from '@nexzware/ui';
import { MODULE_KEYS, MODULES, ROLES, ROLE_KEYS, type ModuleKey, type RoleKey } from '@nexzware/shared';
import { Download, HardDrive, Play, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DataTable, Two } from '@/components/data-table';
import { api, fieldErrors, qs, useAct, useCan, useDirectory, useGet } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import type { AdminSettings, AlertsOverview, ExportOption, LeaveRow } from '@/lib/types';

type S = AdminSettings['settings'];
type Mods = S['modules'];
type Alerts = S['alerts'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const useSave = (onError?: (m: Record<string, string>) => void) => useAct((body: S) => api('admin/settings', { method: 'PUT', body }), { ok: 'Settings saved', refresh: ['admin', 'me', 'alerts'], onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length && onError) { onError(m); return true; } } });

// ---- Modules --------------------------------------------------------------
export function ModulesPanel({ data }: { data: AdminSettings }) {
  const [v, setV] = useState<Mods>(data.settings.modules), save = useSave();
  useEffect(() => setV(data.settings.modules), [data]);
  const put = (k: ModuleKey, x: Partial<Mods[ModuleKey]>) => setV({ ...v, [k]: { ...v[k], ...x } });
  const changed = JSON.stringify(v) !== JSON.stringify(data.settings.modules), roles = ROLE_KEYS.filter((r) => r !== 'SUPER_ADMIN');
  return <Card className="p-5">
    <div className="mb-4 flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><h2 className="text-base font-semibold">Modules</h2><p className="text-[13px] text-muted">Switch off what your business does not use. A switched-off module disappears from the menu, its pages and API are blocked, and its background jobs stop. Nothing is deleted: switch it on again and everything is back. Enquiries, follow-ups, calls, reports, employees and settings are always on.</p></div>
      <Button disabled={!changed} loading={save.isPending} onClick={() => save.mutate({ ...data.settings, modules: v })}>Save modules</Button></div>
    <ul className="divide-y rounded-[12px] border">
      {MODULE_KEYS.map((k) => { const m = MODULES[k], s = v[k], limited = s.roles.length > 0; return <li key={k} className={cn('p-4', !s.enabled && 'bg-subtle/60')}>
        <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><p className="font-medium">{m.name} {!s.enabled ? <Badge tone="neutral">Off</Badge> : limited ? <Badge tone="warn">Some roles</Badge> : <Badge tone="ok">On</Badge>}</p><p className="text-[13px] text-muted">{m.description}</p></div>
          <Checkbox label="Enabled" checked={s.enabled} onChange={(e) => put(k, { enabled: e.target.checked })} /></div>
        {s.enabled && <fieldset className="mt-3"><legend className="mb-1 text-[13px] font-medium">Visible to <span className="font-normal text-muted">{limited ? '(only the ticked roles; Super Admin always)' : '(every role that has the permission; tick roles to limit it)'}</span></legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">{roles.map((r) => <Checkbox key={r} label={ROLES[r].name} checked={s.roles.includes(r)} onChange={(e) => put(k, { roles: e.target.checked ? [...s.roles, r] : s.roles.filter((x: RoleKey) => x !== r) })} />)}</div></fieldset>}
      </li>; })}
    </ul></Card>;
}

// ---- Alerts ---------------------------------------------------------------
type Num = { key: string; label: string; kind: 'number' | 'time' | 'day' | 'levels' };
const ALERTS: { key: Exclude<keyof Alerts, 'businessHoursOnly' | 'holidays' | 'maxPerHour'>; title: string; who: string; fields: Num[]; module?: ModuleKey }[] = [
  { key: 'missedFollowUp', title: 'Missed follow-up escalation', who: 'Team leader, then management', fields: [] },
  { key: 'unassignedLead', title: 'New enquiry not assigned', who: 'Team leader and admins', fields: [{ key: 'minutes', label: 'After (working minutes)', kind: 'number' }] },
  { key: 'highPriorityNoResponse', title: 'High-priority enquiry without a response', who: 'Agent, team leader and admins', fields: [{ key: 'minutes', label: 'After (working minutes)', kind: 'number' }] },
  { key: 'callback', title: 'Customer callback reminder', who: 'Agent; team leader when the agent is on leave', fields: [{ key: 'minutesBefore', label: 'Minutes before', kind: 'number' }] },
  { key: 'failedCalls', title: 'Repeated unanswered calls', who: 'Agent, team leader and admins', fields: [{ key: 'attempts', label: 'Unanswered calls in a row', kind: 'number' }] },
  { key: 'quotationFollowUp', title: 'Quotation waiting for an answer', who: 'Owner, team leader and admins', fields: [{ key: 'days', label: 'Days after sending', kind: 'number' }], module: 'quotations' },
  { key: 'paymentOverdue', title: 'Payment overdue', who: 'Telecaller, team leader and admins', fields: [{ key: 'graceDays', label: 'Days after the due date', kind: 'number' }], module: 'payments' },
  { key: 'dailyReport', title: 'Daily performance report', who: 'Team leaders (own team) and admins', fields: [{ key: 'time', label: 'Send at', kind: 'time' }] },
  { key: 'weeklyReport', title: 'Weekly performance report', who: 'Team leaders (own team) and admins', fields: [{ key: 'day', label: 'Day', kind: 'day' }, { key: 'time', label: 'Send at', kind: 'time' }] },
  { key: 'monthlyTarget', title: 'Monthly target achievement', who: 'Employee, team leader and admins', fields: [{ key: 'levels', label: 'Alert at (% of target)', kind: 'levels' }] },
  { key: 'storage', title: 'Server storage warning', who: 'Super Admin', fields: [{ key: 'levels', label: 'Warn at (% full)', kind: 'levels' }] },
  { key: 'backup', title: 'Database backup failure', who: 'Super Admin', fields: [{ key: 'maxAgeHours', label: 'Warn when the last backup is older than (hours)', kind: 'number' }] },
  { key: 'integrations', title: 'Integration and API failures', who: 'Super Admin', fields: [{ key: 'failures', label: 'Failures', kind: 'number' }, { key: 'windowMinutes', label: 'Within (minutes)', kind: 'number' }] },
];
export function AlertsPanel({ data }: { data: AdminSettings }) {
  const [v, setV] = useState<Alerts>(data.settings.alerts), [esc, setEsc] = useState(String(data.settings.followUp.escalationMinutes)), [text, setText] = useState<Record<string, string>>({}), [err, setErr] = useState<Record<string, string>>({});
  const mods = data.settings.modules, save = useSave(setErr), { data: ov, error, refetch } = useGet<AlertsOverview>('alerts');
  useEffect(() => { setV(data.settings.alerts); setEsc(String(data.settings.followUp.escalationMinutes)); setText({}); setErr({}); }, [data]);
  const run = useAct(() => api<Record<string, number>>('alerts/run', { method: 'POST' }), { ok: (r) => { const n = Object.values(r).reduce((a, b) => a + b, 0); return n ? `${n} new alert(s) sent` : 'Checks done. Nothing new to alert.'; }, refresh: ['alerts', 'notifications'] });
  const put = (k: keyof Alerts, x: object) => setV({ ...v, [k]: { ...(v[k] as object), ...x } });
  const submit = () => {
    const out = structuredClone(v) as unknown as Record<string, Record<string, unknown>>;
    for (const [path, raw] of Object.entries(text)) { const [k, f] = path.split('.') as [string, string]; out[k]![f] = f === 'levels' ? raw.split(/[ ,]+/).filter(Boolean).map(Number) : Number(raw); }
    setErr({}); save.mutate({ ...data.settings, followUp: { ...data.settings.followUp, escalationMinutes: Number(esc) }, alerts: out as unknown as Alerts });
  };
  const val = (k: string, f: string) => { const x = (v as unknown as Record<string, Record<string, unknown>>)[k]![f]; return text[`${k}.${f}`] ?? (Array.isArray(x) ? x.join(', ') : String(x)); };
  const disk = ov?.disk, tone = !disk ? 'brand' : disk.usedPct >= 95 ? 'bad' : disk.usedPct >= 75 ? 'warn' : 'ok';
  return <div className="space-y-3">
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><h2 className="text-base font-semibold">Server health</h2><p className="text-[13px] text-muted">Checked every minute by the worker. Times are in {ov?.timezone ?? 'Asia/Kolkata'}.</p></div><Button variant="outline" loading={run.isPending} onClick={() => run.mutate()}><Play className="size-4" />Run checks now</Button></div>
      {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : !ov ? <Skeleton className="h-20" /> : <div className="grid gap-4 sm:grid-cols-3">
        <div><p className="flex items-center gap-1.5 text-[13px] font-medium"><HardDrive className="size-4" />File storage</p>{disk && !('error' in disk && disk.error) ? <><p className="mt-1 text-xl font-semibold tnum">{disk.usedPct}% used</p><Progress className="mt-1" value={disk.usedPct} label="Storage used" tone={tone} /><p className="mt-1 text-xs text-muted">{(disk.freeBytes / 1024 ** 3).toFixed(1)} GB free of {(disk.totalBytes / 1024 ** 3).toFixed(1)} GB</p></> : <p className="mt-1 text-sm text-muted">Not available</p>}</div>
        <div><p className="flex items-center gap-1.5 text-[13px] font-medium"><ShieldAlert className="size-4" />Last backup</p>{ov.backup.status === 'unknown' ? <><p className="mt-1"><Badge tone="warn">Not recorded</Badge></p><p className="mt-1 text-xs text-muted">Run infrastructure/backup.sh from cron on the server. It reports here.</p></> : <><p className="mt-1"><Badge tone={ov.backup.status === 'ok' ? 'ok' : 'bad'}>{ov.backup.status === 'ok' ? 'Succeeded' : 'Failed'}</Badge></p><p className="mt-1 text-xs text-muted">{ov.backup.at ? `${fmtDateTime(ov.backup.at)} · ${ov.backup.ageHours} h ago` : ''}{ov.backup.message ? ` · ${ov.backup.message}` : ''}</p></>}</div>
        <div><p className="text-[13px] font-medium">Working hours now</p><p className="mt-1"><Badge tone={ov.workingNow ? 'ok' : 'neutral'}>{ov.workingNow ? 'Yes, enquiry alerts are active' : 'No, enquiry alerts wait'}</Badge></p><p className="mt-1 text-xs text-muted">{Object.values(ov.counts).reduce((a, b) => a + b, 0)} alerts in the last 7 days</p></div>
      </div>}
    </Card>
    <Card className="p-5"><form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="mb-4 flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><h2 className="text-base font-semibold">Automated alerts</h2><p className="text-[13px] text-muted">Sent in the app and as push notifications, with a link to the record. Team leaders get alerts for their own team; Super Admin and Management get them for the whole organization. An alert goes out once, and many at once arrive as one summary.</p></div><Button type="submit" loading={save.isPending}>Save alerts</Button></div>
      <div className="mb-4 grid gap-4 rounded-[12px] bg-subtle p-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Checkbox label="Count only working time (the calling window and days in Calling rules, minus holidays)" checked={v.businessHoursOnly} onChange={(e) => setV({ ...v, businessHoursOnly: e.target.checked })} /><p className="ml-7 text-xs text-muted">Breaks, meetings and approved leave are always left out of inactivity timers.</p></div>
        <Field label="At most alerts per person per hour" className="max-w-60" error={err['alerts.maxPerHour']}><Input inputMode="numeric" value={String(v.maxPerHour)} onChange={(e) => setV({ ...v, maxPerHour: Number(e.target.value) || 0 })} /></Field>
      </div>
      <ul className="divide-y rounded-[12px] border">{ALERTS.map((a) => { const s = v[a.key] as { enabled: boolean }, off = a.module && !mods[a.module].enabled; return <li key={a.key} className={cn('grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto]', (!s.enabled || off) && 'bg-subtle/60')}>
        <div className="min-w-0"><Checkbox label={<span className="font-medium">{a.title}</span>} checked={s.enabled} onChange={(e) => put(a.key, { enabled: e.target.checked })} /><p className="ml-7 text-xs text-muted">To: {a.who}{off ? ` · paused because ${MODULES[a.module!].name} is switched off` : ''}</p></div>
        <div className="flex flex-wrap gap-3 md:justify-end">
          {a.key === 'missedFollowUp' && <Field label="Escalate after (minutes)" className="w-44" error={err['followUp.escalationMinutes']}><Input inputMode="numeric" value={esc} onChange={(e) => setEsc(e.target.value)} /></Field>}
          {a.fields.map((f) => { const path = `${a.key}.${f.key}`, e = err[`alerts.${path}`] ?? Object.entries(err).find(([p]) => p.startsWith(`alerts.${path}.`))?.[1];
            if (f.kind === 'time') return <Field key={f.key} label={f.label} className="w-36" error={e}><TimePicker label={f.label} value={String((s as Record<string, unknown>)[f.key])} onChange={(x) => put(a.key, { [f.key]: x })} /></Field>;
            if (f.kind === 'day') return <Field key={f.key} label={f.label} className="w-40"><Select value={String((s as Record<string, unknown>)[f.key])} onChange={(ev) => put(a.key, { [f.key]: Number(ev.target.value) })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>;
            return <Field key={f.key} label={f.label} className={f.kind === 'levels' ? 'w-48' : 'w-44'} error={e}><Input inputMode={f.kind === 'number' ? 'numeric' : 'text'} value={val(a.key, f.key)} onChange={(ev) => setText({ ...text, [path]: ev.target.value })} /></Field>; })}
        </div></li>; })}</ul>
      <Button className="mt-4" type="submit" loading={save.isPending}>Save alerts</Button>
    </form></Card>
    <Card><div className="p-4 pb-2"><h2 className="font-semibold">Alert history</h2><p className="text-[13px] text-muted">The last 7 days.</p></div>
      <DataTable label="Alert history" rows={ov?.recent} error={error} empty="No alerts yet" cols={[{ head: 'When', cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</span> }, { head: 'Alert', cell: (r) => <Two a={(r.data as { title?: string } | null)?.title ?? r.kind} b={ALERTS.find((x) => x.key === r.kind)?.title ?? r.kind} /> }, { head: 'People', cell: (r) => r.recipients }, { head: 'Open', srHead: true, cell: (r) => { const link = (r.data as { link?: string } | null)?.link; return link ? <a className="text-brand-ink underline" href={link}>Open</a> : null; } }]} /></Card>
  </div>;
}

// ---- Leave and holidays ---------------------------------------------------
export function LeavePanel({ data }: { data: AdminSettings | undefined }) {
  const can = useCan(), { data: rows, error, refetch } = useGet<LeaveRow[]>('leaves'), { data: people } = useDirectory(), [add, setAdd] = useState(false), [err, setErr] = useState<Record<string, string>>({});
  const [v, setV] = useState({ userId: '', startDate: '', endDate: '', reason: '' }), [day, setDay] = useState('');
  const save = useAct(() => api('leaves', { method: 'POST', body: v }), { ok: 'Leave recorded', refresh: ['leaves'], onOk: () => setAdd(false), onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const del = useAct((id: string) => api(`leaves/${id}`, { method: 'DELETE' }), { ok: 'Leave removed', refresh: ['leaves'] });
  const saveSettings = useSave(), holidays = data?.settings.alerts.holidays ?? [];
  const setHolidays = (h: string[]) => data && saveSettings.mutate({ ...data.settings, alerts: { ...data.settings.alerts, holidays: [...new Set(h)].sort() } });
  return <div className="space-y-3">
    {data && can('settings.manage') && <Card className="p-5"><h2 className="text-base font-semibold">Holidays</h2><p className="mb-3 text-[13px] text-muted">On these days enquiry alerts and reports pause, and inactivity timers do not run.</p>
      <div className="flex flex-wrap items-end gap-2"><Field label="Add a holiday" className="w-48"><DatePicker label="Holiday" value={day} onChange={setDay} /></Field><Button variant="outline" disabled={!day} loading={saveSettings.isPending} onClick={() => { setHolidays([...holidays, day]); setDay(''); }}><Plus className="size-4" />Add</Button></div>
      <div className="mt-3 flex flex-wrap gap-2">{holidays.length ? holidays.map((h) => <span key={h} className="inline-flex items-center gap-1 rounded-full bg-subtle py-1 pr-1 pl-3 text-sm">{fmtDate(h)}<button type="button" aria-label={`Remove ${h}`} className="rounded-full p-1 hover:bg-line" onClick={() => setHolidays(holidays.filter((x) => x !== h))}><Trash2 className="size-3.5" /></button></span>) : <p className="text-sm text-muted">No holidays added.</p>}</div></Card>}
    <Card><div className="flex flex-wrap items-center gap-2 p-4"><div className="min-w-0 flex-1"><h2 className="font-semibold">Approved leave</h2><p className="text-[13px] text-muted">People on leave are not counted as inactive. Their callbacks and new enquiries go to the team leader instead.</p></div><Button size="sm" onClick={() => { setErr({}); setV({ userId: '', startDate: '', endDate: '', reason: '' }); setAdd(true); }}><Plus className="size-4" />Record leave</Button></div>
      <DataTable label="Approved leave" rows={rows} error={error} onRetry={() => void refetch()} empty="No leave recorded" cols={[{ head: 'Employee', cell: (r) => r.user.name }, { head: 'From', cell: (r) => fmtDate(r.startDate) }, { head: 'To', cell: (r) => fmtDate(r.endDate) }, { head: 'Reason', cell: (r) => r.reason ?? '-' }, { head: 'Actions', srHead: true, cell: (r) => <Button size="sm" variant="ghost" loading={del.isPending && del.variables === r.id} onClick={() => del.mutate(r.id)}>Remove</Button> }]} /></Card>
    <Dialog open={add} onOpenChange={setAdd} title="Record leave" footer={<><Button variant="outline" onClick={() => setAdd(false)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}><div className="space-y-4">
      <Field label="Employee" required error={err.userId}><Select value={v.userId} onChange={(e) => setV({ ...v, userId: e.target.value })}><option value="">Choose…</option>{people?.filter((p) => p.mine).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      <div className="grid grid-cols-2 gap-3"><Field label="From" required error={err.startDate}><DatePicker label="From" value={v.startDate} onChange={(x) => setV({ ...v, startDate: x, endDate: v.endDate || x })} /></Field><Field label="To" required error={err.endDate}><DatePicker label="To" value={v.endDate} min={v.startDate || undefined} onChange={(x) => setV({ ...v, endDate: x })} /></Field></div>
      <Field label="Reason"><Input value={v.reason} onChange={(e) => setV({ ...v, reason: e.target.value })} /></Field></div></Dialog>
  </div>;
}

// ---- Data import and export ----------------------------------------------
export function DataPanel() {
  const { data: list, error, refetch } = useGet<ExportOption[]>('data/exports'), can = useCan(), [fmt, setFmt] = useState<'xlsx' | 'csv'>('xlsx'), [from, setFrom] = useState(''), [to, setTo] = useState('');
  return <div className="space-y-3">
    <Card className="p-5"><h2 className="text-base font-semibold">Export data</h2><p className="mb-4 text-[13px] text-muted">Downloads include only what your role may see. Every export is recorded in the audit log. Enquiries are exported from the Enquiries page with its filters.</p>
      <div className="mb-4 flex flex-wrap items-end gap-3"><Field label="Format" className="w-36"><Select value={fmt} onChange={(e) => setFmt(e.target.value as 'xlsx' | 'csv')}><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option></Select></Field><Field label="Created from" className="w-44"><DatePicker label="From" value={from} onChange={setFrom} /></Field><Field label="Created to" className="w-44"><DatePicker label="To" value={to} min={from || undefined} onChange={setTo} /></Field>{(from || to) && <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</Button>}</div>
      {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : !list ? <Skeleton className="h-24" /> : <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {can('leads.export') && <a className="flex items-center gap-3 rounded-[12px] border p-3 hover:bg-subtle" href={`/api/v1/leads/export${qs({ format: fmt })}`}><Download className="size-4 text-brand-ink" /><span className="font-medium">Enquiries</span><span className="ml-auto text-xs text-muted">all you can see</span></a>}
        {list.map((x) => <a key={x.key} className="flex items-center gap-3 rounded-[12px] border p-3 hover:bg-subtle" href={`/api/v1/data/export/${x.key}${qs({ format: fmt, from, to })}`}><Download className="size-4 text-brand-ink" /><span className="font-medium">{x.title}</span></a>)}
      </div>}</Card>
    {can('leads.import') && <Card className="p-5"><h2 className="text-base font-semibold">Import enquiries</h2><p className="mb-3 text-[13px] text-muted">Fill in the template, then use <b>Enquiries → Import</b>. You see a preview with duplicates and errors before anything is saved, and you can download the rows that failed.</p>
      <div className="flex flex-wrap gap-2"><a className="inline-flex h-10 items-center gap-2 rounded-[10px] border px-4 text-sm font-medium hover:bg-subtle" href="/api/v1/data/import-template?format=xlsx"><Download className="size-4" />Excel template</a><a className="inline-flex h-10 items-center gap-2 rounded-[10px] border px-4 text-sm font-medium hover:bg-subtle" href="/api/v1/data/import-template?format=csv"><Download className="size-4" />CSV template</a></div></Card>}
  </div>;
}
