import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { domain, World } from './harness';

let w: World;
beforeAll(async () => { w = await World.create('Alerts'); });
afterAll(async () => { await w.close(); });

type Settings = Record<string, Record<string, unknown>>;
const settings = async () => ((await (await w.as('admin')).get('admin/settings')) as { settings: Settings }).settings;
const save = async (change: (s: Settings) => void) => { const s = await settings(); change(s); await (await w.as('admin')).put('admin/settings', s); };
const alertsFor = (key: string, type: string) => w.prisma.notification.findMany({ where: { userId: w.users[key], type } });
const run = (only: string[]) => domain.alerts.runAlerts(w.rt.deps, { orgId: w.orgId, only: only as never });

describe('module management', () => {
  it('keeps every module on by default', async () => {
    const me = await (await w.as('manager')).get('auth/me');
    expect(me.modulesOff).toEqual([]); expect(me.permissions).toContain('campaigns.view');
  });
  it('hides a switched-off module, blocks its API and keeps its data', async () => {
    const a = await w.as('admin'); await a.post('campaigns', { name: 'Kept campaign', startDate: '2027-03-01', callStart: '10:00', callEnd: '18:00' }, [200, 201, 422]);
    const before = await w.prisma.campaign.count({ where: { organizationId: w.orgId } });
    await save((s) => { (s.modules.campaigns as { enabled: boolean }).enabled = false; });
    const m = await w.as('manager'), me = await m.get('auth/me');
    expect(me.modulesOff).toContain('campaigns'); expect(me.permissions).not.toContain('campaigns.view');
    const r = await w.http().get('/api/v1/campaigns').set('Cookie', `nx_session=${m.token}`);
    expect(r.status).toBe(403); expect(r.body.error.code).toBe('MODULE_OFF');
    expect(await w.prisma.campaign.count({ where: { organizationId: w.orgId } })).toBe(before);
    await save((s) => { (s.modules.campaigns as { enabled: boolean }).enabled = true; });
    await (await w.as('manager')).get('campaigns');
  });
  it('limits a module to chosen roles; Super Admin always keeps it', async () => {
    await save((s) => { s.modules.quotations = { enabled: true, roles: ['SALES_EXECUTIVE'] }; });
    await (await w.as('sales')).get('quotations');
    await (await w.as('admin')).get('quotations');
    await (await w.as('manager')).get('quotations', 403);
    await save((s) => { s.modules.quotations = { enabled: true, roles: [] }; });
    await (await w.as('manager')).get('quotations');
  });
  it('rejects unknown roles in module settings', async () => {
    const s = await settings(); s.modules.support = { enabled: true, roles: ['NOBODY'] };
    await (await w.as('admin')).put('admin/settings', s, 422);
  });
});

describe('automated alerts', () => {
  it('fills in defaults for alert options that were never saved', async () => {
    await w.prisma.organization.update({ where: { id: w.orgId }, data: { settings: { alerts: { unassignedLead: { enabled: false } } } } });
    const s = await settings();
    expect(s.alerts.unassignedLead).toEqual({ enabled: false, minutes: 15 }); expect(s.alerts.storage).toEqual({ enabled: true, levels: [70, 80, 90] });
    expect(s.followUp.reminderMinutes).toBeGreaterThan(0);
    await save((x) => { (x.alerts.unassignedLead as { enabled: boolean }).enabled = true; });
  });
  it('alerts admins once about a lead left unassigned, counting only working time', async () => {
    w.at('2027-03-01', '10:00');
    const a = await w.as('admin'), lead = await a.post('leads', { name: 'Nobody Yet', phone: '+91 98111 22334' }) as { id: string; assignedToId: string | null };
    expect(lead.assignedToId ?? null).toBeNull();
    w.at('2027-03-01', '10:10'); await run(['unassignedLead']);
    expect(await alertsFor('admin', 'ALERT_UNASSIGNED_LEAD')).toHaveLength(0);
    w.at('2027-03-01', '10:16'); await run(['unassignedLead']); await run(['unassignedLead']);
    const got = await alertsFor('admin', 'ALERT_UNASSIGNED_LEAD');
    expect(got).toHaveLength(1); expect(got[0]!.link).toBe(`/leads/${lead.id}`);
    expect(await alertsFor('manager', 'ALERT_UNASSIGNED_LEAD')).toHaveLength(1);
    expect(await alertsFor('caller', 'ALERT_UNASSIGNED_LEAD')).toHaveLength(0);
  });
  it('waits outside working hours and on holidays', async () => {
    w.at('2027-03-01', '18:55'); await (await w.as('admin')).post('leads', { name: 'Late Evening', phone: '+91 98111 22335' });
    w.at('2027-03-01', '21:00'); await run(['unassignedLead']);
    expect((await alertsFor('admin', 'ALERT_UNASSIGNED_LEAD')).filter((n) => n.title.includes('Late Evening'))).toHaveLength(0);
    expect(domain.alerts.workingMinutes(await domain.systemCtx(w.rt.deps, w.orgId), (await domain.systemCtx(w.rt.deps, w.orgId)).settings.alerts, new Date('2027-03-01T13:25:00Z'), new Date('2027-03-02T04:40:00Z'))).toBe(15); // 18:55 to 19:00, then 10:00 to 10:10 IST
  });
  it('routes a high-priority lead to the team leader when the agent is on leave', async () => {
    w.at('2027-03-02', '10:00');
    const a = await w.as('admin'), lead = await w.lead('caller', { priority: 'HIGH' });
    await (await w.as('leader')).post('leaves', { userId: w.users.caller, startDate: '2027-03-02', endDate: '2027-03-02', reason: 'Sick' });
    w.at('2027-03-02', '10:20'); await run(['highPriorityNoResponse']);
    expect((await alertsFor('leader', 'ALERT_HIGH_PRIORITY_NO_RESPONSE')).some((n) => n.link === `/leads/${lead.id}`)).toBe(true);
    expect(await alertsFor('caller', 'ALERT_HIGH_PRIORITY_NO_RESPONSE')).toHaveLength(0);
    expect((await a.get('leaves')).length).toBeGreaterThan(0);
  });
  it('lets a team leader record leave only for their own team', async () => {
    await (await w.as('leader')).post('leaves', { userId: w.users.sales, startDate: '2027-03-03', endDate: '2027-03-03' }, 403);
  });
  it('does not alert while the switch is off', async () => {
    await save((s) => { (s.alerts.failedCalls as { enabled: boolean }).enabled = false; });
    expect(await run(['failedCalls'])).toEqual({});
    await save((s) => { (s.alerts.failedCalls as { enabled: boolean }).enabled = true; });
  });
  it('sends the daily report once, after its time', async () => {
    w.at('2027-03-02', '19:00'); await run(['dailyReport']);
    expect(await alertsFor('admin', 'ALERT_DAILY_REPORT')).toHaveLength(0);
    w.at('2027-03-02', '19:31'); await run(['dailyReport']); await run(['dailyReport']);
    expect(await alertsFor('admin', 'ALERT_DAILY_REPORT')).toHaveLength(1);
    expect((await alertsFor('leader', 'ALERT_DAILY_REPORT'))[0]?.title).toContain('Team A');
  });
  it('shows the alert overview and runs the checks on request', async () => {
    const a = await w.as('admin'), o = await a.get('alerts');
    expect(o.backup.status).toBe('unknown'); expect(o.recent.length).toBeGreaterThan(0);
    await a.post('alerts/run'); await (await w.as('caller')).get('alerts', 403);
  });
});

describe('data export', () => {
  it('lists only the exports a role may download and records them in the audit log', async () => {
    const caller = (await (await w.as('caller')).get('data/exports')) as { key: string }[];
    expect(caller.map((x) => x.key)).toContain('followUps'); expect(caller.map((x) => x.key)).not.toContain('invoices');
    const r = await w.http().get('/api/v1/data/export/followUps?format=csv').set('Cookie', `nx_session=${(await w.as('admin')).token}`);
    expect(r.status).toBe(200); expect(r.headers['content-type']).toContain('text/csv'); expect(r.text).toContain('Follow-up ID');
    expect(await w.prisma.auditLog.count({ where: { organizationId: w.orgId, action: 'data.exported' } })).toBe(1);
    expect((await w.http().get('/api/v1/data/export/invoices').set('Cookie', `nx_session=${(await w.as('caller')).token}`)).status).toBe(403);
  });
  it('gives a lead import template that the importer understands', async () => {
    const r = await w.http().get('/api/v1/data/import-template?format=csv').set('Cookie', `nx_session=${(await w.as('admin')).token}`);
    expect(r.status).toBe(200); expect(r.text.split('\r\n')[0]).toContain('Name,Company,Phone');
  });
});
