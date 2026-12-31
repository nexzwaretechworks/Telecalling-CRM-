import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Dialog, Field, Input, TimePicker } from '@nexzware/ui';
import { DataTable } from '@/components/data-table';
import { OutcomePanel } from '@/components/desk/outcome';
import { EnquiryForm } from '@/components/enquiry-form';
import { useDesk } from '@/lib/desk';
import type { ActiveCall, DeskLead } from '@/lib/types';

const sent: { url: string; body: Record<string, unknown> }[] = [];
let answer: (url: string) => [number, unknown];
beforeEach(() => {
  sent.length = 0; answer = () => [200, {}]; useDesk.setState({ drafts: {} });
  vi.stubGlobal('fetch', vi.fn(async (u: string, i?: RequestInit) => { const url = String(u); if (i?.body) sent.push({ url, body: JSON.parse(String(i.body)) }); const [status, body] = url.endsWith('auth/me') ? [200, { permissions: [], followUp: { reminderMinutes: 15 }, csrfToken: 'c' }] : url.endsWith('directory') ? [200, []] : answer(url); return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }));
});
const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const lead = { id: 'lead-1', name: 'Arun', language: 'Tamil', budget: null } as unknown as DeskLead;
const panel = (over: Partial<Parameters<typeof OutcomePanel>[0]> = {}) => show(<OutcomePanel lead={lead} call={{ id: 'call-1', state: 'AFTER_CALL_WORK', outcome: null } as unknown as ActiveCall} busyElsewhere={false} onNext={() => {}} onSaved={() => {}} {...over} />);

describe('Call outcome panel', () => {
  it('defaults to a call back tomorrow at 11 and sends exactly that', async () => {
    panel(); const user = userEvent.setup(); expect(screen.getByRole('radio', { name: 'Call back' })).toHaveAttribute('aria-checked', 'true');
    await user.type(screen.getByLabelText('Notes'), 'Wants a quote'); await user.click(screen.getByRole('button', { name: 'Save follow-up' }));
    await waitFor(() => expect(sent).toHaveLength(1)); const at = new Date(String(sent[0]!.body.followUpAt)); expect(at.toISOString()).toMatch(/T05:30:00/); expect(at.getTime()).toBeGreaterThan(Date.now()); expect(sent[0]!.body).toMatchObject({ leadId: 'lead-1', callId: 'call-1', outcome: 'CALL_BACK', notes: 'Wants a quote', remind: true });
  });
  it('asks for a reason and shows the server message beside the field', async () => {
    answer = () => [422, { error: { code: 'VALIDATION', message: 'Check the form', details: [{ path: 'reason', message: 'Choose a closing reason' }] } }]; panel(); const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Not interested' })); await user.click(screen.getByRole('button', { name: 'Save outcome' })); expect(await screen.findByText('Choose a closing reason')).toBeInTheDocument();
  });
  it('waits while the phone rings and explains why', () => { panel({ call: { id: 'c', state: 'RINGING', outcome: null } as unknown as ActiveCall }); expect(screen.getByRole('button', { name: 'Save follow-up' })).toBeDisabled(); expect(screen.getByRole('status')).toHaveTextContent('once the call connects'); });
  it('keeps what was typed for each lead', async () => { const v = panel(), user = userEvent.setup(); await user.type(screen.getByLabelText('Notes'), 'Half a note'); v.unmount(); panel(); expect(screen.getByLabelText('Notes')).toHaveValue('Half a note'); });
  it('warns before blocking a number', async () => { panel(); await userEvent.click(screen.getByRole('radio', { name: 'Do not call' })); expect(screen.getByText(/blocked for every future call/)).toBeInTheDocument(); });
});
describe('Website enquiry form', () => {
  it('shows errors by field, then thanks', async () => {
    answer = () => [422, { error: { message: 'Check the form', details: [{ path: 'phone', message: 'Enter a valid phone number' }, { path: 'consent.accepted', message: 'Consent is required' }] } }];
    show(<EnquiryForm apiUrl="http://api" siteKey="pk" services={['Web development']} />); const user = userEvent.setup(); await user.type(screen.getByLabelText(/^Name/), 'Visitor'); await user.click(screen.getByRole('button')); expect(await screen.findByText('Enter a valid phone number')).toBeInTheDocument(); expect(screen.getByText('Consent is required')).toBeInTheDocument();
    answer = () => [202, { received: true }]; await user.click(screen.getByRole('checkbox')); await user.click(screen.getByRole('button')); expect(await screen.findByText(/Our team will call you/)).toBeInTheDocument(); expect(sent.at(-1)!.body.consent).toMatchObject({ accepted: true });
  });
});
describe('shared parts', () => {
  it('ties an error to its field for screen readers', () => { render(<Field label="Email" error="Not an email"><Input /></Field>); const i = screen.getByLabelText('Email'); expect(i).toBeInvalid(); expect(i).toHaveAccessibleDescription('Not an email'); });
  it('closes a dialog with Escape and returns focus', async () => { const T = () => { const [o, set] = useState(false); return <><button onClick={() => set(true)}>Open</button><Dialog open={o} onOpenChange={set} title="Hello">Body</Dialog></>; }; render(<T />); const user = userEvent.setup(); await user.click(screen.getByText('Open')); expect(screen.getByRole('dialog', { name: 'Hello' })).toBeInTheDocument(); await user.keyboard('{Escape}'); await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull()); await waitFor(() => expect(screen.getByText('Open')).toHaveFocus()); });
  it('reads typed times', async () => { const f = vi.fn(); render(<TimePicker value="11:00" onChange={f} label="Time" />); const user = userEvent.setup(); await user.click(screen.getByRole('button', { name: /^Time/ })); await user.type(screen.getByLabelText('Type a time'), '4:15 pm{Enter}'); expect(f).toHaveBeenLastCalledWith('16:15'); });
  it('covers loading, empty and failed tables', () => { const cols = [{ head: 'Name', cell: (r: { id: string }) => r.id }], v = render(<DataTable label="T" cols={cols} rows={undefined} />); expect(v.container.querySelector('.animate-pulse')).toBeTruthy(); v.rerender(<DataTable label="T" cols={cols} rows={[]} empty="No leads" />); expect(screen.getByText('No leads')).toBeInTheDocument(); v.rerender(<DataTable label="T" cols={cols} rows={undefined} error={{ message: "Offline" }} onRetry={() => {}} />); expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument(); });
});
