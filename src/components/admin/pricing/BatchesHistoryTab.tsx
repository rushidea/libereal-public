'use client';

import { useState } from 'react';
import { AlertCircle, Eye, Loader2, RefreshCw } from 'lucide-react';
import {
  AdminFilterBar,
  AdminPagination,
} from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  PRICING_API,
  type BatchList,
  type BatchStatus,
  type BatchSummary,
} from './types';
import { usePricingQuery } from './pricing-api';
import {
  BatchStatusBadge, PricingRiskSummary, batchStatusLabels, formatBatchDate, formatBatchScope, pricingPanel,
} from './pricing-display';
import { BatchDetailDrawer } from './BatchDetailDrawer';

export type BatchesHistoryTabProps = {
  /** The parent owns the selected batch so the drawer can be deep-linked. */
  batchId?: string;
  onOpenBatch: (id: string) => void;
  onCloseBatch: () => void;
  canWrite: boolean;
  canReadCostPrice: boolean;
};

type BatchMode = '' | 'import' | 'rule';
type BatchStatusFilter = '' | BatchStatus;

type BatchQuery = {
  page: number;
  pageSize: number;
  mode: BatchMode;
  status: BatchStatusFilter;
  search: string;
};

const initialQuery: BatchQuery = {
  page: 1,
  pageSize: 20,
  mode: '',
  status: '',
  search: '',
};

const batchModes: Array<{ value: BatchMode; label: string }> = [
  { value: '', label: '全部方式' },
  { value: 'import', label: '表格导入' },
  { value: 'rule', label: '规则调价' },
];

const batchStatuses = [
  { value: '', label: '全部状态' },
  ...Object.entries(batchStatusLabels).map(([value, label]) => ({ value, label })),
];

const modeLabels = {
  import: '表格导入',
  rule: '规则调价',
};

function BatchRow({ batch, canReadCostPrice, onOpen }: {
  batch: BatchSummary;
  canReadCostPrice: boolean;
  onOpen: (id: string) => void;
}) {
  const appliedText = `${batch.appliedItems.toLocaleString('zh-CN')} / ${batch.totalItems.toLocaleString('zh-CN')}`;
  return (
    <tr className="border-t border-[var(--brand-color-border)] align-top">
      <td className="px-3 py-4 sm:px-4">
        <button
          type="button"
          className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} text-left font-semibold ${uiSurfaces.focusRing}`}
          onClick={() => onOpen(batch.id)}
          aria-label={`查看批次 ${batch.id}`}
        >
          {batch.id}
        </button>
        <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{(modeLabels[batch.mode] ?? batch.mode) || '—'}</p>
      </td>
      <td className="min-w-64 px-3 py-4 sm:px-4">
        <p className={`font-medium ${uiSurfaces.titleText}`}>{batch.reason || '未填写原因'}</p>
        <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>{formatBatchScope(batch.scopeSummary, canReadCostPrice)}</p>
      </td>
      <td className="whitespace-nowrap px-3 py-4 tabular-nums sm:px-4">
        <p>{batch.totalItems.toLocaleString('zh-CN')} 条变更</p>
        <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>已应用 {appliedText}</p>
        {batch.rolledBackItems > 0 && <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>已回滚 {batch.rolledBackItems.toLocaleString('zh-CN')} 条</p>}
      </td>
      <td className="min-w-44 px-3 py-4 sm:px-4"><PricingRiskSummary summary={batch.riskSummary} /></td>
      <td className="min-w-40 px-3 py-4 sm:px-4">
        <p className={uiSurfaces.titleText}>{batch.createdByEmail || batch.createdById || '—'}</p>
        <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{formatBatchDate(batch.createdAt)}</p>
      </td>
      <td className="whitespace-nowrap px-3 py-4 sm:px-4"><BatchStatusBadge status={batch.status} /></td>
      <td className="whitespace-nowrap px-3 py-4 sm:px-4">
        <button type="button" className={`${uiSurfaces.button} ${uiSurfaces.focusRing}`} onClick={() => onOpen(batch.id)}>
          <Eye size={16} aria-hidden="true" />
          查看详情
        </button>
      </td>
    </tr>
  );
}

/** Historical pricing batches, filters, pagination, and the selected-batch drawer. */
export function BatchesHistoryTab({
  batchId,
  onOpenBatch,
  onCloseBatch,
  canWrite,
  canReadCostPrice,
}: BatchesHistoryTabProps) {
  const [query, setQuery] = useState<BatchQuery>(initialQuery);
  const [revision, setRevision] = useState(0);
  const params = new URLSearchParams({ ...query, page: String(query.page), pageSize: String(query.pageSize) });
  const listUrl = `${PRICING_API}/batches?${params}`;
  const { data: list, error, loading } = usePricingQuery<BatchList>(listUrl, '调价批次加载失败，请重试。', revision);

  function updateQuery(patch: Partial<BatchQuery>) {
    setQuery(current => ({ ...current, ...patch, page: 1 }));
  }

  function resetFilters() {
    setQuery(initialQuery);
  }

  const groups = [
    {
      id: 'pricing-batch-mode', label: '方式', value: query.mode,
      options: batchModes, onChange: (value: string) => updateQuery({ mode: value as BatchMode }),
    },
    {
      id: 'pricing-batch-status', label: '状态', value: query.status,
      options: batchStatuses, onChange: (value: string) => updateQuery({ status: value as BatchStatusFilter }),
    },
  ];

  return (
    <>
      <div className="space-y-4">
        <AdminFilterBar
          value={query.search}
          onSearch={(search) => updateQuery({ search })}
          searchLabel="搜索调价批次"
          placeholder="批次 ID、原因、操作人或货号"
          groups={groups}
          onReset={resetFilters}
          resetKey={revision}
        />

        {loading && (
          <p role="status" className={`flex items-center justify-center gap-2 py-10 ${uiSurfaces.textSecondary}`}>
            <Loader2 size={17} className="animate-spin" aria-hidden="true" />
            正在加载调价批次
          </p>
        )}
        {error && (
          <div role="alert" className={`${pricingPanel} flex flex-wrap items-center gap-3 ${uiSurfaces.statusError}`}>
            <AlertCircle size={17} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className={`${uiSurfaces.button} ml-auto`} onClick={() => setRevision((value) => value + 1)}>
              <RefreshCw size={16} aria-hidden="true" />
              重试
            </button>
          </div>
        )}

        {list && (
          <>
            <div className={`${pricingPanel} overflow-hidden`}>
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${uiSurfaces.border}`}>
                <div>
                  <h2 className={`font-semibold ${uiSurfaces.titleText}`}>调价批次历史</h2>
                </div>
                <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>共 {list.total.toLocaleString('zh-CN')} 个批次</p>
              </div>
              <div className="overflow-x-auto" role="region" aria-label="调价批次历史" tabIndex={0}>
                <table className={`w-full min-w-[70rem] text-start text-sm ${uiSurfaces.text}`}>
                  <thead className={`${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
                    <tr>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">批次</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">原因 / 范围</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">变更 / 应用</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">风险</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">操作人 / 时间</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">状态</th>
                      <th scope="col" className="px-3 py-3 text-left font-medium sm:px-4">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.batches.length === 0 ? (
                      <tr>
                        <td colSpan={7} className={`px-4 py-12 text-center ${uiSurfaces.textSecondary}`}>没有符合条件的调价批次</td>
                      </tr>
                    ) : list.batches.map((batch) => (
                      <BatchRow key={batch.id} batch={batch} canReadCostPrice={canReadCostPrice} onOpen={onOpenBatch} />
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <AdminPagination
              page={list.page}
              pageSize={list.pageSize}
              total={list.total}
              pageSizeOptions={[20, 50, 100]}
              onPageChange={(page) => setQuery((current) => ({ ...current, page }))}
              onPageSizeChange={(pageSize) => setQuery((current) => ({ ...current, page: 1, pageSize }))}
              disabled={loading}
            />
          </>
        )}
      </div>

      <BatchDetailDrawer
        key={batchId ?? 'closed'}
        batchId={batchId}
        onClose={onCloseBatch}
        canWrite={canWrite}
        canReadCostPrice={canReadCostPrice}
        onChanged={() => setRevision((value) => value + 1)}
      />
    </>
  );
}
