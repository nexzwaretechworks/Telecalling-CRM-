'use client';
import type { Outcome, Priority } from '@nexzware/shared';
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { api, useAct, useGet } from './api';
import type { ActiveCall } from './types';

export interface Draft { outcome: Outcome; notes: string; day: string; time: string; priority: Priority; remind: boolean; reason: string; value: string; language: string; duration: string; ownerId: string; location: string }
interface DeskState {
  drafts: Record<string, Partial<Draft>>; last: { id: string; leadId: string } | null; scenario: Scenario;
  setDraft: (leadId: string, d: Partial<Draft>) => void; clearDraft: (leadId: string) => void; setLast: (l: DeskState['last']) => void; forgetLeads: (leadIds: string[]) => void; setScenario: (s: Scenario) => void; reset: () => void;
}
export type Scenario = 'answer' | 'no_answer' | 'busy' | 'fail';
/** Unsaved Call Desk work. It lives in this tab only, survives page changes and reloads, and is cleared at sign-out. */
export const useDesk = create<DeskState>()(persist((set) => ({
  drafts: {}, last: null, scenario: 'answer',
  setDraft: (leadId, d) => set((s) => ({ drafts: { ...s.drafts, [leadId]: { ...s.drafts[leadId], ...d } } })),
  clearDraft: (leadId) => set((s) => { const drafts = { ...s.drafts }; delete drafts[leadId]; return { drafts }; }),
  setLast: (last) => set({ last }),
  // Deleted enquiries: drop their unsaved outcome drafts and the remembered last call, so nothing stale comes back.
  forgetLeads: (ids) => set((s) => { const drafts = { ...s.drafts }; for (const id of ids) delete drafts[id]; return { drafts, last: s.last && ids.includes(s.last.leadId) ? null : s.last }; }), setScenario: (scenario) => set({ scenario }), reset: () => set({ drafts: {}, last: null, scenario: 'answer' }),
}), { name: 'nx-desk', storage: createJSONStorage(() => sessionStorage), partialize: (s) => ({ drafts: s.drafts, last: s.last, scenario: s.scenario }) as DeskState }));

const WAITING = ['DIALING', 'RINGING', 'TRANSFERRING'];
export function useActiveCall(enabled = true) {
  const q = useGet<{ call: ActiveCall | null }>(enabled ? 'calls/active' : null, { refetchInterval: (x) => { const c = x.state.data?.call; return c ? (WAITING.includes(c.state) ? 2_000 : 15_000) : 30_000; }, staleTime: 0 });
  const call = q.data?.call ?? null, setLast = useDesk((s) => s.setLast), last = useDesk((s) => s.last);
  useEffect(() => { if (call?.leadId && call.id !== last?.id) setLast({ id: call.id, leadId: call.leadId }); }, [call, last, setLast]);
  return { call, loading: q.isPending && enabled, skew: q.data?.call ? q.dataUpdatedAt - new Date(q.data.call.serverNow).getTime() : 0 };
}
/** Seconds since the call connected, corrected for a browser clock that is wrong. */
export function useCallSeconds(call: ActiveCall | null, skew: number) {
  const [now, setNow] = useState(() => Date.now());
  const running = !!call?.connectedAt && !call.endedAt;
  useEffect(() => { if (!running) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [running]);
  if (!call?.connectedAt) return 0;
  return Math.max(0, Math.floor(((call.endedAt ? new Date(call.endedAt).getTime() : now - skew) - new Date(call.connectedAt).getTime()) / 1000));
}
export type Control = 'mute' | 'unmute' | 'hold' | 'resume' | 'end' | 'accept' | 'decline';
const refresh = ['calls', 'call-desk', 'me'];
export const useDismissCall = () => useAct<string, { call: ActiveCall | null }>((id) => api(`calls/${id}/dismiss`, { method: 'POST' }), { refresh, ok: 'Call closed' });
export const useControl = () => useAct<{ id: string; action: Control }, { call: ActiveCall | null }>(({ id, action }) => api(`calls/${id}/${action}`, { method: 'POST' }), { refresh });
export const useStartCall = () => useAct<{ leadId: string; callType?: 'PROMOTIONAL' | 'SERVICE' }, { id: string; warnings: string[] }>(
  ({ leadId, callType }) => api('calls', { body: { leadId, callType, idempotencyKey: crypto.randomUUID(), scenario: useDesk.getState().scenario } }),
  { refresh, ok: (r) => r.warnings[0], onOk: (r, v) => useDesk.getState().setLast({ id: r.id, leadId: v.leadId }) });
