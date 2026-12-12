'use client';

import Link from 'next/link';
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { AlertTriangle, ArrowUpRight, Download } from 'lucide-react';
import { isAdminMfaStepUpResponse } from '@/components/admin/AdminMfaStepUpDialog';
import { AdminConfirmDialog, AdminPagination, AdminStatCards, adminErrorMessage, useAdminMfaAction } from '@/components/admin/workbench';
import { WorkbenchPortal } from '@/components/admin/workbench/workbench-dialog';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { downloadPricingFile, pricingJson, pricingPost, usePricingQuery } from './pricing-api';
import { formatPrice, PriceTransition, PricingWarnings, pricingAlert, pricingButton, pricingInput, pricingPanel } from './pricing-display';
import { PRICE_LABELS, PRICING_API, type ApplyReceipt, type MetaStatus, type PlanFilter, type PlanPreview, type PriceField, type ReviewItem } from './types';

const filters = [
  { id: 'all', label: '全部' },
  { id: 'changed', label: '将调价' },
  { id: 'warnings', label: '风险提示', tone: 'warning' },
  { id: 'unmatched', label: '未匹配', tone: 'info' },
  { id: 'review', label: '待人工审核', tone: 'warning' },
] as const;

const exports = [
  { filter: 'all', label: '导出全部 CSV' },
  { filter: 'changed', label: '导出变更 CSV' },
  { filter: 'warnings', label: '导出风险 CSV' },
  { filter: 'unmatched', label: '导出未匹配货号 CSV' },
] as const;

const rowStatus = { unmatched: '未匹配', review: '待人工审核', unchanged: '价格未变', inquiry: '询价商品', missing: '缺少现价' };
const chunkSize = 100;

type ApplyInput = { planId: string; chunkSize: number; reason: string; confirmRisks: boolean; excludedItemIds: string[] };
type Execution = { input: ApplyInput; chunkIndex: number | null; batchId?: string; appliedItems: number; totalItems: number };
type ApplyError = { message: string; terminal?: boolean; href?: string };

export type PlanPreviewSectionProps = {
  preview: PlanPreview;
  canWrite: boolean;
  canReadCostPrice: boolean;
  canEditCostPrice: boolean;
  metaStatus: MetaStatus;
  costPermissionKnown: boolean;
  pendingReview?: boolean;
  reviewActions?: ReactNode;
  renderReview?: (item: ReviewItem, locked: boolean) => ReactNode;
  onApplying: (applying: boolean) => void;
  onExecutionPending: (pending: boolean) => void;
  onClosePreview: () => void;
  onOpenBatch: (batchId: string) => void;
};

export function PlanPreviewSection(props: PlanPreviewSectionProps) {
  return <PlanReview key={props.preview.planId} {...props} />;
}

function PlanReview({
  preview, canWrite, canReadCostPrice, canEditCostPrice, metaStatus, costPermissionKnown, pendingReview, reviewActions, renderReview,
  onApplying, onExecutionPending, onClosePreview, onOpenBatch,
}: PlanPreviewSectionProps) {
  const { show } = useToast();
  const { runWithMfa, mfaDialog } = useAdminMfaAction();
  const [query, setQuery] = useState({ filter: 'all' as PlanFilter, page: preview.page, pageSize: preview.pageSize, requested: false });
  const [revision, setRevision] = useState(0);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [reason, setReason] = useState('');
  const [confirmRisks, setConfirmRisks] = useState(false);
  const [execution, setExecution] = useState<Execution>();
  const [applyError, setApplyError] = useState<ApplyError>();
  const [applying, setApplying] = useState(false);
  const [closing, setClosing] = useState(false);
  const [download, setDownload] = useState<string>();
  const applyingRef = useRef(false);
  const { filter, page, pageSize, requested } = query;
  const planUrl = `${PRICING_API}/plans/${encodeURIComponent(preview.planId)}`;
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), filter });
  const result = usePricingQuery<{ preview: PlanPreview }>(requested ? `${planUrl}?${params}` : null, '预览明细加载失败，请重试。', revision);
  const current = requested ? result.data?.preview : preview;
  const riskCount = Object.values(preview.riskSummary).reduce((sum, count) => sum + count, 0);
  const selectedCount = preview.changedCount - excluded.size;
  const complete = execution?.chunkIndex === null;
  const hasCostPriceChanges = preview.hasCostPriceChanges === true
    || preview.pageHasCostPriceChanges === true
    || preview.items.some(item => item.status === 'changed' && item.changedFields.includes('costPrice'));
  const canApplyCostPrice = costPermissionKnown && canReadCostPrice && canEditCostPrice;
  const costGateMessage = metaStatus === 'loading'
    ? '正在确认进货价权限，完成前不能执行包含进货价变更的调价。'
    : metaStatus === 'error'
      ? '进货价权限状态加载失败，无法执行包含进货价变更的调价。请重新加载调价范围。'
      : !canReadCostPrice
        ? '当前账号无权查看进货价，包含进货价变更的调价已被阻止。'
        : '当前账号无权编辑进货价，包含进货价变更的调价已被阻止。';
  const canApply = canWrite && selectedCount > 0 && !!reason.trim() && (!riskCount || confirmRisks)
    && !pendingReview && !applying && !closing && !complete && !applyError?.terminal
    && (!hasCostPriceChanges || canApplyCostPrice);
  const fields = (Object.keys(PRICE_LABELS) as PriceField[]).filter(field => canReadCostPrice || field !== 'costPrice');
  const totals = { all: preview.total, changed: preview.changedCount, warnings: riskCount, unmatched: preview.unmatchedCount, review: preview.reviewCount };

  async function exportCsv(event: MouseEvent<HTMLAnchorElement>, filter: string, href: string) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (download) return;
    setDownload(filter);
    try { await downloadPricingFile(href, `pricing-${filter}.csv`); }
    catch (error) { show(adminErrorMessage(error instanceof Error ? error.message : error, { fallback: '导出预览失败。' }), 'error'); }
    finally { setDownload(undefined); }
  }

  async function executePlan() {
    if (hasCostPriceChanges && !canApplyCostPrice) {
      setApplyError({ message: costGateMessage, terminal: true });
      return;
    }
    if (!canApply || applyingRef.current) return;
    applyingRef.current = true;
    setApplying(true);
    onApplying(true);
    onExecutionPending(true);
    setApplyError(undefined);
    let cursor = execution ?? {
      input: { planId: preview.planId, chunkSize, reason: reason.trim(), confirmRisks, excludedItemIds: Array.from(excluded) },
      chunkIndex: 0, appliedItems: 0, totalItems: selectedCount,
    } satisfies Execution;
    setExecution(cursor);

    try {
      while (cursor.chunkIndex !== null) {
        const body = { ...cursor.input, chunkIndex: cursor.chunkIndex, ...(cursor.batchId ? { batchId: cursor.batchId } : {}) };
        const requestChunk = (token?: string) => pricingJson<{ result: ApplyReceipt }>(
          `${PRICING_API}/apply`, pricingPost(body, token),
        );
        const direct = cursor.chunkIndex > 0 && cursor.batchId ? await requestChunk() : undefined;
        // Reuse a continuation's 403 as the MFA wrapper's probe. Only replay with a new grant.
        const outcome = direct && !isAdminMfaStepUpResponse(direct.status, direct.error)
          ? { kind: 'response' as const, response: direct }
          : await runWithMfa(async token => direct && !token ? direct : requestChunk(token));
        if (outcome.kind === 'cancelled') {
          setApplyError({ message: '已暂停调价。可继续执行当前分块。' });
          return;
        }
        if (outcome.kind === 'busy') return;
        if (outcome.kind === 'authenticator-required') {
          setApplyError({ message: outcome.message, href: outcome.href });
          return;
        }
        const { ok, status, error, data } = outcome.response;
        const receipt = data?.result;
        const next = receipt?.nextChunkIndex;
        const finished = receipt?.status === 'applied' && receipt.appliedItems === receipt.totalItems;
        const advancing = receipt?.status === 'applying' && typeof next === 'number' && Number.isSafeInteger(next) && next > body.chunkIndex;
        if (!ok || !receipt?.batchId || (cursor.batchId && cursor.batchId !== receipt.batchId) || (!finished && !advancing)) {
          const terminal = ['STALE_PLAN', 'PLAN_EXPIRED', 'PLAN_NOT_FOUND'].includes(data?.code ?? '');
          const message = adminErrorMessage(error, { status, fallback: '本分块未收到执行回执，可继续执行以查询结果。' });
          setApplyError({ message, terminal });
          show(message, 'error');
          return;
        }
        cursor = {
          ...cursor, batchId: receipt.batchId, appliedItems: receipt.appliedItems, totalItems: receipt.totalItems,
          chunkIndex: receipt.status === 'applied' ? null : receipt.nextChunkIndex,
        };
        setExecution(cursor);
      }
      onExecutionPending(false);
      show(`调价完成，已执行 ${cursor.appliedItems.toLocaleString('zh-CN')} 条。`, 'success');
    } catch {
      const message = '连接中断，可继续执行当前分块并获取执行结果。';
      setApplyError({ message });
      show(message, 'error');
    } finally {
      applyingRef.current = false;
      setApplying(false);
      onApplying(false);
    }
  }

  return (
    <section className="space-y-4" aria-label="调价预览">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className={`text-lg font-semibold ${uiSurfaces.titleText}`}>调价预览</h2>
          <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>已匹配 {preview.matchedCount.toLocaleString('zh-CN')} 条 · 已选 {selectedCount.toLocaleString('zh-CN')} 条变更</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {exports.map(({ filter, label }) => {
            const href = `${planUrl}/export?filter=${filter}`;
            return (
              <a key={filter} href={href} download className={pricingButton}
                aria-busy={download === filter} onClick={(event) => void exportCsv(event, filter, href)}>
                <Download size={15} aria-hidden="true" /> {label}
              </a>
            );
          })}
        </div>
      </div>
      <AdminStatCards label="筛选调价预览" cards={filters.map(card => ({ ...card, value: totals[card.id], active: filter === card.id }))}
        onSelect={(id) => setQuery(previous => ({ ...previous, filter: (id ?? 'all') as PlanFilter, page: 1, requested: true }))} />
      {preview.unmatchedCount > 0 && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] p-3 text-sm ${uiSurfaces.statusInfo}`}>
          <p>请先导出未匹配货号 CSV，直接到商品库批量导入建档；缺少商品名或品牌的行请先补齐，完成后重新预览。</p>
          <Link href="/admin/products" className={pricingButton}>前往商品库批量建档 <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </div>
      )}
      {reviewActions}
      {result.error && (
        <div role="alert" className={pricingAlert}>{result.error}{' '}
          <button type="button" className={pricingButton} onClick={() => setRevision(value => value + 1)}>重试加载</button>
        </div>
      )}
      {result.loading && <p role="status" className={`p-4 ${uiSurfaces.textSecondary}`}>正在加载预览明细…</p>}
      {hasCostPriceChanges && !canApplyCostPrice && (
        <p role="alert" className={pricingAlert}>{costGateMessage}</p>
      )}
      {current && (
        <>
          <div className={`overflow-x-auto ${pricingPanel}`}>
            <table aria-label="预览价格变更" className={`w-full min-w-[48rem] text-left text-sm ${uiSurfaces.text}`}>
              <thead className={uiSurfaces.toolbar}>
                <tr>
                  {canWrite && <th scope="col" className="p-3">执行</th>}
                  <th scope="col" className="p-3">货号 / 商品</th>
                  {fields.map(field => <th key={field} scope="col" className="p-3">{PRICE_LABELS[field]}</th>)}
                  <th scope="col" className="p-3">状态与风险</th>
                </tr>
              </thead>
              <tbody>
                {current.items.map(item => (
                  <tr key={item.id} className={`border-t align-top ${uiSurfaces.border}`}>
                    {canWrite && <td className="p-3">{item.status === 'changed' && (
                      <input type="checkbox" aria-label={`执行 ${item.catalogNumber}${item.spec ? ` ${item.spec}` : ''}`}
                        checked={!excluded.has(item.id)} disabled={!!execution || !!pendingReview}
                        onChange={(event) => {
                          const include = event.target.checked;
                          setExcluded(previous => {
                            const next = new Set(previous);
                            if (include) next.delete(item.id);
                            else next.add(item.id);
                            return next;
                          });
                        }} />
                    )}</td>}
                    <td className="p-3">
                      <p className="font-mono font-semibold">{item.catalogNumber}</p>
                      <p className={`mt-1 ${uiSurfaces.textSecondary}`}>{[item.brand, item.spec, item.status === 'review' ? item.importedName : item.productName || ('importedName' in item ? item.importedName : '')].filter(Boolean).join(' · ')}</p>
                    </td>
                    {fields.map(field => <td key={field} className="p-3">
                      {item.status === 'changed' && item.changedFields.includes(field) && item.afterPrices[field] !== undefined
                        ? <PriceTransition before={item.beforePrices[field]} after={item.afterPrices[field]} />
                        : formatPrice(item.status === 'changed' ? item.beforePrices[field] : undefined)}
                    </td>)}
                    <td className="p-3">
                      {item.status === 'changed' ? (
                        <div className="space-y-1.5">
                          {item.manuallyResolved && <span className={uiSurfaces.badgeInfo}>人工确认</span>}
                          {item.warnings.length ? <PricingWarnings warnings={item.warnings} /> : '将调价'}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <span className={item.status === 'review' ? uiSurfaces.badgeWarning : uiSurfaces.badge}>{rowStatus[item.status]}</span>
                          {item.status === 'review' && renderReview?.(item, !!execution)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {current.items.length === 0 && <tr><td className={`p-6 text-center ${uiSurfaces.textSecondary}`} colSpan={fields.length + (canWrite ? 3 : 2)}>当前筛选没有记录</td></tr>}
              </tbody>
            </table>
          </div>
          <AdminPagination page={current.page} pageSize={current.pageSize} total={current.total}
            onPageChange={page => setQuery(previous => ({ ...previous, page, requested: true }))}
            onPageSizeChange={(pageSize, page) => setQuery(previous => ({ ...previous, page, pageSize, requested: true }))} />
        </>
      )}
      <div className={`space-y-4 p-4 sm:p-5 ${pricingPanel}`}>
        <div className="grid gap-4 lg:grid-cols-2">
          <label className={`space-y-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>调价原因（必填）</span>
            <textarea className={`${pricingInput} block resize-y p-2.5`} rows={2} maxLength={200} value={reason}
              placeholder="填写本次调价原因" disabled={!canWrite || !!execution} onChange={event => setReason(event.target.value)} />
          </label>
          {riskCount > 0 && (
            <div className={`space-y-2 rounded-[var(--brand-border-radius)] p-3 text-sm ${uiSurfaces.statusWarning}`}>
              <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden="true" />{riskCount.toLocaleString('zh-CN')} 项风险提示</p>
              <label className="flex items-start gap-2">
                <input className="mt-1" type="checkbox" checked={confirmRisks} disabled={!canWrite || !!execution}
                  onChange={event => setConfirmRisks(event.target.checked)} />
                我已核对风险，确认继续调价
              </label>
            </div>
          )}
        </div>
        {execution && (
          <div className="space-y-2">
            <p role="status" className={`text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>
              {complete ? '调价完成 · ' : ''}已执行 {execution.appliedItems.toLocaleString('zh-CN')} / {execution.totalItems.toLocaleString('zh-CN')} 条
            </p>
            <progress aria-label="调价执行进度" className="block w-full accent-[var(--brand-color-primary)]" value={execution.appliedItems} max={execution.totalItems} />
          </div>
        )}
        {applyError && <div role="alert" className={pricingAlert}>{applyError.message}{' '}
          {applyError.href && <Link href={applyError.href} className={uiSurfaces.linkButton}>前往安全设置</Link>}
        </div>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!canWrite && <p className={`me-auto text-sm ${uiSurfaces.textSecondary}`}>当前账号没有调价执行权限。</p>}
          {execution && !complete && !applying && (
            <button type="button" className={`${uiSurfaces.buttonGhost} ${workbenchControl}`} onClick={() => setClosing(true)}>结束本次预览</button>
          )}
          {execution?.batchId && !applying && (
            <button type="button" className={pricingButton} onClick={() => onOpenBatch(execution.batchId!)}>查看本批次 <ArrowUpRight size={15} aria-hidden="true" /></button>
          )}
          {!complete && <button type="button" className={`${uiSurfaces.buttonPrimary} ${workbenchControl}`} disabled={!canApply} onClick={() => void executePlan()}>
            {applying ? '正在执行调价…' : execution ? '继续执行调价' : '确认执行调价'}
          </button>}
        </div>
      </div>
      <AdminConfirmDialog open={closing} title="结束本次调价预览？" tone="danger" confirmLabel="结束预览" cancelLabel="保留预览"
        description={execution?.batchId
          ? `已收到 ${execution.appliedItems.toLocaleString('zh-CN')} 条的执行回执。结束预览后，请在调价历史核对已写入的价格，必要时回滚后再应用同一规则。`
          : '当前分块尚无执行回执。结束预览后，可在调价历史核对该分块是否已写入。'}
        onCancel={() => setClosing(false)} onConfirm={() => { onExecutionPending(false); onClosePreview(); }} />
      {mfaDialog && <WorkbenchPortal>{mfaDialog}</WorkbenchPortal>}
    </section>
  );
}
