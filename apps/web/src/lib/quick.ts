'use client';
import { create } from 'zustand';

/** The quick drawers any page can open: Quick Add Enquiry and Quick Note. */
export interface EnquiryPrefill { name?: string; phone?: string; remarks?: string; noteId?: string }
interface QuickState {
  enquiry: EnquiryPrefill | null; note: { id?: string; leadId?: string; leadName?: string } | null;
  openEnquiry: (p?: EnquiryPrefill) => void; closeEnquiry: () => void;
  openNote: (n?: { id?: string; leadId?: string; leadName?: string }) => void; closeNote: () => void;
}
export const useQuick = create<QuickState>((set) => ({
  enquiry: null, note: null,
  openEnquiry: (p = {}) => set({ enquiry: p }), closeEnquiry: () => set({ enquiry: null }),
  openNote: (n = {}) => set({ note: n }), closeNote: () => set({ note: null }),
}));
