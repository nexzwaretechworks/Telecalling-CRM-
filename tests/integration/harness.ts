import { inject } from 'vitest';
import request from 'supertest';
import { createPrisma } from '@nexzware/database';
import { Redis } from 'ioredis';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { RoleKey, StageKey } from '@nexzware/shared';
import { zonedToUtc } from '@nexzware/shared';
import type { Effect } from '@nexzware/domain';

// Every test file gets its own copy of the migrated database and its own Redis number (11 to 14), so files can run side by side.
const slot = Number(process.env.VITEST_POOL_ID ?? 1) % 4, template = new URL(inject('databaseUrl')), mine = new URL(template);
mine.pathname = `${template.pathname}_${process.pid}_${Date.now()}`;
const maintenance = new URL(template); maintenance.pathname = '/postgres';
const setup = createPrisma(maintenance.toString());
for (let i = 0; ; i++) try { await setup.$executeRawUnsafe(`CREATE DATABASE ${mine.pathname.slice(1)} TEMPLATE ${template.pathname.slice(1)}`); break; } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 200)); }
await setup.$disconnect();
process.env.DATABASE_URL = mine.toString();
process.env.REDIS_URL = `${process.env.TEST_REDIS_URL ?? 'redis://localhost:6379'}/${11 + slot}`;
const redis = new Redis(process.env.REDIS_URL); await redis.flushdb(); redis.disconnect();
Object.assign(process.env, { NODE_ENV: 'test', TELEPHONY_PROVIDER: 'mock', AI_PROVIDER: 'none', STORAGE_PROVIDER: 'local', STORAGE_LOCAL_PATH: `/tmp/nx-test-${process.pid}`, MESSAGING_LIVE: 'false', DEMO_LOGIN: 'false', SESSION_SECRET: 'test-secret-test-secret-test-secret-123' });
const domain = await import('@nexzware/domain');
const { createApp } = (await import('../../apps/api/dist/app')) as typeof import('../../apps/api/src/app');

export const PASSWORD = 'Passw0rd-test';
export type Client = Awaited<ReturnType<World['as']>>;
let seq = 0;
/** One organization with its own clock. Time moves only when a test moves it, and background effects are recorded instead of queued. */
export class World {
  now = zonedToUtc('2027-03-01', '10:00'); // a Monday
  effects: Effect[] = []; users: Record<string, string> = {}; orgId = ''; key = ''; roles: Record<string, string> = {};
  constructor(readonly rt: ReturnType<typeof domain.createDeps>, readonly app: NestExpressApplication) {}
  static async create(name = `Org ${++seq} ${process.pid}`) {
    const rt = domain.createDeps(), app = await createApp(rt, true);
    await app.init();
    const w = new World(rt, app);
    rt.deps.now = () => new Date(w.now); rt.deps.cache = { get: async () => null, set: async () => null }; rt.deps.runEffects = async (fx) => { w.effects.push(...fx); };
    await w.organization(name);
    return w;
  }
  async organization(name: string) {
    const { org, roles } = await domain.createOrganization(this.rt.deps.prisma, { name, slug: name.toLowerCase().replace(/\W+/g, '-') });
    this.orgId = org.id; this.key = org.publicKey; this.roles = roles;
    for (const [k, role] of [['admin', 'SUPER_ADMIN'], ['manager', 'MANAGEMENT'], ['leader', 'TEAM_LEADER'], ['caller', 'TELECALLER'], ['caller2', 'TELECALLER'], ['sales', 'SALES_EXECUTIVE'], ['qa', 'QUALITY_ANALYST'], ['support', 'CUSTOMER_SUPPORT']] as [string, RoleKey][]) await this.user(k, role);
    const team = await this.prisma.team.create({ data: { organizationId: org.id, name: 'Team A', leaderId: this.users.leader } });
    await this.prisma.teamMember.createMany({ data: ['caller', 'caller2'].map((k) => ({ organizationId: org.id, teamId: team.id, userId: this.users[k]! })) });
  }
  async user(key: string, role: RoleKey) {
    const email = `${key}@${this.orgId.slice(-12)}.test`, u = await this.prisma.user.create({ data: { organizationId: this.orgId, roleId: this.roles[role]!, email, name: key, phone: `+911${String(Date.now() % 1e6).padStart(6, '0')}${String(++seq).padStart(3, '0')}`, passwordHash: 'unset' } });
    await this.prisma.employee.create({ data: { organizationId: this.orgId, userId: u.id, code: `E-${key}`, status: 'AVAILABLE' } });
    this.users[key] = u.id;
    return u.id;
  }
  get prisma() { return this.rt.deps.prisma; }
  at(day: string, time: string) { this.now = zonedToUtc(day, time); }
  /** A signed-in browser: cookie plus CSRF token. */
  async as(key: string) {
    const s = await domain.auth.createSession(this.rt.deps, this.users[key]!, this.orgId, { ip: '127.0.0.1' });
    return this.client(s.token, s.csrfToken);
  }
  client(token: string, csrf: string) {
    const http = this.app.getHttpServer(), send = async (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string, body?: object, status?: number | number[]) => {
      const r = await request(http)[method](`/api/v1/${path}`).set('Cookie', `nx_session=${token}`).set('X-CSRF-Token', csrf).send(body);
      const want = status ?? (method === 'post' ? [200, 201, 202] : [200]);
      if (![want].flat().includes(r.status)) throw new Error(`${method.toUpperCase()} ${path}: expected ${want}, got ${r.status} ${r.text.slice(0, 400)}`);
      return r.body;
    };
    return { token, csrf, get: (p: string, s?: number | number[]) => send('get', p, undefined, s), post: (p: string, b: object = {}, s?: number | number[]) => send('post', p, b, s), put: (p: string, b: object, s?: number | number[]) => send('put', p, b, s), patch: (p: string, b: object, s?: number | number[]) => send('patch', p, b, s), del: (p: string, b: object = {}, s?: number | number[]) => send('delete', p, b, s) };
  }
  http() { return request(this.app.getHttpServer()); }
  /** Delivers the simulated provider events that are waiting, in order. */
  async play(callId: string, seconds = 3) {
    for (const fx of this.effects.splice(0)) if (fx.type === 'simulate' && fx.event.callId === callId && fx.event.eventId !== 'sim:timeout') { this.now = new Date(this.now.getTime() + seconds * 1000); await domain.calls.applyEvent(this.rt.deps, fx.event.orgId, { ...fx.event, occurredAt: this.now }); }
  }
  /** The worker's reminder sweep at the current test time. */
  reminders() { return domain.followUps.sweepReminders(this.rt.deps); }
  async lead(owner = 'caller', extra: object = {}) {
    const n = String(++seq).padStart(4, '0'), a = await this.as('admin');
    return a.post('leads', { name: `Customer ${n}`, phone: `+91 1${String(process.pid % 1e5).padStart(5, '0')}${n}`, assignedToId: this.users[owner], ...extra }) as Promise<{ id: string; name: string; phone: string; version: number }>;
  }
  async connected(c: Client, leadId: string, scenario = 'answer') { const r = await c.post('calls', { leadId, idempotencyKey: `k-${++seq}-${Date.now()}`, scenario }) as { id: string }; await this.play(r.id); return r.id; }
  async stage(c: Client, dealId: string, stage: StageKey, extra: object = {}, status?: number | number[]) { const d = await c.get(`deals/${dealId}`); return c.post(`deals/${dealId}/move`, { stage, version: d.version, nextFollowUpAt: new Date(this.now.getTime() + 86_400_000).toISOString(), ...extra }, status); }
  async close() { await this.app.close(); await this.rt.close(); }
}
export { domain };
