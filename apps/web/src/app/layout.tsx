import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { branding } from '@/lib/branding';
import './globals.css';

export const metadata: Metadata = {
  title: { default: branding.appName, template: `%s · ${branding.appName}` }, description: `${branding.appName}: enquiries, follow-ups and conversions`, robots: { index: false },
  icons: { icon: [16, 32, 48].map((s) => ({ url: `/branding/favicon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png' })), apple: '/branding/apple-touch-icon.png' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#121b2d' }] };
const noFlash = `try{if(localStorage.getItem('nx-theme')==='dark')document.documentElement.classList.add('dark')}catch{}`;
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: noFlash }} /></head><body><Providers>{children}</Providers></body></html>;
}
