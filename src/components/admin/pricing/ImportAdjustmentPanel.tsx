'use client';

import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { AdminPagination, adminErrorMessage } from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import type { PricingAdjustmentRowError } from '@/lib/pricing-adjustment-import';
import type { SheetMatchDecision } from '@/lib/pricing-adjustment-sheet-matches';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PlanPreviewSection } from './PlanPreviewSection';
import { ReviewMatchControl, reviewKey, type MatchDraft } from './ReviewMatchControl';
import { downloadPricingFile, pricingJson } from './pricing-api';
import { pricingAlert, pricingButton, pricingInput, pricingPanel } from './pricing-display';
import { PRICE_LABELS, PRICING_API, type MetaStatus, type PlanPreview, type SheetDetails } from './types';

type Decisions = Record<string, SheetMatchDecision>;
const emptyDecisions: Decisions = {};
const maxFileBytes = 5 * 1024 * 1024;

function RowErrors({ rows }: { rows: PricingAdjustmentRowError[] }) {
  const [{ page, pageSize }, setPage] = useState({ page: 1, pageSize: 20 });
  return (
    <div className="space-y-2">
      <div role="alert" className={pricingAlert}>
        <h3 className="font-semibold">发现 {rows.length.toLocaleString('zh-CN')} 处表格错误</h3>
        <p className="mt-1">请更正下列单元格后重新上传，或选择其他工作表。</p>
      </div>
      <div className={`overflow-x-auto ${pricingPanel}`}>
        <table aria-label="表格错误明细" className={`w-full text-left text-sm ${uiSurfaces.text}`}>
          <thead className={uiSurfaces.toolbar}><tr>
            <th scope="col" className="p-3">行号</th>
            <th scope="col" className="p-3">列</th>
            <th scope="col" className="p-3">错误信息</th>
          </tr></thead>
          <tbody>{rows.slice((page - 1) * pageSize, page * pageSize).map((row, index) => (
            <tr key={index} className={`border-t ${uiSurfaces.border}`}>
              <td className="whitespace-nowrap p-3 font-semibold tabular-nums">第 {row.row} 行</td>
              <td className="p-3 font-medium">{row.physicalColumn ? `${row.physicalColumn} · ${row.column}` : row.column}</td>
              <td className="p-3 text-[var(--brand-color-error-text)]">{row.message}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {rows.length > pageSize && <AdminPagination page={page} pageSize={pageSize} total={rows.length}
        onPageChange={page => setPage({ page, pageSize })} onPageSizeChange={(pageSize, page) => setPage({ page, pageSize })} />}
    </div>
  );
}

export function ImportAdjustmentPanel({ canWrite, canReadCostPrice, canEditCostPrice, metaStatus, costPermissionKnown, onApplying, onOpenBatch }: {
  canWrite: boolean;
  canReadCostPrice: boolean;
  canEditCostPrice: boolean;
  metaStatus: MetaStatus;
  costPermissionKnown: boolean;
  onApplying: (applying: boolean) => void;
  onOpenBatch: (batchId: string) => void;
}) {
  const { show } = useToast();
  const [workbook, setWorkbook] = useState<File>();
  const [fileName, setFileName] = useState('');
  const [selectedSheet, setSelectedSheet] = useState('');
  const [details, setDetails] = useState<SheetDetails>({});
  const [preview, setPreview] = useState<PlanPreview>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [executionPending, setExecutionPending] = useState(false);
  const [reviewDrafts, setReviewDrafts] = useState<Record<string, MatchDraft>>({});
  const [decisionsBySheet, setDecisionsBySheet] = useState<ReadonlyMap<string, Decisions>>(new Map());
  const [submittedDecisions, setSubmittedDecisions] = useState(emptyDecisions);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const decisions = decisionsBySheet.get(selectedSheet) ?? emptyDecisions;
  const pendingReview = decisions !== submittedDecisions;
  const decisionCount = Object.keys(decisions).length;

  async function previewWorkbook(file: File, sheet: string, choices: Decisions, newFile = false) {
    if (request.current || executionPending) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setPreview(undefined);
    setError(undefined);
    setSelectedSheet(sheet);
    setDetails(previous => newFile ? {} : { sheets: previous.sheets });
    if (newFile) {
      setWorkbook(undefined);
      setFileName(file.name);
      setReviewDrafts({});
      setDecisionsBySheet(new Map());
    }
    try {
      if (/\.xls$/i.test(file.name)) throw new Error('暂不支持旧版二进制 .xls 文件，请在 Excel 中另存为 .xlsx 或 CSV 后上传。');
      if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error('请选择 XLSX 或 CSV 文件。');
      if (file.size > maxFileBytes) throw new Error('文件不能超过 5 MiB。');
      const upload = file;
      if (controller.signal.aborted) return;
      setWorkbook(upload);
      const form = new FormData();
      form.set('file', upload);
      if (sheet) form.set('sheetName', sheet);
      if (Object.keys(choices).length) form.set('manuallyResolved', JSON.stringify(Object.values(choices)));
      const result = await pricingJson<{ preview: PlanPreview }>(`${PRICING_API}/preview`, {
        method: 'POST', body: form, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const saved = result.ok ? result.data?.preview : undefined;
      const info = saved ?? result.data;
      if (info) {
        setDetails(previous => ({
          sheets: info.sheets?.length ? info.sheets : previous.sheets,
          detectedHeaderRow: info.detectedHeaderRow, wide: info.wide, rowErrors: info.rowErrors,
        }));
        setSelectedSheet(info.selectedSheet || sheet);
      }
      if (saved?.planId && !saved.rowErrors?.length) {
        setPreview(saved);
        setSubmittedDecisions(choices);
      } else if (result.data?.code === 'CONFLICTING_PRICE' && result.data.sku && result.data.field) {
        setError(`货号 ${result.data.sku} 的${PRICE_LABELS[result.data.field]}有多个不同值，请核对该货号的表格行。`);
      } else {
        setError(adminErrorMessage(result.error, { status: result.status, fallback: '生成导入预览失败，请检查表格后重试。' }));
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(adminErrorMessage(error instanceof Error ? error.message : error, { fallback: '生成导入预览失败，请重试。' }));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function selectSheet(sheet: string) {
    if (workbook) void previewWorkbook(workbook, sheet, decisionsBySheet.get(sheet) ?? emptyDecisions);
  }

  async function downloadTemplate() {
    if (downloading) return;
    setDownloading(true);
    try { await downloadPricingFile(`${PRICING_API}/template`, '商品集中调价导入模板.xlsx'); }
    catch (error) { show(adminErrorMessage(error instanceof Error ? error.message : error, { fallback: '模板下载失败。' }), 'error'); }
    finally { setDownloading(false); }
  }

  return (
    <div className="space-y-5">
      <section aria-label="上传调价表格" className={`space-y-4 p-4 sm:p-5 ${pricingPanel}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className={`flex items-center gap-2 text-lg font-semibold ${uiSurfaces.titleText}`}><FileSpreadsheet size={19} aria-hidden="true" />文件导入调价</h2>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>上传 XLSX 或 UTF-8 CSV（旧版 .xls 请先另存为 .xlsx）。货号使用文本格式，文件最大 5 MiB。</p>
          </div>
          <button type="button" className={pricingButton} disabled={downloading} onClick={() => void downloadTemplate()}>
            <Download size={16} aria-hidden="true" />{downloading ? '正在下载…' : '下载 Excel 模板'}
          </button>
        </div>
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <label className={`space-y-1.5 text-sm font-medium ${uiSurfaces.titleText}`}>
            <span>上传调价文件</span>
            <input type="file" accept=".xlsx,.csv" className={`${pricingInput} block p-2.5`} disabled={loading || executionPending}
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void previewWorkbook(file, '', emptyDecisions, true);
              }} />
          </label>
          {(details.sheets?.length ?? 0) > 1 && (
            <label className={`space-y-1.5 text-sm font-medium ${uiSurfaces.titleText}`}>
              <span>工作表</span>
              <select value={selectedSheet} className={`${pricingInput} block`} disabled={loading || executionPending}
                onChange={event => selectSheet(event.target.value)}>
                {!selectedSheet && <option value="" disabled>请选择工作表</option>}
                {details.sheets?.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
          )}
        </div>
        {(fileName || details.detectedHeaderRow || details.wide !== undefined) && (
          <div className={`flex flex-wrap items-center gap-2 text-sm ${uiSurfaces.textSecondary}`}>
            {fileName && <span className="break-all">{fileName}</span>}
            {!!details.detectedHeaderRow && <span className={uiSurfaces.badgeInfo}>已自动识别第 {details.detectedHeaderRow} 行作为表头</span>}
            {details.wide !== undefined && <span className={uiSurfaces.badge}>{details.wide ? '宽表' : '长表 / 单价格列'}</span>}
          </div>
        )}
        {loading && <p role="status" className={`text-sm ${uiSurfaces.textSecondary}`}>正在生成导入预览…</p>}
        {error && !details.rowErrors?.length && <p role="alert" className={pricingAlert}>{error}</p>}
        {workbook && !loading && (
          <button type="button" className={pricingButton} disabled={executionPending} onClick={() => selectSheet(selectedSheet)}>重新预览工作表</button>
        )}
      </section>
      {!!details.rowErrors?.length && <RowErrors key={selectedSheet} rows={details.rowErrors} />}
      {preview && (
        <PlanPreviewSection preview={preview} canWrite={canWrite} canReadCostPrice={canReadCostPrice} canEditCostPrice={canEditCostPrice}
          metaStatus={metaStatus} costPermissionKnown={costPermissionKnown}
          pendingReview={pendingReview} onOpenBatch={onOpenBatch} onApplying={onApplying}
          onExecutionPending={setExecutionPending} onClosePreview={() => setPreview(undefined)}
          reviewActions={pendingReview ? (
            <div className={`flex flex-wrap items-center justify-between gap-2 p-3 text-sm ${pricingPanel}`}>
              <p>已确认 {decisionCount} 条人工匹配。请重新预览后执行调价。</p>
              <button type="button" className={pricingButton} disabled={executionPending} onClick={() => selectSheet(selectedSheet)}>按人工匹配重新预览</button>
            </div>
          ) : null}
          renderReview={(item, locked) => {
            const key = reviewKey(item);
            const draftKey = JSON.stringify([selectedSheet, key]);
            return <ReviewMatchControl item={item} draft={reviewDrafts[draftKey]} decision={decisions[key]} disabled={locked}
              onDraft={draft => setReviewDrafts(previous => ({ ...previous, [draftKey]: draft }))}
              onDecision={decision => setDecisionsBySheet(previous => {
                const next = { ...previous.get(selectedSheet) };
                if (decision) next[key] = decision;
                else delete next[key];
                const updated = new Map(previous);
                if (Object.keys(next).length) updated.set(selectedSheet, next);
                else updated.delete(selectedSheet);
                return updated;
              })} />;
          }}
        />
      )}
    </div>
  );
}
