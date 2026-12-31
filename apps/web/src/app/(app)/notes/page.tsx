'use client';
import { Badge, Button, Card, cn, Empty, Segmented, Skeleton } from '@nexzware/ui';
import { NotebookPen, Paperclip, Pin, Plus } from 'lucide-react';
import { useState } from 'react';
import { useFilters, useGet } from '@/lib/api';
import { fmtRelative } from '@/lib/format';
import type { NotePage } from '@/lib/types';
import { NoteEditor, plain } from '@/components/note-editor';
import { SearchBox } from '@/components/lead-ui';

/** Quick Notes: the counsellor's notepad. Pinned first, then the latest. */
export default function NotesPage() {
  const [f, set] = useFilters(), scope = (f.scope as 'mine' | 'all') ?? 'mine';
  const { data, isLoading } = useGet<NotePage>(`notes?pageSize=100&scope=${scope}${f.search ? `&search=${encodeURIComponent(f.search)}` : ''}`);
  const [open, setOpen] = useState<string | 'new' | null>(f.id ?? null), [key, setKey] = useState(0);
  const pick = (id: string | 'new') => { setOpen(id); setKey((k) => k + 1); };
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Quick Notes</h1><p className="text-[13px] text-muted">Your notepad for calls and walk-ins. Saves as you type. Alt+N opens a note from any page.</p></div>
        <Button onClick={() => pick('new')}><Plus className="size-4" />New note</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(260px,360px)_1fr]">
        <Card className="flex min-h-0 flex-col lg:h-[calc(100dvh-190px)]">
          <div className="space-y-2 border-b p-3"><SearchBox value={f.search} onChange={(search) => set({ search })} placeholder="Search notes" /><Segmented size="sm" label="Which notes" value={scope} onChange={(s) => set({ scope: s })} options={[{ value: 'mine', label: 'My notes' }, { value: 'all', label: 'Shared with me too' }]} /></div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {isLoading ? <li className="space-y-2 p-3"><Skeleton className="h-14" /><Skeleton className="h-14" /></li> : !data?.items.length ? <li><Empty icon={<NotebookPen className="size-7" />} title={f.search ? 'No notes match' : 'No notes yet'}>Write down what customers ask while you talk to them.</Empty></li>
              : data.items.map((n) => <li key={n.id}><button type="button" onClick={() => pick(n.id)} className={cn('w-full border-b px-4 py-3 text-left hover:bg-subtle', open === n.id && 'bg-brand-soft')}>
                <span className="flex items-center gap-1.5"><span className="min-w-0 flex-1 truncate font-medium">{n.title || plain(n.body).split('\n')[0] || 'Untitled note'}</span>{n.pinned && <Pin className="size-3.5 shrink-0 text-brand" aria-label="Pinned" />}{n._count.attachments > 0 && <Paperclip className="size-3.5 shrink-0 text-muted" aria-label="Has files" />}</span>
                <span className="line-clamp-2 text-[13px] text-muted">{plain(n.body).slice(0, 160) || ' '}</span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">{fmtRelative(n.updatedAt)}{n.lead && <Badge tone="brand" className="h-5">{n.lead.code}</Badge>}{!n.isPrivate && <Badge className="h-5">Shared</Badge>}{scope === 'all' && n.owner && <span>· {n.owner.name}</span>}</span>
              </button></li>)}
          </ul>
        </Card>
        <Card className="p-4 lg:h-[calc(100dvh-190px)] lg:overflow-y-auto">
          {open ? <NoteEditor key={key} noteId={open === 'new' ? undefined : open} onCreated={(id) => { setOpen(id); set({ id }, true); }} autoFocus /> : <Empty icon={<NotebookPen className="size-7" />} title="Choose a note or start a new one" action={<Button onClick={() => pick('new')}><Plus className="size-4" />New note</Button>} />}
        </Card>
      </div>
    </div>
  );
}
