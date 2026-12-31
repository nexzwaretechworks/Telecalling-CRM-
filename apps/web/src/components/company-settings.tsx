'use client';
import { Badge, Button, buttonClass, Card, Checkbox, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { CURRENCIES, COURSE_MODES } from '@nexzware/validation';
import { Download, FileUp, ImageUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { BATCHES } from '@nexzware/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DataTable, Two } from '@/components/data-table';
import { api, ApiError, fieldErrors, useAct, useCan, useGet } from '@/lib/api';
import { BATCH_NAME, dayOf, fmtDate, formatINR, label } from '@/lib/format';
import type { AdminSettings, ServiceRow } from '@/lib/types';

type Kind = 'logo' | 'favicon' | 'signature' | 'seal';
const ASSETS: [Kind, string, string][] = [
  ['logo', 'Logo', 'Leave empty to use the built-in Telecalling CRM logo. An uploaded logo replaces it on the sign-in page, the top bar and every PDF. PNG or JPG, up to 1 MB.'],
  ['favicon', 'Favicon', 'The small icon in the browser tab. Square PNG, 64 × 64 or larger, up to 256 KB.'],
  ['signature', 'Signature', 'Printed above the signatory name on quotations and conversion letters. PNG with a transparent background.'],
  ['seal', 'Seal', 'Company seal next to the signature. PNG with a transparent background.'],
];
const src = (k: Kind, stamp: string) => (k === 'logo' || k === 'favicon' ? `/api/v1/public/brand/${k}?v=${stamp}` : `/api/v1/admin/branding/${k}?v=${stamp}`);

/** Settings → Company: one place for the details shown on the sign-in page, the footer, documents and exports. */
export function CompanyPanel({ data }: { data: AdminSettings }) {
  const o = data.organization, b = data.settings.branding, [v, setV] = useState<Record<string, string>>({}), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => {
    setV({ name: o.name, website: o.website ?? '', phone: o.phone ?? '', email: o.email ?? '', address: o.address ?? '', timezone: o.timezone, currency: o.currency, gstin: data.settings.documents.gstin,
      productName: b.productName, tagline: b.tagline, telegram: b.telegram, location: b.location, supportHours: b.supportHours, primaryColor: b.primaryColor, accentColor: b.accentColor, pdfHeader: b.pdfHeader, pdfFooter: b.pdfFooter, signatoryName: b.signatoryName, signatoryTitle: b.signatoryTitle });
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAct(async () => {
    await api('admin/organization', { method: 'PUT', body: { name: v.name, website: v.website, phone: v.phone, email: v.email, address: v.address, timezone: v.timezone, currency: v.currency } });
    const { gstin, name: _n, website: _w, phone: _p, email: _e, address: _a, timezone: _t, currency: _c, ...brand } = v;
    await api('admin/settings', { method: 'PUT', body: { ...data.settings, documents: { ...data.settings.documents, gstin }, branding: { ...b, ...brand } } });
  }, { ok: 'Company details saved. Documents and exports use them from now on.', refresh: ['admin', 'me', 'public'], onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(Object.fromEntries(Object.entries(m).map(([k, x]) => [k.replace(/^(branding|documents)\./, ''), x]))); return true; } } });
  // Some browsers list India as Asia/Calcutta, so the saved zone is always offered, or the select would show (and save) the first zone.
  const zones = useMemo(() => { let z: string[] = []; try { z = Intl.supportedValuesOf('timeZone'); } catch { /* old browser */ } return [...new Set([v.timezone || 'Asia/Kolkata', 'Asia/Kolkata', ...z])].filter(Boolean); }, [v.timezone]);
  const put = (k: string, x: string) => setV({ ...v, [k]: x });
  const f = (k: string, n: string, o2: { hint?: string; wide?: boolean; type?: string; required?: boolean } = {}) => <Field label={n} hint={o2.hint} required={o2.required} error={err[k]} className={o2.wide ? 'sm:col-span-2' : ''}><Input type={o2.type} value={v[k] ?? ''} onChange={(e) => put(k, e.target.value)} /></Field>;
  const color = (k: string, n: string) => <Field label={n} error={err[k]}><div className="flex items-center gap-2"><input aria-label={`${n} picker`} type="color" value={/^#[0-9a-f]{6}$/i.test(v[k] ?? '') ? v[k] : '#1246e8'} onChange={(e) => put(k, e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-card p-1" /><Input aria-label={`${n} code`} value={v[k] ?? ''} onChange={(e) => put(k, e.target.value)} className="tnum uppercase" /></div></Field>;
  return (
    <div className="max-w-4xl space-y-3">
      <Card className="p-5">
        <h2 className="text-base font-semibold">Company details</h2>
        <p className="mb-4 text-[13px] text-muted">Shown on the sign-in page, the footer of every page, the Contact &amp; support page, PDFs (quotations, invoices, brochures, conversion letters, reports), Excel exports and message templates.</p>
        <form onSubmit={(e) => { e.preventDefault(); setErr({}); save.mutate(); }}>
          <div className="grid gap-4 sm:grid-cols-2">
            {f('name', 'Company name', { required: true, hint: 'Printed in capitals at the top of documents.' })}{f('productName', 'Product name', { required: true })}
            {f('tagline', 'Tagline', { wide: true, hint: 'The line under the company name, for example "Product / Service Enquiry & Customer Follow-up Management System".' })}
            {f('website', 'Website', { type: 'url' })}{f('email', 'Email', { type: 'email' })}{f('phone', 'Phone')}{f('telegram', 'Telegram', { hint: 'A number or a @username. When it equals the phone, documents print "Phone / Telegram".' })}
            <Field className="sm:col-span-2" label="Office address" error={err.address}><Textarea value={v.address ?? ''} onChange={(e) => put('address', e.target.value)} className="min-h-20" /></Field>
            {f('location', 'City line', { hint: 'For example "Chennai, Tamil Nadu, India". Shown under the © line.' })}{f('supportHours', 'Office hours')}
            {f('gstin', 'GSTIN (optional)', { hint: 'Printed on documents when filled in.' })}
            <Field label="Currency" error={err.currency}><Select value={v.currency ?? 'INR'} onChange={(e) => put('currency', e.target.value)}>{CURRENCIES.map((c) => <option key={c} value={c}>{c === 'INR' ? 'INR (₹), Indian rupee' : c}</option>)}</Select></Field>
            <Field label="Time zone" error={err.timezone}><Select value={v.timezone ?? 'Asia/Kolkata'} onChange={(e) => put('timezone', e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</Select></Field>
            <Field label="Date format"><Input value="DD/MM/YYYY" readOnly disabled /></Field>
          </div>
          <h3 className="mt-6 mb-3 border-t pt-4 font-semibold">Colours and documents</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            {color('primaryColor', 'Brand colour')}{color('accentColor', 'Accent colour')}
            {f('pdfHeader', 'Extra PDF header line', { wide: true, hint: 'Optional, under the contact lines, for example a registration number.' })}
            {f('pdfFooter', 'PDF footer', { wide: true, hint: 'Printed at the bottom of every PDF page, next to the page number.' })}
            {f('signatoryName', 'Signatory name', { hint: 'Signs quotations and conversion letters.' })}{f('signatoryTitle', 'Signatory title')}
          </div>
          <Letterhead v={v} logo={b.assets.logo} />
          <div className="mt-5 flex justify-end"><Button type="submit" loading={save.isPending}>Save company details</Button></div>
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="text-base font-semibold">Logo, favicon, signature and seal</h2>
        <p className="mb-4 text-[13px] text-muted">Each image takes effect as soon as it is uploaded. Signature and seal are only visible to administrators and on documents.</p>
        <div className="grid gap-3 sm:grid-cols-2">{ASSETS.map(([k, n, hint]) => <Asset key={k} kind={k} name={n} hint={hint} stamp={b.assets[k]} />)}</div>
      </Card>
      <Card className="p-5"><h2 className="font-semibold">Website form key</h2><p className="text-[13px] text-muted">Your website sends this key with each enquiry. docs/WEBSITE_INTEGRATION.md shows how to connect your site.</p><code className="mt-2 block w-fit rounded-lg bg-subtle px-3 py-2 text-sm break-all">{o.publicKey}</code></Card>
    </div>
  );
}

/** How the top of a PDF will look with the values in the form. */
function Letterhead({ v, logo }: { v: Record<string, string>; logo?: string }) {
  const same = v.phone && v.phone === v.telegram;
  const lines = [v.address, same ? `Phone / Telegram — ${v.phone}` : [v.phone && `Phone — ${v.phone}`, v.telegram && `Telegram — ${v.telegram}`].filter(Boolean).join('\n'), v.email && `Email — ${v.email}`, v.website && `Website — ${v.website}`, v.gstin && `GSTIN — ${v.gstin}`, v.pdfHeader].filter(Boolean);
  return (
    <div className="mt-6">
      <p className="mb-2 text-[13px] font-medium">PDF letterhead preview</p>
      <div className="rounded-xl border bg-white p-5 text-[#101828] shadow-xs">
        <div className="flex gap-4 border-b-2 pb-3" style={{ borderColor: v.primaryColor }}>
          {logo && <img src={`/api/v1/public/brand/logo?v=${logo}`} alt="" className="size-14 object-contain" />}
          <div className="min-w-0">
            <p className="text-xl font-extrabold tracking-[0.08em] uppercase" style={{ color: v.primaryColor }}>{v.name}</p>
            {v.tagline && <p className="text-[13px] font-bold" style={{ color: v.accentColor }}>{v.tagline}</p>}
            <p className="mt-1 text-xs leading-relaxed whitespace-pre-line text-[#475467]">{lines.join('\n')}</p>
          </div>
        </div>
        <p className="mt-2 text-right text-[10px] text-[#667085]">{v.pdfFooter}</p>
      </div>
    </div>
  );
}

function Asset({ kind, name, hint, stamp }: { kind: Kind; name: string; hint: string; stamp?: string }) {
  const file = useRef<HTMLInputElement>(null), [bad, setBad] = useState('');
  const up = useAct((f: File) => { const form = new FormData(); form.append('file', f); return api(`admin/branding/${kind}`, { form }); }, { ok: `${name} uploaded`, refresh: ['admin', 'me', 'public'], onOk: () => setBad(''), onError: (e: ApiError) => { setBad(e.message); return true; } });
  const rm = useAct(() => api(`admin/branding/${kind}`, { method: 'DELETE' }), { ok: `${name} removed`, refresh: ['admin', 'me', 'public'] });
  return (
    <div className="flex gap-3 rounded-xl border p-3">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-[repeating-conic-gradient(#f2f4f7_0_25%,#fff_0_50%)] bg-[length:12px_12px]">
        {stamp ? <img src={src(kind, stamp)} alt={`Current ${name.toLowerCase()}`} className="max-h-full max-w-full object-contain" /> : <ImageUp className="size-6 text-muted" aria-hidden />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 font-medium">{name}{stamp ? <Badge tone="ok">Uploaded</Badge> : <Badge>None</Badge>}</p>
        <p className="mt-0.5 text-xs text-muted">{hint}</p>
        {bad && <p role="alert" className="mt-1 text-xs text-bad-ink">{bad}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <input ref={file} type="file" accept="image/png,image/jpeg" className="hidden" aria-label={`Upload ${name.toLowerCase()}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = ''; }} />
          <Button size="sm" variant="outline" loading={up.isPending} onClick={() => file.current?.click()}><ImageUp className="size-4" />{stamp ? 'Replace' : 'Upload'}</Button>
          {stamp && <Button size="sm" variant="ghost" loading={rm.isPending} onClick={() => rm.mutate()}><Trash2 className="size-4" />Remove</Button>}
        </div>
      </div>
    </div>
  );
}

// ---- courses ---------------------------------------------------------------
const MODE_LABEL: Record<string, string> = { CLASSROOM: 'Classroom', ONLINE: 'Online', HYBRID: 'Classroom + online' };
const empty = { name: '', description: '', unitPrice: '', discountedFee: '', taxRate: '18', isActive: true, duration: '', mode: '', eligibility: '', highlights: '', syllabus: '', batches: [] as string[], upcomingBatchAt: '' };
/** Settings → Courses: fee, duration and the content of each course brochure. */
export function CoursesPanel({ plain }: { plain?: boolean } = {}) {
  const can = useCan(), admin = can('settings.manage'), pdf = useRef<HTMLInputElement>(null), [pdfFor, setPdfFor] = useState<string | null>(null);
  const { data } = useGet<ServiceRow[]>('services?all=true'), [edit, setEdit] = useState<ServiceRow | 'new' | null>(null), old = edit && edit !== 'new' ? edit : null, [v, setV] = useState(empty), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (edit) { setErr({}); setV(old ? { name: old.name, description: old.description ?? '', unitPrice: String(Number(old.unitPrice)), taxRate: String(Number(old.taxRate)), isActive: old.isActive, duration: old.duration ?? '', mode: old.mode ?? '', eligibility: old.eligibility ?? '', highlights: old.highlights ?? '', syllabus: old.syllabus ?? '', discountedFee: old.discountedFee == null ? '' : String(Number(old.discountedFee)), batches: old.batches ?? [], upcomingBatchAt: old.upcomingBatchAt ? dayOf(old.upcomingBatchAt) : '' } : empty); } }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAct(() => api(old ? `services/${old.id}` : 'services', { method: old ? 'PUT' : 'POST', body: { ...v, discountedFee: v.discountedFee || null, upcomingBatchAt: v.upcomingBatchAt || null, mode: v.mode || null } }), { ok: 'Product / Service saved', refresh: ['services', 'lookups'], onOk: () => setEdit(null), onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const upload = useAct<{ id: string; file: File }>(({ id, file }) => { const form = new FormData(); form.append('file', file); return api(`services/${id}/brochure`, { form }); }, { ok: 'Brochure uploaded', refresh: ['services', 'lookups'] });
  const dropPdf = useAct((id: string) => api(`services/${id}/brochure`, { method: 'DELETE' }), { ok: 'Uploaded brochure removed. The CRM prints one from the product / service details.', refresh: ['services', 'lookups'] });
  const put = (k: keyof typeof empty, x: string | boolean | string[]) => setV({ ...v, [k]: x });
  const total = Number(v.unitPrice || 0) * (1 + Number(v.taxRate || 0) / 100);
  return (
    <Card>
      <input ref={pdf} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Brochure PDF" onChange={(e) => { const f = e.target.files?.[0]; if (f && pdfFor) upload.mutate({ id: pdfFor, file: f }); e.target.value = ''; }} />
      <div className="flex flex-wrap items-center justify-between gap-2 p-4"><div>{!plain && <h2 className="font-semibold">Products & Services</h2>}<p className="text-[13px] text-muted">Offered on enquiries and conversions. A quoted price to a customer never changes the price here.</p></div>{admin && <Button size="sm" onClick={() => setEdit('new')}><Plus className="size-4" />Add product / service</Button>}</div>
      <DataTable label="Products & Services" rows={data} onOpen={admin ? setEdit : undefined} cols={[
        { head: 'Product / Service', cell: (r) => <Two a={r.name} b={[r.duration, r.mode && MODE_LABEL[r.mode]].filter(Boolean).join(' · ') || r.description} /> },
        { head: 'Fee', cell: (r) => <span className="tnum">{r.discountedFee != null && Number(r.discountedFee) < Number(r.unitPrice) ? <><s className="text-muted">{formatINR(String(r.unitPrice))}</s> {formatINR(String(r.discountedFee))}</> : formatINR(String(r.unitPrice))}</span> }, { head: 'GST', cell: (r) => `${Number(r.taxRate)}%` },
        { head: 'Time slots', cell: (r) => <Two a={(r.batches ?? []).map((b) => BATCH_NAME[b] ?? label(b)).join(', ') || '-'} b={r.upcomingBatchAt ? `Next time slot ${fmtDate(r.upcomingBatchAt)}` : undefined} /> },
        { head: 'Status', cell: (r) => <Badge tone={r.isActive ? 'ok' : 'neutral'}>{r.isActive ? 'Offered' : 'Not offered'}</Badge> },
        { head: '', cell: (r) => <div className="flex justify-end gap-1"><a className={buttonClass({ size: 'sm', variant: 'ghost' })} onClick={(e) => e.stopPropagation()} href={`/api/v1/services/${r.id}/brochure`} target="_blank" rel="noopener noreferrer" aria-label={`Brochure for ${r.name}`} title={r.brochureName ? `Uploaded: ${r.brochureName}` : 'Printed from the product / service details'}><Download className="size-4" />Brochure</a>{admin && <><Button size="icon" variant="ghost" aria-label={`Upload brochure PDF for ${r.name}`} title="Upload brochure PDF" loading={upload.isPending && upload.variables?.id === r.id} onClick={(e) => { e.stopPropagation(); setPdfFor(r.id); pdf.current?.click(); }}><FileUp className="size-4" /></Button>{r.brochureName && <Button size="icon" variant="ghost" aria-label={`Remove uploaded brochure for ${r.name}`} title="Remove uploaded brochure" onClick={(e) => { e.stopPropagation(); dropPdf.mutate(r.id); }}><Trash2 className="size-4" /></Button>}<Button size="icon" variant="ghost" aria-label={`Edit ${r.name}`} onClick={(e) => { e.stopPropagation(); setEdit(r); }}><Pencil className="size-4" /></Button></>}</div> },
      ]} />
      <Dialog wide open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={old ? 'Edit product / service' : 'Add product / service'} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field className="sm:col-span-2" label="Product / Service name" required error={err.name}><Input value={v.name} onChange={(e) => put('name', e.target.value)} /></Field>
          <Field className="sm:col-span-2" label="Summary" hint="One or two lines, printed under the product / service name on the brochure." error={err.description}><Textarea className="min-h-16" value={v.description} onChange={(e) => put('description', e.target.value)} /></Field>
          <Field label="Price (before GST)" required error={err.unitPrice}><Input inputMode="decimal" value={v.unitPrice} onChange={(e) => put('unitPrice', e.target.value)} /></Field>
          <Field label="Discounted price" hint="Optional. Must not be more than the price." error={err.discountedFee}><Input inputMode="decimal" value={v.discountedFee} onChange={(e) => put('discountedFee', e.target.value)} /></Field>
          <Field label="Next available date" error={err.upcomingBatchAt}><Input type="date" value={v.upcomingBatchAt} onChange={(e) => put('upcomingBatchAt', e.target.value)} /></Field>
          <Field className="sm:col-span-2" label="Available time slots" error={err.batches}><div className="flex flex-wrap gap-3">{BATCHES.map((b) => <Checkbox key={b} label={BATCH_NAME[b] ?? label(b)} checked={v.batches.includes(b)} onChange={(e) => put('batches', e.target.checked ? [...v.batches, b] : v.batches.filter((x) => x !== b))} />)}</div></Field>
          <Field label="GST %" error={err.taxRate} hint={`Total amount ${formatINR(String(total.toFixed(2)))}`}><Input inputMode="decimal" value={v.taxRate} onChange={(e) => put('taxRate', e.target.value)} /></Field>
          <Field label="Duration" hint='For example "6 months" or "120 hours".' error={err.duration}><Input value={v.duration} onChange={(e) => put('duration', e.target.value)} /></Field>
          <Field label="Mode of study" error={err.mode}><Select value={v.mode} onChange={(e) => put('mode', e.target.value)}><option value="">Not set</option>{COURSE_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m] ?? label(m)}</option>)}</Select></Field>
          <Field className="sm:col-span-2" label="Suitable for" error={err.eligibility}><Input value={v.eligibility} onChange={(e) => put('eligibility', e.target.value)} /></Field>
          <Field label="Highlights" hint="One per line. Printed as bullet points." error={err.highlights}><Textarea className="min-h-32" value={v.highlights} onChange={(e) => put('highlights', e.target.value)} /></Field>
          <Field label="Features" hint="One module per line. Printed as a numbered list." error={err.syllabus}><Textarea className="min-h-32" value={v.syllabus} onChange={(e) => put('syllabus', e.target.value)} /></Field>
          <div className="sm:col-span-2"><Checkbox label="Offered now (shown on enquiry and quotation forms)" checked={v.isActive} onChange={(e) => put('isActive', e.target.checked)} /></div>
        </div>
      </Dialog>
    </Card>
  );
}
