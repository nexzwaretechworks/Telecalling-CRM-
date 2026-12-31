'use client';
import { Button, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { TICKET_CATEGORIES } from '@nexzware/shared';
import { useEffect, useState } from 'react';
import { api, fieldErrors, qs, useAct, useDirectory, useGet } from '@/lib/api';
import { label } from '@/lib/format';
import type { CustomerPage } from '@/lib/types';
import { SearchBox } from './lead-ui';

export const useSupportStaff = () => { const { data } = useDirectory(); return data?.filter((p) => p.role === 'CUSTOMER_SUPPORT'); };
export function TicketForm({ open, onClose, customer: fixed, onSaved }: { open: boolean; onClose: () => void; customer?: { id: string; name: string }; onSaved?: (id: string) => void }) {
  const staff = useSupportStaff(), blank = { subject: '', description: '', category: 'GENERAL', priority: 'NORMAL', assigneeId: '' }, [v, setV] = useState(blank), [cust, setCust] = useState<{ id: string; name: string } | null>(null), [search, setSearch] = useState(''), [err, setErr] = useState<Record<string, string>>({});
  const { data: found } = useGet<CustomerPage>(open && !fixed && !cust ? `customers${qs({ search, pageSize: 6 })}` : null);
  useEffect(() => { if (open) { setV(blank); setErr({}); setCust(fixed ?? null); setSearch(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAct(() => api<{ id: string }>('tickets', { body: { ...v, customerId: cust!.id } }), { ok: 'Ticket created', refresh: ['tickets', 'customers'], onOk: (r) => { onClose(); onSaved?.(r.id); }, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title="New support ticket" description={fixed?.name} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => (cust ? save.mutate() : setErr({ customerId: 'Choose a customer' }))}>Create ticket</Button></>}><div className="space-y-4">
    {!fixed && (cust ? <div className="flex items-center justify-between rounded-[10px] border px-3 py-2 text-sm"><span className="font-medium">{cust.name}</span><Button variant="ghost" size="sm" onClick={() => setCust(null)}>Change</Button></div> : <div><p className="mb-1.5 text-[13px] font-medium">Customer *</p><SearchBox label="Find a customer" value={search} onChange={setSearch} placeholder="Name, company or ID" /><ul className="mt-1.5 divide-y rounded-[10px] border">{found?.items.map((c) => <li key={c.id}><button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-subtle" onClick={() => { setCust(c); setErr({}); }}>{c.name}<span className="text-muted">{c.company && `, ${c.company}`}</span></button></li>)}</ul>{err.customerId && <p role="alert" className="mt-1 text-[13px] text-bad-ink">{err.customerId}</p>}</div>)}
    <Field label="Subject" required error={err.subject}><Input value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} /></Field><Field label="Description" required error={err.description}><Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="Category"><Select value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })}>{TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}</Select></Field><Field label="Priority"><Select value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}>{['LOW', 'NORMAL', 'HIGH'].map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select></Field></div><Field label="Assign to"><Select value={v.assigneeId} onChange={(e) => setV({ ...v, assigneeId: e.target.value })}><option value="">Me</option>{staff?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field></div></Dialog>;
}
