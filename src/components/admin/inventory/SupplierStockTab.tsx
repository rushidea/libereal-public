'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminFilterBar, AdminPagination, adminErrorMessage } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { catalogLink } from '@/components/admin/products/catalog-controls';
import { SupplierEditDrawer } from './SupplierEditDrawer';
import {
  formatSupplierDate,
  formatSupplierQuantity,
  rowCatalogNumber,
  rowSpec,
  supplierModeLabels,
  supplierStockModes,
  supplierStatusLabels,
  supplierStatuses,
  type SupplierInventoryRow,
} from './supplier-types';

export type SupplierStockTabProps = {
  search: string;
  onSearchChange: (search: string) => void;
  canWrite: boolean;
  revision: number;
  onChanged: () => void;
};

type CategoryLike = { name?: string };
type Facets = { brands: string[]; categories: string[] };
type ListResponse = { key: string; data: { page: number; pageSize: number; total: number; accounts: SupplierInventoryRow[] } } | { key: string; error: string };

const emptyFacets: Facets = { brands: [], categories: [] };
const facetOptions = {
  status: [
    { value: '', label: '全部厂家货态' },
    ...supplierStatuses.map((value) => ({ value, label: supplierStatusLabels[value] })),
  ],
  mode: [
    { value: '', label: '全部库存模式' },
    ...supplierStockModes.map((value) => ({ value, label: supplierModeLabels[value] })),
  ],
  locked: [
    { value: '', label: '全部锁定状态' },
    { value: 'true', label: '已锁定' },
    { value: 'false', label: '未锁定' },
  ],
} as const;

const statusTone: Record<string, string> = {
  in_stock: uiSurfaces.semantic.badge.success,
  limited: uiSurfaces.semantic.badge.warning,
  out_of_stock: uiSurfaces.semantic.badge.error,
  inquiry: uiSurfaces.semantic.badge.info,
};

function flattenCategories(categories: unknown): string[] {
  if (!Array.isArray(categories)) return [];
  const output = (categories as CategoryLike[]).flatMap((item) => typeof item.name === 'string' && item.name.trim() ? [item.name.trim()] : []);
  return [...new Set(output)].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}
function productHref(row: SupplierInventoryRow) {
  const catalog = rowCatalogNumber(row);
  return `/admin/products?search=${encodeURIComponent(catalog)}`;
}

/** Supplier stock list with server-side filters and an MFA-gated edit action. */
export function SupplierStockTab({ search, onSearchChange, canWrite, revision, onChanged }: SupplierStockTabProps) {
  const [query, setQuery] = useState({ search, brand: '', category: '', supplierStatus: '', stockMode: '', locked: '', page: 1, pageSize: 25 });
  const [response, setResponse] = useState<ListResponse>();
  const [selected, setSelected] = useState<SupplierInventoryRow | null>(null);
  const [facets, setFacets] = useState<Facets>(emptyFacets);
  const [retry, setRetry] = useState(0);

  if (query.search !== search) setQuery((current) => ({ ...current, search, page: 1 }));
  const { brand, category, supplierStatus, stockMode, locked, page, pageSize } = query;
  const params = new URLSearchParams();
  params.set('search', search);
  if (brand) params.set('brand', brand);
  if (category) params.set('category', category);
  if (supplierStatus) params.set('supplierStatus', supplierStatus);
  if (stockMode) params.set('stockMode', stockMode);
  if (locked) params.set('locked', locked);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  const listUrl = `/api/admin/inventory/supplier?${params.toString()}`;
  const requestKey = `${revision}/${retry}/${listUrl}`;
  const current = response?.key === requestKey ? response : undefined;
  const list = current && 'data' in current ? current.data : undefined;
  const error = current && 'error' in current ? current.error : undefined;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(listUrl, { cache: 'no-store', signal: controller.signal });
        const data = await result.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!result.ok || !data) {
          setResponse({ key: requestKey, error: adminErrorMessage(data?.error, { status: result.status, fallback: '厂家库存列表加载失败，请重试。' }) });
          return;
        }
        const supplierList = data as { page: number; pageSize: number; total: number; accounts: SupplierInventoryRow[] };
        const lastPage = Math.max(1, Math.ceil(supplierList.total / supplierList.pageSize));
        if (page > lastPage) {
          setQuery((previous) => ({ ...previous, page: lastPage }));
          return;
        }
        setResponse({ key: requestKey, data: supplierList });
      } catch {
        if (!controller.signal.aborted) setResponse({ key: requestKey, error: '厂家库存列表加载失败，请检查网络后重试。' });
      }
    }
    void load();
    return () => controller.abort();
  }, [listUrl, page, requestKey]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/products/meta', { cache: 'no-store', signal: controller.signal })
      .then((result) => result.ok ? result.json() : null)
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        setFacets({ brands: Array.isArray(data.brands) ? data.brands.filter((item: unknown): item is string => typeof item === 'string') : [], categories: flattenCategories(data.categories) });
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  function updateFilter<Key extends 'brand' | 'category' | 'supplierStatus' | 'stockMode' | 'locked'>(key: Key, value: string) {
    setQuery((currentQuery) => ({ ...currentQuery, [key]: value, page: 1 }));
  }

  function resetFilters() {
    setQuery((currentQuery) => ({ ...currentQuery, brand: '', category: '', supplierStatus: '', stockMode: '', locked: '', page: 1 }));
    onSearchChange('');
  }

  const groups = [
    {
      id: 'supplier-brand', label: '品牌', value: brand, onChange: (value: string) => updateFilter('brand', value),
      options: [{ value: '', label: '全部品牌' }, ...facets.brands.map((value) => ({ value, label: value }))],
    },
    {
      id: 'supplier-category', label: '分类', value: category, onChange: (value: string) => updateFilter('category', value),
      options: [{ value: '', label: '全部分类' }, ...facets.categories.map((value) => ({ value, label: value }))],
    },
    { id: 'supplier-status', label: '厂家货态', value: supplierStatus, onChange: (value: string) => updateFilter('supplierStatus', value), options: facetOptions.status },
    { id: 'supplier-mode', label: '库存模式', value: stockMode, onChange: (value: string) => updateFilter('stockMode', value), options: facetOptions.mode },
    { id: 'supplier-locked', label: '锁定状态', value: locked, onChange: (value: string) => updateFilter('locked', value), options: facetOptions.locked },
  ];

  return (
    <div className="space-y-4">
      <AdminFilterBar
        value={search}
        onSearch={(value) => { setQuery((currentQuery) => ({ ...currentQuery, search: value, page: 1 })); onSearchChange(value); }}
        searchLabel="搜索厂家库存"
        placeholder="商品名称、货号或规格货号"
        groups={groups}
        onReset={resetFilters}
      />
      {!current && <p role="status" className={`py-8 text-center ${uiSurfaces.textSecondary}`}>正在加载厂家库存</p>}
      {error && (
        <div role="alert" className={`flex flex-wrap items-center gap-3 ${uiSurfaces.statusError}`}>
          <p>{error}</p>
          <button type="button" className={`${uiSurfaces.button} ${workbenchControl}`} onClick={() => setRetry((value) => value + 1)}>重试</button>
        </div>
      )}
      {list && (
        <>
          <div className={`overflow-x-auto rounded-brand-lg ${uiSurfaces.panel}`} role="region" aria-label="厂家库存列表" tabIndex={0}>
            <table className={`w-full min-w-[76rem] text-start text-sm ${uiSurfaces.text}`}>
              <thead className={`${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
                <tr>
                  <th scope="col" className="px-3 py-3 text-left font-medium">商品 / 规格</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">货号 / 规格</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">库存模式</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">厂家货态</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">厂家数量</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">厂家货期</th>
                  <th scope="col" className="px-3 py-3 text-left font-medium">锁定 / 最近同步</th>
                  {canWrite && <th scope="col" className="px-3 py-3 text-left font-medium">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-subtle)]">
                {list.accounts.length === 0 ? (
                  <tr><td colSpan={canWrite ? 8 : 7} className={`px-3 py-10 text-center ${uiSurfaces.textSecondary}`}>没有符合条件的厂家库存</td></tr>
                ) : list.accounts.map((row) => {
                  const catalog = rowCatalogNumber(row);
                  const spec = rowSpec(row);
                  return (
                    <tr key={`${row.productId}-${row.variantId || 'product'}`}>
                      <td className="max-w-72 px-3 py-3 align-top">
                        <Link className={`font-medium ${catalogLink}`} href={productHref(row)}>{row.product?.name || catalog}</Link>
                        {row.product?.brand && <div className={`text-xs ${uiSurfaces.textSecondary}`}>{row.product.brand}</div>}
                      </td>
                      <td className="px-3 py-3 align-top tabular-nums">
                        <div>{row.product?.catalogNumber || catalog}</div>
                        {row.variant && row.variant.catalogNumber !== row.product?.catalogNumber && (
                          <div className={`text-xs ${uiSurfaces.textSecondary}`}>规格货号 {row.variant.catalogNumber}</div>
                        )}
                        {spec && <div className={`text-xs ${uiSurfaces.textSecondary}`}>{spec}{row.variant?.salesUnit || row.product?.salesUnit ? ` · ${row.variant?.salesUnit || row.product?.salesUnit}` : ''}</div>}
                      </td>
                      <td className="px-3 py-3 align-top">{supplierModeLabels[row.stockMode] || row.stockMode || '未知'}</td>
                      <td className="px-3 py-3 align-top"><span className={`inline-flex rounded-md px-2 py-0.5 text-xs ${statusTone[row.supplierStatus] || uiSurfaces.semantic.badge.info}`}>{supplierStatusLabels[row.supplierStatus] || row.supplierStatus || '未知'}</span></td>
                      <td className="px-3 py-3 align-top tabular-nums">{formatSupplierQuantity(row.supplierQuantity)}</td>
                      <td className="px-3 py-3 align-top">{row.supplierLeadTime || '—'}</td>
                      <td className="px-3 py-3 align-top">
                        <div>{row.supplierStatusLocked ? '已锁定' : '未锁定'}</div>
                        <div className={`text-xs ${uiSurfaces.textSecondary}`}>{formatSupplierDate(row.supplierSyncedAt)}</div>
                      </td>
                      {canWrite && (
                        <td className="px-3 py-3 align-top">
                          <button type="button" className={catalogLink} onClick={() => setSelected(row)} aria-label={`编辑 ${catalog}`}>
                            编辑
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <AdminPagination
            page={list.page}
            pageSize={list.pageSize}
            total={list.total}
            pageSizeOptions={[25, 50, 100]}
            onPageChange={(nextPage) => setQuery((currentQuery) => ({ ...currentQuery, page: nextPage }))}
            onPageSizeChange={(nextSize) => setQuery((currentQuery) => ({ ...currentQuery, pageSize: nextSize, page: 1 }))}
            disabled={!current}
          />
        </>
      )}
      <SupplierEditDrawer
        key={selected ? `${selected.productId}-${selected.variantId || 'product'}` : 'closed'}
        row={selected}
        canWrite={canWrite}
        onClose={() => setSelected(null)}
        onChanged={onChanged}
      />
    </div>
  );
}
