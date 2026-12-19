'use client';

import { useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Loader2, RefreshCw, RotateCcw } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminPagination,
  adminErrorMessage,
  useAdminMfaAction,
} from '@/components/admin/workbench';
import { WorkbenchPortal } from '@/components/admin/workbench/workbench-dialog';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  PRICE_LABELS,
  PRICING_API,
  type BatchDetail,
  type BatchStatus,
  type DriftedPrice,
  type RollbackReceipt,
} from './types';
import {
  BatchStatusBadge, PriceTransition, PricingRiskSummary, PricingWarnings, formatBatchDate, formatBatchScope,
  formatPrice, pricingAlert, pricingPanel, pricingButton,
} from './pricing-display';
import { pricingJson, pricingPost, usePricingQuery } from './pricing-api';

export type BatchDetailDrawerProps = {
  batchId?: string;
  onClose: () => void;
  canWrite: boolean;
  canReadCostPrice: boolean;
  onChanged?: () => void;
};

const rollbackStatuses = new Set<BatchStatus>(['failed', 'applying', 'applied', 'partially_rolled_back']);

function driftDescription(drifted: DriftedPrice[], canReadCostPrice: boolean): ReactNode {
  const visible = drifted.filter((item) => canReadCostPrice || item.field !== 'costPrice');
  return (
    <div className="space-y-3">
      <p>部分商品的线上价格已发生变化，整批回滚已取消。请核对以下漂移后再决定是否跳过。</p>
      {visible.length > 0 ? (
        <ul className="max-h-52 space-y-2 overflow-y-auto rounded-lg border border-[var(--brand-color-border)] p-3 text-sm">
          {visible.map((item, index) => (
            <li key={`${item.sku}-${item.field}-${index}`} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto]">
              <span className="font-medium">{item.sku} · {PRICE_LABELS[item.field] ?? item.field}</span>
              <span className="tabular-nums"><span className={uiSurfaces.textSecondary}>预期 {formatPrice(item.expectedAfter)}</span> → 当前 {formatPrice(item.currentLive)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className={`rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.info}`}>检测到价格字段漂移，但当前账号无权查看这些价格的具体值。</p>
      )}
      <p className={`text-xs ${uiSurfaces.textSecondary}`}>继续回滚时，系统会保留发生漂移的商品或规格。</p>
    </div>
  );
}

function detailItemRows(item: BatchDetail['items'][number], canReadCostPrice: boolean) {
  return item.changedFields
    .filter(field => field in PRICE_LABELS && (canReadCostPrice || field !== 'costPrice'))
    .map(field => ({ field, before: item.beforePrices[field], after: item.afterPrices[field] }))
    .filter(({ before, after }) => before !== undefined || after !== undefined);
}

/** Shows one immutable batch, its paged item history, and the guarded rollback action. */
export function BatchDetailDrawer({
  batchId,
  onClose,
  canWrite,
  canReadCostPrice,
  onChanged,
}: BatchDetailDrawerProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [revision, setRevision] = useState(0);
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [driftOpen, setDriftOpen] = useState(false);
  const [rollbackReason, setRollbackReason] = useState('');
  const [drifted, setDrifted] = useState<DriftedPrice[]>([]);
  const [rollbackError, setRollbackError] = useState('');
  const [rollbackPending, setRollbackPending] = useState(false);
  const { show } = useToast();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const pending = useRef(false);
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  const detailUrl = batchId ? `${PRICING_API}/batches/${encodeURIComponent(batchId)}?${params}` : null;
  const { data: detail, error, loading } = usePricingQuery<BatchDetail>(detailUrl, '调价批次详情加载失败，请重试。', revision);
  const batch = detail?.batch;
  const items = Array.isArray(detail?.items) ? detail.items : [];
  const remaining = batch ? batch.appliedItems > batch.rolledBackItems : false;
  const canRollback = Boolean(batch && canWrite && remaining && rollbackStatuses.has(batch.status));

  function closeRollbackDialogs() {
    if (rollbackPending || mfaPending) return;
    setRollbackOpen(false);
    setDriftOpen(false);
    setRollbackReason('');
    setDrifted([]);
    setRollbackError('');
  }

  async function submitRollback(reason: string, onDrift: 'reject' | 'skip_drifted') {
    if (!batchId || !canRollback || !reason.trim() || pending.current) return;
    if (reason.trim().length > 200) {
      setRollbackError('回滚原因最多 200 字。');
      return;
    }
    pending.current = true;
    setRollbackOpen(false);
    setDriftOpen(false);
    setRollbackError('');
    setRollbackPending(true);
    try {
      const result = await runWithMfa(token => pricingJson<{ result: RollbackReceipt }>(
        `${PRICING_API}/batches/${encodeURIComponent(batchId)}/rollback`,
        pricingPost({ reason: reason.trim(), onDrift }, token),
      ));
      if (result.kind === 'busy' || result.kind === 'cancelled') {
        if (onDrift === 'skip_drifted') setDriftOpen(true);
        return;
      }
      if (result.kind === 'authenticator-required') {
        setRollbackError(result.message);
        return;
      }
      const response = result.response;
      const payload = response.data;
      if (response.status === 409 && payload?.code === 'PRICE_DRIFT_DETECTED' && Array.isArray(payload.drifted)) {
        setRollbackReason(reason.trim());
        setDrifted(payload.drifted);
        setRollbackOpen(false);
        setDriftOpen(true);
        return;
      }
      if (!response.ok || !payload?.result) {
        const message = adminErrorMessage(payload?.error ?? response.error, {
          status: response.status,
          fallback: '批次回滚失败，请刷新后重试。',
        });
        setRollbackError(message);
        show(message, 'error');
        return;
      }
      const receipt = payload.result;
      setRollbackOpen(false);
      setDriftOpen(false);
      setRollbackReason('');
      setDrifted([]);
      setRollbackError('');
      setRevision((value) => value + 1);
      onChanged?.();
      if (receipt.drifted.length) {
        show(`批次已回滚 ${receipt.updatedCount.toLocaleString('zh-CN')} 条，仍有 ${receipt.drifted.length.toLocaleString('zh-CN')} 个价格字段发生漂移。`, 'info');
      } else {
        show(`批次已回滚 ${receipt.updatedCount.toLocaleString('zh-CN')} 条。`, 'success');
      }
    } catch {
      const message = '批次回滚失败，请检查网络后重试。';
      setRollbackError(message);
      show(message, 'error');
    } finally {
      pending.current = false;
      setRollbackPending(false);
    }
  }

  const rollbackDescription = (
    <div className="space-y-2">
      <p>回滚会将本批次已应用的价格恢复到调整前的值。线上价格若已被其他操作修改，系统会先要求你核对漂移。</p>
      {rollbackError && <p role="alert" className={uiSurfaces.statusError}>{rollbackError}</p>}
    </div>
  );

  return (
    <>
      <AdminDrawer
        open={!!batchId}
        width="xl"
        title={batch ? `调价批次 · ${batch.id}` : '调价批次详情'}
        subtitle={batch ? `${batch.reason || '未填写原因'} · ${formatBatchDate(batch.createdAt)}` : undefined}
        headerExtra={batch ? <BatchStatusBadge status={batch.status} /> : undefined}
        onClose={() => { if (!rollbackPending && !mfaPending) onClose(); }}
        footer={(
          <>
            <button type="button" className={pricingButton} onClick={onClose} disabled={rollbackPending || mfaPending}>关闭</button>
            {canRollback && (
              <button
                type="button"
                className={uiSurfaces.buttonDanger}
                onClick={() => { setRollbackError(''); setRollbackOpen(true); }}
                disabled={rollbackPending || mfaPending}
              >
                <RotateCcw size={16} aria-hidden="true" />
                回滚本批次调价
              </button>
            )}
          </>
        )}
      >
        {rollbackError && !rollbackOpen && !driftOpen && <p role="alert" className={pricingAlert}>{rollbackError}</p>}
        {loading && (
          <p role="status" className={`flex items-center justify-center gap-2 py-10 ${uiSurfaces.textSecondary}`}>
            <Loader2 size={17} className="animate-spin" aria-hidden="true" />
            正在加载批次详情
          </p>
        )}
        {error && (
          <div role="alert" className={`${pricingPanel} flex flex-wrap items-center gap-3 ${uiSurfaces.statusError}`}>
            <AlertCircle size={17} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className={`${pricingButton} ml-auto`} onClick={() => setRevision((value) => value + 1)}>
              <RefreshCw size={16} aria-hidden="true" />
              重试
            </button>
          </div>
        )}
        {batch && (
          <div className="space-y-5">
            <section className={`${pricingPanel} p-4`} aria-label="批次摘要">
              <div className="grid gap-3 sm:grid-cols-2">
                <div><p className={`text-xs ${uiSurfaces.textSecondary}`}>调价原因</p><p className={`mt-1 ${uiSurfaces.titleText}`}>{batch.reason || '未填写原因'}</p></div>
                <div><p className={`text-xs ${uiSurfaces.textSecondary}`}>调价范围</p><p className={`mt-1 text-sm leading-6 ${uiSurfaces.titleText}`}>{formatBatchScope(batch.scopeSummary, canReadCostPrice)}</p></div>
                <div><p className={`text-xs ${uiSurfaces.textSecondary}`}>变更 / 已应用 / 已回滚</p><p className={`mt-1 tabular-nums ${uiSurfaces.titleText}`}>{batch.totalItems.toLocaleString('zh-CN')} / {batch.appliedItems.toLocaleString('zh-CN')} / {batch.rolledBackItems.toLocaleString('zh-CN')}</p></div>
                <div><p className={`text-xs ${uiSurfaces.textSecondary}`}>操作人 / 创建时间</p><p className={`mt-1 ${uiSurfaces.titleText}`}>{batch.createdByEmail || batch.createdById || '—'} · {formatBatchDate(batch.createdAt)}</p></div>
              </div>
              <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--brand-color-border)' }}>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>风险摘要</p>
                <div className="mt-2 text-sm"><PricingRiskSummary summary={batch.riskSummary} /></div>
              </div>
              {batch.rolledBackReason && (
                <p className={`mt-3 text-sm ${uiSurfaces.textSecondary}`}>最近一次回滚原因：{batch.rolledBackReason}</p>
              )}
              {!canReadCostPrice && (
                <p className={`mt-3 text-xs ${uiSurfaces.textSecondary}`}>进货价字段受权限控制，未在本页展示。</p>
              )}
            </section>

            <section aria-label="批次商品明细" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h3 className={`font-semibold ${uiSurfaces.titleText}`}>价格变更明细</h3>
                </div>
              </div>
              <div className={`${pricingPanel} overflow-hidden`}>
                <div className="overflow-x-auto" role="region" aria-label="价格变更明细表" tabIndex={0}>
                  <table className={`w-full min-w-[48rem] text-start text-sm ${uiSurfaces.text}`}>
                    <thead className={`${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
                      <tr>
                        <th scope="col" className="px-3 py-3 text-left font-medium">商品 / 货号</th>
                        <th scope="col" className="px-3 py-3 text-left font-medium">价格字段</th>
                        <th scope="col" className="px-3 py-3 text-left font-medium">调整前 → 调整后</th>
                        <th scope="col" className="px-3 py-3 text-left font-medium">状态</th>
                        <th scope="col" className="px-3 py-3 text-left font-medium">风险</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.length === 0 ? (
                        <tr><td colSpan={5} className={`px-3 py-10 text-center ${uiSurfaces.textSecondary}`}>本页没有可展示的价格明细</td></tr>
                      ) : items.map(item => {
                        const rows = detailItemRows(item, canReadCostPrice);
                        return rows.length ? rows.map(({ field, before, after }, fieldIndex) => (
                          <tr key={`${item.id}-${field}`} className="border-t border-[var(--brand-color-border)] align-top">
                            {fieldIndex === 0 && (
                              <td rowSpan={rows.length} className="px-3 py-3">
                                <p className={`font-medium ${uiSurfaces.titleText}`}>{item.productName || item.catalogNumber}</p>
                                {item.manuallyResolved && <span className={`mt-1 inline-flex ${uiSurfaces.badgeInfo}`}>人工匹配</span>}
                                <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{item.catalogNumber}{item.spec ? ` · ${item.spec}` : ''}</p>
                                {item.brand && <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{item.brand}</p>}
                              </td>
                            )}
                            <td className="px-3 py-3">{PRICE_LABELS[field] ?? field}</td>
                            <td className="whitespace-nowrap px-3 py-3"><PriceTransition before={before} after={after} /></td>
                            {fieldIndex === 0 && <td rowSpan={rows.length} className="px-3 py-3"><span className={item.status === 'rolled_back' ? uiSurfaces.badgeInfo : uiSurfaces.badgeSuccess}>{item.status === 'rolled_back' ? '已回滚' : '已应用'}</span></td>}
                            {fieldIndex === 0 && <td rowSpan={rows.length} className="min-w-40 px-3 py-3">{item.warnings?.length ? <PricingWarnings warnings={item.warnings} /> : <span className={uiSurfaces.textSecondary}>—</span>}</td>}
                          </tr>
                        )) : (
                          <tr key={item.id} className="border-t border-[var(--brand-color-border)]">
                            <td className="px-3 py-3"><p className={`font-medium ${uiSurfaces.titleText}`}>{item.productName || item.catalogNumber}</p>{item.manuallyResolved && <span className={`mt-1 inline-flex ${uiSurfaces.badgeInfo}`}>人工匹配</span>}<p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{item.catalogNumber}{item.spec ? ` · ${item.spec}` : ''}</p></td>
                            <td colSpan={2} className={`px-3 py-3 ${uiSurfaces.textSecondary}`}>价格字段明细受权限限制</td>
                            <td className="px-3 py-3"><span className={item.status === 'rolled_back' ? uiSurfaces.badgeInfo : uiSurfaces.badgeSuccess}>{item.status === 'rolled_back' ? '已回滚' : '已应用'}</span></td>
                            <td className="px-3 py-3">{item.warnings?.length ? <PricingWarnings warnings={item.warnings} /> : <span className={uiSurfaces.textSecondary}>—</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              <AdminPagination
                page={detail.page}
                pageSize={detail.pageSize}
                total={detail.total}
                pageSizeOptions={[20, 50, 100]}
                onPageChange={setPage}
                onPageSizeChange={(nextSize) => { setPageSize(nextSize); setPage(1); }}
                disabled={loading}
              />
            </section>
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={rollbackOpen}
        title="回滚这个调价批次？"
        description={rollbackDescription}
        confirmLabel="确认回滚"
        cancelLabel="取消"
        tone="danger"
        loading={rollbackPending || mfaPending}
        reason={{ label: '回滚原因', placeholder: '请填写本次回滚的原因', required: true }}
        onCancel={closeRollbackDialogs}
        onConfirm={(reason) => void submitRollback(reason, 'reject')}
      />

      <AdminConfirmDialog
        open={driftOpen}
        title="价格已发生二次变动（漂移）"
        description={driftDescription(drifted, canReadCostPrice)}
        confirmLabel="跳过漂移项，仅回滚未变动商品"
        cancelLabel="取消回滚"
        tone="danger"
        loading={rollbackPending || mfaPending}
        onCancel={closeRollbackDialogs}
        onConfirm={() => void submitRollback(rollbackReason, 'skip_drifted')}
      />
      {mfaDialog && <WorkbenchPortal>{mfaDialog}</WorkbenchPortal>}
    </>
  );
}
