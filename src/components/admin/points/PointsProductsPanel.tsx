'use client';

import { useState } from 'react';
import { AdminConfirmDialog, AdminFilterBar, AdminPagination, AdminStatCards } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PointsTable } from './PointsTable';
import { ProductEditDrawer } from './ProductEditDrawer';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsMutation, usePointsResource } from './points-workbench-requests';
import {
  badgeClass, categoryBadge, pointsButton, pointsDangerButton, pointsPrimaryButton,
  productCategories, workbenchErrorBox, workbenchSuccessBox,
} from './points-styles';
import type { PointsProduct } from './types';

const statuses = [
  { value: '', label: '全部礼遇', tone: 'default' },
  { value: 'active', label: '已上架', tone: 'success' },
  { value: 'inactive', label: '已下架', tone: 'default' },
  { value: 'low', label: '库存紧张', tone: 'warning' },
] as const;
const active = (product: PointsProduct) => product.isActive === true || product.isActive === 1;

function parseProductVariants(metadata: string | null): Array<{ name: string; cost: number }> {
  if (!metadata) return [];
  try {
    const parsed: unknown = JSON.parse(metadata);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const variants = (parsed as Record<string, unknown>).variants;
    if (!Array.isArray(variants)) return [];
    return variants
      .filter((v): v is { name: string; cost: number } => {
        if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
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
  } catch {
    return [];
  }
}

function matchesStatus(product: PointsProduct, status: string) {
  if (status === 'active') return active(product);
  if (status === 'inactive') return !active(product);
  if (status === 'low') return product.stock >= 0 && product.stock <= 5;
  return true;
}

export function PointsProductsPanel() {
  const { canRead, canWrite } = useAdminPointsPermissions();
  const list = usePointsResource<{ products?: PointsProduct[] }>(
    canRead ? '/api/admin/points/products?includeInactive=true' : null, '礼遇列表读取失败，请重试。',
  );
  const { mutate, error, saving, mfaDialog } = usePointsMutation();
  const [query, setQuery] = useState({ q: '', category: '', status: '', page: 1, pageSize: 20 });
  const [editor, setEditor] = useState<{ product: PointsProduct | null }>();
  const [deleting, setDeleting] = useState<PointsProduct | null>(null);
  const [notice, setNotice] = useState('');

  const keyword = query.q.trim().toLowerCase();
  const matches = (list.data?.products ?? []).filter((product) =>
    (!query.category || product.category === query.category) &&
    (!keyword || [product.name, product.description].some((value) => value?.toLowerCase().includes(keyword))),
  );
  const filtered = matches.filter((product) => matchesStatus(product, query.status));
  const maxPage = Math.max(1, Math.ceil(filtered.length / query.pageSize));
  const page = Math.min(query.page, maxPage);
  const rows = filtered.slice((page - 1) * query.pageSize, page * query.pageSize);
  const setStatus = (status: string) => setQuery((current) => ({ ...current, status, page: 1 }));

  if (list.data && !list.loading && page !== query.page) setQuery({ ...query, page });

  async function changeProduct(product: PointsProduct, remove: boolean) {
    setDeleting(null);
    setNotice('');
    if (!canWrite || saving) return;
    const result = await mutate(`/api/admin/points/products/${encodeURIComponent(product.id)}`, remove ? 'DELETE' : 'PATCH',
      remove ? undefined : { isActive: !active(product) }, remove ? '删除礼遇失败，请重试。' : '更新上架状态失败，请重试。');
    if (!result) return;
    setNotice(remove ? '礼遇已删除。' : active(product) ? '礼遇已下架。' : '礼遇已上架。');
    list.reload();
  }

  return (
    <div className="space-y-4">
      <AdminStatCards label="礼遇库存与状态统计" cards={statuses.map(({ value, label, tone }) => ({
        id: value || 'all', label, tone, value: list.data ? matches.filter((product) => matchesStatus(product, value)).length : '—',
        active: query.status === value, description: value === 'low' ? '有限库存 ≤ 5' : undefined,
      }))} onSelect={(id) => setStatus(!id || id === 'all' ? '' : id)} />
      <AdminFilterBar value={query.q} placeholder="搜索礼遇名称或描述"
        onSearch={(q) => setQuery((current) => ({ ...current, q, page: 1 }))}
        onReset={() => setQuery((current) => ({ ...current, q: '', category: '', status: '', page: 1 }))}
        groups={[
          { id: 'category', label: '商品分类', value: query.category, options: [{ value: '', label: '全部分类' }, ...productCategories],
            onChange: (category) => setQuery((current) => ({ ...current, category, page: 1 })) },
          { id: 'status', label: '库存与状态', value: query.status, options: statuses, onChange: setStatus },
        ]}>
        {canWrite && <button type="button" className={pointsPrimaryButton} disabled={saving}
          onClick={() => { setNotice(''); setEditor({ product: null }); }}>新增礼遇</button>}
      </AdminFilterBar>
      {(error || list.error) && <p role="alert" className={workbenchErrorBox}>{error || list.error}</p>}
      {notice && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
      <PointsTable label="积分礼遇列表" columns={['礼遇', '分类', '兑换积分（绿分）', '库存', '上架状态', ...(canWrite ? ['操作'] : [])]}
        loading={list.loading} empty={!rows.length}>
        {rows.map((product) => {
          const category = categoryBadge(product.category);
          const variants = parseProductVariants(product.metadata);
          const variantCosts = variants.map((v) => v.cost);
          const minCost = variantCosts.length ? Math.min(...variantCosts) : product.pointsCost;
          const maxCost = variantCosts.length ? Math.max(...variantCosts) : product.pointsCost;
          const hasPriceMismatch = variants.length > 0 && product.pointsCost !== minCost;
          return (
            <tr key={product.id}>
              <td className="min-w-40">{product.name}{product.description && <p className={`line-clamp-2 ${uiSurfaces.textSecondary}`}>{product.description}</p>}</td>
              <td className="whitespace-nowrap"><span className={category.className}>{category.label}</span></td>
              <td className="tabular-nums">
                {variants.length > 0 ? (
                  <div className="space-y-0.5">
                    <div>
                      {minCost === maxCost
                        ? `${minCost.toLocaleString('zh-CN')} 绿分`
                        : `${minCost.toLocaleString('zh-CN')} ~ ${maxCost.toLocaleString('zh-CN')} 绿分`}
                    </div>
                    <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                      {variants.map((v) => `${v.name} ${v.cost.toLocaleString('zh-CN')}`).join(' / ')}
                    </p>
                    {hasPriceMismatch && (
                      <p className={`text-xs ${uiSurfaces.statusError}`}>
                        主价 {product.pointsCost.toLocaleString('zh-CN')} 未对齐最低规格价
                      </p>
                    )}
                  </div>
                ) : (
                  <span>{product.pointsCost.toLocaleString('zh-CN')} 绿分</span>
                )}
              </td>
              <td className="whitespace-nowrap">{product.stock === -1 ? '不限量' : product.stock.toLocaleString('zh-CN')}</td>
              <td className="whitespace-nowrap"><span className={badgeClass(active(product) ? 'success' : 'default')}>{active(product) ? '已上架' : '已下架'}</span></td>
              {canWrite && <td>
                <div className="flex min-w-max flex-wrap gap-2">
                  <button type="button" className={pointsButton} disabled={saving} onClick={() => { setNotice(''); setEditor({ product }); }}>编辑</button>
                  <button type="button" className={pointsButton} disabled={saving} onClick={() => void changeProduct(product, false)}>{active(product) ? '下架' : '上架'}</button>
                  <button type="button" className={pointsDangerButton} disabled={saving} onClick={() => setDeleting(product)}>删除</button>
                </div>
              </td>}
            </tr>
          );
        })}
      </PointsTable>
      <AdminPagination page={page} pageSize={query.pageSize} total={filtered.length} disabled={list.loading}
        onPageChange={(page) => setQuery((current) => ({ ...current, page }))}
        onPageSizeChange={(pageSize, page) => setQuery((current) => ({ ...current, pageSize, page }))} />
      {editor && canWrite && <ProductEditDrawer product={editor.product} canWrite={canWrite} onClose={() => setEditor(undefined)}
        onSaved={() => { setEditor(undefined); setNotice('礼遇已保存。'); list.reload(); }} />}
      <AdminConfirmDialog open={deleting !== null} title="删除礼遇" tone="danger" confirmLabel="确认删除礼遇"
        description={deleting && `将永久删除「${deleting.name}」。`}
        onCancel={() => setDeleting(null)} onConfirm={() => { if (deleting) void changeProduct(deleting, true); }} />
      {mfaDialog}
    </div>
  );
}
