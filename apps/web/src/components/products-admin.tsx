'use client';
import { Badge, Button, buttonClass, Card, Dialog, Field, Input, PageHead, Pager, Select, Textarea } from '@nexzware/ui';
import { Download, Eye, Package, Pencil, Plus, Power, RotateCcw, Trash2, Wrench } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { DataTable, Two } from '@/components/data-table';
import { SearchBox } from '@/components/lead-ui';
import { api, fieldErrors, useAct, useCan, useGet } from '@/lib/api';
import { dayOf, fmtDate, formatINR } from '@/lib/format';
import type { ServiceRow } from '@/lib/types';

type Kind = 'PRODUCT' | 'SERVICE';
type Links = { leads: number; deals: number; admissions: number; quotationItems: number; campaigns: number };
type Row = ServiceRow & { kind?: string; code?: string | null; category?: string | null; notes?: string | null; createdAt: string | Date; _count?: Links };
type Form = { name: string; code: string; kind: Kind; category: string; description: string; unitPrice: string; taxRate: string; duration: string; isActive: boolean; notes: string };

const KIND: Record<Kind, string> = { PRODUCT: 'Product', SERVICE: 'Service' };
const blank = (kind: Kind): Form => ({ name: '', code: '', kind, category: '', description: '', unitPrice: '', taxRate: '18', duration: '', isActive: true, notes: '' });
const fromRow = (r: Row): Form => ({ name: r.name, code: r.code ?? '', kind: (r.kind as Kind) ?? 'SERVICE', category: r.category ?? '', description: r.description ?? '', unitPrice: String(Number(r.unitPrice)), taxRate: String(Number(r.taxRate)), duration: r.duration ?? '', isActive: r.isActive, notes: r.notes ?? '' });
const used = (r: Row) => { const n = r._count; return n ? n.leads + n.deals + n.admissions + n.quotationItems + n.campaigns : 0; };
const PER_PAGE = 20;
const REFRESH = ['services', 'lookups', 'leads', 'dashboard', 'reports'];

/** Client-side checks, shown inline before anything is sent. The server checks the same rules again. */
function check(v: Form) {
  const e: Record<string, string> = {};
  if (!v.name.trim()) e.name = 'Enter a name';
  const price = v.unitPrice.trim() === '' ? 0 : Number(v.unitPrice);
  if (!Number.isFinite(price) || price < 0) e.unitPrice = 'Enter a price of 0 or more';
  else if (Math.round(price * 100) !== price * 100) e.unitPrice = 'Use at most two decimals';
  const tax = v.taxRate.trim() === '' ? 0 : Number(v.taxRate);
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) e.taxRate = 'Enter a percentage from 0 to 100';
  if (v.code && !/^[A-Za-z0-9._/-]+$/.test(v.code.trim())) e.code = 'Use letters, numbers, dot, dash, slash or underscore';
  return e;
}

function ItemDialog({ open, row, kind, onClose }: { open: boolean; row: Row | null; kind: Kind; onClose: () => void }) {
  const start = row ? fromRow(row) : blank(kind), [v, setV] = useState<Form>(start), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (open) { setV(row ? fromRow(row) : blank(kind)); setErr({}); } }, [open, row, kind]);
  const put = <K extends keyof Form>(k: K, x: Form[K]) => { setV((s) => ({ ...s, [k]: x })); if (err[k]) setErr((s) => { const n = { ...s }; delete n[k]; return n; }); };
  const save = useAct(() => {
    // Brochure details that this form does not show are sent back unchanged, so an edit never clears them.
    const keep = row ? { mode: row.mode, eligibility: row.eligibility, syllabus: row.syllabus, highlights: row.highlights, discountedFee: row.discountedFee == null ? null : Number(row.discountedFee), batches: row.batches ?? [], upcomingBatchAt: row.upcomingBatchAt ? dayOf(row.upcomingBatchAt) : null } : {};
    const body = { ...keep, name: v.name.trim(), code: v.code.trim() || null, kind: v.kind, category: v.category.trim() || null, description: v.description.trim() || null, unitPrice: v.unitPrice.trim() || '0', taxRate: v.taxRate.trim() || '0', duration: v.duration.trim() || null, isActive: v.isActive, notes: v.notes.trim() || null };
    return api(row ? `services/${row.id}` : 'services', { method: row ? 'PUT' : 'POST', body });
  }, { ok: row ? `${KIND[v.kind]} updated` : `${KIND[v.kind]} added`, refresh: REFRESH, onOk: onClose, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const submit = () => { if (save.isPending) return; const e = check(v); setErr(e); if (!Object.keys(e).length) save.mutate(); };
  const total = (Number(v.unitPrice) || 0) * (1 + (Number(v.taxRate) || 0) / 100), noun = KIND[v.kind].toLowerCase();
  return (
    <Dialog wide open={open} onOpenChange={(o) => !o && !save.isPending && onClose()} title={row ? `Edit ${noun}` : `Add ${noun}`} description={row ? row.name : 'Active items are offered on new enquiries straight away.'}
      footer={<div className="flex w-full flex-wrap items-center gap-2"><Button variant="ghost" onClick={() => { setV(start); setErr({}); }} disabled={save.isPending}><RotateCcw className="size-4" />Reset</Button><span className="flex-1" /><Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button><Button loading={save.isPending} onClick={submit}>{row ? 'Update' : 'Save'}</Button></div>}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); submit(); } }} className="grid gap-4 sm:grid-cols-2">
        <Field className="sm:col-span-2" label="Product / Service name" required error={err.name}><Input autoFocus value={v.name} maxLength={120} onChange={(e) => put('name', e.target.value)} /></Field>
        <Field label="Type" required error={err.kind}><Select value={v.kind} onChange={(e) => put('kind', e.target.value as Kind)}><option value="PRODUCT">Product</option><option value="SERVICE">Service</option></Select></Field>
        <Field label="Code" hint="Optional. Must be unique." error={err.code}><Input value={v.code} maxLength={40} onChange={(e) => put('code', e.target.value)} /></Field>
        <Field label="Category" error={err.category}><Input value={v.category} maxLength={80} onChange={(e) => put('category', e.target.value)} /></Field>
        <Field label="Status"><Select value={v.isActive ? 'on' : 'off'} onChange={(e) => put('isActive', e.target.value === 'on')}><option value="on">Active</option><option value="off">Inactive</option></Select></Field>
        <Field className="sm:col-span-2" label="Description" error={err.description}><Textarea className="min-h-16" maxLength={500} value={v.description} onChange={(e) => put('description', e.target.value)} /></Field>
        <Field label="Price (₹)" hint="Before tax." error={err.unitPrice}><Input inputMode="decimal" value={v.unitPrice} placeholder="0" onChange={(e) => put('unitPrice', e.target.value)} /></Field>
        <Field label="Tax %" hint={`Optional. Total ${formatINR(total.toFixed(2))}`} error={err.taxRate}><Input inputMode="decimal" value={v.taxRate} onChange={(e) => put('taxRate', e.target.value)} /></Field>
        <Field label="Duration" hint='If applicable, for example "6 months".' error={err.duration}><Input value={v.duration} maxLength={60} onChange={(e) => put('duration', e.target.value)} /></Field>
        <Field className="sm:col-span-2" label="Additional notes" hint="Internal. Not printed on brochures or quotations." error={err.notes}><Textarea className="min-h-20" maxLength={2000} value={v.notes} onChange={(e) => put('notes', e.target.value)} /></Field>
      </form>
    </Dialog>
  );
}

function ViewDialog({ row, admin, onClose, onEdit }: { row: Row | null; admin: boolean; onClose: () => void; onEdit: (r: Row) => void }) {
  const n = row?._count;
  const facts: [string, string][] = row ? [['Type', KIND[(row.kind as Kind) ?? 'SERVICE']], ['Code', row.code || '-'], ['Category', row.category || '-'], ['Price', formatINR(String(row.unitPrice))], ['Tax', `${Number(row.taxRate)}%`], ['Duration', row.duration || '-'], ['Status', row.isActive ? 'Active' : 'Inactive'], ['Created', fmtDate(row.createdAt)], ['Used on', n ? `${n.leads} enquiries · ${n.deals + n.admissions} conversions · ${n.quotationItems} quotation lines` : '-']] : [];
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()} title={row?.name ?? ''} footer={<><a className={buttonClass({ variant: 'outline' })} href={row ? `/api/v1/services/${row.id}/brochure` : undefined} target="_blank" rel="noopener noreferrer"><Download className="size-4" />Brochure</a>{admin && row && <Button onClick={() => { onClose(); onEdit(row); }}><Pencil className="size-4" />Edit</Button>}</>}>
      {row && <div className="space-y-4">
        {row.description && <p className="text-sm">{row.description}</p>}
        <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">{facts.map(([k, x]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 break-words">{x}</dd></div>)}</dl>
        {row.notes && <div><p className="mb-1 text-[13px] font-medium">Additional notes</p><p className="text-sm whitespace-pre-wrap text-muted">{row.notes}</p></div>}
      </div>}
    </Dialog>
  );
}

/** Products & Services: the catalog offered on enquiries, conversions and quotations. Administrators add, edit, activate and delete items. */
export function ProductsAdmin() {
  const can = useCan(), admin = can('settings.manage');
  const { data, error, refetch } = useGet<Row[]>('services?all=true');
  const [search, setSearch] = useState(''), [kind, setKind] = useState(''), [status, setStatus] = useState(''), [category, setCategory] = useState(''), [page, setPage] = useState(1);
  const [form, setForm] = useState<{ row: Row | null; kind: Kind } | null>(null), [view, setView] = useState<Row | null>(null), [del, setDel] = useState<Row | null>(null);
  const categories = useMemo(() => [...new Set((data ?? []).map((r) => r.category).filter((c): c is string => !!c))].sort(), [data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((r) => (!q || [r.name, r.code, r.category, r.description].some((x) => x?.toLowerCase().includes(q))) && (!kind || (r.kind ?? 'SERVICE') === kind) && (!status || (status === 'on') === r.isActive) && (!category || r.category === category));
  }, [data, search, kind, status, category]);
  useEffect(() => setPage(1), [search, kind, status, category]);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)), shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const toggle = useAct((r: Row) => api(`services/${r.id}/status`, { body: { isActive: !r.isActive } }), { ok: 'Status updated', refresh: REFRESH });
  const remove = useAct((r: Row) => api(`services/${r.id}`, { method: 'DELETE' }), { ok: 'Deleted', refresh: REFRESH, onOk: () => setDel(null) });
  const add = (k: Kind) => setForm({ row: null, kind: k });
  const addButtons = admin && <><Button onClick={() => add('PRODUCT')}><Plus className="size-4" />Add Product</Button><Button variant="outline" onClick={() => add('SERVICE')}><Plus className="size-4" />Add Service</Button></>;
  const filtered = !!(search || kind || status || category);

  return <>
    <PageHead title="Products & Services" sub="Offered on enquiries, conversions and quotations. Only active items can be chosen on new enquiries.">{addButtons}</PageHead>
    <Card>
      <div className="flex flex-wrap gap-2 border-b p-3">
        <SearchBox className="w-full sm:w-64 [&_input]:h-9" value={search} onChange={(s) => setSearch(s ?? '')} placeholder="Name, code or category" />
        <Select aria-label="Type" wrapClass="w-36" className="h-9 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All types</option><option value="PRODUCT">Products</option><option value="SERVICE">Services</option></Select>
        <Select aria-label="Status" wrapClass="w-36" className="h-9 text-[13px]" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option value="on">Active</option><option value="off">Inactive</option></Select>
        {categories.length > 0 && <Select aria-label="Category" wrapClass="w-44" className="h-9 text-[13px]" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</Select>}
      </div>
      <DataTable label="Products & Services" rows={data ? shown : undefined} error={error} onRetry={() => void refetch()} onOpen={setView}
        empty={filtered ? 'Nothing matches these filters' : 'No products or services yet'} emptyBody={!filtered && (admin ? <span className="mt-3 flex flex-wrap justify-center gap-2">{addButtons}</span> : 'An administrator adds them here.')}
        cols={[
          { head: 'Name', cell: (r) => <Two a={r.name} b={r.description ?? undefined} /> },
          { head: 'Code', cell: (r) => <span className="tnum text-[13px]">{r.code || '-'}</span> },
          { head: 'Type', cell: (r) => <span className="inline-flex items-center gap-1.5 text-[13px]">{(r.kind ?? 'SERVICE') === 'PRODUCT' ? <Package className="size-3.5 text-muted" /> : <Wrench className="size-3.5 text-muted" />}{KIND[(r.kind as Kind) ?? 'SERVICE']}</span> },
          { head: 'Category', cell: (r) => r.category || '-' },
          { head: 'Price', right: true, cell: (r) => formatINR(String(r.unitPrice)) },
          { head: 'Status', cell: (r) => <Badge tone={r.isActive ? 'ok' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</Badge> },
          { head: 'Created', cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.createdAt)}</span> },
          { head: 'Actions', srHead: true, right: true, cell: (r) => <span className="flex justify-end gap-0.5">
            <Button variant="ghost" size="icon-sm" aria-label={`View ${r.name}`} title="View details" onClick={() => setView(r)}><Eye className="size-4" /></Button>
            {admin && <>
              <Button variant="ghost" size="icon-sm" className="text-brand-ink" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => setForm({ row: r, kind: (r.kind as Kind) ?? 'SERVICE' })}><Pencil className="size-4" /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`${r.isActive ? 'Deactivate' : 'Activate'} ${r.name}`} title={r.isActive ? 'Deactivate' : 'Activate'} loading={toggle.isPending && toggle.variables?.id === r.id} onClick={() => toggle.mutate(r)}><Power className={r.isActive ? 'size-4 text-ok-ink' : 'size-4 text-muted'} /></Button>
              <Button variant="ghost" size="icon-sm" className="text-bad-ink hover:bg-bad-soft" aria-label={`Delete ${r.name}`} title="Delete" onClick={() => setDel(r)}><Trash2 className="size-4" /></Button>
            </>}
          </span> },
        ]} />
      {rows.length > PER_PAGE && <Pager page={page} pages={pages} total={rows.length} onPage={setPage} />}
    </Card>
    <ItemDialog open={!!form} row={form?.row ?? null} kind={form?.kind ?? 'SERVICE'} onClose={() => setForm(null)} />
    <ViewDialog row={view} admin={admin} onClose={() => setView(null)} onEdit={(r) => setForm({ row: r, kind: (r.kind as Kind) ?? 'SERVICE' })} />
    <Dialog open={!!del} onOpenChange={(o) => !o && !remove.isPending && setDel(null)} title={del && used(del) ? `${del.name} is in use` : `Delete ${del?.name ?? ''}?`}
      description={del && used(del) ? 'It is linked to enquiries, conversions, quotations or campaigns, so it cannot be deleted. Deactivate it instead: history is kept and it is no longer offered on new enquiries.' : 'This cannot be undone.'}
      footer={<><Button variant="outline" onClick={() => setDel(null)} disabled={remove.isPending}>Cancel</Button>{del && used(del) ? (del.isActive && <Button onClick={() => { toggle.mutate(del); setDel(null); }}>Deactivate instead</Button>) : <Button variant="danger" loading={remove.isPending} onClick={() => del && remove.mutate(del)}><Trash2 className="size-4" />Delete</Button>}</>} />
  </>;
}
