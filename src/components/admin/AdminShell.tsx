'use client';

import { ShieldAlert } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import Link from 'next/link';
import AdminSidebar from '@/components/admin/AdminSidebar';
import { AdminAccessProvider, useAdminAccess } from '@/components/admin/workbench/AdminAccessContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

const ADMIN_SIDEBAR_COLLAPSED_KEY = 'admin-sidebar-collapsed';
const SIDEBAR_COLLAPSED_EVENT = 'admin-sidebar-collapsed-change';

function subscribeSidebarCollapsed(onStoreChange: () => void) {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(SIDEBAR_COLLAPSED_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(SIDEBAR_COLLAPSED_EVENT, onStoreChange);
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    return localStorage.getItem(ADMIN_SIDEBAR_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

function AdminShellContent({ children }: { children: React.ReactNode }) {
  const sidebarCollapsed = useSyncExternalStore(subscribeSidebarCollapsed, getSidebarCollapsedSnapshot, () => false);
  const { mfaRequired } = useAdminAccess();

  const toggleSidebar = () => {
    const next = !getSidebarCollapsedSnapshot();
    try {
      localStorage.setItem(ADMIN_SIDEBAR_COLLAPSED_KEY, String(next));
    } catch {
      // ignore storage quota errors
    }
    window.dispatchEvent(new Event(SIDEBAR_COLLAPSED_EVENT));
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
