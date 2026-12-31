import { addDays, dateKey, timeKey, weekday, zonedToUtc } from '@nexzware/shared';
import { z } from 'zod';

/** The closed set of things the assistant can do. Model output and the local parser are both validated against it. */
export const aiCommand = z.discriminatedUnion('intent', [
  z.object({ intent: z.literal('list_follow_ups'), view: z.enum(['today', 'tomorrow', 'upcoming', 'overdue', 'completed']), team: z.boolean().default(false) }),
  z.object({ intent: z.literal('list_leads'), status: z.enum(['NEW', 'CONTACTED', 'INTERESTED', 'QUALIFIED', 'CONVERTED', 'NOT_INTERESTED']).optional(), service: z.string().max(80).optional() }),
  z.object({ intent: z.literal('schedule_follow_up'), customer: z.string().max(100).optional(), at: z.string().optional(), notes: z.string().max(500).optional() }),
  z.object({ intent: z.literal('schedule_demo'), customer: z.string().max(100).optional(), at: z.string().optional() }),
  z.object({ intent: z.literal('prepare_quotation'), customer: z.string().max(100).optional(), amount: z.number().positive().optional() }),
  z.object({ intent: z.literal('report'), report: z.enum(['sales-conversion', 'daily-calls', 'follow-up-completion', 'employee-productivity', 'revenue']), range: z.enum(['today', 'yesterday', 'week', 'month']) }),
  z.object({ intent: z.literal('daily_summary') }),
  z.object({ intent: z.literal('unknown'), reason: z.string().max(300).optional() }),
]);
export type AiCommand = z.output<typeof aiCommand>;

export interface WhenResult { at?: Date; day?: string; time?: string; ambiguous?: string }

const DAYS: Record<string, number> = {
  sunday: 0, sun: 0, nyayiru: 0, 'ஞாயிறு': 0, monday: 1, mon: 1, thingal: 1, 'திங்கள்': 1, tuesday: 2, tue: 2, sevvai: 2, 'செவ்வாய்': 2, wednesday: 3, wed: 3, budhan: 3, 'புதன்': 3,
  thursday: 4, thu: 4, viyazhan: 4, 'வியாழன்': 4, friday: 5, fri: 5, velli: 5, 'வெள்ளி': 5, saturday: 6, sat: 6, sani: 6, 'சனி': 6,
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const has = (t: string, ...words: string[]) => words.some((w) => (/^[a-z ]+$/.test(w) ? new RegExp(`\\b${w}\\b`).test(t) : t.includes(w)));

/** Tanglish has no fixed spelling, so naalaikku, nalaiku and nalaikku must all mean tomorrow. */
const TOMORROW = /\b(?:na+lai?k+u|na+lai)\b/, TODAY = /\b(?:in+[ai]i?k+u|inru|indru|indr?ai?k+u)\b/;
/** Finds a date and time in English, Tamil or Tanglish. Reports ambiguity instead of guessing. */
export function parseWhen(input: string, now: Date, tz: string): WhenResult {
  const t = input.toLowerCase();
  const today = dateKey(now, tz);
  let day: string | undefined;
  const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(t);
  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')})[a-z]*(?:\\s+(\\d{4}))?`).exec(t);
  if (iso) day = iso[1];
  else if (dm) {
    const make = (y: number) => `${y}-${String(MONTHS.indexOf(dm[2]) + 1).padStart(2, '0')}-${dm[1].padStart(2, '0')}`;
    day = make(dm[3] ? +dm[3] : +today.slice(0, 4));
    if (!dm[3] && day < today) day = make(+today.slice(0, 4) + 1);
  } else if (has(t, 'day after tomorrow', 'நாளை மறுநாள்') || /\bna+la+nai?k+u\b|\bna+lai ma?runa+l\b/.test(t)) day = addDays(today, 2);
  else if (has(t, 'tomorrow', 'நாளை') || TOMORROW.test(t)) day = addDays(today, 1);
  else if (has(t, 'today', 'இன்னைக்கு', 'இன்று', 'இன்றை') || TODAY.test(t)) day = today;
  else for (const [name, n] of Object.entries(DAYS)) {
    if (has(t, name)) { day = addDays(today, ((n - weekday(today) + 7) % 7) || 7); break; }
  }

  let time: string | undefined, ambiguous: string | undefined;
  const m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|mani|manikku|maniku|மணி|o'?clock)/.exec(t) ?? /\bat\s+(\d{1,2})(?:[:.](\d{2}))?()\b/.exec(t) ?? /\b(\d{1,2}):(\d{2})()\b/.exec(t);
  if (m) {
    let h = +m[1];
    const min = m[2] ?? '00', suffix = m[3] ?? '';
    const pm = suffix.startsWith('p') || has(t, 'evening', 'afternoon', 'night', 'sayangalam', 'saayangaalam', 'madhiyam', 'maalai', 'மாலை', 'மதியம்');
    const am = suffix.startsWith('a') || has(t, 'morning', 'kaalai', 'kalaila', 'kaalaila', 'kalai', 'kaalaiyil', 'காலை');
    if (pm && h < 12) h += 12; else if (am && h === 12) h = 0;
    else if (!pm && !am && h >= 1 && h <= 8) h += 12; // business hours: a bare "3" means 3 PM
    if (h < 24 && +min < 60) time = `${String(h).padStart(2, '0')}:${min}`;
  } else if (has(t, 'noon')) time = '12:00';

  if (day && !time) ambiguous = 'What time should I schedule it for?';
  else if (!day && time) {
    if (time > timeKey(now, tz)) ambiguous = `Do you mean today or tomorrow at ${time}?`; else day = addDays(today, 1);
  } else if (!day && !time) ambiguous = 'Which date and time?';
  const at = day && time ? zonedToUtc(day, time, tz) : undefined;
  if (at && at <= now) return { day, time, ambiguous: 'That time has already passed. Which date and time should I use?' };
  return { at, day, time, ambiguous };
}

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, ambadhu: 50, pathu: 10, iruvadhu: 20, nooru: 100 };
export function parseAmount(input: string): number | undefined {
  const t = input.toLowerCase().replace(/,/g, '');
  const digits = /(?:rs\.?|₹|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|aayiram|ayiram|lakhs?|latcham|crores?)?/.exec(t.replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/g, ''));
  const unit = (u?: string) => (!u ? 1 : /^(k|th|aay|ayi)/.test(u) ? 1e3 : u.startsWith('la') ? 1e5 : 1e7);
  if (digits) return +digits[1] * unit(digits[2]);
  let current = 0, total = 0, seen = false;
  for (const w of t.split(/[\s-]+/)) {
    if (WORDS[w]) { current += WORDS[w]; seen = true; } else if (w === 'hundred' && current) current *= 100;
    else if (/^(thousand|aayiram|ayiram)$/.test(w)) { total += (current || 1) * 1e3; current = 0; seen = true; }
    else if (/^(lakhs?|latcham)$/.test(w)) { total += (current || 1) * 1e5; current = 0; seen = true; }
  }
  return seen && total + current >= 100 ? total + current : undefined;
}

const NOT_NAMES = new Set(['a', 'an', 'the', 'customer', 'client', 'lead', 'product', 'demo', 'demonstration', 'meeting', 'callback', 'call', 'follow', 'followup', 'quotation', 'quote', 'schedule', 'prepare', 'create', 'book', 'friday', 'monday', 'tuesday', 'wednesday', 'thursday', 'saturday', 'sunday', 'tomorrow', 'today', 'rs', 'my', 'team', 'fifty', 'thousand', 'rupees', 'with', 'for', 'to', 'set', 'up', 'me', 'please']);
function parseCustomer(text: string): string | undefined {
  const tamil = /([\p{L}.]+(?:\s+[\p{L}.]+)?)\s+(?:customer[\s-]*(?:ku|kku)|sir[\s-]*(?:ku|kku))/iu.exec(text) ?? /\b((?:[A-Z][a-z.]+\s+)?[A-Za-z.]+?)[-\s]?(?:kku|ku|kitta)\b/.exec(text);
  const english = /\b(?:for|with|to|[Cc]all)\s+((?:[A-Z][\p{L}.]*)(?:\s+[A-Z][\p{L}.]*){0,2})/u.exec(text);
  const script = /((?:[\u0B80-\u0BFF]+\s+)?[\u0B80-\u0BFF]+?)(வுக்கு|ுக்கு|க்கு)(?![\u0B80-\u0BFF])/gu;
  for (const m of text.matchAll(script)) { const words = m[1].split(/\s+/).filter((w) => !/^(நாளை|இன்|காலை|மாலை|மதிய|மணி|வாடிக்கை)/.test(w)); if (words.length) return words.join(' ') + (m[2] === 'ுக்கு' ? '்' : ''); }
  for (const m of [tamil, english]) {
    const words = (m?.[1] ?? '').split(/\s+/).filter((w) => w && !NOT_NAMES.has(w.toLowerCase()) && !/^(nal|naal|inn|mani|schedule)/i.test(w));
    if (words.length) return words.join(' ');
  }
  return undefined;
}

/** Rule-based understanding. Runs inside the CRM: no data leaves the server. */
export function parseCommand(text: string, ctx: { now: Date; tz: string; services: string[] }): AiCommand & { clarification?: string } {
  const t = text.toLowerCase();
  const when = () => parseWhen(text, ctx.now, ctx.tz);
  const quote = has(t, 'quotation', 'quote', 'proposal', 'விலைப்புள்ளி', 'கொட்டேஷன்', 'கோட்டேஷன்');
  const demo = has(t, 'demo', 'demonstration', 'meeting', 'டெமோ', 'சந்திப்பு');
  const schedule = has(t, 'schedule', 'book', 'set up', 'pannu', 'podu', 'fix', 'remind', 'arrange', 'create', 'podunga', 'pannunga', 'vai', 'vei', 'போடு', 'பண்ணு', 'திட்டமிடு', 'ஏற்பாடு', 'நினைவூட்டு', 'உருவாக்கு', 'தயார்'), show = has(t, 'show', 'list', 'kaatu', 'kaattu', 'kattu', 'காட்டு', 'காண்பி', 'report');
  if (quote && (schedule || has(t, 'prepare', 'make', 'generate', 'ready'))) return { intent: 'prepare_quotation', customer: parseCustomer(text), amount: parseAmount(text) };
  if (demo && schedule) { const w = when(); return { intent: 'schedule_demo', customer: parseCustomer(text), at: w.at?.toISOString(), clarification: w.ambiguous }; }
  if (schedule && has(t, 'callback', 'call back', 'call', 'follow up', 'follow-up', 'followup', 'remind', 'அழை', 'கால்', 'பாலோ', 'நினைவூட்டு') && !show) {
    const w = when(); return { intent: 'schedule_follow_up', customer: parseCustomer(text), at: w.at?.toISOString(), clarification: w.ambiguous };
  }
  if (!show && has(t, 'callback', 'call back', 'அழை', 'follow up', 'follow-up', 'followup') && parseCustomer(text)) { const w = when(); if (w.time) return { intent: 'schedule_follow_up', customer: parseCustomer(text), at: w.at?.toISOString(), clarification: w.ambiguous }; }
  if (!show && /^(?:please )?(?:call|ring)\b/.test(t)) { const w = when(); if (w.day || w.time) return { intent: 'schedule_follow_up', customer: parseCustomer(text), at: w.at?.toISOString(), clarification: w.ambiguous }; }
  if (has(t, 'report', 'அறிக்கை')) {
    const range = has(t, 'yesterday') ? 'yesterday' : has(t, 'today', 'daily', 'innaiku') ? 'today' : has(t, 'week', 'weekly') ? 'week' : 'month';
    const report = has(t, 'follow up', 'follow-up', 'followup') ? 'follow-up-completion' : has(t, 'call', 'calls', 'calling') ? 'daily-calls' : has(t, 'employee', 'productivity', 'performance') ? 'employee-productivity' : has(t, 'revenue') ? 'revenue' : 'sales-conversion';
    return { intent: 'report', report, range };
  }
  if (has(t, 'summary', 'how did i do', 'my performance', 'சுருக்க')) return { intent: 'daily_summary' };
  if (has(t, 'follow up', 'follow ups', 'follow-ups', 'follow-up', 'followup', 'followups', 'callbacks', 'callback', 'pending', 'அழைப்பு', 'நிலுவை', 'பாலோ')) {
    const view = has(t, 'overdue', 'missed', 'late', 'தாமத', 'தவறிய') ? 'overdue' : has(t, 'tomorrow', 'நாளை') || TOMORROW.test(t) ? 'tomorrow' : has(t, 'completed', 'mudinja', 'முடிந்த') ? 'completed' : has(t, 'upcoming', 'next') ? 'upcoming' : 'today';
    return { intent: 'list_follow_ups', view, team: has(t, 'team', 'குழு') };
  }
  const service = ctx.services.find((s) => t.includes(s.toLowerCase()));
  if (has(t, 'lead', 'leads', 'customers', 'லீட்', 'வாடிக்கையாளர்') || service) {
    const status = has(t, 'not interested') ? 'NOT_INTERESTED' : has(t, 'interested', 'ஆர்வ') ? 'INTERESTED' : has(t, 'qualified') ? 'QUALIFIED' : has(t, 'converted') ? 'CONVERTED' : has(t, 'new', 'pudhu', 'pudhusu', 'புதிய') ? 'NEW' : has(t, 'contacted') ? 'CONTACTED' : undefined;
    return { intent: 'list_leads', status, service };
  }
  return { intent: 'unknown' };
}

/** Extractive notes from a transcript or call notes, with no model. Used when AI is not configured. */
export function localSummary(text: string, now: Date, tz: string, services: string[]) {
  const sentences = text.split(/(?<=[.!?\n])\s+/).map((s) => s.trim()).filter((s) => s.length > 12);
  const key = /price|pricing|budget|cost|quot|demo|meeting|call|follow|need|want|require|website|app|deadline|week|month|tomorrow|interested|issue|problem/i;
  const picked = sentences.filter((s) => key.test(s)).slice(0, 4);
  const w = parseWhen(text, now, tz);
  return {
    summary: (picked.length ? picked : sentences.slice(0, 3)).join(' ') || 'No conversation content to summarize.',
    followUpAt: w.at?.toISOString() ?? null,
    requirements: [...services.filter((s) => text.toLowerCase().includes(s.toLowerCase())), ...(/budget|₹|rs\.?|lakh/i.test(text) && parseAmount(text) ? [`Budget around ₹${parseAmount(text)!.toLocaleString('en-IN')}`] : [])],
  };
}
