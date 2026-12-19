'use client';

import Link from 'next/link';
import DiscountTemplateManager from '@/components/admin/DiscountTemplateManager';
import { AdminPageHeader } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';

export default function AdminDiscountsPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="折扣模板"
        description="创建和管理客户折扣模板（统一折扣率与品牌差异化），支持按模板批量套用客户折扣。"
        primaryAction={{ label: '前往批量应用', href: '/admin/discounts/apply' }}
      />

      <div className={`rounded-[var(--brand-border-radius-lg)] p-4 text-sm leading-6 ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
        <p>
          <span className={`font-medium ${uiSurfaces.titleText}`}>使用流程：</span>
          1）在下方创建或调整折扣模板；2）前往{' '}
          <Link href="/admin/discounts/apply" className={`font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}>
            批量应用折扣
          </Link>
          {' '}页，筛选目标客户并预览现有折扣冲突后一键套用。
        </p>
      </div>

      <DiscountTemplateManager />
    </div>
  );
}
