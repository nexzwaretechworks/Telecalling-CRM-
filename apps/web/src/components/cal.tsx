'use client';
import type { EventInput } from '@fullcalendar/core';
import dayGrid from '@fullcalendar/daygrid';
import interaction from '@fullcalendar/interaction';
import list from '@fullcalendar/list';
import FullCalendar from '@fullcalendar/react';
import timeGrid from '@fullcalendar/timegrid';
import { cn, Skeleton } from '@nexzware/ui';
import { useState } from 'react';
import { qs, useGet } from '@/lib/api';
import { dayOf, timeOf, toIso } from '@/lib/format';
import type { CalEvent } from '@/lib/types';

/** The calendar runs on wall-clock time in the organization's zone, so a browser in another zone shows the same hours. */
const wall = (v: string | Date) => `${dayOf(v)}T${timeOf(v)}:00Z`;
const fmtClock = (v: string) => { const [h, m] = timeOf(v).split(':'); return `${+h! % 12 || 12}:${m}`; };
const parts = (d: Date) => { const s = d.toISOString(); return { day: s.slice(0, 10), time: s.slice(11, 16) }; };
export function WorkCalendar({ filter, only, initial: wanted = 'timeGridWeek', date, onOpen, onMove, onPick }: { filter: Record<string, string | undefined>; only?: string; initial?: string; date?: string; onOpen: (e: CalEvent) => void; onMove?: (e: CalEvent, to: { day: string; time: string }) => void; onPick?: (day: string, time: string) => void }) {
  const [initial] = useState(() => (innerWidth < 640 ? 'listWeek' : wanted)); // seven columns do not fit a phone
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const [view, setView] = useState(initial);
  const { data } = useGet<CalEvent[]>(range ? `calendar${qs({ ...filter, ...range })}` : null);
  const color = (e: CalEvent) => (e.type === 'MEETING' || e.meeting ? '#7c3aed' : e.status === 'DONE' ? '#5d6880' : e.followUp?.status === 'OVERDUE' ? '#c81e1e' : e.followUp?.priority === 'HIGH' ? '#b45309' : '#2563eb');
  const events: EventInput[] = (data ?? []).filter((e) => !only || e.type === only).map((e) => ({ id: e.id, title: `${view === 'timeGridWeek' ? `${fmtClock(e.startAt)} ` : ''}${e.title}${filter.userId ? '' : ` (${e.user.name.split(' ')[0]})`}`, start: wall(e.startAt), end: wall(e.endAt), backgroundColor: color(e), editable: !!onMove && !!e.followUp && ['PENDING', 'OVERDUE'].includes(e.followUp.status), extendedProps: { e } }));
  return <div className={cn('relative', view !== 'listWeek' && view !== 'timeGridDay' && 'max-md:min-w-[640px]')}>
    {!data && <Skeleton className="absolute inset-0 z-10 opacity-60" />}
    <FullCalendar plugins={[dayGrid, timeGrid, list, interaction]} initialView={initial} initialDate={date && /^\d{4}-\d\d-\d\d$/.test(date) ? date : undefined} timeZone="UTC" now={() => wall(new Date())} nowIndicator firstDay={1} height="auto" dayMaxEvents={4} allDaySlot={false} slotMinTime="08:00:00" slotMaxTime="21:00:00" slotDuration="00:15:00" slotLabelInterval="01:00:00" eventMinHeight={26} locale={{ code: 'en-IN' }} displayEventTime={view !== 'timeGridWeek'} eventTimeFormat={{ hour: 'numeric', minute: '2-digit', meridiem: 'short' }} slotLabelFormat={{ hour: 'numeric', meridiem: 'short' }} eventDisplay="block"
      headerToolbar={{ left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth,listWeek' }} buttonText={{ today: 'Today', day: 'Day', week: 'Week', month: 'Month', list: 'Agenda' }} events={events} selectable={false} eventDurationEditable={false}
      datesSet={(a) => { document.querySelectorAll('.fc-icon').forEach((i) => { i.removeAttribute('role'); i.setAttribute('aria-hidden', 'true'); }); setView(a.view.type); const f = parts(a.start), t = parts(a.end), next = { from: toIso(f.day, '00:00')!, to: toIso(t.day, '00:00')! }; setRange((r) => (r?.from === next.from && r.to === next.to ? r : next)); }}
      eventClick={(a) => { a.jsEvent.preventDefault(); onOpen(a.event.extendedProps.e as CalEvent); }} eventDrop={(a) => { const to = parts(a.event.start!); a.revert(); onMove?.(a.event.extendedProps.e as CalEvent, to); }} dateClick={(a) => { const p = parts(a.date); onPick?.(p.day, a.allDay ? '11:00' : p.time); }} />
    <ul className="mt-3 flex flex-wrap gap-4 text-xs text-muted">{[['#1246e8', 'Follow-up'], ['#b45309', 'High priority'], ['#c81e1e', 'Overdue'], ['#7c3aed', 'Meeting'], ['#5d6880', 'Done']].map(([c, t]) => <li key={t} className="flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: c }} />{t}</li>)}</ul>
  </div>;
}
