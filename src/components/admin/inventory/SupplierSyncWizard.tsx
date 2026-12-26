'use client';

import { useRef, useState } from 'react';
import { AdminDrawer, adminErrorMessage, useAdminMfaAction } from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  formatSupplierQuantity,
  supplierStatusLabels,
  supplierSyncStatusLabels,
  type SupplierRecord,
  type SupplierSyncResult,
  type SupplierSyncRow,
} from './supplier-types';

export type SupplierSyncWizardProps = {
  onClose: () => void;
  onApplied: () => void;
};

type InputKind = 'file' | 'json';
type Snapshot = {
  kind: InputKind;
  source: string;
  file?: File;
  records?: SupplierRecord[];
  fingerprint: string;
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED_FILE = /\.(csv|xlsx|json)$/i;

function inputClass() {
  return `block w-full min-h-11 px-3 py-2 ${uiSurfaces.input}`;
}
function statusTone(status: SupplierSyncRow['status']) {
  if (status === 'updated' || status === 'preview') return uiSurfaces.semantic.badge.success;
  if (status === 'locked') return uiSurfaces.semantic.badge.warning;
  return uiSurfaces.semantic.badge.error;
}

function parsePastedRecords(text: string): SupplierRecord[] {
  const value: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
  const records = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as { records?: unknown }).records)
      ? (value as { records: unknown[] }).records
      : null;
  if (!records) throw new Error('JSON 须为厂家库存对象数组，或包含 records 数组。');
  return records as SupplierRecord[];
}

function readSyncError(data: unknown, status: number, fallback: string) {
  const error = data && typeof data === 'object' && 'error' in data ? (data as { error?: unknown }).error : undefined;
  return adminErrorMessage(error, { status, fallback });
}

function rowChangeSummary(row: SupplierSyncRow) {
  const changes = row.changes;
  if (!changes) return '—';
  const before = row.before;
  const field = (label: string, previous: string | number | null | undefined, next: string | number | null | undefined) => {
    const oldValue = previous == null || previous === '' ? '—' : String(previous);
    const newValue = next == null || next === '' ? '—' : String(next);
    return `${label}：${oldValue} → ${newValue}`;
  };
  const values = [
    changes.supplierStatus ? field('货态', before?.supplierStatus ? supplierStatusLabels[before.supplierStatus] || before.supplierStatus : null, supplierStatusLabels[changes.supplierStatus] || changes.supplierStatus) : null,
    changes.supplierQuantity !== undefined ? field('数量', before?.supplierQuantity, formatSupplierQuantity(changes.supplierQuantity)) : null,
    changes.supplierLeadTime !== undefined ? field('货期', before?.supplierLeadTime, changes.supplierLeadTime) : null,
  ].filter(Boolean);
  return values.length ? values.join('；') : '无字段变化';
}

function fingerprint(snapshot: Omit<Snapshot, 'fingerprint'>) {
  return snapshot.kind === 'file'
    ? `${snapshot.source}\u0000${snapshot.file?.name}\u0000${snapshot.file?.size}\u0000${snapshot.file?.lastModified}`
    : `${snapshot.source}\u0000${JSON.stringify(snapshot.records)}`;
}

/** Two-step supplier import: preview the exact input, then apply that same snapshot. */
export function SupplierSyncWizard({ onClose, onApplied }: SupplierSyncWizardProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [source, setSource] = useState('');
  const [inputKind, setInputKind] = useState<InputKind>('file');
  const [file, setFile] = useState<File | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [preview, setPreview] = useState<SupplierSyncResult | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState('');
  const latestSnapshot = useRef<Snapshot | null>(null);
  const { show } = useToast();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  function resetPreview() {
    setStep(1);
    setPreview(null);
    setSnapshot(null);
    latestSnapshot.current = null;
    setError('');
  }

  function changeSource(value: string) {
    setSource(value);
    if (preview) resetPreview();
  }

  function changeInputKind(value: InputKind) {
    setInputKind(value);
    setFile(null);
    setJsonText('');
    setInputError('');
    if (preview) resetPreview();
  }

  function chooseFile(next: File | null) {
    setFile(next);
    setInputError('');
    if (preview) resetPreview();
    if (!next) return;
    if (!ACCEPTED_FILE.test(next.name)) setInputError('请选择 CSV、XLSX 或 JSON 文件。');
    else if (next.size > MAX_UPLOAD_BYTES) setInputError('文件不能超过 5 MiB。');
  }

  function buildSnapshot(): Snapshot | null {
    const trimmedSource = source.trim();
    if (!trimmedSource) {
      setInputError('请填写同步来源。');
      return null;
    }
    if (inputKind === 'file') {
      if (!file) {
        setInputError('请选择要预览的同步文件。');
        return null;
      }
      if (!ACCEPTED_FILE.test(file.name)) {
        setInputError('请选择 CSV、XLSX 或 JSON 文件。');
        return null;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setInputError('文件不能超过 5 MiB。');
        return null;
      }
      return { kind: 'file', source: trimmedSource, file, fingerprint: fingerprint({ kind: 'file', source: trimmedSource, file }) };
    }
    if (!jsonText.trim()) {
      setInputError('请粘贴要预览的 JSON 数据。');
      return null;
    }
    try {
      const records = parsePastedRecords(jsonText);
      if (!records.length) throw new Error('JSON 数据不能为空。');
      if (records.length > 10000) throw new Error('JSON 数据不能超过 10,000 行。');
      return {
        kind: 'json', source: trimmedSource, records,
        fingerprint: fingerprint({ kind: 'json', source: trimmedSource, records }),
      };
    } catch (parseError) {
      setInputError(parseError instanceof Error ? parseError.message : 'JSON 格式无效，请检查后重试。');
      return null;
    }
  }

  async function request(snapshotToUse: Snapshot, dryRun: boolean, stepUpToken?: string) {
    if (snapshotToUse.kind === 'file' && snapshotToUse.file) {
      const form = new FormData();
      form.set('source', snapshotToUse.source);
      form.set('dryRun', String(dryRun));
      form.set('file', snapshotToUse.file, snapshotToUse.file.name);
      if (stepUpToken) form.set('stepUpToken', stepUpToken);
      const response = await fetch('/api/admin/inventory/supplier/sync', { method: 'POST', body: form });
      const data = await response.json().catch(() => null) as SupplierSyncResult & { error?: unknown } | null;
      return { status: response.status, error: data?.error, data };
    }
    const body = {
      source: snapshotToUse.source,
      dryRun,
      records: snapshotToUse.records || [],
      ...(stepUpToken ? { stepUpToken } : {}),
    };
    const response = await fetch('/api/admin/inventory/supplier/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => null) as SupplierSyncResult & { error?: unknown } | null;
    return { status: response.status, error: data?.error, data };
  }

  async function previewInput() {
    if (loading || mfaPending) return;
    const next = buildSnapshot();
    if (!next) return;
    setInputError('');
    setError('');
    setLoading(true);
    latestSnapshot.current = next;
    let result;
    try {
      result = await runWithMfa((stepUpToken) => request(next, true, stepUpToken));
    } catch {
      setLoading(false);
      setError('同步预览失败，请检查网络后重试。');
      return;
    }
    setLoading(false);
    if (result.kind === 'busy' || result.kind === 'cancelled') return;
    if (result.kind === 'authenticator-required') {
      setError(result.message);
      return;
    }
    const response = result.response;
    if (response.status < 200 || response.status >= 300 || !response.data) {
      setError(readSyncError(response.data, response.status, '同步预览失败，请检查输入后重试。'));
      return;
    }
    if (response.data.dryRun !== true) {
      setError('服务器未返回预览结果，本次输入未进入复核步骤。');
      return;
    }
    if (!Array.isArray(response.data.rows)) {
      setError('服务器返回的预览明细无效，本次输入未进入复核步骤。');
      return;
    }
    setSnapshot(next);
    setPreview(response.data);
    setStep(2);
  }

  async function applyPreview() {
    if (loading || mfaPending) return;
    const next = latestSnapshot.current;
    if (!next || !snapshot || next.fingerprint !== snapshot.fingerprint || !preview) {
      setError('预览已失效，请重新生成预览后再执行同步。');
      setStep(1);
      return;
    }
    setLoading(true);
    setError('');
    let result;
    try {
      result = await runWithMfa((stepUpToken) => request(next, false, stepUpToken));
    } catch {
      setLoading(false);
      setError('同步执行失败，请检查网络后重试。');
      return;
    }
    setLoading(false);
    if (result.kind === 'busy' || result.kind === 'cancelled') return;
    if (result.kind === 'authenticator-required') {
      setError(result.message);
      return;
    }
    const response = result.response;
    if (response.status < 200 || response.status >= 300 || !response.data) {
      setError(readSyncError(response.data, response.status, '同步执行失败，数据没有写入。'));
      return;
    }
    if (response.data.dryRun === true) {
      setError('服务器仍返回预览结果，数据没有写入，请重新预览后重试。');
      return;
    }
    show(`厂家库存同步完成，更新 ${response.data.updatedCount.toLocaleString('zh-CN')} 条。`, 'success');
    onApplied();
  }

  const disabled = loading || mfaPending;
  const visibleRows = (preview?.rows || []).slice(0, 100);

  return (
    <>
      <AdminDrawer
        open
        title="同步厂家库存"
        subtitle={step === 1 ? '先预览匹配和变更，再提交同一份数据。' : '核对预览结果后执行同步。'}
        onClose={() => { if (!disabled) onClose(); }}
        width="xl"
        footer={step === 1 ? (
          <>
            <button type="button" disabled={disabled} className={uiSurfaces.button} onClick={onClose}>取消</button>
            <button type="button" disabled={disabled} className={uiSurfaces.buttonPrimary} onClick={() => void previewInput()}>
              {disabled ? '正在生成预览…' : '生成预览'}
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={disabled} className={uiSurfaces.button} onClick={resetPreview}>返回修改</button>
            <button type="button" disabled={disabled} className={uiSurfaces.buttonPrimary} onClick={() => void applyPreview()}>
              {disabled ? '等待身份确认…' : '确认并执行同步'}
            </button>
          </>
        )}
      >
        {error && <p role="alert" className={`mb-4 rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.error}`}>{error}</p>}
        {inputError && <p role="alert" className={`mb-4 rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.error}`}>{inputError}</p>}
        <div className={`mb-4 flex items-center gap-3 text-sm ${uiSurfaces.textSecondary}`} aria-label="同步步骤">
          <span className={step === 1 ? uiSurfaces.statusInfo : uiSurfaces.statusSuccess}>第 1 步：选择输入</span>
          <span aria-hidden="true">→</span>
          <span className={step === 2 ? uiSurfaces.statusInfo : undefined}>第 2 步：复核并执行</span>
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>同步来源 <span aria-hidden="true">（必填）</span></span>
              <input
                type="text"
                required
                aria-label="同步来源"
                value={source}
                disabled={disabled}
                onChange={(event) => changeSource(event.target.value)}
                placeholder="例如 supplier-feed-2026-12-12"
                className={inputClass()}
              />
            </label>
            <div role="group" aria-label="同步输入方式" className="flex flex-wrap gap-3">
              <label className={`inline-flex min-h-11 items-center gap-2 text-sm ${uiSurfaces.titleText}`}>
                <input type="radio" name="supplier-sync-input-kind" value="file" checked={inputKind === 'file'} disabled={disabled} onChange={() => changeInputKind('file')} />
                上传文件
              </label>
              <label className={`inline-flex min-h-11 items-center gap-2 text-sm ${uiSurfaces.titleText}`}>
                <input type="radio" name="supplier-sync-input-kind" value="json" checked={inputKind === 'json'} disabled={disabled} onChange={() => changeInputKind('json')} />
                粘贴 JSON
              </label>
            </div>
            {inputKind === 'file' ? (
              <label className="block space-y-1.5">
                <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>同步文件（CSV、XLSX 或 JSON）</span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  aria-label="同步文件（CSV、XLSX 或 JSON）"
                  disabled={disabled}
                  onChange={(event) => chooseFile(event.target.files?.[0] || null)}
                  className={inputClass()}
                />
                <span className={`block text-xs ${uiSurfaces.textSecondary}`}>单文件不超过 5 MiB；首行需包含 brand、catalogNumber、supplierStatus。</span>
              </label>
            ) : (
              <label className="block space-y-1.5">
                <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>JSON 数据</span>
                <textarea
                  rows={10}
                  aria-label="JSON 数据"
                  disabled={disabled}
                  value={jsonText}
                  onChange={(event) => { setJsonText(event.target.value); setInputError(''); if (preview) resetPreview(); }}
                  placeholder={'[{"brand":"Example","catalogNumber":"0001","supplierStatus":"limited","supplierQuantity":4}]'}
                  className={`block w-full resize-y font-mono text-sm ${inputClass()}`}
                />
              </label>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className={`grid gap-3 sm:grid-cols-2 lg:grid-cols-6 ${uiSurfaces.text}`}>
              <Summary label="匹配目标" value={preview?.matchedCount ?? 0} />
              <Summary label="预计新建" value={preview?.rows.filter((row) => row.status === 'preview' && row.operation === 'create').length ?? 0} />
              <Summary label="预计更新" value={preview?.rows.filter((row) => row.status === 'preview' && (row.operation === 'update' || !row.operation)).length ?? 0} />
              <Summary label="锁定跳过" value={preview?.lockedSkippedCount ?? 0} />
              <Summary label="未匹配" value={preview?.unmatchedCount ?? 0} />
              <Summary label="跳过合计" value={(preview?.lockedSkippedCount ?? 0) + (preview?.unmatchedCount ?? 0)} />
            </div>
            <div className={`rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.info}`}>
              预览来源：<span className="font-medium">{snapshot?.source}</span>。执行时会提交与本次预览完全相同的文件或 JSON 数据。
            </div>
            <div className={`overflow-x-auto rounded-brand-lg ${uiSurfaces.panel}`} role="region" aria-label="厂家同步预览明细" tabIndex={0}>
              <table className={`w-full min-w-[52rem] text-start text-sm ${uiSurfaces.text}`}>
                <thead className={`${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
                  <tr>
                    <th scope="col" className="px-3 py-3 text-left font-medium">品牌 / 货号</th>
                    <th scope="col" className="px-3 py-3 text-left font-medium">匹配对象</th>
                    <th scope="col" className="px-3 py-3 text-left font-medium">状态</th>
                    <th scope="col" className="px-3 py-3 text-left font-medium">变更预览</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-subtle)]">
                  {visibleRows.length === 0 ? (
                    <tr><td colSpan={4} className={`px-3 py-8 text-center ${uiSurfaces.textSecondary}`}>没有可展示的预览行</td></tr>
                  ) : visibleRows.map((row, index) => (
                    <tr key={`${row.brand}-${row.catalogNumber}-${row.productId || 'none'}-${row.variantId || 'product'}-${index}`}>
                      <td className="px-3 py-3 align-top">
                        <div className="font-medium">{row.brand || '—'}</div>
                        <div className={`text-xs ${uiSurfaces.textSecondary}`}>{row.catalogNumber || '—'}</div>
                      </td>
                      <td className="px-3 py-3 align-top tabular-nums">{row.productId ? `${row.productId}${row.variantId ? ` · ${row.variantId}` : ''}` : '—'}</td>
                      <td className="px-3 py-3 align-top"><span className={`inline-flex rounded-md px-2 py-0.5 text-xs ${statusTone(row.status)}`}>{supplierSyncStatusLabels[row.status]}</span></td>
                      <td className="px-3 py-3 align-top">{rowChangeSummary(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {(preview?.rows.length || 0) > visibleRows.length && <p className={`p-3 text-xs ${uiSurfaces.textSecondary}`}>仅展示前 {visibleRows.length} 行，完整数据仍按原预览提交。</p>}
            </div>
          </div>
        )}
      </AdminDrawer>
      {mfaDialog}
    </>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className={`rounded-lg p-3 ${uiSurfaces.panel}`}>
      <div className={`text-xs ${uiSurfaces.textSecondary}`}>{label}</div>
      <div className="mt-1 text-xl font-medium tabular-nums">{value.toLocaleString('zh-CN')}</div>
    </div>
  );
}
