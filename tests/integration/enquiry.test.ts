import ExcelJS from 'exceljs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { zonedToUtc } from '@nexzware/shared';
import { domain, World } from './harness';

/** The course enquiry workflows: students, quick entry, notepad, completion, admissions, reminders, imports and reports. */
let w: World;
beforeAll(async () => { w = await World.create(); });
afterAll(async () => { await w.close(); });
const iso = (day: string, time: string) => zonedToUtc(day, time).toISOString();
let n = 0;
const phone = () => `+91 10777 ${String(++n).padStart(5, '0')}`;
const course = async (name: string) => { const a = await w.as('admin'); return (await a.post('services', { name, unitPrice: 45000, taxRate: 0, batches: ['WEEKEND'] })) as { id: string }; };

describe('quick enquiry and students', () => {
  it('saves with only a name and mobile number, and numbers it ENQ-000001 style', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Quick Student', phone: phone() });
    expect(l.code).toMatch(/^ENQ-\d{6}$/);
    expect(l.status).toBe('NEW'); expect(l.interestLevel).toBe('WARM'); expect(l.studentId).toBeTruthy();
    expect(l.assignedToId).toBe(w.users.caller);
  });
  it('masks the student’s WhatsApp number whenever it masks the mobile', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Masked Student', phone: phone(), whatsapp: phone() });
    const d = await c.get(`leads/${l.id}`) as { phone: string; student: { phone: string; whatsapp: string } };
    expect(d.student.whatsapp.includes('X')).toBe(d.phone.includes('X'));
    expect(d.student.phone).toBe(d.phone);
  });
  it('schedules the first follow-up with the enquiry, with reminders', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'With Follow-up', phone: phone(), followUpAt: iso('2027-03-02', '11:00'), interestLevel: 'HOT', learningMode: 'HYBRID', preferredBatch: 'WEEKEND', quotedFee: 40000 });
    const fu = await w.prisma.followUp.findFirstOrThrow({ where: { leadId: l.id } });
    expect(fu.priority).toBe('HIGH'); expect(fu.dueAt.toISOString()).toBe(iso('2027-03-02', '11:00'));
    expect(await w.prisma.reminder.count({ where: { followUpId: fu.id, status: 'SCHEDULED' } })).toBeGreaterThanOrEqual(5);
    expect(Number(l.quotedFee)).toBe(40000);
  });
  it('shows the existing student instead of overwriting, and adds a second course only when asked', async () => {
    const a = await w.as('admin'), p = phone(), py = await course('Test Python FS'), java = await course('Test Java FS');
    const first = await a.post('leads', { name: 'Kavya', phone: p, serviceId: py.id, email: 'kavya@example.com' });
    const dup = (await a.post('leads', { name: 'Kavya R', phone: p, serviceId: java.id }, 409)).error.details.duplicate;
    expect(dup.student.code).toMatch(/^STU-/); expect(dup.enquiries).toHaveLength(1); expect(dup.enquiries[0].course).toBe('Test Python FS');
    const second = await a.post('leads', { name: 'Kavya', phone: p, serviceId: java.id, studentId: dup.student.id });
    expect(second.studentId).toBe(first.studentId);
    // The same course twice is refused even when the person confirms the student.
    await a.post('leads', { name: 'Kavya', phone: p, serviceId: py.id, studentId: dup.student.id }, 409);
    const profile = await a.get(`students/${first.studentId}`);
    expect(profile.enquiries).toHaveLength(2); expect(profile.student.email).toBe('kavya@example.com');
    // Nothing was overwritten: the first enquiry keeps its name.
    expect((await a.get(`leads/${first.id}`)).name).toBe('Kavya');
  });
  it('needs a reason to close, and closing stops the reminders', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Closing', phone: phone(), followUpAt: iso('2027-03-03', '11:00') });
    await c.patch(`leads/${l.id}`, { status: 'NOT_INTERESTED', version: l.version }, 422);
    await c.patch(`leads/${l.id}`, { status: 'NOT_INTERESTED', reason: 'Joined another institute', version: l.version });
    expect(await w.prisma.followUp.count({ where: { leadId: l.id, status: { in: ['PENDING', 'OVERDUE'] } } })).toBe(0);
    expect(await w.prisma.reminder.count({ where: { followUp: { leadId: l.id }, status: 'SCHEDULED' } })).toBe(0);
  });
  it('blocks follow-ups for a student who asked not to be contacted', async () => {
    const a = await w.as('admin'), l = await a.post('leads', { name: 'No Contact', phone: phone(), assignedToId: w.users.caller, followUpAt: iso('2027-03-03', '12:00') });
    await a.patch(`students/${l.studentId}`, { doNotContact: true, reason: 'Asked on the phone' });
    expect(await w.prisma.followUp.count({ where: { leadId: l.id, status: 'PENDING' } })).toBe(0);
    await (await w.as('caller')).post('follow-ups', { leadId: l.id, dueAt: iso('2027-03-04', '11:00'), type: 'WHATSAPP' }, 409);
  });
  it('keeps students of other teams private', async () => {
    const l = await (await w.as('admin')).post('leads', { name: 'Hidden', phone: phone(), assignedToId: w.users.sales });
    await (await w.as('caller')).get(`students/${l.studentId}`, 404);
  });
});

describe('follow-up completion', () => {
  it('saves outcome, interest, status and the next follow-up together', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Complete Me', phone: phone(), followUpAt: iso('2027-03-01', '12:00') });
    const fu = await w.prisma.followUp.findFirstOrThrow({ where: { leadId: l.id } });
    const r = await c.post(`follow-ups/${fu.id}/complete`, { outcome: 'DEMO_REQUESTED', remarks: 'Wants Saturday demo', interestLevel: 'HOT', status: 'DEMO_SCHEDULED', next: { dueAt: iso('2027-03-06', '10:00'), type: 'DEMO_CLASS' } });
    expect(r.status).toBe('COMPLETED'); expect(r.completionRemarks).toBe('Demo requested: Wants Saturday demo'); expect(r.next.type).toBe('DEMO_CLASS');
    const after = await c.get(`leads/${l.id}`);
    expect(after).toMatchObject({ status: 'DEMO_SCHEDULED', interestLevel: 'HOT' }); expect(after.nextFollowUpAt).toBe(iso('2027-03-06', '10:00'));
  });
  it('rolls everything back when one part is wrong', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Rollback', phone: phone(), followUpAt: iso('2027-03-01', '13:00') });
    const fu = await w.prisma.followUp.findFirstOrThrow({ where: { leadId: l.id } });
    await c.post(`follow-ups/${fu.id}/complete`, { interestLevel: 'COLD', status: 'CONTACTED', next: { dueAt: iso('2027-02-01', '10:00') } }, 422);
    expect((await w.prisma.followUp.findUniqueOrThrow({ where: { id: fu.id } })).status).toBe('PENDING');
    expect((await c.get(`leads/${l.id}`)).interestLevel).toBe('WARM');
  });
});

describe('reminder timeline', () => {
  it('reminds 15 minutes before, at the time, overdue, again and then escalates', async () => {
    const s = await (await w.as('admin')).get('admin/settings');
    await (await w.as('admin')).put('admin/settings', { ...s.settings, followUp: { reminderMinutes: 15, graceMinutes: 15, repeatMinutes: 30, escalationMinutes: 60, secondEscalationMinutes: 0 } });
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Timeline', phone: phone(), followUpAt: iso('2027-03-01', '16:00') });
    const fu = await w.prisma.followUp.findFirstOrThrow({ where: { leadId: l.id } });
    const plan = await w.prisma.reminder.findMany({ where: { followUpId: fu.id, status: 'SCHEDULED' }, orderBy: { fireAt: 'asc' } });
    expect(plan.map((r) => [r.kind, r.fireAt.toISOString()])).toEqual([['PRE', iso('2027-03-01', '15:45')], ['DUE', iso('2027-03-01', '16:00')], ['OVERDUE', iso('2027-03-01', '16:15')], ['REPEAT', iso('2027-03-01', '16:30')], ['ESCALATION', iso('2027-03-01', '17:00')]]);
    w.at('2027-03-01', '16:31'); await w.reminders();
    const mine = await w.prisma.notification.findMany({ where: { userId: w.users.caller, data: { path: ['followUpId'], equals: fu.id } } });
    expect(mine.map((x) => x.title)).toEqual(expect.arrayContaining([expect.stringMatching(/^Still pending: Timeline/)]));
    expect(await w.prisma.notification.count({ where: { userId: w.users.leader, type: 'FOLLOW_UP_ESCALATION', data: { path: ['followUpId'], equals: fu.id } } })).toBe(0);
    w.at('2027-03-01', '17:01'); await w.reminders();
    expect(await w.prisma.notification.count({ where: { userId: w.users.leader, type: 'FOLLOW_UP_ESCALATION', data: { path: ['followUpId'], equals: fu.id } } })).toBe(1);
    // Running the sweep again sends nothing twice.
    await w.reminders();
    expect(await w.prisma.notification.count({ where: { userId: w.users.leader, type: 'FOLLOW_UP_ESCALATION', data: { path: ['followUpId'], equals: fu.id } } })).toBe(1);
    w.at('2027-03-01', '10:00');
  });
  it('keeps student details off lock screens unless the person opts in', () => {
    expect(domain.push.privateText('Overdue: Priya, ABC College')).toEqual({ title: 'Overdue', body: 'Open Telecalling CRM to see the details.' });
    expect(domain.push.privateText('Website enquiry from Priya').title).toBe('New notification');
  });
});

describe('admissions', () => {
  it('converts once, stops reminders and works out the balance', async () => {
    const a = await w.as('admin'), py = await course('Test Admission Course'), l = await a.post('leads', { name: 'Joining', phone: phone(), serviceId: py.id, assignedToId: w.users.caller, followUpAt: iso('2027-03-02', '11:00') });
    const adm = await a.post('admissions', { leadId: l.id, admissionDate: '2027-03-01', batch: 'Weekend', courseFee: 45000, agreedFee: 40000, amountPaid: 10000 });
    expect(adm.code).toMatch(/^ADM-/); expect(adm.paymentStatus).toBe('PARTIALLY_PAID'); expect(adm.balance).toBe(30000); expect(adm.counsellorId).toBe(w.users.caller);
    expect((await a.get(`leads/${l.id}`)).status).toBe('CONVERTED');
    expect(await w.prisma.reminder.count({ where: { followUp: { leadId: l.id }, status: 'SCHEDULED' } })).toBe(0);
    await a.post('admissions', { leadId: l.id, admissionDate: '2027-03-01', courseFee: 45000, agreedFee: 40000 }, 409);
    await a.post('admissions', { leadId: l.id, admissionDate: '2027-03-01', courseFee: 45000, agreedFee: 40000, amountPaid: 50000 }, 422);
    const paid = await a.patch(`admissions/${adm.id}`, { amountPaid: 40000, version: adm.version });
    expect(paid).toMatchObject({ paymentStatus: 'PAID', balance: 0 });
    // The master course fee is not changed by the agreed fee.
    expect(Number((await w.prisma.service.findUniqueOrThrow({ where: { id: py.id } })).unitPrice)).toBe(45000);
    const pdf = await w.http().get(`/api/v1/admissions/${adm.id}/pdf`).set('Cookie', `nx_session=${a.token}`);
    expect(pdf.status).toBe(200); expect(pdf.headers['content-type']).toContain('application/pdf');
  });
  it('counts conversion as converted / all enquiries in the cohort, and 0 with none', async () => {
    const a = await w.as('admin');
    const r = await a.get('reports/course-wise?range=today');
    const row = r.rows.find((x: { course: string }) => x.course === 'Test Admission Course');
    expect(row).toMatchObject({ enquiries: 1, converted: 1, rate: 100 });
    const empty = await a.get('reports/daily-enquiries?range=custom&from=2020-01-01&to=2020-01-02');
    expect(empty.rows.every((x: { rate: number }) => x.rate === 0)).toBe(true);
  });
});

describe('notepad', () => {
  it('keeps standalone notes private, versions edits and refuses stale saves', async () => {
    const c = await w.as('caller'), note = await c.post('notes', { title: 'Call list', body: '- [ ] Ring Priya\n- **Fees** asked' });
    expect(note.isPrivate).toBe(true);
    await (await w.as('caller2')).get(`notes/${note.id}`, 404);
    await (await w.as('admin')).get(`notes/${note.id}`, 404);
    const v2 = await c.patch(`notes/${note.id}`, { title: 'Call list', body: '- [x] Ring Priya', version: note.version });
    await c.patch(`notes/${note.id}`, { title: 'Old tab', body: 'stale', version: note.version }, 409);
    expect((await c.get(`notes/${note.id}/revisions`))).toHaveLength(1);
    w.at('2027-03-01', '10:30');
    await c.patch(`notes/${note.id}`, { title: 'Call list', body: 'third', version: v2.version });
    const revs = await c.get(`notes/${note.id}/revisions`);
    expect(revs).toHaveLength(2);
    const back = await c.post(`notes/${note.id}/restore`, { revisionId: revs[revs.length - 1].id });
    expect(back.body).toContain('Ring Priya');
    expect((await c.get('notes?search=priya')).items.map((x: { id: string }) => x.id)).toContain(note.id);
    w.at('2027-03-01', '10:00');
  });
  it('turns a note into an enquiry and links it', async () => {
    const c = await w.as('caller'), note = await c.post('notes', { title: 'Walk-in', body: 'Asked about AWS' });
    const r = await c.post(`notes/${note.id}/enquiry`, { name: 'Walk In Student', phone: phone() });
    expect(r.lead.code).toMatch(/^ENQ-/);
    const linked = await c.get(`notes/${note.id}`);
    expect(linked.lead.id).toBe(r.lead.id);
    expect((await c.get(`students/${r.lead.studentId}`)).notes.map((x: { id: string }) => x.id)).toContain(note.id);
  });
});

describe('documents', () => {
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  it('stores categories and versions, and checks the real file type', async () => {
    const c = await w.as('caller'), l = await c.post('leads', { name: 'Docs', phone: phone() });
    const up = (path: string, data: Buffer, name: string, category?: string) => { const r = w.http().post(`/api/v1/${path}`).set('Cookie', `nx_session=${c.token}`).set('X-CSRF-Token', c.csrf); if (category) r.field('category', category); return r.attach('file', data, name); };
    const first = await up(`leads/${l.id}/attachments`, PDF, 'resume.pdf', 'RESUME');
    expect(first.status).toBe(201); expect(first.body).toMatchObject({ category: 'RESUME', version: 1 });
    expect((await up(`leads/${l.id}/attachments`, Buffer.from('MZ fake'), 'virus.pdf')).status).toBe(422);
    const second = await up(`attachments/${first.body.id}/replace`, PDF, 'resume-v2.pdf');
    expect(second.body.version).toBe(2);
    const list = await c.get(`leads/${l.id}/attachments`);
    expect(list.map((x: { name: string }) => x.name)).toEqual(['resume-v2.pdf']);
    expect((await c.get(`attachments/${second.body.id}/versions`)).map((x: { version: number }) => x.version)).toEqual([2, 1]);
    await c.patch(`attachments/${second.body.id}`, { name: 'Priya resume.pdf', category: 'CERTIFICATE' });
    const view = await w.http().get(`/api/v1/attachments/${second.body.id}?inline=1`).set('Cookie', `nx_session=${c.token}`);
    expect(view.headers['content-disposition']).toMatch(/^inline/);
    await (await w.as('sales')).get(`attachments/${second.body.id}`, 404);
  });
});

describe('import', () => {
  it('reads the template columns and schedules imported follow-ups', async () => {
    const a = await w.as('admin'), wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Enquiries');
    // The current template, plus three columns from the older course template: files made with it still import.
    ws.addRow([...domain.imports.TEMPLATE_HEAD, 'Qualification', 'Learning Mode', 'Batch']);
    ws.addRow(['Imported One', '+91 10888 00001', '+91 10888 00001', 'one@example.com', 'Acme Traders', 'Chennai', '600001', 'Pricing Enquiry', 'Test Python FS', '42,000', '50000', 'Instagram', 'Hot', 'Interested', 'caller', 'VIP, repeat', '05/03/2027', '11:30 AM', 'Call after lunch', 'B.E', 'Online', 'Weekend']);
    ws.addRow(['Imported Two', '+91 10888 00002', '', '', '', '', '', '', '', '', '', '', 'Cold', '', '', '', '31/02/2027', '', '', '', '', '']);
    ws.addRow(['Imported Three', '+91 10888 00003', '', '', '', '', '', 'Not a type', 'Solar panel cleaning', '', '', '', '', '', '', '', '', '', '', '', '', '']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const pre = await w.http().post('/api/v1/leads/import').set('Cookie', `nx_session=${a.token}`).set('X-CSRF-Token', a.csrf).attach('file', buf, 'enquiries.xlsx');
    expect(pre.body, JSON.stringify(pre.body.rows)).toMatchObject({ valid: 2, invalid: 1 });
    const res = await a.post(`leads/import/${pre.body.id}/commit`, {});
    expect(res).toMatchObject({ created: 2, followUps: 1 });
    // A product that is not in the catalogue is kept as typed; an unknown enquiry type is left empty rather than guessed.
    expect(await w.prisma.lead.findFirstOrThrow({ where: { phone: '+911088800003' } })).toMatchObject({ serviceId: null, customProduct: 'Solar panel cleaning', enquiryType: null });
    const l = await w.prisma.lead.findFirstOrThrow({ where: { phone: '+911088800001' }, include: { student: true, followUps: true } });
    expect(l).toMatchObject({ interestLevel: 'HOT', status: 'INTERESTED', learningMode: 'ONLINE', preferredBatch: 'WEEKEND', assignedToId: w.users.caller, company: 'Acme Traders', pincode: '600001', enquiryType: 'PRICING', tags: ['vip', 'repeat'] });
    expect(Number(l.budget)).toBe(50000);
    expect(Number(l.quotedFee)).toBe(42000); expect(l.student?.qualification).toBe('B.E');
    expect(l.followUps[0]!.dueAt.toISOString()).toBe(iso('2027-03-05', '11:30'));
    const old = await w.http().post('/api/v1/leads/import').set('Cookie', `nx_session=${a.token}`).set('X-CSRF-Token', a.csrf).attach('file', Buffer.from('xx'), 'old.xls');
    expect(old.status).toBe(422); expect(old.body.error.message).toContain('.xlsx');
  });
});

describe('sign-in', () => {
  it('signs in with the employee ID, and an admin reset link works once', async () => {
    const hash = await domain.auth.hashPassword('Old-password-1');
    await w.prisma.user.update({ where: { id: w.users.caller2 }, data: { passwordHash: hash } });
    const code = (await w.prisma.employee.findFirstOrThrow({ where: { userId: w.users.caller2 } })).code;
    const login = (email: string, password: string) => w.http().post('/api/v1/auth/login').send({ email, password });
    expect((await login(code, 'Old-password-1')).status).toBe(201);
    const persistent = await w.http().post('/api/v1/auth/login').send({ email: code, password: 'Old-password-1', remember: true });
    expect(String(persistent.headers['set-cookie'])).toContain('Expires=');
    expect(String((await login(code, 'Old-password-1')).headers['set-cookie'])).not.toContain('Expires=');
    await (await w.as('caller')).post(`auth/reset-links/${w.users.caller2}`, {}, 403);
    const { url } = await (await w.as('admin')).post(`auth/reset-links/${w.users.caller2}`);
    const token = new URL(url).searchParams.get('token')!;
    expect((await w.http().get(`/api/v1/auth/reset-password/${token}`)).body.name).toBe('caller2');
    expect((await w.http().post('/api/v1/auth/reset-password').send({ token, password: 'New-password-22' })).status).toBe(201);
    expect((await w.http().post('/api/v1/auth/reset-password').send({ token, password: 'Another-pass-33' })).status).toBe(410);
    expect((await login(code, 'Old-password-1')).status).toBe(401);
    expect((await login(code, 'New-password-22')).status).toBe(201);
  });
  it('tells administrators about a forgotten password without revealing accounts', async () => {
    const r = await w.http().post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(r.status).toBe(201);
    const email = (await w.prisma.user.findUniqueOrThrow({ where: { id: w.users.caller } })).email;
    await w.http().post('/api/v1/auth/forgot-password').send({ email });
    expect(await w.prisma.notification.count({ where: { userId: w.users.admin, type: 'PASSWORD_RESET_REQUEST' } })).toBe(1);
  });
});

describe('dashboard', () => {
  it('counts from live data', async () => {
    const d = await (await w.as('admin')).get('home');
    expect(d.cards.total).toBe(await w.prisma.lead.count({ where: { organizationId: w.orgId, archivedAt: null, mergedIntoId: null } }));
    expect(d.cards.admissions).toBe(1);
    expect(d.monthlyAdmissions).toHaveLength(6);
    expect(d.conversion.rate).toBeGreaterThan(0);
  });
});

describe('administration', () => {
  it('hands an employee’s open enquiries and follow-ups to a colleague, keeping converted ones', async () => {
    const a = await w.as('admin');
    const open = await a.post('leads', { name: 'Hand Over', phone: phone(), assignedToId: w.users.caller, followUpAt: iso('2027-04-01', '11:00') });
    const done = await a.post('leads', { name: 'Already Joined', phone: phone(), assignedToId: w.users.caller });
    await w.prisma.lead.update({ where: { id: done.id }, data: { status: 'CONVERTED' } });
    await (await w.as('caller')).post(`employees/${w.users.caller}/hand-over`, { userId: w.users.sales }, 403);
    await a.post(`employees/${w.users.caller}/hand-over`, { userId: w.users.caller }, 422);
    const r = await a.post(`employees/${w.users.caller}/hand-over`, { userId: w.users.sales });
    expect(r.enquiries).toBeGreaterThanOrEqual(1);
    expect((await w.prisma.lead.findUniqueOrThrow({ where: { id: open.id } })).assignedToId).toBe(w.users.sales);
    expect((await w.prisma.lead.findUniqueOrThrow({ where: { id: done.id } })).assignedToId).toBe(w.users.caller);
    expect((await w.prisma.followUp.findFirstOrThrow({ where: { leadId: open.id } })).assignedToId).toBe(w.users.sales);
    expect(await w.prisma.followUp.count({ where: { assignedToId: w.users.caller, status: { in: ['PENDING', 'OVERDUE'] } } })).toBe(0);
    expect(await w.prisma.leadAssignment.count({ where: { leadId: open.id, method: 'HANDOVER' } })).toBe(1);
  });
  it('adds and renames enquiry sources, refusing duplicates', async () => {
    const a = await w.as('admin'), s = await a.post('sources', { name: 'College Seminar' });
    expect(s.key).toBe('college_seminar');
    await a.post('sources', { name: 'college seminar' }, 422);
    expect((await a.patch(`sources/${s.id}`, { name: 'Campus Seminar' })).key).toBe('college_seminar');
    await (await w.as('caller')).post('sources', { name: 'Mine' }, 403);
  });
});
