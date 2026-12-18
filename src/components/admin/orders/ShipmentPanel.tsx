'use client';

import { useMemo, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { adminErrorMessage } from '@/components/admin/workbench/admin-error-messages';
import { useAdminMfaAction } from '@/components/admin/workbench';
import { workbenchControl, workbenchCompactControl } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import SfTrackingInlineBlock from '@/components/admin/fulfillment/SfTrackingInlineBlock';
import {
  CARRIER_OPTIONS,
  detectCarrierCode,
  getCarrierMetadata,
  guessCarrierFromWaybill,
  isCarrierApiIntegrated,
  isCarrierRequiresPhoneLast4,
} from '@/lib/logistics/carrier-registry';
import type { AdminTrackingDiagnosticView } from '@/lib/logistics/types';

export type ShipmentSuggestedBatch = {
  batchId: string;
  batchNumber?: string | null;
  expiryDate?: string | null;
  quantity: number;
};

export type ShipmentHistoryItem = {
  orderItemId?: string;
  quantity?: number;
  catalogNumber?: string | null;
  spec?: string | null;
  batchId?: string | null;
  batchNumber?: string | null;
  batchAllocations?: string | Array<{ batchId?: string; batchNumber?: string | null; quantity?: number }> | null;
};

export type ShipmentHistory = {
  id: string;
  method: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  pickupPoint?: string | null;
  shippedAt?: string | null;
  items?: ShipmentHistoryItem[];
  tracking?: AdminTrackingDiagnosticView | null;
};

export type ShipmentPanelOrderItem = {
  id?: string;
  name?: string;
  catalogNumber?: string | null;
  spec?: string | null;
  quantity?: number;
  shippedQty?: number;
  inventoryAccountId?: string;
  supplierBackorderQty?: number;
  suggestedBatchAllocations?: ShipmentSuggestedBatch[];
};

export type ShipmentPanelOrder = {
  id: string;
  status: string;
  shipments?: ShipmentHistory[];
};

type AllocationMode = 'fefo' | 'single' | 'custom';

type AllocationDraft = {
  batchId: string;
  quantity: number;
};

type ShipmentDraft = {
  batchSignature: string;
  needsBatchReview: boolean;
  quantity: number;
  mode: AllocationMode;
  singleBatchId: string;
  allocations: AllocationDraft[];
  manualBatchId: string;
  manualBatchQuantity: number;
};

type ShipmentLine = {
  orderItemId: string;
  quantity: number;
  batchId?: string;
  batchAllocations?: AllocationDraft[];
};

export type ShipmentPanelProps = {
  order: ShipmentPanelOrder;
  orderItems: ShipmentPanelOrderItem[];
  fetchData: () => Promise<boolean | void>;
  canWriteOrders: boolean;
};

type ItemIdentitySource = {
  name?: string | null;
  catalogNumber?: string | null;
  spec?: string | null;
};

function nonEmptyText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function itemDetails(item: ItemIdentitySource): string {
  return [item.catalogNumber, item.spec].map(nonEmptyText).filter(Boolean).join(' · ');
}

function itemLabel(item: ItemIdentitySource, fallback = '商品'): string {
  const name = nonEmptyText(item.name) || fallback;
  const details = itemDetails(item);
  return details ? `${name} · ${details}` : name;
}

function historyItemLabel(item: ShipmentPanelOrderItem | undefined, historyItem: ShipmentHistoryItem): string {
  return itemLabel({
    name: item?.name,
    catalogNumber: item?.catalogNumber ?? historyItem.catalogNumber,
    spec: item?.spec ?? historyItem.spec,
  });
}

function positiveInteger(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

function remainingQuantity(item: ShipmentPanelOrderItem): number {
  const requested = positiveInteger(item.quantity) || 1;
  return Math.max(0, requested - positiveInteger(item.shippedQty));
}

function ownShipmentQuantity(item: ShipmentPanelOrderItem, quantity: number): number {
  const remainingOwn = Math.max(0, remainingQuantity(item) - positiveInteger(item.supplierBackorderQty));
  return Math.min(quantity, remainingOwn);
}

function batchSuggestions(item: ShipmentPanelOrderItem): ShipmentSuggestedBatch[] {
  return (item.suggestedBatchAllocations ?? []).filter((batch) => (
    typeof batch?.batchId === 'string' && batch.batchId.length > 0 && positiveInteger(batch.quantity) > 0
  ));
}

function batchSignature(item: ShipmentPanelOrderItem, suggestions: ShipmentSuggestedBatch[]) {
  return JSON.stringify([
    item.inventoryAccountId, remainingQuantity(item), item.supplierBackorderQty,
    suggestions.map(({ batchId, batchNumber, expiryDate, quantity }) => [batchId, batchNumber, expiryDate, quantity]),
  ]);
}

function clipSuggestions(suggestions: ShipmentSuggestedBatch[], quantity: number): AllocationDraft[] {
  let left = Math.max(0, quantity);
  const result: AllocationDraft[] = [];
  for (const suggestion of suggestions) {
    if (!left) break;
    const take = Math.min(left, positiveInteger(suggestion.quantity));
    if (take > 0) result.push({ batchId: suggestion.batchId, quantity: take });
    left -= take;
  }
  return result;
}

function allocationTotal(allocations: Array<{ quantity?: number }>): number {
  return allocations.reduce((total, allocation) => total + positiveInteger(allocation.quantity), 0);
}

function draftBatchQuantity(item: ShipmentPanelOrderItem, draft: ShipmentDraft): number {
  if (draft.mode === 'single') return draft.singleBatchId.trim() ? draft.quantity : 0;
  if (draft.mode === 'custom') {
    const manual = draft.manualBatchId.trim() ? positiveInteger(draft.manualBatchQuantity) : 0;
    return allocationTotal(draft.allocations) + manual;
  }
  return allocationTotal(clipSuggestions(batchSuggestions(item), ownShipmentQuantity(item, draft.quantity)));
}

function draftFor(item: ShipmentPanelOrderItem, previous?: ShipmentDraft): ShipmentDraft {
  const suggestions = batchSuggestions(item);
  const signature = batchSignature(item, suggestions);
  if (previous?.batchSignature === signature) return previous;
  if (previous) {
    // Revalidate every selection, including inputs hidden by a mode switch.
    const limits = new Map(suggestions.map(batch => [batch.batchId, batch.quantity]));
    const keepManual = limits.has(previous.manualBatchId.trim());
    return {
      ...previous,
      batchSignature: signature,
      needsBatchReview: previous.quantity > 0,
      quantity: Math.min(previous.quantity, remainingQuantity(item)),
      singleBatchId: limits.has(previous.singleBatchId.trim()) ? previous.singleBatchId : '',
      manualBatchId: keepManual ? previous.manualBatchId : '',
      manualBatchQuantity: keepManual ? previous.manualBatchQuantity : 0,
      allocations: previous.allocations.flatMap(({ batchId, quantity }) => {
        const limit = limits.get(batchId);
        return limit ? [{ batchId, quantity: Math.min(quantity, limit) }] : [];
      }),
    };
  }
  return {
    batchSignature: signature,
    needsBatchReview: false,
    quantity: 0,
    mode: 'fefo',
    singleBatchId: suggestions[0]?.batchId ?? '',
    allocations: [],
    manualBatchId: '',
    manualBatchQuantity: 0,
  };
}

function expiryLabel(value: string | null | undefined): string {
  if (!value) return '无有效期';
  const date = value.slice(0, 10);
  return date || '无有效期';
}

function parseBatchAllocations(value: ShipmentHistoryItem['batchAllocations']): Array<{ batchId?: string; batchNumber?: string | null; quantity?: number }> {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function historyBatchNumbers(item: ShipmentHistoryItem): string[] {
  const names = new Set<string>();
  if (item.batchNumber) names.add(item.batchNumber);
  for (const allocation of parseBatchAllocations(item.batchAllocations)) {
    if (allocation?.batchNumber) names.add(allocation.batchNumber);
  }
  return [...names];
}

function shipmentMethodLabel(method: string): string {
  return ({
    logistics: '物流',
    self_pickup: '自提',
    dedicated_delivery: '专送',
  } as Record<string, string>)[method] || method || '发货';
}

function buildLine(item: ShipmentPanelOrderItem, draft: ShipmentDraft): ShipmentLine | null {
  if (!item.id || draft.quantity <= 0) return null;
  const line: ShipmentLine = { orderItemId: item.id, quantity: draft.quantity };
  if (draft.mode === 'single' && draft.singleBatchId.trim()) {
    line.batchId = draft.singleBatchId.trim();
  } else if (draft.mode === 'custom') {
    const allocations = draft.allocations.filter((allocation) => positiveInteger(allocation.quantity) > 0);
    if (draft.manualBatchId.trim() && draft.manualBatchQuantity > 0) {
      allocations.push({ batchId: draft.manualBatchId.trim(), quantity: draft.manualBatchQuantity });
    }
    if (allocations.length) line.batchAllocations = allocations;
  } else {
    const suggestions = clipSuggestions(batchSuggestions(item), ownShipmentQuantity(item, draft.quantity));
    if (suggestions.length) line.batchAllocations = suggestions;
  }
  return line;
}

function validationMessage(item: ShipmentPanelOrderItem, draft: ShipmentDraft): string | null {
  const name = itemLabel(item);
  const remaining = remainingQuantity(item);
  if (!Number.isInteger(draft.quantity) || draft.quantity <= 0) return `${name}的发货数量必须为正整数。`;
  if (draft.quantity > remaining) return `${name}的发货数量超过待发货数量（${remaining}）。`;

  if (draft.mode === 'fefo' && batchSuggestions(item).length === 0) return null;
  const ownRequired = ownShipmentQuantity(item, draft.quantity);
  if (draft.mode === 'single' && !draft.singleBatchId.trim()) return `${name}请选择一个批次。`;

  if (draft.mode === 'custom') {
    if (draft.manualBatchQuantity > 0 && !draft.manualBatchId.trim()) return `${name}请填写新增批次 ID。`;
    if (draft.manualBatchQuantity > 0 && !Number.isInteger(draft.manualBatchQuantity)) return `${name}的新增批次数量必须为正整数。`;
    if (draft.allocations.some((allocation) => !Number.isInteger(allocation.quantity) || allocation.quantity < 0)) {
      return `${name}的批次分配数量必须为正整数。`;
    }
    if (draft.manualBatchQuantity > 0 && draft.allocations.some((allocation) => (
      allocation.batchId === draft.manualBatchId.trim() && allocation.quantity > 0
    ))) return `${name}的批次 ID 重复，请在同一批次中合并数量。`;
  }
  const allocated = draftBatchQuantity(item, draft);
  if (allocated > draft.quantity) return `${name}的批次分配不能超过发货数量。`;
  if (allocated < ownRequired) {
    return `${name}的批次分配合计为 ${allocated}，还需覆盖自有库存发货 ${ownRequired}。`;
  }
  return null;
}

function SupplierBackorderBadge({ item }: { item: ShipmentPanelOrderItem }) {
  const quantity = positiveInteger(item.supplierBackorderQty);
  if (!quantity) return null;
  return <span aria-label={`${itemLabel(item)} 厂家待采 ${quantity} 件`} className={`${uiSurfaces.badgeWarning} shrink-0 whitespace-nowrap`}>厂家待采 {quantity} 件</span>;
}

function FefoSuggestions({ suggestions, prefill }: { suggestions: ShipmentSuggestedBatch[]; prefill?: AllocationDraft[] }) {
  if (suggestions.length === 0) return null;
  return (
    <div className={`rounded-md px-2 py-1.5 text-xs ${uiSurfaces.statusInfo}`}>
      <p className="font-medium">FEFO 建议批次</p>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
        {suggestions.map((suggestion) => (
          <li key={suggestion.batchId}>批次 {suggestion.batchNumber || suggestion.batchId} · {expiryLabel(suggestion.expiryDate)} · 建议 {suggestion.quantity} 件</li>
        ))}
      </ul>
      {!!prefill?.length && (
        <p className="mt-1 font-medium">
          已预填 {prefill.map(({ batchId, quantity }) => `${suggestions.find((candidate) => candidate.batchId === batchId)?.batchNumber || batchId} × ${quantity}`).join('、')}
        </p>
      )}
    </div>
  );
}

function syncDrafts(
  drafts: Record<string, ShipmentDraft>,
  shippableItems: ShipmentPanelOrderItem[],
): Record<string, ShipmentDraft> {
  const next: Record<string, ShipmentDraft> = {};
  let changed = Object.keys(drafts).length !== shippableItems.length;
  for (const item of shippableItems) {
    const id = item.id!;
    next[id] = draftFor(item, drafts[id]);
    if (next[id] !== drafts[id]) changed = true;
  }
  return changed ? next : drafts;
}

function ShipmentPanelInner({ order, orderItems, fetchData, canWriteOrders }: ShipmentPanelProps) {
  const { show } = useToast();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const batchRefreshNotice = '库存批次信息已更新，请重新确认批次分配后再提交。';
  const [carrier, setCarrier] = useState('');
  const [carrierTouched, setCarrierTouched] = useState(false);
  const [trackingNumber, setTrackingNumber] = useState('');
  const [checkPhoneLast4, setCheckPhoneLast4] = useState('');
  const [packageLabel, setPackageLabel] = useState('');
  const [drafts, setDrafts] = useState<Record<string, ShipmentDraft>>({});
  const [prevOrderItems, setPrevOrderItems] = useState(orderItems);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [refreshRequired, setRefreshRequired] = useState(false);
  const submissionKeyRef = useRef<string | null>(null);
  const canShip = canWriteOrders && ['confirmed', 'partially_shipped'].includes(order.status);

  const shippableItems = useMemo(() => orderItems.filter((item) => item.id && remainingQuantity(item) > 0), [orderItems]);

  // Derive the visible and submittable drafts from the same current snapshot.
  // Persist pruned drafts so a later refresh cannot resurrect a removed batch.
  if (prevOrderItems !== orderItems) {
    setPrevOrderItems(orderItems);
    const pruned = syncDrafts(drafts, shippableItems);
    if (pruned !== drafts) setDrafts(pruned);
  }
  const currentDrafts = useMemo(() => syncDrafts(drafts, shippableItems), [drafts, shippableItems]);

  const getDraft = (item: ShipmentPanelOrderItem) => currentDrafts[item.id!];
  const batchRefreshRequired = Object.values(currentDrafts).some(draft => draft.quantity > 0 && draft.needsBatchReview);

  const updateDraft = (item: ShipmentPanelOrderItem, update: (draft: ShipmentDraft) => ShipmentDraft, reconfirm = false) => {
    if (!item.id) return;
    const next = update(getDraft(item));
    if (reconfirm) next.needsBatchReview = false;
    setDrafts({ ...currentDrafts, [item.id]: next });
    setFormError('');
  };

  const confirmBatches = () => {
    setDrafts(Object.fromEntries(Object.entries(currentDrafts).map(([id, draft]) => [id, { ...draft, needsBatchReview: false }])));
  };

  const validate = (): { lines: ShipmentLine[]; message?: string } => {
    if (batchRefreshRequired) return { lines: [], message: batchRefreshNotice };
    if (!carrier.trim()) return { lines: [], message: '请填写物流公司。' };
    if (!trackingNumber.trim()) return { lines: [], message: '请填写运单号。' };
    if (!shippableItems.length) return { lines: [], message: '当前没有待发货商品。' };

    const lines: ShipmentLine[] = [];
    for (const item of shippableItems) {
      const draft = getDraft(item);
      if (draft.quantity <= 0) continue;
      const error = validationMessage(item, draft);
      if (error) return { lines: [], message: error };
      const line = buildLine(item, draft);
      if (line) lines.push(line);
    }
    if (!lines.length) return { lines: [], message: '请至少填写一项发货数量。' };
    return { lines };
  };

  async function refreshOrder() {
    const refreshed = await fetchData().catch(() => false);
    setRefreshRequired(refreshed === false);
    const message = refreshed === false ? '发货单已创建，订单刷新失败。请先刷新订单。' : '';
    setFormError(message);
    if (message) show(message, 'error');
  }

  const submit = async () => {
    if (submitting || refreshRequired || batchRefreshRequired || !canShip) return;
    setFormError('');
    const checked = validate();
    if (checked.message) {
      setFormError(checked.message);
      show(checked.message, 'error');
      return;
    }
    setSubmitting(true);
    try {
      const submissionKey = submissionKeyRef.current ?? (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `shipment-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      submissionKeyRef.current = submissionKey;
      const trimmedPhoneLast4 = checkPhoneLast4.trim();
      const trimmedPackageLabel = packageLabel.trim();
      const result = await runWithMfa(async (stepUpToken) => {
        const response = await fetch(`/api/admin/orders/${encodeURIComponent(order.id)}/shipments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: 'logistics',
            carrier: carrier.trim(),
            trackingNumber: trackingNumber.trim(),
            ...(trimmedPhoneLast4 ? { checkPhoneLast4: trimmedPhoneLast4 } : {}),
            ...(trimmedPackageLabel ? { packageLabel: trimmedPackageLabel } : {}),
            items: checked.lines,
            idempotencyKey: submissionKey,
            ...(stepUpToken ? { stepUpToken } : {}),
          }),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown };
        return { status: response.status, error: data.error };
      });
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setFormError(result.message);
        show(result.message, 'error');
        return;
      }
      if (result.response.status >= 400) {
        const message = adminErrorMessage(result.response.error, { status: result.response.status, fallback: '发货失败，请稍后重试。' });
        setFormError(message);
        show(message, 'error');
        return;
      }
      submissionKeyRef.current = null;
      setCarrier('');
      setCarrierTouched(false);
      setTrackingNumber('');
      setCheckPhoneLast4('');
      setPackageLabel('');
      setDrafts({});
      show('发货单已创建。', 'success');
      await refreshOrder();
    } catch (error) {
      const message = adminErrorMessage(error instanceof Error ? error.message : undefined, { fallback: '发货失败，请稍后重试。' });
      setFormError(message);
      show(message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const totalShipmentQuantity = shippableItems.reduce((total, item) => total + getDraft(item).quantity, 0);
  const totalBatchQuantity = shippableItems.reduce((total, item) => total + draftBatchQuantity(item, getDraft(item)), 0);
  const readOnlyFulfillment = canShip ? [] : orderItems.filter((item) => (
    item.inventoryAccountId || positiveInteger(item.supplierBackorderQty) || batchSuggestions(item).length
  ));

  function copyTracking(value: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(value).then(() => show('已复制运单号', 'success')).catch(() => {});
    }
  }

  return (
    <section aria-label="发货记录" className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
      <div className="flex items-center justify-between gap-2">
        <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>发货记录</p>
        {order.shipments?.length ? <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>共 {order.shipments.length} 单</span> : null}
      </div>
      {order.shipments?.length ? order.shipments.map((shipment) => (
        <div key={shipment.id} className={`space-y-1 rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] px-3 py-2 text-sm tabular-nums ${uiSurfaces.toolbar} ${uiSurfaces.text}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span>
              {shipmentMethodLabel(shipment.method)} · {shipment.carrier || '物流'} · {shipment.trackingNumber || '-'}
            </span>
            {shipment.trackingNumber && (
              <button
                type="button"
                onClick={() => copyTracking(shipment.trackingNumber!)}
                aria-label={`复制运单号 ${shipment.trackingNumber}`}
                className={`rounded p-0.5 hover:bg-[var(--surface-hover)] ${uiSurfaces.textSecondary}`}
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
            {shipment.shippedAt && <span className={`ml-auto text-xs ${uiSurfaces.textSecondary}`}>{new Date(shipment.shippedAt).toLocaleString('zh-CN')}</span>}
          </div>
          {shipment.pickupPoint && <div className={`text-xs ${uiSurfaces.textSecondary}`}>自提点：{shipment.pickupPoint}</div>}
          {shipment.items?.map((historyItem, index) => {
            const item = orderItems.find((candidate) => candidate.id === historyItem.orderItemId);
            const batches = historyBatchNumbers(historyItem);
            return (
              <div key={`${shipment.id}-${historyItem.orderItemId || index}`} className={`text-xs ${uiSurfaces.textSecondary}`}>
                {historyItemLabel(item, historyItem)} × {historyItem.quantity ?? '-'}
                {batches.length ? <span className="ml-2">批次：{batches.join('、')}</span> : null}
              </div>
            );
          })}
          <SfTrackingInlineBlock
            carrier={shipment.carrier}
            trackingNumber={shipment.trackingNumber}
            tracking={shipment.tracking}
            patchUrl={`/api/admin/orders/${encodeURIComponent(order.id)}/shipments/${encodeURIComponent(shipment.id)}/tracking`}
            refreshUrl={`/api/admin/orders/${encodeURIComponent(order.id)}/shipments/${encodeURIComponent(shipment.id)}/tracking/refresh`}
            canWrite={canWriteOrders}
            onUpdated={async () => { await fetchData(); }}
          />
        </div>
      )) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂未发货</p>}

      {readOnlyFulfillment.map((item, index) => (
        <div key={item.id ?? index} className={`space-y-2 rounded-[var(--brand-border-radius)] p-3 ${uiSurfaces.panel}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className={`font-medium ${uiSurfaces.titleText}`}>{item.name || '未知产品'}</span>
              {itemDetails(item) && <p className={`text-xs ${uiSurfaces.textSecondary}`}>{itemDetails(item)}</p>}
            </div>
            <SupplierBackorderBadge item={item} />
          </div>
          {item.inventoryAccountId && (
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>自有现货待发 {ownShipmentQuantity(item, remainingQuantity(item))} 件</p>
          )}
          <FefoSuggestions suggestions={batchSuggestions(item)} />
        </div>
      ))}

      {canShip && (
        <fieldset disabled={submitting || mfaPending} className={`space-y-3 rounded-[var(--brand-border-radius-lg)] border border-[var(--border-subtle)] p-3 ${uiSurfaces.panel}`} aria-label="创建发货单">
          {formError && <p role="alert" className={uiSurfaces.statusError}>{formError}</p>}
          {refreshRequired && (
            <button type="button" className={`${uiSurfaces.button} ${workbenchCompactControl}`} onClick={async () => {
              setSubmitting(true);
              await refreshOrder();
              setSubmitting(false);
            }}>重试刷新订单</button>
          )}
          {batchRefreshRequired && (
            <div role="alert" className={`flex flex-wrap items-center justify-between gap-2 ${uiSurfaces.statusWarning}`}>
              <span>{batchRefreshNotice}</span>
              <button type="button" className={`${uiSurfaces.button} ${workbenchCompactControl}`} onClick={confirmBatches}>
                我已重新确认批次
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="shipment-carrier-input" className={`text-xs ${uiSurfaces.textSecondary}`}>
                  物流公司
                </label>
                <select
                  aria-label="选择常用物流"
                  value={
                    CARRIER_OPTIONS.find((opt) => opt.code !== 'OTHER' && opt.label === carrier.trim())?.code ??
                    (carrier.trim() ? 'OTHER' : '')
                  }
                  onChange={(event) => {
                    const code = event.target.value;
                    if (!code) {
                      setCarrier('');
                      setCarrierTouched(false);
                      return;
                    }
                    if (code === 'OTHER') {
                      setCarrier('');
                      setCarrierTouched(true);
                      return;
                    }
                    const meta = CARRIER_OPTIONS.find((opt) => opt.code === code);
                    if (meta) {
                      setCarrier(meta.label);
                      setCarrierTouched(true);
                    }
                  }}
                  className={`rounded-[var(--brand-border-radius)] px-2 py-0.5 text-xs ${uiSurfaces.inputCompact}`}
                >
                  <option value="">常用物流快捷选</option>
                  {CARRIER_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                id="shipment-carrier-input"
                aria-label="物流公司"
                value={carrier}
                onChange={(event) => {
                  const val = event.target.value;
                  setCarrier(val);
                  setCarrierTouched(val.trim().length > 0);
                }}
                placeholder="物流公司"
                className={`w-full px-3 py-1.5 text-sm ${uiSurfaces.input} ${workbenchCompactControl}`}
              />
            </div>
            <label className={`text-xs ${uiSurfaces.textSecondary}`}>
              <span className="mb-1.5 block">运单号</span>
              <input
                aria-label="运单号"
                value={trackingNumber}
                onChange={(event) => {
                  const val = event.target.value;
                  setTrackingNumber(val);
                  if (!carrierTouched) {
                    const guessed = guessCarrierFromWaybill(val);
                    if (guessed) {
                      setCarrier(getCarrierMetadata(guessed).label);
                    }
                  }
                }}
                placeholder="运单号"
                className={`w-full px-3 py-1.5 text-sm font-mono ${uiSurfaces.input} ${workbenchCompactControl}`}
              />
            </label>
          </div>
          {(isCarrierApiIntegrated(carrier, trackingNumber) ||
            isCarrierRequiresPhoneLast4(detectCarrierCode(carrier, trackingNumber))) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {isCarrierRequiresPhoneLast4(detectCarrierCode(carrier, trackingNumber)) && (
                <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                  <span className="mb-1 block">
                    {getCarrierMetadata(detectCarrierCode(carrier, trackingNumber)).label}校验尾号（可选，默认取收货人后4位）
                  </span>
                  <input
                    aria-label="校验尾号"
                    value={checkPhoneLast4}
                    maxLength={4}
                    onChange={(event) => setCheckPhoneLast4(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4位数字"
                    className={`w-full px-3 py-1.5 text-sm font-mono ${uiSurfaces.input} ${workbenchCompactControl}`}
                  />
                </label>
              )}
              <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                <span className="mb-1 block">包裹标签（可选）</span>
                <input
                  aria-label="包裹标签"
                  value={packageLabel}
                  maxLength={40}
                  onChange={(event) => setPackageLabel(event.target.value)}
                  placeholder="如 常温箱 / 干冰低温箱"
                  className={`w-full px-3 py-1.5 text-sm ${uiSurfaces.input} ${workbenchCompactControl}`}
                />
              </label>
            </div>
          )}
          <div className="space-y-3">
            {shippableItems.map((item) => {
              const draft = getDraft(item);
              const suggestions = batchSuggestions(item);
              const remaining = remainingQuantity(item);
              const ownRequired = ownShipmentQuantity(item, draft.quantity);
              const allocated = draftBatchQuantity(item, draft);
              const hasBatchContext = suggestions.length > 0 || Boolean(item.inventoryAccountId);
              const automaticWithoutLots = draft.mode === 'fefo' && suggestions.length === 0;
              const invalidAllocation = allocated > draft.quantity || (!automaticWithoutLots && allocated < ownRequired);
              const directQuantity = Math.max(0, draft.quantity - Math.max(allocated, ownRequired));
              return (
                <div key={item.id} className={`space-y-2 rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] p-3 ${uiSurfaces.toolbar}`}>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className={`break-words text-sm font-medium ${uiSurfaces.titleText}`}>{item.name || '未知产品'}</p>
                      {itemDetails(item) && <p className={`break-words text-xs ${uiSurfaces.textSecondary}`}>{itemDetails(item)}</p>}
                      <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>待发货 {remaining}</p>
                    </div>
                    <SupplierBackorderBadge item={item} />
                  </div>
                  {suggestions.length ? (
                    <FefoSuggestions suggestions={suggestions} prefill={draft.mode === 'fefo' ? clipSuggestions(suggestions, ownRequired) : undefined} />
                  ) : (
                    <p className={`text-xs ${uiSurfaces.textSecondary}`}>暂无建议批次。默认按订单的库存预占发货。</p>
                  )}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                      <span className="mb-1 block">发货数量</span>
                      <input aria-label={`${itemLabel(item)} 发货数量`} type="number" min="0" max={remaining} value={draft.quantity}
                        onChange={(event) => updateDraft(item, (current) => ({ ...current, quantity: Math.min(remaining, Math.max(0, Number(event.target.value) || 0)) }))}
                        className={`w-full px-2.5 py-1.5 text-sm tabular-nums ${uiSurfaces.input}`} />
                    </label>
                    {hasBatchContext && <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                      <span className="mb-1 block">批次策略</span>
                      <select aria-label={`${itemLabel(item)} 批次策略`} value={draft.mode}
                        onChange={(event) => updateDraft(item, (current) => {
                          const mode = event.target.value as AllocationMode;
                          return {
                            ...current,
                            mode,
                            singleBatchId: current.singleBatchId || suggestions[0]?.batchId || '',
                            allocations: mode === 'custom' && !current.allocations.length
                              ? clipSuggestions(suggestions, ownShipmentQuantity(item, current.quantity)) : current.allocations,
                          };
                        }, true)}
                        className={`w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}>
                        <option value="fefo">默认 FEFO</option>
                        <option value="single">指定单一批次</option>
                        <option value="custom">自定义批次分配</option>
                      </select>
                    </label>}
                  </div>
                  {draft.mode === 'single' && (
                    <div className="space-y-2">
                      {suggestions.length > 0 && (
                        <label className={`block text-xs ${uiSurfaces.textSecondary}`}>
                          <span className="mb-1 block">单一批次建议</span>
                          <select aria-label={`${itemLabel(item)} 单一批次`} value={suggestions.some((suggestion) => suggestion.batchId === draft.singleBatchId) ? draft.singleBatchId : ''}
                            onChange={(event) => updateDraft(item, (current) => ({ ...current, singleBatchId: event.target.value }), true)}
                            className={`w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}>
                            <option value="">请选择批次</option>
                            {suggestions.map((suggestion) => <option key={suggestion.batchId} value={suggestion.batchId}>{suggestion.batchNumber || suggestion.batchId} · {suggestion.quantity}</option>)}
                          </select>
                        </label>
                      )}
                      <label className={`block text-xs ${uiSurfaces.textSecondary}`}>
                        <span className="mb-1 block">单一批次 ID（可手动填写）</span>
                        <input aria-label={`${itemLabel(item)} 单一批次 ID`} value={draft.singleBatchId}
                          onChange={(event) => updateDraft(item, (current) => ({ ...current, singleBatchId: event.target.value }), true)}
                          placeholder="输入实际发出的批次 ID" className={`w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`} />
                      </label>
                    </div>
                  )}
                  {draft.mode === 'custom' && suggestions.length > 0 && (
                    <div className="space-y-1.5">
                      {suggestions.map((suggestion) => {
                        const allocation = draft.allocations.find((candidate) => candidate.batchId === suggestion.batchId);
                        const value = allocation?.quantity ?? 0;
                        return (
                          <label key={suggestion.batchId} className={`grid grid-cols-[minmax(0,1fr)_88px] items-center gap-2 text-xs ${uiSurfaces.textSecondary}`}>
                            <span>批次 {suggestion.batchNumber || suggestion.batchId} · {expiryLabel(suggestion.expiryDate)}（建议 {suggestion.quantity} 件）</span>
                            <input aria-label={`${itemDetails(item) ? `${itemLabel(item)} ` : ''}批次 ${suggestion.batchNumber || suggestion.batchId} 分配数量`} type="number" min="0" max={draft.quantity} value={value}
                              onChange={(event) => updateDraft(item, (current) => {
                                const quantity = Math.max(0, Number(event.target.value) || 0);
                                const allocations = current.allocations.some((candidate) => candidate.batchId === suggestion.batchId)
                                  ? current.allocations.map((candidate) => candidate.batchId === suggestion.batchId ? { ...candidate, quantity } : candidate)
                                  : [...current.allocations, { batchId: suggestion.batchId, quantity }];
                                return { ...current, allocations };
                              }, true)}
                              className={`px-2 py-1 text-sm tabular-nums ${uiSurfaces.input}`} />
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {draft.mode === 'custom' && (
                    <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_88px]">
                      <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                        <span className="mb-1 block">新增批次 ID（可选）</span>
                        <input aria-label={`${itemLabel(item)} 自定义批次 ID`} value={draft.manualBatchId}
                          onChange={(event) => updateDraft(item, (current) => ({ ...current, manualBatchId: event.target.value }), true)}
                          placeholder="输入实际发出的批次 ID" className={`w-full px-2 py-1 text-sm ${uiSurfaces.input}`} />
                      </label>
                      <label className={`text-xs ${uiSurfaces.textSecondary}`}>
                        <span className="mb-1 block">新增批次数量</span>
                        <input aria-label={`${itemLabel(item)} 自定义批次数量`} type="number" min="0" value={draft.manualBatchQuantity}
                          onChange={(event) => updateDraft(item, (current) => ({ ...current, manualBatchQuantity: Math.max(0, Number(event.target.value) || 0) }), true)}
                          className={`w-full px-2 py-1 text-sm tabular-nums ${uiSurfaces.input}`} />
                      </label>
                    </div>
                  )}
                  <p className={`text-xs tabular-nums ${invalidAllocation ? 'text-[var(--brand-color-warning-text)]' : uiSurfaces.textSecondary}`}>
                    批次分配合计 {allocated} / 发货 {draft.quantity}
                    {invalidAllocation && allocated < ownRequired && ` · 需覆盖自有现货 ${ownRequired} 件`}
                    {!invalidAllocation && directQuantity > 0 && ` · 厂家直发 ${directQuantity} 件`}
                  </p>
                </div>
              );
            })}
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
            <span>本单发货 {totalShipmentQuantity} 件 · 批次分配 {totalBatchQuantity} 件</span>
            <span>默认按 FEFO 建议填写，可切换单一批次或自定义分配</span>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={submitting || mfaPending || refreshRequired || batchRefreshRequired || !carrier.trim() || !trackingNumber.trim()}
            className={`w-full text-sm font-medium disabled:opacity-50 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
          >
            {submitting ? '提交中' : '创建发货单'}
          </button>
        </fieldset>
      )}
      {mfaDialog}
    </section>
  );
}

export function ShipmentPanel(props: ShipmentPanelProps) {
  return <ShipmentPanelInner key={props.order.id} {...props} />;
}

export default ShipmentPanel;
