'use client';

import { useEffect, useState, useCallback } from 'react';
import { Package } from 'lucide-react';
import type { AdminCatalogProduct } from '@/components/admin/orders/AdminOrderProductPicker';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type OrderOverlayProduct = {
  id: string;
  variantId?: string | null;
  name: string;
  brand: string;
  catalogNumber: string;
  spec?: string;
  price?: number;
  promotionalPrice?: number | null;
  leadTime?: string | null;
};

interface ProductSearchOverlayForOrderProps {
  query: string;
  onClose: () => void;
  onAddProduct: (product: OrderOverlayProduct) => void;
}

export default function ProductSearchOverlayForOrder({ query, onClose, onAddProduct }: ProductSearchOverlayForOrderProps) {
  const [results, setResults] = useState<AdminCatalogProduct[]>([]);
  const [loading, setLoading] = useState(false);

  const searchProducts = useCallback(async (q: string) => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/catalog?q=${encodeURIComponent(q.trim())}&limit=8`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setResults(Array.isArray(data.products) ? data.products : []);
      }
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void searchProducts(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, searchProducts]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  if (!query.trim()) return null;

  return (
    <div className={`mt-2 max-h-64 overflow-y-auto ${uiSurfaces.panelStrong} rounded-brand ${uiSurfaces.border} shadow-[var(--shadow-panel)]`}>
      {loading ? (
        <div className={`px-4 py-6 text-center text-sm ${uiSurfaces.mutedText}`}>
          搜索中...
        </div>
      ) : results.length === 0 ? (
        <div className={`px-4 py-6 text-center text-sm ${uiSurfaces.mutedText}`}>
          未找到匹配 &quot;{query}&quot; 的产品
        </div>
      ) : (
        <div className="py-1">
          {results.map((p) => {
            const firstVariant = p.variants?.[0] ?? null;
            const unitPrice = firstVariant
              ? (firstVariant.promotionalPrice ?? firstVariant.price ?? 0)
              : (p.promotionalPrice ?? p.price ?? 0);
            const picked: OrderOverlayProduct = {
              id: p.id,
              variantId: firstVariant?.id ?? null,
              name: p.name,
              brand: p.brand,
              catalogNumber: firstVariant?.catalogNumber ?? p.catalogNumber,
              spec: firstVariant?.spec ?? p.spec ?? undefined,
              price: firstVariant?.price ?? p.price,
              promotionalPrice: firstVariant?.promotionalPrice ?? p.promotionalPrice ?? undefined,
              leadTime: p.leadTime ?? null,
            };

            return (
              <div
                key={p.id}
                className={`flex cursor-pointer items-center gap-3 border-b border-[var(--surface-border)] px-4 py-3 transition-colors hover:bg-[var(--surface-hover)] last:border-0 ${uiSurfaces.focusRing}`}
                onClick={() => { onAddProduct(picked); onClose(); }}
              >
                <div className="w-8 h-8 bg-brand-50 rounded-lg flex items-center justify-center flex-shrink-0">
                  <Package className="w-4 h-4 text-brand-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`truncate text-sm font-medium ${uiSurfaces.titleText}`}>{p.name}</p>
                  <p className={`mt-0.5 text-xs ${uiSurfaces.mutedText}`}>
                    {picked.brand} · {picked.catalogNumber}{picked.spec ? ` · ${picked.spec}` : ''} ·{' '}
                    <span className="text-brand-600 font-medium">
                      ¥{unitPrice.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className={`flex min-h-10 flex-shrink-0 items-center gap-1 rounded-brand px-3 py-1.5 text-xs ${uiSurfaces.primaryButton} ${uiSurfaces.focusRing}`}
                  onClick={(e) => { e.stopPropagation(); onAddProduct(picked); onClose(); }}
                >
                  添加
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
