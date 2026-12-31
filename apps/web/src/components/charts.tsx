'use client';
import { Button, Card, cn, Empty, Table, TableWrap, Td, Th } from '@nexzware/ui';
import { BarChart3, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

export interface Series { key: string; label: string }
type Row = Record<string, string | number>;
const COLORS = ['var(--s1)', 'var(--s2)'], tick = { fill: 'var(--muted)', fontSize: 12 };
const num = (v: number) => v.toLocaleString('en-IN');

function Tip({ active, payload, label, fmt, title }: { active?: boolean; payload?: { dataKey?: string; value?: number; name?: string; color?: string }[]; label?: string; fmt: (v: number) => string; title: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  return <div className="rounded-[10px] border bg-card px-3 py-2 text-[13px] shadow-pop"><p className="mb-1 font-medium">{title(String(label))}</p>{payload.map((p) => <p key={p.dataKey} className="flex items-center gap-2 text-muted"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}<span className="tnum ml-auto pl-3 font-semibold text-ink">{fmt(Number(p.value))}</span></p>)}</div>;
}
/** A chart with a legend for two series, a hover tooltip and a table with the same numbers. */
export function ChartCard({ title, sub, data, x, xLabel, series, kind = 'bar', fmt = num, axis = fmt, fmtX = (v) => v, height = 230, className, empty = 'No data for this period', footer }: { title: string; sub?: ReactNode; data: Row[]; x: string; xLabel: string; series: Series[]; kind?: 'bar' | 'rows' | 'line' | 'area'; fmt?: (v: number) => string; axis?: (v: number) => string; fmtX?: (v: string) => string; height?: number; className?: string; empty?: string; footer?: ReactNode }) {
  const [table, setTable] = useState(false), none = !data.some((r) => series.some((s) => Number(r[s.key]) > 0));
  const tip = <Tooltip cursor={{ fill: 'var(--subtle)', stroke: 'var(--line-strong)' }} content={<Tip fmt={fmt} title={fmtX} />} isAnimationActive={false} />;
  const grid = <CartesianGrid stroke="var(--line)" vertical={kind === 'rows'} horizontal={kind !== 'rows'} />;
  const xa = <XAxis dataKey={x} tickFormatter={fmtX} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--line-strong)' }} minTickGap={16} />, ya = <YAxis tickFormatter={axis} tick={tick} tickLine={false} axisLine={false} width={48} allowDecimals={false} />;
  const m = { top: 8, right: 8, left: 0, bottom: 0 }, h = kind === 'rows' ? Math.max(120, data.length * 34 + 30) : height;
  return (
    <Card className={cn('flex min-w-0 flex-col p-4', className)}>
      <div className="mb-2 flex items-start gap-2"><div className="min-w-0 flex-1"><h2 className="font-semibold">{title}</h2>{sub && <p className="text-[13px] text-muted">{sub}</p>}</div>
        {series.length > 1 && !none && <ul className="flex flex-wrap gap-x-3 pt-0.5 text-xs text-muted">{series.map((s, i) => <li key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: COLORS[i] }} />{s.label}</li>)}</ul>}
        <Button variant="ghost" size="icon-sm" aria-label={table ? `Show ${title} as a chart` : `Show ${title} as a table`} onClick={() => setTable(!table)}>{table ? <BarChart3 className="size-4 text-muted" /> : <Table2 className="size-4 text-muted" />}</Button></div>
      {none ? <Empty title={empty} /> : table ? <TableWrap label={title} className="max-h-72 overflow-y-auto"><Table className="text-[13px]"><thead><tr><Th>{xLabel}</Th>{series.map((s) => <Th key={s.key} className="text-right">{s.label}</Th>)}</tr></thead><tbody>{data.map((r) => <tr key={String(r[x])}><Td>{fmtX(String(r[x]))}</Td>{series.map((s) => <Td key={s.key} className="tnum text-right">{fmt(Number(r[s.key]))}</Td>)}</tr>)}</tbody></Table></TableWrap>
        : <div role="img" aria-label={`${title}. Use the table button for the numbers.`} style={{ height: h }}><ResponsiveContainer width="100%" height="100%">
          {kind === 'line' ? <LineChart data={data} margin={m}>{grid}{xa}{ya}{tip}{series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} stroke={COLORS[i]} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: 'var(--card)', strokeWidth: 2 }} isAnimationActive={false} />)}</LineChart>
            : kind === 'area' ? <AreaChart data={data} margin={m}>{grid}{xa}{ya}{tip}{series.map((s, i) => <Area key={s.key} dataKey={s.key} name={s.label} stroke={COLORS[i]} strokeWidth={2} fill={COLORS[i]} fillOpacity={0.12} isAnimationActive={false} />)}</AreaChart>
              : kind === 'rows' ? <BarChart data={data} layout="vertical" margin={{ ...m, right: 44 }} barGap={2}>{grid}<XAxis type="number" hide /><YAxis type="category" dataKey={x} tick={tick} tickLine={false} axisLine={{ stroke: 'var(--line-strong)' }} width={130} interval={0} tickFormatter={(v: string) => (v.length > 19 ? `${v.slice(0, 18)}…` : v)} />{tip}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLORS[i]} radius={[0, 4, 4, 0]} maxBarSize={series.length > 1 ? 10 : 16} isAnimationActive={false} label={series.length === 1 ? { position: 'right', fill: 'var(--ink)', fontSize: 12, formatter: (v: unknown) => fmt(Number(v)) } : undefined} />)}</BarChart>
                : <BarChart data={data} margin={m} barGap={2}>{grid}{xa}{ya}{tip}{series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLORS[i]} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />)}</BarChart>}
        </ResponsiveContainer></div>}
      {footer}
    </Card>
  );
}
