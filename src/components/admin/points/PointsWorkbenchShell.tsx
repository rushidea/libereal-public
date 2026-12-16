'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { AdminPageHeader } from '@/components/admin/workbench';
import { workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { pointsButton, workbenchErrorBox, workbenchSubtleBox } from './points-styles';
import { type PointsTab } from './types';
import { AdminPointsPermissionsContext, useAdminPointsPermissions } from './useAdminPointsPermissions';

const tabs = {
  adjust: { href: '/admin/points', title: '积分调整', description: '增加、扣除或设置单个或批量用户的绿色积分。100 绿色积分 = 1 元。' },
  inject: { href: '/admin/points/inject', title: '蓝色积分注入', description: '向个人或课题组账户注入或冲红蓝色积分。' },
  groups: { href: '/admin/points/groups', title: '课题组管理', description: '审核课题组、管理成员和查看课题组流水。' },
  logs: { href: '/admin/points/logs', title: '积分日志', description: '查询积分变动记录和撤销管理员调整。' },
  redemptions: { href: '/admin/points/orders', title: '兑换订单', description: '处理积分兑换申请和物流信息。' },
  products: { href: '/admin/points/products', title: '积分商品', description: '管理礼遇、兑换积分、库存及规格。' },
} satisfies Record<PointsTab, { href: string; title: string; description: string }>;

export function AdminPointsPermissionsProvider({ children }: { children: ReactNode }) {
  const permissions = useAdminPointsPermissions();
  return <AdminPointsPermissionsContext.Provider value={permissions}>{children}</AdminPointsPermissionsContext.Provider>;
}

export function PointsWorkbenchShell({ activeTab, children }: { activeTab: PointsTab; children: ReactNode }) {
  const permissions = useAdminPointsPermissions();
  const { title, description } = tabs[activeTab];
  return (
    <AdminPointsPermissionsContext.Provider value={permissions}>
      <section className={`min-w-0 space-y-4 ${uiSurfaces.text}`}>
        <AdminPageHeader title={title} description={description} />
        <nav aria-label="积分管理" className={`flex flex-wrap gap-2 rounded-lg p-2 ${uiSurfaces.toolbar}`}>
          {Object.entries(tabs).map(([id, tab]) => (
            <Link key={id} href={tab.href} aria-current={activeTab === id ? 'page' : undefined}
              className={`${pointsButton} ${activeTab === id ? workbenchSelected : ''}`}>
              {tab.title}
            </Link>
          ))}
        </nav>
        {permissions.loading ? <p role="status" className={uiSurfaces.textSecondary}>正在检查积分管理权限…</p>
          : !permissions.canRead && !permissions.canWrite ? <p role="alert" className={workbenchErrorBox}>你没有权限访问积分管理。</p>
          : <>
              {!permissions.canWrite && <p role="status" className={workbenchSubtleBox}>只读权限。当前账号可以查看积分资料，无法提交变更。</p>}
              {children}
            </>}
      </section>
    </AdminPointsPermissionsContext.Provider>
  );
}
