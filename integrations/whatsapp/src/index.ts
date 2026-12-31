/** WhatsApp Business Platform (Cloud API). Free-form text only reaches customers inside the 24-hour service window. */
export class WhatsAppProvider {
  readonly name = 'whatsapp-cloud';
  readonly isSandbox = false;
  constructor(private readonly cfg: { accessToken: string; phoneNumberId: string; version?: string; fetch?: typeof fetch }) {}
  async send(to: string, body: string): Promise<{ id: string }> {
    const res = await (this.cfg.fetch ?? fetch)(`https://graph.facebook.com/${this.cfg.version ?? 'v26.0'}/${this.cfg.phoneNumberId}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: to.replace('+', ''), type: 'text', text: { body } }),
    });
    const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message: string } };
    if (!res.ok || !json.messages?.[0]) throw new Error(`WhatsApp: ${json.error?.message ?? `HTTP ${res.status}`}`);
    return { id: json.messages[0].id };
  }
}
