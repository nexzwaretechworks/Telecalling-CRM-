// Builds every logo and icon file from the original Telecalling CRM logo.
// Usage: node apps/web/scripts/brand-assets.mjs [source.png]   (default: apps/web/branding/telecalling-crm-logo-source.png)
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const web = path.resolve(import.meta.dirname, '..');
const src = process.argv[2] ?? path.join(web, 'branding/telecalling-crm-logo-source.png');
const out = path.join(web, 'public/branding');
fs.mkdirSync(out, { recursive: true });

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
const kind = (r, g, b) => (g > r + 40 && g > 90 ? 'teal' : b > r + 60 && b > g + 60 ? 'blue' : 'navy');

// The drawn area, and the handset alone (the teal shape on the left).
const box = (pred) => { let x0 = W, y0 = H, x1 = 0, y1 = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (data[i + 3] > 16 && pred(data[i], data[i + 1], data[i + 2])) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } } return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }; };
const all = box(() => true), hand = box((r, g, b) => kind(r, g, b) === 'teal');
const pad = (b, p) => ({ left: Math.max(0, b.left - p), top: Math.max(0, b.top - p), width: Math.min(W - Math.max(0, b.left - p), b.width + 2 * p), height: Math.min(H - Math.max(0, b.top - p), b.height + 2 * p) });

// Light theme: the logo as designed, trimmed. Dark theme: the navy wordmark turns near-white and "CRM" a lighter blue, so both stay readable on a dark background.
const dark = Buffer.from(data);
for (let i = 0; i < dark.length; i += 4) {
  if (!dark[i + 3]) continue;
  const k = kind(dark[i], dark[i + 1], dark[i + 2]);
  if (k === 'navy') { dark[i] = 241; dark[i + 1] = 245; dark[i + 2] = 249; } else if (k === 'blue') { dark[i] = 120; dark[i + 1] = 148; dark[i + 2] = 255; }
}
const word = pad(all, 12);
await sharp(data, { raw: info }).extract(word).resize({ width: 1200 }).png({ compressionLevel: 9 }).toFile(path.join(out, 'telecalling-crm-logo.png'));
await sharp(dark, { raw: info }).extract(word).resize({ width: 1200 }).png({ compressionLevel: 9 }).toFile(path.join(out, 'telecalling-crm-logo-dark.png'));

// The handset, centred on a square. Transparent for the app; on white with room around it for installed-app and Apple icons.
const handset = await sharp(data, { raw: info }).extract(pad(hand, 4)).png().toBuffer();
const square = async (size, scale, bg) => { const inner = Math.round(size * scale); const icon = await sharp(handset).resize({ width: inner, height: inner, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer(); return sharp({ create: { width: size, height: size, channels: 4, background: bg } }).composite([{ input: icon, gravity: 'center' }]).png({ compressionLevel: 9 }); };
const clear = { r: 0, g: 0, b: 0, alpha: 0 }, white = { r: 255, g: 255, b: 255, alpha: 1 };
await (await square(512, 0.92, clear)).toFile(path.join(out, 'telecalling-crm-icon.png'));
for (const s of [16, 32, 48]) await (await square(s, 1, clear)).toFile(path.join(out, `favicon-${s}.png`));
for (const s of [192, 512]) await (await square(s, 0.8, white)).toFile(path.join(out, `icon-${s}.png`));
await (await square(512, 0.6, white)).toFile(path.join(out, 'icon-maskable-512.png'));
await (await square(180, 0.8, white)).toFile(path.join(out, 'apple-touch-icon.png'));
console.log('Wrote', fs.readdirSync(out).join(', '), `· wordmark ${word.width}x${word.height}, handset ${hand.width}x${hand.height}`);
