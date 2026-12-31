'use client';
import { X } from 'lucide-react';
import { Dialog as D, DropdownMenu as M, Popover as P } from 'radix-ui';
import { useRef, type ReactNode } from 'react';
import { Button, cn } from './base';

export function Dialog({ open, onOpenChange, title, description, children, footer, wide, side, dismissible = true, className, footerClass }: { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; wide?: boolean; side?: boolean; dismissible?: boolean; className?: string; footerClass?: string }) {
  const back = useRef<HTMLElement | null>(null); // Dialogs here open without a Radix trigger, so focus is handed back by us.
  const hold = (e: Event) => { if (!dismissible) e.preventDefault(); };
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="animate-in fixed inset-0 z-50 bg-[#06142f]/50" />
        <D.Content {...(description ? {} : { 'aria-describedby': undefined })} onOpenAutoFocus={() => { back.current = document.activeElement as HTMLElement | null; }} onCloseAutoFocus={(e) => { e.preventDefault(); if (back.current?.isConnected) back.current.focus(); }} onEscapeKeyDown={hold} onPointerDownOutside={(e) => { if (!dismissible || (e.target as HTMLElement).closest('[data-sonner-toaster]')) e.preventDefault(); }}
          className={cn('animate-in fixed z-50 flex flex-col bg-card text-ink shadow-pop outline-none', side ? 'inset-y-0 right-0 w-full max-w-xl' : 'top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl', !side && (wide ? 'max-w-3xl' : 'max-w-lg'), className)}>
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3"><div className="min-w-0"><D.Title className="text-lg font-semibold">{title}</D.Title>{description && <D.Description asChild><div className="mt-0.5 text-[13px] text-muted">{description}</div></D.Description>}</div>
            {dismissible && <D.Close asChild><Button variant="ghost" size="icon-sm" aria-label="Close"><X className="size-4" /></Button></D.Close>}</div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1 pb-5">{children}</div>
          {footer && <div className={cn('flex flex-wrap justify-end gap-2 border-t px-5 py-3', footerClass)}>{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
const pop = 'animate-in z-50 rounded-xl border bg-card text-ink shadow-pop outline-none';
export function Menu({ trigger, children, align = 'end', className }: { trigger: ReactNode; children: ReactNode; align?: 'start' | 'end' | 'center'; className?: string }) {
  return <M.Root modal={false}><M.Trigger asChild>{trigger}</M.Trigger><M.Portal><M.Content align={align} sideOffset={6} collisionPadding={8} className={cn(pop, 'max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-48 overflow-y-auto p-1.5', className)}>{children}</M.Content></M.Portal></M.Root>;
}
export function MenuItem({ tone, className, ...p }: M.DropdownMenuItemProps & { tone?: 'bad' }) { return <M.Item className={cn('flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none data-disabled:cursor-not-allowed data-disabled:opacity-50 data-highlighted:bg-subtle [&_svg]:size-4 [&_svg]:shrink-0', tone === 'bad' && 'text-bad-ink', className)} {...p} />; }
export const MenuLabel = ({ children }: { children: ReactNode }) => <M.Label className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted">{children}</M.Label>;
export const MenuLine = () => <M.Separator className="my-1.5 h-px bg-line" />;
export function Popover({ trigger, children, open, onOpenChange, align = 'end', label, className }: { trigger: ReactNode; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; align?: 'start' | 'end' | 'center'; label: string; className?: string }) {
  return <P.Root open={open} onOpenChange={onOpenChange}><P.Trigger asChild>{trigger}</P.Trigger><P.Portal><P.Content align={align} sideOffset={6} collisionPadding={8} aria-label={label} className={cn(pop, 'max-w-[calc(100vw-1rem)]', className)}>{children}</P.Content></P.Portal></P.Root>;
}
