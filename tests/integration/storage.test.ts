import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { domain, World } from './harness';

let w: World;
beforeAll(async () => { w = await World.create('Storage'); });
afterAll(async () => { vi.unstubAllGlobals(); await w.close(); });

async function recording(extra: { createdAt?: Date; deleteAfter?: Date | null; externalUrl?: string | null; isSimulated?: boolean } = {}) {
  const lead = await w.lead();
  const call = await w.prisma.callLog.create({ data: { organizationId: w.orgId, leadId: lead.id, userId: w.users.caller, direction: 'OUTBOUND', provider: 'exotel', phone: lead.phone, state: 'ENDED', talkSeconds: 60 } });
  return w.prisma.callRecording.create({ data: { organizationId: w.orgId, callId: call.id, mime: 'audio/mpeg', externalUrl: 'https://recordings.exotel.com/a.mp3', isSimulated: false, ...extra } });
}

describe('call recordings on the server', () => {
  it('copies provider recordings into local storage and plays them from there', async () => {
    const r = await recording({ createdAt: new Date(w.now.getTime() - 10 * 60_000) });
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await domain.calls.archiveRecordings(w.rt.deps)).toBeGreaterThanOrEqual(1);
    const saved = await w.prisma.callRecording.findUniqueOrThrow({ where: { id: r.id } });
    expect(saved.storageKey).toMatch(new RegExp(`^${w.orgId}/recordings/\\d{4}-\\d{2}/${r.id}\\.mp3$`));
    expect([...(await w.rt.deps.storage.get(saved.storageKey!))]).toEqual([1, 2, 3, 4]);
    vi.unstubAllGlobals();
  });
  it('never downloads from an address that is not the provider', async () => {
    const r = await recording({ createdAt: new Date(w.now.getTime() - 10 * 60_000), externalUrl: 'https://evil.example.com/x.mp3' });
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    await domain.calls.archiveRecordings(w.rt.deps);
    expect(fetchMock).not.toHaveBeenCalledWith(expect.objectContaining({ hostname: 'evil.example.com' }), expect.anything());
    expect((await w.prisma.callRecording.findUniqueOrThrow({ where: { id: r.id } })).storageKey).toBeNull();
    vi.unstubAllGlobals();
  });
  it('skips archiving when it is switched off', async () => {
    const a = await w.as('admin'), s = (await a.get('admin/settings')).settings;
    await a.put('admin/settings', { ...s, retention: { ...s.retention, archiveRecordings: false } });
    const r = await recording({ createdAt: new Date(w.now.getTime() - 10 * 60_000) });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([9]), { status: 200 })));
    await domain.calls.archiveRecordings(w.rt.deps);
    expect((await w.prisma.callRecording.findUniqueOrThrow({ where: { id: r.id } })).storageKey).toBeNull();
    vi.unstubAllGlobals();
    await a.put('admin/settings', { ...s, retention: { ...s.retention, archiveRecordings: true } });
  });
  it('applies a shortened retention period to recordings made before the change, and removes their files', async () => {
    const a = await w.as('admin'), s = (await a.get('admin/settings')).settings;
    await a.put('admin/settings', { ...s, retention: { ...s.retention, recordingDays: 30, deleteOldRecordings: true } });
    const key = `${w.orgId}/recordings/old.mp3`; await w.rt.deps.storage.put(key, Buffer.from([7]), 'audio/mpeg');
    const old = await recording({ createdAt: new Date(w.now.getTime() - 40 * 86_400_000), deleteAfter: new Date(w.now.getTime() + 50 * 86_400_000) });
    await w.prisma.callRecording.update({ where: { id: old.id }, data: { storageKey: key } });
    const recent = await recording({ createdAt: new Date(w.now.getTime() - 5 * 86_400_000) });
    await domain.runRetention(w.rt.deps);
    expect(await w.prisma.callRecording.findUnique({ where: { id: old.id } })).toBeNull();
    expect(await w.prisma.callRecording.findUnique({ where: { id: recent.id } })).not.toBeNull();
    await expect(w.rt.deps.storage.get(key)).rejects.toThrow();
  });
  it('deletes no recording by age until an administrator approves automatic deletion', async () => {
    const a = await w.as('admin'), s = (await a.get('admin/settings')).settings;
    await a.put('admin/settings', { ...s, retention: { ...s.retention, recordingDays: 30, deleteOldRecordings: false } });
    const key = `${w.orgId}/recordings/kept.mp3`; await w.rt.deps.storage.put(key, Buffer.from([8]), 'audio/mpeg');
    const old = await recording({ createdAt: new Date(w.now.getTime() - 400 * 86_400_000), deleteAfter: new Date(w.now.getTime() - 300 * 86_400_000) });
    await w.prisma.callRecording.update({ where: { id: old.id }, data: { storageKey: key } });
    await domain.runRetention(w.rt.deps);
    expect(await w.prisma.callRecording.findUnique({ where: { id: old.id } })).not.toBeNull();
    expect((await w.rt.deps.storage.get(key)).length).toBe(1);
  });
  it('starts new organizations with automatic recording deletion switched off', async () => {
    const fresh = await World.create('Storage Fresh');
    try { expect((await (await fresh.as('admin')).get('admin/settings')).settings.retention).toMatchObject({ deleteOldRecordings: false, recordingDays: 90 }); } finally { await fresh.close(); }
  });
});
