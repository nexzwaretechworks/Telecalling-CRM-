import type { MetadataRoute } from 'next';
import { branding } from '@/lib/branding';

/** Lets phones and desktops install the CRM as an app, with its own name and icon. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: branding.appName, short_name: branding.appName, description: `${branding.appName}: enquiries, follow-ups and conversions`,
    start_url: '/overview', scope: '/', display: 'standalone', background_color: '#f8fafc', theme_color: '#ffffff',
    icons: [
      { src: '/branding/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/branding/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/branding/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
