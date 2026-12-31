'use client';
import { Button, DatePicker, Dialog, Field, Input, Select, Textarea } from '@nexzware/ui';
import { useEffect, useRef, useState } from 'react';
import { api, fieldErrors, useAct } from '@/lib/api';
import { formatINR, today } from '@/lib/format';

const METHOD: Record<string, string> = { BANK_TRANSFER: 'Bank transfer', UPI: 'UPI', CARD: 'Card', CHEQUE: 'Cheque', CASH: 'Cash' };
export const methodName = (m: string) => METHOD[m] ?? m;
export const INVOICE_REFRESH = ['invoices', 'customers', 'dashboard', 'leads'];
export function PaymentDialog({ invoice, onClose }: { invoice: { id: string; number: string; total: string; paid: string } | null; onClose: () => void }) {
  const [v, setV] = useState({ amount: '', method: 'BANK_TRANSFER', reference: '', paidOn: '', notes: '' }), [err, setErr] = useState<Record<string, string>>({}), key = useRef('');
  const due = invoice ? (Number(invoice.total) - Number(invoice.paid)).toFixed(2) : '0';
  useEffect(() => { if (invoice) { key.current = crypto.randomUUID(); setErr({}); setV({ amount: String(Number(due)), method: 'BANK_TRANSFER', reference: '', paidOn: today(), notes: '' }); } }, [invoice?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAct(() => api(`invoices/${invoice!.id}/payments`, { body: { ...v, idempotencyKey: key.current } }), { ok: 'Payment recorded', refresh: INVOICE_REFRESH, onOk: onClose, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  return <Dialog open={!!invoice} onOpenChange={(o) => !o && onClose()} title="Record payment" description={invoice ? `${invoice.number}, ${formatINR(due)} outstanding` : undefined} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Confirm payment received</Button></>}><div className="space-y-4"><p className="rounded-[10px] bg-subtle px-3 py-2 text-[13px] text-muted">Only confirm money that has reached your account. Your name and the reference are kept in the audit log.</p>
    <div className="grid grid-cols-2 gap-3"><Field label="Amount (₹)" required error={err.amount}><Input inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field><Field label="Received on" required error={err.paidOn}><DatePicker label="Received on" value={v.paidOn} onChange={(paidOn) => setV({ ...v, paidOn })} /></Field><Field label="Method"><Select value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>{Object.entries(METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Reference" required error={err.reference}><Input placeholder="UTR or cheque number" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field></div><Field label="Notes"><Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field></div></Dialog>;
}
