import { describe, expect, it } from 'vitest';
import { calcTotals, formatDuration, formatPhone, inCallingWindow, isDemoPhone, KPI, maskPhone, nextCallingSlot, normalizePhone, OUTCOME_RULES, ROLES, resolveRange, zonedToUtc } from '@nexzware/shared';
import { followUpInput, leadInput, orgSettings, publicLeadInput, quotationInput } from '@nexzware/validation';

describe('time', () => {
  it('converts India time and zones with daylight saving', () => {
    expect(zonedToUtc('2026-12-31', '11:00').toISOString()).toBe('2026-12-31T05:30:00.000Z');
    expect(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z'); expect(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe('2026-12-01T14:00:00.000Z');
  });
  it('starts the day at midnight in India and the week on Monday', () => {
    const now = new Date('2026-12-29T20:00:00Z'); // already the 30th in Chennai
    expect(resolveRange('today', now).fromDay).toBe('2026-12-30'); expect(resolveRange('week', now).fromDay).toBe('2026-12-28'); expect(resolveRange('month', now).from.toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });
  it('keeps retries inside calling hours', () => {
    const w = { start: '10:00', end: '19:00', days: [1, 2, 3, 4, 5, 6] }, at = (d: string, t: string) => nextCallingSlot(zonedToUtc(d, t), w).getTime();
    expect(at('2027-03-01', '12:00')).toBe(zonedToUtc('2027-03-01', '12:00').getTime()); expect(at('2027-03-01', '08:00')).toBe(zonedToUtc('2027-03-01', '10:00').getTime());
    expect(at('2027-03-06', '19:00')).toBe(zonedToUtc('2027-03-08', '10:00').getTime()); expect(inCallingWindow(zonedToUtc('2027-03-07', '12:00'), w)).toBe(false);
  });
  it('shows call length', () => { expect(formatDuration(65)).toContain('1:05'); });
});
describe('phone numbers', () => {
  it.each([['1055512345', '+911055512345'], ['010555 12345', '+911055512345'], ['+91-10555-12345', '+911055512345'], ['00911055512345', '+911055512345'], ['123', null], ['', null], ['call me', null]])('%s becomes %s', (a, b) => expect(normalizePhone(a)).toBe(b));
  it('hides the middle and spots demo numbers', () => { expect(maskPhone('+911055512345')).not.toContain('55512'); expect(formatPhone('+911055512345')).toMatch(/^\+91 /); expect(isDemoPhone('+911055512345')).toBe(true); expect(isDemoPhone('+919791070214')).toBe(false); });
});
describe('money', () => {
  it('rounds to paise per line', () => expect(calcTotals([{ quantity: 1.5, unitPrice: 333.33, discountPct: 7.5, taxRate: 18 }]).total.toString()).toBe('545.75'));
  it('handles nothing', () => expect(calcTotals([]).total.toString()).toBe('0.00'));
});
it('never divides by zero in a KPI', () => { for (const f of Object.values(KPI)) expect(JSON.stringify((f as unknown as (...a: number[]) => unknown)(0, 0, 0, 0, 0))).not.toMatch(/null|NaN/); });
it('gives every outcome a rule', () => expect(Object.keys(OUTCOME_RULES)).toHaveLength(11));
it('keeps telecallers away from exports, settings and other teams', () => { for (const p of ['leads.export', 'settings.manage', 'leads.assign', 'monitoring.view', 'quality.review']) expect(ROLES.TELECALLER.permissions).not.toContain(p); });

describe('validation', () => {
  it('trims text and drops unknown fields', () => { const v = leadInput.parse({ name: ' Asha ', phone: '1055512345', organizationId: 'evil', score: 100 }) as Record<string, unknown>; expect(v).toMatchObject({ name: 'Asha', phone: '1055512345' }); expect(v.organizationId).toBeUndefined(); expect(v.score).toBeUndefined(); expect(leadInput.safeParse({ name: 'A', phone: '1055512345', status: 'WON' }).success).toBe(false); });
  it('needs real consent', () => { expect(publicLeadInput.safeParse({ name: 'A', phone: '1055512345', consent: { accepted: false, text: 'x' } }).success).toBe(false); });
  it('refuses negative money and impossible discounts', () => { const q = (i: object) => quotationInput.safeParse({ leadId: 'clxxxxxxxxxxxxxxxxxxxxxxx', expiresOn: '2027-03-31', items: [{ description: 'x', quantity: 1, unitPrice: 1, ...i }] }).success; expect(q({ unitPrice: -1 })).toBe(false); expect(q({ discountPct: 101 })).toBe(false); expect(q({ quantity: 0 })).toBe(false); });
  it('refuses broken dates', () => expect(followUpInput.safeParse({ leadId: 'x', dueAt: 'tomorrow' }).success).toBe(false));
  it('has settings limits', () => expect(orgSettings.shape.followUp.safeParse({ reminderMinutes: 0 }).success).toBe(false));
});
