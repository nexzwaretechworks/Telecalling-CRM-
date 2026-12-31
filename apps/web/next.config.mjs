import path from 'node:path';

const api = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
/**
 * Content Security Policy for production builds. Everything the CRM loads comes from its own address: files, recordings
 * and the live-update socket go through the API on the same origin; document previews are framed from it too. Next.js needs inline scripts for its bootstrap and
 * the brand colour is an inline style. Development is left without it, because hot reload uses eval.
 */
const csp = [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "media-src 'self' blob:", "font-src 'self' data:", "connect-src 'self' wss: ws:", "worker-src 'self'", "manifest-src 'self'",
  "frame-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
const production = process.env.NODE_ENV === 'production';
/** @type {import('next').NextConfig} */
export default {
  transpilePackages: ['@nexzware/ui'],
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  // Same-origin API calls keep the session cookie first-party. Nginx does this in production.
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
  headers: async () => [{ source: '/:path*', headers: [{ key: 'X-Frame-Options', value: 'DENY' }, { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' }, ...(production ? [{ key: 'Content-Security-Policy', value: csp }] : [])] }],
  productionBrowserSourceMaps: false,
};
