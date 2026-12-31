import {
  ASSIGN_METHODS, CAMPAIGN_STATUSES, CHANNELS, FOLLOW_UP_STATUSES, FOLLOW_UP_TYPES, LEAD_STATUSES, OUTCOMES, OUTCOME_RULES,
  MODULE_KEYS, PIPELINE_STAGES, INTEREST_LEVELS, LEARNING_MODES, BATCHES, DOC_CATEGORIES, PAYMENT_STATUSES, CALL_OUTCOMES, PRIORITIES, ROLE_KEYS, TICKET_CATEGORIES, TICKET_STATUSES, normalizePhone, type StageKey,
  CUSTOM_FIELD_TYPES, CONTACT_METHODS, CALL_TIMES,
} from '@nexzware/shared';
import { z } from 'zod';

export { z };

// In the browser the Content Security Policy forbids eval. Left alone, zod probes for it with new Function() while it
// builds the schemas below, and Firefox reports each probe as a policy violation. This must run before any schema is
// created, so it lives here and not in the app. Servers keep the faster compiled checks.
if ('window' in globalThis) z.config({ jitless: true });

// ---- primitives -----------------------------------------------------------
const id = z.uuid();
const blankToUndefined = (v: unknown) => (v === '' || v === null ? undefined : v);
const opt = <T extends z.ZodType>(s: T) => z.preprocess(blankToUndefined, s.optional());
/** Clearable field: blank becomes null, so an edit can remove a value. */
const nullable = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === '' ? null : v), s.nullable().optional());
const text = (max = 200) => z.string().trim().min(1, 'Required').max(max);
const phone = z.string().trim().max(25).refine((v) => normalizePhone(v) !== null, 'Enter a valid phone number, for example 98400 12345 or +91 98400 12345');
const money = z.coerce.number({ error: 'Enter an amount' }).min(0).max(999_999_999_999).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-4, 'Use at most two decimals');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const instant = z.iso.datetime({ offset: true, error: 'Pick a date and time' });
const boolQuery = z.preprocess((v) => (v === undefined || v === '' ? undefined : v === true || v === 'true' || v === '1'), z.boolean().optional());
const enumOf = <const T extends readonly [string, ...string[]]>(v: T) => z.enum(v);
const STAGE_KEYS = PIPELINE_STAGES.map((s) => s[0]) as [StageKey, ...StageKey[]];

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  search: opt(z.string().trim().max(100)),
});
export const rangeQuery = z.object({
  range: z.preprocess(blankToUndefined, z.enum(['today', 'yesterday', 'week', 'month', 'custom']).optional()),
  from: opt(day), to: opt(day),
});
export const analyticsQuery = rangeQuery.extend({ userId: opt(id), teamId: opt(id), campaignId: opt(id), serviceId: opt(id), sourceId: opt(id), status: opt(enumOf(LEAD_STATUSES)) });
export type AnalyticsQuery = z.output<typeof analyticsQuery>;

// ---- auth -----------------------------------------------------------------
export const password = z.string().min(10, 'Use at least 10 characters').max(128)
  .refine((v) => /[a-z]/i.test(v) && /\d/.test(v), 'Include letters and at least one number');
export const loginInput = z.object({ email: z.string().trim().min(1, 'Enter your email or employee ID').max(200), remember: z.boolean().default(false), password: z.string().min(1, 'Enter your password').max(128), code: opt(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code')) });
export const changePasswordInput = z.object({ current: z.string().min(1, 'Required'), next: password });
export const profileInput = z.object({ name: opt(text(100)), phone: nullable(phone), theme: opt(z.enum(['light', 'dark'])), timezone: opt(z.string().max(60)), soundAlerts: opt(z.boolean()), pushDetails: opt(z.boolean()) });
export const forgotPasswordInput = z.object({ email: z.string().trim().min(1, 'Enter your email or employee ID').max(200) });
export const mfaCodeInput = z.object({ code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code') });

// ---- leads ----------------------------------------------------------------
const leadFields = {
  name: text(120), company: nullable(z.string().trim().max(160)), phone, altPhone: nullable(phone), email: nullable(z.email('Enter a valid email')),
  address: nullable(z.string().trim().max(400)), city: nullable(z.string().trim().max(80)), state: nullable(z.string().trim().max(80)), country: opt(z.string().trim().max(80)),
  language: nullable(z.string().trim().max(40)), serviceId: nullable(id), sourceId: nullable(id), campaignId: nullable(id), budget: nullable(money),
  priority: opt(enumOf(PRIORITIES)), remarks: nullable(z.string().trim().max(4000)),
  consentStatus: opt(z.enum(['UNKNOWN', 'GRANTED', 'DENIED', 'WITHDRAWN'])), customFields: opt(z.record(z.string().max(60), z.string().max(500))),
  interestLevel: opt(enumOf(INTEREST_LEVELS)), learningMode: nullable(enumOf(LEARNING_MODES)), preferredBatch: nullable(enumOf(BATCHES)), quotedFee: nullable(money),
  whatsapp: nullable(phone), qualification: nullable(z.string().trim().max(120)), experience: nullable(z.string().trim().max(120)),
  enquiryType: nullable(z.string().trim().max(40)), customProduct: nullable(z.string().trim().max(120, 'Keep the product or service under 120 characters')),
  pincode: nullable(z.string().trim().regex(/^[A-Za-z0-9 -]{3,10}$/, 'Enter a valid PIN code')),
  preferredContact: nullable(z.enum(CONTACT_METHODS.map((c) => c[0]) as [string, ...string[]])), preferredCallTime: nullable(z.enum(CALL_TIMES.map((c) => c[0]) as [string, ...string[]])),
  tags: opt(z.array(z.string().trim().min(1).max(30, 'Keep each tag under 30 characters')).max(20, 'Use at most 20 tags')),
};
/** Quick entry: only name and mobile are required. studentId confirms adding a course enquiry to an existing student. */
export const leadInput = z.object({ ...leadFields, assignedToId: nullable(id), status: opt(enumOf(LEAD_STATUSES)), studentId: opt(id), followUpAt: opt(instant), followUpType: opt(enumOf(FOLLOW_UP_TYPES)) });
export const leadUpdate = z.object({ ...leadFields, name: opt(text(120)), phone: opt(phone), status: opt(enumOf(LEAD_STATUSES)), reason: opt(z.string().trim().max(300)), version: z.coerce.number().int() });
export const leadQuery = pageQuery.extend(rangeQuery.shape).extend({
  status: opt(z.string()), priority: opt(enumOf(PRIORITIES)), serviceId: opt(id), sourceId: opt(id), campaignId: opt(id), assignedToId: opt(z.union([id, z.literal('none'), z.literal('any'), z.literal('me')])),
  teamId: opt(id), city: opt(z.string()), language: opt(z.string()), dateField: z.preprocess(blankToUndefined, z.enum(['createdAt', 'convertedAt', 'lastContactedAt', 'nextFollowUpAt']).default('createdAt')),
  enquiryType: opt(z.string().max(40)), tag: opt(z.string().max(30)),
  archived: boolQuery, doNotCall: boolQuery, eligible: boolQuery, interestLevel: opt(enumOf(INTEREST_LEVELS)), learningMode: opt(enumOf(LEARNING_MODES)), studentId: opt(id),
  sort: z.preprocess(blankToUndefined, z.enum(['createdAt', 'name', 'nextFollowUpAt', 'score', 'lastContactedAt', 'budget']).default('createdAt')), dir: z.preprocess(blankToUndefined, z.enum(['asc', 'desc']).default('desc')),
});
export type LeadQuery = z.output<typeof leadQuery>;
const ids = z.array(id).min(1, 'Select at least one enquiry').max(1000);
export const assignInput = z.object({ leadIds: ids, method: enumOf(ASSIGN_METHODS), userId: opt(id), teamId: opt(id), reason: opt(z.string().max(300)) })
  .refine((v) => v.method !== 'MANUAL' || v.userId, { path: ['userId'], message: 'Choose an employee' });
export const bulkStatusInput = z.object({ leadIds: ids, status: z.enum(['NEW', 'CONTACTED', 'INTERESTED', 'QUALIFIED', 'FOLLOW_UP', 'DEMO_SCHEDULED', 'FEES_DISCUSSION', 'NO_ANSWER', 'NOT_INTERESTED', 'CLOSED']), reason: opt(z.string().max(300)) })
  .refine((v) => !['NOT_INTERESTED', 'CLOSED'].includes(v.status) || v.reason, { path: ['reason'], message: 'A closing reason is required' });
export const bulkIdsInput = z.object({ leadIds: ids });
export const mergeInput = z.object({ primaryId: id, duplicateId: id }).refine((v) => v.primaryId !== v.duplicateId, 'Choose two different enquiries');
export const noteInput = z.object({ body: text(4000) });
export const savedViewInput = z.object({ entity: text(40), name: text(60), filters: z.record(z.string(), z.string()) });
/** duplicates: skip existing numbers, or update the existing enquiry with the file's details. */
export const importCommitInput = z.object({ campaignId: opt(id), assignMethod: opt(enumOf(ASSIGN_METHODS)), teamId: opt(id), userId: opt(id), duplicates: z.enum(['skip', 'update']).default('skip') });
export const suppressionInput = z.object({ phone, reason: opt(z.string().max(300)), channel: z.enum(['VOICE', 'WHATSAPP', 'TELEGRAM']).default('VOICE') });
export const consentInput = z.object({ status: z.enum(['GRANTED', 'DENIED', 'WITHDRAWN']), channel: z.enum(['VOICE', 'WHATSAPP', 'TELEGRAM']).default('VOICE'), text: opt(z.string().max(500)) });

// ---- calls ----------------------------------------------------------------
export const startCallInput = z.object({
  leadId: id, idempotencyKey: z.string().min(8).max(80), callType: z.enum(['PROMOTIONAL', 'SERVICE']).default('PROMOTIONAL'),
  scenario: z.enum(['answer', 'no_answer', 'busy', 'fail']).default('answer'),
});
export const simulateIncomingInput = z.object({ leadId: opt(id) });
export const transferInput = z.object({ userId: id });
export const callQuery = pageQuery.extend(analyticsQuery.shape).extend({
  direction: opt(z.enum(['INBOUND', 'OUTBOUND'])), outcome: opt(enumOf(OUTCOMES)), connected: boolQuery, missed: boolQuery, leadId: opt(id), hasRecording: boolQuery, reviewed: boolQuery,
});
export const queueQuery = z.object({ tab: z.enum(['due', 'all', 'priority', 'overdue']).default('due'), search: opt(z.string().max(100)), serviceId: opt(id), campaignId: opt(id), priority: opt(enumOf(PRIORITIES)), language: opt(z.string()) });

const meetingFields = z.object({ startAt: instant, durationMin: z.coerce.number().int().min(15).max(480).default(45), title: opt(text(160)), location: opt(z.string().max(300)), ownerId: opt(id) });
export const outcomeInput = z.object({
  leadId: id, callId: opt(id), outcome: enumOf(OUTCOMES), notes: opt(z.string().trim().max(4000)), reason: opt(z.string().trim().max(300)),
  followUpAt: opt(instant), priority: enumOf(PRIORITIES).default('NORMAL'), remind: z.boolean().default(true), dealValue: opt(money), language: opt(z.string().max(40)), meeting: opt(meetingFields),
}).superRefine((v, ctx) => {
  const rule = OUTCOME_RULES[v.outcome];
  if (rule.followUp === 'required' && !v.followUpAt) ctx.addIssue({ code: 'custom', path: ['followUpAt'], message: 'Choose the next follow-up date and time' });
  if (rule.reason && !v.reason) ctx.addIssue({ code: 'custom', path: ['reason'], message: 'A closing reason is required' });
  if (rule.meeting && !v.meeting) ctx.addIssue({ code: 'custom', path: ['meeting'], message: 'Choose the meeting date and time' });
});

// ---- follow-ups -----------------------------------------------------------
export const followUpInput = z.object({
  leadId: id, dealId: opt(id), assignedToId: opt(id), dueAt: instant, durationMin: z.coerce.number().int().min(5).max(240).default(15), type: enumOf(FOLLOW_UP_TYPES).default('CALL'),
  priority: enumOf(PRIORITIES).default('NORMAL'), notes: opt(z.string().trim().max(2000)), remind: z.boolean().default(true),
});
export const rescheduleInput = z.object({ dueAt: instant, reason: text(300), version: z.coerce.number().int().optional() });
export const snoozeInput = z.object({ minutes: z.coerce.number().int().min(5).max(120) });
export const completeInput = z.object({
  remarks: opt(z.string().trim().max(4000)), outcome: opt(enumOf(CALL_OUTCOMES)), interestLevel: opt(enumOf(INTEREST_LEVELS)), status: opt(enumOf(LEAD_STATUSES)),
  next: opt(z.object({ dueAt: instant, type: enumOf(FOLLOW_UP_TYPES).default('CALL'), priority: enumOf(PRIORITIES).default('NORMAL'), notes: opt(z.string().trim().max(2000)) })),
});
// ---- students ---------------------------------------------------------------
export const studentQuery = pageQuery;
export const studentUpdate = z.object({
  name: opt(text(120)), phone: opt(phone), whatsapp: nullable(phone), email: nullable(z.email()), location: nullable(z.string().trim().max(120)), qualification: nullable(z.string().trim().max(120)),
  college: nullable(z.string().trim().max(160)), experience: nullable(z.string().trim().max(120)), contactPreference: nullable(z.string().trim().max(60)), doNotContact: opt(z.boolean()), reason: opt(z.string().trim().max(300)),
});
// ---- notepad ----------------------------------------------------------------
export const noteSave = z.object({ title: z.string().trim().max(160).default(''), body: z.string().max(50_000).default(''), pinned: opt(z.boolean()), leadId: nullable(id), isPrivate: opt(z.boolean()), version: opt(z.coerce.number().int()) });
export const noteQuery = pageQuery.extend({ leadId: opt(id), studentId: opt(id), scope: z.preprocess(blankToUndefined, z.enum(['mine', 'all']).default('mine')), pinned: boolQuery });
export const noteToEnquiry = z.object({ name: text(120), phone, serviceId: nullable(id), followUpAt: opt(instant) });
// ---- admissions -------------------------------------------------------------
export const admissionInput = z.object({
  leadId: id, serviceId: nullable(id), admissionDate: day, batch: nullable(z.string().trim().max(60)), courseFee: money, agreedFee: money, amountPaid: money.default(0), remarks: nullable(z.string().trim().max(2000)),
}).refine((v) => v.amountPaid <= v.agreedFee, { path: ['amountPaid'], message: 'Paid cannot be more than the agreed amount' });
export const admissionUpdate = z.object({ batch: nullable(z.string().trim().max(60)), agreedFee: opt(money), amountPaid: opt(money), remarks: nullable(z.string().trim().max(2000)), admissionDate: opt(day), version: z.coerce.number().int() });
export const admissionQuery = pageQuery.extend(rangeQuery.shape).extend({ serviceId: opt(id), counsellorId: opt(id), paymentStatus: opt(enumOf(PAYMENT_STATUSES)) });
// ---- documents and passwords --------------------------------------------------
export const attachmentMeta = z.object({ name: opt(z.string().trim().min(1).max(150)), category: opt(enumOf(DOC_CATEGORIES)) });
export const resetPasswordInput = z.object({ token: z.string().min(20).max(200), password });
export const reassignInput = z.object({ userId: id });
export const followUpQuery = pageQuery.extend(rangeQuery.shape).extend({
  view: z.preprocess(blankToUndefined, z.enum(['today', 'tomorrow', 'upcoming', 'overdue', 'high', 'completed', 'rescheduled', 'cancelled', 'open', 'all']).default('all')), status: opt(enumOf(FOLLOW_UP_STATUSES)), userId: opt(id), teamId: opt(id), leadId: opt(id), campaignId: opt(id), serviceId: opt(id),
});
export const calendarQuery = z.object({ from: instant, to: instant, userId: opt(id), teamId: opt(id), serviceId: opt(id) });
export const meetingInput = meetingFields.extend({ leadId: id, dealId: opt(id), type: z.enum(['DEMO', 'DISCUSSION', 'SITE_VISIT', 'INTERNAL']).default('DEMO'), notes: opt(z.string().max(2000)) });
export const meetingUpdate = z.object({ status: opt(z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'])), startAt: opt(instant), durationMin: opt(z.coerce.number().int().min(15).max(480)), notes: opt(z.string().max(2000)) });

// ---- sales ----------------------------------------------------------------
export const dealInput = z.object({ leadId: id, title: opt(text(160)), serviceId: opt(id), value: money.default(0), ownerId: opt(id), priority: enumOf(PRIORITIES).default('NORMAL'), expectedCloseAt: opt(instant), nextFollowUpAt: instant });
export const dealUpdate = z.object({ title: opt(text(160)), value: opt(money), ownerId: opt(id), priority: opt(enumOf(PRIORITIES)), expectedCloseAt: nullable(instant), serviceId: opt(id), version: z.coerce.number().int() });
export const moveDealInput = z.object({
  stage: z.enum(STAGE_KEYS), version: z.coerce.number().int(), note: opt(z.string().max(500)), nextFollowUpAt: opt(instant), quotationAmount: opt(money),
  lossReason: opt(z.string().trim().max(300)), competitor: opt(z.string().trim().max(120)), confirmWon: opt(z.boolean()), finalValue: opt(money),
});
export const quotationInput = z.object({
  leadId: id, dealId: opt(id), expiresOn: day, terms: opt(z.string().max(5000)),
  items: z.array(z.object({ serviceId: opt(id), description: text(300), quantity: z.coerce.number().positive('Must be above 0').max(100000), unitPrice: money, discountPct: z.coerce.number().min(0).max(100).default(0), taxRate: z.coerce.number().min(0).max(100).default(18) })).min(1, 'Add at least one item').max(50),
});
export const paymentInput = z.object({ amount: money.refine((n) => n > 0, 'Enter an amount above 0'), method: z.enum(['BANK_TRANSFER', 'UPI', 'CARD', 'CHEQUE', 'CASH']), reference: text(120), paidOn: day, notes: opt(z.string().max(500)), idempotencyKey: z.string().min(8).max(80) });
export const COURSE_MODES = ['CLASSROOM', 'ONLINE', 'HYBRID'] as const;
/** A course: fee, duration and what the brochure shows. */
export const serviceInput = z.object({
  name: text(120), description: nullable(z.string().max(500)), unitPrice: money, taxRate: z.preprocess((v) => (v === '' || v == null ? 0 : v), z.coerce.number({ error: 'Enter a percentage' }).min(0).max(100)), isActive: z.boolean().default(true),
  duration: nullable(z.string().trim().max(60)), mode: nullable(enumOf(COURSE_MODES)), eligibility: nullable(z.string().trim().max(300)), syllabus: nullable(z.string().max(4000)), highlights: nullable(z.string().max(2000)),
  discountedFee: nullable(money), batches: z.array(enumOf(BATCHES)).max(5).default([]), upcomingBatchAt: nullable(day),
  kind: z.enum(['PRODUCT', 'SERVICE']).default('SERVICE'), code: nullable(z.string().trim().max(40).regex(/^[A-Za-z0-9._\/-]+$/, 'Use letters, numbers, dot, dash, slash or underscore')),
  category: nullable(z.string().trim().max(80)), notes: nullable(z.string().max(2000)),
});
export const statusInput = z.object({ isActive: z.boolean() });
export const sourceInput = z.object({ name: text(60) });
export const sourceUpdate = z.object({ name: opt(text(60)), hidden: opt(z.boolean()) }).refine((v) => v.name !== undefined || v.hidden !== undefined, 'Nothing to change');
export const customerUpdate = z.object({ name: opt(text(120)), company: nullable(z.string().max(160)), email: nullable(z.email()), address: nullable(z.string().max(400)), city: nullable(z.string().max(80)), state: nullable(z.string().max(80)), notes: nullable(z.string().max(4000)), status: opt(z.enum(['ACTIVE', 'INACTIVE'])) });

// ---- operations -----------------------------------------------------------
const campaignBase = z.object({
  name: text(120), description: nullable(z.string().max(1000)), serviceId: nullable(id), teamId: nullable(id), startDate: day, endDate: nullable(day), dailyCallTarget: z.coerce.number().int().min(1).max(1000).default(80),
  callStart: time.default('10:00'), callEnd: time.default('19:00'), retryMinutes: z.coerce.number().int().min(15).max(10080).default(120), maxAttempts: z.coerce.number().int().min(1).max(15).default(4), script: nullable(z.string().max(5000)), memberIds: z.array(id).default([]),
});
export const campaignInput = campaignBase.refine((v) => v.callStart < v.callEnd, { path: ['callEnd'], message: 'Must be after the start time' }).refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ['endDate'], message: 'Must be on or after the start date' });
export const campaignStatusInput = z.object({ status: enumOf(CAMPAIGN_STATUSES) });
export const campaignLeadsInput = z.object({ leadIds: opt(ids), serviceId: opt(id), sourceId: opt(id), city: opt(z.string()), limit: z.coerce.number().int().min(1).max(1000).default(100) });
export const employeeInput = z.object({
  name: text(100), email: z.email('Enter a valid email'), phone: nullable(phone), roleId: id, password: opt(password), department: nullable(z.string().max(80)), designation: nullable(z.string().trim().max(80)), teamId: nullable(id), managerId: nullable(id), shiftId: nullable(id),
  joiningDate: nullable(day), languages: z.array(z.string()).default([]), locations: z.array(z.string()).default([]), serviceIds: z.array(id).default([]), isActive: z.boolean().default(true),
  dailyCalls: z.coerce.number().int().min(0).default(80), monthlyConversions: z.coerce.number().int().min(0).default(10), monthlyRevenue: money.default(0),
});
export const targetsInput = z.object({ dailyCalls: z.coerce.number().int().min(0).max(1000), monthlyConversions: z.coerce.number().int().min(0).max(1000), monthlyRevenue: money });
export const teamInput = z.object({ name: text(80), leaderId: nullable(id), memberIds: z.array(id).default([]) });
export const shiftInput = z.object({ name: text(60), startTime: time, endTime: time, graceMinutes: z.coerce.number().int().min(0).max(120).default(10) });
export const presenceInput = z.object({ status: z.enum(['AVAILABLE', 'IN_MEETING', 'ON_BREAK', 'OFFLINE']) });
export const reviewInput = z.object({ callId: id, scores: z.array(z.object({ criterionId: id, points: z.coerce.number().int().min(0) })).min(1), comments: opt(z.string().max(3000)), improvements: opt(z.string().max(3000)), coaching: opt(z.string().max(3000)) });
export const criteriaInput = z.object({ criteria: z.array(z.object({ id: opt(id), name: text(100), maxPoints: z.coerce.number().int().min(1).max(100) })).min(1).max(20) }).refine((v) => v.criteria.reduce((s, c) => s + c.maxPoints, 0) === 100, 'Points must add up to 100');
export const ticketInput = z.object({ customerId: opt(id), leadId: opt(id), subject: text(200), description: text(4000), category: enumOf(TICKET_CATEGORIES).default('GENERAL'), priority: enumOf(PRIORITIES).default('NORMAL'), assigneeId: opt(id) });
export const ticketUpdate = z.object({ status: opt(enumOf(TICKET_STATUSES)), assigneeId: opt(id), priority: opt(enumOf(PRIORITIES)), resolution: opt(z.string().trim().max(3000)) });
export const templateInput = z.object({ name: text(80), channel: enumOf(CHANNELS), subject: nullable(z.string().max(200)), body: text(4000) });
export const sendMessageInput = z.object({ leadId: id, channel: enumOf(CHANNELS), templateId: opt(id), subject: opt(z.string().max(200)), body: text(4000), quotationId: opt(id) });

// ---- public, AI, settings -------------------------------------------------
export const publicLeadInput = z.object({
  name: text(120), company: opt(z.string().trim().max(160)), phone, email: opt(z.email()), service: opt(z.string().trim().max(120)), message: opt(z.string().trim().max(2000)),
  preferredCallbackAt: opt(instant), consent: z.object({ accepted: z.literal(true, { error: 'Consent is required so that we may contact you' }), text: z.string().max(500) }),
  sourcePage: opt(z.string().max(500)), utm: opt(z.record(z.string().max(30), z.string().max(200))), website: opt(z.string().max(200)).describe('Honeypot. Leave empty.'),
});
export const aiCommandInput = z.object({ text: text(1000), confirmToken: opt(z.string().max(4000)), allowExternal: z.boolean().default(false) });
export const aiCallInput = z.object({ callId: id, transcript: opt(z.string().max(50000)), allowExternal: z.boolean().default(false) });

const int = (min: number, max: number) => z.number().int().min(min).max(max);
const on = { enabled: z.boolean() };
/** Automated alerts. Times are in the organization time zone (Asia/Kolkata by default). */
export const alertSettings = z.object({
  businessHoursOnly: z.boolean(), holidays: z.array(day).max(366), maxPerHour: int(1, 500),
  missedFollowUp: z.object(on),
  unassignedLead: z.object({ ...on, minutes: int(1, 1440) }),
  highPriorityNoResponse: z.object({ ...on, minutes: int(1, 1440) }),
  dailyReport: z.object({ ...on, time }),
  weeklyReport: z.object({ ...on, day: int(0, 6), time }),
  monthlyTarget: z.object({ ...on, levels: z.array(int(1, 300)).min(1).max(6) }),
  callback: z.object({ ...on, minutesBefore: int(1, 240) }),
  failedCalls: z.object({ ...on, attempts: int(2, 20) }),
  quotationFollowUp: z.object({ ...on, days: int(1, 90) }),
  paymentOverdue: z.object({ ...on, graceDays: int(0, 90) }),
  storage: z.object({ ...on, levels: z.array(int(50, 99)).min(1).max(5) }),
  backup: z.object({ ...on, maxAgeHours: int(1, 720) }),
  integrations: z.object({ ...on, failures: int(1, 500), windowMinutes: int(5, 1440) }),
});
export type AlertSettings = z.output<typeof alertSettings>;
export const leaveInput = z.object({ userId: id, startDate: day, endDate: day, reason: opt(z.string().trim().max(200)) }).refine((v) => v.endDate >= v.startDate, { message: 'The end date is before the start date', path: ['endDate'] });

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #1246E8');
export const BRAND_ASSETS = ['logo', 'favicon', 'signature', 'seal'] as const;
export type BrandAsset = (typeof BRAND_ASSETS)[number];
export const CURRENCIES = ['INR', 'USD', 'AED', 'EUR', 'GBP', 'SGD'] as const;
/** Company details shown on the login page, the footer, documents and exports. Name, address and contacts live on the organization. */
export const brandingSettings = z.object({
  productName: z.string().trim().min(1, 'Required').max(80), tagline: z.string().trim().max(120), telegram: z.string().trim().max(60), location: z.string().trim().max(120), supportHours: z.string().trim().max(120),
  primaryColor: hex, accentColor: hex, pdfHeader: z.string().max(300), pdfFooter: z.string().max(300), signatoryName: z.string().trim().max(80), signatoryTitle: z.string().trim().max(80),
  /** Upload stamps, set by the server only: an asset is present when it has one. */
  assets: z.partialRecord(enumOf(BRAND_ASSETS), z.string().max(40)),
});
export type BrandingSettings = z.output<typeof brandingSettings>;

const settingKey = z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, 'Use letters, digits and _ only, starting with a letter');
export const enquiryTypeSetting = z.object({ key: settingKey, label: z.string().trim().min(1, 'Enter a name').max(40), hidden: z.boolean().default(false) });
export const customFieldSetting = z.object({
  key: settingKey, label: z.string().trim().min(1, 'Enter a label').max(40), type: enumOf(CUSTOM_FIELD_TYPES), options: z.array(z.string().trim().min(1).max(60)).max(40).default([]),
  required: z.boolean().default(false), hidden: z.boolean().default(false),
}).refine((v) => v.type !== 'select' || v.options.length > 0, { path: ['options'], message: 'Add at least one option' });
export type CustomFieldSetting = z.output<typeof customFieldSetting>;

export const orgSettings = z.object({
  followUp: z.object({ reminderMinutes: z.number().int().min(1).max(1440), graceMinutes: z.number().int().min(0).max(1440), escalationMinutes: z.number().int().min(1).max(2880), secondEscalationMinutes: z.number().int().min(0).max(10080), repeatMinutes: z.number().int().min(0).max(1440) }),
  enquiry: z.object({
    /** Admin wording for each status; the keys stay fixed so reports and reminders keep working. */
    statusLabels: z.partialRecord(enumOf(LEAD_STATUSES), z.string().trim().min(1).max(40)), hiddenStatuses: z.array(enumOf(LEAD_STATUSES)).max(LEAD_STATUSES.length),
    uploadMb: z.number().int().min(1).max(50), scanUploads: z.boolean(), workStart: time, workEnd: time,
    /** Enquiry types offered in forms. A hidden type stays on older enquiries and in reports. */
    types: z.array(enquiryTypeSetting).min(1).max(60).refine((t) => new Set(t.map((x) => x.key)).size === t.length, 'Each enquiry type needs its own key'),
    priorityLabels: z.partialRecord(enumOf(PRIORITIES), z.string().trim().min(1).max(30)),
    /** Lets employees type a product or service that is not in the catalogue. */
    allowCustomProduct: z.boolean(),
    customFields: z.array(customFieldSetting).max(30).refine((t) => new Set(t.map((x) => x.key)).size === t.length, 'Each custom field needs its own key'),
  }),
  calling: z.object({
    windowStart: time, windowEnd: time, days: z.array(z.number().int().min(0).max(6)).min(1), maxAttempts: z.number().int().min(1).max(20), noAnswerRetryMinutes: z.number().int().min(5).max(10080), busyRetryMinutes: z.number().int().min(5).max(10080),
    requireConsentForPromotional: z.boolean(), recordCalls: z.boolean(), complianceVerified: z.boolean(),
  }),
  sales: z.object({ inactiveDays: z.number().int().min(1).max(365), autoAssignWebsiteLeads: enumOf(ASSIGN_METHODS), websiteFollowUpMinutes: z.number().int().min(5).max(2880) }),
  documents: z.object({ quotationPrefix: z.string().trim().min(1).max(20), invoicePrefix: z.string().trim().min(1).max(20), terms: z.string().max(5000), gstin: z.string().max(20) }),
  security: z.object({ sessionHours: z.number().int().min(1).max(168), idleMinutes: z.number().int().min(5).max(1440) }),
  retention: z.object({ recordingDays: z.number().int().min(1).max(3650), deleteOldRecordings: z.boolean().default(false), archiveRecordings: z.boolean(), closedLeadDays: z.number().int().min(30).max(3650), notificationDays: z.number().int().min(7).max(365) }),
  modules: z.record(enumOf(MODULE_KEYS), z.object({ enabled: z.boolean(), roles: z.array(enumOf(ROLE_KEYS)).max(ROLE_KEYS.length) })),
  alerts: alertSettings,
  branding: brandingSettings,
});
export type OrgSettings = z.output<typeof orgSettings>;
export const organizationInput = z.object({ name: text(120), website: nullable(z.string().max(200)), phone: nullable(z.string().max(40)), email: nullable(z.email()), address: nullable(z.string().max(400)), currency: enumOf(CURRENCIES).default('INR'), timezone: z.string().max(60).refine((tz) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }, 'Unknown time zone') });
export const rolePermissionsInput = z.object({ permissions: z.array(z.string()) });
export const integrationInput = z.object({ provider: text(40), enabled: z.boolean(), config: z.record(z.string(), z.string()).default({}), secrets: z.record(z.string(), z.string()).default({}) });
export const auditQuery = pageQuery.extend(rangeQuery.shape).extend({ entity: opt(z.string().max(60)), actorId: opt(id), viaAi: boolQuery });
export const reportQuery = analyticsQuery.extend({ format: opt(z.enum(['json', 'csv', 'xlsx', 'pdf'])) });
