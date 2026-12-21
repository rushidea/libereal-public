'use client';

import Image from 'next/image';

import { useState } from 'react';
import { ShoppingCart, Lock, Package } from 'lucide-react';
import { PRODUCT_CATEGORY_LABELS, PRODUCT_CATEGORY_COLORS, ProductCategory, formatPoints } from '@/lib/points';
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
    <div className={`${uiSurfaces.panel} rounded-brand overflow-hidden border-[var(--surface-border)] shadow-[var(--shadow-panel)] transition-all hover:shadow-[var(--shadow-panel-strong)]`}>
      <div className="h-36 bg-gradient-to-br from-emerald-50/60 to-violet-100/60 flex items-center justify-center relative">
        {product.imageUrl ? (
          <Image src={product.imageUrl} alt={product.name} width={300} height={144} className="w-full h-full object-cover" suppressHydrationWarning />
        ) : (
          <div className="text-emerald-300">
            <Package className="w-12 h-12" />
          </div>
        )}
        <span className={`absolute top-2 left-2 px-2 py-0.5 rounded text-[length:var(--type-meta)] font-medium ${PRODUCT_CATEGORY_COLORS[product.category as ProductCategory] || 'bg-gray-100 text-[var(--brand-color-text)]'}`}>
          {PRODUCT_CATEGORY_LABELS[product.category as ProductCategory] || product.category}
        </span>
        {product.stock !== -1 && (
          <span className={`absolute right-2 top-2 rounded-brand px-2 py-0.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.panelStrong} ${uiSurfaces.textSecondary}`}>
            库存 {product.stock}
          </span>
        )}
      </div>

      <div className="p-4">
        <h3 className={`mb-1 line-clamp-1 font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>{product.name}</h3>
        {product.description && (
          <p className={`mb-2 h-8 line-clamp-2 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{product.description}</p>
        )}

        {hasVariants && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {variants.map((v, i) => (
              <button
                key={i}
                onClick={() => setSelected(i)}
                className={`px-2 py-1 text-[length:var(--type-meta)] rounded-lg border transition-colors ${
                  selected === i
                    ? 'border-emerald-500 bg-emerald-50 text-[var(--brand-color-text-interactive)] font-medium'
                    : 'border-gray-200 text-[var(--brand-color-text-secondary)] hover:border-gray-300 bg-white/60'
                } min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}
              >
                {v.name} <span className="opacity-70 tabular-nums">{formatPoints(v.cost)} 绿分</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between mt-2">
          <div>
            <div className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>所需绿色积分</div>
            <div className="text-[length:var(--type-card-title)] font-medium text-[var(--brand-color-text-interactive)] tabular-nums">{formatPoints(activeCost)} 绿分</div>
          </div>
          <button
            onClick={() => onRedeem(product, hasVariants ? selected : undefined)}
            disabled={!canAfford || !inStock}
            className={`px-3 py-2 rounded-brand text-[length:var(--type-body)] font-medium flex items-center gap-1.5 transition-colors ${
              !canAfford || !inStock
                ? 'bg-gray-100 text-[var(--brand-color-text-secondary)] cursor-not-allowed'
                : `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`
            } min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}
            title={!canAfford ? '可用绿色积分不足' : !inStock ? '已售罄' : '兑换'}
          >
            {!canAfford ? <Lock className="w-3.5 h-3.5" /> : <ShoppingCart className="w-3.5 h-3.5" />}
            兑换
          </button>
        </div>
        {!canAfford && (
          <p className={`mt-2 text-[length:var(--type-meta)] ${uiSurfaces.statusError} tabular-nums`}>还差 {formatPoints(activeCost - userPoints)} 绿分</p>
        )}
        {!inStock && (
          <p className={`mt-2 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>已售罄</p>
        )}
      </div>
    </div>
  );
}
