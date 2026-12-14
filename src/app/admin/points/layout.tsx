import type { ReactNode } from 'react';
import { AdminPointsPermissionsProvider } from '@/components/admin/points/PointsWorkbenchShell';

export default function AdminPointsLayout({ children }: { children: ReactNode }) {
  return <AdminPointsPermissionsProvider>{children}</AdminPointsPermissionsProvider>;
}
