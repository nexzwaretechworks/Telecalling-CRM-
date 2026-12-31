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
import { CrystalBackground } from '@/components/login/crystal-background';
import { api, ApiError, useGet } from '@/lib/api';
import { COMPANY } from '@nexzware/shared';
import './login.css';

type V = { email: string; password: string; code: string; remember: boolean };

// The sign-in page always uses the light palette from the brand guide.
const light = { '--brand': '#2563eb', '--brand-soft': '#dbeafe', '--brand-ink': '#1d4ed8', '--card': '#ffffff', '--subtle': '#f8fafc', '--line': '#e2e8f0', '--line-strong': '#cbd5e1', '--ink': '#0f172a', '--muted': '#64748b', '--bad-soft': '#fee2e2', '--bad-ink': '#b91c1c', '--ok-soft': '#dcfce7', '--ok-ink': '#15803d', colorScheme: 'light' } as CSSProperties;
const FALLBACK: BrandInfo = { ...COMPANY, supportHours: '', logo: null, favicon: null };

const input = 'h-[52px] sm:h-[54px] rounded-[10px] border-[#D1D5DB] bg-white px-4 text-base text-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] duration-200 placeholder:text-[#94A3B8] hover:border-[#B6BCC6] focus-visible:border-[#2563EB] focus-visible:ring-4 focus-visible:ring-[#2563EB]/15 focus-visible:outline-none motion-reduce:transition-none';
const primary = 'h-[52px] sm:h-14 w-full rounded-[10px] bg-[#2563EB] text-base font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.08),0_8px_18px_-8px_rgba(37,99,235,0.6)] transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-px hover:bg-[#1D4ED8] hover:shadow-[0_2px_4px_rgba(15,23,42,0.08),0_14px_26px_-10px_rgba(37,99,235,0.65)] active:translate-y-0 active:scale-[0.99] focus-visible:ring-4 focus-visible:ring-[#2563EB]/30 focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:translate-y-0';
const link = 'rounded-sm font-semibold text-[#2563EB] underline-offset-4 hover:text-[#1D4ED8] hover:underline focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:outline-none';

function Labelled({ label, error, children, trailing }: { label: string; error?: string; children: (id: string, describedBy?: string) => ReactNode; trailing?: ReactNode }) {
  const id = useId(), errId = `${id}-err`;
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[15px] font-semibold sm:text-[17px] text-[#0F172A]">{label}</label>
      <div className="relative">{children(id, error ? errId : undefined)}{trailing && <span className="absolute top-1/2 right-1.5 -translate-y-1/2">{trailing}</span>}</div>
      {error && <p id={errId} className="mt-1.5 text-[13px] font-medium text-bad-ink">{error}</p>}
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

  return (
    <main style={light} className="nx-login relative isolate flex min-h-dvh flex-col items-center justify-center overflow-x-hidden bg-[#F8FAFC] px-4 pt-16 pb-10 text-[#0F172A] sm:py-12">
      <CrystalBackground />
      <div className="nx-login-fade relative z-10 w-full max-w-[460px] sm:max-w-[518px]">
        {/* A soft white halo behind the column keeps the footer text readable where the cylinders pass underneath. */}
        <div aria-hidden className="pointer-events-none absolute -inset-x-20 -top-12 -bottom-32 -z-10 bg-[radial-gradient(closest-side,rgba(248,250,252,0.7)_55%,rgba(248,250,252,0))]" />
        {/* Larger logo on wider screens; the phone size still fits a 320px-wide screen. */}
        <div className="mb-6 flex justify-center sm:mb-7">
          <AppLogo logo={brand.logo} productName={brand.productName} height={50} theme="light" className="sm:hidden" />
          <AppLogo logo={brand.logo} productName={brand.productName} height={62} theme="light" className="hidden sm:inline-flex" />
        </div>
        <div className="nx-login-rise rounded-[20px] border border-[#E2E8F0]/80 bg-white p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_-10px_rgba(15,23,42,0.12),0_30px_70px_-24px_rgba(37,99,235,0.20)] sm:px-11 sm:py-9">
          {forgot ? <>
            <h1 className="text-[26px] leading-tight font-bold tracking-tight sm:text-[28px]">Reset your password</h1>
            <p className="mt-2 text-[15px] font-medium text-[#64748B]">Enter your email or employee ID. An administrator will send you a reset link.</p>
            {sent ? <p role="status" className="mt-6 rounded-[10px] bg-ok-soft px-3.5 py-3 text-sm text-ok-ink">{sent}</p> : <form noValidate className="mt-6 space-y-5" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
              {error && <p role="alert" className="rounded-[10px] bg-bad-soft px-3.5 py-3 text-sm font-medium text-bad-ink">{error}</p>}
              <Labelled label="Email or employee ID">{(id) => <Input id={id} autoComplete="username" value={who} onChange={(e) => setWho(e.target.value)} className={input} autoFocus />}</Labelled>
              <Button type="submit" loading={sending} className={primary}>Request reset link</Button>
            </form>}
            <button type="button" onClick={() => { setForgot(false); setError(''); setSent(''); }} className={`mt-6 inline-flex items-center gap-1.5 text-[15px] ${link}`}><ArrowLeft className="size-4" />Back to sign in</button>
          </> : <>
            <h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-[32px]">Welcome Back</h1>
            <p className="mt-2 text-base font-medium text-[#64748B] sm:text-lg">Sign in to your account</p>
            <form noValidate className="mt-7 space-y-5" onSubmit={handleSubmit(enter)}>
              {error && <p role="alert" className={`rounded-[10px] px-3.5 py-3 text-sm font-medium ${mfa && error.startsWith('Enter') ? 'bg-brand-soft text-brand-ink' : 'bg-bad-soft text-bad-ink'}`}>{error}</p>}
              <Labelled label="Email or employee ID" error={errors.email?.message}>{(id, d) => <Input id={id} autoComplete="username" aria-invalid={!!errors.email} aria-describedby={d} {...register('email')} className={input} />}</Labelled>
              <Labelled label="Password" error={errors.password?.message} trailing={<button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="grid size-10 place-items-center rounded-lg text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A] focus-visible:ring-2 focus-visible:ring-[#2563EB]/40 focus-visible:outline-none"><span key={show ? 'hide' : 'show'} className="nx-login-fade">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</span></button>}>
                {(id, d) => <Input id={id} type={show ? 'text' : 'password'} autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby={d} {...register('password')} className={`${input} pr-14`} />}
              </Labelled>
              {mfa && <Labelled label="Authenticator code" error={errors.code?.message}>{(id, d) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus aria-invalid={!!errors.code} aria-describedby={d} {...register('code')} className={`${input} tnum tracking-[0.3em]`} />}</Labelled>}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-[15px] sm:text-[17px]">
                <label className="inline-flex cursor-pointer items-center gap-2.5 font-medium text-[#0F172A]"><input type="checkbox" className="size-[18px] cursor-pointer accent-[#2563EB]" {...register('remember')} />Remember me</label>
                <button type="button" onClick={() => { setForgot(true); setError(''); }} className={link}>Forgot password?</button>
              </div>
              <Button type="submit" loading={busy} className={`${primary} mt-1`}>Sign In</Button>
            </form>
          </>}
        </div>
        <p className="mt-7 text-center text-[15px] font-medium text-[#475569] sm:text-[17px]">Need help? <a className={link} href={`mailto:${brand.email || branding.email}?subject=${encodeURIComponent(`${brand.productName} sign-in help`)}`}>Contact Support</a>{(brand.phone || branding.phone) && <> or call <a className={`tnum whitespace-nowrap ${link}`} href={telHref(brand.phone || branding.phone)}>{brand.phone || branding.phone}</a></>}</p>
        <CompanyFooter brand={brand} className="mt-5 text-[13px] leading-6 text-[#64748B] sm:text-base" />
      </div>
      <BrandStyle brand={brand} />
    </main>
  );
}
