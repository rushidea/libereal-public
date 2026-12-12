'use client';

import { useState } from 'react';
import { AdminDrawer } from '@/components/admin/workbench';
import { parseCsvRows } from '@/lib/csv-parser';
import { MAX_PRODUCT_IMPORT, type ProductImportResult, type ProductImportSuggestion } from '@/lib/product-import-contract';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { CatalogBadge, CatalogField, CategoryFields, catalogAlert, catalogInput, formatMoney } from './catalog-controls';
import { importTemplateHeaders, parseProductImportSheet } from './product-import-sheet';
import {
  assertProductImportWorksheetBounds,
  inspectProductImportXlsx,
  MAX_XLSX_COMPRESSED_BYTES,
  MAX_XLSX_COLUMNS,
  MAX_XLSX_ROWS,
} from './product-import-xlsx-safety';
import type { CatalogMeta, ProductPlacement } from './types';

type ImportData = { suggestions?: ProductImportSuggestion[]; result?: ProductImportResult };

type ProductImportModalProps = {
  meta: CatalogMeta;
  onClose: () => void;
  onImported: (result: ProductImportResult) => void;
  onRequest: (body: Record<string, unknown>) => Promise<{ data?: ImportData; error?: string }>;
};

const emptyPlacement: ProductPlacement = { category: '', subcategory: '', type: '' };
const classifyLabel = { automatic: '智能分类', fallback: '兜底分类', manual: '表格分类', unclassified: '待分类' };

async function readImportFile(file: File) {
  if (file.size > MAX_XLSX_COMPRESSED_BYTES) throw new Error('请选择 5 MB 以内的文件。');
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension === 'csv') return parseProductImportSheet(parseCsvRows(await file.text()));
  if (extension !== 'xlsx') throw new Error('请选择 XLSX 或 CSV 文件。');

  const bytes = await file.arrayBuffer();
  try {
    await inspectProductImportXlsx(bytes);
  } catch (error) {
    const code = error instanceof Error ? error.message : 'INVALID_FILE_FORMAT';
    if (code === 'INVALID_FILE_SIZE') throw new Error('请选择 5 MB 以内的文件。');
    if (code === 'INVALID_SYNC_RECORDS') throw new Error('表格展开后超过安全限制，或工作表行列范围无效。');
    throw new Error('表格文件格式无效，请检查后重试。');
  }
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes, { ignoreNodes: ['dataValidations'] });
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error('工作簿没有工作表。');
  const rows: unknown[][] = [];
  try {
    assertProductImportWorksheetBounds(worksheet);
    worksheet.eachRow((row, number) => {
      if (!Array.isArray(row.values)) return;
      if (number < 1 || number > MAX_XLSX_ROWS || row.values.length - 1 > MAX_XLSX_COLUMNS) throw new Error('表格工作表行列范围无效。');
      rows[number - 1] = row.values.slice(1);
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INVALID_SYNC_RECORDS') throw new Error('表格工作表行列范围无效。');
    throw error;
  }
  return parseProductImportSheet(Array.from(rows, (row) => row ?? []));
}

export function ProductImportModal({ meta, onClose, onImported, onRequest }: ProductImportModalProps) {
  const [file, setFile] = useState<{ name: string; data: ReturnType<typeof parseProductImportSheet> }>();
  const [suggestions, setSuggestions] = useState<ProductImportSuggestion[]>();
  const [result, setResult] = useState<ProductImportResult>();
  const [placement, setPlacement] = useState(emptyPlacement);
  const [isListed, setListed] = useState(false);
  const [busy, setBusy] = useState<'file' | 'template' | 'preview-classify' | 'import'>();
  const [error, setError] = useState<string>();
  const drafts = file?.data.drafts ?? [];

  async function chooseFile(next: File) {
    setBusy('file');
    setError(undefined);
    setFile(undefined);
    setResult(undefined);
    setSuggestions(undefined);
    try {
      setFile({ name: next.name, data: await readImportFile(next) });
    } catch (error) {
      setError(error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) ? error.message : '无法读取表格，请检查文件格式。');
    } finally {
      setBusy(undefined);
    }
  }

  async function downloadTemplate() {
    setBusy('template');
    setError(undefined);
    try {
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('商品建档');
      worksheet.addRow(importTemplateHeaders);
      worksheet.getRow(1).font = { bold: true };
      importTemplateHeaders.forEach((label, index) => {
        const column = worksheet.getColumn(index + 1);
        column.width = Math.max(14, label.length * 3);
        if (label.includes('货号')) column.numFmt = '@';
      });
      const bytes = await workbook.xlsx.writeBuffer();
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = '商品建档导入模板.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      setError('无法下载导入模板，请重试。');
    } finally {
      setBusy(undefined);
    }
  }

  async function submit(action: 'preview-classify' | 'import') {
    setError(undefined);
    setBusy(action);
    try {
      const response = await onRequest({ action, drafts, isListed, category: placement.category, subcategory: placement.subcategory });
      if (response.error) setError(response.error);
      if (response.data?.suggestions) setSuggestions(response.data.suggestions);
      if (response.data?.result) {
        setResult(response.data.result);
        onImported(response.data.result);
      }
    } finally {
      setBusy(undefined);
    }
  }

  const previewRows = drafts.map((draft, index) => ({ draft, suggestion: suggestions?.[index] }));
  return (
    <AdminDrawer
      open width="xl" title="批量建品导入"
      onClose={() => { if (!busy) onClose(); }}
      footer={(
        <div className="flex flex-wrap justify-end gap-2">
          {result ? (
            <button type="button" className={uiSurfaces.buttonPrimary} onClick={onClose}>完成</button>
          ) : (
            <>
              <button type="button" className={uiSurfaces.button} disabled={Boolean(busy) || drafts.length === 0} onClick={() => void submit('preview-classify')}>
                {busy === 'preview-classify' ? '正在分类…' : '预览智能分类'}
              </button>
              <button type="button" className={uiSurfaces.buttonPrimary} disabled={Boolean(busy) || !suggestions?.length} onClick={() => void submit('import')}>
                {busy === 'import' ? '正在导入…' : isListed ? '导入并上架' : '导入为下架稿'}
              </button>
            </>
          )}
        </div>
      )}
    >
      <div className="space-y-4">
        {error && <p role="alert" className={catalogAlert}>{error}</p>}
        {result ? (
          <>
            <p role="status" className={`rounded-lg p-4 font-medium ${uiSurfaces.toolbar}`}>
              新建 {result.createdCount} 个 · 跳过 {result.skippedCount} 个 · 失败 {result.failedCount} 个
            </p>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>
              导入状态为{result.isListed ? '在架' : '下架'}。智能分类 {result.classifiedCount} 个，兜底分类 {result.fallbackCount} 个，待分类 {result.unclassifiedCount} 个。
            </p>
            <ul className="max-h-56 space-y-2 overflow-auto text-sm">
              {[...result.skipped, ...result.failed].map((issue, index) => (
                <li key={index}>{issue.brand} · {issue.catalogNumber}　{issue.reason}</li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>使用 XLSX 或 CSV，每次最多 {MAX_PRODUCT_IMPORT} 个商品。同一品牌与商品货号可用多行填写包装规格。</p>
            <button type="button" className={uiSurfaces.button} disabled={Boolean(busy)} onClick={() => void downloadTemplate()}>下载 XLSX 模板</button>
            <CatalogField label="上传建品表格">
              <input type="file" accept=".xlsx,.csv" className={catalogInput} disabled={Boolean(busy)} onChange={(event) => {
                const next = event.currentTarget.files?.[0];
                if (next) void chooseFile(next);
                event.currentTarget.value = '';
              }} />
            </CatalogField>
            {file && <p role="status" className="text-sm">{file.name} · {drafts.length} 个商品待导入</p>}
            {!!file?.data.issues.length && (
              <div className={catalogAlert}>
                <p>有 {file.data.issues.length} 行无法导入</p>
                <ul className="mt-1 max-h-32 overflow-auto">
                  {file.data.issues.map(({ row, message }) => <li key={row}>第 {row} 行　{message}</li>)}
                </ul>
              </div>
            )}
            <fieldset disabled={Boolean(busy)} className={`space-y-3 rounded-lg p-3 ${uiSurfaces.toolbar}`}>
              <CatalogField label="导入后状态">
                <select className={catalogInput} value={String(isListed)} onChange={(event) => setListed(event.target.value === 'true')}>
                  <option value="false">草稿下架</option><option value="true">直接上架</option>
                </select>
              </CatalogField>
              <p className="text-sm font-medium">智能分类未匹配时（可选）</p>
              <CategoryFields categories={meta.categories} value={placement} onChange={(value) => {
                setPlacement(value);
                setSuggestions(undefined);
              }} levels={2} />
            </fieldset>
            {previewRows.length > 0 && (
              <div className="max-h-80 overflow-auto rounded-lg border border-[var(--line-subtle)]" tabIndex={0} role="region" aria-label="待导入商品">
                <table className="w-full min-w-96 text-left text-sm">
                  <thead className={uiSurfaces.toolbar}>
                    <tr>{['货号 / 名称', '售价 / 目录价', '分类'].map((label) => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line-subtle)]">
                    {previewRows.map(({ draft, suggestion }) => (
                      <tr key={JSON.stringify([draft.brand, draft.catalogNumber])}>
                        <td className="px-3 py-2">{draft.catalogNumber} · {draft.name}<div className={uiSurfaces.textSecondary}>{draft.brand}</div></td>
                        <td className="whitespace-nowrap px-3 py-2">{draft.price == null ? '—' : formatMoney(draft.price)} / {draft.originalPrice == null ? '—' : formatMoney(draft.originalPrice)}</td>
                        <td className="px-3 py-2">
                          {suggestion ? (
                            <>
                              <CatalogBadge tone={suggestion.source === 'unclassified' ? 'warning' : 'info'}>{classifyLabel[suggestion.source]}</CatalogBadge>
                              <div>{[suggestion.category, suggestion.subcategory, suggestion.type].filter(Boolean).join(' / ')}</div>
                            </>
                          ) : draft.category || '待预览'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </AdminDrawer>
  );
}
