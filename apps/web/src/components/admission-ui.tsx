'use client';
import { Badge, Button, buttonClass, DatePicker, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { BATCHES } from '@nexzware/shared';
import { FileDown } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, fieldErrors, useAct, useLookups } from '@/lib/api';
import { BATCH_NAME, formatINR, today } from '@/lib/format';
import type { AdmissionRow } from '@/lib/types';

const REFRESH = ['leads', 'admissions', 'home', 'students', 'follow-ups', 'calendar', 'dashboard'];
const num = (v: string) => Number(v.replace(/[^\d.]/g, '') || 0);
export const payTone = (s: string) => (s === 'PAID' ? 'ok' : s === 'PARTIALLY_PAID' ? 'warn' : 'neutral') as 'ok' | 'warn' | 'neutral';
export const payName = (s: string) => (s === 'PAID' ? 'Paid' : s === 'PARTIALLY_PAID' ? 'Partially paid' : 'Pending');

/** Converts an enquiry to an admission. The enquiry becomes Converted and its reminders stop, in one step. */
export function ConvertDialog({ lead, open, onClose }: { lead: { id: string; name: string; serviceId: string | null; quotedFee: string | null; preferredBatch: string | null }; open: boolean; onClose: () => void }) {
  const { data: look } = useLookups();
  const [v, setV] = useState({ serviceId: '', admissionDate: today(), batch: '', courseFee: '', agreedFee: '', amountPaid: '0', remarks: '' }), [err, setErr] = useState<Record<string, string>>({}), [done, setDone] = useState<AdmissionRow | null>(null);
  const course = look?.services.find((s) => s.id === v.serviceId);
  useEffect(() => {
    if (!open) return;
    const s = look?.services.find((x) => x.id === lead.serviceId), fee = s ? String(Number(s.unitPrice)) : '';
    setV({ serviceId: lead.serviceId ?? '', admissionDate: today(), batch: lead.preferredBatch ? BATCH_NAME[lead.preferredBatch] ?? '' : '', courseFee: fee, agreedFee: lead.quotedFee ? String(Number(lead.quotedFee)) : s?.discountedFee ? String(Number(s.discountedFee)) : fee, amountPaid: '0', remarks: '' }); setErr({}); setDone(null);
  }, [open, lead, look]);
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const save = useAct(() => api<AdmissionRow>('admissions', { body: { leadId: lead.id, serviceId: v.serviceId || null, admissionDate: v.admissionDate, batch: v.batch || null, courseFee: num(v.courseFee), agreedFee: num(v.agreedFee), amountPaid: num(v.amountPaid), remarks: v.remarks || null } }), { ok: `Conversion confirmed for ${lead.name}`, refresh: REFRESH, onOk: setDone, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const balance = num(v.agreedFee) - num(v.amountPaid);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={done ? 'Converted' : 'Mark as converted'} description={lead.name} footer={done ? <><a className={buttonClass({ variant: 'outline' })} href={`/api/v1/admissions/${done.id}/pdf`}><FileDown className="size-4" />Confirmation PDF</a><Button onClick={onClose}>Done</Button></> : <><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Confirm conversion</Button></>}>
      {done ? <div className="space-y-2 text-sm"><p><span className="font-semibold">{done.code}</span> · {done.service?.name ?? 'Product / Service'} · <Badge tone={payTone(done.paymentStatus)}>{payName(done.paymentStatus)}</Badge></p><p>Agreed {formatINR(done.agreedFee)}, paid {formatINR(done.amountPaid)}, balance {formatINR(done.balance)}.</p><p className="text-muted">The enquiry is now Converted and its follow-up reminders have stopped.</p></div> : <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product / Service" error={err.serviceId}><Select value={v.serviceId} onChange={(e) => { const s = look?.services.find((x) => x.id === e.target.value); set({ serviceId: e.target.value, courseFee: s ? String(Number(s.unitPrice)) : v.courseFee }); }}><option value="">Choose</option>{look?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Conversion date" error={err.admissionDate}><DatePicker value={v.admissionDate} onChange={(admissionDate) => set({ admissionDate })} /></Field>
          <Field label="Time slot" error={err.batch}>{course?.batches.length ? <Select value={v.batch} onChange={(e) => set({ batch: e.target.value })}><option value="">Not decided</option>{course.batches.map((b) => <option key={b} value={BATCH_NAME[b] ?? b}>{BATCH_NAME[b] ?? b}</option>)}</Select> : <Input value={v.batch} onChange={(e) => set({ batch: e.target.value })} placeholder={BATCHES.map((b) => BATCH_NAME[b]).join(', ')} />}</Field>
          <Field label="Price" error={err.courseFee}><Input inputMode="decimal" value={v.courseFee} onChange={(e) => set({ courseFee: e.target.value })} /></Field>
          <Field label="Agreed amount" error={err.agreedFee}><Input inputMode="decimal" value={v.agreedFee} onChange={(e) => set({ agreedFee: e.target.value })} /></Field>
          <Field label="Amount paid" error={err.amountPaid}><Input inputMode="decimal" value={v.amountPaid} onChange={(e) => set({ amountPaid: e.target.value })} /></Field>
        </div>
        <p className="rounded-lg bg-subtle px-3 py-2 text-sm">Balance: <span className="tnum font-semibold">{formatINR(balance)}</span> · {payName(num(v.amountPaid) <= 0 ? 'PENDING' : num(v.amountPaid) >= num(v.agreedFee) ? 'PAID' : 'PARTIALLY_PAID')}</p>
        <Field label="Remarks"><Textarea value={v.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
      </div>}
    </Dialog>
  );
}

/** Records a payment or changes the agreed fee and batch. The payment status follows the amounts. */
export function AdmissionEditDialog({ item, onClose }: { item: AdmissionRow | null; onClose: () => void }) {
  const [v, setV] = useState({ batch: '', agreedFee: '', amountPaid: '', remarks: '' }), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (item) { setV({ batch: item.batch ?? '', agreedFee: String(Number(item.agreedFee)), amountPaid: String(Number(item.amountPaid)), remarks: item.remarks ?? '' }); setErr({}); } }, [item]);
  const save = useAct(() => api(`admissions/${item!.id}`, { method: 'PATCH', body: { batch: v.batch || null, agreedFee: num(v.agreedFee), amountPaid: num(v.amountPaid), remarks: v.remarks || null, version: item!.version } }), { ok: 'Conversion updated', refresh: REFRESH, onOk: onClose, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  return (
    <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title={`Update ${item?.code ?? ''}`} description={item?.lead.name} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Time slot" error={err.batch}><Input value={v.batch} onChange={(e) => setV({ ...v, batch: e.target.value })} /></Field>
        <Field label="Agreed amount" error={err.agreedFee}><Input inputMode="decimal" value={v.agreedFee} onChange={(e) => setV({ ...v, agreedFee: e.target.value })} /></Field>
        <Field label="Total paid so far" error={err.amountPaid}><Input inputMode="decimal" value={v.amountPaid} onChange={(e) => setV({ ...v, amountPaid: e.target.value })} /></Field>
        <div className="self-end pb-2 text-sm">Balance <span className="tnum font-semibold">{formatINR(num(v.agreedFee) - num(v.amountPaid))}</span></div>
        <Field label="Remarks" className="sm:col-span-2"><Textarea value={v.remarks} onChange={(e) => setV({ ...v, remarks: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}
