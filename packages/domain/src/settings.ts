import type { Env } from '@nexzware/config';
import { COMPANY, ENQUIRY_TYPES, defaultModules } from '@nexzware/shared';
import { orgSettings, type OrgSettings } from '@nexzware/validation';

export function defaultSettings(env: Pick<Env, 'FOLLOWUP_REMINDER_MINUTES' | 'FOLLOWUP_GRACE_MINUTES' | 'FOLLOWUP_ESCALATION_MINUTES'>): OrgSettings {
  return {
    followUp: { reminderMinutes: env.FOLLOWUP_REMINDER_MINUTES, graceMinutes: env.FOLLOWUP_GRACE_MINUTES, escalationMinutes: env.FOLLOWUP_ESCALATION_MINUTES, secondEscalationMinutes: 120, repeatMinutes: 30 },
    enquiry: {
      statusLabels: {}, hiddenStatuses: ['QUALIFIED'], uploadMb: 10, scanUploads: false, workStart: '09:30', workEnd: '19:00',
      types: ENQUIRY_TYPES.map(([key, label]) => ({ key, label, hidden: false })), priorityLabels: {}, allowCustomProduct: true, customFields: [],
    },
    calling: { windowStart: '10:00', windowEnd: '19:00', days: [1, 2, 3, 4, 5, 6], maxAttempts: 5, noAnswerRetryMinutes: 120, busyRetryMinutes: 30, requireConsentForPromotional: false, recordCalls: true, complianceVerified: false },
    sales: { inactiveDays: 7, autoAssignWebsiteLeads: 'WORKLOAD', websiteFollowUpMinutes: 30 },
    documents: { quotationPrefix: 'NXQ', invoicePrefix: 'NXI', terms: 'Payment is due as per the terms shown above.\nThis quotation is valid until the date shown above.\nThe order is confirmed on receipt of the advance payment.', gstin: '' },
    security: { sessionHours: 12, idleMinutes: 120 },
    retention: { recordingDays: 90, deleteOldRecordings: false, archiveRecordings: true, closedLeadDays: 730, notificationDays: 60 },
    modules: defaultModules(),
    alerts: {
      businessHoursOnly: true, holidays: [], maxPerHour: 30,
      missedFollowUp: { enabled: true }, unassignedLead: { enabled: true, minutes: 15 }, highPriorityNoResponse: { enabled: true, minutes: 15 },
      dailyReport: { enabled: true, time: '19:30' }, weeklyReport: { enabled: true, day: 6, time: '19:00' }, monthlyTarget: { enabled: true, levels: [50, 75, 100] },
      callback: { enabled: true, minutesBefore: 10 }, failedCalls: { enabled: true, attempts: 3 }, quotationFollowUp: { enabled: true, days: 3 }, paymentOverdue: { enabled: true, graceDays: 0 },
      storage: { enabled: true, levels: [70, 80, 90] }, backup: { enabled: true, maxAgeHours: 26 }, integrations: { enabled: true, failures: 3, windowMinutes: 30 },
    },
    branding: {
      productName: COMPANY.productName, tagline: COMPANY.tagline, telegram: COMPANY.telegram, location: COMPANY.location, supportHours: 'Monday to Saturday, 10:00 AM to 7:00 PM IST',
      primaryColor: COMPANY.primaryColor, accentColor: COMPANY.accentColor, pdfHeader: '', pdfFooter: `${COMPANY.name} · ${COMPANY.location} · ${COMPANY.website}`, signatoryName: '', signatoryTitle: 'Sales Head', assets: {},
    },
  };
}
/** Stored settings win over environment defaults, section by section. */
export function mergeSettings(stored: unknown, env: Env): OrgSettings {
  const base = defaultSettings(env), s = (stored ?? {}) as Partial<Record<keyof OrgSettings, object>>;
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  // Modules and alerts hold one object per entry, so those merge one level deeper: a new option gets its default.
  const deep = (b: Record<string, unknown>, x: unknown) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, obj(v) ? { ...v, ...(obj(x) && obj(x[k]) ? x[k] : {}) } : obj(x) && k in x ? x[k] : v]));
  const merged = Object.fromEntries((Object.keys(base) as (keyof OrgSettings)[]).map((k) => [k, k === 'modules' || k === 'alerts' ? deep(base[k] as unknown as Record<string, unknown>, s[k]) : { ...base[k], ...(s[k] ?? {}) }]));
  const parsed = orgSettings.safeParse(merged);
  if (parsed.success) return parsed.data;
  // One bad section must not reset the others.
  const out = { ...base } as Record<string, unknown>;
  for (const k of Object.keys(base) as (keyof OrgSettings)[]) { const one = orgSettings.shape[k].safeParse(merged[k]); if (one.success) out[k] = one.data; }
  return out as unknown as OrgSettings;
}
