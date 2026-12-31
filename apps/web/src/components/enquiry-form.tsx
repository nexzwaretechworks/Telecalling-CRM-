'use client';
/** Standalone enquiry form for nexzware.com. It has no CRM imports, so this one file can be copied into the website project. */
import { useState, type FormEvent } from 'react';

const consent = (org: string) => `I agree that ${org} may contact me by phone, email or WhatsApp about this enquiry.`;
const input = { width: '100%', padding: '10px 12px', border: '1px solid #c3ccdc', borderRadius: 10, font: 'inherit', background: '#fff', color: '#101828' } as const;
export function EnquiryForm({ apiUrl, siteKey, services, onDone, orgName = 'Nexzware' }: { apiUrl: string; siteKey: string; services: string[]; onDone?: () => void; orgName?: string }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle'), [error, setError] = useState(''), [fields, setFields] = useState<Record<string, string>>({});
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setState('busy'); setError(''); setFields({});
    const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? '').trim() || undefined, when = v('callback'), url = new URL(location.href), utm = Object.fromEntries([...url.searchParams].filter(([k]) => k.startsWith('utm_')).map(([k, x]) => [k.slice(4), x]));
    try {
      const res = await fetch(`${apiUrl}/api/v1/public/leads`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Site-Key': siteKey }, body: JSON.stringify({ name: v('name') ?? '', company: v('company'), phone: v('phone') ?? '', email: v('email'), service: v('service'), message: v('message'), preferredCallbackAt: when ? new Date(when).toISOString() : undefined, consent: { accepted: f.get('consent') === 'on', text: consent(orgName) }, sourcePage: url.origin + url.pathname, utm: Object.keys(utm).length ? utm : undefined, website: v('website') }) });
      const json = await res.json().catch(() => null);
      if (!res.ok) { if (Array.isArray(json?.error?.details)) setFields(Object.fromEntries(json.error.details.map((d: { path: string; message: string }) => [d.path.split('.')[0], d.message]))); throw new Error(json?.error?.message ?? 'Something went wrong. Please call us instead.'); }
      setState('done'); onDone?.();
    } catch (x) { setError(x instanceof Error ? x.message : 'Please try again.'); setState('idle'); }
  }
  if (state === 'done') return <p role="status" style={{ padding: 24, borderRadius: 14, background: '#e7f7ed', color: '#0f5f2c', fontWeight: 600 }}>Thank you. Our team will call you soon.</p>;
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <label style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>{label}<input name={name} style={{ ...input, marginTop: 6 }} aria-invalid={!!fields[name]} {...props} />{fields[name] && <span role="alert" style={{ color: '#b42318', fontSize: 13 }}>{fields[name]}</span>}</label>;
  return <form onSubmit={submit} noValidate style={{ display: 'grid', gap: 14 }}>
    {field('name', 'Name *', { autoComplete: 'name', maxLength: 120 })}{field('phone', 'Phone *', { type: 'tel', autoComplete: 'tel' })}{field('email', 'Email', { type: 'email', autoComplete: 'email' })}{field('company', 'Company', { autoComplete: 'organization' })}
    <label style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>Product / Service<select name="service" style={{ ...input, marginTop: 6 }} defaultValue=""><option value="">Not sure yet</option>{services.map((s) => <option key={s}>{s}</option>)}</select></label>
    {field('callback', 'Best time to call', { type: 'datetime-local' })}
    <label style={{ display: 'block', fontSize: 14, fontWeight: 500 }}>How can we help?<textarea name="message" rows={3} maxLength={2000} style={{ ...input, marginTop: 6 }} /></label>
    <div aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1, overflow: 'hidden' }}><input name="website" tabIndex={-1} autoComplete="off" /></div>
    <label style={{ display: 'flex', gap: 10, fontSize: 14, alignItems: 'flex-start' }}><input type="checkbox" name="consent" style={{ marginTop: 3 }} />{consent(orgName)}</label>{fields.consent && <p role="alert" style={{ color: '#b42318', fontSize: 13, margin: 0 }}>{fields.consent}</p>}
    {error && <p role="alert" style={{ color: '#b42318', fontSize: 14, margin: 0 }}>{error}</p>}
    <button type="submit" disabled={state === 'busy'} style={{ padding: '12px 20px', borderRadius: 10, border: 0, background: '#1246e8', color: '#fff', fontWeight: 600, font: 'inherit', cursor: 'pointer' }}>{state === 'busy' ? 'Sending…' : 'Talk to our experts'}</button></form>;
}
