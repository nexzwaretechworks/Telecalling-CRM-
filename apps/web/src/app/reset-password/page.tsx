'use client';
import { Button, Input } from '@nexzware/ui';
import { CheckCircle2, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { Suspense, useEffect, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';

const light = { '--brand': '#2563eb', '--brand-soft': '#dbeafe', '--brand-ink': '#1d4ed8', '--card': '#ffffff', '--line': '#e2e8f0', '--line-strong': '#cbd5e1', '--ink': '#0f172a', '--muted': '#64748b', '--bad-soft': '#fee2e2', '--bad-ink': '#b91c1c', colorScheme: 'light' } as CSSProperties;

function Reset() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'checking' | 'ready' | 'bad' | 'done'>('checking'), [name, setName] = useState(''), [error, setError] = useState('');
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!token) { setState('bad'); setError('This link is incomplete. Ask an administrator for a new one.'); return; }
    api<{ name: string }>(`auth/reset-password/${encodeURIComponent(token)}`).then((r) => { setName(r.name); setState('ready'); }).catch((e: ApiError) => { setError(e.message); setState('bad'); });
  }, [token]);
  const save = async () => {
    if (pw.length < 10) { setError('Use at least 10 characters.'); return; }
    if (pw !== pw2) { setError('The two passwords do not match.'); return; }
    setBusy(true); setError('');
    try { await api('auth/reset-password', { body: { token, password: pw } }); setState('done'); } catch (e) { setError((e as ApiError).message); } finally { setBusy(false); }
  };
  const input = 'h-11 rounded-lg border-line-strong bg-white text-[15px]';
  return (
    <div className="rounded-xl border border-line bg-white p-6 shadow-sm sm:p-8">
      <h1 className="text-xl font-semibold">Set a new password</h1>
      {state === 'checking' && <p className="mt-3 text-sm text-muted">Checking your link…</p>}
      {state === 'bad' && <><p role="alert" className="mt-4 rounded-lg bg-bad-soft px-3 py-2.5 text-sm text-bad-ink">{error}</p><Link href="/login" className="mt-5 inline-block text-sm font-medium text-brand-ink hover:underline">Back to sign in</Link></>}
      {state === 'done' && <div className="mt-4 flex flex-col items-center gap-2 text-center"><CheckCircle2 className="size-10 text-[#16a34a]" /><p className="font-medium">Your password has been changed.</p><p className="text-sm text-muted">You were signed out on every device. Sign in with the new password.</p><Link href="/login" className="mt-3 text-sm font-medium text-brand-ink hover:underline">Go to sign in</Link></div>}
      {state === 'ready' && <form noValidate className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <p className="text-sm text-muted">For {name}. Use at least 10 characters.</p>
        {error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2.5 text-sm text-bad-ink">{error}</p>}
        <div><label htmlFor="pw" className="mb-1.5 block text-sm font-medium">New password</label><div className="relative"><Input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className={`${input} pr-12`} /><button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-md p-2 text-muted">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></div></div>
        <div><label htmlFor="pw2" className="mb-1.5 block text-sm font-medium">Confirm new password</label><Input id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className={input} /></div>
        <Button type="submit" loading={busy} className="h-11 w-full">Change password</Button>
      </form>}
    </div>
  );
}
export default function ResetPassword() {
  return <main style={light} className="flex min-h-dvh items-center justify-center bg-[#f8fafc] px-4 py-10 text-ink"><div className="w-full max-w-[400px]"><Suspense><Reset /></Suspense></div></main>;
}
