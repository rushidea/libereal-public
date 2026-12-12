'use client';

import { useMemo, useState } from 'react';
import { AdminDrawer, adminErrorMessage, useAdminMfaAction } from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  rowCatalogNumber,
  supplierModeLabels,
  supplierStockModes,
  supplierStatusLabels,
  supplierStatuses,
  type SupplierInventoryRow,
} from './supplier-types';

export type SupplierEditDrawerProps = {
  open?: boolean;
  row: SupplierInventoryRow | null;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
};

type Draft = {
  stockMode: string;
  supplierStatus: string;
  supplierQuantity: string;
  supplierLeadTime: string;
  supplierStatusLocked: boolean;
  reason: string;
};

const emptyDraft: Draft = {
  stockMode: 'supplier_sync',
  supplierStatus: 'in_stock',
  supplierQuantity: '',
  supplierLeadTime: '',
  supplierStatusLocked: false,
  reason: '',
};

function draftFor(row: SupplierInventoryRow | null): Draft {
  if (!row) return emptyDraft;
  return {
    stockMode: row.stockMode || 'supplier_sync',
    supplierStatus: row.supplierStatus || 'in_stock',
    supplierQuantity: row.supplierQuantity == null ? '' : String(row.supplierQuantity),
    supplierLeadTime: row.supplierLeadTime || '',
    supplierStatusLocked: Boolean(row.supplierStatusLocked),
    reason: '',
  };
}
function inputClass(hasError = false) {
  return `block w-full min-h-11 px-3 py-2 ${hasError ? uiSurfaces.inputError : uiSurfaces.input}`;
}

/** Edit one supplier pool with the inventory write permission and admin MFA gate. */
export function SupplierEditDrawer({ open = true, row, canWrite, onClose, onChanged }: SupplierEditDrawerProps) {
  const [draft, setDraft] = useState<Draft>(() => draftFor(row));
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');
  const { show } = useToast();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const changed = useMemo(() => JSON.stringify(draft) !== JSON.stringify(draftFor(row)), [draft, row]);
  const title = row ? `编辑厂家库存 · ${rowCatalogNumber(row)}` : '编辑厂家库存';
  const disabled = !canWrite || mfaPending;

  function update<Key extends keyof Draft>(key: Key, value: Draft[Key]) {
    setDraft((current) => ({ ...current, [key]: value }));
    setError('');
    setFieldError('');
  }

  async function save() {
    if (!row || !canWrite || mfaPending) return;
    const quantityText = draft.supplierQuantity.trim();
    const quantity = quantityText === '' ? null : Number(quantityText);
    if (quantity !== null && (!Number.isSafeInteger(quantity) || quantity < 0)) {
      setFieldError('厂家数量必须是大于或等于 0 的整数，留空表示不限量。');
      return;
    }
    const initial = draftFor(row);
    const leadTime = draft.supplierLeadTime.trim() || null;
    const initialLeadTime = (row.supplierLeadTime ?? '').trim() || null;
    const fields = {
      ...(draft.stockMode !== initial.stockMode ? { stockMode: draft.stockMode } : {}),
      ...(draft.supplierStatus !== initial.supplierStatus ? { supplierStatus: draft.supplierStatus } : {}),
      ...(quantity !== (row.supplierQuantity ?? null) ? { supplierQuantity: quantity } : {}),
      ...(leadTime !== initialLeadTime ? { supplierLeadTime: leadTime } : {}),
      ...(draft.supplierStatusLocked !== initial.supplierStatusLocked ? { supplierStatusLocked: draft.supplierStatusLocked } : {}),
    };
    const body = {
      productId: row.productId,
      variantId: row.variantId,
      reason: draft.reason.trim(),
      expectedUpdatedAt: row.updatedAt ?? null,
      ...fields,
    };
    if (!Object.keys(fields).length) {
      setFieldError('请至少修改一个库存字段。');
      return;
    }
    setError('');
    setFieldError('');

    let result;
    try {
      result = await runWithMfa(async (stepUpToken) => {
        const response = await fetch('/api/admin/inventory/supplier', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(stepUpToken ? { ...body, stepUpToken } : body),
        });
        const data = await response.json().catch(() => null) as { code?: unknown; error?: unknown } | null;
        return { status: response.status, error: data?.error, data };
      });
    } catch {
      setError('厂家库存保存失败，请检查网络后重试。');
      return;
    }

    if (result.kind === 'busy' || result.kind === 'cancelled') return;
    if (result.kind === 'authenticator-required') {
      setError(result.message);
      return;
    }
    if (result.response.status === 409 && (result.response.data?.code === 'INVENTORY_CONFLICT' || result.response.error === 'INVENTORY_CONFLICT')) {
      show(adminErrorMessage('INVENTORY_CONFLICT', {
        status: 409,
        fallback: '库存已被其他管理员修改，请刷新列表后核对最新数据。',
      }), 'error');
      onChanged();
      onClose();
      return;
    }
    if (result.response.status < 200 || result.response.status >= 300) {
      setError(adminErrorMessage(result.response.error, {
        status: result.response.status,
        fallback: '厂家库存保存失败，请刷新后重试。',
      }));
      return;
    }
    show('厂家库存已保存。', 'success');
    onChanged();
    onClose();
  }

  return (
    <>
      <AdminDrawer
        open={Boolean(open && row)}
        title={title}
        subtitle={row?.product?.name ? `${row.product.name}${row.variant?.spec ? ` · ${row.variant.spec}` : ''}` : undefined}
        onClose={() => { if (!mfaPending) onClose(); }}
        width="md"
        dirty={changed && !mfaPending}
        footer={(
          <>
            <button type="button" disabled={mfaPending} className={uiSurfaces.button} onClick={onClose}>取消</button>
            <button
              type="button"
              disabled={disabled}
              className={uiSurfaces.buttonPrimary}
              onClick={() => void save()}
            >
              {mfaPending ? '等待身份确认…' : '保存厂家库存'}
            </button>
          </>
        )}
      >
        {!canWrite && (
          <p role="status" className={`rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.info}`}>
            当前账号只有查看权限，不能编辑厂家库存。
          </p>
        )}
        {error && <p role="alert" className={`rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.error}`}>{error}</p>}
        {fieldError && <p role="alert" className={`rounded-lg p-3 text-sm ${uiSurfaces.semantic.badge.error}`}>{fieldError}</p>}
        {row && (
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>库存模式</span>
              <select
                aria-label="库存模式"
                value={draft.stockMode}
                disabled={disabled}
                onChange={(event) => update('stockMode', event.target.value)}
                className={inputClass()}
              >
                {supplierStockModes.map((value) => <option key={value} value={value}>{supplierModeLabels[value]}</option>)}
                {!supplierStockModes.includes(draft.stockMode as typeof supplierStockModes[number]) && (
                  <option value={draft.stockMode}>{draft.stockMode}</option>
                )}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>厂家货态</span>
              <select
                aria-label="厂家货态"
                value={draft.supplierStatus}
                disabled={disabled}
                onChange={(event) => update('supplierStatus', event.target.value)}
                className={inputClass()}
              >
                {supplierStatuses.map((value) => <option key={value} value={value}>{supplierStatusLabels[value]}</option>)}
                {!supplierStatuses.includes(draft.supplierStatus as typeof supplierStatuses[number]) && (
                  <option value={draft.supplierStatus}>{draft.supplierStatus}</option>
                )}
              </select>
            </label>
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>厂家数量</span>
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                aria-label="厂家数量"
                placeholder="留空表示不限量"
                value={draft.supplierQuantity}
                disabled={disabled}
                onChange={(event) => update('supplierQuantity', event.target.value)}
                className={inputClass(Boolean(fieldError))}
              />
              <span className={`block text-xs ${uiSurfaces.textSecondary}`}>厂家数量是同步快照，不会直接锁定厂家库存。</span>
            </label>
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>厂家货期</span>
              <input
                type="text"
                aria-label="厂家货期"
                placeholder="例如 3 天"
                maxLength={200}
                value={draft.supplierLeadTime}
                disabled={disabled}
                onChange={(event) => update('supplierLeadTime', event.target.value)}
                className={inputClass()}
              />
            </label>
            <label className={`flex min-h-11 items-center gap-3 text-sm ${uiSurfaces.titleText}`}>
              <input
                type="checkbox"
                aria-label="锁定厂家货态"
                checked={draft.supplierStatusLocked}
                disabled={disabled}
                onChange={(event) => update('supplierStatusLocked', event.target.checked)}
                className={`size-5 accent-[var(--brand-color-primary)] ${uiSurfaces.focusRing}`}
              />
              <span>锁定厂家货态，后续同步将跳过此条</span>
            </label>
            <label className="block space-y-1.5">
              <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>操作原因</span>
              <textarea
                rows={3}
                aria-label="操作原因"
                placeholder="记录本次人工调整的原因（可选）"
                value={draft.reason}
                disabled={disabled}
                onChange={(event) => update('reason', event.target.value)}
                className={`block w-full resize-y px-3 py-2 ${uiSurfaces.input}`}
              />
            </label>
          </div>
        )}
      </AdminDrawer>
      {mfaDialog}
    </>
  );
}
