'use client';
import { ErrorState } from '@nexzware/ui';
export default function PageError({ reset }: { error: Error; reset: () => void }) { return <ErrorState message="Something went wrong on this page. Your saved data is not affected." onRetry={reset} />; }
