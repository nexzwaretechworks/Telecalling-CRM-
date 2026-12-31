'use client';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Inbox, Loader2 } from 'lucide-react';
import { cloneElement, isValidElement, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes, type TableHTMLAttributes, type TdHTMLAttributes, type TextareaHTMLAttributes, type ThHTMLAttributes } from 'react';
import { twMerge } from 'tailwind-merge';

export const cn = (...v: ClassValue[]) => twMerge(clsx(v));

export const buttonClass = cva('inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] font-medium whitespace-nowrap transition-colors disabled:cursor-not-allowed disabled:opacity-50', {
  variants: {
    variant: {
      primary: 'bg-brand text-white hover:bg-brand-strong', outline: 'border border-line-strong bg-card text-ink hover:bg-subtle', ghost: 'text-ink hover:bg-subtle',
      soft: 'bg-brand-soft text-brand-ink hover:brightness-95', danger: 'bg-[#dc2626] text-white hover:brightness-90', link: 'text-brand-ink hover:underline', glass: 'border border-white/45 text-white hover:bg-white/10',
    },
    size: { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4 text-sm', lg: 'h-12 px-5 text-[15px] font-semibold', icon: 'size-10', 'icon-sm': 'size-8' },
  },
  compoundVariants: [{ variant: 'link', class: 'h-auto px-0' }],
  defaultVariants: { variant: 'primary', size: 'md' },
});
export function Button({ className, variant, size, loading, children, disabled, type = 'button', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonClass> & { loading?: boolean; ref?: React.Ref<HTMLButtonElement> }) {
  return <button type={type} className={cn(buttonClass({ variant, size }), className)} disabled={disabled || loading} aria-busy={loading || undefined} {...p}>{loading && <Loader2 className="size-4 animate-spin" aria-hidden />}{children}</button>;
}

const control = 'w-full rounded-[10px] border border-line-strong bg-card text-sm text-ink transition-colors hover:border-muted focus:border-brand focus:outline-2 focus:outline-offset-0 focus:outline-brand/25 disabled:cursor-not-allowed disabled:bg-subtle disabled:text-muted aria-[invalid=true]:border-bad';
export function Input({ className, ...p }: InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) { return <input className={cn(control, 'h-10 px-3', p.type === 'file' && 'py-2 file:mr-3 file:border-0 file:bg-transparent file:font-medium', className)} {...p} />; }
export function Textarea({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: React.Ref<HTMLTextAreaElement> }) { return <textarea className={cn(control, 'min-h-20 px-3 py-2', className)} {...p} />; }
export function Select({ className, wrapClass, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { wrapClass?: string; ref?: React.Ref<HTMLSelectElement> }) {
  return <span className={cn('relative block', wrapClass)}><select className={cn(control, 'h-10 appearance-none truncate pr-9 pl-3', className)} {...p}>{children}</select><ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" aria-hidden /></span>;
}
export function Checkbox({ label, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode; ref?: React.Ref<HTMLInputElement> }) {
  return <label className={cn('inline-flex min-h-6 cursor-pointer items-center gap-2.5 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-60', className)}><input type="checkbox" className="size-[18px] shrink-0 rounded accent-brand" {...p} />{label}</label>;
}
/** A labelled form control. The label, hint and error are tied to the control for screen readers. */
export function Field({ label, error, hint, required, children, className }: { label: string; error?: string; hint?: ReactNode; required?: boolean; children: ReactNode; className?: string }) {
  const id = useId();
  const el = isValidElement(children) ? (children as ReactElement<Record<string, unknown>>) : null;
  const fieldId = (el?.props.id as string | undefined) ?? id;
  const about = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className={cn('min-w-0', className)}>
      <label htmlFor={fieldId} className="mb-1.5 block text-[13px] font-medium">{label}{required && <span className="text-bad-ink"> *</span>}</label>
      {el ? cloneElement(el, { id: fieldId, 'aria-invalid': error ? true : undefined, 'aria-describedby': about, 'aria-required': required || undefined }) : children}
      {error ? <p id={`${id}-e`} role="alert" className="mt-1 text-[13px] text-bad-ink">{error}</p> : hint ? <p id={`${id}-h`} className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) { return <div className={cn('rounded-[14px] border border-line bg-card shadow-card', className)} {...p} />; }
export function CardHeader({ title, action, sub, className }: { title: ReactNode; action?: ReactNode; sub?: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-start justify-between gap-2 px-4 pt-4 pb-3', className)}><div className="min-w-0"><h2 className="text-base font-semibold">{title}</h2>{sub && <p className="text-[13px] text-muted">{sub}</p>}</div>{action}</div>;
}
export type Tone = 'neutral' | 'brand' | 'ok' | 'warn' | 'bad' | 'violet';
const TONES: Record<Tone, string> = { neutral: 'bg-subtle text-muted ring-1 ring-inset ring-line', brand: 'bg-brand-soft text-brand-ink', ok: 'bg-ok-soft text-ok-ink', warn: 'bg-warn-soft text-warn-ink', bad: 'bg-bad-soft text-bad-ink', violet: 'bg-violet-soft text-violet-ink' };
export function Badge({ tone = 'neutral', className, children }: { tone?: Tone; className?: string; children: ReactNode }) { return <span className={cn('inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium whitespace-nowrap', TONES[tone], className)}>{children}</span>; }

const PALETTE = ['bg-[#cfdcff] text-[#1246e8]', 'bg-[#e8dafd] text-[#6a1fd0]', 'bg-[#cdf3d8] text-[#0f7a37]', 'bg-[#fee0c4] text-[#9a3412]', 'bg-[#d5e4ff] text-[#0b3b9e]', 'bg-[#fdd2df] text-[#a8174a]'];
export function Avatar({ name, index, className }: { name: string; index?: number; className?: string }) {
  const i = index ?? [...name].reduce((a, c) => a + c.charCodeAt(0), 0);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
  return <span aria-hidden className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold', PALETTE[i % PALETTE.length], className)}>{initials || '?'}</span>;
}
export function Skeleton({ className }: { className?: string }) { return <div aria-hidden className={cn('animate-pulse rounded-[10px] bg-line/70', className)} />; }
export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return <div className="flex flex-col items-center gap-1.5 px-6 py-10 text-center"><span className="mb-1 text-muted">{icon ?? <Inbox className="size-7" />}</span><p className="font-medium">{title}</p>{children && <p className="max-w-sm text-[13px] text-muted">{children}</p>}{action && <div className="mt-3">{action}</div>}</div>;
}
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return <div role="alert"><Empty title="This could not be loaded" icon={<AlertTriangle className="size-7 text-bad" />} action={onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{message}</Empty></div>;
}
export function Progress({ value, label, tone = 'brand', className }: { value: number; label: string; tone?: 'brand' | 'ok' | 'warn' | 'bad'; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return <div role="progressbar" aria-label={label} aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} className={cn('h-2 overflow-hidden rounded-full bg-line', className)}><div className={cn('h-full rounded-full', { brand: 'bg-brand', ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad' }[tone])} style={{ width: `${v}%` }} /></div>;
}
export function Segmented<T extends string>({ value, onChange, options, label, size = 'md', className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; size?: 'sm' | 'md'; className?: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex rounded-[10px] border border-line-strong bg-card', className)}
      onKeyDown={(e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0; if (!d) return; e.preventDefault(); const i = (options.findIndex((o) => o.value === value) + d + options.length) % options.length; onChange(options[i]!.value); (e.currentTarget.children[i] as HTMLElement).focus(); }}>
      {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} tabIndex={o.value === value ? 0 : -1} onClick={() => onChange(o.value)}
        className={cn('-m-px flex-1 rounded-[10px] border border-transparent px-3 max-sm:px-2 font-medium whitespace-nowrap transition-colors', size === 'sm' ? 'h-8 text-[13px]' : 'h-10 text-sm', o.value === value ? 'border-brand bg-brand-soft font-semibold text-brand-ink' : 'text-ink hover:bg-subtle')}>{o.label}</button>)}
    </div>
  );
}

export function TableWrap({ children, className, label }: { children: ReactNode; className?: string; label?: string }) { return <div className={cn('relative overflow-x-auto', className)} tabIndex={0} role="region" aria-label={label ?? 'Table'}>{children}</div>; }
export function Table({ className, ...p }: TableHTMLAttributes<HTMLTableElement>) { return <table className={cn('w-full border-collapse text-sm', className)} {...p} />; }
export function Th({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) { return <th scope="col" className={cn('h-10 border-b bg-subtle px-3 text-left text-xs font-semibold whitespace-nowrap text-muted first:pl-4 last:pr-4', className)} {...p} />; }
export function Td({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) { return <td className={cn('border-b px-3 py-2.5 align-middle first:pl-4 last:pr-4', className)} {...p} />; }
export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px] text-muted">
      <span className="tnum">{total.toLocaleString('en-IN')} {total === 1 ? 'record' : 'records'}</span>
      <div className="flex items-center gap-2"><Button variant="outline" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="size-4" /></Button><span className="tnum">Page {page} of {Math.max(1, pages)}</span><Button variant="outline" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight className="size-4" /></Button></div>
    </div>
  );
}
export function PageHead({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{sub && <p className="text-[13px] text-muted">{sub}</p>}</div>{children && <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{children}</div>}</div>;
}
