'use client';

import { useCompare } from '@/context/CompareContext';
import Link from 'next/link';
import { X, GitCompare, Trash2 } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { EmptyState } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';

export default function ComparePage() {
  const { compareList, removeFromCompare, clearCompare } = useCompare();

  if (compareList.length === 0) {
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <div className="flex flex-1 flex-col items-center justify-center px-4">
          <EmptyState
            title="对比车是空的"
            body="请先添加产品进行对比"
            icon={<GitCompare className="h-5 w-5" />}
            primaryAction={{ label: '浏览产品', href: '/products' }}
          />
        </div>
        <SiteFooter />
        <MobileBottomNav />
      </div>
    );
  }

  const specs = [
    { key: 'brand', label: '品牌' },
    { key: 'catalogNumber', label: '货号' },
    { key: 'category', label: '分类' },
    { key: 'subcategory', label: '子分类' },
    { key: 'host', label: '宿主' },
    { key: 'target', label: '靶点' },
    { key: 'spec', label: '规格' },
    { key: 'applications', label: '应用' },
    { key: 'reactivity', label: '反应性' },
  ];

  const formatValue = (key: string, value: unknown): string => {
    if (key === 'applications' || key === 'reactivity') {
      return Array.isArray(value) ? value.join(', ') : String(value ?? '-');
    }
    return value ? String(value) : '-';
  };

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-[length:var(--type-display-mobile)] font-medium text-[var(--brand-color-text)] flex items-center gap-2">
            <GitCompare className="w-7 h-7 text-brand-600" />
            产品对比
          </h1>
          <button
            onClick={clearCompare}
            className={`min-h-[44px] gap-1 ${uiSurfaces.buttonDanger} dark:text-red-200! hover:bg-[var(--brand-color-error-bg)]! ${uiSurfaces.focusRing}`}
          >
            <Trash2 className="w-4 h-4" /> 清空对比
          </button>
        </div>

        <div className="libereal-panel overflow-hidden rounded-[var(--brand-border-radius-lg)]">
          <div role="region" aria-label="产品规格对比表" tabIndex={0} className={`overflow-x-auto ${uiSurfaces.focusRing}`}>
            <table className="w-full">
              <thead>
                <tr>
                  <th scope="col" className="text-left px-4 py-3 bg-[var(--surface-input)] border-b border-[var(--brand-color-border)] w-32">
                    <span className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">规格</span>
                  </th>
                  {compareList.map(product => (
                    <th scope="col" key={product.id} className="px-4 py-3 border-b border-[var(--brand-color-border)] min-w-[200px]">
                      <div className="relative pr-11">
                        <button
                          onClick={() => removeFromCompare(product.id)}
                          aria-label={`取消对比 ${product.name}`} className={`absolute right-0 top-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center ${uiSurfaces.textSecondary} hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                        >
                          <X className="w-4 h-4" />
                        </button>
                        <p className="font-medium text-[var(--brand-color-text)] text-[length:var(--type-body)]">{product.name}</p>
                        <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-1">
                          {product.brand} · {product.catalogNumber}
                          <PriceTraceCode itemKey={`compare:${product.catalogNumber || product.id}`} separator=" · " />
                        </p>
                        <div className="relative isolate -mx-1 mt-2 overflow-hidden rounded px-1 py-0.5">
                          <PriceTraceSurface itemKey={`compare:${product.catalogNumber || product.id}`} />
                          <p className={`relative z-10 font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                            {(() => {
                              // 方案③：展示价由服务端预计算（displayPrice），前端只渲染
                              const display = product.displayPrice ?? { salePrice: 0, strikethroughPrice: undefined, showGuestDiscount: false, isPromo: false, hasPrice: false };
                              if (!display.hasPrice) return '待报价';
                              return (
                                <>
                                  ¥{display.salePrice.toLocaleString('zh-CN')}
                                  {display.strikethroughPrice ? (
                                    <span className="ml-1.5 text-[length:var(--type-meta)] font-normal text-[var(--brand-color-text-secondary)] line-through">
                                      ¥{display.strikethroughPrice.toLocaleString('zh-CN')}
                                    </span>
                                  ) : null}
                                </>
                              );
                            })()}
                          </p>
                        </div>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {specs.map(({ key, label }) => (
                  <tr key={key}>
                    <th scope="row" className="px-4 py-3 text-left bg-[var(--surface-input)] border-b border-[var(--brand-color-border)]">
                      <span className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">{label}</span>
                    </th>
                    {compareList.map(product => (
                      <td key={product.id} className="px-4 py-3 border-b border-[var(--brand-color-border)]">
                        <span className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">
                          {formatValue(key, (product as unknown as Record<string, unknown>)[key])}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/products"
            className={`text-[length:var(--type-body)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
          >
            + 添加更多产品进行对比
          </Link>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}