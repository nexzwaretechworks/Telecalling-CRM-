'use client';
import { cn } from '@nexzware/ui';
import { Globe, Mail, MapPin, Phone, Send } from 'lucide-react';
import { branding } from '@/lib/branding';
import Link from 'next/link';
import { useEffect } from 'react';

/** The company details every page can show. Comes from Settings → Company, through /auth/me or /public/brand. */
export interface BrandInfo { name: string; productName: string; tagline: string; website: string; phone: string; telegram: string; email: string; address: string; location: string; supportHours: string; primaryColor: string; accentColor: string; logo?: string | null; favicon?: string | null }
const DEFAULT_COLOR = '#2563eb';
export const telHref = (v: string) => `tel:${v.replace(/[^\d+]/g, '')}`;
export const telegramHref = (v: string) => (/^@?[a-z][\w]{3,}$/i.test(v) ? `https://t.me/${v.replace(/^@/, '')}` : `https://t.me/${v.replace(/[^\d+]/g, '')}`);
export const siteLabel = (v: string) => v.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** Favicon and brand colour from the company settings. Dark mode keeps its own tuned palette. */
export function BrandStyle({ brand }: { brand: Pick<BrandInfo, 'primaryColor' | 'favicon' | 'name' | 'productName'> }) {
  useEffect(() => {
    if (!brand.favicon) return;
    let link = document.querySelector<HTMLLinkElement>('link[data-brand-icon]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; link.dataset.brandIcon = ''; document.head.appendChild(link); }
    link.href = `/api/v1/public/brand/favicon?v=${brand.favicon}`;
  }, [brand.favicon]);
  const c = brand.primaryColor.toLowerCase();
  if (c === DEFAULT_COLOR || !/^#[0-9a-f]{6}$/.test(c)) return null;
  return <style>{`:root:not(.dark){--brand:${c};--brand-ink:${c};--brand-strong:color-mix(in srgb,${c} 82%,black);--brand-soft:color-mix(in srgb,${c} 12%,white)}`}</style>;
}

/** The product's © line and the development credit. Contact details live on the Contact & support page. */
export function CompanyFooter({ brand, className, contactLink }: { brand: BrandInfo; className?: string; contactLink?: boolean }) {
  const link = 'rounded font-medium underline-offset-4 hover:text-brand-ink hover:underline';
  const developer = branding.developer, site = branding.developerWebsite;
  return (
    <footer className={cn('text-center text-xs leading-relaxed text-muted', className)}>
      <p>© {new Date().getFullYear()} {brand.productName || branding.appName}. All rights reserved.</p>
      <p className="flex flex-wrap items-center justify-center gap-x-2">
        <span>Developed by <a className={link} href={site} target="_blank" rel="noopener noreferrer">{developer}</a></span>
        {contactLink && <><span aria-hidden>·</span><Link className={link} href="/contact">Contact support</Link></>}
      </p>
    </footer>
  );
}

/** Each way to reach the company, as a list of cards. */
export function ContactCards({ brand }: { brand: BrandInfo }) {
  const rows = [
    brand.phone && { icon: Phone, label: 'Phone', value: brand.phone, href: telHref(brand.phone) },
    brand.telegram && { icon: Send, label: 'Telegram', value: brand.telegram, href: telegramHref(brand.telegram) },
    brand.email && { icon: Mail, label: 'Email', value: brand.email, href: `mailto:${brand.email}` },
    brand.website && { icon: Globe, label: 'Website', value: siteLabel(brand.website), href: brand.website },
    brand.address && { icon: MapPin, label: 'Office', value: brand.address, href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(brand.address)}` },
  ].filter(Boolean) as { icon: typeof Phone; label: string; value: string; href: string }[];
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {rows.map((r) => (
        <li key={r.label}>
          <a href={r.href} target={r.href.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="flex h-full items-start gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-brand hover:bg-brand-soft/40">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand-ink"><r.icon className="size-5" aria-hidden /></span>
            <span className="min-w-0"><span className="block text-xs font-semibold tracking-wide text-muted uppercase">{r.label}</span><span className="mt-0.5 block font-medium break-words">{r.value}</span></span>
          </a>
        </li>
      ))}
    </ul>
  );
}
