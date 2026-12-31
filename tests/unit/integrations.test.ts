import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AiProvider, parseAmount, parseCommand } from '@nexzware/ai';
import { ExotelProvider } from '@nexzware/telephony';
import { WhatsAppProvider } from '@nexzware/whatsapp';
import { TelegramProvider } from '@nexzware/telegram';

// Every provider below talks to a fake. No test reaches the internet.
const fake = (status: number, body: unknown) => vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
const as = (f: ReturnType<typeof fake>) => f as unknown as typeof fetch;

describe('Exotel', () => {
  const make = (f = fake(200, { Call: { Sid: 'abc' } })) => ({ f, p: new ExotelProvider({ apiKey: 'k', apiToken: 't', accountSid: 'acc', callerId: '0440000000', webhookSecret: 's3cret', callbackBase: 'https://crm.example.com', host: 'api.exotel.com', fetch: as(f) }) });
  const input = { correlationId: 'c1', agentPhone: '+912222222222', customerPhone: '+913333333333', record: true };
  it('sends the documented request', async () => {
    const { f, p } = make(); expect((await p.placeCall(input)).providerCallId).toBe('abc'); const [url, init] = f.mock.calls[0]!, b = init!.body as URLSearchParams;
    expect(url).toBe('https://api.exotel.com/v1/Accounts/acc/Calls/connect.json'); expect(Object.fromEntries(b)).toMatchObject({ From: input.agentPhone, To: input.customerPhone, CallType: 'trans', CustomField: 'c1', 'StatusCallbackEvents[1]': 'terminal' }); expect((init!.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('k:t')}`);
  });
  it('refuses demo numbers before any request', async () => { const { f, p } = make(); await expect(p.placeCall({ ...input, customerPhone: '+911055512345' })).rejects.toThrow(/Demo numbers/); expect(f).not.toHaveBeenCalled(); });
  it('reports a rejection', async () => { await expect(make(fake(403, { RestException: { Message: 'No balance' } })).p.placeCall(input)).rejects.toThrow(/No balance/); });
  it('reads callbacks', () => { const { p } = make(); expect(p.parseWebhook({ CallSid: 'a', EventType: 'terminal', Status: 'busy' })).toMatchObject({ state: 'ENDED', failureReason: 'busy' }); expect(p.parseWebhook({})).toBeNull(); expect(p.verifyWebhook('s3cret')).toBe(true); expect(p.verifyWebhook('no')).toBe(false); expect(p.verifyWebhook(undefined)).toBe(false); });
});
describe('messaging providers', () => {
  it('WhatsApp', async () => { const f = fake(200, { messages: [{ id: 'wamid' }] }); expect(await new WhatsAppProvider({ accessToken: 't', phoneNumberId: '9', fetch: as(f) }).send('+913333333333', 'Hi')).toEqual({ id: 'wamid' }); expect(JSON.parse(String(f.mock.calls[0]![1]!.body)).to).toBe('913333333333'); await expect(new WhatsAppProvider({ accessToken: 't', phoneNumberId: '9', fetch: as(fake(400, { error: { message: 'Bad token' } })) }).send('+91', 'x')).rejects.toThrow('Bad token'); });
  it('Telegram', async () => { expect(await new TelegramProvider({ botToken: 'b', fetch: as(fake(200, { ok: true, result: { message_id: 5 } })) }).send('1', 'x')).toEqual({ id: '5' }); await expect(new TelegramProvider({ botToken: 'b', fetch: as(fake(400, { ok: false, description: 'chat not found' })) }).send('1', 'x')).rejects.toThrow('chat not found'); });
});
describe('AI provider', () => {
  const make = (content: string, status = 200) => new AiProvider({ provider: 'groq', baseUrl: 'https://x', model: 'm', fetch: as(fake(status, { choices: [{ message: { content } }] })) });
  it('accepts only answers that fit the schema', async () => { const s = z.object({ n: z.number() }); expect(await make('Sure: {"n":2}').json(s, '', '')).toEqual({ n: 2 }); await expect(make('{"n":"two"}').json(s, '', '')).rejects.toThrow(); await expect(make('no').json(s, '', '')).rejects.toThrow(/no JSON/); await expect(make('', 429).json(s, '', '')).rejects.toThrow(/429/); });
});
describe('command parser', () => {
  const ctx = { now: new Date('2026-12-30T05:00:00Z'), tz: 'Asia/Kolkata', services: ['Web development'] }, at = '2026-12-31T05:30:00.000Z';
  it.each([
    ['Schedule a callback for Arun Kumar tomorrow at 11 AM'], ['Call Arun tomorrow at 11 AM'], ['Arun Kumar-ku naalaikku kaalai 11 manikku callback podu'], ['அருண் குமாருக்கு நாளை காலை 11 மணிக்கு callback'],
  ])('schedules: %s', (text) => { const c = parseCommand(text, ctx) as unknown as { intent: string }; expect(c.intent).toMatch(/follow_?up/i); expect(JSON.stringify(c)).toContain(at); });
  it('does not guess', () => { expect(parseCommand('blorp the frobnicator', ctx).intent).toMatch(/unknown/i); });
  it('reads Indian amounts', () => { expect(parseAmount('1.5 lakh')).toBe(150000); expect(parseAmount('₹45,000')).toBe(45000); expect(parseAmount('2 crore')).toBe(20000000); });
});
