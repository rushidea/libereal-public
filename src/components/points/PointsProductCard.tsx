'use client';

import Image from 'next/image';

import { useState } from 'react';
import { ShoppingCart, Lock, Package } from 'lucide-react';
import { PRODUCT_CATEGORY_LABELS, ProductCategory, formatPoints } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface Variant {
  name: string;
  cost: number;
}

interface PointsProduct {
  id: string;
  name: string;
  description: string | null;
  category: string;
  imageUrl: string | null;
  pointsCost: number;
  stock: number;
  metadata: string | null;
}

interface Props {
  product: PointsProduct;
  userPoints: number;
  onRedeem: (product: PointsProduct, variantIndex?: number) => void;
}

function parseVariants(metadata: string | null): Variant[] {
  if (!metadata) return [];
  try {
    const meta = JSON.parse(metadata);
    if (Array.isArray(meta.variants)) {
      return meta.variants
        .filter((v: unknown): v is { name: string; cost: number } => {
          if (!v || typeof v !== 'object') return false;
          const record = v as Record<string, unknown>;
          return (
            typeof record.name === 'string' &&
            record.name.trim().length > 0 &&
            typeof record.cost === 'number' &&
            Number.isSafeInteger(record.cost) &&
            record.cost > 0
          );
        })
        .slice(0, 3);
    }
  } catch {}
  return [];
}

export default function PointsProductCard({ product, userPoints, onRedeem }: Props) {
  const variants = parseVariants(product.metadata);
  const hasVariants = variants.length > 0;
  const [selected, setSelected] = useState(0);

  const activeCost = hasVariants ? variants[selected].cost : product.pointsCost;
  const canAfford = userPoints >= activeCost;
  const inStock = product.stock === -1 || product.stock > 0;

  return (
    <article className={`${uiSurfaces.panel} flex flex-col overflow-hidden rounded-brand-lg transition-colors hover:border-[var(--brand-color-primary)]`}>
      <div className="relative flex aspect-[4/3] items-center justify-center border-b border-[var(--brand-color-border)] bg-white dark:bg-white/95">
        {product.imageUrl ? (
          <Image src={product.imageUrl} alt={product.name} width={320} height={240} className="h-full w-full object-contain p-3" suppressHydrationWarning />
        ) : (
          <div className="text-[var(--brand-color-text-secondary)] opacity-45">
            <Package className="h-10 w-10" />
          </div>
        )}
        <span className="absolute left-2.5 top-2.5 rounded border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] px-1.5 py-0.5 text-[11px] text-[var(--brand-color-text-secondary)]">
          {PRODUCT_CATEGORY_LABELS[product.category as ProductCategory] || product.category}
        </span>
      </div>

      <div className="p-4 flex flex-1 flex-col">
        <h3 className={`mb-1 line-clamp-1 text-[length:var(--type-card-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
          {product.name}
        </h3>
        {product.description && (
          <p className={`mb-2.5 line-clamp-2 min-h-[2.25rem] text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>
            {product.description}
          </p>
        )}

        {hasVariants && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {variants.map((v, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setSelected(i)}
                className={`min-h-[44px] min-w-[44px] rounded-brand border px-2.5 py-1 text-[length:var(--type-card-meta)] transition-colors ${
                  selected === i
                    ? `border-[var(--brand-color-primary)] bg-[var(--surface-hover)] font-medium ${uiSurfaces.textInteractive}`
                    : 'border-[var(--brand-color-border)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)]'
                } ${uiSurfaces.focusRing}`}
              >
                {v.name} <span className="tabular-nums opacity-75">{formatPoints(v.cost)} 绿分</span>
              </button>
            ))}
          </div>
        )}

        <div className="mt-auto pt-2">
          <div className="flex items-end justify-between gap-2">
            <div>
              <div className={`text-[11px] ${uiSurfaces.mutedText}`}>所需绿色积分</div>
              <div className={`text-[length:var(--type-card-title)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>
                {formatPoints(activeCost)} 绿分
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRedeem(product, hasVariants ? selected : undefined)}
              disabled={!canAfford || !inStock}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-brand px-3.5 py-2 text-[length:var(--type-card-meta)] font-medium transition-colors ${
                !canAfford || !inStock
                  ? 'cursor-not-allowed border border-[var(--brand-color-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)]'
                  : uiSurfaces.buttonPrimary
              } ${uiSurfaces.focusRing}`}
              title={!canAfford ? '可用绿色积分不足' : !inStock ? '已售罄' : '兑换'}
            >
              {!canAfford ? <Lock className="h-3.5 w-3.5" /> : <ShoppingCart className="h-3.5 w-3.5" />}
              兑换
            </button>
          </div>
          {!canAfford && (
            <p className={`mt-2 tabular-nums text-[length:var(--type-card-meta)] ${uiSurfaces.statusError}`}>
              还差 {formatPoints(activeCost - userPoints)} 绿分
            </p>
          )}
          {!inStock && (
            <p className={`mt-2 text-[length:var(--type-card-meta)] ${uiSurfaces.mutedText}`}>已售罄</p>
          )}
        </div>
      </div>
    </article>
  );
}
