import { dateKey, FOLLOW_UP_TYPE_LABELS, STATUS_LABELS, timeKey, titleCase, zonedToUtc } from '@nexzware/shared';
import type { Tone } from '@nexzware/ui';

import { formatINR as inr, formatINRShort as inrShort } from '@nexzware/shared';
export { formatDuration, titleCase } from '@nexzware/shared';
let tz = 'Asia/Kolkata';
export const setTimeZone = (z: string) => { tz = z; };
export const timeZone = () => tz;
let currency = 'INR';
export const setCurrency = (c: string) => { currency = c || 'INR'; };
/** Money in the organization's currency: rupees in Indian grouping, anything else through Intl. */
export const formatINR = (v: Parameters<typeof inr>[0]) => (currency === 'INR' || v === null || v === undefined || v === '' ? inr(v) : new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format(Number(v)));
export const formatINRShort = (v: Parameters<typeof inrShort>[0]) => (currency === 'INR' ? inrShort(v) : new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(Number(v)));
const f = (o: Intl.DateTimeFormatOptions) => (v?: string | Date | null) => (v ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(new Date(v)).replace(/\b(am|pm)\b/, (x) => x.toUpperCase()) : '-');
/** Dates are DD/MM/YYYY across the CRM, documents and exports. */
export const fmtDate = f({ day: '2-digit', month: '2-digit', year: 'numeric' }), fmtTime = f({ hour: '2-digit', minute: '2-digit', hour12: true }), fmtDateTime = f({ day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }), fmtShort = f({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
export const dayOf = (v: string | Date) => dateKey(new Date(v), tz), timeOf = (v: string | Date) => timeKey(new Date(v), tz), today = () => dateKey(new Date(), tz);
export const addDay = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const toIso = (day: string, time: string) => (day && time ? zonedToUtc(day, time, tz).toISOString() : undefined);
/** "Today, 4:30 PM", "Yesterday, 4:30 PM" or "28/12/2026, 11:20 AM". */
export function fmtRelative(v: string) { const d = dayOf(v), t = f({ hour: 'numeric', minute: '2-digit', hour12: true })(v); return d === today() ? `Today, ${t}` : d === addDay(today(), -1) ? `Yesterday, ${t}` : d === addDay(today(), 1) ? `Tomorrow, ${t}` : fmtDateTime(v); }
export const ago = (v: string) => { const m = Math.round((Date.now() - new Date(v).getTime()) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : fmtDate(v); };
export const hours = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`;
export const label = (v?: string | null) => (v ? titleCase(v) : '-');
const TONE: Record<string, Tone> = {
  NEW: 'brand', CONTACTED: 'violet', INTERESTED: 'ok', QUALIFIED: 'ok', CONVERTED: 'ok', NOT_INTERESTED: 'neutral', CLOSED: 'neutral', HIGH: 'bad', NORMAL: 'neutral', LOW: 'neutral', PENDING: 'brand', OVERDUE: 'bad', COMPLETED: 'ok', CANCELLED: 'neutral', AVAILABLE: 'ok', ON_CALL: 'brand', RINGING: 'warn', AFTER_CALL_WORK: 'warn', ON_BREAK: 'warn', IN_MEETING: 'violet', OFFLINE: 'neutral',
  ACTIVE: 'ok', PAUSED: 'warn', DRAFT: 'neutral', SCHEDULED: 'brand', WON: 'ok', LOST: 'bad', OPEN: 'brand', IN_PROGRESS: 'violet', WAITING: 'warn', RESOLVED: 'ok', PENDING_APPROVAL: 'warn', APPROVED: 'ok', SENT: 'ok', ACCEPTED: 'ok', REJECTED: 'bad', EXPIRED: 'neutral', ISSUED: 'brand', PARTIALLY_PAID: 'warn', PAID: 'ok', QUEUED: 'neutral', DELIVERED: 'ok', READ: 'ok', FAILED: 'bad', BLOCKED: 'bad',
  CALL_BACK: 'brand', NO_ANSWER: 'warn', BUSY: 'warn', DO_NOT_CALL: 'bad', WRONG_NUMBER: 'bad', DEMO_REQUESTED: 'violet', QUOTATION_REQUESTED: 'violet', GRANTED: 'ok', WITHDRAWN: 'bad', DENIED: 'bad', NO_SHOW: 'warn', DONE: 'ok',
};
export const tone = (v?: string | null): Tone => TONE[v ?? ''] ?? 'neutral';
export const showTimeOf = (v: string) => { const [h, m] = v.split(':').map(Number); return `${h! % 12 || 12}:${String(m).padStart(2, '0')} ${h! < 12 ? 'AM' : 'PM'}`; };
export const countOf = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

// ---- Enquiry wording ----------------------------------------------
let statusNames: Record<string, string> = {};
/** The admin's wording for statuses, from Settings → Enquiry statuses. */
export const setStatusNames = (m: Record<string, string> | undefined) => { statusNames = m ?? {}; };
export const statusName = (s?: string | null) => (s ? statusNames[s] ?? STATUS_LABELS[s] ?? titleCase(s) : '-');
export const typeName = (t?: string | null) => (t ? FOLLOW_UP_TYPE_LABELS[t] ?? titleCase(t) : '-');
Object.assign(TONE, { FOLLOW_UP: 'brand', DEMO_SCHEDULED: 'violet', FEES_DISCUSSION: 'warn', HOT: 'bad', WARM: 'warn', COLD: 'brand' });
export const MODE_NAME: Record<string, string> = { ONLINE: 'Online', OFFLINE: 'Offline', HYBRID: 'Hybrid', CLASSROOM: 'Offline' };
export const BATCH_NAME: Record<string, string> = { MORNING: 'Morning', AFTERNOON: 'Afternoon', EVENING: 'Evening', WEEKEND: 'Weekend', FLEXIBLE: 'Flexible' };
export const DOC_NAME: Record<string, string> = { COURSE_BROCHURE: 'Brochure', RESUME: 'Resume', CERTIFICATE: 'Certificate', ADMISSION_FORM: 'Order form', FEE_QUOTATION: 'Quotation', PAYMENT_RECEIPT: 'Payment receipt', OTHER: 'Other' };
/** Indian mobile numbers for tel: and wa.me links: digits only, with the country code. */
export const dialable = (phone?: string | null) => { const d = (phone ?? '').replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };
export const isMasked = (phone?: string | null) => !!phone && /[x•*]/i.test(phone);
/** A time a few minutes or days from now, as day and HH:MM in the company time zone, rounded up to 5 minutes. */
export function fromNow(minutes: number) { const d = new Date(Math.ceil((Date.now() + minutes * 60_000) / 300_000) * 300_000); return { day: dayOf(d), time: timeOf(d) }; }
