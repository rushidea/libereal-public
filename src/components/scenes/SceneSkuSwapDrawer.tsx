'use client';

import { useEffect, useMemo, useState } from 'react';
import { Package, Search, X } from 'lucide-react';
import type { Product } from '@/types/Product';
import type { ProcurementItem } from '@/data/scene-prep-configs';
import { Modal } from '@/components/ui/Modal';
import { isPricedProduct } from '@/lib/product-pricing';
import { uiSurfaces } from '@/lib/ui-surfaces';

const moneyFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
});

export function isProductDirectlyBuyable(product: Product): boolean {
  if (product.pricingMode === 'inquiry') return false;
  if (product.displayPrice) {
    return product.displayPrice.hasPrice && product.displayPrice.salePrice > 0;
  }
  return isPricedProduct(product);
}

export function formatProductPriceLabel(product: Product): string {
  if (!isProductDirectlyBuyable(product)) return '询价';
  const salePrice =
    product.displayPrice?.hasPrice && product.displayPrice.salePrice > 0
      ? product.displayPrice.salePrice
      : Number(product.promotionalPrice ?? product.price ?? 0);
  if (!Number.isFinite(salePrice) || salePrice <= 0) return '询价';
  return moneyFormatter.format(salePrice);
}

type SceneSkuSwapDrawerProps = {
  open: boolean;
  sceneSlug: string;
  item: ProcurementItem | null;
  currentProduct: Product | null;
  onClose: () => void;
  onSelect: (itemId: string, product: Product) => void;
};

type SwapFetchState = {
  requestKey: string;
  products: Product[];
  failed: boolean;
};

function SwapDrawerBody({
  sceneSlug,
  item,
  currentProduct,
  onClose,
  onSelect,
}: {
  sceneSlug: string;
  item: ProcurementItem;
  currentProduct: Product | null;
  onClose: () => void;
  onSelect: (itemId: string, product: Product) => void;
}) {
  const [inputValue, setInputValue] = useState(item.searchQuery || item.name);
  const [debouncedQuery, setDebouncedQuery] = useState(item.searchQuery || item.name);
  const [applyCategory, setApplyCategory] = useState(
    Boolean(item.swapCategory || item.swapSubcategory),
  );
  const [fetchState, setFetchState] = useState<SwapFetchState | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(inputValue.trim());
    }, 280);
    return () => window.clearTimeout(timer);
  }, [inputValue]);

  const requestUrl = useMemo(() => {
    const params = new URLSearchParams();
    params.set('mode', 'swap');
    params.set('q', debouncedQuery);
    if (applyCategory && item.swapCategory) {
      params.set('cat', item.swapCategory);
    }
    if (applyCategory && item.swapSubcategory) {
      params.set('sub', item.swapSubcategory);
    }
    params.set('limit', '12');
    return `/api/scenes/${encodeURIComponent(sceneSlug)}/merchandising?${params.toString()}`;
  }, [applyCategory, debouncedQuery, item.swapCategory, item.swapSubcategory, sceneSlug]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(requestUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const payload = (await response.json()) as { products?: Product[] };
        if (controller.signal.aborted) return;
        setFetchState({
          requestKey: requestUrl,
          products: Array.isArray(payload.products) ? payload.products : [],
          failed: false,
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setFetchState({
          requestKey: requestUrl,
          products: [],
          failed: true,
        });
      });

    return () => controller.abort();
  }, [requestUrl]);

  const loading = fetchState?.requestKey !== requestUrl;
  const failed = !loading && Boolean(fetchState?.failed);
  const products = useMemo(
    () => (fetchState?.requestKey === requestUrl ? fetchState.products : []),
    [fetchState, requestUrl],
  );
  const hasTaxonomyFilter = Boolean(item.swapCategory || item.swapSubcategory);
  const taxonomyLabel = [item.swapCategory, item.swapSubcategory].filter(Boolean).join(' · ');
  const itemKey = item.id ?? item.catalogNumber;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--surface-border)] pb-4">
        <div className="min-w-0">
          <h2
            className={`${uiSurfaces.headingBalance} ${uiSurfaces.titleText} text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)]`}
          >
            更换同级货号
          </h2>
          <p className={`mt-1 truncate text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>
            {item.name}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭选品抽屉"
          className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)] active:scale-[0.975]`}
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="space-y-3 border-b border-[var(--surface-border)] py-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setDebouncedQuery(inputValue.trim());
          }}
          className="flex items-center gap-2"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]"
              aria-hidden
            />
            <input
              type="search"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              placeholder="输入品牌、货号或产品关键词"
              aria-label="搜索同级替代货号"
              className={`${uiSurfaces.input} min-h-[44px] w-full pl-9 pr-3 text-[length:var(--type-body)]`}
            />
          </div>
          <button
            type="submit"
            className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text)] transition hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)] active:scale-[0.975]`}
          >
            筛选
          </button>
        </form>

        {hasTaxonomyFilter ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setApplyCategory((current) => !current)}
              className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition sm:min-h-[34px] ${
                applyCategory
                  ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text-interactive)]'
                  : 'border-[var(--surface-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)]'
              }`}
            >
              <span>限定类目：{taxonomyLabel}</span>
              {applyCategory ? <X className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
            </button>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-4">
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="正在加载候选货号">
            {Array.from({ length: 4 }).map((_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3"
              >
                <div className={`${uiSurfaces.skeleton} h-12 w-12 shrink-0 rounded-brand`} />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className={`${uiSurfaces.skeleton} h-3.5 w-1/3 rounded`} />
                  <div className={`${uiSurfaces.skeleton} h-4 w-4/5 rounded`} />
                  <div className={`${uiSurfaces.skeleton} h-3 w-1/2 rounded`} />
                </div>
              </div>
            ))}
          </div>
        ) : failed ? (
          <div className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-8 text-center">
            <p className={`text-[length:var(--type-card-body)] ${uiSurfaces.textSecondary}`}>
              候选货号加载失败，请调整关键词后重试。
            </p>
            <button
              type="button"
              onClick={() => setDebouncedQuery(inputValue.trim())}
              className={`${uiSurfaces.focusRing} mt-4 inline-flex min-h-[44px] items-center justify-center rounded-brand bg-[var(--brand-color-primary)] px-4 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975]`}
            >
              重新加载
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-8 text-center">
            <p className={`text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text}`}>
              未找到匹配的候选货号
            </p>
            <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
              可尝试缩短关键词、输入品牌名称，或取消类目限定后重试。
            </p>
            {applyCategory && hasTaxonomyFilter ? (
              <button
                type="button"
                onClick={() => setApplyCategory(false)}
                className={`${uiSurfaces.focusRing} mt-4 inline-flex min-h-[44px] items-center justify-center rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-4 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] active:scale-[0.975]`}
              >
                取消类目限定并重试
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="space-y-3">
            {products.map((product) => {
              const isCurrent =
                currentProduct?.id === product.id &&
                (currentProduct.variantId ?? '') === (product.variantId ?? '');
              const priceLabel = formatProductPriceLabel(product);
              const isInquiry = priceLabel === '询价';

              return (
                <li
                  key={`${product.id}:${product.variantId ?? product.catalogNumber}`}
                  className={`rounded-brand border p-3 transition ${
                    isCurrent
                      ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)]'
                      : 'border-[var(--surface-border)] bg-[var(--surface-panel)] hover:border-[var(--brand-color-primary-border)]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-brand border border-[var(--brand-color-hairline)] bg-white">
                      {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          className="h-full w-full object-contain p-0.5"
                          loading="lazy"
                        />
                      ) : (
                        <Package className="h-5 w-5 text-neutral-400" aria-hidden />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--type-card-meta)]">
                        <span className={`font-medium ${uiSurfaces.text}`}>{product.brand}</span>
                        <span className={`font-mono ${uiSurfaces.textSecondary}`}>
                          {product.catalogNumber}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[var(--brand-color-text-secondary)]">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                              product.inStock
                                ? 'bg-[var(--brand-color-success)]'
                                : 'bg-[var(--brand-color-text-quaternary)]'
                            }`}
                            aria-hidden
                          />
                          {product.inStock ? '现货' : product.leadTime || '订货'}
                        </span>
                      </div>

                      <p
                        className={`mt-1 line-clamp-2 text-[length:var(--type-card-body)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.text}`}
                      >
                        {product.name}
                      </p>

                      {product.spec ? (
                        <p className={`mt-0.5 truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                          规格：{product.spec}
                        </p>
                      ) : null}

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-[length:var(--type-card-body)] font-medium tabular-nums ${
                            isInquiry
                              ? 'text-[var(--brand-color-text-secondary)]'
                              : 'text-[var(--brand-color-text-interactive)]'
                          }`}
                        >
                          {priceLabel}
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            onSelect(itemKey, product);
                            onClose();
                          }}
                          className={`${uiSurfaces.focusRing} inline-flex min-h-[44px] items-center justify-center rounded-brand bg-[var(--brand-color-primary)] px-3.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px]`}
                        >
                          {isCurrent ? '保持此货号' : '选定此货号'}
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function SceneSkuSwapDrawer({
  open,
  sceneSlug,
  item,
  currentProduct,
  onClose,
  onSelect,
}: SceneSkuSwapDrawerProps) {
  return (
    <Modal
      open={Boolean(open && item)}
      onClose={onClose}
      ariaLabel="更换同级货号"
      variant="drawer"
    >
      {item ? (
        <SwapDrawerBody
          key={`${sceneSlug}:${item.id ?? item.catalogNumber}:${item.searchQuery}`}
          sceneSlug={sceneSlug}
          item={item}
          currentProduct={currentProduct}
          onClose={onClose}
          onSelect={onSelect}
        />
      ) : null}
    </Modal>
  );
}
