'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input } from '@nexzware/ui';
import { loginInput } from '@nexzware/validation';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { useId, useState, type CSSProperties, type ReactNode } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { AppLogo } from '@/components/brand';
import { branding } from '@/lib/branding';
import { BrandStyle, CompanyFooter, telHref, type BrandInfo } from '@/components/company';
import { api, ApiError, useGet } from '@/lib/api';
import { COMPANY } from '@nexzware/shared';

type V = { email: string; password: string; code: string; remember: boolean };

// The sign-in page always uses the light palette from the brand guide.
const light = { '--brand': '#2563eb', '--brand-soft': '#dbeafe', '--brand-ink': '#1d4ed8', '--card': '#ffffff', '--subtle': '#f8fafc', '--line': '#e2e8f0', '--line-strong': '#cbd5e1', '--ink': '#0f172a', '--muted': '#64748b', '--bad-soft': '#fee2e2', '--bad-ink': '#b91c1c', '--ok-soft': '#dcfce7', '--ok-ink': '#15803d', colorScheme: 'light' } as CSSProperties;
const FALLBACK: BrandInfo = { ...COMPANY, supportHours: '', logo: null, favicon: null };

function Labelled({ label, error, children, trailing }: { label: string; error?: string; children: (id: string, describedBy?: string) => ReactNode; trailing?: ReactNode }) {
  const id = useId(), errId = `${id}-err`;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">{label}</label>
      <div className="relative">{children(id, error ? errId : undefined)}{trailing && <span className="absolute top-1/2 right-1.5 -translate-y-1/2">{trailing}</span>}</div>
      {error && <p id={errId} className="mt-1.5 text-[13px] text-bad-ink">{error}</p>}
    </div>
  );
}

export default function Login() {
  const { register, handleSubmit, formState: { errors } } = useForm<V>({ defaultValues: { email: '', password: '', code: '', remember: false }, resolver: zodResolver(loginInput) as unknown as Resolver<V> });
  const [error, setError] = useState(''), [mfa, setMfa] = useState(false), [show, setShow] = useState(false), [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false), [who, setWho] = useState(''), [sent, setSent] = useState(''), [sending, setSending] = useState(false);
  const { data } = useGet<BrandInfo>('public/brand', { staleTime: 300_000, retry: false }), brand = data ?? FALLBACK;
  const enter = async (v: V) => {
    setBusy(true); setError('');
    try {
      await api('auth/login', { body: v });
      const next = new URLSearchParams(location.search).get('next');
      // Only paths on this site are followed, so a crafted link cannot send someone elsewhere after sign-in.
      location.href = next && /^\/(?![/\\])/.test(next) ? next : '/overview';
    } catch (e) { const x = e as ApiError; if (x.code === 'MFA_REQUIRED') setMfa(true); setError(x.message); setBusy(false); }
  };
  const ask = async () => {
    if (!who.trim()) { setError('Enter your email or employee ID'); return; }
    setSending(true); setError('');
    try { await api('auth/forgot-password', { body: { email: who.trim() } }); setSent('Your request has been sent. If an account matches, an administrator will share a reset link with you. The link works once and expires in one hour.'); } catch (e) { setError((e as ApiError).message); } finally { setSending(false); }
  };
  const input = 'h-11 rounded-lg border-line-strong bg-white text-[15px]';

  return (
    <main style={light} className="flex min-h-dvh flex-col items-center justify-center bg-[#f8fafc] px-4 py-10 font-sans text-ink">
      <div className="w-full max-w-[400px]">
        <div className="mb-7 flex justify-center">
          <AppLogo logo={brand.logo} productName={brand.productName} height={42} theme="light" />
        </div>
        <div className="rounded-xl border border-line bg-white p-6 shadow-sm sm:p-8">
          {forgot ? <>
            <h1 className="text-xl font-semibold">Reset your password</h1>
            <p className="mt-1 text-sm text-muted">Enter your email or employee ID. An administrator will send you a reset link.</p>
            {sent ? <p role="status" className="mt-5 rounded-lg bg-ok-soft px-3 py-2.5 text-sm text-ok-ink">{sent}</p> : <form noValidate className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
              {error && <p role="alert" className="rounded-lg bg-bad-soft px-3 py-2.5 text-sm text-bad-ink">{error}</p>}
              <Labelled label="Email or employee ID">{(id) => <Input id={id} autoComplete="username" value={who} onChange={(e) => setWho(e.target.value)} className={input} autoFocus />}</Labelled>
              <Button type="submit" loading={sending} className="h-11 w-full">Request reset link</Button>
            </form>}
            <button type="button" onClick={() => { setForgot(false); setError(''); setSent(''); }} className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"><ArrowLeft className="size-4" />Back to sign in</button>
          </> : <>
            <h1 className="text-xl font-semibold">Welcome Back</h1>
            <p className="mt-1 text-sm text-muted">Sign in to your account</p>
            <form noValidate className="mt-5 space-y-4" onSubmit={handleSubmit(enter)}>
              {error && <p role="alert" className={`rounded-lg px-3 py-2.5 text-sm ${mfa && error.startsWith('Enter') ? 'bg-brand-soft text-brand-ink' : 'bg-bad-soft text-bad-ink'}`}>{error}</p>}
              <Labelled label="Email or employee ID" error={errors.email?.message}>{(id, d) => <Input id={id} autoComplete="username" aria-invalid={!!errors.email} aria-describedby={d} {...register('email')} className={input} />}</Labelled>
              <Labelled label="Password" error={errors.password?.message} trailing={<button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="rounded-md p-2 text-muted hover:bg-subtle hover:text-ink">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button>}>
                {(id, d) => <Input id={id} type={show ? 'text' : 'password'} autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby={d} {...register('password')} className={`${input} pr-12`} />}
              </Labelled>
              {mfa && <Labelled label="Authenticator code" error={errors.code?.message}>{(id, d) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus aria-invalid={!!errors.code} aria-describedby={d} {...register('code')} className={`${input} tnum tracking-[0.3em]`} />}</Labelled>}
              <div className="flex items-center justify-between gap-3 text-sm">
                <label className="inline-flex cursor-pointer items-center gap-2"><input type="checkbox" className="size-4 accent-[#2563eb]" {...register('remember')} />Remember me</label>
                <button type="button" onClick={() => { setForgot(true); setError(''); }} className="font-medium text-brand-ink hover:underline">Forgot password?</button>
              </div>
              <Button type="submit" loading={busy} className="h-11 w-full text-[15px]">Sign In</Button>
            </form>
          </>}
        </div>
        <p className="mt-5 text-center text-sm text-muted">Need help? <a className="font-medium text-brand-ink hover:underline" href={`mailto:${brand.email || branding.email}?subject=${encodeURIComponent(`${brand.productName} sign-in help`)}`}>Contact Support</a>{(brand.phone || branding.phone) && <> or call <a className="tnum font-medium whitespace-nowrap text-brand-ink hover:underline" href={telHref(brand.phone || branding.phone)}>{brand.phone || branding.phone}</a></>}</p>
        <CompanyFooter brand={brand} className="mt-6" />
      </div>
      <BrandStyle brand={brand} />
    </main>
  );
}
