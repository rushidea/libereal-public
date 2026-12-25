'use client';

import { useEffect, useState } from 'react';
import { Package, Plus, Search, X } from 'lucide-react';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatCurrency } from './order-types';

export type AdminCatalogVariant = {
  id: string;
  catalogNumber: string;
  spec: string;
  price: number;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  packageType?: string | null;
  salesUnit?: string | null;
  baseQuantity?: number;
  shippingWeightKg?: number | null;
};

export type AdminCatalogProduct = {
  id: string;
  name: string;
  brand: string;
  catalogNumber: string;
  spec?: string | null;
  salesUnit?: string | null;
  category?: string | null;
  subcategory?: string | null;
  storageTemp?: string | null;
  shippingWeightKg?: number | null;
  price: number;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  pricingMode?: string | null;
  inStock: boolean;
  stockQuantity?: number;
  isListed?: boolean;
  leadTime?: string | null;
  casNumber?: string | null;
  variants: AdminCatalogVariant[];
};

export type PickedOrderCatalogLine = {
  productId: string;
  variantId?: string | null;
  name: string;
  brand: string;
  catalogNumber: string;
  spec?: string | null;
  unit?: string | null;
  category?: string | null;
  subcategory?: string | null;
  storageTemp?: string | null;
  shippingWeightKg?: number | null;
  packageType?: string | null;
  price: number;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  leadTime?: string | null;
};

export type AdminOrderProductPickerProps = {
  onSelect: (line: PickedOrderCatalogLine) => void;
  onClose?: () => void;
  placeholder?: string;
  compact?: boolean;
};

function effectivePrice(price: number, promotionalPrice?: number | null): number {
  if (typeof promotionalPrice === 'number' && Number.isFinite(promotionalPrice) && promotionalPrice >= 0) {
    return promotionalPrice;
  }
  return typeof price === 'number' && Number.isFinite(price) ? price : 0;
}

export function AdminOrderProductPicker({
  onSelect,
  onClose,
  placeholder = '搜索商品名称、货号、品牌或 CAS 号…',
  compact = false,
}: AdminOrderProductPickerProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<AdminCatalogProduct[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>({});

  const handleQueryChange = (nextValue: string) => {
    setQuery(nextValue);
    if (!nextValue.trim()) {
      setResults([]);
      setError('');
      setLoading(false);
    }
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/admin/orders/catalog?q=${encodeURIComponent(trimmed)}&limit=15`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('CATALOG_SEARCH_FAILED');
        const data = (await res.json()) as { products?: AdminCatalogProduct[] };
        if (!controller.signal.aborted) {
          setResults(Array.isArray(data.products) ? data.products : []);
        }
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setError('目录检索失败，请稍后重试。');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  function handlePick(product: AdminCatalogProduct, variant?: AdminCatalogVariant | null) {
    const chosenVariant = variant ?? null;
    const price = chosenVariant
      ? effectivePrice(chosenVariant.price, chosenVariant.promotionalPrice)
      : effectivePrice(product.price, product.promotionalPrice);

    onSelect({
      productId: product.id,
      variantId: chosenVariant?.id ?? null,
      name: product.name,
      brand: product.brand,
      catalogNumber: chosenVariant?.catalogNumber || product.catalogNumber,
      spec: chosenVariant?.spec ?? product.spec ?? null,
      unit: chosenVariant?.salesUnit ?? product.salesUnit ?? null,
      category: product.category ?? null,
      subcategory: product.subcategory ?? null,
      storageTemp: product.storageTemp ?? null,
      shippingWeightKg: chosenVariant?.shippingWeightKg ?? product.shippingWeightKg ?? null,
      packageType: chosenVariant?.packageType ?? null,
      price,
      originalPrice: chosenVariant?.originalPrice ?? product.originalPrice ?? null,
      promotionalPrice: chosenVariant?.promotionalPrice ?? product.promotionalPrice ?? null,
      leadTime: product.leadTime ?? null,
    });
  }

  return (
    <div className={`space-y-2.5 rounded-[var(--brand-border-radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 ${compact ? '' : 'shadow-sm'}`}>
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search size={16} aria-hidden="true" className={`pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textSecondary}`} />
          <input
            type="search"
            value={query}
            onChange={(event) => handleQueryChange(event.target.value)}
            placeholder={placeholder}
            aria-label="搜索订单商品目录"
            className={`w-full ps-9 pe-9 ${uiSurfaces.input} ${workbenchControl}`}
          />
          {query && (
            <button
              type="button"
              aria-label="清空商品搜索"
              onClick={() => handleQueryChange('')}
              className={`absolute inset-y-0 end-0 flex min-w-10 items-center justify-center ${uiSurfaces.textSecondary}`}
            >
              <X size={15} />
            </button>
          )}
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className={`${uiSurfaces.buttonGhost} ${workbenchControl}`}>
            收起
          </button>
        )}
      </div>

      {error && <p role="alert" className={uiSurfaces.statusError}>{error}</p>}

      {query.trim() && (
        <div className="max-h-72 overflow-y-auto rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] bg-[var(--surface-page)]">
          {loading ? (
            <p className={`px-4 py-5 text-center text-sm ${uiSurfaces.textSecondary}`}>正在搜索商品目录…</p>
          ) : results.length === 0 ? (
            <p className={`px-4 py-5 text-center text-sm ${uiSurfaces.textSecondary}`}>
              未找到匹配「{query.trim()}」的商品
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {results.map((product) => {
                const chosenVariantId = selectedVariantByProduct[product.id] ?? '';
                const chosenVariant = product.variants.find((variant) => variant.id === chosenVariantId) ?? null;
                const activePrice = chosenVariant
                  ? effectivePrice(chosenVariant.price, chosenVariant.promotionalPrice)
                  : effectivePrice(product.price, product.promotionalPrice);

                return (
                  <li key={product.id} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-active)] text-[var(--text-interactive)]">
                          <Package size={16} aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`break-words text-sm font-medium ${uiSurfaces.titleText}`}>{product.name}</p>
                          <p className={`mt-0.5 text-xs ${uiSurfaces.textSecondary}`}>
                            {[product.brand, chosenVariant?.catalogNumber || product.catalogNumber, chosenVariant?.spec || product.spec]
                              .filter(Boolean)
                              .join(' · ')}
                            {product.pricingMode === 'inquiry' ? ' · 需询价' : ''}
                            {product.isListed === false ? ' · 未上架' : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-sm font-semibold tabular-nums ${uiSurfaces.titleText}`}>
                          {formatCurrency(activePrice)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handlePick(product, chosenVariant)}
                          className={`inline-flex items-center gap-1 px-3 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                        >
                          <Plus size={14} aria-hidden="true" />
                          添加
                        </button>
                      </div>
                    </div>

                    {product.variants.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 ps-10">
                        <button
                          type="button"
                          onClick={() => setSelectedVariantByProduct((prev) => ({ ...prev, [product.id]: '' }))}
                          className={`rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            !chosenVariant
                              ? 'border-[var(--focus-ring)] bg-[var(--surface-active)] font-medium text-[var(--text-interactive)]'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]'
                          }`}
                        >
                          主规格{product.spec ? `（${product.spec}）` : ''} · {formatCurrency(effectivePrice(product.price, product.promotionalPrice))}
                        </button>
                        {product.variants.map((variant) => {
                          const isSelected = chosenVariant?.id === variant.id;
                          return (
                            <button
                              key={variant.id}
                              type="button"
                              onClick={() => setSelectedVariantByProduct((prev) => ({ ...prev, [product.id]: variant.id }))}
                              className={`rounded-md border px-2.5 py-1 text-xs tabular-nums transition-colors ${
                                isSelected
                                  ? 'border-[var(--focus-ring)] bg-[var(--surface-active)] font-medium text-[var(--text-interactive)]'
                                  : 'border-[var(--border-subtle)] bg-[var(--surface-panel)] text-[var(--text-secondary)]'
                              }`}
                            >
                              {variant.spec} · {variant.catalogNumber} · {formatCurrency(effectivePrice(variant.price, variant.promotionalPrice))}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
