'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Avatar, Button, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { LANGUAGES, LEAD_STATUSES, PRIORITIES } from '@nexzware/shared';
import { leadInput, leadUpdate } from '@nexzware/validation';
import { Search, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { api, qs, useAct, useCan, useDirectory, useGet, useLookups } from '@/lib/api';
import { label } from '@/lib/format';
import type { LeadPage, LeadRow } from '@/lib/types';

export function useDebounced<T>(v: T, ms = 250) { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }
/** Search box that updates the page filter after typing stops. */
export function SearchBox({ value, onChange, placeholder, className, label: name = 'Search' }: { value?: string; onChange: (v: string) => void; placeholder: string; className?: string; label?: string }) {
  const [v, setV] = useState(value ?? ''), d = useDebounced(v), sent = useRef(value ?? ''), cb = useRef(onChange);
  useEffect(() => { cb.current = onChange; });
  useEffect(() => { if (d !== sent.current) { sent.current = d; cb.current(d); } }, [d]);
  useEffect(() => { if ((value ?? '') !== sent.current) { sent.current = value ?? ''; setV(value ?? ''); } }, [value]);
  return <div className={`relative ${className ?? ''}`}><Search className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted" aria-hidden /><Input type="search" aria-label={name} placeholder={placeholder} value={v} onChange={(e) => setV(e.target.value)} className="pl-10" /></div>;
}

export type LeadPick = { id: string; name: string; company?: string | null };
export function LeadPicker({ value, onChange, id, filter = '', ...p }: { value: LeadPick | null; onChange: (l: LeadPick | null) => void; id?: string; filter?: string; 'aria-invalid'?: boolean }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [at, setAt] = useState(0), d = useDebounced(q);
  const { data, isFetching } = useGet<LeadPage>(open && d.trim().length > 1 ? `leads?pageSize=8&search=${encodeURIComponent(d.trim())}${filter}` : null);
  const rows = d.trim().length > 1 ? (data?.items ?? []) : [];
  const pick = (l: LeadRow) => { onChange({ id: l.id, name: l.name, company: l.company }); setOpen(false); setQ(''); };
  if (value) return <div className="flex h-10 items-center gap-2 rounded-[10px] border border-line-strong px-3 text-sm"><span className="min-w-0 flex-1 truncate font-medium">{value.name}{value.company && <span className="font-normal text-muted"> · {value.company}</span>}</span><button type="button" aria-label="Choose another customer" onClick={() => onChange(null)} className="rounded p-1 text-muted hover:bg-subtle"><X className="size-4" /></button></div>;
  return (
    <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Input id={id} role="combobox" aria-expanded={open && rows.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" placeholder="Search by name, company, phone or enquiry ID" value={q} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }} {...p}
        onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(rows.length - 1, a + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); } else if (e.key === 'Enter' && rows[at]) { e.preventDefault(); pick(rows[at]!); } }} />
      {open && d.trim().length > 1 && <div id={`${id}-list`} role="listbox" className="absolute inset-x-0 top-11 z-20 max-h-64 overflow-y-auto rounded-xl border bg-card p-1.5 shadow-pop">
        {rows.map((l, i) => <button key={l.id} type="button" role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(l)} className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left ${i === at ? 'bg-subtle' : 'hover:bg-subtle'}`}><Avatar name={l.name} className="size-8" /><span className="min-w-0"><span className="block truncate text-sm font-medium">{l.name}</span><span className="block truncate text-xs text-muted">{[l.company, l.code].filter(Boolean).join(' · ')}</span></span></button>)}
        {!rows.length && <p className="px-2 py-2 text-[13px] text-muted">{isFetching ? 'Searching…' : 'No matching customer'}</p>}
      </div>}
    </div>
  );
}

type FormValues = Record<'name' | 'company' | 'phone' | 'altPhone' | 'email' | 'address' | 'city' | 'state' | 'language' | 'serviceId' | 'sourceId' | 'campaignId' | 'budget' | 'priority' | 'remarks' | 'assignedToId' | 'status', string> & { version?: number };
const EMPTY: FormValues = { name: '', company: '', phone: '', altPhone: '', email: '', address: '', city: '', state: '', language: '', serviceId: '', sourceId: '', campaignId: '', budget: '', priority: 'NORMAL', remarks: '', assignedToId: '', status: 'NEW' };
type EditLead = { id: string; version: number } & Partial<Record<keyof FormValues, unknown>>;
/** Adds or edits a lead. The same schema runs here and on the server. */
export function LeadFormDialog({ open, onOpenChange, lead, phone, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; lead?: EditLead | null; phone?: string; onSaved?: (l: { id: string }) => void }) {
  const can = useCan(), { data: look } = useLookups(), { data: people } = useDirectory();
  const [dup, setDup] = useState<{ id: string; code: string; name: string } | null>(null);
  const masked = !!lead && !can('leads.view_phone');
  const { register, handleSubmit, reset, setError, formState: { errors } } = useForm<FormValues>({ defaultValues: EMPTY, resolver: zodResolver(lead ? leadUpdate : leadInput) as unknown as Resolver<FormValues> });
  useEffect(() => {
    if (!open) return;
    setDup(null);
    reset(lead ? ({ ...Object.fromEntries([...Object.keys(EMPTY), 'version'].map((k) => [k, (lead as Record<string, unknown>)[k] ?? ''])), ...(masked ? { phone: '', altPhone: '' } : {}) } as FormValues) : { ...EMPTY, phone: phone ?? '' });
  }, [open, lead, phone, reset, masked]);
  const save = useAct<FormValues, { id: string }>((v) => {
    const { assignedToId, status, phone: ph, altPhone, ...rest } = v, body: Record<string, unknown> = { ...rest };
    if (!masked) Object.assign(body, { phone: ph, altPhone });
    if (lead) { if (status && status !== lead.status) body.status = status; } else { delete body.version; body.assignedToId = assignedToId || null; }
    return api(lead ? `leads/${lead.id}` : 'leads', { method: lead ? 'PATCH' : 'POST', body });
  }, {
    ok: lead ? 'Enquiry updated' : 'Enquiry added', refresh: ['leads', 'call-desk', 'dashboard'], onOk: (r) => { onOpenChange(false); onSaved?.(r); },
    onError: (e) => { const d = e.details as { duplicate?: typeof dup } | undefined; if (d && 'duplicate' in d && d.duplicate) { setDup(d.duplicate); return true; } if (Array.isArray(e.details)) { for (const x of e.details as { path: string; message: string }[]) setError(x.path as keyof FormValues, { message: x.message }); return true; } },
  });
  const f = (name: keyof FormValues, text: string, el: React.ReactElement, opts: { required?: boolean; hint?: string } = {}) => <Field label={text} error={errors[name]?.message as string | undefined} required={opts.required} hint={opts.hint}>{el}</Field>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title={lead ? 'Edit enquiry' : 'Add enquiry'} footer={<><Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" form="lead-form" loading={save.isPending}>{lead ? 'Save changes' : 'Add enquiry'}</Button></>}>
      <form id="lead-form" noValidate onSubmit={handleSubmit((v) => save.mutate(v))} className="grid gap-4 sm:grid-cols-2">
        {dup && <p role="alert" className="rounded-[10px] bg-warn-soft px-3 py-2 text-sm text-warn-ink sm:col-span-2">This number already belongs to <Link className="font-semibold underline" href={`/leads/${dup.id}`}>{dup.name} ({dup.code})</Link>.</p>}
        {f('name', 'Full Name', <Input {...register('name')} autoFocus />, { required: true })}
        {f('company', 'Company', <Input {...register('company')} />)}
        {masked ? <p className="rounded-[10px] bg-subtle px-3 py-2 text-[13px] text-muted sm:col-span-2">Phone numbers are hidden for your role. Ask your team leader to change one.</p> : <>{f('phone', 'Phone', <Input {...register('phone')} inputMode="tel" placeholder="+91" />, { required: true })}{f('altPhone', 'Alternate phone', <Input {...register('altPhone')} inputMode="tel" />)}</>}
        {f('email', 'Email', <Input {...register('email')} type="email" />)}
        {f('budget', 'Budget (₹)', <Input {...register('budget')} inputMode="decimal" />)}
        {f('serviceId', 'Product / Service', <Select {...register('serviceId')}><option value="">Not set</option>{look?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>)}
        {f('sourceId', 'Source', <Select {...register('sourceId')}><option value="">Not set</option>{look?.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>)}
        {f('language', 'Preferred language', <Select {...register('language')}><option value="">Not set</option>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</Select>)}
        {f('priority', 'Priority', <Select {...register('priority')}>{PRIORITIES.map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select>)}
        {f('city', 'City', <Input {...register('city')} />)}
        {f('state', 'State', <Input {...register('state')} />)}
        {f('campaignId', 'Campaign', <Select {...register('campaignId')}><option value="">None</option>{look?.campaigns.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>)}
        {lead ? f('status', 'Status', <Select {...register('status')}>{LEAD_STATUSES.filter((s) => s !== 'CONVERTED' || lead.status === 'CONVERTED').map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>) : can('enquiries.assign') ? f('assignedToId', 'Assign to', <Select {...register('assignedToId')}><option value="">Leave unassigned</option>{people?.filter((p) => p.mine && ['TELECALLER', 'SALES_EXECUTIVE', 'TEAM_LEADER'].includes(p.role)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>) : null}
        <div className="sm:col-span-2">{f('address', 'Address', <Input {...register('address')} />)}</div>
        <div className="sm:col-span-2">{f('remarks', 'Remarks', <Textarea {...register('remarks')} />)}</div>
      </form>
    </Dialog>
  );
}
export const leadHref = (id: string) => `/leads/${id}`;
export const listUrl = (path: string, f: Record<string, string | undefined>, extra: Record<string, string | number> = {}) => `${path}${qs({ ...f, ...extra })}`;
