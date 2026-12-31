'use client';
import { Badge, Button, Card } from '@nexzware/ui';
import { BellOff, BellRing, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api, useAct, useGet } from '@/lib/api';
import { ago, fmtDateTime } from '@/lib/format';
import { currentSubscription, disablePush, enablePush, pushStartupDone, pushSupported, type PushStatus, type PushTestResult } from '@/lib/push';

type Local = 'loading' | 'unsupported' | 'denied' | 'ready';
const when = (v: string | null) => (v ? `${fmtDateTime(v)} (${ago(v)})` : 'Never');

/** Browser notifications for the signed-in person. With `admin`, also shows delivery for the whole organization. */
export function PushPanel({ admin = false }: { admin?: boolean }) {
  const [local, setLocal] = useState<Local>('loading'), [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
  const refreshLocal = async () => {
    if (!pushSupported()) { setLocal('unsupported'); setEndpoint(null); return; }
    await pushStartupDone();
    setLocal(Notification.permission === 'denied' ? 'denied' : 'ready');
    setEndpoint((await currentSubscription().catch(() => null))?.endpoint ?? null);
  };
  useEffect(() => { void refreshLocal(); }, []);
  const { data: s, refetch } = useGet<PushStatus>(endpoint === undefined ? null : `push/status${endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''}`);
  const after = async () => { await refreshLocal(); await refetch(); };

  const enable = useAct(() => enablePush(s!.publicKey!), { ok: 'Notifications are on for this browser', onOk: () => void after(), onError: () => { void refreshLocal(); } });
  const disable = useAct(() => disablePush(), { ok: 'Notifications are off for this browser', onOk: () => void after() });
  const test = useAct(() => api<PushTestResult>('push/test', { body: { endpoint: endpoint ?? undefined } }), {
    onOk: (r) => {
      if (r.sent && !r.failed) toast.success(`Test sent to ${r.sent} browser${r.sent > 1 ? 's' : ''}. It should appear in a few seconds.`);
      else if (r.sent) toast.warning(`Sent to ${r.sent}, failed for ${r.failed}${r.removed ? ` (${r.removed} expired browser${r.removed > 1 ? 's' : ''} removed)` : ''}.`);
      else toast.error(`The push service refused the test${r.removed ? '. The expired subscription was removed: turn notifications on again' : ''}. ${r.errors[0] ?? ''}`);
      void after();
    },
  });

  const on = !!s?.thisBrowser.subscribed && !!endpoint;
  const state: [string, 'ok' | 'warn' | 'bad' | 'neutral'] = !s || local === 'loading' ? ['Checking…', 'neutral'] : !s.configured ? ['Not set up on the server', 'bad'] : local === 'unsupported' ? ['Not supported in this browser', 'neutral'] : local === 'denied' ? ['Blocked in this browser', 'bad'] : on ? (s.thisBrowser.lastFailureAt && (!s.thisBrowser.lastSuccessAt || s.thisBrowser.lastFailureAt > s.thisBrowser.lastSuccessAt) ? ['Connected, last delivery failed', 'warn'] : ['Connected', 'ok']) : ['Off in this browser', 'neutral'];

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex flex-1 items-center gap-2 font-semibold"><BellRing className="size-4" />{admin ? 'Push notifications' : 'Browser notifications'}</h2>
        <Badge tone={state[1]}>{state[0]}</Badge>
      </div>
      <p className="mt-1 text-[13px] text-muted">Enquiry assignments, follow-up reminders, missed follow-ups, escalations, support tickets, meetings and changes to your work details reach this device, even when the CRM is closed. They also stay in the bell inside the CRM.</p>
      {s?.problem && <p role="alert" className="mt-3 rounded-[10px] bg-warn-soft px-3 py-2 text-[13px] text-warn-ink">{s.problem}</p>}
      {local === 'denied' && <p className="mt-3 rounded-[10px] bg-bad-soft px-3 py-2 text-[13px] text-bad-ink">This browser blocks notifications from the CRM. Click the icon left of the address, allow Notifications, then reload the page.</p>}

      <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div><dt className="text-[13px] text-muted">Last successful delivery to this browser</dt><dd className="font-medium">{s ? when(s.thisBrowser.lastSuccessAt) : '…'}</dd></div>
        <div><dt className="text-[13px] text-muted">Your browsers with notifications on</dt><dd className="font-medium">{s ? s.browsers.length : '…'}</dd></div>
        {on && s?.thisBrowser.lastError && <div className="sm:col-span-2"><dt className="text-[13px] text-muted">Last error</dt><dd className="text-[13px] break-all text-bad-ink">{s.thisBrowser.lastError}</dd></div>}
      </dl>

      {admin && s?.organization && (
        <dl className="mt-4 grid gap-x-6 gap-y-2 border-t pt-4 text-sm sm:grid-cols-3">
          <div><dt className="text-[13px] text-muted">People with notifications on</dt><dd className="font-medium">{s.organization.people}</dd></div>
          <div><dt className="text-[13px] text-muted">Browsers</dt><dd className="font-medium">{s.organization.browsers}</dd></div>
          <div><dt className="text-[13px] text-muted">Last delivery in the organization</dt><dd className="font-medium">{when(s.organization.lastSuccessAt)}</dd></div>
          {s.organization.lastFailure && <div className="sm:col-span-3"><dt className="text-[13px] text-muted">Last failure</dt><dd className="text-[13px] break-all">{when(s.organization.lastFailure.at)}: {s.organization.lastFailure.error}</dd></div>}
        </dl>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {!on ? <Button disabled={!s?.configured || local !== 'ready'} loading={enable.isPending} onClick={() => enable.mutate()}><BellRing className="size-4" />Enable notifications</Button>
          : <Button variant="outline" loading={disable.isPending} onClick={() => disable.mutate()}><BellOff className="size-4" />Disable notifications</Button>}
        <Button variant="outline" disabled={!on} loading={test.isPending} onClick={() => test.mutate()}><Send className="size-4" />Send test notification</Button>
      </div>
    </Card>
  );
}
