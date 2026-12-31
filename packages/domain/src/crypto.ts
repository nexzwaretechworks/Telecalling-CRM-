import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '@nexzware/config';

const key = (purpose: string) => Buffer.from(hkdfSync('sha256', env().SESSION_SECRET, 'nexzware', purpose, 32));
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** AES-256-GCM. Used for MFA secrets and provider credentials at rest. */
export function encrypt(plain: string): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key('encrypt'), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function decrypt(data: string): string {
  const b = Buffer.from(data, 'base64'), d = createDecipheriv('aes-256-gcm', key('encrypt'), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

/** Short-lived signed payloads: file links and AI confirmations. */
export function signPayload(payload: object, ttlSeconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString('base64url');
  return `${body}.${createHmac('sha256', key('sign')).update(body).digest('base64url')}`;
}
export function verifyPayload<T>(token: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', key('sign')).update(body).digest(), got = Buffer.from(sig, 'base64url');
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { exp: number };
  return data.exp > Date.now() / 1000 ? data : null;
}

// RFC 6238 time-based one-time passwords
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret(): string { return Array.from(randomBytes(32), (b) => B32[b % 32]).join(''); }
export function totp(secret: string, at = Date.now(), step = 0): string {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const k = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000) + step));
  const h = createHmac('sha1', k).update(counter).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const verifyTotp = (secret: string, code: string, at = Date.now()) => [-1, 0, 1].some((s) => timingSafeEqual(Buffer.from(totp(secret, at, s)), Buffer.from(code.padStart(6).slice(0, 6))));
