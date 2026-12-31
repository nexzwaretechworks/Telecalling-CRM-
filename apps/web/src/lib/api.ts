'use client';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import type { Lookups, Me, Person } from './types';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: { path: string; message: string }[] | Record<string, unknown>) { super(message); }
}
let csrf = '';
/** For uploads that report progress through XMLHttpRequest. */
export const csrfToken = () => csrf;
export async function api<T>(path: string, init: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1/${path}`, { method: init.method ?? (init.body || init.form ? 'POST' : 'GET'), headers: { ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}), 'X-CSRF-Token': csrf }, body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) });
  } catch { throw new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check your connection.'); }
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* a proxy error page */ }
  if (!res.ok) {
    const e = (json as { error?: { code: string; message: string; details?: never } } | null)?.error;
    if (res.status === 401 && e?.code === 'UNAUTHENTICATED' && !location.pathname.startsWith('/login')) location.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    throw new ApiError(res.status, e?.code ?? 'HTTP', e?.message ?? 'The server did not answer correctly. Please try again.', e?.details);
  }
  return json as T;
}
export const useGet = <T,>(path: string | null, opts: Partial<UseQueryOptions<T, ApiError>> = {}) => useQuery<T, ApiError>({ queryKey: path?.split(/[?/]/).slice(0, 1).concat(path) ?? ['off'], queryFn: () => api<T>(path!), enabled: path !== null, placeholderData: keepPreviousData as never, ...opts });
/** Runs a change, shows the result and refreshes the named resources. Field errors go back to the form through onError. */
export function useAct<V = void, T = unknown>(fn: (v: V) => Promise<T>, o: { ok?: string | ((r: T, v: V) => string | undefined); refresh?: string[]; onOk?: (r: T, v: V) => void; onError?: (e: ApiError) => boolean | void } = {}) {
  const qc = useQueryClient();
  return useMutation<T, ApiError, V>({
    mutationFn: fn,
    onSuccess: (r, v) => { const m = typeof o.ok === 'function' ? o.ok(r, v) : o.ok; if (m) toast.success(m); for (const k of o.refresh ?? []) void qc.invalidateQueries({ queryKey: [k] }); o.onOk?.(r, v); },
    onError: (e) => { if (!o.onError?.(e)) toast.error(e.message); },
  });
}
export const useMe = () => useQuery<Me, ApiError>({ queryKey: ['me'], queryFn: async () => { const m = await api<Me>('auth/me'); csrf = m.csrfToken; return m; }, staleTime: 60_000, retry: false });
export const useCan = () => { const { data } = useMe(); return useCallback((...p: string[]) => p.every((x) => data?.permissions.includes(x)), [data]); };
export const useLookups = () => useGet<Lookups>('lookups', { staleTime: 120_000 });
export const useDirectory = () => useGet<Person[]>('directory', { staleTime: 30_000 });
export const qs = (o: Record<string, string | number | boolean | null | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ''; };
/** Filters live in the address bar, so a filtered list can be linked, reloaded and reached from a dashboard card. */
export function useFilters() {
  const params = useSearchParams(), router = useRouter(), path = usePathname();
  const f = useMemo(() => Object.fromEntries(params.entries()) as Record<string, string | undefined>, [params]);
  const set = useCallback((next: Record<string, string | number | undefined | null>, keepPage = false) => { router.replace(`${path}${qs({ ...f, ...(keepPage ? {} : { page: undefined }), ...next })}`, { scroll: false }); }, [f, path, router]);
  return [f, set] as const;
}
/** Puts server field errors on the matching form fields. */
export const fieldErrors = (e: ApiError) => (Array.isArray(e.details) ? Object.fromEntries(e.details.map((d) => [d.path, d.message])) : {}) as Record<string, string>;

/** Uploads one file with progress. Resolves with the JSON answer; rejects with an ApiError. */
export function uploadFile<T>(path: string, form: FormData, onProgress?: (pct: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', `/api/v1/${path}`); x.setRequestHeader('X-CSRF-Token', csrf);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    x.onerror = () => reject(new ApiError(0, 'OFFLINE', 'The server cannot be reached. Check your connection.'));
    x.onload = () => { let j: { error?: { code: string; message: string } } | null = null; try { j = x.responseText ? JSON.parse(x.responseText) : null; } catch { /* proxy page */ } if (x.status >= 200 && x.status < 300) resolve(j as T); else reject(new ApiError(x.status, j?.error?.code ?? 'HTTP', x.status === 413 ? 'This file is too large.' : j?.error?.message ?? 'The upload failed. Please try again.')); };
    x.send(form);
  });
}
