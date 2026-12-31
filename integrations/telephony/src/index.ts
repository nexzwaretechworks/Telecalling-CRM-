import { createHash, timingSafeEqual } from 'node:crypto';
import { isDemoPhone, type CallState } from '@nexzware/shared';

/** Every provider translates its own events into this shape. The CRM never sees provider payloads. */
export interface TelephonyEvent {
  eventId: string;
  providerCallId: string;
  state: CallState;
  occurredAt: Date;
  /** Conversation seconds, when the provider reports it. */
  talkSeconds?: number;
  recordingUrl?: string;
  failureReason?: string;
  correlationId?: string;
}
export interface Capabilities { mute: boolean; hold: boolean; transfer: boolean; hangup: boolean; dtmf: boolean; waveform: boolean; inbound: boolean; note?: string }
export interface PlaceCallInput { correlationId: string; agentPhone: string | null; customerPhone: string; record: boolean; scenario?: 'answer' | 'no_answer' | 'busy' | 'fail' }
export interface PlaceCallResult { providerCallId: string; /** Simulated future events: delay in ms from now. */ simulated?: { delayMs: number; state: CallState; failureReason?: string }[] }
export interface TelephonyProvider {
  readonly name: string;
  readonly isSimulated: boolean;
  readonly capabilities: Capabilities;
  placeCall(input: PlaceCallInput): Promise<PlaceCallResult>;
  verifyWebhook(secret: string | undefined): boolean;
  parseWebhook(body: Record<string, unknown>): TelephonyEvent | null;
}
export class TelephonyError extends Error {}

/** DEMO MODE. No network traffic: the worker replays the returned timeline through the same path as real webhooks. */
export class MockTelephonyProvider implements TelephonyProvider {
  readonly name = 'mock';
  readonly isSimulated = true;
  readonly capabilities: Capabilities = { mute: true, hold: true, transfer: true, hangup: true, dtmf: true, waveform: true, inbound: true, note: 'DEMO MODE: calls are simulated and no phone rings.' };
  async placeCall(input: PlaceCallInput): Promise<PlaceCallResult> {
    const providerCallId = `mock-${input.correlationId}`;
    const ringing = { delayMs: 900, state: 'RINGING' as const };
    switch (input.scenario) {
      case 'no_answer': return { providerCallId, simulated: [ringing, { delayMs: 6000, state: 'ENDED', failureReason: 'no-answer' }] };
      case 'busy': return { providerCallId, simulated: [ringing, { delayMs: 2500, state: 'ENDED', failureReason: 'busy' }] };
      case 'fail': return { providerCallId, simulated: [{ delayMs: 1200, state: 'FAILED', failureReason: 'network' }] };
      default: return { providerCallId, simulated: [ringing, { delayMs: 3000, state: 'CONNECTED' }] };
    }
  }
  verifyWebhook() { return false; }
  parseWebhook() { return null; }
}

export interface ExotelConfig { apiKey: string; apiToken: string; accountSid: string; callerId: string; webhookSecret: string; callbackBase: string; host: string; fetch?: typeof fetch }

/**
 * Exotel "Connect two numbers" (Voice v1). The agent's phone rings first, then the customer.
 * Docs: https://developer.exotel.com/api/make-a-call-api and
 *       https://developer.exotel.com/docs/voice-v1/api-reference/status-callback
 * Exotel does not document a callback signature, so the callback URL carries a secret that is compared in constant time.
 * The API has no mute, hold, transfer or hang-up operation for this call type, so those controls are reported as unsupported.
 */
export class ExotelProvider implements TelephonyProvider {
  readonly name = 'exotel';
  readonly isSimulated = false;
  readonly capabilities: Capabilities = { mute: false, hold: false, transfer: false, hangup: false, dtmf: false, waveform: false, inbound: false, note: 'With Exotel click-to-call, use your phone handset to mute, hold, transfer or hang up.' };
  constructor(private readonly cfg: ExotelConfig) {}

  async placeCall(input: PlaceCallInput): Promise<PlaceCallResult> {
    if (!input.agentPhone) throw new TelephonyError('Add your phone number to your profile first. Exotel rings your phone before the customer.');
    if (isDemoPhone(input.customerPhone) || isDemoPhone(input.agentPhone)) throw new TelephonyError('Demo numbers cannot be dialled through a real provider.');
    const body = new URLSearchParams({
      From: input.agentPhone, To: input.customerPhone, CallerId: this.cfg.callerId, CallType: 'trans', Record: String(input.record), CustomField: input.correlationId,
      StatusCallback: `${this.cfg.callbackBase}/api/v1/webhooks/telephony/exotel?token=${encodeURIComponent(this.cfg.webhookSecret)}`,
      StatusCallbackContentType: 'application/json', 'StatusCallbackEvents[0]': 'answered', 'StatusCallbackEvents[1]': 'terminal',
    });
    const res = await (this.cfg.fetch ?? fetch)(`https://${this.cfg.host}/v1/Accounts/${encodeURIComponent(this.cfg.accountSid)}/Calls/connect.json`, {
      method: 'POST', body, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Basic ${Buffer.from(`${this.cfg.apiKey}:${this.cfg.apiToken}`).toString('base64')}`, Accept: 'application/json' },
    });
    const json = (await res.json().catch(() => null)) as { Call?: { Sid?: string }; RestException?: { Message?: string } } | null;
    if (!res.ok || !json?.Call?.Sid) throw new TelephonyError(`Exotel rejected the call: ${json?.RestException?.Message ?? `HTTP ${res.status}`}`);
    return { providerCallId: json.Call.Sid };
  }

  verifyWebhook(token: string | undefined): boolean {
    const digest = (v: string) => createHash('sha256').update(v).digest();
    return Boolean(token) && timingSafeEqual(digest(token!), digest(this.cfg.webhookSecret));
  }

  parseWebhook(b: Record<string, unknown>): TelephonyEvent | null {
    const sid = str(b.CallSid);
    if (!sid) return null;
    const type = str(b.EventType) ?? 'terminal', status = str(b.Status) ?? '';
    const base = { eventId: `${sid}:${type}:${status}`, providerCallId: sid, occurredAt: istDate(str(b.DateUpdated)), correlationId: str(b.CustomField) };
    if (type === 'answered') return { ...base, state: 'CONNECTED' };
    const talk = Number(b.ConversationDuration ?? 0);
    if (status === 'completed') return { ...base, state: 'ENDED', talkSeconds: Number.isFinite(talk) ? talk : 0, recordingUrl: str(b.RecordingUrl) };
    if (['failed', 'busy', 'no-answer', 'canceled'].includes(status)) return { ...base, state: status === 'failed' ? 'FAILED' : 'ENDED', failureReason: status };
    return null;
  }
}
const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
/** Exotel sends "YYYY-MM-DD HH:mm:ss" in India time. */
const istDate = (v?: string) => { const d = v ? new Date(`${v.replace(' ', 'T')}+05:30`) : new Date(); return Number.isNaN(d.getTime()) ? new Date() : d; };
