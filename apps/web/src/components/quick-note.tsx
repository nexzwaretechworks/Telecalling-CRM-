'use client';
import { Dialog } from '@nexzware/ui';
import Link from 'next/link';
import { useState } from 'react';
import { NoteEditor } from './note-editor';

/** The floating notepad: open it during a call, type, close. It saves as you type. */
export function QuickNote({ start, onClose }: { start: { id?: string; leadId?: string; leadName?: string }; onClose: () => void }) {
  const [id, setId] = useState(start.id);
  return (
    <Dialog side open onOpenChange={(o) => !o && onClose()} title="Quick Note" description={<>Saves while you type. All notes are in <Link href="/notes" onClick={onClose} className="text-brand-ink underline">Quick Notes</Link>.</>}>
      <NoteEditor noteId={id} leadId={start.leadId} leadName={start.leadName} onCreated={setId} autoFocus />
    </Dialog>
  );
}
