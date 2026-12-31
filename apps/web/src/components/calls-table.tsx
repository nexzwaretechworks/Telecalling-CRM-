'use client';
import { Badge, Button, Dialog, Empty, Skeleton, Table, TableWrap, Td, Th } from '@nexzware/ui';
import { ArrowDownLeft, ArrowUpRight, Play } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, useAct, useCan } from '@/lib/api';
import { fmtShort, formatDuration, label, tone } from '@/lib/format';
import type { CallRow } from '@/lib/types';

export function RecordingDialog({ call, onClose }: { call: CallRow | null; onClose: () => void }) {
  const [src, setSrc] = useState<{ id: string; url: string; isSimulated: boolean } | null>(null);
  const load = useAct((id: string) => api<{ url: string; isSimulated: boolean }>(`calls/${id}/recording`), { onOk: (r, id) => setSrc({ ...r, id }) });
  const ready = src?.id === call?.id ? src : null;
  return <Dialog open={!!call} onOpenChange={(o) => { if (!o) { setSrc(null); onClose(); } }} title="Call recording" description={call && `${call.lead?.name ?? call.phone} · ${call.user?.name ?? ''} · ${fmtShort(call.startedAt)}`}>
    {ready ? <><audio controls autoPlay src={ready.url} className="w-full" />{ready.isSimulated && <p className="mt-3 text-[13px] text-muted">This is a demo tone. Simulated calls have no real conversation to record.</p>}</> : <Button loading={load.isPending} onClick={() => load.mutate(call!.id)}><Play className="size-4" />Load recording</Button>}
    {call?.summary && <div className="mt-4"><p className="text-sm font-semibold">Summary</p><p className="text-sm text-muted">{call.summary}</p></div>}
  </Dialog>;
}
export function CallsTable({ rows, action }: { rows?: CallRow[]; action?: (c: CallRow) => React.ReactNode }) {
  const [play, setPlay] = useState<CallRow | null>(null), can = useCan();
  if (!rows) return <div className="space-y-2 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10" />)}</div>;
  if (!rows.length) return <Empty title="No calls match">Change the filters, or start a call from the Call Desk.</Empty>;
  return <><TableWrap label="Calls"><Table><thead><tr><Th>Customer</Th><Th>Employee</Th><Th>Started</Th><Th>Duration</Th><Th>Result</Th><Th>Outcome</Th><Th><span className="sr-only">Actions</span></Th></tr></thead><tbody>{rows.map((c) => (
    <tr key={c.id} className="hover:bg-subtle"><Td className="min-w-[11rem]"><span className="flex items-center gap-2.5">{c.direction === 'INBOUND' ? <ArrowDownLeft className="size-4 shrink-0 text-ok" aria-label="Incoming" /> : <ArrowUpRight className="size-4 shrink-0 text-brand-ink" aria-label="Outgoing" />}<span>{c.lead ? <Link className="font-medium hover:text-brand-ink hover:underline" href={`/leads/${c.lead.id}`}>{c.lead.name}</Link> : 'Unknown'}<span className="tnum block text-xs text-muted">{c.phone}{c.isSimulated && ' · Demo'}</span></span></span></Td><Td>{c.user?.name ?? '-'}</Td><Td className="whitespace-nowrap">{fmtShort(c.startedAt)}</Td><Td className="tnum">{c.connectedAt ? formatDuration(c.talkSeconds) : '-'}</Td>
      <Td><Badge tone={c.connectedAt ? 'ok' : c.missed ? 'bad' : 'neutral'}>{c.connectedAt ? 'Connected' : c.missed ? 'Missed' : 'Not connected'}</Badge></Td><Td>{c.outcome ? <Badge tone={tone(c.outcome)}>{label(c.outcome)}</Badge> : <span className="text-muted">-</span>}</Td><Td className="text-right whitespace-nowrap">{c.recording && can('recordings.listen') && <Button variant="ghost" size="sm" onClick={() => setPlay(c)}><Play className="size-4" />Play</Button>}{action?.(c)}</Td></tr>))}</tbody></Table></TableWrap><RecordingDialog call={play} onClose={() => setPlay(null)} /></>;
}
