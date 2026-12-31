import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/** Finds the monorepo root (the folder that holds docker-compose.yml) from any package. */
export function repoRoot(start = __dirname): string {
  let dir = start;
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'docker-compose.yml')) || fs.existsSync(path.join(dir, '.env.example'))) return dir;
    dir = path.dirname(dir);
  }
  return process.cwd();
}

const optional = z.string().trim().transform((v) => v || undefined).optional();
const flag = z.string().optional().transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  APP_URL: z.url().default('http://localhost:3000'),
  API_URL: z.url().default('http://localhost:4000'),
  API_PORT: z.coerce.number().int().default(4000),
  DEMO_LOGIN: flag,
  TELEPHONY_PROVIDER: z.enum(['mock', 'exotel']).default('mock'),
  TELEPHONY_API_KEY: optional, TELEPHONY_API_SECRET: optional, TELEPHONY_ACCOUNT_ID: optional,
  TELEPHONY_CALLER_ID: optional, TELEPHONY_WEBHOOK_SECRET: optional,
  TELEPHONY_API_HOST: z.string().default('api.exotel.com'),
  MESSAGING_LIVE: flag,
  WHATSAPP_ACCESS_TOKEN: optional, WHATSAPP_PHONE_NUMBER_ID: optional, TELEGRAM_BOT_TOKEN: optional,
  VAPID_PUBLIC_KEY: optional, VAPID_PRIVATE_KEY: optional, VAPID_SUBJECT: optional,
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  /** Optional ClamAV daemon. Uploads are scanned when Settings → Uploads asks for it. */
  CLAMAV_HOST: optional, CLAMAV_PORT: z.coerce.number().int().default(3310),
  STORAGE_LOCAL_PATH: z.string().default('./storage'),
  AWS_REGION: optional, AWS_S3_BUCKET: optional, AWS_S3_ENDPOINT: optional,
  AI_PROVIDER: z.enum(['none', 'ollama', 'groq', 'gemini', 'openrouter']).default('none'),
  OLLAMA_BASE_URL: optional, OLLAMA_MODEL: optional, GROQ_API_KEY: optional, GROQ_MODEL: optional,
  GEMINI_API_KEY: optional, GEMINI_MODEL: optional, OPENROUTER_API_KEY: optional, OPENROUTER_MODEL: optional,
  DEFAULT_TIMEZONE: z.string().default('Asia/Kolkata'),
  FOLLOWUP_REMINDER_MINUTES: z.coerce.number().int().default(15),
  FOLLOWUP_GRACE_MINUTES: z.coerce.number().int().default(15),
  FOLLOWUP_ESCALATION_MINUTES: z.coerce.number().int().default(60),
}).superRefine((env, ctx) => {
  const need = (cond: boolean, keys: (keyof typeof env)[]) => {
    if (!cond) return;
    for (const k of keys) if (!env[k]) ctx.addIssue({ code: 'custom', path: [k], message: `${k} is required for the selected provider` });
  };
  need(env.TELEPHONY_PROVIDER === 'exotel', ['TELEPHONY_API_KEY', 'TELEPHONY_API_SECRET', 'TELEPHONY_ACCOUNT_ID', 'TELEPHONY_CALLER_ID', 'TELEPHONY_WEBHOOK_SECRET']);
  need(env.STORAGE_PROVIDER === 's3', ['AWS_REGION', 'AWS_S3_BUCKET']);
  if (env.NODE_ENV === 'production') {
    if (env.DEMO_LOGIN) ctx.addIssue({ code: 'custom', path: ['DEMO_LOGIN'], message: 'DEMO_LOGIN must be false in production' });
    if (env.SESSION_SECRET.startsWith('change-me')) ctx.addIssue({ code: 'custom', path: ['SESSION_SECRET'], message: 'Set a unique SESSION_SECRET in production' });
    // Values copied unchanged from .env.production.example must never reach a live server.
    for (const [k, v] of Object.entries(env)) if (typeof v === 'string' && /CHANGE_ME/i.test(v)) ctx.addIssue({ code: 'custom', path: [k], message: `${k} still holds the CHANGE_ME placeholder` });
    const local = (u: string) => ['localhost', '127.0.0.1'].includes(new URL(u).hostname);
    if (!env.APP_URL.startsWith('https://') && !local(env.APP_URL)) ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'APP_URL must start with https:// in production (sign-in cookies are sent only over HTTPS)' });
  }
});

export type Env = z.output<typeof schema>;
let cached: Env | undefined;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}\nSee .env.example and docs/ENVIRONMENT.md.`);
  }
  return result.data;
}

export function env(): Env {
  if (!cached) {
    try { process.loadEnvFile(path.join(repoRoot(), '.env')); } catch { /* containers pass variables directly */ }
    cached = parseEnv(process.env);
  }
  return cached;
}

/** Lays stored values over the environment. Throws, and changes nothing, when the result would not be valid. */
export function overlayEnv(values: Record<string, string>): Env {
  env();
  const next = parseEnv({ ...process.env, ...values });
  Object.assign(process.env, values);
  return (cached = next);
}
