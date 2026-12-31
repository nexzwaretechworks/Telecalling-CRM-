'use client';
import { buttonClass, Card, cn, PageHead, Skeleton } from '@nexzware/ui';
import { Building2, Clock, Headphones, Mail, MessageCircle, Phone, Send } from 'lucide-react';
import Link from 'next/link';
import { ContactCards, telegramHref, telHref } from '@/components/company';
import { brandOf } from '@/components/shell';
import { useCan, useMe } from '@/lib/api';

/** Company contacts, the same ones printed on documents. Edited in Settings → Company. */
export default function Contact() {
  const { data: me } = useMe(), can = useCan();
  if (!me) return <Skeleton className="h-96" />;
  const b = brandOf(me), wa = b.phone.replace(/\D/g, '');
  return (
    <>
      <PageHead title="Contact & support" sub={`How customers and staff reach ${b.name}`} />
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <Card className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center gap-4 border-b pb-5">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink"><Building2 className="size-7" aria-hidden /></span>
            <div className="min-w-0"><p className="text-2xl font-bold">{b.name}</p><p className="font-medium text-muted">Developer of {b.productName}</p></div>
          </div>
          <div className="mt-5"><ContactCards brand={b} /></div>
          {b.supportHours && <p className="mt-4 flex items-center gap-2 text-sm text-muted"><Clock className="size-4" aria-hidden />Office hours: {b.supportHours}</p>}
        </Card>
        <div className="space-y-3">
          <Card className="p-5">
            <h2 className="font-semibold">Reach us now</h2>
            <div className="mt-3 grid gap-2">
              {b.phone && <a className={cn(buttonClass({ variant: 'outline' }), 'justify-start')} href={telHref(b.phone)}><Phone aria-hidden />Call {b.phone}</a>}
              {wa.length >= 10 && <a className={cn(buttonClass({ variant: 'outline' }), 'justify-start')} href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden />WhatsApp</a>}
              {b.telegram && <a className={cn(buttonClass({ variant: 'outline' }), 'justify-start')} href={telegramHref(b.telegram)} target="_blank" rel="noopener noreferrer"><Send aria-hidden />Telegram</a>}
              {b.email && <a className={cn(buttonClass({ variant: 'outline' }), 'justify-start')} href={`mailto:${b.email}?subject=${encodeURIComponent(`${b.productName} support`)}`}><Mail aria-hidden />Email support</a>}
            </div>
          </Card>
          {can('tickets.view') && <Card className="p-5"><h2 className="font-semibold">Customer issues</h2><p className="mt-1 text-sm text-muted">Log a question or complaint from a customer so it is tracked to the end.</p><Link className={cn(buttonClass(), 'mt-3')} href="/support"><Headphones aria-hidden />Support tickets</Link></Card>}
          {can('settings.manage') && <p className="px-1 text-sm text-muted">These details come from <Link className="font-medium text-brand-ink underline-offset-4 hover:underline" href="/settings?tab=company">Settings → Company</Link> and appear on every PDF, export and the sign-in page.</p>}
        </div>
      </div>
    </>
  );
}
