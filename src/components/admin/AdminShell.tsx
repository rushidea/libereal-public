'use client';

import { ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import AdminSidebar from '@/components/admin/AdminSidebar';
import { AdminAccessProvider, useAdminAccess } from '@/components/admin/workbench/AdminAccessContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

const ADMIN_SIDEBAR_COLLAPSED_KEY = 'admin-sidebar-collapsed';

function AdminShellContent({ children }: { children: React.ReactNode }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const { mfaRequired } = useAdminAccess();

  useEffect(() => {
    setSidebarCollapsed(localStorage.getItem(ADMIN_SIDEBAR_COLLAPSED_KEY) === 'true');
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      localStorage.setItem(ADMIN_SIDEBAR_COLLAPSED_KEY, String(next));
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:gap-4">
      <AdminSidebar collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} />
      <div className="min-w-0 flex-1">
        {mfaRequired && (
          <div className={`mb-4 flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${uiSurfaces.statusWarning}`} role="alert">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" />
            <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
              <span>管理员账户需要先设置双因素认证，才能执行敏感操作。</span>
              <Link href="/account/security" className={`shrink-0 font-medium underline underline-offset-2 ${uiSurfaces.focusRing}`}>前往安全中心</Link>
            </div>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export default function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <AdminAccessProvider>
      <AdminShellContent>{children}</AdminShellContent>
    </AdminAccessProvider>
  );
}
