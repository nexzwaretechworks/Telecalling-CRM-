'use client';
import { cn, Empty, ErrorState, Pager, Skeleton, Table, TableWrap, Td, Th } from '@nexzware/ui';
import type { ReactNode } from 'react';

export interface Col<T> { head: string; cell: (r: T) => ReactNode; right?: boolean; className?: string; srHead?: boolean }
/** One table for every simple list: loading, empty, error, paging and a keyboard-reachable first column. */
export function DataTable<T extends { id: string }>({ label, cols, rows, onOpen, empty = 'Nothing here yet', emptyBody, error, onRetry, page, onPage }: { label: string; cols: Col<T>[]; rows?: T[]; onOpen?: (r: T) => void; empty?: string; emptyBody?: ReactNode; error?: { message: string } | null; onRetry?: () => void; page?: { page: number; pages: number; total: number }; onPage?: (p: number) => void }) {
  if (error) return <ErrorState message={error.message} onRetry={onRetry} />;
  if (!rows) return <div className="space-y-2 p-4">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-11" />)}</div>;
  if (!rows.length) return <Empty title={empty}>{emptyBody}</Empty>;
  return <><TableWrap label={label}><Table><thead><tr>{cols.map((c) => <Th key={c.head} className={cn(c.right && 'text-right')}>{c.srHead ? <span className="sr-only">{c.head}</span> : c.head}</Th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={r.id} className={cn(onOpen && 'cursor-pointer hover:bg-subtle')} onClick={(e) => { if (onOpen && !(e.target as HTMLElement).closest('a,button,select,input,label')) onOpen(r); }}>{cols.map((c, i) => <Td key={c.head} className={cn(c.right && 'tnum text-right whitespace-nowrap', i === 0 && !c.right && 'min-w-[9.5rem]', c.className)}>{i === 0 && onOpen ? <button type="button" className="text-left font-medium hover:text-brand-ink" onClick={() => onOpen(r)}>{c.cell(r)}</button> : c.cell(r)}</Td>)}</tr>)}</tbody></Table></TableWrap>
    {page && onPage && <Pager page={page.page} pages={page.pages} total={page.total} onPage={onPage} />}</>;
}
export const Two = ({ a, b }: { a: ReactNode; b?: ReactNode }) => <span className="block min-w-0">{a}{b && <span className="block text-xs font-normal text-muted">{b}</span>}</span>;
export const Rows = ({ items }: { items: [string, ReactNode][] }) => <dl className="space-y-2 text-sm">{items.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-32 shrink-0 text-muted">{k}</dt><dd className="min-w-0 font-medium break-words">{v}</dd></div>)}</dl>;
