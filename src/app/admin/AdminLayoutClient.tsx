'use client';

import AdaptiveHeader from '@/components/AdaptiveHeader';
import AdminShell from '@/components/admin/AdminShell';
import { usePathname } from 'next/navigation';

export default function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const harness = pathname === '/admin/harness' || pathname.startsWith('/admin/harness/');
  return (
    <div className={'min-h-screen flex flex-col' + (harness ? '' : ' libereal-service-page')}>
      {!harness && <AdaptiveHeader isAdmin />}
      <main className={harness ? 'w-full flex-1' : 'mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-1 lg:pb-6'}>
        <AdminShell hideNavigation={harness}>{children}</AdminShell>
      </main>
    </div>
  );
}
