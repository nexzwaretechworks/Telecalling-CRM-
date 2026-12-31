import { z } from 'zod';

export interface AiConfig { provider: 'ollama' | 'groq' | 'gemini' | 'openrouter'; baseUrl: string; apiKey?: string; model: string; fetch?: typeof fetch }

/** Ollama, Groq, Gemini and OpenRouter all serve the OpenAI chat-completions shape, so one client covers them. */
export class AiProvider {
  constructor(private readonly cfg: AiConfig) {}
  get name() { return this.cfg.provider; }
  /** Ollama runs on your own machine. The others receive the text you send, so callers must have the user's consent. */
  get isExternal() { return this.cfg.provider !== 'ollama'; }
  get canTranscribe() { return this.cfg.provider === 'groq'; }

  /** Asks for JSON that matches a schema and validates it. Throws when the model does not comply. */
  async json<T extends z.ZodType>(schema: T, system: string, user: string): Promise<z.output<T>> {
    const res = await this.request('/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.cfg.model, temperature: 0,
        messages: [{ role: 'system', content: `${system}\nReply with one JSON object that matches this JSON Schema and nothing else:\n${JSON.stringify(z.toJSONSchema(schema))}` }, { role: 'user', content: user }],
      }),
    });
    const content = ((await res.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '';
    const start = content.indexOf('{'), end = content.lastIndexOf('}');
    if (start < 0) throw new Error('The AI provider returned no JSON.');
    return schema.parse(JSON.parse(content.slice(start, end + 1)));
  }

  async transcribe(file: Buffer, fileName: string): Promise<string> {
    if (!this.canTranscribe) throw new Error('Transcription needs the Groq provider.');
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file)]), fileName);
    form.append('model', 'whisper-large-v3');
    const res = await this.request('/audio/transcriptions', { method: 'POST', body: form });
    return ((await res.json()) as { text?: string }).text ?? '';
  }

  private async request(path: string, init: RequestInit) {
    const headers = new Headers(init.headers);
    if (this.cfg.apiKey) headers.set('Authorization', `Bearer ${this.cfg.apiKey}`);
    const res = await (this.cfg.fetch ?? fetch)(`${this.cfg.baseUrl}${path}`, { ...init, headers, signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`AI provider ${this.cfg.provider} returned HTTP ${res.status}.`);
    return res;
  }
}

type AiEnv = Partial<Record<'OLLAMA_BASE_URL' | 'OLLAMA_MODEL' | 'GROQ_API_KEY' | 'GROQ_MODEL' | 'GEMINI_API_KEY' | 'GEMINI_MODEL' | 'OPENROUTER_API_KEY' | 'OPENROUTER_MODEL', string>> & { AI_PROVIDER: string };
export function createAiProvider(e: AiEnv): AiProvider | null {
  switch (e.AI_PROVIDER) {
    case 'ollama': return new AiProvider({ provider: 'ollama', baseUrl: `${(e.OLLAMA_BASE_URL ?? 'http://localhost:11434').replace(/\/$/, '')}/v1`, model: e.OLLAMA_MODEL ?? 'llama3.2' });
    case 'groq': return e.GROQ_API_KEY ? new AiProvider({ provider: 'groq', baseUrl: 'https://api.groq.com/openai/v1', apiKey: e.GROQ_API_KEY, model: e.GROQ_MODEL ?? 'openai/gpt-oss-120b' }) : null;
    case 'gemini': return e.GEMINI_API_KEY ? new AiProvider({ provider: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: e.GEMINI_API_KEY, model: e.GEMINI_MODEL ?? 'gemini-3.8-flash' }) : null;
    case 'openrouter': return e.OPENROUTER_API_KEY && e.OPENROUTER_MODEL ? new AiProvider({ provider: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: e.OPENROUTER_API_KEY, model: e.OPENROUTER_MODEL }) : null;
    default: return null;
  }
}
