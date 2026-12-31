import { readFileSync } from 'node:fs';
import { parseEnv } from '@nexzware/config';
import { describe, expect, it } from 'vitest';

/** Production configuration must refuse unsafe or unfinished values before the CRM starts. */
const good = {
  NODE_ENV: 'production', DATABASE_URL: 'postgresql://crm:pw@postgres:5432/crm', REDIS_URL: 'redis://:pw@redis:6379',
  SESSION_SECRET: 'k7Qe1vT0xY3nR8sL2mP5wZ9aB4cD6fG1hJ3', APP_URL: 'https://crm.example.in', DEMO_LOGIN: 'false',
};
const issues = (over: Record<string, string>) => { try { parseEnv({ ...good, ...over }); return ''; } catch (e) { return (e as Error).message; } };

describe('production configuration', () => {
  it('accepts a complete production configuration', () => expect(issues({})).toBe(''));
  it('refuses demo sign-in', () => expect(issues({ DEMO_LOGIN: 'true' })).toMatch(/DEMO_LOGIN must be false/));
  it('refuses a short or example session secret', () => {
    expect(issues({ SESSION_SECRET: 'short' })).toMatch(/at least 32/);
    expect(issues({ SESSION_SECRET: 'change-me-change-me-change-me-change-me' })).toMatch(/unique SESSION_SECRET/);
  });
  it('refuses any CHANGE_ME placeholder', () => expect(issues({ APP_URL: 'https://CHANGE_ME.example.com' })).toMatch(/APP_URL still holds the CHANGE_ME/));
  it('needs https except on this computer', () => {
    expect(issues({ APP_URL: 'http://crm.example.in' })).toMatch(/must start with https/);
    expect(issues({ APP_URL: 'http://localhost:3000' })).toBe('');
  });
  it('needs every Exotel credential once Exotel is chosen', () => expect(issues({ TELEPHONY_PROVIDER: 'exotel' })).toMatch(/TELEPHONY_API_KEY is required/));
  it('refuses .env.production.example as it is shipped', () => {
    const text = readFileSync('.env.production.example', 'utf8'), env: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) { const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line); if (m) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, ''); }
    expect(issues({ ...env, DATABASE_URL: good.DATABASE_URL, REDIS_URL: good.REDIS_URL })).toMatch(/CHANGE_ME/);
  });
});
