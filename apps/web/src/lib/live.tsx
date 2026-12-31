'use client';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { io } from 'socket.io-client';
import { toast } from 'sonner';

const REMINDERS = new Set(['FOLLOW_UP_REMINDER', 'FOLLOW_UP_DUE', 'FOLLOW_UP_OVERDUE', 'FOLLOW_UP_ESCALATION']);
interface Note { id?: string; type?: string; title?: string; body?: string | null; link?: string | null }
/** A short two-tone chime made in the browser, so no sound file has to be served. Browsers allow it after the first click on the page. */
function chime() {
  try {
    const a = new AudioContext(), t = a.currentTime;
    for (const [i, f] of [880, 660].entries()) { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t + i * 0.18); g.gain.exponentialRampToValueAtTime(0.2, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16); o.connect(g).connect(a.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.17); }
    setTimeout(() => void a.close(), 800);
  } catch { /* sound is optional */ }
}

const Online = createContext(true);
export const useOnline = () => useContext(Online);
/** One socket per tab. Every event refreshes the data it concerns, so screens stay right even if an event is missed. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient(), [online, setOnline] = useState(true);
  useEffect(() => {
    // The dev server cannot proxy sockets, so on port 3000 the browser talks to the API port. Nginx serves both in production.
    const url = process.env.NEXT_PUBLIC_WS_URL || (location.port === '3000' ? `${location.protocol}//${location.hostname}:4000` : location.origin);
    const s = io(url, { path: '/ws', withCredentials: true, transports: ['websocket'], reconnectionDelayMax: 10_000 });
    const refresh = (...keys: string[]) => { for (const k of keys) void qc.invalidateQueries({ queryKey: [k] }); };
    let first = true;
    s.on('connect', () => { setOnline(true); if (!first) void qc.invalidateQueries(); first = false; });
    s.on('disconnect', () => setOnline(false));
    s.on('connect_error', () => setOnline(false));
    s.on('notification', (n?: Note) => {
      refresh('notifications', 'me');
      if (!n?.type || !REMINDERS.has(n.type)) return;
      // A reminder pops up on screen as well as in the bell, and chimes unless the person turned sound off in their profile.
      toast(n.title ?? 'Follow-up reminder', { id: n.id, description: n.body ?? undefined, duration: n.type === 'FOLLOW_UP_REMINDER' ? 10_000 : 20_000, action: n.link ? { label: 'Open', onClick: () => { location.href = n.link!; } } : undefined });
      const me = qc.getQueryData<{ user?: { soundAlerts?: boolean } }>(['me']);
      if (me?.user?.soundAlerts !== false && document.visibilityState === 'visible') chime();
      refresh('follow-ups', 'home');
    });
    s.on('call.updated', () => refresh('calls', 'call-desk', 'me'));
    s.on('presence', () => refresh('me', 'directory'));
    s.on('followup.changed', () => refresh('follow-ups', 'calendar', 'call-desk', 'dashboard'));
    s.on('queue.changed', () => refresh('call-desk', 'leads'));
    s.on('monitor.changed', () => refresh('monitoring', 'dashboard'));
    s.on('pipeline.changed', () => refresh('deals', 'dashboard'));
    return () => { s.disconnect(); };
  }, [qc]);
  return <Online.Provider value={online}>{children}</Online.Provider>;
}
