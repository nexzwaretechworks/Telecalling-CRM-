'use client';
import { Button, Card, Checkbox, Field, Input, Select, TimePicker } from '@nexzware/ui';
import { CUSTOM_FIELD_TYPES, ENQUIRY_STATUSES, LEAD_STATUSES, PRIORITIES, PRIORITY_LABELS, STATUS_LABELS } from '@nexzware/shared';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type ApiError, fieldErrors, useAct, useLookups } from '@/lib/api';
import type { AdminSettings } from '@/lib/types';

type Enq = AdminSettings['settings']['enquiry'];
type CustomField = Enq['customFields'][number];
// Statuses the CRM itself relies on cannot be hidden.
const FIXED = new Set(['NEW', 'CONVERTED', 'CLOSED']);
const FIELD_TYPE_NAME: Record<string, string> = { text: 'Text', number: 'Number', date: 'Date', select: 'Choice list' };
/** A stable key from a name: letters, digits and _ only. Keys never change once saved, so reports keep matching. */
const keyFrom = (label: string, taken: string[]) => { const base = (label.trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'x$1') || 'item').slice(0, 32).toUpperCase(); let k = base; for (let i = 2; taken.includes(k); i++) k = `${base}_${i}`; return k; };
const move = <T,>(list: T[], i: number, d: number) => { const j = i + d; if (j < 0 || j >= list.length) return list; const c = [...list]; [c[i], c[j]] = [c[j]!, c[i]!]; return c; };

/** Settings → Enquiries: types, statuses, priorities, custom fields, sources and document upload rules. Nothing here is specific to one business. */
export function EnquiryPanel({ data }: { data: AdminSettings }) {
  const all = data.settings, [v, setV] = useState<Enq>(all.enquiry), [err, setErr] = useState<Record<string, string>>({});
  const [newType, setNewType] = useState(''), [newField, setNewField] = useState<{ label: string; type: CustomField['type']; options: string }>({ label: '', type: 'text', options: '' });
  useEffect(() => { setV(all.enquiry); setErr({}); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const clean = (e: Enq): Enq => ({ ...e, statusLabels: Object.fromEntries(Object.entries(e.statusLabels).filter(([, x]) => x && x.trim())), priorityLabels: Object.fromEntries(Object.entries(e.priorityLabels).filter(([, x]) => x && x.trim())) });
  const save = useAct(() => api('admin/settings', { method: 'PUT', body: { ...all, enquiry: clean(v) } }), { ok: 'Settings saved', refresh: ['admin', 'me'], onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const statuses = [...ENQUIRY_STATUSES, ...LEAD_STATUSES.filter((s) => !(ENQUIRY_STATUSES as readonly string[]).includes(s))];
  const firstErr = Object.entries(err).find(([k]) => k.startsWith('enquiry.types') || k.startsWith('enquiry.customFields'))?.[1];
  const setType = (i: number, p: Partial<Enq['types'][number]>) => setV({ ...v, types: v.types.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const setField = (i: number, p: Partial<CustomField>) => setV({ ...v, customFields: v.customFields.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const addType = () => { const label = newType.trim(); if (!label) return; setV({ ...v, types: [...v.types, { key: keyFrom(label, v.types.map((t) => t.key)), label, hidden: false }] }); setNewType(''); };
  const addField = () => {
    const label = newField.label.trim(); if (!label) return;
    const options = newField.type === 'select' ? newField.options.split(',').map((o) => o.trim()).filter(Boolean) : [];
    setV({ ...v, customFields: [...v.customFields, { key: keyFrom(label, v.customFields.map((t) => t.key)).toLowerCase(), label, type: newField.type, options, required: false, hidden: false }] });
    setNewField({ label: '', type: 'text', options: '' });
  };
  return <div className="max-w-3xl space-y-3">
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      {firstErr && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{firstErr}</p>}
      <Card className="p-5">
        <h2 className="text-base font-semibold">Enquiry types</h2>
        <p className="mb-4 text-[13px] text-muted">Offered in the enquiry form, filters and reports. Rename any type to match your business. A type that is not offered stays on older enquiries.</p>
        <ul className="divide-y rounded-lg border">{v.types.map((t, i) => <li key={t.key} className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Input aria-label={`Name of enquiry type ${t.label}`} className="h-9 min-w-0 flex-1 text-[13px]" value={t.label} maxLength={40} onChange={(e) => setType(i, { label: e.target.value })} />
          <Checkbox label="Offered" checked={!t.hidden} onChange={(e) => setType(i, { hidden: !e.target.checked })} />
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${t.label} up`} disabled={i === 0} onClick={() => setV({ ...v, types: move(v.types, i, -1) })}><ArrowUp className="size-4" /></Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label={`Move ${t.label} down`} disabled={i === v.types.length - 1} onClick={() => setV({ ...v, types: move(v.types, i, 1) })}><ArrowDown className="size-4" /></Button>
        </li>)}</ul>
        <div className="mt-3 flex gap-2"><Input aria-label="New enquiry type" className="h-9 text-[13px]" placeholder="For example, Bulk Order" value={newType} maxLength={40} onChange={(e) => setNewType(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addType(); } }} /><Button type="button" size="sm" variant="outline" onClick={addType}><Plus className="size-4" />Add type</Button></div>
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">Enquiry statuses</h2>
        <p className="mb-4 text-[13px] text-muted">Rename a status to match your wording. Reports and reminders keep working because the status itself does not change. Hidden statuses are not offered on new changes; enquiries already in them keep them.</p>
        <div className="divide-y rounded-lg border">{statuses.map((s) => <div key={s} className="flex flex-wrap items-center gap-3 px-3 py-2">
          <span className="w-40 text-sm text-muted">{STATUS_LABELS[s] ?? s}</span>
          <Input aria-label={`Name shown for ${STATUS_LABELS[s] ?? s}`} className="h-9 w-48 text-[13px]" placeholder={STATUS_LABELS[s] ?? s} value={v.statusLabels[s as keyof Enq['statusLabels']] ?? ''} onChange={(e) => setV({ ...v, statusLabels: { ...v.statusLabels, [s]: e.target.value } })} />
          {!FIXED.has(s) && <Checkbox label="Offered" checked={!v.hiddenStatuses.includes(s as Enq['hiddenStatuses'][number])} onChange={(e) => setV({ ...v, hiddenStatuses: e.target.checked ? v.hiddenStatuses.filter((x) => x !== s) : [...v.hiddenStatuses, s as Enq['hiddenStatuses'][number]] })} />}
        </div>)}</div>
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">Priorities and products</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">{PRIORITIES.map((p) => <Field key={p} label={`Name for ${PRIORITY_LABELS[p]}`}><Input value={v.priorityLabels[p] ?? ''} placeholder={PRIORITY_LABELS[p]} maxLength={30} onChange={(e) => setV({ ...v, priorityLabels: { ...v.priorityLabels, [p]: e.target.value } })} /></Field>)}</div>
        <div className="mt-4"><Checkbox label="Let employees type a product or service that is not in the catalogue" checked={v.allowCustomProduct} onChange={(e) => setV({ ...v, allowCustomProduct: e.target.checked })} /><p className="ml-7 text-xs text-muted">The typed name is saved on that enquiry only. The catalogue itself is managed under Products &amp; Services.</p></div>
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">Custom fields</h2>
        <p className="mb-4 text-[13px] text-muted">Extra details your business needs on every enquiry. They appear under More Details in the enquiry form and in exports. A field that is not offered keeps the values already saved.</p>
        {v.customFields.length > 0 && <ul className="divide-y rounded-lg border">{v.customFields.map((x, i) => <li key={x.key} className="grid gap-2 px-3 py-2.5 sm:grid-cols-[1fr_9rem_auto_auto] sm:items-center">
          <Input aria-label={`Label of custom field ${x.label}`} className="h-9 text-[13px]" value={x.label} maxLength={40} onChange={(e) => setField(i, { label: e.target.value })} />
          <span className="text-[13px] text-muted">{FIELD_TYPE_NAME[x.type]}</span>
          <Checkbox label="Required" checked={x.required} onChange={(e) => setField(i, { required: e.target.checked })} />
          <Checkbox label="Offered" checked={!x.hidden} onChange={(e) => setField(i, { hidden: !e.target.checked })} />
          {x.type === 'select' && <Input aria-label={`Options of ${x.label}, separated by commas`} className="h-9 text-[13px] sm:col-span-4" value={x.options.join(', ')} onChange={(e) => setField(i, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })} />}
        </li>)}</ul>}
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_10rem_auto]">
          <Input aria-label="New custom field label" className="h-9 text-[13px]" placeholder="For example, GST number" value={newField.label} maxLength={40} onChange={(e) => setNewField({ ...newField, label: e.target.value })} />
          <Select aria-label="New custom field type" className="h-9 text-[13px]" value={newField.type} onChange={(e) => setNewField({ ...newField, type: e.target.value as CustomField['type'] })}>{CUSTOM_FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_NAME[t]}</option>)}</Select>
          <Button type="button" size="sm" variant="outline" className="h-9" onClick={addField}><Plus className="size-4" />Add field</Button>
          {newField.type === 'select' && <Input aria-label="Options for the new field, separated by commas" className="h-9 text-[13px] sm:col-span-3" placeholder="Options, separated by commas" value={newField.options} onChange={(e) => setNewField({ ...newField, options: e.target.value })} />}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-base font-semibold">Documents and working hours</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="Largest upload (MB)" hint="1 to 50 MB. The default is 10 MB." error={err['enquiry.uploadMb']}><Input inputMode="numeric" value={String(v.uploadMb)} onChange={(e) => setV({ ...v, uploadMb: Number(e.target.value) || 0 })} /></Field>
          <div className="self-end"><Checkbox label="Scan every upload for viruses" checked={v.scanUploads} onChange={(e) => setV({ ...v, scanUploads: e.target.checked })} /><p className="ml-7 text-xs text-muted">Needs a ClamAV server set in CLAMAV_HOST. Uploads are refused while the scanner cannot be reached.</p></div>
          <Field label="Office opens" error={err['enquiry.workStart']}><TimePicker label="Office opens" value={v.workStart} onChange={(x) => setV({ ...v, workStart: x })} /></Field>
          <Field label="Office closes" error={err['enquiry.workEnd']}><TimePicker label="Office closes" value={v.workEnd} onChange={(x) => setV({ ...v, workEnd: x })} /></Field>
        </div>
        <p className="mt-4 text-[13px] text-muted">Follow-up reminder times and escalation are under Settings, Follow-ups.</p>
      </Card>
      <div className="sticky bottom-0 z-10 -mx-1 flex justify-end bg-bg/90 px-1 py-2 backdrop-blur"><Button type="submit" loading={save.isPending}>Save changes</Button></div>
    </form>
    <SourcesCard />
  </div>;
}

function SourcesCard() {
  const { data: look } = useLookups(), [name, setName] = useState(''), [edit, setEdit] = useState<{ id: string; name: string } | null>(null), [err, setErr] = useState('');
  const onError = (e: ApiError) => { setErr(fieldErrors(e).name ?? e.message); return true; };
  const add = useAct(() => api('sources', { body: { name } }), { ok: 'Source added', refresh: ['lookups'], onOk: () => { setName(''); setErr(''); }, onError });
  const rename = useAct(() => api(`sources/${edit!.id}`, { method: 'PATCH', body: { name: edit!.name } }), { ok: 'Source renamed', refresh: ['lookups', 'leads'], onOk: () => { setEdit(null); setErr(''); }, onError });
  const toggle = useAct((s: { id: string; hidden: boolean }) => api(`sources/${s.id}`, { method: 'PATCH', body: { hidden: s.hidden } }), { ok: 'Source updated', refresh: ['lookups'], onError });
  return <Card className="p-5">
    <h2 className="text-base font-semibold">Enquiry sources</h2>
    <p className="mb-3 text-[13px] text-muted">Where customers hear about you. Sources cannot be deleted because enquiries and reports refer to them; rename one, or stop offering it in forms.</p>
    {err && <p role="alert" className="mb-3 rounded-lg bg-bad-soft px-3 py-2 text-sm text-bad-ink">{err}</p>}
    <ul className="divide-y rounded-lg border">{look?.sources.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">{edit?.id === s.id
      ? <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); rename.mutate(); }}><Input aria-label="Source name" className="h-9 text-[13px]" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /><Button size="sm" type="submit" loading={rename.isPending}>Save</Button><Button size="sm" variant="ghost" type="button" onClick={() => setEdit(null)}>Cancel</Button></form>
      : <><span className={s.hidden ? 'flex-1 text-sm text-muted' : 'flex-1 text-sm'}>{s.name}</span><Checkbox label="Offered" checked={!s.hidden} disabled={toggle.isPending} onChange={(e) => toggle.mutate({ id: s.id, hidden: !e.target.checked })} /><Button size="sm" variant="ghost" onClick={() => setEdit({ id: s.id, name: s.name })}>Rename</Button></>}</li>)}</ul>
    <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add.mutate(); }}><Input aria-label="New source" className="h-9 text-[13px]" placeholder="For example, Trade show" value={name} onChange={(e) => setName(e.target.value)} /><Button size="sm" type="submit" loading={add.isPending}><Plus className="size-4" />Add</Button></form>
  </Card>;
}
