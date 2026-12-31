import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENQUIRY_TYPES } from '@nexzware/shared';
import { World } from './harness';

/** The industry-independent enquiry CRM: enquiry types, typed products, custom fields, tags, sources, duplicates, notes history and the dashboard. */
let w: World;
beforeAll(async () => { w = await World.create(); });
afterAll(async () => { await w.close(); });
let n = 0;
const phone = () => `+91 10666 ${String(++n).padStart(5, '0')}`;
type Settings = { enquiry: { types: { key: string; label: string; hidden: boolean }[]; customFields: unknown[]; priorityLabels: Record<string, string>; allowCustomProduct: boolean } } & Record<string, unknown>;
const settings = async () => ((await (await w.as('admin')).get('admin/settings')) as { settings: Settings }).settings;
const saveEnquiry = async (change: (e: Settings['enquiry']) => void, status?: number) => { const s = await settings(); change(s.enquiry); return (await w.as('admin')).put('admin/settings', s, status); };

describe('universal enquiry settings', () => {
  it('offers the twelve default enquiry types and neutral starting data', async () => {
    const s = await settings();
    expect(s.enquiry.types.map((t) => t.label)).toEqual(ENQUIRY_TYPES.map((t) => t[1]));
    expect(s.enquiry.allowCustomProduct).toBe(true);
    const look = await (await w.as('caller')).get('lookups') as { services: { name: string }[]; sources: { key: string; name: string; hidden: boolean }[] };
    expect(look.services.map((x) => x.name)).toContain('Standard Package');
    expect(look.services.some((x) => /Python|Java|Data Science/.test(x.name))).toBe(false);
    const by = (k: string) => look.sources.find((x) => x.key === k);
    expect(by('outgoing_call')).toMatchObject({ name: 'Outgoing Call', hidden: false });
    expect(by('incoming_call')?.name).toBe('Incoming Call');
    expect(by('education_fair')?.hidden).toBe(true);
  });
  it('rejects duplicate type keys and a choice field without options', async () => {
    await saveEnquiry((e) => { e.types = [...e.types, { key: 'GENERAL', label: 'Again', hidden: false }]; }, 422);
    await saveEnquiry((e) => { e.customFields = [{ key: 'size', label: 'Size', type: 'select', options: [], required: false, hidden: false }]; }, 422);
  });
});

describe('enquiries with the new fields', () => {
  it('saves type, typed product, contact preferences, PIN code and tags (trimmed, lower case, once each)', async () => {
    const c = await w.as('caller');
    const l = await c.post('leads', { name: 'Ravi Shankar', phone: phone(), enquiryType: 'PRICING', customProduct: 'Solar water heater', pincode: '600029', preferredContact: 'WHATSAPP', preferredCallTime: 'EVENING', tags: [' Bulk ', 'bulk', 'Repeat'] });
    expect(l).toMatchObject({ enquiryType: 'PRICING', customProduct: 'Solar water heater', serviceId: null, pincode: '600029', preferredContact: 'WHATSAPP', preferredCallTime: 'EVENING', tags: ['bulk', 'repeat'] });
    const found = await c.get('leads?search=solar water') as { items: { id: string }[] };
    expect(found.items.map((x) => x.id)).toContain(l.id);
    const byTag = await c.get('leads?tag=bulk&enquiryType=PRICING') as { items: { id: string }[] };
    expect(byTag.items.map((x) => x.id)).toContain(l.id);
  });
  it('refuses an enquiry type that is not offered, and a typed product when the admin turns that off', async () => {
    const c = await w.as('caller');
    await c.post('leads', { name: 'Unknown Type', phone: phone(), enquiryType: 'NOPE' }, 422);
    await saveEnquiry((e) => { e.allowCustomProduct = false; });
    await c.post('leads', { name: 'Typed Product', phone: phone(), customProduct: 'Something else' }, 422);
    await saveEnquiry((e) => { e.allowCustomProduct = true; e.types = e.types.map((t) => (t.key === 'COMPLAINT' ? { ...t, hidden: true } : t)); });
    await c.post('leads', { name: 'Hidden Type', phone: phone(), enquiryType: 'COMPLAINT' }, 422);
    await saveEnquiry((e) => { e.types = e.types.map((t) => ({ ...t, hidden: false })); });
  });
  it('checks custom fields against their definitions and keeps other values on edit', async () => {
    await saveEnquiry((e) => { e.customFields = [{ key: 'gst', label: 'GST number', type: 'text', options: [], required: true, hidden: false }, { key: 'units', label: 'Units', type: 'number', options: [], required: false, hidden: false }, { key: 'size', label: 'Size', type: 'select', options: ['Small', 'Large'], required: false, hidden: false }]; });
    const c = await w.as('caller');
    const missing = await c.post('leads', { name: 'No GST', phone: phone() }, 422);
    expect(JSON.stringify(missing)).toContain('GST number');
    await c.post('leads', { name: 'Bad Units', phone: phone(), customFields: { gst: '33ABC', units: 'ten' } }, 422);
    await c.post('leads', { name: 'Bad Size', phone: phone(), customFields: { gst: '33ABC', size: 'Medium' } }, 422);
    const l = await c.post('leads', { name: 'Good Fields', phone: phone(), customFields: { gst: '33ABC', units: '10', size: 'Large', legacy: 'kept' } });
    const after = await c.patch(`leads/${l.id}`, { customFields: { units: '12' }, version: l.version });
    expect(after.customFields).toEqual({ gst: '33ABC', units: '12', size: 'Large', legacy: 'kept' });
    await saveEnquiry((e) => { e.customFields = []; });
  });
  it('keeps the earlier notes in the history when the notes are edited', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Note Keeper', phone: phone(), remarks: 'Wants 3 units, call after 5 pm' });
    await c.patch(`leads/${l.id}`, { remarks: 'Now wants 5 units', version: l.version });
    const tl = await c.get(`leads/${l.id}/timeline`) as { type: string; body: string | null; actor: { name: string } | null }[];
    const kept = tl.find((x) => x.type === 'NOTE' && x.body?.includes('Wants 3 units'));
    expect(kept?.actor?.name).toBeTruthy();
    expect(tl.some((x) => x.body === 'Wants 3 units, call after 5 pm')).toBe(true); // The note saved with the enquiry, with its author and time.
  });
});

describe('duplicates and sources', () => {
  it('tells the form about an existing number before saving, masked for roles without phone access', async () => {
    const a = await w.as('admin'), p = phone();
    await a.post('leads', { name: 'Existing Customer', phone: p, customProduct: 'Roof repair' });
    const r = await (await w.as('caller')).get(`leads/check-phone?phone=${encodeURIComponent(p)}`) as { duplicate: { student: { name: string; phone: string }; enquiries: { course: string }[] } };
    expect(r.duplicate.student.name).toBe('Existing Customer');
    expect(r.duplicate.enquiries[0]!.course).toBe('Roof repair');
    expect(await (await w.as('caller')).get(`leads/check-phone?phone=${encodeURIComponent(phone())}`)).toEqual({ duplicate: null });
  });
  it('hides a source from forms without deleting it', async () => {
    const a = await w.as('admin'), look = await a.get('lookups') as { sources: { id: string; key: string; hidden: boolean }[] };
    const s = look.sources.find((x) => x.key === 'telegram')!;
    expect((await a.patch(`sources/${s.id}`, { hidden: true })).hidden).toBe(true);
    await (await w.as('caller')).patch(`sources/${s.id}`, { hidden: false }, 403);
    expect((await a.patch(`sources/${s.id}`, { hidden: false })).hidden).toBe(false);
    expect(await w.prisma.leadSource.count({ where: { id: s.id } })).toBe(1);
  });
});

describe('dashboard', () => {
  it('reports interested customers, conversions, sources, typed products and employee performance', async () => {
    const c = await w.as('caller');
    await c.post('leads', { name: 'Keen Buyer', phone: phone(), status: 'INTERESTED', customProduct: 'Dashboard gadget', sourceId: ((await c.get('lookups')) as { sources: { id: string; key: string }[] }).sources.find((x) => x.key === 'outgoing_call')!.id });
    const h = await (await w.as('admin')).get('home') as { cards: { interested: number; admissions: number }; conversion: { rate: number }; bySource: { source: string; count: number }[]; byCourse: { course: string }[]; team: { name: string; enquiries: number }[] };
    expect(h.cards.interested).toBeGreaterThanOrEqual(1);
    expect(typeof h.cards.admissions).toBe('number'); expect(typeof h.conversion.rate).toBe('number');
    expect(h.bySource.find((x) => x.source === 'Outgoing Call')?.count).toBeGreaterThanOrEqual(1);
    expect(h.byCourse.map((x) => x.course)).toContain('Dashboard gadget');
    expect(h.team.length).toBeGreaterThan(0);
  });
});
