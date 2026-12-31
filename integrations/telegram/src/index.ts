/** Telegram Bot API. A bot can only write to customers who opened a chat with it, so leads need a stored chat id. */
export class TelegramProvider {
  readonly name = 'telegram-bot';
  readonly isSandbox = false;
  constructor(private readonly cfg: { botToken: string; fetch?: typeof fetch }) {}
  async send(chatId: string, text: string): Promise<{ id: string }> {
    const res = await (this.cfg.fetch ?? fetch)(`https://api.telegram.org/bot${this.cfg.botToken}/sendMessage`, {
      method: 'POST', signal: AbortSignal.timeout(15_000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chatId, text }),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { message_id: number } };
    if (!json.ok || !json.result) throw new Error(`Telegram: ${json.description ?? `HTTP ${res.status}`}`);
    return { id: String(json.result.message_id) };
  }
}
