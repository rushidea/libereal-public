'use client';

import Link from 'next/link';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { CatalogBadge, catalogLink, formatMoney, formatQuantity, inventoryHref, storefrontHref } from './catalog-controls';
import type { ProductRow } from './types';

type ProductsTableProps = {
  rows: ProductRow[];
  selected: ReadonlySet<string>;
  canWrite: boolean;
  onToggle: (id: string) => void;
  onTogglePage: () => void;
  onOpen: (product: ProductRow) => void;
  onTrash: (product: ProductRow) => void;
  onRestore: (product: ProductRow) => void;
};

export function ProductsTable({ rows, selected, canWrite, onToggle, onTogglePage, onOpen, onTrash, onRestore }: ProductsTableProps) {
  if (!rows.length) {
    return (
      <p className={`rounded-[var(--brand-border-radius-lg)] p-8 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
        没有符合条件的商品
      </p>
    );
  }
  const allSelected = rows.every(({ id }) => selected.has(id));
  const checkbox = `size-5 rounded accent-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`;
  const columns = [
    { label: '货号', sticky: true },
    { label: '商品名称' },
    { label: '品牌 / 分类' },
    { label: '日常售价 / 目录价', right: true },
    { label: '库存' },
    { label: '状态' },
    { label: '操作', right: true },
  ];

  return (
    <div className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
      <div className="dv-admin-scroll" tabIndex={0} role="region" aria-label="商品列表">
        <table className={`w-full min-w-[64rem] border-separate border-spacing-0 text-start text-[13px] ${uiSurfaces.text}`}>
          <thead className={`text-left text-xs ${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
            <tr>
              {canWrite && (
                <th scope="col" className="dv-sticky-col dv-sticky-select w-11 px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="选择本页商品"
                    checked={allSelected}
                    ref={(element) => {
                      if (element) element.indeterminate = !allSelected && rows.some(({ id }) => selected.has(id));
                    }}
                    onChange={onTogglePage}
                    className={checkbox}
                  />
                </th>
              )}
              {columns.map((col) => (
                <th
                  scope="col"
                  key={col.label}
                  className={`px-3 py-2.5 font-medium ${col.sticky ? 'dv-sticky-col dv-sticky-after-select' : ''} ${col.right ? 'text-right' : ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.map((product) => (
              <tr key={product.id} className={selected.has(product.id) ? 'bg-[var(--surface-active)]/50' : 'hover:bg-[var(--surface-hover)]'}>
                {canWrite && (
                  <td className="dv-sticky-col dv-sticky-select px-3 py-2 align-top">
                    <input
                      type="checkbox"
                      aria-label={`选择 ${product.catalogNumber}`}
                      checked={selected.has(product.id)}
                      onChange={() => onToggle(product.id)}
                      className={checkbox}
                    />
                  </td>
                )}
                <td className="dv-sticky-col dv-sticky-after-select px-3 py-2 align-top">
                  <div className={`whitespace-nowrap font-mono text-xs font-medium ${uiSurfaces.titleText}`}>{product.catalogNumber}</div>
                  {product.variantCount > 0 && (
                    <div className="mt-0.5"><CatalogBadge>{product.variantCount} 个规格</CatalogBadge></div>
                  )}
                </td>
                <td className="max-w-72 px-3 py-2 align-top">
                  <button type="button" className={`text-left font-medium ${catalogLink}`} onClick={() => onOpen(product)}>
                    {product.name}
                  </button>
                  {product.spec && <div className={`px-1 text-xs ${uiSurfaces.textSecondary}`}>{product.spec}</div>}
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="text-[var(--text-title)]">{[product.brand, product.subBrand].filter(Boolean).join(' · ')}</div>
                  <div className={`text-xs ${uiSurfaces.textSecondary}`}>
                    {[product.category, product.subcategory, product.type].filter(Boolean).join(' / ') || '未分类'}
                  </div>
                </td>
                <td className="px-3 py-2 text-right align-top tabular-nums">
                  <div className="whitespace-nowrap font-medium">
                    {product.pricingMode === 'inquiry' ? <CatalogBadge tone="info">需询价</CatalogBadge> : formatMoney(product.price)}
                  </div>
                  <div className={`whitespace-nowrap text-xs ${uiSurfaces.textSecondary}`}>
                    目录 {product.originalPrice == null ? '—' : formatMoney(product.originalPrice)}
                  </div>
                  {product.variantPriceRange && (
                    <div className={`whitespace-nowrap text-xs ${uiSurfaces.textSecondary}`}>
                      规格 {formatMoney(product.variantPriceRange.min)}
                      {product.variantPriceRange.min !== product.variantPriceRange.max && ` – ${formatMoney(product.variantPriceRange.max)}`}
                    </div>
                  )}
                  {product.activePromotions.length > 0 && (
                    <div className="mt-1 flex flex-wrap justify-end gap-1">
                      {product.activePromotions.map((promotion) => (
                        <CatalogBadge key={promotion.id} tone={promotion.state === 'scheduled' ? 'info' : 'success'}>
                          {promotion.state === 'scheduled' ? '待生效 · ' : ''}{promotion.name}
                        </CatalogBadge>
                      ))}
                    </div>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 align-top tabular-nums">
                  <div>可用 {formatQuantity(product.inventory.availableQuantity)}</div>
                  {product.inventory.accountCount > 0 && (
                    <div className={`text-xs ${uiSurfaces.textSecondary}`}>
                      预留 {formatQuantity(product.inventory.reservedQuantity)} · 在途 {formatQuantity(product.inventory.inboundQuantity)}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2 align-top">
                  <div className="flex flex-wrap gap-1 whitespace-nowrap">
                    {product.deletedAt ? <CatalogBadge>回收站</CatalogBadge> : (
                      <CatalogBadge tone={product.isListed ? 'success' : 'default'}>{product.isListed ? '在架' : '下架'}</CatalogBadge>
                    )}
                    {product.hazardous && <CatalogBadge tone="warning">危化</CatalogBadge>}
                    {product.loginOnly && <CatalogBadge tone="info">仅会员询价</CatalogBadge>}
                  </div>
                </td>
                <td className="px-3 py-2 text-right align-top">
                  <div className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1 whitespace-nowrap">
                    <button type="button" className={catalogLink} onClick={() => onOpen(product)}>
                      {canWrite && !product.deletedAt ? '编辑' : '查看'}
                    </button>
                    {product.isListed && !product.hazardous && !product.deletedAt && (
                      <Link className={catalogLink} href={storefrontHref(product.id)} target="_blank" rel="noreferrer">
                        前台预览
                      </Link>
                    )}
                    <Link className={catalogLink} href={inventoryHref(product.catalogNumber)}>库存</Link>
                    {canWrite && (product.deletedAt
                      ? <button type="button" className={catalogLink} onClick={() => onRestore(product)}>恢复</button>
                      : <button type="button" className={catalogLink} onClick={() => onTrash(product)}>移入回收站</button>)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
