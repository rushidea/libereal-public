'use client';

import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminPagination,
  adminErrorMessage,
  useAdminMfaAction,
} from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

type InventoryBatch = {
  id: string;
  batchNumber: string;
  receiptType?: string | null;
  supplierRef?: string | null;
  expiryDate?: string | null;
  expiryStatus?: string;
  quantity: number;
  availableQuantity?: number;
  reservedQuantity: number;
  status: string;
  receivedAt?: string;
};

type InventoryTransaction = {
  id: string;
  type: string;
  receiptType?: string | null;
  quantity: number;
  reason: string;
  actorId?: string | null;
  orderId?: string | null;
  batchNumber?: string | null;
  actualBefore: number;
  actualAfter: number;
  availableBefore: number;
  availableAfter: number;
  reservedBefore: number;
  reservedAfter: number;
  inboundBefore: number;
  inboundAfter: number;
  shippedBefore: number;
  shippedAfter: number;
  createdAt: string;
};

type InventoryAccount = {
  id: string;
  productId: string;
  variantId?: string | null;
  actualQuantity: number;
  availableQuantity: number;
  reservedQuantity: number;
  shippedQuantity: number;
  inboundQuantity: number;
  product?: { catalogNumber?: string; name?: string; brand?: string } | null;
  variant?: { catalogNumber?: string; spec?: string } | null;
  batches: InventoryBatch[];
  transactions?: InventoryTransaction[];
  transactionTotal?: number;
};

type LedgerResponse = {
  page?: number;
  pageSize?: number;
  total?: number;
  transactions?: InventoryTransaction[];
};

type BatchAction = 'outbound' | 'loss' | 'stocktake' | 'quarantine' | 'expiry';
type BatchDraft = { quantity: string; expiryDate: string };
type PendingBatchAction = { batch: InventoryBatch; action: BatchAction };
type WriteResponse = { status: number; error?: unknown; data?: Record<string, unknown> | null };

const receiptLabels: Record<string, string> = { purchase: '采购入库', return: '退货入库', surplus: '盘盈入库' };
const batchStatusLabels: Record<string, string> = { active: '在用', quarantined: '已隔离', depleted: '已耗尽' };
const expiryLabels: Record<string, string> = { undated: '无有效期', valid: '有效', expiring_soon: '即将到期', expired: '已过期' };
const transactionLabels: Record<string, string> = {
  receipt: '入库', outbound: '出库', loss: '报损', stocktake: '盘点', quarantine: '隔离', expiry: '效期调整',
  adjustment: '库存调整', inbound_adjustment: '在途调整', reserve: '预占', reservation: '预占', release: '释放预占', ship: '发货', shipment: '发货',
};
const batchActionLabels: Record<BatchAction, string> = {
  outbound: '出库', loss: '报损', stocktake: '盘点', quarantine: '隔离', expiry: '修改效期',
};

const inputClass = `${uiSurfaces.input} w-full`;
const buttonClass = `${uiSurfaces.button} min-h-11`;
const primaryButtonClass = `${uiSurfaces.buttonPrimary} min-h-11`;
const dangerButtonClass = `${uiSurfaces.buttonDanger} min-h-11`;

function quantity(value: number | null | undefined) {
  if (value == null || value < 0) return '未知';
  return value.toLocaleString('zh-CN');
}

function signedQuantity(value: number) {
  return value > 0 ? `+${value.toLocaleString('zh-CN')}` : value.toLocaleString('zh-CN');
}

function receiptLabel(row: InventoryTransaction) {
  if (row.type !== 'receipt') return null;
  const type = row.receiptType ?? /^批次入库 · (purchase|return|surplus)$/.exec(row.reason)?.[1];
  return type ? receiptLabels[type] ?? '入库' : '入库';
}

function formatDate(value: string | null | undefined, withTime = false) {
  if (!value) return '—';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat('zh-CN', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' }).format(date);
}

function errorText(error: unknown, status: number, fallback: string) {
  return adminErrorMessage(error, { status, fallback });
}

async function parseResponse(response: Response): Promise<WriteResponse> {
  const data = await response.json().catch(() => null) as Record<string, unknown> | null;
  return { status: response.status, error: data?.error, data };
}

function emptyDraft(batch?: InventoryBatch): BatchDraft {
  return { quantity: '', expiryDate: batch?.expiryDate ? batch.expiryDate.slice(0, 10) : '' };
}

function accountTitle(account: InventoryAccount | null) { return account?.product?.name || '库存账户'; }
function accountSubtitle(account: InventoryAccount | null) {
  if (!account) return '正在加载库存账户';
  return [account.variant?.catalogNumber || account.product?.catalogNumber || account.productId, account.product?.brand, account.variant?.spec].filter(Boolean).join(' · ');
}
function actionNeedsQuantity(action: BatchAction) { return action === 'outbound' || action === 'loss' || action === 'stocktake'; }
function actionDescription(action: BatchAction, batch: InventoryBatch) {
  if (action === 'outbound') return `将从批次 ${batch.batchNumber} 扣减指定数量。`;
  if (action === 'loss') return `将批次 ${batch.batchNumber} 标记为报损并扣减指定数量。`;
  if (action === 'stocktake') return `将批次 ${batch.batchNumber} 的实有数量改为盘点目标。`;
  if (action === 'quarantine') return `将批次 ${batch.batchNumber} ${batch.status === 'quarantined' ? '解除隔离' : '隔离'}。`;
  return `将更新批次 ${batch.batchNumber} 的有效期。`;
}
function inferredExpiryStatus(batch: InventoryBatch) {
  if (batch.expiryStatus) return batch.expiryStatus;
  if (!batch.expiryDate) return 'undated';
  const expiry = new Date(batch.expiryDate).getTime();
  if (!Number.isFinite(expiry) || expiry < Date.now()) return 'expired';
  return expiry <= Date.now() + 90 * 86400000 ? 'expiring_soon' : 'valid';
}

export type InventoryAccountDrawerProps = {
  accountId: string;
  canWrite: boolean;
  onClose: () => void;
  onChanged: () => void;
};

function InventoryAccountDrawerInner({ accountId, canWrite, onClose, onChanged }: InventoryAccountDrawerProps) {
  const [account, setAccount] = useState<InventoryAccount | null>(null);
  const [activeTab, setActiveTab] = useState('batches');
  const [refreshKey, setRefreshKey] = useState(0);
  const [detailResult, setDetailResult] = useState<{ key: string; status: 'ready' | 'error'; error: string } | null>(null);
  const detailKey = `${accountId}:${refreshKey}`;
  const detailStatus: 'loading' | 'ready' | 'error' = detailResult?.key === detailKey ? detailResult.status : 'loading';
  const detailError = detailResult?.key === detailKey ? detailResult.error : '';
  const [inlineError, setInlineError] = useState('');
  const [inlineNotice, setInlineNotice] = useState('');
  const [batchDrafts, setBatchDrafts] = useState<Record<string, BatchDraft>>({});
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [pendingBatchAction, setPendingBatchAction] = useState<PendingBatchAction>();
  const [adjustmentConfirm, setAdjustmentConfirm] = useState(false);
  const [adjustment, setAdjustment] = useState({ actualQuantity: '', inboundQuantity: '', reason: '' });
  const [mutationPending, setMutationPending] = useState(false);
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();

  const [ledger, setLedger] = useState<LedgerResponse>({ page: 1, pageSize: 20, total: 0, transactions: [] });
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(20);
  const [ledgerType, setLedgerType] = useState('');
  const [ledgerOrderId, setLedgerOrderId] = useState('');
  const [ledgerOrderDraft, setLedgerOrderDraft] = useState('');
  const [ledgerStatusResult, setLedgerStatusResult] = useState<{ key: string; status: 'ready' | 'error'; error: string } | null>(null);
  const ledgerKey = `${accountId}:${ledgerPage}:${ledgerPageSize}:${ledgerType}:${ledgerOrderId.trim()}:${refreshKey}`;
  const ledgerStatus: 'idle' | 'loading' | 'ready' | 'error' = activeTab !== 'ledger'
    ? 'idle'
    : ledgerStatusResult?.key === ledgerKey
      ? ledgerStatusResult.status
      : 'loading';
  const ledgerError = activeTab === 'ledger' && ledgerStatusResult?.key === ledgerKey ? ledgerStatusResult.error : '';
  const activeBatchIds = useMemo(() => new Set(account?.batches.map((batch) => batch.id) ?? []), [account]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void fetch(`/api/admin/inventory?accountId=${encodeURIComponent(accountId)}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null) as { account?: InventoryAccount; error?: unknown } | null;
        if (!active) return;
        if (!response.ok || !data?.account) {
          setDetailResult({ key: detailKey, status: 'error', error: errorText(data?.error, response.status, '库存账户加载失败，请重试。') });
          return;
        }
        const loadedAccount = data.account;
        setAccount(loadedAccount);
        setDetailResult({ key: detailKey, status: 'ready', error: '' });
        setBatchDrafts(Object.fromEntries(loadedAccount.batches.map((batch) => [batch.id, emptyDraft(batch)])));
        setSelectedBatchId(loadedAccount.batches[0]?.id ?? '');
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setDetailResult({ key: detailKey, status: 'error', error: '库存账户加载失败，请检查网络后重试。' });
        }
      });
    return () => { active = false; controller.abort(); };
  }, [accountId, detailKey]);

  useEffect(() => {
    if (activeTab !== 'ledger') return;
    const controller = new AbortController();
    let active = true;
    const params = new URLSearchParams({ accountId, page: String(ledgerPage), pageSize: String(ledgerPageSize) });
    if (ledgerType) params.set('type', ledgerType);
    if (ledgerOrderId.trim()) params.set('orderId', ledgerOrderId.trim());
    void fetch(`/api/admin/inventory/transactions?${params.toString()}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null) as LedgerResponse & { error?: unknown } | null;
        if (!active) return;
        if (!response.ok || !data) {
          const message = errorText(data?.error, response.status, '台账流水加载失败，请重试。');
          setLedgerStatusResult({ key: ledgerKey, status: 'error', error: message });
          return;
        }
        setLedgerStatusResult({ key: ledgerKey, status: 'ready', error: '' });
        setLedger({ page: data.page ?? ledgerPage, pageSize: data.pageSize ?? ledgerPageSize, total: data.total ?? 0, transactions: data.transactions ?? [] });
      })
      .catch(() => {
        if (active && !controller.signal.aborted) {
          setLedgerStatusResult({ key: ledgerKey, status: 'error', error: '台账流水加载失败，请检查网络后重试。' });
        }
      });
    return () => { active = false; controller.abort(); };
  }, [accountId, activeTab, ledgerKey, ledgerPage, ledgerPageSize, ledgerType, ledgerOrderId]);

  function resetAfterSuccess(message: string) {
    setPendingBatchAction(undefined); setAdjustmentConfirm(false); setInlineError(''); setInlineNotice(message);
    show(message, 'success'); setRefreshKey((value) => value + 1); onChanged();
  }

  async function runWrite(request: (stepUpToken?: string) => Promise<WriteResponse>, successMessage: string) {
    setMutationPending(true); setInlineError(''); setInlineNotice('');
    try {
      const result = await runWithMfa(request);
      if (result.kind === 'cancelled' || result.kind === 'busy') return false;
      if (result.kind === 'authenticator-required') { setInlineError(result.message); return false; }
      if (result.response.status >= 400) {
        const message = errorText(result.response.error, result.response.status, '库存操作失败，请重试。');
        setInlineError(message); show(message, 'error'); return false;
      }
      resetAfterSuccess(successMessage);
      return true;
    } catch {
      setInlineError('库存操作失败，请检查网络后重试。'); show('库存操作失败，请检查网络后重试。', 'error'); return false;
    } finally { setMutationPending(false); }
  }

  function updateBatchDraft(batchId: string, patch: Partial<BatchDraft>) {
    setBatchDrafts((previous) => ({ ...previous, [batchId]: { ...(previous[batchId] ?? emptyDraft()), ...patch } }));
  }

  function requestBatchAction(batch: InventoryBatch, action: BatchAction) {
    if (!canWrite || mutationPending || mfaPending || detailStatus !== 'ready') return;
    setSelectedBatchId(batch.id);
    const draft = batchDrafts[batch.id] ?? emptyDraft(batch);
    if (actionNeedsQuantity(action)) {
      if (!draft.quantity.trim()) {
        const message = action === 'stocktake' ? '请填写盘点目标数量。' : `请填写${batchActionLabels[action]}数量。`;
        setInlineError(message); show(message, 'error'); return;
      }
      const value = Number(draft.quantity); const minimum = action === 'stocktake' ? 0 : 1;
      if (!Number.isSafeInteger(value) || value < minimum) {
        const message = action === 'stocktake' ? '盘点目标须为不小于 0 的整数。' : `${batchActionLabels[action]}数量须为正整数。`;
        setInlineError(message); show(message, 'error'); return;
      }
    }
    if (action === 'expiry' && !draft.expiryDate && batch.expiryDate == null) {
      const message = '请选择有效期，或明确选择清除有效期。'; setInlineError(message); show(message, 'error'); return;
    }
    setInlineError(''); setPendingBatchAction({ batch, action });
  }

  async function confirmBatchAction(reason: string) {
    const pending = pendingBatchAction; if (!pending) return;
    const draft = batchDrafts[pending.batch.id] ?? emptyDraft(pending.batch);
    const body: Record<string, unknown> = { batchId: pending.batch.id, action: pending.action, reason };
    if (actionNeedsQuantity(pending.action)) body.quantity = Number(draft.quantity);
    if (pending.action === 'expiry') body.expiryDate = draft.expiryDate || null;
    if (pending.action === 'quarantine') body.quarantined = pending.batch.status !== 'quarantined';
    setPendingBatchAction(undefined);
    await runWrite(async (stepUpToken) => {
      const response = await fetch('/api/admin/inventory/batch', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      return parseResponse(response);
    }, `批次${batchActionLabels[pending.action]}已完成`);
  }

  function requestAdjustment() {
    if (!canWrite || !account || mutationPending || mfaPending || detailStatus !== 'ready') return;
    if (account.batches.length > 0 && adjustment.actualQuantity.trim()) {
      const message = '已有批次的账户请在批次明细中盘点，不能直接调整实际库存。'; setInlineError(message); show(message, 'error'); return;
    }
    if (!adjustment.actualQuantity.trim() && !adjustment.inboundQuantity.trim()) { setInlineError('请填写实际库存或采购在途。'); return; }
    if (!adjustment.reason.trim()) { setInlineError('请填写调整原因。'); return; }
    const actual = adjustment.actualQuantity.trim() ? Number(adjustment.actualQuantity) : undefined;
    const inbound = adjustment.inboundQuantity.trim() ? Number(adjustment.inboundQuantity) : undefined;
    if (actual !== undefined && (!Number.isSafeInteger(actual) || actual < 0)) { setInlineError('实际库存必须是不小于 0 的整数。'); return; }
    if (inbound !== undefined && (!Number.isSafeInteger(inbound) || inbound < 0)) { setInlineError('采购在途必须是不小于 0 的整数。'); return; }
    if (actual !== undefined && account.actualQuantity >= 0 && actual < account.actualQuantity) { setAdjustmentConfirm(true); return; }
    void submitAdjustment(adjustment.reason.trim());
  }

  async function submitAdjustment(reason: string) {
    if (!account) return;
    const body: Record<string, unknown> = { productId: account.productId, variantId: account.variantId ?? null, reason };
    if (adjustment.actualQuantity.trim()) body.actualQuantity = Number(adjustment.actualQuantity);
    if (adjustment.inboundQuantity.trim()) body.inboundQuantity = Number(adjustment.inboundQuantity);
    setAdjustmentConfirm(false);
    const saved = await runWrite(async (stepUpToken) => {
      const response = await fetch('/api/admin/inventory', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      return parseResponse(response);
    }, '库存调整已保存');
    if (saved) setAdjustment({ actualQuantity: '', inboundQuantity: '', reason: '' });
  }

  function requestClose() {
    if (mutationPending || mfaPending) { show('库存操作进行中，请等待完成。', 'info'); return; }
    onClose();
  }

  const batches = account?.batches ?? [];
  const tabs = [
    {
      id: 'batches', label: '批次明细', badge: batches.length,
      content: <BatchDetails visible={activeTab === 'batches'} account={account} batches={batches} canWrite={canWrite} busy={mutationPending || mfaPending} batchDrafts={batchDrafts} activeBatchIds={activeBatchIds} onDraftChange={updateBatchDraft} onAction={requestBatchAction} onRetry={() => setRefreshKey((value) => value + 1)} status={detailStatus} error={detailError} />,
    },
    {
      id: 'adjustments', label: '出入库·报损·盘点·隔离',
      content: <AdjustmentPanel account={account} canWrite={canWrite} batches={batches} selectedBatchId={selectedBatchId} batchDrafts={batchDrafts} onSelectedBatchChange={setSelectedBatchId} onDraftChange={updateBatchDraft} onAction={requestBatchAction} adjustment={adjustment} mutationPending={mutationPending || mfaPending} onChange={(patch) => setAdjustment((previous) => ({ ...previous, ...patch }))} onSubmit={requestAdjustment} />,
    },
    {
      id: 'ledger', label: '台账流水', badge: ledger.total,
      content: <LedgerPanel ledger={ledger} status={ledgerStatus} error={ledgerError} type={ledgerType} orderId={ledgerOrderDraft} onTypeChange={(value) => { setLedgerType(value); setLedgerPage(1); }} onOrderIdChange={setLedgerOrderDraft} onOrderIdSubmit={() => { setLedgerOrderId(ledgerOrderDraft.trim()); setLedgerPage(1); }} onRetry={() => setRefreshKey((value) => value + 1)} onPageChange={setLedgerPage} onPageSizeChange={(value) => { setLedgerPageSize(value); setLedgerPage(1); }} />,
    },
  ] as const;

  return (
    <>
      <AdminDrawer open width="xl" title={accountTitle(account)} subtitle={accountSubtitle(account)} activeTab={activeTab} onTabChange={setActiveTab} tabs={tabs} onClose={requestClose} headerExtra={!canWrite ? <span className={uiSurfaces.badgeInfo}>只读</span> : undefined}>
        {inlineError && <p role="alert" className={`rounded-lg border px-3 py-2 text-sm ${uiSurfaces.statusError}`}>{inlineError}</p>}
        {inlineNotice && <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${uiSurfaces.statusSuccess}`}>{inlineNotice}</p>}
      </AdminDrawer>
      <AdminConfirmDialog
        open={pendingBatchAction != null}
        title={pendingBatchAction ? `确认${batchActionLabels[pendingBatchAction.action]}` : '确认批次操作'}
        description={pendingBatchAction ? `${actionDescription(pendingBatchAction.action, pendingBatchAction.batch)}${pendingBatchAction.action === 'stocktake' ? ` 目标数量：${batchDrafts[pendingBatchAction.batch.id]?.quantity ?? ''}。` : ''}` : undefined}
        confirmLabel={pendingBatchAction ? `确认${batchActionLabels[pendingBatchAction.action]}` : '确认'}
        cancelLabel="取消" tone="danger" loading={mutationPending || mfaPending}
        reason={{ label: '操作原因', placeholder: '请填写本次库存操作的原因' }}
        onCancel={() => setPendingBatchAction(undefined)} onConfirm={(reason) => void confirmBatchAction(reason)}
      />
      <AdminConfirmDialog
        open={adjustmentConfirm} title="确认减少实际库存" description="此操作会减少未分批账户的实际库存，请确认盘点结果和原因。"
        confirmLabel="确认调整" cancelLabel="取消" tone="danger" loading={mutationPending || mfaPending}
        reason={{ label: '操作原因', placeholder: adjustment.reason }} onCancel={() => setAdjustmentConfirm(false)} onConfirm={(reason) => void submitAdjustment(reason)}
      />
      {mfaDialog}
    </>
  );
}

export function InventoryAccountDrawer(props: InventoryAccountDrawerProps) {
  return <InventoryAccountDrawerInner key={props.accountId} {...props} />;
}

export default InventoryAccountDrawer;

type BatchDetailsProps = {
  visible: boolean;
  account: InventoryAccount | null;
  batches: InventoryBatch[];
  canWrite: boolean;
  busy: boolean;
  batchDrafts: Record<string, BatchDraft>;
  activeBatchIds: ReadonlySet<string>;
  onDraftChange: (batchId: string, patch: Partial<BatchDraft>) => void;
  onAction: (batch: InventoryBatch, action: BatchAction) => void;
  onRetry: () => void;
  status: 'loading' | 'ready' | 'error';
  error: string;
};

function BatchDetails({ visible, account, batches, canWrite, busy, batchDrafts, activeBatchIds, onDraftChange, onAction, onRetry, status, error }: BatchDetailsProps) {
  if (status === 'loading') return <p role="status" className={uiSurfaces.textSecondary}>正在加载批次明细</p>;
  if (status === 'error') {
    return <div className="space-y-3"><p role="alert" className={uiSurfaces.statusError}>{error}</p><button type="button" className={buttonClass} onClick={onRetry}><RefreshCw size={16} aria-hidden="true" />重新加载</button></div>;
  }
  if (!account) return <p role="status" className={uiSurfaces.textSecondary}>正在加载库存账户</p>;
  if (batches.length === 0) return <p className={uiSurfaces.textSecondary}>暂无批次。当前账户可以在「出入库·报损·盘点·隔离」中调整未分批实际库存或采购在途。</p>;

  return (
    <div className="space-y-4">
      <p className={`text-sm ${uiSurfaces.textSecondary}`}>批次按有效期优先展示；已隔离和过期数量不会计入可售库存。</p>
      <div className="space-y-3">
        {batches.map((batch) => {
          const draft = batchDrafts[batch.id] ?? emptyDraft(batch);
          const statusLabel = batchStatusLabels[batch.status] ?? batch.status;
          const expiryStatus = inferredExpiryStatus(batch);
          const available = batch.availableQuantity ?? (batch.status === 'active' && expiryStatus !== 'expired' ? Math.max(0, batch.quantity - batch.reservedQuantity) : 0);
          return (
            <article key={batch.id} className={`space-y-3 rounded-brand-lg border p-4 ${batch.status === 'quarantined' ? 'border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)]' : uiSurfaces.panel}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className={`font-medium ${uiSurfaces.titleText}`}>{visible ? batch.batchNumber : `批次号：${batch.batchNumber}`}</h3><p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>收货 {formatDate(batch.receivedAt)}</p></div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={expiryStatus === 'expired' ? uiSurfaces.badgeError : expiryStatus === 'expiring_soon' ? uiSurfaces.badgeWarning : uiSurfaces.badgeInfo}>{expiryLabels[expiryStatus] ?? expiryStatus}</span>
                  <span className={batch.status === 'quarantined' ? uiSurfaces.badgeWarning : batch.status === 'depleted' ? uiSurfaces.badge : uiSurfaces.badgeSuccess}>{statusLabel}</span>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                <div><dt className={uiSurfaces.textSecondary}>入库类型</dt><dd>{receiptLabels[batch.receiptType ?? ''] ?? batch.receiptType ?? '—'}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>供应商 ref</dt><dd className="break-all">{batch.supplierRef || '—'}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>有效期</dt><dd>{formatDate(batch.expiryDate)}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>状态</dt><dd>{statusLabel}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>数量</dt><dd className="tabular-nums">{quantity(batch.quantity)}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>可售</dt><dd className="tabular-nums">{quantity(available)}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>已预占</dt><dd className="tabular-nums">{quantity(batch.reservedQuantity)}</dd></div>
                <div><dt className={uiSurfaces.textSecondary}>批次 ID</dt><dd className="break-all font-mono text-xs">{batch.id}</dd></div>
              </dl>
              {canWrite && activeBatchIds.has(batch.id) && (
                <fieldset disabled={busy} className={`space-y-3 border-t pt-3 ${uiSurfaces.border}`}>
                  <legend className={`text-sm font-medium ${uiSurfaces.titleText}`}>批次操作</legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <label className={`text-sm ${uiSurfaces.textSecondary}`}>
                      数量 / 盘点目标
                      <input aria-label={`${batch.batchNumber} 数量`} type="number" min={0} step={1} value={draft.quantity} onChange={(event) => onDraftChange(batch.id, { quantity: event.target.value })} className={`mt-1 ${inputClass}`} />
                    </label>
                    <label className={`text-sm ${uiSurfaces.textSecondary}`}>
                      新有效期
                      <input aria-label={`${batch.batchNumber} 新有效期`} type="date" value={draft.expiryDate} onChange={(event) => onDraftChange(batch.id, { expiryDate: event.target.value })} className={`mt-1 ${inputClass}`} />
                    </label>
                    <div className="flex items-end"><button type="button" className={`${batch.status === 'quarantined' ? buttonClass : dangerButtonClass} w-full`} onClick={() => onAction(batch, 'quarantine')}>{batch.status === 'quarantined' ? '解除隔离' : '隔离'}</button></div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={dangerButtonClass} onClick={() => onAction(batch, 'outbound')}>出库</button>
                    <button type="button" className={dangerButtonClass} onClick={() => onAction(batch, 'loss')}>报损</button>
                    <button type="button" className={buttonClass} onClick={() => onAction(batch, 'stocktake')}>盘点</button>
                    <button type="button" className={buttonClass} onClick={() => onAction(batch, 'expiry')}>修改效期</button>
                  </div>
                </fieldset>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}

type AdjustmentPanelProps = {
  account: InventoryAccount | null;
  canWrite: boolean;
  batches: InventoryBatch[];
  selectedBatchId: string;
  batchDrafts: Record<string, BatchDraft>;
  onSelectedBatchChange: (value: string) => void;
  onDraftChange: (batchId: string, patch: Partial<BatchDraft>) => void;
  onAction: (batch: InventoryBatch, action: BatchAction) => void;
  adjustment: { actualQuantity: string; inboundQuantity: string; reason: string };
  mutationPending: boolean;
  onChange: (patch: Partial<AdjustmentPanelProps['adjustment']>) => void;
  onSubmit: () => void;
};

function AdjustmentPanel({ account, canWrite, batches, selectedBatchId, batchDrafts, onSelectedBatchChange, onDraftChange, onAction, adjustment, mutationPending, onChange, onSubmit }: AdjustmentPanelProps) {
  const hasBatches = Boolean(account?.batches.length);
  const selectedBatch = batches.find((batch) => batch.id === selectedBatchId) ?? batches[0];
  const selectedDraft = selectedBatch ? (batchDrafts[selectedBatch.id] ?? emptyDraft(selectedBatch)) : undefined;
  return (
    <div className="space-y-5">
      {selectedBatch && selectedDraft && (
        <section className={`space-y-3 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
          <div><h3 className={`font-medium ${uiSurfaces.titleText}`}>批次操作</h3><p className={`mt-1 text-sm ${uiSurfaces.textSecondary}`}>出库、报损和盘点会改变该批次数量；隔离会立即影响可售库存。</p></div>
          <label className={`block text-sm ${uiSurfaces.textSecondary}`}>选择批次
            <select aria-label="操作批次" disabled={!canWrite || mutationPending} value={selectedBatch.id} onChange={(event) => onSelectedBatchChange(event.target.value)} className={`mt-1 ${inputClass}`}>
              {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batchNumber} · 数量 {quantity(batch.quantity)} · {batchStatusLabels[batch.status] ?? batch.status}</option>)}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={`text-sm ${uiSurfaces.textSecondary}`}>数量 / 盘点目标<input aria-label="操作数量" type="number" min={0} step={1} disabled={!canWrite || mutationPending} value={selectedDraft.quantity} onChange={(event) => onDraftChange(selectedBatch.id, { quantity: event.target.value })} className={`mt-1 ${inputClass}`} /></label>
            <label className={`text-sm ${uiSurfaces.textSecondary}`}>新有效期<input aria-label="操作新有效期" type="date" disabled={!canWrite || mutationPending} value={selectedDraft.expiryDate} onChange={(event) => onDraftChange(selectedBatch.id, { expiryDate: event.target.value })} className={`mt-1 ${inputClass}`} /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!canWrite || mutationPending} className={dangerButtonClass} onClick={() => onAction(selectedBatch, 'outbound')}>出库</button>
            <button type="button" disabled={!canWrite || mutationPending} className={dangerButtonClass} onClick={() => onAction(selectedBatch, 'loss')}>报损</button>
            <button type="button" disabled={!canWrite || mutationPending} className={buttonClass} onClick={() => onAction(selectedBatch, 'stocktake')}>盘点</button>
            <button type="button" disabled={!canWrite || mutationPending} className={selectedBatch.status === 'quarantined' ? buttonClass : dangerButtonClass} onClick={() => onAction(selectedBatch, 'quarantine')}>{selectedBatch.status === 'quarantined' ? '解除隔离' : '隔离'}</button>
            <button type="button" disabled={!canWrite || mutationPending} className={buttonClass} onClick={() => onAction(selectedBatch, 'expiry')}>修改效期</button>
          </div>
        </section>
      )}
      {!canWrite && <p className={`rounded-lg px-3 py-2 text-sm ${uiSurfaces.statusInfo}`}>当前账号只有库存读取权限，以下操作为只读。</p>}
      <section className={`space-y-3 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
        <div><h3 className={`font-medium ${uiSurfaces.titleText}`}>未分批账户调整</h3><p className={`mt-1 text-sm ${uiSurfaces.textSecondary}`}>只有没有批次的账户可以直接调整实际库存；采购在途可单独调整。</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={`text-sm ${uiSurfaces.textSecondary}`}>实际库存<input aria-label="实际库存" type="number" min={0} step={1} disabled={!canWrite || hasBatches || mutationPending} value={adjustment.actualQuantity} onChange={(event) => onChange({ actualQuantity: event.target.value })} className={`mt-1 ${inputClass}`} placeholder={hasBatches ? '已有批次，请改用批次盘点' : '不填则不调整'} /></label>
          <label className={`text-sm ${uiSurfaces.textSecondary}`}>采购在途<input aria-label="采购在途" type="number" min={0} step={1} disabled={!canWrite || mutationPending} value={adjustment.inboundQuantity} onChange={(event) => onChange({ inboundQuantity: event.target.value })} className={`mt-1 ${inputClass}`} placeholder="不填则不调整" /></label>
        </div>
        <label className={`block text-sm ${uiSurfaces.textSecondary}`}>调整原因（必填）<textarea aria-label="调整原因" rows={3} disabled={!canWrite || mutationPending} value={adjustment.reason} onChange={(event) => onChange({ reason: event.target.value })} className={`mt-1 ${inputClass}`} placeholder="例如：月末盘点、采购单已取消" /></label>
        <button type="button" disabled={!canWrite || mutationPending || !account} className={primaryButtonClass} onClick={onSubmit}>{mutationPending ? '处理中…' : '保存调整'}</button>
      </section>
      {account && <dl className={`grid grid-cols-2 gap-3 rounded-brand p-4 text-sm sm:grid-cols-5 ${uiSurfaces.toolbar}`}>
        <div><dt className={uiSurfaces.textSecondary}>实际</dt><dd className="tabular-nums">{quantity(account.actualQuantity)}</dd></div><div><dt className={uiSurfaces.textSecondary}>可售</dt><dd className="tabular-nums">{quantity(account.availableQuantity)}</dd></div><div><dt className={uiSurfaces.textSecondary}>预占</dt><dd className="tabular-nums">{quantity(account.reservedQuantity)}</dd></div><div><dt className={uiSurfaces.textSecondary}>已发货</dt><dd className="tabular-nums">{quantity(account.shippedQuantity)}</dd></div><div><dt className={uiSurfaces.textSecondary}>采购在途</dt><dd className="tabular-nums">{quantity(account.inboundQuantity)}</dd></div>
      </dl>}
    </div>
  );
}

type LedgerPanelProps = {
  ledger: LedgerResponse;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string;
  type: string;
  orderId: string;
  onTypeChange: (value: string) => void;
  onOrderIdChange: (value: string) => void;
  onOrderIdSubmit: () => void;
  onRetry: () => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
};

function LedgerPanel({ ledger, status, error, type, orderId, onTypeChange, onOrderIdChange, onOrderIdSubmit, onRetry, onPageChange, onPageSizeChange }: LedgerPanelProps) {
  const rows = ledger.transactions ?? [];
  return (
    <div className="space-y-4">
      <div className={`grid gap-3 rounded-brand p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end ${uiSurfaces.toolbar}`}>
        <label className={`text-sm ${uiSurfaces.textSecondary}`}>流水类型<select aria-label="流水类型" value={type} onChange={(event) => onTypeChange(event.target.value)} className={`mt-1 ${inputClass}`}>
          <option value="">全部流水</option>{Object.entries(transactionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className={`text-sm ${uiSurfaces.textSecondary}`}>订单号<input aria-label="订单号" value={orderId} onChange={(event) => onOrderIdChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onOrderIdSubmit(); }} className={`mt-1 ${inputClass}`} placeholder="按订单号筛选" /></label>
        <button type="button" className={buttonClass} onClick={onOrderIdSubmit}>筛选</button>
      </div>
      {status === 'loading' && <p role="status" className={uiSurfaces.textSecondary}>正在加载台账流水</p>}
      {status === 'error' && <div className="flex flex-wrap items-center gap-3"><p role="alert" className={uiSurfaces.statusError}>{error}</p><button type="button" className={buttonClass} onClick={onRetry}>重新加载</button></div>}
      {status !== 'loading' && status !== 'error' && rows.length === 0 ? <p className={uiSurfaces.textSecondary}>暂无流水。</p> : status !== 'loading' && status !== 'error' && (
        <div className={`overflow-x-auto rounded-brand border ${uiSurfaces.border}`}>
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className={uiSurfaces.toolbar}><tr><th className="px-3 py-2">时间</th><th className="px-3 py-2">类型 / 批次</th><th className="px-3 py-2">变化</th><th className="px-3 py-2">前后数量</th><th className="px-3 py-2">原因</th><th className="px-3 py-2">订单 / 操作人</th></tr></thead>
            <tbody className="divide-y divide-[var(--line-subtle)]">{rows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap px-3 py-3 align-top">{formatDate(row.createdAt, true)}</td>
                <td className="px-3 py-3 align-top"><div>{receiptLabel(row) ?? transactionLabels[row.type] ?? row.type}</div><div className={uiSurfaces.textSecondary}>{row.batchNumber || '未分批'}</div></td>
                <td className={`px-3 py-3 align-top tabular-nums ${row.quantity < 0 ? 'text-[var(--brand-color-error)]' : 'text-[var(--brand-color-success)]'}`}>{signedQuantity(row.quantity)}</td>
                <td className="px-3 py-3 align-top text-xs tabular-nums"><div>实际 {quantity(row.actualBefore)} → {quantity(row.actualAfter)}</div><div>可售 {quantity(row.availableBefore)} → {quantity(row.availableAfter)}</div><div>预占 {quantity(row.reservedBefore)} → {quantity(row.reservedAfter)}</div><div>在途 {quantity(row.inboundBefore)} → {quantity(row.inboundAfter)}</div><div>已发货 {quantity(row.shippedBefore)} → {quantity(row.shippedAfter)}</div></td>
                <td className="max-w-64 whitespace-normal px-3 py-3 align-top">{row.reason || '—'}</td>
                <td className="px-3 py-3 align-top"><div>{row.orderId ? <a className={`${uiSurfaces.textInteractive} inline-flex items-center gap-1 underline`} href={`/admin/orders?search=${encodeURIComponent(row.orderId)}`}>{row.orderId}<ExternalLink size={13} aria-hidden="true" /></a> : '—'}</div><div className={uiSurfaces.textSecondary}>操作人：{row.actorId || '系统'}</div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <AdminPagination page={ledger.page ?? 1} pageSize={ledger.pageSize ?? 20} total={ledger.total ?? 0} pageSizeOptions={[20, 50, 100]} onPageChange={onPageChange} onPageSizeChange={onPageSizeChange} />
    </div>
  );
}
