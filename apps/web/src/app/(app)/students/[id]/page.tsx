'use client';
import { Card, ErrorState, Skeleton } from '@nexzware/ui';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useGet } from '@/lib/api';
import type { StudentProfile } from '@/lib/types';

/** A student opens on their latest course enquiry, where the profile tabs show all their courses. */
export default function StudentPage() {
  const { id } = useParams<{ id: string }>(), router = useRouter(), { data, error } = useGet<StudentProfile>(`students/${id}`);
  useEffect(() => { const e = data?.enquiries[0]; if (e) router.replace(`/leads/${e.id}`); }, [data, router]);
  if (error) return <Card><ErrorState message={error.message} /></Card>;
  if (data && !data.enquiries.length) return <Card className="p-6 text-sm">This customer has no enquiries you can open.</Card>;
  return <Skeleton className="h-64" />;
}
