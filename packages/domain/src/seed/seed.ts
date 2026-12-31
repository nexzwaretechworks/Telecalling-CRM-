import { randomUUID } from 'node:crypto';
import type { CallOutcome, LeadStatus, Prisma, PrismaClient } from '@nexzware/database';
import { addDays, addMinutes, calcTotals, dateKey, zonedToUtc } from '@nexzware/shared';
import { hashPassword } from '../auth';
import { scoreLead } from '../leads';
import { createOrganization } from './base';

export const DEMO_PASSWORD = 'Nexzware@123';
const TZ = 'Asia/Kolkata', MIN = 60_000, DAY = 86_400_000;
const FIRST = ['Arjun', 'Divya', 'Suresh', 'Revathi', 'Manoj', 'Anitha', 'Ganesh', 'Keerthana', 'Ramesh', 'Swathi', 'Balaji', 'Nandhini', 'Praveen', 'Janaki', 'Dinesh', 'Aishwarya', 'Mohan', 'Sowmya', 'Harish', 'Vidya', 'Naveen', 'Pooja', 'Ashok', 'Gayathri', 'Rahul', 'Sneha', 'Vikram', 'Shalini', 'Imran', 'Fathima', 'Joseph', 'Mary', 'Senthil', 'Kavitha', 'Murugan', 'Selvi', 'Anand', 'Rekha', 'Sathish', 'Bhavani'];
const LAST = ['Kumar', 'Raman', 'Krishnan', 'Subramaniam', 'Iyer', 'Pillai', 'Reddy', 'Nair', 'Menon', 'Sharma', 'Murthy', 'Chandran', 'Natarajan', 'Selvam', 'Babu', 'Varma', 'Rao', 'Das', 'Khan', 'Thomas', 'Prakash', 'Mani', 'Sekar', 'Gopal'];
const TAMIL = ['அருண் குமார்', 'கவிதா செல்வம்', 'முருகன் ராஜா', 'தமிழ்செல்வி', 'செந்தில் நாதன்', 'பிரியா லட்சுமி'];
const CO_A = ['Bluewave', 'Sunrise', 'Vertex', 'Greenleaf', 'Silverline', 'Coral', 'Orbit', 'Maple', 'Lotus', 'Everest', 'Pioneer', 'Cascade', 'Horizon', 'Nimbus', 'Quartz', 'Zenith', 'Amber', 'Falcon', 'Harbor', 'Indigo'], CO_B = ['Traders', 'Textiles', 'Foods', 'Logistics', 'Clinics', 'Academy', 'Interiors', 'Exports', 'Motors', 'Realty', 'Organics', 'Retail', 'Engineering', 'Hospitality', 'Studios'];
const CITIES: [string, string][] = [['Chennai', 'Tamil Nadu'], ['Coimbatore', 'Tamil Nadu'], ['Madurai', 'Tamil Nadu'], ['Tiruchirappalli', 'Tamil Nadu'], ['Salem', 'Tamil Nadu'], ['Bengaluru', 'Karnataka'], ['Hyderabad', 'Telangana'], ['Kochi', 'Kerala'], ['Puducherry', 'Puducherry'], ['Mumbai', 'Maharashtra']];
const NOTES = ['Asked for a price list by email.', 'Wants to compare with the current vendor.', 'Interested, needs approval from the partner.', 'Asked about delivery time and support.', 'Budget is being finalised this month.', 'Wants a Tamil-language website.', 'Requested examples of earlier work.', 'Needs payment in two instalments.'];
const LOSS = ['Price too high', 'Chose a competitor', 'Project postponed', 'No budget', 'No response'];

/** Fictional demo data. Phone numbers start with +91 10, a range no Indian number uses (Delhi landlines are +91 11). */
export async function seedDatabase(prisma: PrismaClient, now: Date, opts: { publicKey?: string } = {}) {
  let s = 20261230;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)], int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const { org, roles } = await createOrganization(prisma, { name: 'Nexzware', slug: 'nexzware', website: 'https://nexzware.com/', phone: '+91 97910 70214', email: 'hello@nexzware.com', address: '32/20, Railway Colony 3rd Street, Aminjikarai, Chennai 600 029, India', publicKey: opts.publicKey ?? 'pk_demo_nexzware_website' });
  const organizationId = org.id, today = dateKey(now, TZ), at = (day: string, t: string) => zonedToUtc(day, t, TZ);
  const [services, sources, stages, shifts, criteria] = await Promise.all([prisma.service.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } }), prisma.leadSource.findMany({ where: { organizationId } }), prisma.pipelineStage.findMany({ where: { organizationId }, orderBy: { position: 'asc' } }), prisma.shift.findMany({ where: { organizationId }, orderBy: { startTime: 'asc' } }), prisma.qualityCriterion.findMany({ where: { organizationId }, orderBy: { position: 'asc' } })]);
  const web = services.find((x) => x.name === 'Premium Package') ?? services[0], others = services.filter((x) => x.id !== web.id), src = (k: string) => sources.find((x) => x.key === k)!.id;

  // ---- people
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const staff: [string, string, string, string[], string][] = [
    ['admin', 'Karthik Subramanian', 'SUPER_ADMIN', ['English', 'Tamil'], 'Administration'], ['manager', 'Lakshmi Narayanan', 'MANAGEMENT', ['English', 'Tamil'], 'Management'], ['vignesh', 'Vignesh Kumar', 'TEAM_LEADER', ['Tamil', 'English'], 'Telecalling'], ['deepa', 'Deepa Rajan', 'TEAM_LEADER', ['Tamil', 'English', 'Hindi'], 'Telecalling'],
    ['priya', 'Priya Sundar', 'TELECALLER', ['Tamil', 'English'], 'Telecalling'], ['karthika', 'Karthika Mohan', 'TELECALLER', ['Tamil', 'English'], 'Telecalling'], ['saravanan', 'Saravanan Pillai', 'TELECALLER', ['Tamil'], 'Telecalling'], ['meena', 'Meena Krishnan', 'TELECALLER', ['Tamil', 'Malayalam', 'English'], 'Telecalling'], ['rizwan', 'Rizwan Ahmed', 'TELECALLER', ['Hindi', 'English', 'Tamil'], 'Telecalling'],
    ['anjali', 'Anjali Nair', 'TELECALLER', ['Malayalam', 'English'], 'Telecalling'], ['prabhu', 'Prabhu Selvam', 'TELECALLER', ['Tamil', 'English'], 'Telecalling'], ['sindhu', 'Sindhu Reddy', 'TELECALLER', ['Telugu', 'English'], 'Telecalling'], ['gokul', 'Gokul Raj', 'TELECALLER', ['Tamil', 'Kannada'], 'Telecalling'], ['harini', 'Harini Bose', 'TELECALLER', ['Hindi', 'English'], 'Telecalling'],
    ['aravind', 'Aravind Menon', 'SALES_EXECUTIVE', ['English', 'Malayalam', 'Tamil'], 'Sales'], ['nithya', 'Nithya Balan', 'SALES_EXECUTIVE', ['Tamil', 'English'], 'Sales'], ['rohit', 'Rohit Verma', 'SALES_EXECUTIVE', ['Hindi', 'English'], 'Sales'], ['uma', 'Uma Shankar', 'QUALITY_ANALYST', ['Tamil', 'English'], 'Quality'], ['dinesh', 'Dinesh Kannan', 'CUSTOMER_SUPPORT', ['Tamil', 'English'], 'Support'],
  ];
  const users = staff.map(([login, name, role], i) => ({ id: randomUUID(), organizationId, roleId: roles[role], email: `${login}@demo.nexzware.local`, name, phone: `+9110001000${String(i + 1).padStart(2, '0')}`, passwordHash, createdAt: new Date(now.getTime() - 400 * DAY + i * 1000) }));
  await prisma.user.createMany({ data: users });
  const u = Object.fromEntries(staff.map(([login], i) => [login, users[i]])), byRole = (r: string) => users.filter((_, i) => staff[i][2] === r);
  const callers = byRole('TELECALLER'), sales = byRole('SALES_EXECUTIVE');
  await prisma.employee.createMany({ data: staff.map(([login, , role, languages, department], i) => ({ organizationId, userId: users[i].id, code: `EMP-${String(i + 1).padStart(5, '0')}`, department, managerId: role === 'TELECALLER' ? (i < 9 ? u.vignesh.id : u.deepa.id) : role === 'SUPER_ADMIN' ? null : u.manager.id, shiftId: shifts[i % 5 === 4 && login !== 'priya' ? 1 : 0].id, joiningDate: new Date(now.getTime() - int(100, 900) * DAY), languages, locations: [CITIES[i % CITIES.length][0]], serviceIds: login === 'priya' ? [web.id] : [services[i % services.length].id, services[(i + 3) % services.length].id], status: ['priya', 'karthika', 'saravanan', 'prabhu', 'vignesh', 'aravind', 'nithya'].includes(login) ? 'AVAILABLE' as const : login === 'meena' ? 'ON_BREAK' as const : login === 'rohit' ? 'IN_MEETING' as const : 'OFFLINE' as const, statusSince: new Date(now.getTime() - int(1, 90) * MIN) })) });
  const [ta, tb] = [randomUUID(), randomUUID()];
  await prisma.team.createMany({ data: [{ id: ta, organizationId, name: 'Chennai Champions', leaderId: u.vignesh.id }, { id: tb, organizationId, name: 'South Stars', leaderId: u.deepa.id }] });
  const teamOf = new Map<string, string>(callers.map((c, i) => [c.id, i < 5 ? ta : tb]));
  await prisma.teamMember.createMany({ data: callers.map((c) => ({ organizationId, userId: c.id, teamId: teamOf.get(c.id)! })) });
  await prisma.employeeTarget.createMany({ data: [...callers.flatMap((c) => [{ organizationId, userId: c.id, period: 'DAILY', calls: 80 }, { organizationId, userId: c.id, period: 'MONTHLY', conversions: 8, revenue: 400000 }]), ...sales.flatMap((c) => [{ organizationId, userId: c.id, period: 'DAILY', calls: 20 }, { organizationId, userId: c.id, period: 'MONTHLY', conversions: 6, revenue: 1000000 }])] });

  // ---- campaigns
  const cps = ([['Website revamp drive', 0, 'ACTIVE', -20, 25], ['Diwali e-commerce offer', 3, 'COMPLETED', -75, -40], ['Cloud migration outreach', 4, 'ACTIVE', -10, 40], ['AI automation webinar leads', 5, 'PAUSED', -30, 15], ['New year app launch', 1, 'SCHEDULED', 5, 60]] as const).map(([name, sv, status, a, b], i) => ({ id: randomUUID(), organizationId, name, description: `Outbound calls about ${services[sv].name.toLowerCase()}.`, serviceId: services[sv].id, teamId: i % 2 ? tb : ta, startDate: at(addDays(today, a), '00:00'), endDate: at(addDays(today, b), '00:00'), status, dailyCallTarget: 80, script: `Introduce Nexzware, confirm the need for ${services[sv].name.toLowerCase()}, ask about timeline and budget, then offer a demo.`, createdById: u.manager.id }));
  await prisma.campaign.createMany({ data: cps });
  await prisma.campaignMember.createMany({ data: cps.flatMap((c) => callers.filter((x) => teamOf.get(x.id) === c.teamId).map((x) => ({ organizationId, campaignId: c.id, userId: x.id }))) });

  // ---- leads
  const priya = u.priya.id, desk: [string, string, string, string][] = [['Arun Kumar', 'Atlas Digital', 'Tamil', '43210'], ['Kavya Ravi', 'Brightbridge Tech', 'Tamil', '43211'], ['Sanjay Raj', 'Innova Systems', 'English', '43212'], ['Meera Iyer', 'CloudPeak Solutions', 'Tamil', '43213'], ['Ajay Das', 'Vertex Media', 'English', '43214'], ['Nisha Rao', 'PixelCraft Studios', 'English', '43215'], ['Varun Prasad', 'Northlight Foods', 'Tamil', '43216'], ['Latha Mohan', 'Lotus Weaves', 'Tamil', '43217'], ['Farhan Ali', 'Crescent Exports', 'English', '43218'], ['Geetha Raman', 'Greenfield School', 'Tamil', '43219'], ['Vinod Paul', 'Harbor Logistics', 'English', '43220'], ['Selvi Anand', 'Anand Silks', 'Tamil', '43221']];
  const leads: (Prisma.LeadCreateManyInput & { id: string; createdAt: Date })[] = [];
  for (let i = 0; i < 500; i++) {
    const d = desk[i], deal = i >= 100 && i < 150, [city, state] = d ? CITIES[0] : pick(CITIES), service = d ? web : (() => { const x = pick(services); return x; })();
      let owner: string | null = d ? priya : deal ? callers[i % 10].id : i >= 460 ? null : callers[i % 10].id;
    const svc = !d && owner === priya && service.id === web.id ? pick(others) : service;
    const status: LeadStatus = d ? (i < 6 ? 'CONTACTED' : pick(['NEW', 'CONTACTED', 'INTERESTED'] as const)) : deal ? (i < 120 ? 'CONVERTED' : i < 126 ? 'CLOSED' : i % 2 ? 'INTERESTED' : 'QUALIFIED') : owner ? pick(['NEW', 'NEW', 'CONTACTED', 'CONTACTED', 'CONTACTED', 'INTERESTED', 'NOT_INTERESTED'] as const) : 'NEW';
    const dnc = !d && !deal && i % 41 === 0, bad = !d && !deal && i % 53 === 0;
    if (dnc && !owner) owner = null;
    const name = d ? d[0] : i % 60 === 7 ? TAMIL[Math.floor(i / 60) % TAMIL.length] : `${pick(FIRST)} ${pick(LAST)}`, company = d ? d[1] : rnd() < 0.85 ? `${pick(CO_A)} ${pick(CO_B)}` : null;
    const createdAt = d ? (i === 0 ? at(addDays(today, -2), '11:20') : new Date(now.getTime() - int(3, 20) * DAY)) : new Date(now.getTime() - (deal ? int(30, 330) : i % 25 === 0 ? 0 : int(1, 120)) * DAY - int(5, 600) * MIN);
    const cp = d || deal || !owner ? undefined : cps.find((c, k) => k !== 4 && c.serviceId === svc.id);
    const language = d ? d[2] : name.charCodeAt(0) > 0xb00 ? 'Tamil' : pick(['Tamil', 'Tamil', 'Tamil', 'English', 'English', 'Hindi', 'Telugu', 'Malayalam']);
    const sourceKey = d ? 'website' : pick(['website', 'website', 'campaign', 'campaign', 'google_ads', 'facebook', 'instagram', 'referral', 'whatsapp', 'excel', 'incoming_call', 'email', 'telegram', 'manual']);
    const budget = rnd() < 0.7 || d ? int(3, 50) * 10000 : null, priority = i === 3 || i === 7 || (!d && rnd() < 0.15) ? 'HIGH' as const : rnd() < 0.2 && !d ? 'LOW' as const : 'NORMAL' as const, email = rnd() < 0.8 || deal ? `${(name.charCodeAt(0) > 0xb00 ? 'customer' : name.toLowerCase().replace(/\s+/g, '.'))}${i}@example.com` : null;
    leads.push({
      id: randomUUID(), organizationId, code: `NXL-${String(i + 1).padStart(5, '0')}`, name, company, phone: d ? `+9110000${d[3]}` : `+9110002${String(i).padStart(5, '0')}`, email, city, state, address: deal ? `${int(1, 90)}, Demo Street, ${city}` : null, language, serviceId: svc.id, sourceId: src(sourceKey), campaignId: cp?.id, budget, priority,
      status: dnc || bad ? 'CLOSED' : status, closeReason: dnc ? 'Do not call' : bad ? 'Wrong number' : status === 'NOT_INTERESTED' ? pick(['Already has a vendor', 'No requirement now', 'Budget too low']) : undefined, assignedToId: owner, teamId: owner ? teamOf.get(owner) : null, consentStatus: dnc ? 'WITHDRAWN' : sourceKey === 'website' ? 'GRANTED' : 'UNKNOWN', doNotCall: dnc, phoneInvalid: bad, remarks: rnd() < 0.3 ? pick(NOTES) : null, createdById: u.vignesh.id, createdAt, score: scoreLead({ email, company, budget, priority, status, sourceKey }),
    });
  }
  await prisma.lead.createMany({ data: leads });
  await prisma.campaignLead.createMany({ data: leads.filter((l) => l.campaignId).map((l) => ({ organizationId, campaignId: l.campaignId!, leadId: l.id, status: l.status === 'NEW' ? 'PENDING' : 'IN_PROGRESS' })) });
  await prisma.suppressionEntry.createMany({ data: leads.filter((l) => l.doNotCall).map((l) => ({ organizationId, phone: l.phone, source: 'call-outcome', reason: 'Customer asked not to be called' })) });
  await prisma.consentRecord.createMany({ data: leads.filter((l) => l.consentStatus !== 'UNKNOWN').map((l) => ({ organizationId, leadId: l.id, phone: l.phone, status: l.consentStatus!, source: l.doNotCall ? 'call-outcome' : 'website', text: l.doNotCall ? 'Opted out on a call' : 'I agree to be contacted about my enquiry.' })) });
  const acts: Prisma.LeadActivityCreateManyInput[] = leads.map((l) => ({ organizationId, leadId: l.id, type: l.sourceId === src('website') ? 'ENQUIRY' : 'CREATED', title: l.sourceId === src('website') ? 'Website enquiry' : 'Lead created', body: null, occurredAt: l.createdAt }));
  const assigned: Prisma.LeadAssignmentCreateManyInput[] = leads.filter((l) => l.assignedToId).map((l) => ({ organizationId, leadId: l.id, toUserId: l.assignedToId, method: 'ROUND_ROBIN', byUserId: u.vignesh.id, createdAt: addMinutes(l.createdAt, 4) }));
  await prisma.leadAssignment.createMany({ data: assigned });

  // ---- calls: 42 for Priya today, 80 for others today, the rest spread over 45 days
  const calls: (Prisma.CallLogCreateManyInput & { id: string; startedAt: Date })[] = [], disp: Prisma.CallDispositionCreateManyInput[] = [], attempts = new Map<string, number>(), last = new Map<string, Date>();
  const dayStart = at(today, '00:00').getTime(), workStart = Math.min(at(today, '09:30').getTime(), Math.max(dayStart, now.getTime() - 3 * 3_600_000)), span = Math.max(5 * MIN, now.getTime() - 5 * MIN - workStart);
  const callable = new Map<string, typeof leads>(callers.map((c) => [c.id, leads.filter((l, i) => l.assignedToId === c.id && l.status !== 'NEW' && !(i < 12))]));
  for (let i = 0; i < 1000; i++) {
    const mine = i < 42, isToday = i < 122, user = mine ? u.priya : callers[isToday ? 1 + (i % 9) : i % 10], pool = callable.get(user.id)!, lead = pool[int(0, pool.length - 1)];
    let day = today; if (!isToday) { do { day = addDays(today, -int(1, 45)); } while (new Date(`${day}T00:00:00Z`).getUTCDay() === 0); }
    const startedAt = isToday ? new Date(workStart + (mine ? (i + rnd() * 0.5) / 42 : rnd()) * span) : new Date(at(day, '10:00').getTime() + int(0, 535) * MIN), inbound = rnd() < 0.15, ok = rnd() < 0.64, talk = ok ? int(25, 420) : 0, connectedAt = ok ? new Date(startedAt.getTime() + int(6, 20) * 1000) : null;
    const closed = lead.doNotCall ? 'DO_NOT_CALL' : lead.phoneInvalid ? 'WRONG_NUMBER' : null;
    const outcome: CallOutcome | null = ok ? (closed === 'DO_NOT_CALL' ? 'DO_NOT_CALL' : lead.status === 'NOT_INTERESTED' ? 'NOT_INTERESTED' : lead.status === 'INTERESTED' ? 'INTERESTED' : pick(['CALL_BACK', 'CALL_BACK', 'INTERESTED', 'QUOTATION_REQUESTED', 'DEMO_REQUESTED', 'LANGUAGE_ISSUE'] as const)) : inbound ? null : closed === 'WRONG_NUMBER' ? 'WRONG_NUMBER' : pick(['NO_ANSWER', 'NO_ANSWER', 'BUSY', 'SWITCHED_OFF'] as const);
    const id = randomUUID(), notes = ok ? pick(NOTES) : null;
    calls.push({ id, organizationId, leadId: lead.id, userId: user.id, campaignId: lead.campaignId, direction: inbound ? 'INBOUND' : 'OUTBOUND', provider: 'mock', providerCallId: `seed-${id}`, isSimulated: true, phone: lead.phone, state: 'ENDED', outcome, startedAt, ringingAt: startedAt, connectedAt, endedAt: new Date((connectedAt ?? startedAt).getTime() + (talk || 25) * 1000), talkSeconds: talk, missed: inbound && !ok, failureReason: ok ? null : 'no-answer' });
    if (outcome) disp.push({ organizationId, callId: id, leadId: lead.id, outcome, notes, reason: outcome === 'NOT_INTERESTED' ? 'No requirement now' : null, byUserId: user.id, createdAt: startedAt });
    acts.push({ organizationId, leadId: lead.id, type: 'CALL', title: ok ? `${inbound ? 'Incoming' : 'Outgoing'} call · ${String(Math.floor(talk / 60)).padStart(2, '0')}:${String(talk % 60).padStart(2, '0')}` : inbound ? 'Missed incoming call' : 'Call not connected', body: notes, actorId: user.id, occurredAt: startedAt });
    if (!inbound) attempts.set(lead.id, (attempts.get(lead.id) ?? 0) + 1);
    if (ok && (last.get(lead.id) ?? new Date(0)) < startedAt) last.set(lead.id, startedAt);
  }
  await prisma.callLog.createMany({ data: calls }); await prisma.callDisposition.createMany({ data: disp });
  const spoken = calls.filter((c) => c.connectedAt);
  await prisma.callRecording.createMany({ data: spoken.slice(0, 250).map((c) => ({ organizationId, callId: c.id, isSimulated: true, durationSec: c.talkSeconds!, deleteAfter: new Date(c.startedAt.getTime() + 90 * DAY) })) });
  await prisma.qualityReview.createMany({ data: spoken.filter((_, i) => i % 26 === 0).slice(0, 24).map((c, i) => { const scores = criteria.map((k) => ({ name: k.name, max: k.maxPoints, points: Math.max(1, k.maxPoints - int(0, Math.ceil(k.maxPoints / 3))) })); return { organizationId, callId: c.id, employeeId: c.userId!, reviewerId: u.uma.id, scores, total: scores.reduce((a, x) => a + x.points, 0), maxTotal: 100, comments: pick(['Clear greeting and good listening.', 'Explained the service well.', 'Polite, but the closing was rushed.']), improvements: pick(['Confirm the next step before ending.', 'Ask about the budget earlier.', 'Speak a little slower.']), coaching: i % 4 === 0 ? 'Objection handling practice with the team leader' : null, acknowledgedAt: i % 2 ? new Date(Math.min(now.getTime(), c.startedAt.getTime() + DAY + 3 * 3_600_000)) : null, createdAt: new Date(Math.min(now.getTime(), c.startedAt.getTime() + DAY)) }; }) });

  // ---- deals: 20 won, 6 lost, 24 open
  const key = (k: string) => stages.find((x) => x.key === k)!, openStages = ['NEW_LEAD', 'CONTACTED', 'INTERESTED', 'QUALIFIED', 'REQUIREMENT_ANALYSIS', 'DEMO_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION'];
  const custIds = Array.from({ length: 20 }, () => randomUUID());
  const deals = leads.slice(100, 150).map((l, i) => {
    const won = i < 20, lost = i >= 20 && i < 26, stage = key(won ? 'DEAL_WON' : lost ? 'DEAL_LOST' : openStages[(i - 26) % 8]), createdAt = addMinutes(l.createdAt, 60 * 24), closedAt = won && i < 8 ? new Date(now.getTime() - i * 3 * DAY - 2 * 3_600_000) : won || lost ? new Date(Math.min(now.getTime() - (i % 5) * DAY - 3_600_000, createdAt.getTime() + int(8, 40) * DAY)) : null, value = int(4, 45) * 11800, entered = closedAt ?? new Date(now.getTime() - int(0, 12) * DAY);
    return { id: randomUUID(), organizationId, code: `OPP-${String(i + 1).padStart(5, '0')}`, leadId: l.id, title: `${l.company ?? l.name} · ${services.find((x) => x.id === l.serviceId)!.name}`, serviceId: l.serviceId, value, finalValue: won ? value : null, stageId: stage.id, stageKey: stage.key, status: won ? 'WON' as const : lost ? 'LOST' as const : 'OPEN' as const, ownerId: sales[i % 3].id, teamId: l.teamId, priority: l.priority, probability: stage.probability, expectedCloseAt: closedAt ?? at(addDays(today, int(-2, 75)), '18:00'), stageEnteredAt: entered, lastActivityAt: closedAt ?? new Date(now.getTime() - int(0, 5) * DAY), lossReason: lost ? LOSS[i % 5] : null, competitor: lost && i % 2 ? 'Another agency' : null, closedAt, createdAt, customerId: won ? custIds[i] : null };
  });
  await prisma.customer.createMany({ data: leads.slice(100, 120).map((l, i) => ({ id: custIds[i], organizationId, code: `NXC-${String(i + 1).padStart(5, '0')}`, name: l.name, company: l.company, phone: l.phone, email: l.email, address: l.address, city: l.city, state: l.state, leadId: l.id, ownerId: deals[i].ownerId, createdAt: deals[i].closedAt! })) });
  await prisma.deal.createMany({ data: deals.map(({ stageKey: _s, ...d }) => d) });
  await prisma.dealStageHistory.createMany({ data: deals.flatMap((d) => {
    const lastOpen = d.status === 'OPEN' ? openStages.indexOf(d.stageKey) : d.status === 'WON' ? 7 : 3, path = [...openStages.slice(0, lastOpen + 1), ...(d.status === 'OPEN' ? [] : [d.stageKey])], total = d.stageEnteredAt.getTime() - d.createdAt.getTime();
    return path.map((k, i) => ({ organizationId, dealId: d.id, fromStageId: i ? key(path[i - 1]).id : null, toStageId: key(k).id, byUserId: d.ownerId, createdAt: new Date(d.createdAt.getTime() + (path.length > 1 ? (Math.max(0, total) * i) / (path.length - 1) : 0)), daysInStage: i ? Math.max(0, Math.round(total / DAY / path.length)) : 0 }));
  }) });
  for (let i = 0; i < 20; i++) { await prisma.lead.update({ where: { id: leads[100 + i].id }, data: { convertedAt: deals[i].closedAt } }); acts.push({ organizationId, leadId: leads[100 + i].id, type: 'CUSTOMER', title: `Became customer NXC-${String(i + 1).padStart(5, '0')}`, actorId: deals[i].ownerId, occurredAt: deals[i].closedAt! }); }

  // ---- quotations, invoices, payments, handovers
  const fy = (() => { const y = +today.slice(0, 4), a = +today.slice(5, 7) >= 4 ? y : y - 1; return `${String(a).slice(2)}-${String(a + 1).slice(2)}`; })();
  let qn = 0;
  for (const [i, d] of deals.entries()) {
    if (!(d.status === 'WON' || ['PROPOSAL_SENT', 'NEGOTIATION'].includes(d.stageKey) || (d.stageKey === 'DEMO_SCHEDULED' && i % 2))) continue;
    const won = d.status === 'WON', item = { description: services.find((x) => x.id === d.serviceId)!.name, quantity: 1, unitPrice: Math.round((d.value / 1.18) * 100) / 100, discountPct: 0, taxRate: 18 }, t = calcTotals([item]), id = randomUUID(), number = `NXQ/${fy}/${String(++qn).padStart(4, '0')}`, createdAt = new Date((d.closedAt ?? now).getTime() - 5 * DAY);
    const st = won ? 'ACCEPTED' as const : d.stageKey === 'DEMO_SCHEDULED' ? (i % 4 === 1 ? 'DRAFT' as const : 'PENDING_APPROVAL' as const) : 'SENT' as const;
    await prisma.quotation.create({ data: { id, organizationId, number, leadId: d.leadId, dealId: d.id, customerId: d.customerId, status: st, subtotal: t.subtotal, discount: t.discount, tax: t.tax, total: t.total, terms: '50% advance on confirmation and the balance on delivery.', expiresAt: new Date((d.closedAt ?? now).getTime() + 15 * DAY), createdById: d.ownerId, createdAt, approvedById: ['DRAFT', 'PENDING_APPROVAL'].includes(st) ? null : u.manager.id, items: { create: [{ ...item, organizationId, serviceId: d.serviceId, lineTotal: t.lineTotals[0], position: 0 }] } } });
    if (won) {
      const paid = i % 3 === 0 ? Number(t.total) : i % 3 === 1 ? Math.round(Number(t.total) / 2) : 0, draft = i >= 18;
      const inv = await prisma.invoice.create({ data: { organizationId, number: `NXI/${fy}/${String(i + 1).padStart(4, '0')}`, customerId: d.customerId!, dealId: d.id, quotationId: id, status: draft ? 'DRAFT' : paid === Number(t.total) ? 'PAID' : paid ? 'PARTIALLY_PAID' : 'ISSUED', lines: [{ description: item.description, quantity: '1', unitPrice: String(item.unitPrice), discountPct: '0', taxRate: '18', lineTotal: t.lineTotals[0] }], subtotal: t.subtotal, tax: t.tax, total: t.total, paid: draft ? 0 : paid, issuedAt: draft ? null : d.closedAt, dueAt: new Date(d.closedAt!.getTime() + 15 * DAY), createdAt: d.closedAt! } });
      if (paid && !draft) await prisma.payment.create({ data: { organizationId, invoiceId: inv.id, amount: paid, method: pick(['UPI', 'BANK_TRANSFER']), reference: `DEMO-${10000 + i}`, paidAt: new Date(Math.min(now.getTime(), d.closedAt!.getTime() + 2 * DAY)), confirmedById: u.manager.id } });
      await prisma.serviceHandover.create({ data: { organizationId, customerId: d.customerId!, dealId: d.id, scope: d.title, status: i % 3 ? 'IN_PROGRESS' : 'PENDING' } });
      await prisma.task.create({ data: { organizationId, title: `Onboard ${leads[100 + i].company ?? leads[100 + i].name}`, type: 'ONBOARDING', customerId: d.customerId, dealId: d.id, leadId: d.leadId, assigneeId: u.dinesh.id, status: i % 4 ? 'DONE' : 'OPEN', dueAt: new Date(d.closedAt!.getTime() + 2 * DAY) } });
    }
  }

  // ---- follow-ups (100): 6 on Priya's desk today, 24 for open deals, 60 finished, 10 upcoming
  type FU = Prisma.FollowUpCreateManyInput & { id: string; dueAt: Date }; const fus: FU[] = [], hist: Prisma.FollowUpHistoryCreateManyInput[] = [], cal: Prisma.CalendarEventCreateManyInput[] = [], rem: Prisma.ReminderCreateManyInput[] = [];
  const add = (l: (typeof leads)[number], userId: string, dueAt: Date, status: 'PENDING' | 'COMPLETED' | 'CANCELLED', notes: string, dealId?: string) => {
    const id: string = randomUUID(), createdAt = new Date(Math.min(dueAt.getTime() - DAY, now.getTime() - 30 * MIN));
    fus.push({ id, organizationId, code: `FUP-${String(fus.length + 1).padStart(5, '0')}`, leadId: l.id, dealId, assignedToId: userId, teamId: teamOf.get(userId) ?? l.teamId, dueAt, priority: l.priority, notes, reminderAt: addMinutes(dueAt, -15), status, completedAt: status === 'COMPLETED' ? addMinutes(dueAt, 3) : null, completionRemarks: status === 'COMPLETED' ? pick(NOTES) : null, createdById: userId, createdAt });
    hist.push({ organizationId, followUpId: id, action: 'CREATED', toStatus: 'PENDING', toDueAt: dueAt, actorId: userId, createdAt }); if (status !== 'PENDING') hist.push({ organizationId, followUpId: id, action: status, fromStatus: 'PENDING', toStatus: status, actorId: userId, createdAt: addMinutes(dueAt, 3) });
    cal.push({ organizationId, userId, title: `Call: ${l.name}`, type: 'FOLLOW_UP', startAt: dueAt, endAt: addMinutes(dueAt, 15), followUpId: id, status: status === 'PENDING' ? 'ACTIVE' : status === 'COMPLETED' ? 'DONE' : 'CANCELLED' });
    if (status === 'PENDING') for (const [kind, m] of [['PRE', -15], ['DUE', 0], ['OVERDUE', 10], ['ESCALATION', 30], ['ESCALATION_2', 120]] as const) if (kind !== 'PRE' || addMinutes(dueAt, m) > now) rem.push({ organizationId, followUpId: id, kind, version: 1, fireAt: addMinutes(dueAt, m) });
  };
  // 10:30 AM as in the design, or the next half hour when seeding later in the day.
  const slot = Math.ceil((now.getTime() + 20 * MIN) / (30 * MIN)) * 30 * MIN, first = Math.min(Math.max(at(today, '10:30').getTime(), slot), at(today, '22:30').getTime());
  const why = ['Discuss pricing for the new website.', 'Share portfolio links.', 'Confirm the requirement list.', 'Walk through the proposal outline.', 'Talk about hosting options.', 'Check the decision date.'];
  for (let i = 0; i < 6; i++) add(leads[i], priya, new Date(first + i * 15 * MIN), 'PENDING', why[i]);
  deals.filter((d) => d.status === 'OPEN').forEach((d, i) => add(leads.find((l) => l.id === d.leadId)!, d.ownerId, at(addDays(today, 1 + (i % 9)), `${String(10 + (i % 8)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`), 'PENDING', 'Next step on the opportunity', d.id));
  const active = leads.filter((l, i) => i >= 150 && l.assignedToId && ['CONTACTED', 'INTERESTED'].includes(l.status!) && !l.doNotCall && !l.phoneInvalid);
  for (let i = 0; i < 60; i++) add(active[i], active[i].assignedToId!, at(addDays(today, -1 - (i % 20)), `${10 + (i % 8)}:15`), i % 12 === 0 ? 'CANCELLED' : 'COMPLETED', pick(NOTES));
  for (let i = 60; i < 70; i++) add(active[i], active[i].assignedToId!, at(addDays(today, 1 + (i % 5)), `${10 + (i % 8)}:45`), 'PENDING', pick(NOTES));
  await prisma.followUp.createMany({ data: fus }); await prisma.followUpHistory.createMany({ data: hist }); await prisma.calendarEvent.createMany({ data: cal }); await prisma.reminder.createMany({ data: rem });
  for (const f of fus.filter((x) => x.status === 'PENDING')) await prisma.lead.update({ where: { id: f.leadId }, data: { nextFollowUpAt: f.dueAt } });
  for (const l of leads) if (attempts.has(l.id) || last.has(l.id)) await prisma.lead.update({ where: { id: l.id }, data: { callAttempts: Math.min(4, attempts.get(l.id) ?? 0), lastContactedAt: last.get(l.id) } });
  const y430 = at(addDays(today, -1), '16:30');
  await prisma.lead.update({ where: { id: leads[0].id }, data: { lastContactedAt: y430 } });
  acts.push({ organizationId, leadId: leads[0].id, type: 'OUTCOME', title: 'Callback requested', body: 'Asked about an e-commerce website.', actorId: priya, occurredAt: y430 });
  for (let i = 1; i < 6; i++) acts.push({ organizationId, leadId: leads[i].id, type: 'OUTCOME', title: 'Callback requested', body: why[i], actorId: priya, occurredAt: new Date(y430.getTime() - i * 40 * MIN) });
  await prisma.leadActivity.createMany({ data: acts });

  // ---- meetings, tickets, messages, attendance, history
  const demos = deals.filter((d) => d.stageKey === 'DEMO_SCHEDULED');
  for (const [i, d] of demos.entries()) { const startAt = at(addDays(today, i + 1), '15:00'), m = await prisma.meeting.create({ data: { organizationId, title: `Demo: ${d.title.split(' · ')[0]}`, leadId: d.leadId, dealId: d.id, ownerId: d.ownerId, startAt, endAt: addMinutes(startAt, 45), type: 'DEMO', location: 'Online' } }); await prisma.calendarEvent.create({ data: { organizationId, userId: d.ownerId, title: m.title, type: 'MEETING', startAt, endAt: m.endAt, meetingId: m.id } }); }
  const subjects: [string, string][] = [['Contact form is not sending email', 'TECHNICAL'], ['Update the banner image', 'CHANGE_REQUEST'], ['Invoice copy needed', 'BILLING'], ['Website is slow in the evening', 'TECHNICAL'], ['Add a new product category', 'CHANGE_REQUEST'], ['Delay in project delivery', 'COMPLAINT'], ['Password reset for admin panel', 'TECHNICAL'], ['Training for new staff', 'GENERAL']];
  await prisma.supportTicket.createMany({ data: subjects.map(([subject, category], i) => ({ organizationId, code: `TKT-${String(i + 1).padStart(5, '0')}`, customerId: custIds[i], leadId: leads[100 + i].id, subject, description: `${subject}. Please check and update us.`, category, priority: i === 5 ? 'HIGH' as const : 'NORMAL' as const, status: (['OPEN', 'IN_PROGRESS', 'RESOLVED', 'OPEN', 'WAITING', 'IN_PROGRESS', 'CLOSED', 'OPEN'] as const)[i], assigneeId: u.dinesh.id, createdById: u.dinesh.id, resolution: i === 2 || i === 6 ? 'Handled and confirmed with the customer.' : null, resolvedAt: i === 2 || i === 6 ? now : null, createdAt: new Date(now.getTime() - i * DAY - 3_600_000) })) });
  await prisma.communicationLog.createMany({ data: active.slice(0, 18).map((l, i) => { const ch = (['WHATSAPP', 'TELEGRAM'] as const)[i % 2]; return { organizationId, leadId: l.id, channel: ch, toAddress: l.phone, subject: null, body: `Hello ${l.name}, thank you for your time today. We will call you as agreed.`, status: 'SENT' as const, provider: 'sandbox', isSandbox: true, attempts: 1, sentById: l.assignedToId, sentAt: new Date(now.getTime() - i * 7 * 3_600_000), createdAt: new Date(now.getTime() - i * 7 * 3_600_000) }; }) });
  const att: Prisma.AttendanceCreateManyInput[] = [], brk: Prisma.BreakCreateManyInput[] = [];
  for (let d = 0; d <= 14; d++) {
    const day = addDays(today, -d); if (new Date(`${day}T00:00:00Z`).getUTCDay() === 0 && d) continue;
    for (const [i, x] of users.entries()) {
      if (i < 2 || rnd() < 0.06) continue; const inAt = at(day, `09:${String(int(15, 58)).padStart(2, '0')}`); if (d === 0 && inAt >= now) continue;
      const id = randomUUID(), late = Math.round((inAt.getTime() - at(day, '09:30').getTime()) / MIN);
      att.push({ id, organizationId, userId: x.id, date: new Date(`${day}T00:00:00Z`), clockIn: inAt, clockOut: d ? at(day, `18:${int(20, 59)}`) : null, lateMinutes: late > 10 ? late : 0 }); if (d) brk.push({ organizationId, attendanceId: id, startAt: at(day, '13:00'), endAt: at(day, `13:${int(30, 50)}`) });
    }
  }
  await prisma.attendance.createMany({ data: att }); await prisma.break.createMany({ data: brk });
  await prisma.notification.createMany({ data: [{ organizationId, userId: priya, type: 'LEAD_ASSIGNED', title: 'New lead: Selvi Anand', body: 'Anand Silks', link: `/leads/${leads[11].id}`, createdAt: addMinutes(now, -40) }, { organizationId, userId: priya, type: 'QUALITY_REVIEW', title: 'Your latest quality score is ready', body: 'Open Quality to read the feedback', link: '/quality', createdAt: addMinutes(now, -90) }] });
  await prisma.auditLog.create({ data: { organizationId, action: 'demo.seeded', entity: 'Organization', entityId: organizationId } });
  await prisma.counter.createMany({ data: [['lead', 500], ['followUp', fus.length], ['deal', 50], ['customer', 20], ['ticket', 8], ['employee', users.length], [`NXQ/${fy}`, qn], [`NXI/${fy}`, 20]].map(([k, value]) => ({ organizationId, key: String(k), value: Number(value) })) });
  return { users: users.length, leads: leads.length, campaigns: cps.length, calls: calls.length, followUps: fus.length, deals: deals.length, customers: 20, quotations: qn, invoices: 20 };
}
