'use client';

import AdaptiveHeader from '@/components/AdaptiveHeader';
import AdminShell from '@/components/admin/AdminShell';
import { usePathname } from 'next/navigation';

export default function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const harness = pathname === '/admin/harness' || pathname.startsWith('/admin/harness/');
  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader isAdmin />
      <main className={'mx-auto w-full flex-1 px-4 pb-24 pt-1 lg:pb-6 ' + (harness ? 'max-w-[1920px]' : 'max-w-7xl')}>
        <AdminShell hideNavigation={harness}>{children}</AdminShell>
      </main>
    </div>
  );
}
