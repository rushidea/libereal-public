'use client';

import AdaptiveHeader from '@/components/AdaptiveHeader';
import AdminShell from '@/components/admin/AdminShell';

export default function AdminLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader isAdmin />
      <main className="mx-auto w-full max-w-[1640px] flex-1 px-3 pb-24 pt-2 sm:px-5 lg:pb-6">
        <AdminShell>{children}</AdminShell>
      </main>
    </div>
  );
}
