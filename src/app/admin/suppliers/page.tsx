'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import SupplierManager from '@/components/admin/suppliers/SupplierManager';
import { AdminPageHeader } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function AdminSuppliersPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="供应链管理"
        description="按品牌与子品牌维护供应商档案、优先/备选顺位、日常协议成本折扣与统一联系人（与商务信函及采购流程共用同一联系人库）。"
        primaryAction={{ label: '前往折扣模板', href: '/admin/discounts' }}
      />

      <div className={`rounded-[var(--brand-border-radius-lg)] p-4 text-sm leading-6 ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
        <p>
          <span className={`font-medium ${uiSurfaces.titleText}`}>职责说明：</span>
          供货范围默认关联{' '}
          <Link href="/admin/products" className={`font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>
            商品库
          </Link>
          {' '}中对应品牌/子品牌的全线常规产品，无需重复搬运目录；含子品牌的品牌须按子品牌分别设置协议。促销特价和单品例外仍由商品最低成交价控制。
        </p>
      </div>

      <Suspense fallback={<div className={`py-8 text-center text-sm ${uiSurfaces.textSecondary}`}>正在加载供应链管理…</div>}>
        <SupplierManager />
      </Suspense>
    </div>
  );
}
