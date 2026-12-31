/** Timezone helpers built on Intl. Everything is stored in UTC and shown in the user's zone. */
export const DEFAULT_TZ = 'Asia/Kolkata';

function parts(date: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return p as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', string>;
}
export function dateKey(date: Date, tz = DEFAULT_TZ): string { const p = parts(date, tz); return `${p.year}-${p.month}-${p.day}`; }
export function timeKey(date: Date, tz = DEFAULT_TZ): string { const p = parts(date, tz); return `${p.hour}:${p.minute}`; }

/** Converts a wall-clock time in a zone ("2026-12-31", "11:00") to the UTC instant. */
export function zonedToUtc(day: string, time = '00:00', tz = DEFAULT_TZ): Date {
  const guess = new Date(`${day}T${time.length === 5 ? `${time}:00` : time}Z`);
  const offset = (d: Date) => { const p = parts(d, tz); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - d.getTime(); };
  const first = new Date(guess.getTime() - offset(guess));
  return new Date(guess.getTime() - offset(first));
}
export function addDays(day: string, n: number): string { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export const addMinutes = (d: Date, n: number) => new Date(d.getTime() + n * 60_000);
export function dayRange(day: string, tz = DEFAULT_TZ) { return { from: zonedToUtc(day, '00:00', tz), to: zonedToUtc(addDays(day, 1), '00:00', tz) }; }
/** 0 = Sunday. */
export const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();

export type RangePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';
/** Half-open [from, to) range for a preset. Weeks start on Monday. */
export function resolveRange(preset: RangePreset | undefined, now: Date, tz = DEFAULT_TZ, from?: string, to?: string) {
  const today = dateKey(now, tz);
  let a = today, b = today;
  if (preset === 'yesterday') a = b = addDays(today, -1);
  else if (preset === 'week') a = addDays(today, -((weekday(today) + 6) % 7));
  else if (preset === 'month') a = `${today.slice(0, 7)}-01`;
  else if (preset === 'custom' && from) { a = from; b = to || from; }
  return { from: zonedToUtc(a, '00:00', tz), to: zonedToUtc(addDays(b, 1), '00:00', tz), fromDay: a, toDay: b };
}

/** Moves an instant into the permitted calling window, on a permitted weekday. */
export function nextCallingSlot(at: Date, w: { start: string; end: string; days: number[] }, tz = DEFAULT_TZ): Date {
  let day = dateKey(at, tz);
  let candidate = at;
  for (let i = 0; i < 15; i++) {
    if (w.days.includes(weekday(day))) {
      const open = zonedToUtc(day, w.start, tz), close = zonedToUtc(day, w.end, tz);
      if (candidate < open) return open;
      if (candidate < close) return candidate;
    }
    day = addDays(day, 1);
    candidate = zonedToUtc(day, '00:00', tz);
  }
  return at;
}
export function inCallingWindow(at: Date, w: { start: string; end: string; days: number[] }, tz = DEFAULT_TZ): boolean {
  const t = timeKey(at, tz);
  return w.days.includes(weekday(dateKey(at, tz))) && t >= w.start && t < w.end;
}
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const mm = String(m).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
