'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, GitCompare, ShoppingCart, Trash2, X } from 'lucide-react';
import { useCompare } from '@/context/CompareContext';
import { useCart, getProductCartKey } from '@/context/CartContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import Breadcrumb from '@/components/Breadcrumb';
import { EmptyState, StatusDot } from '@/components/ui';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';

const SPECS = [
  { key: 'brand', label: '品牌' },
  { key: 'catalogNumber', label: '货号' },
  { key: 'category', label: '分类' },
  { key: 'subcategory', label: '子分类' },
  { key: 'host', label: '宿主' },
  { key: 'target', label: '靶点' },
  { key: 'spec', label: '规格' },
  { key: 'applications', label: '应用' },
  { key: 'reactivity', label: '反应性' },
  { key: 'storageTemp', label: '储存条件' },
] as const;

function formatValue(key: string, value: unknown): string {
  if (key === 'applications' || key === 'reactivity') {
    if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : '-';
    return value ? String(value) : '-';
  }
  return value ? String(value) : '-';
}

function formatPrice(price: number): string {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);
}

export default function ComparePage() {
  const router = useRouter();
  const { compareList, removeFromCompare, clearCompare } = useCompare();
  const { addItem, addQuickOrderItem, removeItem, isInCart } = useCart();
  const [onlyDiff, setOnlyDiff] = useState(false);

  if (compareList.length === 0) {
    return (
      <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
        <AdaptiveHeader />
        <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6">
          <Breadcrumb items={[{ label: '产品对比' }]} />
          <div className="flex flex-1 flex-col items-center justify-center">
            <EmptyState
              title="对比车是空的"
              body="请先添加产品进行对比"
              icon={<GitCompare className="h-5 w-5" />}
              primaryAction={{ label: '浏览产品', href: '/products' }}
            />
          </div>
        </main>
        <SiteFooter />
        <MobileBottomNav />
      </div>
    );
  }

  const specRows = SPECS.map(({ key, label }) => {
    const values = compareList.map((product) =>
      formatValue(key, (product as unknown as Record<string, unknown>)[key]),
    );
    const hasDiff = compareList.length > 1 && new Set(values).size > 1;
    return { key, label, values, hasDiff };
  });

  const visibleRows = onlyDiff && compareList.length > 1
    ? specRows.filter((row) => row.hasDiff)
    : specRows;

  return (
    <div className={`flex min-h-screen flex-col ${uiSurfaces.servicePage}`}>
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-2 lg:pb-10">
        <Breadcrumb items={[{ label: '产品对比' }]} />

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={uiSurfaces.iconTile}>
              <GitCompare aria-hidden="true" className="size-5" />
            </div>
            <h1 className={`text-[length:var(--type-display-mobile)] sm:text-[length:var(--type-display)] leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] font-medium libereal-heading-balance ${uiSurfaces.titleText}`}>
              产品对比
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {compareList.length > 1 && (
              <button
                type="button"
                aria-pressed={onlyDiff}
                onClick={() => setOnlyDiff((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] border px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  onlyDiff
                    ? 'border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                    : `${uiSurfaces.button}`
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${onlyDiff ? 'bg-[var(--brand-color-primary)]' : 'bg-[var(--brand-color-text-tertiary)]'}`}
                />
                仅看差异
              </button>
            )}
            <button
              type="button"
              onClick={clearCompare}
              className={`inline-flex min-h-[44px] items-center gap-1.5 ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! ${uiSurfaces.focusRing}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              清空对比
            </button>
          </div>
        </div>

        <div className={`overflow-hidden rounded-brand-lg ${uiSurfaces.panelStrong}`}>
          <div role="region" aria-label="产品规格对比表" tabIndex={0} className={`overflow-x-auto ${uiSurfaces.focusRing}`}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 z-10 w-28 border-b border-r border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-4 py-4 text-left align-top sm:w-32"
                  >
                    <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>规格</span>
                  </th>
                  {compareList.map((product) => {
                    const display = product.displayPrice ?? {
                      salePrice: 0,
                      strikethroughPrice: undefined,
                      showGuestDiscount: false,
                      isPromo: false,
                      hasPrice: false,
                    };
                    const requiresInquiry = product.pricingMode === 'inquiry' || !display.hasPrice;
                    const inStock = product.inStock !== false;
                    const cartKey = getProductCartKey(product);
                    const inCart = isInCart(cartKey);
                    const detailHref = `/products/${encodeURIComponent(product.catalogNumber)}?brand=${encodeURIComponent(product.brand)}`;

                    return (
                      <th
                        scope="col"
                        key={product.id}
                        className="min-w-[220px] border-b border-[var(--brand-color-hairline)] px-4 py-4 text-left align-top font-normal"
                      >
                        <div className="flex flex-col gap-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <p className={`min-w-0 font-mono text-[length:var(--type-card-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                              <span>{product.brand} · {product.catalogNumber}</span>
                              <PriceTraceCode itemKey={`compare:${product.catalogNumber || product.id}`} separator=" · " />
                            </p>
                            <button
                              type="button"
                              onClick={() => removeFromCompare(product.id)}
                              aria-label={`取消对比 ${product.name}`}
                              className={`-mr-2 -mt-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md ${uiSurfaces.textSecondary} hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-error-text)] ${uiSurfaces.focusRing}`}
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <Link
                            href={detailHref}
                            className={`line-clamp-2 min-h-[2.5rem] text-[length:var(--type-body)] font-medium leading-snug hover:text-[var(--brand-color-text-interactive-hover)] ${uiSurfaces.titleText} ${uiSurfaces.focusRing}`}
                          >
                            {product.name}
                          </Link>

                          <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5 tabular-nums">
                            <PriceTraceSurface itemKey={`compare:${product.catalogNumber || product.id}`} />
                            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                              {requiresInquiry ? (
                                <span className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-warning-text)]">
                                  待报价
                                </span>
                              ) : (
                                <div className="flex flex-wrap items-baseline gap-1.5">
                                  <span className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
                                    {formatPrice(display.salePrice)}
                                  </span>
                                  {display.strikethroughPrice && display.strikethroughPrice > display.salePrice ? (
                                    <span className={`text-[length:var(--type-meta)] line-through ${uiSurfaces.textSecondary}`}>
                                      {formatPrice(display.strikethroughPrice)}
                                    </span>
                                  ) : null}
                                </div>
                              )}
                              <StatusDot
                                label={requiresInquiry ? '需询价' : inStock ? '现货' : '缺货'}
                                tone={requiresInquiry ? 'warning' : inStock ? 'success' : 'error'}
                              />
                            </div>
                          </div>

                          {requiresInquiry ? (
                            <button
                              type="button"
                              onClick={() => {
                                addQuickOrderItem({
                                  name: product.name,
                                  brand: product.brand,
                                  catalogNumber: product.catalogNumber,
                                  quantity: 1,
                                  unit: product.spec || '件',
                                });
                                router.push('/inquiry');
                              }}
                              className={`min-h-[44px] w-full text-[length:var(--type-card-button)] ${uiSurfaces.button} ${uiSurfaces.focusRing}`}
                            >
                              询价
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!inStock && !inCart}
                              onClick={() => {
                                if (inCart) {
                                  removeItem(cartKey);
                                } else {
                                  addItem(product);
                                }
                              }}
                              className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[length:var(--type-card-button)] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${uiSurfaces.focusRing} ${
                                inCart
                                  ? 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
                                  : 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)] enabled:hover:bg-[var(--brand-color-primary-hover)]'
                              }`}
                            >
                              {inCart ? (
                                <>
                                  <Check className="h-4 w-4" aria-hidden="true" />
                                  已加入购物车
                                </>
                              ) : (
                                <>
                                  <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                                  {inStock ? '加入购物车' : '缺货'}
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={compareList.length + 1}
                      className={`px-4 py-8 text-center text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}
                    >
                      当前对比产品各项参数一致
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(({ key, label, values, hasDiff }) => (
                    <tr
                      key={key}
                      className={hasDiff ? 'bg-[var(--brand-color-primary-bg)]/35' : undefined}
                    >
                      <th
                        scope="row"
                        className={`sticky left-0 z-10 border-b border-r border-[var(--brand-color-hairline)] px-4 py-3 text-left ${
                          hasDiff
                            ? 'bg-[var(--brand-color-primary-bg)]'
                            : 'bg-[var(--brand-color-bg-subtle)]'
                        }`}
                      >
                        <span className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textSecondary}`}>
                          {label}
                        </span>
                      </th>
                      {values.map((val, idx) => (
                        <td
                          key={`${compareList[idx].id}-${key}`}
                          className={`border-b border-[var(--brand-color-hairline)] px-4 py-3 text-[length:var(--type-body)] ${
                            key === 'catalogNumber' || key === 'spec' ? 'tabular-nums' : ''
                          } ${uiSurfaces.text}`}
                        >
                          {val}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link
            href="/products"
            className={`inline-flex min-h-[44px] items-center text-[length:var(--type-body)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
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
