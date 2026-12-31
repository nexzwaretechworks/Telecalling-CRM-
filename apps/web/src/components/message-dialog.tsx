'use client';
import { Badge, Button, Dialog, Field, Select, Textarea } from '@nexzware/ui';
import { CHANNELS } from '@nexzware/shared';
import { useEffect, useState } from 'react';
import { api, fieldErrors, useAct, useGet } from '@/lib/api';
import type { ChannelInfo, Template } from '@/lib/types';
import { LeadPicker, type LeadPick } from './lead-ui';

const NAME: Record<string, string> = { WHATSAPP: 'WhatsApp', TELEGRAM: 'Telegram' };
export const channelName = (c: string) => NAME[c] ?? c;
export function MessageDialog({ open, onClose, lead: fixed, quotation }: { open: boolean; onClose: () => void; lead?: LeadPick | null; quotation?: { id: string; number: string } }) {
  const { data: templates } = useGet<Template[]>(open ? 'messages/templates' : null), { data: modes } = useGet<ChannelInfo[]>(open ? 'messages/channels' : null);
  const [lead, setLead] = useState<LeadPick | null>(fixed ?? null), [channel, setChannel] = useState('WHATSAPP'), [subject, setSubject] = useState(''), [body, setBody] = useState(''), [templateId, setTemplate] = useState(''), [err, setErr] = useState<Record<string, string>>({});
  useEffect(() => { if (open) { setLead(fixed ?? null); setErr({}); setTemplate(''); setSubject(quotation ? `Quotation ${quotation.number} from {{org_name}}` : ''); setBody(quotation ? `Hello {{first_name}},\n\nYour quotation ${quotation.number} from {{org_name}} is attached. Reply here or call {{org_phone}} with any questions.\n\n{{agent}}, {{org_name}}` : ''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = modes?.find((m) => m.channel === channel)?.live;
  const send = useAct(() => api('messages', { body: { leadId: lead!.id, channel, subject, body, templateId, quotationId: quotation?.id } }), { ok: live ? 'Message queued for sending' : 'Saved in the sandbox. Nothing was sent to the customer.', refresh: ['messages', 'leads', 'quotations'], onOk: onClose, onError: (e) => { const m = fieldErrors(e); if (Object.keys(m).length) { setErr(m); return true; } } });
  const use = (id: string) => { setTemplate(id); const t = templates?.find((x) => x.id === id); if (t) { setBody(t.body); setSubject(t.subject ?? ''); } };
  return <Dialog open={open} onOpenChange={(o) => !o && onClose()} title={quotation ? 'Send quotation' : 'Send message'} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={send.isPending} disabled={!lead} onClick={() => send.mutate()}>{live ? 'Send' : 'Send to sandbox'}</Button></>}>
    <div className="space-y-4">
      {!fixed && <Field label="Customer" required><LeadPicker value={lead} onChange={setLead} /></Field>}
      {!quotation && <div className="grid grid-cols-2 gap-3"><Field label="Channel"><Select value={channel} onChange={(e) => { setChannel(e.target.value); setTemplate(''); }}>{CHANNELS.map((c) => <option key={c} value={c}>{channelName(c)}</option>)}</Select></Field><Field label="Template"><Select value={templateId} onChange={(e) => use(e.target.value)}><option value="">Write my own</option>{templates?.filter((t) => t.channel === channel).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field></div>}
      {modes && <p className="flex items-center gap-2 text-[13px] text-muted"><Badge tone={live ? 'ok' : 'warn'}>{live ? 'Live' : 'Sandbox'}</Badge>{live ? 'This will reach the customer.' : 'This channel is not connected, so the message is only recorded here.'}</p>}
      
      <Field label="Message" required error={err.body} hint="{{name}}, {{first_name}}, {{product}}, {{company}} and {{agent}}, plus your company: {{org_name}}, {{org_phone}}, {{org_telegram}}, {{org_email}}, {{org_website}} and {{org_address}}."><Textarea className="min-h-36" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
    </div></Dialog>;
}
