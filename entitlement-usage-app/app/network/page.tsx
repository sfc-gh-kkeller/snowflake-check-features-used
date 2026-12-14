import { NetworkDashboard } from '@/components/network-dashboard';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <Suspense>
      <NetworkDashboard />
    </Suspense>
  );
}
