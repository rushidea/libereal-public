'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ProductsTable } from '@/components/admin/products/ProductsTable';
import { ProductEditorDrawer } from '@/components/admin/products/ProductEditorDrawer';
import { ProductImportModal } from '@/components/admin/products/ProductImportModal';
import { CategoryFields, catalogAlert } from '@/components/admin/products/catalog-controls';
import type {
  CatalogBatchAction, CatalogFilters, CatalogMeta, ProductList, ProductPlacement, ProductRow,
} from '@/components/admin/products/types';
import {
  AdminConfirmDialog, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCards, AdminStickyBatchBar,
  adminErrorMessage, useAdminMfaAction, type AdminActiveFilterChip, type AdminFilterGroup, type AdminStatCard,
} from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import type { ProductImportResult } from '@/lib/product-import-contract';
import { uiSurfaces } from '@/lib/ui-surfaces';

const emptyFilters: CatalogFilters = {
  search: '', brand: '', category: '', subcategory: '', listing: 'all', hazardous: 'all', loginOnly: 'all',
  pricingMode: 'all', missing: 'none', hasVariants: 'all', sort: 'updated',
};
const emptyPlacement: ProductPlacement = { category: '', subcategory: '', type: '' };
const emptyMeta: CatalogMeta = { brands: [], categories: [] };
const batchLimit = 500;

const actionLabels: Record<CatalogBatchAction, string> = {
  list: '上架', unlist: '下架', set_hazardous: '标为危化', clear_hazardous: '取消危化',
  set_login_only: '设为仅会员询价', clear_login_only: '取消仅会员',
  set_category: '修改分类', soft_delete: '移入回收站', restore: '恢复',
};

const activeBatch: CatalogBatchAction[] = ['list', 'unlist', 'set_category', 'set_hazardous', 'clear_hazardous', 'set_login_only', 'clear_login_only', 'soft_delete'];
const options = (values: Array<[string, string]>) => values.map(([value, label]) => ({ value, label }));
const taxonomyOptions = (first: string, names: string[]) => [{ value: '', label: first }, ...names.map((name) => ({ value: name, label: name }))];

type Confirmation = { action: CatalogBatchAction; ids: string[]; row?: ProductRow };
type ListRequest = { key: string; data?: ProductList; error?: string };
type Editor = { mode: 'create' } | { mode: 'detail'; row: ProductRow };

export default function AdminProductsPage() {
  return (
    <Suspense fallback={<p role="status" className={uiSurfaces.textSecondary}>正在加载商品</p>}>
      <ProductsFromUrl />
    </Suspense>
  );
}

function ProductsFromUrl() {
  const search = useSearchParams()?.get('search') ?? '';
  return <ProductsWorkbench key={search} initialSearch={search} />;
}

function ProductsWorkbench({ initialSearch }: { initialSearch: string }) {
  const { show } = useToast();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const [query, setQuery] = useState({ filters: { ...emptyFilters, search: initialSearch }, page: 1, pageSize: 30 });
  const { filters, page, pageSize } = query;
  const [resetKey, setResetKey] = useState(0);
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<ListRequest>();
  const [meta, setMeta] = useState<CatalogMeta>(emptyMeta);
  const [metaError, setMetaError] = useState<string>();
  const [permissions, setPermissions] = useState<string[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<Editor>();
  const [importOpen, setImportOpen] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>();
  const [confirmError, setConfirmError] = useState<string>();
  const [placement, setPlacement] = useState(emptyPlacement);
  const canWrite = permissions.includes('products.write');
  const canWritePrices = permissions.includes('pricing.write');
  const canReadCost = canReadProductCostPrice(permissions);

  const params = new URLSearchParams({ ...filters, page: String(page), pageSize: String(pageSize) });
  const listUrl = `/api/admin/products?${params}`;
  const requestKey = `${listUrl}:${revision}`;
  const list = response?.key === requestKey ? response.data : undefined;
  const listError = response?.key === requestKey ? response.error : undefined;
  const loading = response?.key !== requestKey;

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/access?view=current', { cache: 'no-store', signal: controller.signal })
      .then((result) => result.ok ? result.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.permissions)) setPermissions(data.permissions);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/products/meta', { cache: 'no-store', signal: controller.signal }).then(async (result) => {
      const data = await result.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!result.ok || !data) {
        setMetaError(adminErrorMessage(data?.error, { status: result.status, fallback: '品牌与分类加载失败。' }));
        return;
      }
      setMeta(data);
      setMetaError(undefined);
    }).catch(() => {
      if (!controller.signal.aborted) setMetaError('品牌与分类加载失败。');
    });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch(listUrl, { cache: 'no-store', signal: controller.signal }).then(async (result) => {
      const data = await result.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!result.ok || !data) {
        setResponse({ key: requestKey, error: adminErrorMessage(data?.error, { status: result.status, fallback: '商品列表加载失败。' }) });
        return;
      }
      const lastPage = Math.max(1, data.pagination.totalPages);
      if (page > lastPage) {
        setQuery((previous) => ({ ...previous, page: lastPage }));
        return;
      }
      setResponse({ key: requestKey, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResponse({ key: requestKey, error: '商品列表加载失败，请检查网络。' });
    });
    return () => controller.abort();
  }, [listUrl, page, requestKey]);

  function updateFilters(patch: Partial<CatalogFilters>) {
    setQuery((previous) => ({ ...previous, page: 1, filters: { ...previous.filters, ...patch } }));
    setSelected(new Set());
  }

  function selectStat(id: string | null) {
    updateFilters({
      listing: id === 'listed' || id === 'unlisted' || id === 'trash' ? id : 'all',
      hazardous: id === 'hazardous' ? 'true' : 'all',
      missing: id === 'missingOriginalPrice' ? 'originalPrice' : 'none',
    });
  }

  function toggle(ids: string[]) {
    const next = new Set(selected);
    const removing = ids.every((id) => next.has(id));
    for (const id of ids) {
      if (removing) next.delete(id);
      else next.add(id);
    }
    if (next.size > batchLimit) {
      show(`单次最多选择 ${batchLimit} 个商品。`, 'info');
      return;
    }
    setSelected(next);
  }

  function confirm(action: CatalogBatchAction, row?: ProductRow) {
    setConfirmError(undefined);
    setPlacement(emptyPlacement);
    setConfirmation({ action, ids: row ? [row.id] : [...selected], row });
  }

  async function mutate<T>(url: string, method: string, data: Record<string, unknown>): Promise<{ data?: T; error?: string }> {
    try {
      const result = await runWithMfa(async (stepUpToken) => {
        const response = await fetch(url, {
          method, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...data, ...(stepUpToken ? { stepUpToken } : {}) }),
        });
        const body = await response.json().catch(() => null);
        return { status: response.status, ok: response.ok, error: body?.error, data: body as T | null };
      });
      if (result.kind === 'authenticator-required') return { error: result.message };
      if (result.kind !== 'response') return {};
      const { response } = result;
      return response.ok && response.data ? { data: response.data } : { error: adminErrorMessage(response.error, { status: response.status }) };
    } catch {
      return { error: '操作失败，请检查网络后重试。' };
    }
  }

  async function saveProduct(payload: Record<string, unknown>, creating: boolean) {
    const result = await mutate<{ product: unknown }>('/api/admin/products', creating ? 'POST' : 'PUT', payload);
    if (result.data) {
      setEditor(undefined);
      setRevision((value) => value + 1);
      show(creating ? '商品已创建' : '商品已保存', 'success');
    }
    return result.error;
  }

  async function performAction(catalogNumber: string) {
    if (!confirmation) return;
    const { action, ids, row } = confirmation;
    if (action === 'set_category' && !placement.category) {
      setConfirmError('请选择一级分类。');
      return;
    }
    setConfirmError(undefined);
    const result = row
      ? await mutate<{ success: boolean }>(`/api/admin/products/${encodeURIComponent(row.id)}`, action === 'restore' ? 'POST' : 'DELETE',
        action === 'restore' && catalogNumber ? { catalogNumber } : {})
      : await mutate<{ updatedCount: number; skippedCount: number }>('/api/admin/products', 'PATCH', {
        action, ids, ...(action === 'set_category' ? placement : {}),
      });
    if (result.error) setConfirmError(result.error);
    if (result.data) {
      const count = 'updatedCount' in result.data ? result.data.updatedCount : 1;
      const skipped = 'skippedCount' in result.data && result.data.skippedCount > 0 ? `，跳过 ${result.data.skippedCount} 个` : '';
      setConfirmation(undefined);
      setSelected(new Set());
      setRevision((value) => value + 1);
      show(`已处理 ${count} 个商品${skipped}`, 'success');
    }
  }

  function imported(result: ProductImportResult) {
    if (result.createdCount === 0) return;
    setQuery((previous) => ({
      ...previous, page: 1, filters: { ...emptyFilters, listing: result.isListed ? 'listed' : 'unlisted' },
    }));
    setResetKey((value) => value + 1);
    setSelected(new Set());
    setRevision((value) => value + 1);
    show(`已导入 ${result.createdCount} 个商品`, 'success');
  }

  const groups: AdminFilterGroup[] = [
    { id: 'brand', label: '品牌', value: filters.brand, options: taxonomyOptions('全部品牌', meta.brands), onChange: (brand) => updateFilters({ brand }) },
    {
      id: 'category', label: '一级分类', value: filters.category, options: taxonomyOptions('全部分类', meta.categories.map(({ name }) => name)),
      onChange: (category) => updateFilters({ category, subcategory: '' }),
    },
    { id: 'listing', label: '上架状态', value: filters.listing, options: options([['all', '全部商品'], ['listed', '在架'], ['unlisted', '下架'], ['trash', '回收站']]), onChange: (listing) => updateFilters({ listing }) },
  ];
  const advancedGroups: AdminFilterGroup[] = [
    {
      id: 'subcategory', label: '二级分类', value: filters.subcategory, disabled: !filters.category,
      options: taxonomyOptions('全部二级分类', meta.categories.find(({ name }) => name === filters.category)?.sub.map(({ name }) => name) ?? []),
      onChange: (subcategory) => updateFilters({ subcategory }),
    },
    { id: 'hazardous', label: '危化', value: filters.hazardous, options: options([['all', '全部'], ['true', '危化'], ['false', '非危化']]), onChange: (hazardous) => updateFilters({ hazardous }) },
    { id: 'loginOnly', label: '可见性', value: filters.loginOnly, options: options([['all', '全部'], ['true', '仅会员询价'], ['false', '全站可见']]), onChange: (loginOnly) => updateFilters({ loginOnly }) },
    { id: 'pricingMode', label: '定价模式', value: filters.pricingMode, options: options([['all', '全部'], ['fixed', '固定价'], ['inquiry', '仅询价']]), onChange: (pricingMode) => updateFilters({ pricingMode }) },
    {
      id: 'missing', label: '缺价或分类', value: filters.missing, onChange: (missing) => updateFilters({ missing }),
      options: options([['none', '不限'], ['originalPrice', '缺目录价'], ['price', '缺日常售价'], ['category', '缺分类'], ['any', '任一缺项']]),
    },
    {
      id: 'hasVariants', label: '包装规格', value: filters.hasVariants, onChange: (hasVariants) => updateFilters({ hasVariants }),
      options: options([['all', '全部'], ['true', '有规格'], ['false', '无规格']]),
    },
  ];
  const activeFilterChips: AdminActiveFilterChip[] = [];
  if (filters.brand) activeFilterChips.push({ id: 'brand', label: `品牌：${filters.brand}`, onRemove: () => updateFilters({ brand: '' }) });
  if (filters.category) activeFilterChips.push({ id: 'category', label: `分类：${filters.category}${filters.subcategory ? ` / ${filters.subcategory}` : ''}`, onRemove: () => updateFilters({ category: '', subcategory: '' }) });
  if (filters.listing !== 'all') {
    const listingLabels: Record<string, string> = { listed: '在架', unlisted: '下架', trash: '回收站' };
    activeFilterChips.push({ id: 'listing', label: `状态：${listingLabels[filters.listing] ?? filters.listing}`, onRemove: () => updateFilters({ listing: 'all' }) });
  }
  if (filters.hazardous !== 'all') activeFilterChips.push({ id: 'hazardous', label: filters.hazardous === 'true' ? '危化：是' : '危化：否', onRemove: () => updateFilters({ hazardous: 'all' }) });
  if (filters.loginOnly !== 'all') activeFilterChips.push({ id: 'loginOnly', label: filters.loginOnly === 'true' ? '可见性：仅会员询价' : '可见性：全站可见', onRemove: () => updateFilters({ loginOnly: 'all' }) });
  if (filters.pricingMode !== 'all') activeFilterChips.push({ id: 'pricingMode', label: filters.pricingMode === 'fixed' ? '定价：固定价' : '定价：仅询价', onRemove: () => updateFilters({ pricingMode: 'all' }) });
  if (filters.missing !== 'none') {
    const missingLabels: Record<string, string> = { originalPrice: '缺目录价', price: '缺日常售价', category: '缺分类', any: '任一缺项' };
    activeFilterChips.push({ id: 'missing', label: `缺项：${missingLabels[filters.missing] ?? filters.missing}`, onRemove: () => updateFilters({ missing: 'none' }) });
  }
  if (filters.hasVariants !== 'all') activeFilterChips.push({ id: 'hasVariants', label: filters.hasVariants === 'true' ? '规格：有规格' : '规格：无规格', onRemove: () => updateFilters({ hasVariants: 'all' }) });
  const hasActiveFilters = Boolean(
    filters.search || filters.brand || filters.category || filters.subcategory || filters.listing !== 'all'
    || filters.hazardous !== 'all' || filters.loginOnly !== 'all' || filters.pricingMode !== 'all' || filters.missing !== 'none' || filters.hasVariants !== 'all'
  );
  const stats = list?.stats ?? response?.data?.stats;
  const statCards: AdminStatCard[] = [
    { id: 'all', label: '全部', value: stats?.totalProducts ?? '—', active: filters.listing === 'all' && filters.hazardous === 'all' && filters.missing === 'none' },
    { id: 'listed', label: '在架', value: stats?.listed ?? '—', tone: 'success', active: filters.listing === 'listed' },
    { id: 'unlisted', label: '下架', value: stats?.unlisted ?? '—', active: filters.listing === 'unlisted' },
    { id: 'missingOriginalPrice', label: '缺目录价', value: stats?.missingOriginalPrice ?? '—', tone: 'warning', active: filters.missing === 'originalPrice' },
    { id: 'hazardous', label: '危化', value: stats?.hazardous ?? '—', tone: 'warning', active: filters.hazardous === 'true' },
    { id: 'trash', label: '回收站', value: stats?.trash ?? '—', active: filters.listing === 'trash' },
  ];
  const pageIds = list?.products.map(({ id }) => id) ?? [];
  const batchActions: CatalogBatchAction[] = filters.listing === 'trash' ? ['restore'] : activeBatch;
  const confirmingRestore = confirmation?.action === 'restore';
  const confirmingDelete = confirmation?.action === 'soft_delete';

  return (
    <div className="space-y-3 pb-20">
      <AdminPageHeader
        title="商品库"
        titleExtra={typeof stats?.totalProducts === 'number' ? (
          <span className={`tabular-nums ${uiSurfaces.badge}`}>共 {stats.totalProducts.toLocaleString('zh-CN')} 件</span>
        ) : undefined}
        primaryAction={canWrite ? { label: '新增商品', disabled: !canWritePrices, onClick: () => setEditor({ mode: 'create' }) } : undefined}
        secondaryActions={(
          <>
            <Link href="/admin/pricing-adjustments" className={uiSurfaces.button}>前往集中调价</Link>
            {canWrite && <button type="button" className={uiSurfaces.button} disabled={!canWritePrices} onClick={() => setImportOpen(true)}>批量建品导入</button>}
          </>
        )}
      />
      <AdminStatCards cards={statCards} onSelect={selectStat} label="商品统计" />
      <AdminFilterBar
        value={filters.search} onSearch={(search) => updateFilters({ search })} resetKey={resetKey}
        searchLabel="搜索商品" placeholder="名称、货号、规格货号、品牌或 CAS 号"
        groups={groups}
        advancedGroups={advancedGroups}
        activeFilterChips={activeFilterChips}
        hasActiveFilters={hasActiveFilters}
        onReset={() => { updateFilters(emptyFilters); setResetKey((value) => value + 1); }}
        sort={{
          label: '排序', value: filters.sort, onChange: (sort) => updateFilters({ sort }),
          options: options([['updated', '最近更新'], ['newest', '最新创建'], ['price-asc', '售价从低到高'], ['price-desc', '售价从高到低'], ['catalog', '按货号']]),
        }}
      />
      {metaError && <p role="alert" className={catalogAlert}>{metaError} <button type="button" className={uiSurfaces.button} onClick={() => setRevision((value) => value + 1)}>重试</button></p>}
      {listError && (
        <div role="alert" className={`flex flex-wrap items-center gap-2 ${catalogAlert}`}>
          {listError}
          <button type="button" className={uiSurfaces.button} onClick={() => setRevision((value) => value + 1)}>重试</button>
        </div>
      )}
      {loading && <p role="status" className={`py-8 text-center ${uiSurfaces.textSecondary}`}>正在加载商品</p>}
      {list && (
        <>
          <ProductsTable
            rows={list.products} selected={selected} canWrite={canWrite}
            onToggle={(id) => toggle([id])} onTogglePage={() => toggle(pageIds)}
            onOpen={(row) => setEditor({ mode: 'detail', row })}
            onTrash={(row) => confirm('soft_delete', row)} onRestore={(row) => confirm('restore', row)}
          />
          <AdminPagination page={page} pageSize={pageSize} total={list.pagination.total} pageSizeOptions={[30, 50, 100]}
            onPageChange={(page) => setQuery((previous) => ({ ...previous, page }))}
            onPageSizeChange={(pageSize, page) => setQuery((previous) => ({ ...previous, pageSize, page }))}
          />
        </>
      )}
      {canWrite && (
        <AdminStickyBatchBar selectedCount={selected.size} allSelected={pageIds.every((id) => selected.has(id))}
          onSelectAll={pageIds.length ? () => toggle(pageIds.filter((id) => !selected.has(id))) : undefined}
          selectAllLabel="全选本页" onClearSelection={() => setSelected(new Set())}
          actions={batchActions.map((action) => ({
            id: action, label: `批量${actionLabels[action]}`, onClick: () => confirm(action),
            variant: action === 'soft_delete' ? 'danger' : 'default', disabled: mfaPending || loading,
          }))}
        />
      )}
      {confirmation && (
        <AdminConfirmDialog open
          title={confirmation.row ? `${actionLabels[confirmation.action]}商品` : `批量${actionLabels[confirmation.action]}`}
          description={(
            <div className="space-y-3">
              <p>{confirmation.row ? confirmation.row.name : `已选 ${confirmation.ids.length} 个商品。`}</p>
              {confirmingDelete && <p>商品和规格将从前台隐藏，订单及库存记录保留。</p>}
              {confirmingRestore && <p>商品将恢复为下架状态。</p>}
              {confirmation.action === 'set_category' && (
                <fieldset disabled={mfaPending}>
                  <CategoryFields categories={meta.categories} value={placement} onChange={setPlacement} />
                </fieldset>
              )}
              {confirmError && <p role="alert" className={catalogAlert}>{confirmError}</p>}
            </div>
          )}
          reason={confirmingRestore && confirmation.row ? { label: '新货号（选填）', required: false } : undefined}
          tone={confirmingDelete ? 'danger' : 'default'} confirmLabel={actionLabels[confirmation.action]} loading={mfaPending}
          onConfirm={(value) => void performAction(value)} onCancel={() => setConfirmation(undefined)}
        />
      )}
      {editor && (
        <ProductEditorDrawer
          row={editor.mode === 'detail' ? editor.row : undefined} meta={meta}
          canWrite={canWrite} canWritePrices={canWritePrices} canReadCost={canReadCost} saving={mfaPending}
          onClose={() => setEditor(undefined)} onSave={saveProduct}
        />
      )}
      {importOpen && (
        <ProductImportModal meta={meta} onClose={() => setImportOpen(false)} onImported={imported}
          onRequest={(body) => mutate('/api/admin/products/import', 'POST', body)}
        />
      )}
      {mfaDialog}
    </div>
  );
}
