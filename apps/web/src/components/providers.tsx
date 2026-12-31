'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Toaster } from 'sonner';
import { ApiError } from '@/lib/api';


export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: (n, e) => n < 2 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500), refetchOnWindowFocus: true } } }));
  return <QueryClientProvider client={client}>{children}<Toaster position="bottom-right" richColors closeButton toastOptions={{ duration: 4500 }} /></QueryClientProvider>;
}
