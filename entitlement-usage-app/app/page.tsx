import { Dashboard } from '@/components/dashboard';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function Page() {
  // Dashboard reads filters from the query string, which needs a Suspense boundary.
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}
