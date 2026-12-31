'use client';
import { Badge, Button, buttonClass, Dialog, Empty, Field, Input, Select, Skeleton } from '@nexzware/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileText, History, Pencil, RefreshCw, Trash2, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, ApiError, uploadFile, useAct, useCan, useGet, useMe } from '@/lib/api';
import { DOC_NAME, fmtDateTime } from '@/lib/format';
import type { AttachmentRow, AttachmentVersion } from '@/lib/types';

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.docx,.xlsx';
const previewable = (mime: string) => /^(application\/pdf|image\/(png|jpeg))$/.test(mime);
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Documents of one enquiry: categories, upload progress, preview, rename, replace with versions. Files are served only after an access check. */
export function Documents({ leadId }: { leadId: string }) {
  const can = useCan(), { data: me } = useMe(), qc = useQueryClient(), { data } = useGet<AttachmentRow[]>(`leads/${leadId}/attachments`);
  const pick = useRef<HTMLInputElement>(null), swap = useRef<HTMLInputElement>(null), [category, setCategory] = useState('OTHER'), [progress, setProgress] = useState<{ name: string; pct: number }[]>([]);
  const [rename, setRename] = useState<AttachmentRow | null>(null), [versions, setVersions] = useState<AttachmentRow | null>(null), [replacing, setReplacing] = useState<AttachmentRow | null>(null), [view, setView] = useState<AttachmentRow | null>(null);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['leads'] }); void qc.invalidateQueries({ queryKey: ['students'] }); };
  const limit = me?.enquiry.uploadMb ?? 10;
  async function send(files: File[], path: (f: File) => string, cat?: string) {
    for (const f of files) {
      if (f.size > limit * 1024 * 1024) { toast.error(`${f.name} is larger than ${limit} MB.`); continue; }
      const form = new FormData(); if (cat) form.append('category', cat); form.append('file', f);
      setProgress((p) => [...p, { name: f.name, pct: 0 }]);
      try { await uploadFile(path(f), form, (pct) => setProgress((p) => p.map((x) => (x.name === f.name ? { ...x, pct } : x)))); toast.success(`${f.name} uploaded`); }
      catch (e) { toast.error(`${f.name}: ${(e as ApiError).message}`); }
      finally { setProgress((p) => p.filter((x) => x.name !== f.name)); }
    }
    refresh();
  }
  const drop = useAct((id: string) => api(`attachments/${id}`, { method: 'DELETE' }), { ok: 'File removed', onOk: refresh });
  const edit = can('leads.edit');
  return (
    <div className="space-y-4">
      {edit && <div className="flex flex-wrap items-end gap-2 rounded-xl border border-dashed p-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void send([...e.dataTransfer.files], () => `leads/${leadId}/attachments`, category); }}>
        <Field label="Category" className="w-52"><Select value={category} onChange={(e) => setCategory(e.target.value)}>{Object.entries(DOC_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Button onClick={() => pick.current?.click()}><Upload className="size-4" />Upload files</Button>
        <p className="basis-full text-xs text-muted sm:basis-auto">PDF, JPG, PNG, Word or Excel, up to {limit} MB each. You can also drop files here.</p>
        <input ref={pick} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose files" onChange={(e) => { void send([...(e.target.files ?? [])], () => `leads/${leadId}/attachments`, category); e.target.value = ''; }} />
        <input ref={swap} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose the new version" onChange={(e) => { const f = e.target.files?.[0]; if (f && replacing) void send([f], () => `attachments/${replacing.id}/replace`); setReplacing(null); e.target.value = ''; }} />
      </div>}
      {progress.length > 0 && <ul className="space-y-2">{progress.map((p) => <li key={p.name} className="text-sm"><span className="flex justify-between"><span className="truncate">{p.name}</span><span className="tnum text-muted">{p.pct}%</span></span><span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-subtle"><span className="block h-full bg-brand transition-[width]" style={{ width: `${p.pct}%` }} /></span></li>)}</ul>}
      {!data ? <Skeleton className="h-32" /> : !data.length ? <Empty icon={<FileText className="size-7" />} title="No documents yet">Resumes, certificates, conversion forms and receipts appear here.</Empty>
        : <ul className="divide-y rounded-xl border">{data.map((a) => <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
          <FileText className="size-5 shrink-0 text-muted" />
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{a.name}</span><span className="flex flex-wrap items-center gap-1.5 text-xs text-muted"><Badge className="h-5">{DOC_NAME[a.category] ?? a.category}</Badge>{a.version > 1 && <span>Version {a.version}</span>}<span>{size(a.size)}</span><span>{fmtDateTime(a.createdAt)}{a.uploadedBy && ` · ${a.uploadedBy.name}`}</span>{a.scanStatus === 'CLEAN' && <span className="text-ok-ink">Virus scan passed</span>}</span></span>
          <span className="flex gap-0.5">
            {previewable(a.mime) && <Button variant="ghost" size="icon-sm" aria-label={`Preview ${a.name}`} title="Preview" onClick={() => setView(a)}><Eye className="size-4" /></Button>}
            <a className={buttonClass({ variant: 'ghost', size: 'icon-sm' })} aria-label={`Download ${a.name}`} title="Download" href={`/api/v1/attachments/${a.id}`}><Download className="size-4" /></a>
            {a.version > 1 && <Button variant="ghost" size="icon-sm" aria-label={`Versions of ${a.name}`} title="Versions" onClick={() => setVersions(a)}><History className="size-4" /></Button>}
            {edit && <><Button variant="ghost" size="icon-sm" aria-label={`Rename ${a.name}`} title="Rename or change category" onClick={() => setRename(a)}><Pencil className="size-4" /></Button><Button variant="ghost" size="icon-sm" aria-label={`Replace ${a.name}`} title="Upload a new version" onClick={() => { setReplacing(a); swap.current?.click(); }}><RefreshCw className="size-4" /></Button><Button variant="ghost" size="icon-sm" aria-label={`Remove ${a.name}`} title="Remove" onClick={() => { if (confirm(`Remove ${a.name} and its earlier versions?`)) drop.mutate(a.id); }}><Trash2 className="size-4 text-muted" /></Button></>}
          </span>
        </li>)}</ul>}
      <RenameDialog item={rename} onClose={() => setRename(null)} onDone={refresh} />
      <VersionsDialog item={versions} onClose={() => setVersions(null)} />
      <Dialog wide open={!!view} onOpenChange={(o) => !o && setView(null)} title={view?.name ?? ''}>{view && (view.mime === 'application/pdf' ? <iframe title={view.name} src={`/api/v1/attachments/${view.id}?inline=1`} className="h-[70vh] w-full rounded-lg border" /> : <img src={`/api/v1/attachments/${view.id}?inline=1`} alt={view.name} className="mx-auto max-h-[70vh] rounded-lg" />)}</Dialog>
    </div>
  );
}
function RenameDialog({ item, onClose, onDone }: { item: AttachmentRow | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(''), [category, setCategory] = useState('OTHER');
  useEffect(() => { if (item) { setName(item.name); setCategory(item.category); } }, [item]);
  const save = useAct(() => api(`attachments/${item!.id}`, { method: 'PATCH', body: { name, category } }), { ok: 'File updated', onOk: () => { onDone(); onClose(); } });
  return <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title="Rename file" footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate()}>Save</Button></>}>
    <div className="space-y-3"><Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Category"><Select value={category} onChange={(e) => setCategory(e.target.value)}>{Object.entries(DOC_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field></div>
  </Dialog>;
}
function VersionsDialog({ item, onClose }: { item: AttachmentRow | null; onClose: () => void }) {
  const { data } = useGet<AttachmentVersion[]>(item ? `attachments/${item.id}/versions` : null);
  return <Dialog open={!!item} onOpenChange={(o) => !o && onClose()} title="File versions" description={item?.name}>{!data ? <Skeleton className="h-24" /> : <ul className="divide-y">{data.map((v) => <li key={v.id} className="flex items-center gap-3 py-2 text-sm"><span className="flex-1"><span className="font-medium">Version {v.version}</span>{v.current && <Badge tone="ok" className="ml-2">Current</Badge>}<span className="block text-xs text-muted">{v.name} · {fmtDateTime(v.createdAt)}</span></span><a className={buttonClass({ variant: 'outline', size: 'sm' })} href={`/api/v1/attachments/${v.id}`}><Download className="size-4" />Download</a></li>)}</ul>}</Dialog>;
}
