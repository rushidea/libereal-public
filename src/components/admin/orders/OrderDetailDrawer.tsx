'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Archive, Ban, Check, Clock, Edit3, ExternalLink, Package, Plus, RotateCcw, Save, ShieldAlert, Trash2, Truck } from 'lucide-react';
import { isAdminMfaStepUpResponse } from '@/components/admin/AdminMfaStepUpDialog';
import { CatalogRepricingFinance } from '@/components/admin/CatalogRepricingFinance';
import CustomerCreditEditor from '@/components/admin/CustomerCreditEditor';
import FulfillmentPanel from '@/components/admin/fulfillment/FulfillmentPanel';
import { AdminDrawer } from '@/components/admin/workbench';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import { workbenchCompactControl, workbenchControl, workbenchDanger, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import ShipmentPanel from '@/components/admin/orders/ShipmentPanel';
import AlipayPaymentStatusView from '@/components/payment/AlipayPaymentStatus';
import { useToast } from '@/context/ToastContext';
import { adminPermissionErrorMessage } from '@/data/admin-permission-message';
import { formatOrderPaymentMethod, normalizeOrderPaymentMethod, ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { commerceLineWarningPrompt } from '@/lib/commerce-line-review';
import { CREDIT_STATUS_LABELS, isOrderCreditReviewSummary } from '@/lib/credit-summary';
import type { MerchantOrderApprovalPreview } from '@/lib/order-approval';
import { canTransitionOrder, displayedOrderStatus, isOrderStatus } from '@/lib/order-domain';
import {
  isFullyPaidByBluePointsOrder,
  requiresOrderInvoice,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';
import { formatBluePointsFromCents } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { AdminOrderProductPicker, type PickedOrderCatalogLine } from './AdminOrderProductPicker';
import {
  canApplyOrderStatus,
  canEditOrderLines,
  formatCurrency,
  hasUnsavedOrderItems,
  isPaymentMethodLocked,
  ORDER_STATUS_CONFIG,
  orderActionErrorMessage,
  patchOrderItems,
  paymentMethodLockReason,
  type AdminOrderItem,
  type AdminOrderRecord,
  type BeginAdminMfaStepUp,
  type OrderConfirmationRequest,
} from './order-types';

type OrderApprovalIntent = {
  via: 'status' | 'quote';
  preview: MerchantOrderApprovalPreview;
};

const ADJUSTMENT_TYPES = [
  { value: 'discount', label: '优惠减免（填负数）' },
  { value: 'shipping', label: '运费' },
  { value: 'tax', label: '税费' },
  { value: 'platform_fee', label: '平台服务费' },
  { value: 'transfer_fee', label: '转账手续费' },
  { value: 'manual', label: '其他费用调整' },
] as const;

const ADJUSTMENT_TYPE_LABELS: Record<string, string> = {
  discount: '优惠减免',
  shipping: '运费',
  tax: '税费',
  platform_fee: '平台服务费',
  transfer_fee: '转账手续费',
  manual: '其他调整',
};

const REBATE_SETTLEMENT_LABELS: Record<string, string> = {
  not_credited: '未入待解冻',
  pending: '待解冻',
  settled: '已解冻入账',
  clawed_back: '已全额扣回',
};

const REBATE_REASON_LABELS: Record<string, string> = {
  order_not_completed: '订单未完成',
  order_unpaid: '未回款',
  unsettled_receivable: '有未结应收',
  missing_receipt_timestamp: '待确认收货',
  within_complaint_window: '确认收货未满 30 天',
  open_after_sale_case: '存在未结售后',
};

function formatRebatePct(rate: number | null | undefined): string {
  if (rate == null || !Number.isFinite(rate)) return '—';
  return `${Math.round(rate * 10000) / 100}%`;
}

function formatMarginPct(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return '—';
  return `${(bps / 100).toFixed(2)}%`;
}

function formatYuanCents(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents)) return '—';
  return `¥${(cents / 100).toFixed(2)}`;
}

export type OrderDrawerTab = 'overview' | 'logistics' | 'timeline';

export type OrderDetailDrawerProps = {
  order: AdminOrderRecord | null;
  detailError: string;
  archivedTab: boolean;
  permissions: string[] | null;
  orderItems: AdminOrderItem[];
  setOrderItems: (items: AdminOrderItem[]) => void;
  activeTab?: OrderDrawerTab;
  onTabChange?: (tab: OrderDrawerTab) => void;
  onClose: () => void;
  onRetryDetail: () => void;
  fetchData: () => Promise<boolean | void>;
  updateOrderStatus: (orderId: string, newStatus: string, onError?: (msg: string) => void, stepUpToken?: string) => Promise<string | null>;
  beginMfaStepUp: BeginAdminMfaStepUp;
  requestConfirmation: (request: OrderConfirmationRequest) => void;
  onArchiveOrder: (orderId: string) => void;
  onDeleteOrder: (orderId: string) => void;
  onRestoreOrder: (orderId: string) => void;
};

export function OrderDetailDrawer(props: OrderDetailDrawerProps) {
  return <OrderDetailContent key={props.order?.id ?? 'empty'} {...props} />;
}

function OrderDetailContent({
  order,
  detailError,
  archivedTab,
  permissions,
  orderItems,
  setOrderItems,
  activeTab: controlledTab,
  onTabChange,
  onClose,
  onRetryDetail,
  fetchData,
  updateOrderStatus,
  beginMfaStepUp,
  requestConfirmation,
  onArchiveOrder,
  onDeleteOrder,
  onRestoreOrder,
}: OrderDetailDrawerProps) {
  const { show } = useToast();
  const [uncontrolledTab, setUncontrolledTab] = useState<OrderDrawerTab>('overview');
  const activeTab = controlledTab ?? uncontrolledTab;
  const setActiveTab = (tab: OrderDrawerTab) => {
    setUncontrolledTab(tab);
    onTabChange?.(tab);
  };
  const [actionError, setActionError] = useState('');
  const [approval, setApproval] = useState<OrderApprovalIntent | null>(null);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [pendingEdits, setPendingEdits] = useState(0);
  const [addingToOrder, setAddingToOrder] = useState(false);
  const [creditEditorOpen, setCreditEditorOpen] = useState(false);
  const [returnId, setReturnId] = useState('');
  const [quantityInput, setQuantityInput] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const [returned, setReturned] = useState<Record<string, number>>({});
  const [pointsRefundYuan, setPointsRefundYuan] = useState('');
  const [pointsRefundMsg, setPointsRefundMsg] = useState('');
  const [pointsRefundLoading, setPointsRefundLoading] = useState(false);

  // Address editing
  const [editingAddress, setEditingAddress] = useState(false);
  const [addrName, setAddrName] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrInstitution, setAddrInstitution] = useState('');
  const [addrText, setAddrText] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);

  // Fee / adjustment editing
  const [addingAdjustment, setAddingAdjustment] = useState(false);
  const [adjType, setAdjType] = useState<string>('manual');
  const [adjLabel, setAdjLabel] = useState('');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [savingAdjustment, setSavingAdjustment] = useState(false);

  // Corporate invoice editing
  const [editingInvoice, setEditingInvoice] = useState(false);
  const [invoiceTitleInput, setInvoiceTitleInput] = useState('');
  const [invoiceTaxIdInput, setInvoiceTaxIdInput] = useState('');
  const [savingInvoice, setSavingInvoice] = useState(false);

  const approvalSectionRef = useRef<HTMLDivElement>(null);

  const canWriteOrders = !permissions || permissions.includes('orders.write');
  const canWriteFinance = !permissions || permissions.includes('finance.write');
  const canAdjustAmount = !permissions || permissions.includes('orders.write') || permissions.includes('finance.write');

  if (!order) return null;

  const unsavedItems = Boolean(order.detailLoaded && hasUnsavedOrderItems(order.items, orderItems));
  const addressDirty = editingAddress && (
    addrName !== (order.addressSnapshot?.name || order.name || '')
    || addrPhone !== (order.addressSnapshot?.phone || order.phone || '')
    || addrInstitution !== (order.addressSnapshot?.institution || order.institution || '')
    || addrText !== (order.addressSnapshot?.address || '')
  );
  const editableLines = canEditOrderLines(order, canWriteOrders) && !archivedTab;
  const paymentMethodLocked = isPaymentMethodLocked(order) || archivedTab;
  const lockReason = paymentMethodLockReason(order);
  const displayedStatus = displayedOrderStatus(order);
  const acceptanceNeedsVerification = !order.acceptedAt
    && ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(order.status);
  const detailCreditReview = order.status === 'pending' && isOrderCreditReviewSummary(order.creditReview)
    ? order.creditReview
    : null;
  const showCreditReviewPanel = Boolean(
    detailCreditReview && (detailCreditReview.needsReview || detailCreditReview.flaggedAtSubmission),
  );
  const editingTerms = pendingEdits > 0 || addingToOrder || creditEditorOpen || pointsRefundLoading || savingAddress || savingAdjustment || savingInvoice;

  const currentItemsSubtotal = orderItems.reduce(
    (sum, item) => sum + Number(item.price ?? 0) * Number(item.quantity ?? 1),
    0,
  );
  const adjustmentTotal = typeof order.adjustmentTotal === 'number'
    ? order.adjustmentTotal
    : (order.adjustments ?? []).reduce((sum, adj) => sum + adj.amount, 0);
  const pointsDiscount = order.pointsDiscount || 0;
  const hasPointsAdjustmentRow = (order.adjustments ?? []).some((adj) =>
    ['points_redeem', 'rebate_points_redeem', 'cash_wallet_redeem'].includes(adj.type),
  );
  const effectivePointsDiscountForPreview = hasPointsAdjustmentRow ? 0 : pointsDiscount;
  const displayedGrandTotal = unsavedItems
    ? Math.max(0, Math.round((currentItemsSubtotal + adjustmentTotal - effectivePointsDiscountForPreview) * 100) / 100)
    : order.total;

  async function persistItems(items: AdminOrderItem[], options: { confirmed?: boolean; stepUpToken?: string } = {}) {
    if (!order) return false;
    setApproval(null);
    setPendingEdits((value) => value + 1);
    try {
      const result = await patchOrderItems(order.id, items, options);
      if (!result.ok) {
        if (result.warnings) {
          requestConfirmation({
            title: '确认保存订单商品',
            description: commerceLineWarningPrompt(result.warnings, '保存订单商品'),
            confirmLabel: '确认保存',
            action: () => { void persistItems(items, { confirmed: true, stepUpToken: options.stepUpToken }); },
          });
          return false;
        }
        if (result.mfaRequired && !options.stepUpToken) {
          await beginMfaStepUp(async (grantToken) => {
            setActionError('');
            await persistItems(items, { confirmed: options.confirmed, stepUpToken: grantToken });
          });
          return false;
        }
        if (!result.cancelled) {
          const message = result.message || '保存失败，请重试。';
          setActionError(message);
          show(message, 'error');
        }
        await fetchData();
        return false;
      }
      setActionError('');
      show('订单商品明细已保存', 'success');
      await fetchData();
      return true;
    } catch {
      setActionError('保存商品失败，请重试。');
      show('保存失败，请稍后重试。', 'error');
      return false;
    } finally {
      setPendingEdits((value) => value - 1);
    }
  }

  async function updatePaymentMethod(newMethod: string, stepUpToken?: string) {
    if (!order) return;
    setApproval(null);
    setPendingEdits((value) => value + 1);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentMethod: newMethod, ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp(async (grantToken) => {
            setActionError('');
            await updatePaymentMethod(newMethod, grantToken);
          });
          return;
        }
        setActionError(orderActionErrorMessage(data));
        return;
      }
      setActionError('');
      await fetchData();
    } catch {
      setActionError('保存付款方式失败，请重试。');
    } finally {
      setPendingEdits((value) => value - 1);
    }
  }

  async function saveAddress() {
    if (!order || !addrName.trim() || !addrPhone.trim() || !addrText.trim()) {
      setActionError('请完整填写收货人、联系电话和详细收货地址。');
      return;
    }
    setSavingAddress(true);
    setActionError('');
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/address`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: addrName.trim(),
          phone: addrPhone.trim(),
          institution: addrInstitution.trim() || null,
          address: addrText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        setActionError(orderActionErrorMessage(data));
        return;
      }
      setEditingAddress(false);
      show('收货地址已更新', 'success');
      await fetchData();
    } catch {
      setActionError('保存收货地址失败，请稍后重试。');
    } finally {
      setSavingAddress(false);
    }
  }

  async function submitAdjustment() {
    if (!order) return;
    const numericAmount = Number(adjAmount);
    if (!adjLabel.trim() || !Number.isFinite(numericAmount) || numericAmount === 0) {
      setActionError('请填写调整名称并输入非零金额。');
      return;
    }
    setSavingAdjustment(true);
    setActionError('');
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/adjustments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: adjType,
          label: adjLabel.trim(),
          amount: numericAmount,
          ...(adjReason.trim() ? { reason: adjReason.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        setActionError(orderActionErrorMessage(data));
        return;
      }
      setAddingAdjustment(false);
      setAdjLabel('');
      setAdjAmount('');
      setAdjReason('');
      show('费用调整已保存', 'success');
      await fetchData();
    } catch {
      setActionError('费用调整失败，请稍后重试。');
    } finally {
      setSavingAdjustment(false);
    }
  }

  async function deleteAdjustment(adjustmentId: string) {
    if (!order) return;
    setSavingAdjustment(true);
    setActionError('');
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/adjustments`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adjustmentId }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        setActionError(orderActionErrorMessage(data));
        return;
      }
      show('已删除费用调整', 'success');
      await fetchData();
    } catch {
      setActionError('删除费用调整失败，请稍后重试。');
    } finally {
      setSavingAdjustment(false);
    }
  }

  async function saveInvoiceInfo(stepUpToken?: string) {
    if (!order) return;
    const invoiceCheck = validateCorporateInvoiceInput({
      paymentMethod: order.paymentMethod,
      invoiceTitle: invoiceTitleInput,
      invoiceTaxId: invoiceTaxIdInput,
      required: true,
    });
    if (!invoiceCheck.ok) {
      setActionError(invoiceCheck.error);
      return;
    }
    setSavingInvoice(true);
    setActionError('');
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceTitle: invoiceCheck.invoiceTitle,
          invoiceTaxId: invoiceCheck.invoiceTaxId,
          ...(stepUpToken ? { stepUpToken } : {}),
        }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => saveInvoiceInfo(grantToken));
          return;
        }
        setActionError(orderActionErrorMessage(data));
        return;
      }
      setEditingInvoice(false);
      show('开票信息已更新', 'success');
      await fetchData();
    } catch {
      setActionError('保存开票信息失败，请稍后重试。');
    } finally {
      setSavingInvoice(false);
    }
  }

  async function openOrderApproval(via: OrderApprovalIntent['via']) {
    if (!order) return;
    setActionError('');
    if (editingTerms) {
      setActionError('请先完成订单修改，再核对确认。');
      return;
    }
    if (unsavedItems) {
      await persistItems(orderItems);
      setActionError((message) => message || '请重新核对保存后的订单明细。');
      return;
    }
    if (!order.approvalPreview || (via === 'status' && order.approvalPreview.action !== 'accept_order')) {
      await fetchData();
      setActionError('请重新查看订单明细和付款条件后确认。');
      return;
    }
    setApproval({ via, preview: order.approvalPreview });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const target = approvalSectionRef.current;
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  }

  async function submitOrderApproval(intent: OrderApprovalIntent, stepUpToken?: string) {
    if (!order) return;
    setSubmittingApproval(true);
    try {
      const isQuote = intent.via === 'quote';
      const response = await fetch(isQuote ? `/api/orders/${order.id}/quote` : `/api/orders/${order.id}`, {
        method: isQuote ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: intent.preview.action,
          approvalVersion: intent.preview.version,
          ...(isQuote ? {} : { status: 'confirmed' }),
          ...(stepUpToken ? { stepUpToken } : {}),
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!response.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(response.status, data.error)) {
          await beginMfaStepUp((grantToken) => submitOrderApproval(intent, grantToken));
          return;
        }
        setActionError(orderActionErrorMessage(data));
        if (response.status === 409) {
          setApproval(null);
          await fetchData();
        }
        return;
      }
      setApproval(null);
      setActionError('');
      await fetchData();
    } catch {
      setActionError('暂时无法提交，请重新核对订单状态。');
    } finally {
      setSubmittingApproval(false);
    }
  }

  const dual = order.rebatePointsPolicyVersion != null;
  const returnedCount = (item: AdminOrderItem) => Math.max(item.returnedQuantity ?? 0, returned[item.id ?? ''] ?? 0);
  const selectedLine = order.items.find(item => item.id && item.id === returnId);
  const remaining = selectedLine ? (selectedLine.quantity ?? 0) - returnedCount(selectedLine) : 0;

  async function refundPoints(stepUpToken?: string) {
    if (!order) return;
    setPointsRefundMsg('');
    const refundYuan = Number(pointsRefundYuan);
    const returnQuantity = Number(quantityInput);
    if (dual && (!selectedLine || !Number.isSafeInteger(returnQuantity) || returnQuantity < 1 || returnQuantity > remaining)) {
      setPointsRefundMsg('请选择订单行并填写有效的退货数量。');
      return;
    }
    if (!dual && (!Number.isFinite(refundYuan) || refundYuan <= 0)) {
      setPointsRefundMsg('请输入有效退款金额');
      return;
    }
    setPointsRefundLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/points-refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(dual
            ? { orderItemId: returnId, returnQuantity, reason: returnReason.trim() || '管理员按订单行退货冲回积分' }
            : { refundYuan, reason: '管理员按退款金额退回积分' }),
          ...(stepUpToken ? { stepUpToken } : {}),
        }),
      });
      const data = await res.json().catch(() => ({})) as {
        error?: string;
        requiredPermission?: string;
        reversal?: { nextReturnedQty?: number };
        refundPersonalRebatePoints?: number;
        refundGroupRebatePoints?: number;
        refundPersonalCashWalletCents?: number;
        refundGroupCashWalletCents?: number;
        personal?: number;
        group?: number;
      };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => refundPoints(grantToken));
          return;
        }
        setPointsRefundMsg(adminPermissionErrorMessage(data.error, data.requiredPermission));
        return;
      }
      if (dual && selectedLine) {
        const count = data.reversal?.nextReturnedQty ?? returnedCount(selectedLine) + returnQuantity;
        const green = (data.refundPersonalRebatePoints ?? 0) + (data.refundGroupRebatePoints ?? 0);
        const blue = (data.refundPersonalCashWalletCents ?? 0) + (data.refundGroupCashWalletCents ?? 0);
        setReturned(previous => ({ ...previous, [returnId]: count }));
        setPointsRefundMsg(`本次退货 ${returnQuantity} 件，累计已退 ${count} 件。退回 ${green} 绿分、${formatBluePointsFromCents(blue)} 蓝分。`);
        setReturnId('');
        setQuantityInput('');
        setReturnReason('');
      } else setPointsRefundMsg(`已退个人 ${data.personal} 分、课题组 ${data.group} 分`);
      setPointsRefundYuan('');
      await fetchData();
    } catch {
      setPointsRefundMsg('网络错误');
    } finally {
      setPointsRefundLoading(false);
    }
  }

  function handleAppendPickedLine(picked: PickedOrderCatalogLine) {
    const newItem: AdminOrderItem = {
      productId: picked.productId,
      variantId: picked.variantId ?? null,
      name: picked.name,
      brand: picked.brand,
      catalogNumber: picked.catalogNumber,
      spec: picked.spec ?? undefined,
      unit: picked.unit ?? undefined,
      price: picked.price,
      quantity: 1,
      leadTime: picked.leadTime ?? '',
    };
    setOrderItems([...orderItems, newItem]);
    setAddingToOrder(false);
    setApproval(null);
  }

  function beginEditAddress() {
    if (!order) return;
    setAddrName(order.addressSnapshot?.name || order.name || '');
    setAddrPhone(order.addressSnapshot?.phone || order.phone || '');
    setAddrInstitution(order.addressSnapshot?.institution || order.institution || '');
    setAddrText(order.addressSnapshot?.address || '');
    setEditingAddress(true);
  }

  const footerContent = archivedTab ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        onClick={() => onRestoreOrder(order.id)}
        className={`inline-flex items-center gap-1.5 px-4 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
      >
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        还原订单
      </button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onArchiveOrder(order.id)}
          className={`inline-flex items-center gap-1.5 px-3 ${uiSurfaces.button} ${workbenchControl}`}
        >
          <Archive className="h-4 w-4" aria-hidden="true" />
          归档订单
        </button>
        <button
          type="button"
          onClick={() => onDeleteOrder(order.id)}
          className={`inline-flex items-center gap-1.5 px-3 ${uiSurfaces.buttonDanger} ${workbenchDanger} ${workbenchControl}`}
        >
          <Ban className="h-4 w-4" aria-hidden="true" />
          取消并归档
        </button>
      </div>
      <span className={`text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>
        合计 {formatCurrency(displayedGrandTotal)}
      </span>
    </div>
  );

  return (
    <AdminDrawer
      open={Boolean(order)}
      onClose={onClose}
      width="xl"
      dirty={unsavedItems || addressDirty}
      title={<span>订单详情 · <span className="font-mono">{order.id}</span></span>}
      subtitle={`${order.name || order.email} · 下单时间 ${new Date(order.createdAt).toLocaleString('zh-CN')}`}
      footer={footerContent}
    >
      {detailError ? (
        <div className="rounded-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-3 py-3 text-sm text-[var(--brand-color-error-text)]">
          {detailError}
          <button type="button" onClick={onRetryDetail} className="ml-3 font-medium underline">重试</button>
        </div>
      ) : !order.detailLoaded ? (
        <div className={`px-3 py-8 text-sm ${uiSurfaces.textSecondary}`}>正在加载订单详情</div>
      ) : (
        <div className="space-y-4">
          {/* Compact header actions & status strip */}
          <div className={`space-y-3 rounded-[var(--brand-border-radius-lg)] p-3.5 ${uiSurfaces.toolbar}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const cfg = ORDER_STATUS_CONFIG[displayedStatus];
                  const Icon = cfg?.icon;
                  return (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${cfg?.color || uiSurfaces.badge}`}>
                      {Icon && <Icon className="h-3 w-3" aria-hidden="true" />}
                      {cfg?.label || displayedStatus}
                    </span>
                  );
                })()}
                {(order.acceptedAt || acceptanceNeedsVerification) && (
                  <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                    当前订单状态 {ORDER_STATUS_CONFIG[displayedStatus]?.label ?? displayedStatus}
                  </span>
                )}
                {order.inquiryId && (
                  <div className="inline-flex flex-wrap items-center gap-1.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] px-2 py-1 text-xs">
                    <span className={uiSurfaces.textSecondary}>来源询价</span>
                    <InquiryIdDisplay id={order.inquiryId} size="compact" />
                    {order.inquiryOrderSeq ? (
                      <span className={uiSurfaces.textSecondary}>· 第 {order.inquiryOrderSeq} 批</span>
                    ) : null}
                    <Link
                      href={`/admin/inquiries?search=${encodeURIComponent(order.inquiryId)}`}
                      className={`inline-flex min-h-7 items-center gap-1 font-medium underline underline-offset-2 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                    >
                      查看询价
                    </Link>
                  </div>
                )}
                {order.acceptedAt && (
                  <span className={`inline-flex items-center gap-1.5 text-xs ${uiSurfaces.badgeSuccess}`}>
                    <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Libereal 已接单</span>
                    <span>·</span>
                    <span>接单时间 {new Date(order.acceptedAt).toLocaleString('zh-CN')}</span>
                  </span>
                )}
                {!order.acceptedAt && order.quoteSent && (
                  <span className={`inline-flex items-center gap-1.5 text-xs ${uiSurfaces.badgeInfo}`}>
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>报价已发送</span>
                    {displayedStatus === 'unpaid' && <span>· 等待客户付款</span>}
                    {displayedStatus === 'pending' && <span>· 等待 Libereal 接单</span>}
                  </span>
                )}
                {acceptanceNeedsVerification && (
                  <span className={uiSurfaces.badgeWarning}>平台接单记录待核实</span>
                )}
              </div>
              <div className={`text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>
                {formatCurrency(displayedGrandTotal)}
              </div>
            </div>

            {!archivedTab && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                <div className="space-y-1.5">
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>状态更新</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.keys(ORDER_STATUS_CONFIG).filter((s) => (
                      s !== 'partially_shipped'
                      && s !== 'shipped'
                      && (order.status === s
                        || (isOrderStatus(order.status) && isOrderStatus(s) && canTransitionOrder(order.status, s)
                          && canApplyOrderStatus(permissions, order, s)
                          && (s !== 'confirmed' || order.approvalPreview?.action === 'accept_order')
                          && (s !== 'completed' || order.status === 'shipped')
                          && !(s === 'closed' && normalizeOrderPaymentMethod(order.paymentMethod) === 'alipay' && order.paidAt)))
                    )).map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={order.status === s}
                        onClick={async () => {
                          if (s === 'confirmed') {
                            await openOrderApproval('status');
                            return;
                          }
                          setActionError('');
                          setActionError(await updateOrderStatus(order.id, s, setActionError) || '');
                        }}
                        className={`rounded-[var(--brand-border-radius)] px-2.5 text-xs font-medium ${workbenchCompactControl} ${
                          order.status === s ? ORDER_STATUS_CONFIG[s].color : `${uiSurfaces.buttonSecondary}`
                        }`}
                      >
                        {s === 'confirmed' && order.status !== s ? '确认接单' : ORDER_STATUS_CONFIG[s].label}
                      </button>
                    ))}
                  </div>
                </div>

                {actionError && <p className={uiSurfaces.statusError} role="alert">{actionError}</p>}

                {canWriteOrders && order.approvalPreview && (order.approvalPreview.action === 'accept_order' || !order.quoteSent) && (
                  <button
                    type="button"
                    onClick={() => void openOrderApproval('quote')}
                    className={`w-full text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                  >
                    {order.approvalPreview.action === 'accept_order' ? '确认接单并通知客户' : '核对并发送报价'}
                  </button>
                )}

                <div ref={approvalSectionRef}>
                  {approval && (
                    <MerchantOrderApproval
                      intent={approval}
                      stale={approval.preview.version !== order.approvalPreview?.version}
                      submitting={submittingApproval}
                      disabled={editingTerms || unsavedItems || !canWriteOrders}
                      onConfirm={() => void submitOrderApproval(approval)}
                      onClose={() => setApproval(null)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Drawer Tabs */}
          {(() => {
            const logisticsCount = Math.max(order.logisticsSummary?.parcelCount ?? 0, order.shipments?.length ?? 0);
            const hasLogisticsException = order.logisticsSummary?.hasException ?? false;
            const timelineCount = order.events?.length ?? 0;
            const drawerTabs: Array<{ id: OrderDrawerTab; label: string; count?: number; warn?: boolean }> = [
              { id: 'overview', label: '概览与明细' },
              { id: 'logistics', label: '发货与物流', count: logisticsCount, warn: hasLogisticsException },
              { id: 'timeline', label: '流转与关联', count: timelineCount },
            ];
            return (
              <div role="tablist" aria-label="订单详情分区" className={`flex flex-wrap gap-1.5 rounded-[var(--brand-border-radius-lg)] p-1.5 ${uiSurfaces.toolbar}`}>
                {drawerTabs.map((item) => {
                  const selected = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveTab(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[13px] font-medium transition-colors ${uiSurfaces.focusRing} ${workbenchControl} ${
                        selected ? workbenchSelected : `${uiSurfaces.text} hover:bg-[var(--surface-hover)]`
                      }`}
                    >
                      {item.id === 'logistics' && <Truck className="h-3.5 w-3.5" aria-hidden="true" />}
                      <span>{item.label}</span>
                      {typeof item.count === 'number' && item.count > 0 && (
                        <span className={`tabular-nums ${item.warn ? uiSurfaces.badgeError : uiSurfaces.badge}`}>
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {activeTab === 'overview' && (
            <div className="space-y-4">
              {/* Recipient & address & payment */}
              <section className={`space-y-3 rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.toolbar}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>客户与收货信息</h3>
              {canWriteOrders && !archivedTab && !['completed', 'cancelled', 'closed'].includes(order.status) && !editingAddress && (
                <button
                  type="button"
                  onClick={beginEditAddress}
                  className={`inline-flex items-center gap-1 text-xs font-medium ${uiSurfaces.textInteractive}`}
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  修改收货信息
                </button>
              )}
            </div>

            {editingAddress ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-[var(--text-secondary)]">
                  收货人
                  <input
                    type="text"
                    value={addrName}
                    onChange={(e) => setAddrName(e.target.value)}
                    className={`mt-1 w-full px-3 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <label className="text-xs text-[var(--text-secondary)]">
                  联系电话
                  <input
                    type="text"
                    value={addrPhone}
                    onChange={(e) => setAddrPhone(e.target.value)}
                    className={`mt-1 w-full px-3 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <label className="text-xs text-[var(--text-secondary)] sm:col-span-2">
                  单位 / 机构
                  <input
                    type="text"
                    value={addrInstitution}
                    onChange={(e) => setAddrInstitution(e.target.value)}
                    className={`mt-1 w-full px-3 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <label className="text-xs text-[var(--text-secondary)] sm:col-span-2">
                  详细地址
                  <input
                    type="text"
                    value={addrText}
                    onChange={(e) => setAddrText(e.target.value)}
                    className={`mt-1 w-full px-3 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <button
                    type="button"
                    disabled={savingAddress}
                    onClick={() => void saveAddress()}
                    className={`inline-flex items-center gap-1 px-3 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingAddress ? '保存中…' : '保存收货信息'}
                  </button>
                  <button
                    type="button"
                    disabled={savingAddress}
                    onClick={() => setEditingAddress(false)}
                    className={`px-3 ${uiSurfaces.buttonGhost} ${workbenchControl}`}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">客户姓名</p>
                  <p className="font-medium text-[var(--text-title)]">{order.name || order.email}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">邮箱</p>
                  <p className="break-all text-[var(--text-title)]">{order.email}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">联系电话</p>
                  <p className="text-[var(--text-title)]">{order.phone || '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">机构 / 部门</p>
                  <p className="text-[var(--text-title)]">
                    {[order.institution, order.userDepartment || order.department].filter(Boolean).join(' · ') || '—'}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-[var(--text-secondary)]">收货地址</p>
                  <p className="text-[var(--text-title)]">{order.addressSnapshot?.address || '未填写收货地址'}</p>
                </div>
                {order.paymentMethod !== undefined && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[var(--text-secondary)] mb-1">
                      付款方式
                      <select
                        value={normalizeOrderPaymentMethod(order.paymentMethod) ?? order.paymentMethod ?? ''}
                        disabled={paymentMethodLocked}
                        onChange={async (e) => {
                          setActionError('');
                          await updatePaymentMethod(e.target.value);
                        }}
                        className={`mt-1 w-full px-3 py-1.5 text-sm ${uiSurfaces.input} disabled:cursor-not-allowed disabled:opacity-60`}
                      >
                        {!normalizeOrderPaymentMethod(order.paymentMethod) && <option value="">未选择</option>}
                        {ORDER_PAYMENT_METHODS.map((method) => (
                          <option key={method.value} value={method.value}>{method.label}</option>
                        ))}
                        {order.paymentMethod && normalizeOrderPaymentMethod(order.paymentMethod) === undefined && (
                          <option value={order.paymentMethod} disabled>{order.paymentMethod}</option>
                        )}
                      </select>
                    </label>
                    {lockReason && <p className="mt-1 text-xs text-[var(--text-secondary)]">{lockReason}</p>}
                  </div>
                )}
                {(requiresOrderInvoice({
                  paymentMethod: order.paymentMethod,
                  fullyPaidByBluePoints: isFullyPaidByBluePointsOrder({
                    cashWalletCentsUsed: order.cashWalletCentsUsed,
                    totalYuan: order.total,
                  }),
                }) || order.invoiceTitle || order.invoiceTaxId) && (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">开票信息</span>
                      {canWriteOrders
                        && !archivedTab
                        && !['completed', 'cancelled', 'closed'].includes(order.status)
                        && requiresOrderInvoice({
                          paymentMethod: order.paymentMethod,
                          fullyPaidByBluePoints: isFullyPaidByBluePointsOrder({
                            cashWalletCentsUsed: order.cashWalletCentsUsed,
                            totalYuan: order.total,
                          }),
                        })
                        && !editingInvoice && (
                        <button
                          type="button"
                          onClick={() => {
                            setInvoiceTitleInput(order.invoiceTitle || '');
                            setInvoiceTaxIdInput(order.invoiceTaxId || '');
                            setEditingInvoice(true);
                          }}
                          className={`inline-flex items-center gap-1 text-xs font-medium ${uiSurfaces.textInteractive}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          编辑开票信息
                        </button>
                      )}
                    </div>
                    {editingInvoice ? (
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="text-xs text-[var(--text-secondary)]">
                          发票抬头
                          <input
                            type="text"
                            value={invoiceTitleInput}
                            onChange={(e) => setInvoiceTitleInput(e.target.value)}
                            className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                          />
                        </label>
                        <label className="text-xs text-[var(--text-secondary)]">
                          统一社会信用代码（税号）
                          <input
                            type="text"
                            value={invoiceTaxIdInput}
                            onChange={(e) => setInvoiceTaxIdInput(e.target.value)}
                            placeholder="18 位统一社会信用代码（税号）"
                            className={`mt-1 w-full px-2.5 py-1.5 font-mono text-sm uppercase ${uiSurfaces.input}`}
                          />
                        </label>
                        <div className="flex gap-2 sm:col-span-2">
                          <button
                            type="button"
                            disabled={savingInvoice}
                            onClick={() => void saveInvoiceInfo()}
                            className={`inline-flex items-center gap-1 px-3 ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                          >
                            <Save className="h-3.5 w-3.5" />
                            {savingInvoice ? '保存中…' : '保存开票信息'}
                          </button>
                          <button
                            type="button"
                            disabled={savingInvoice}
                            onClick={() => setEditingInvoice(false)}
                            className={`px-3 ${uiSurfaces.buttonGhost} ${workbenchControl}`}
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                        <div>
                          <p className="text-xs text-[var(--text-secondary)]">发票抬头</p>
                          <p className="text-[var(--text-title)]">{order.invoiceTitle || '未填写'}</p>
                        </div>
                        <div>
                          <p className="text-xs text-[var(--text-secondary)]">统一社会信用代码（税号）</p>
                          <p className="font-mono tabular-nums text-[var(--text-title)]">{order.invoiceTaxId || '未填写'}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {order.payment && <AlipayPaymentStatusView payment={order.payment} showReferences />}

          {showCreditReviewPanel && detailCreditReview && (
            <section
              aria-label="订单授信人工审批"
              className={`space-y-3 rounded-lg border p-4 ${
                detailCreditReview.needsReview
                  ? detailCreditReview.suspended
                    ? 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)]'
                    : 'border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)]'
                  : 'border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldAlert className={`h-4 w-4 shrink-0 ${
                      detailCreditReview.needsReview
                        ? detailCreditReview.suspended
                          ? 'text-[var(--brand-color-error-text)]'
                          : 'text-[var(--brand-color-warning-text)]'
                        : 'text-[var(--brand-color-success-text)]'
                    }`} />
                    <h3 className="text-sm font-medium text-[var(--brand-color-text)]">
                      {detailCreditReview.needsReview
                        ? detailCreditReview.suspended
                          ? '授信账户不可用，暂不能按账期接单'
                          : '超授信待人工审批'
                        : '授信额度核对已达标，可人工确认接单'}
                    </h3>
                    <span className="rounded border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] px-2 py-0.5 text-xs text-[var(--brand-color-text-secondary)]">
                      授信状态：{CREDIT_STATUS_LABELS[detailCreditReview.summary.status] || detailCreditReview.summary.status}
                    </span>
                  </div>
                  <p className="text-xs leading-5 text-[var(--brand-color-text-secondary)]">
                    客户提交不等于 Libereal 接受订单；只有在额度核对通过并点击「已确认」或「确认订单」后，系统才会占用授信、生成应收并锁价。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/admin/users?q=${encodeURIComponent(order.email)}&creditUserId=${encodeURIComponent(detailCreditReview.userId)}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs ${uiSurfaces.button}`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    去用户管理查看
                  </Link>
                  {canWriteFinance && (
                    <button
                      type="button"
                      onClick={() => setCreditEditorOpen((open) => !open)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs ${uiSurfaces.buttonPrimary}`}
                    >
                      {creditEditorOpen ? '收起调额面板' : '调整永久 / 临时额度'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 rounded-lg border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-container)] p-2.5 text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6">
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">客户等级 / 默认</div>
                  <div className="mt-0.5 font-medium text-[var(--brand-color-text)]">
                    {detailCreditReview.tier || '—'} · {formatCurrency(detailCreditReview.summary.tierDefaultLimit)}
                  </div>
                </div>
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">当前生效总额度</div>
                  <div className="mt-0.5 font-medium text-[var(--brand-color-text)]">{formatCurrency(detailCreditReview.summary.effectiveLimit)}</div>
                </div>
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">已用额度</div>
                  <div className="mt-0.5 font-medium text-[var(--brand-color-text)]">{formatCurrency(detailCreditReview.summary.usedAmount)}</div>
                </div>
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">当前可用额度</div>
                  <div className="mt-0.5 font-medium text-[var(--brand-color-text)]">{formatCurrency(detailCreditReview.summary.availableAmount)}</div>
                </div>
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">本单金额</div>
                  <div className="mt-0.5 font-medium text-[var(--brand-color-text)]">{formatCurrency(detailCreditReview.orderTotal)}</div>
                </div>
                <div>
                  <div className="text-[var(--brand-color-text-secondary)]">{detailCreditReview.shortfall > 0 ? '授信缺口' : '审核结果'}</div>
                  <div className={`mt-0.5 font-medium ${detailCreditReview.shortfall > 0 ? 'text-[var(--brand-color-warning-text)]' : 'text-[var(--brand-color-success-text)]'}`}>
                    {detailCreditReview.shortfall > 0 ? `超额 ${formatCurrency(detailCreditReview.shortfall)}` : '额度充足'}
                  </div>
                </div>
              </div>

              {!canWriteFinance && (
                <p className="text-xs text-[var(--brand-color-warning-text)]">
                  调整客户永久/临时授信额度需要财务权限（finance.write），也可在征得客户同意后将上方付款方式改选为支付宝。
                </p>
              )}

              {creditEditorOpen && canWriteFinance && (
                <CustomerCreditEditor
                  userId={detailCreditReview.userId}
                  userName={order.name || order.email}
                  tier={detailCreditReview.tier}
                  summary={detailCreditReview.summary}
                  canWriteCredit={canWriteFinance}
                  defaultReason={`审单调额（订单 ${order.id}）`}
                  suggestedMinTotal={Math.round((detailCreditReview.summary.usedAmount + detailCreditReview.orderTotal + Number.EPSILON) * 100) / 100}
                  onSaved={async () => {
                    await fetchData();
                    setActionError('');
                    setCreditEditorOpen(false);
                  }}
                  onCancel={() => setCreditEditorOpen(false)}
                />
              )}
            </section>
          )}

          {order.pendingCatalogRepricing && (
            <section className="space-y-2 rounded-lg border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-3 text-[var(--brand-color-text)]">
              <h3 className="font-medium">目录调价后的订单复核</h3>
              <p className="text-sm text-[var(--brand-color-text-secondary)]">本订单尚未由 Libereal 接受，价格复核仍在处理中。客户回复由询价工作人员登记。</p>
              {canWriteFinance
                ? <CatalogRepricingFinance key={order.pendingCatalogRepricing.proposalHash} {...order.pendingCatalogRepricing} onRecorded={async () => { await fetchData(); }} />
                : <p className="text-sm text-[var(--brand-color-text-secondary)]">需要财务核对的订单，由财务人员在此接续。</p>}
            </section>
          )}

          <section className={`space-y-3 rounded-lg p-4 text-sm tabular-nums ${uiSurfaces.panel}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium text-[var(--brand-color-text)]">积分与返利明细</h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {dual ? (
                  <>
                    {order.rebatePointsPolicyVersion && (
                      <span className={`rounded border px-2 py-0.5 font-mono ${uiSurfaces.border} text-[var(--brand-color-text-secondary)]`}>
                        {order.rebatePointsPolicyVersion}
                      </span>
                    )}
                    {order.rebateSettlement && (
                      <span
                        className={
                          order.rebateSettlement.status === 'settled'
                            ? uiSurfaces.badgeSuccess
                            : order.rebateSettlement.status === 'clawed_back'
                              ? uiSurfaces.badgeError
                              : uiSurfaces.badgeWarning
                        }
                      >
                        {REBATE_SETTLEMENT_LABELS[order.rebateSettlement.status] || order.rebateSettlement.status}
                        {order.rebateSettlement.status === 'pending' && order.rebateSettlement.reason
                          ? ` · ${REBATE_REASON_LABELS[order.rebateSettlement.reason] || order.rebateSettlement.reason}`
                          : ''}
                        {order.rebateSettlement.status === 'pending' && order.rebateSettlement.unlockAt
                          ? ` · 预计 ${order.rebateSettlement.unlockAt.slice(0, 10)}`
                          : ''}
                      </span>
                    )}
                  </>
                ) : (
                  <span className={uiSurfaces.badgeInfo}>历史订单（双钱包前）</span>
                )}
              </div>
            </div>

            {dual ? (
              <>
                <div className={`grid grid-cols-1 gap-2 rounded-lg border p-3 text-xs sm:grid-cols-2 ${uiSurfaces.border} bg-[var(--brand-color-bg-container)]`}>
                  <div>
                    <span className={uiSurfaces.textSecondary}>蓝色积分</span>
                    <p className="mt-0.5 font-medium text-[var(--brand-color-text)]">
                      已用 {formatBluePointsFromCents(order.cashWalletCentsUsed ?? 0)} 蓝分 · 已退 {formatBluePointsFromCents(order.cashWalletCentsRefunded ?? 0)} 蓝分
                    </p>
                  </div>
                  <div>
                    <span className={uiSurfaces.textSecondary}>绿色积分</span>
                    <p className="mt-0.5 font-medium text-[var(--brand-color-text)]">
                      已用 {order.rebatePointsUsed ?? 0} · 已退 {order.rebatePointsRefunded ?? 0} · 应返 {order.rebatePointsEarned ?? 0} · 扣回 {order.rebatePointsClawedBack ?? 0}（净 {Math.max(0, (order.rebatePointsEarned ?? 0) - (order.rebatePointsClawedBack ?? 0))} 绿分 / {formatYuanCents(Math.max(0, (order.rebatePointsEarned ?? 0) - (order.rebatePointsClawedBack ?? 0)))}）
                    </p>
                  </div>
                </div>

                {order.items.length > 0 && (
                  <div className={`overflow-x-auto rounded-lg border ${uiSurfaces.border} bg-[var(--brand-color-bg-container)]`}>
                    <table className="w-full min-w-[600px] text-left text-xs tabular-nums">
                      <thead className={`border-b ${uiSurfaces.border} bg-[var(--brand-color-bg-layout)] text-[var(--brand-color-text-secondary)]`}>
                        <tr>
                          <th className="px-3 py-2 font-medium">商品</th>
                          <th className="px-3 py-2 font-medium">档位</th>
                          {order.canSeeCostAndMargin && (
                            <th className="px-3 py-2 font-medium">实时毛利 / 成本</th>
                          )}
                          <th className="px-3 py-2 font-medium">计返基数 × 返利率</th>
                          <th className="px-3 py-2 font-medium">本行抵扣</th>
                          <th className="px-3 py-2 font-medium text-right">本行返利</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${uiSurfaces.border}`}>
                        {order.items.map((item, idx) => {
                          const tier = item.marginTier;
                          const isRisk = tier === 'BELOW_T1_RISK';
                          const isMissing = tier === 'DATA_MISSING_COST';
                          return (
                            <tr key={item.id ?? idx} className="align-top">
                              <td className="px-3 py-2">
                                <p className="font-medium text-[var(--brand-color-text)]">{item.name || item.product?.name || `行 ${idx + 1}`}</p>
                                <p className={uiSurfaces.textSecondary}>
                                  {item.catalogNumber ? `${item.catalogNumber} · ` : ''}× {item.quantity ?? 1}
                                  {item.promoGroupId ? ` · 组 ${item.promoGroupId}` : ''}
                                </p>
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                {tier ? (
                                  <span className={isRisk ? uiSurfaces.badgeError : isMissing ? uiSurfaces.badgeWarning : uiSurfaces.badgeInfo}>
                                    {isRisk ? '毛利触底' : isMissing ? '缺成本' : tier}
                                  </span>
                                ) : '—'}
                              </td>
                              {order.canSeeCostAndMargin && (
                                <td className="px-3 py-2 whitespace-nowrap">
                                  <p className={isRisk ? 'font-medium text-[var(--brand-color-error-text)]' : 'text-[var(--brand-color-text)]'}>
                                    {formatMarginPct(item.realTimeMarginBps)}
                                  </p>
                                  <p className={uiSurfaces.textSecondary}>成本 {formatYuanCents(item.resolvedUnitCostCents)}</p>
                                </td>
                              )}
                              <td className="px-3 py-2 whitespace-nowrap text-[var(--brand-color-text)]">
                                {formatYuanCents(item.rebateBasisCents)} × {formatRebatePct(item.rebateRate)}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap text-[var(--brand-color-text-secondary)]">
                                {item.rebatePointsAllocated ?? 0} 绿分 / {formatBluePointsFromCents(item.cashWalletCentsAllocated ?? 0)} 蓝分
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap text-right">
                                <p className="font-medium text-[var(--brand-color-text-interactive)]">+{item.rebatePointsEarned ?? 0} 绿分</p>
                                {(item.rebatePointsClawedBack ?? 0) > 0 && (
                                  <p className="text-[var(--brand-color-error-text)]">已扣回 {item.rebatePointsClawedBack}</p>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <p className={`text-xs ${uiSurfaces.textSecondary}`}>100 绿色积分 = 1 元，收到回款且确认收货满 30 天过投诉期后解冻。</p>
                {canWriteFinance && (
                  <fieldset disabled={pointsRefundLoading} className="grid gap-3 border-t border-[var(--border-subtle)] pt-3">
                    <label className="grid min-w-0 gap-1">选择订单行
                      <select className={`min-h-11 w-full ${uiSurfaces.input}`} value={returnId}
                        onChange={event => { setReturnId(event.target.value); setQuantityInput(''); setPointsRefundMsg(''); }}>
                        <option value="">请选择</option>
                        {order.items.map((item, index) => item.id && (
                          <option key={item.id} value={item.id} disabled={returnedCount(item) >= (item.quantity ?? 0)}>
                            {index + 1}. {item.name || item.product?.name} {item.catalogNumber} {item.spec} · 已退 {returnedCount(item)}/{item.quantity}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="grid gap-1">退货数量
                      <input className={`min-h-11 ${uiSurfaces.input}`} type="number" min="1" step="1" max={remaining}
                        value={quantityInput} onChange={event => setQuantityInput(event.target.value)} />
                    </label>
                    <label className="grid gap-1">退货原因
                      <input className={`min-h-11 ${uiSurfaces.input}`} value={returnReason} onChange={event => setReturnReason(event.target.value)} />
                    </label>
                    <button type="button" className={`min-h-11 ${uiSurfaces.buttonDanger}`} disabled={!returnId || !quantityInput}
                      onClick={() => void refundPoints()}>退货并冲回积分</button>
                  </fieldset>
                )}
                {selectedLine && <p className={uiSurfaces.textSecondary}>
                  本行分摊 {formatBluePointsFromCents(selectedLine.cashWalletCentsAllocated ?? 0)} 蓝分 · {selectedLine.rebatePointsAllocated ?? 0} 绿分，可退 {remaining} 件
                </p>}
                {pointsRefundMsg && <p role="status">{pointsRefundMsg}</p>}
              </>
            ) : ((order.pointsPersonal || 0) > 0 || (order.pointsGroup || 0) > 0) ? (
              <div className={`space-y-2 rounded-lg border p-3 ${uiSurfaces.border} bg-[var(--brand-color-bg-container)]`}>
                <p className="text-xs text-[var(--text-secondary)]">原积分抵扣记录</p>
                <p className="text-sm text-[var(--text-title)]">
                  个人 {order.pointsPersonal || 0} · 课题组 {order.pointsGroup || 0}
                  · 抵扣 {formatCurrency(order.pointsDiscount || 0)}
                  {order.pointsApplied ? ' · 已扣减' : ' · 未扣减'}
                </p>
                {(order.pointsRefundedPersonal || 0) + (order.pointsRefundedGroup || 0) > 0 && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    已退回 个人 {order.pointsRefundedPersonal || 0} · 课题组 {order.pointsRefundedGroup || 0}
                  </p>
                )}
                {order.pointsApplied && canWriteFinance && (
                  <div className="flex max-w-md flex-col gap-2 sm:flex-row">
                    <input
                      type="number"
                      min={0.01}
                      step={0.01}
                      value={pointsRefundYuan}
                      onChange={(e) => setPointsRefundYuan(e.target.value)}
                      placeholder="按退款金额退积分"
                      className={`min-h-11 tabular-nums flex-1 px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                    />
                    <button
                      type="button"
                      onClick={() => void refundPoints()}
                      disabled={pointsRefundLoading}
                      className={`min-h-11 px-3 py-1.5 text-sm ${uiSurfaces.buttonPrimary} disabled:opacity-50`}
                    >
                      退积分
                    </button>
                  </div>
                )}
                {pointsRefundMsg && <p className="text-xs text-[var(--text-title)]">{pointsRefundMsg}</p>}
              </div>
            ) : (
              <div className={`rounded-lg border p-3 text-xs ${uiSurfaces.border} bg-[var(--brand-color-bg-container)] ${uiSurfaces.textSecondary}`}>
                本单创建于双钱包上线前，未记录商品档位与逐行返利快照（蓝色积分已用 0 · 绿色积分已用 0 · 本单应返 0 绿分）。
              </div>
            )}
          </section>

          {/* Line items section (explicit save, no blur auto-submit, delete & catalog picker) */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>订单商品明细</h3>
                {unsavedItems && (
                  <span className={uiSurfaces.badgeWarning}>
                    有未保存修改
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {editableLines && (
                  <button
                    type="button"
                    onClick={() => setAddingToOrder((open) => !open)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs ${uiSurfaces.button}`}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    添加产品
                  </button>
                )}
                {unsavedItems && editableLines && (
                  <>
                    <button
                      type="button"
                      disabled={pendingEdits > 0}
                      onClick={() => setOrderItems(order.items)}
                      className={`px-3 py-1.5 text-xs ${uiSurfaces.buttonGhost}`}
                    >
                      撤销修改
                    </button>
                    <button
                      type="button"
                      disabled={pendingEdits > 0}
                      onClick={() => void persistItems(orderItems)}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs ${uiSurfaces.buttonPrimary}`}
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      {pendingEdits > 0 ? '保存中…' : '保存商品明细'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {addingToOrder && editableLines && (
              <AdminOrderProductPicker
                compact
                onSelect={handleAppendPickedLine}
                onClose={() => setAddingToOrder(false)}
              />
            )}

            <div className="overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-panel)]">
              {orderItems.length === 0 ? (
                <p className={`px-4 py-6 text-center text-sm ${uiSurfaces.textSecondary}`}>当前订单暂无商品行</p>
              ) : orderItems.map((item, i) => {
                const name = item.name || item.product?.name || '未知产品';
                const brand = item.brand || item.product?.brand || '';
                const catalogNumber = item.catalogNumber || item.product?.catalogNumber || '';
                const shippedQty = item.shippedQty ?? 0;

                return (
                  <div key={item.id ?? `${catalogNumber}-${i}`} className="border-b border-[var(--border-subtle)] px-4 py-3.5 last:border-0">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-active)] text-[var(--text-interactive)]">
                          <Package className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-medium text-[var(--text-title)]">{name}</p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {[brand, catalogNumber, item.spec].filter(Boolean).join(' · ') || '—'}
                            {shippedQty > 0 ? ` · 已发货 ${shippedQty}` : ''}
                          </p>
                        </div>
                      </div>
                      {editableLines && (
                        <button
                          type="button"
                          disabled={orderItems.length <= 1 || shippedQty > 0}
                          onClick={() => setOrderItems(orderItems.filter((_, idx) => idx !== i))}
                          title={shippedQty > 0 ? '已发货商品行不能删除' : orderItems.length <= 1 ? '至少保留一项商品' : '移除此商品行'}
                          aria-label={`移除商品 ${name}`}
                          className="inline-flex min-h-8 min-w-8 items-center justify-center rounded text-[var(--brand-color-text-secondary)] hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <label className="text-xs text-[var(--text-secondary)]">
                        单价
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          disabled={!editableLines}
                          value={item.price ?? 0}
                          onChange={(e) => {
                            const parsed = Number(e.target.value);
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], price: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 };
                            setOrderItems(updated);
                          }}
                          className={`mt-1 w-full px-2.5 py-1.5 text-sm tabular-nums ${uiSurfaces.input} disabled:opacity-60`}
                        />
                      </label>
                      <label className="text-xs text-[var(--text-secondary)]">
                        数量
                        <input
                          type="number"
                          min="1"
                          step="1"
                          disabled={!editableLines}
                          value={item.quantity ?? 1}
                          onChange={(e) => {
                            const parsed = Number.parseInt(e.target.value, 10);
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], quantity: Number.isInteger(parsed) && parsed > 0 ? parsed : 1 };
                            setOrderItems(updated);
                          }}
                          className={`mt-1 w-full px-2.5 py-1.5 text-sm tabular-nums ${uiSurfaces.input} disabled:opacity-60`}
                        />
                      </label>
                      <label className="text-xs text-[var(--text-secondary)]">
                        货期
                        <input
                          type="text"
                          disabled={!editableLines}
                          value={item.leadTime || ''}
                          onChange={(e) => {
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], leadTime: e.target.value };
                            setOrderItems(updated);
                          }}
                          placeholder="如：3-5个工作日"
                          className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input} disabled:opacity-60`}
                        />
                      </label>
                    </div>
                    {item.customerSupplyConditions && (
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">供货条件：{item.customerSupplyConditions}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                      <span className={
                        !dual || !item.marginTier
                          ? 'sr-only'
                          : item.marginTier === 'BELOW_T1_RISK'
                            ? 'font-medium text-[var(--brand-color-error-text)]'
                            : item.marginTier === 'DATA_MISSING_COST'
                              ? 'text-[var(--brand-color-warning-text)]'
                              : uiSurfaces.textSecondary
                      }>
                        {dual && item.marginTier
                          ? item.marginTier === 'BELOW_T1_RISK'
                            ? '毛利触底 · 0 绿分'
                            : item.marginTier === 'DATA_MISSING_COST'
                              ? `缺成本 · +${item.rebatePointsEarned ?? 0} 绿分`
                              : `档位 ${item.marginTier}${order.canSeeCostAndMargin && item.realTimeMarginBps != null ? ` · 毛利 ${(item.realTimeMarginBps / 100).toFixed(1)}%` : ''}${item.rebateRate != null ? ` · 返 ${formatRebatePct(item.rebateRate)}` : ''} · +${item.rebatePointsEarned ?? 0} 绿分`
                          : ''}
                      </span>
                      <span className="ml-auto font-medium text-[var(--text-secondary)]">
                        行小计 {formatCurrency((item.price || 0) * (item.quantity || 1))}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Fee adjustments & accurate amount breakdown */}
          <section className={`space-y-3 rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.toolbar}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>费用构成与金额调整</h3>
              {canAdjustAmount && !archivedTab && !['completed', 'cancelled', 'closed'].includes(order.status) && !(normalizeOrderPaymentMethod(order.paymentMethod) === 'alipay' && order.paidAt) && (
                <button
                  type="button"
                  onClick={() => setAddingAdjustment((open) => !open)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs ${uiSurfaces.button}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加费用/优惠
                </button>
              )}
            </div>

            <dl className="space-y-1.5 text-sm tabular-nums">
              <div className="flex justify-between">
                <dt className="text-[var(--text-secondary)]">商品小计</dt>
                <dd className="font-medium text-[var(--text-title)]">{formatCurrency(currentItemsSubtotal)}</dd>
              </div>
              {(order.adjustments ?? []).map((adj) => (
                <div key={adj.id} className="flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">
                    {adj.label}
                    <span className="ml-1.5 text-xs opacity-75">({ADJUSTMENT_TYPE_LABELS[adj.type] || adj.type})</span>
                  </dt>
                  <dd className="flex items-center gap-2 font-medium text-[var(--text-title)]">
                    <span>{adj.amount >= 0 ? `+${formatCurrency(adj.amount)}` : formatCurrency(adj.amount)}</span>
                    {canAdjustAmount && !archivedTab && !['completed', 'cancelled', 'closed'].includes(order.status) && !['points_redeem', 'rebate_points_redeem', 'cash_wallet_redeem'].includes(adj.type) && (
                      <button
                        type="button"
                        disabled={savingAdjustment}
                        onClick={() => void deleteAdjustment(adj.id)}
                        title="删除调整项"
                        aria-label={`删除调整 ${adj.label}`}
                        className="text-xs text-[var(--brand-color-error-text)] hover:underline disabled:opacity-50"
                      >
                        删除
                      </button>
                    )}
                  </dd>
                </div>
              ))}
              {(!order.adjustments || order.adjustments.length === 0) && adjustmentTotal !== 0 && (
                <div className="flex justify-between">
                  <dt className="text-[var(--text-secondary)]">费用/优惠调整合计</dt>
                  <dd className="font-medium text-[var(--text-title)]">
                    {adjustmentTotal >= 0 ? `+${formatCurrency(adjustmentTotal)}` : formatCurrency(adjustmentTotal)}
                  </dd>
                </div>
              )}
              {pointsDiscount > 0 && (
                <div className="flex justify-between text-[var(--brand-color-success-text)]">
                  <dt>积分抵扣</dt>
                  <dd className="tabular-nums">{dual
                    ? `${formatBluePointsFromCents(order.cashWalletCentsUsed ?? 0)} 蓝分 · ${order.rebatePointsUsed ?? 0} 绿分`
                    : `-${formatCurrency(pointsDiscount)}`}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-base font-medium">
                <dt className="text-[var(--text-title)]">订单总计</dt>
                <dd className="text-[var(--text-interactive)]">{formatCurrency(displayedGrandTotal)}</dd>
              </div>
            </dl>

            {addingAdjustment && (
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-3 sm:grid-cols-2">
                <label className="text-xs text-[var(--text-secondary)]">
                  类型
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value)}
                    className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                  >
                    {ADJUSTMENT_TYPES.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-[var(--text-secondary)]">
                  名称
                  <input
                    type="text"
                    value={adjLabel}
                    onChange={(e) => setAdjLabel(e.target.value)}
                    placeholder="如：加急冷链运费"
                    className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <label className="text-xs text-[var(--text-secondary)]">
                  金额（元）
                  <input
                    type="number"
                    step="0.01"
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    placeholder="如：50 或 -20"
                    className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <label className="text-xs text-[var(--text-secondary)]">
                  原因备注（可选）
                  <input
                    type="text"
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="说明调价依据"
                    className={`mt-1 w-full px-2.5 py-1.5 text-sm ${uiSurfaces.input}`}
                  />
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <button
                    type="button"
                    disabled={savingAdjustment}
                    onClick={() => void submitAdjustment()}
                    className={`px-3 py-1.5 text-xs ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                  >
                    {savingAdjustment ? '提交中…' : '确认添加调整'}
                  </button>
                  <button
                    type="button"
                    disabled={savingAdjustment}
                    onClick={() => setAddingAdjustment(false)}
                    className={`px-3 py-1.5 text-xs ${uiSurfaces.buttonGhost} ${workbenchControl}`}
                  >
                    取消
                  </button>
                </div>
              </div>
            )}
          </section>

          {order.notes && (
            <div>
              <p className="mb-1 text-xs text-[var(--text-secondary)]">备注</p>
              <p className="rounded-lg bg-[var(--surface-panel-muted)] p-3 text-sm text-[var(--text-title)]">{order.notes}</p>
            </div>
          )}
            </div>
          )}

          {activeTab === 'logistics' && (
            <div className="space-y-4">
              {archivedTab ? (
                <section aria-label="已归档发货记录" className={`space-y-2 rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
                  <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>历史发货记录</h3>
                  {order.shipments?.length ? (
                    <ShipmentPanel order={order} orderItems={orderItems} fetchData={fetchData} canWriteOrders={false} />
                  ) : (
                    <p className={`text-sm ${uiSurfaces.textSecondary}`}>该已归档订单暂无发货记录。</p>
                  )}
                </section>
              ) : (
                <>
                  <ShipmentPanel order={order} orderItems={orderItems} fetchData={fetchData} canWriteOrders={canWriteOrders} />
                  {['confirmed', 'partially_shipped', 'shipped', 'completed', 'cancelled', 'closed'].includes(order.status) && (
                    <FulfillmentPanel
                      key={order.id}
                      orderId={order.id}
                      canWrite={permissions?.includes('orders.write') === true}
                      stepUp={beginMfaStepUp}
                      onUpdated={async () => { await fetchData(); }}
                      defaultOpen
                    />
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'timeline' && (
            <div className="space-y-4">
              <div className={`flex flex-wrap gap-3 rounded-[var(--brand-border-radius-lg)] p-3.5 text-sm ${uiSurfaces.toolbar}`}>
                {permissions?.includes('orders.read') && (
                  <Link href={`/admin/after-sales?orderId=${encodeURIComponent(order.id)}`} className={`font-medium underline ${uiSurfaces.textInteractive}`}>
                    查看本单售后
                  </Link>
                )}
                {permissions?.includes('finance.read') && (
                  <Link href={`/admin/finance?orderId=${encodeURIComponent(order.id)}`} className={`font-medium underline ${uiSurfaces.textInteractive}`}>
                    查看本单票款
                  </Link>
                )}
                {permissions?.includes('purchases.read') && ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(order.status) && (
                  <Link href={`/admin/purchases?orderId=${encodeURIComponent(order.id)}`} className={`font-medium underline ${uiSurfaces.textInteractive}`}>
                    查看本单采购
                  </Link>
                )}
              </div>

              {order.events && order.events.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--text-secondary)]">操作日志</p>
                  <div className="space-y-2">
                    {order.events.map((event) => (
                      <div key={event.id} className="rounded-lg border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] p-3 text-xs">
                        <div className="mb-1 flex flex-col justify-between gap-1 text-[var(--brand-color-info-text)] sm:flex-row">
                          <span className="break-all font-medium">{event.actorEmail || event.type}</span>
                          <span className="whitespace-nowrap tabular-nums">{new Date(event.createdAt).toLocaleString('zh-CN')}</span>
                        </div>
                        {event.message && (
                          <div className="break-words text-[var(--brand-color-text)]">
                            {event.type === 'organization_order_approved' ? '客户单位已通过当时版本的内部审核。' : event.message}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无操作日志。</p>
              )}
            </div>
          )}
        </div>
      )}
    </AdminDrawer>
  );
}

function MerchantOrderApproval({
  intent,
  stale,
  submitting,
  disabled,
  onConfirm,
  onClose,
}: {
  intent: OrderApprovalIntent;
  stale: boolean;
  submitting: boolean;
  disabled: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { action, snapshot } = intent.preview;
  const title = action === 'send_quote' ? '确认发送报价'
    : intent.via === 'quote' ? '确认接单并通知客户' : '确认 Libereal 接单';
  const payment = formatOrderPaymentMethod(snapshot.paymentMethod ?? '') || '付款方式待确认';
  return (
    <section aria-label="订单确认明细" className="space-y-2 rounded-lg border border-[var(--focus-ring)] bg-[var(--surface-panel)] p-4 text-sm text-[var(--text-title)]">
      <p className="font-medium">{title} · 订单 {snapshot.orderId}</p>
      <p>客户 {snapshot.customerEmail}{snapshot.organizationId && ` · 组织 ${snapshot.organizationId}`}</p>
      <p>收款方 {snapshot.payee} · {payment}</p>
      {snapshot.paidAt && <p>已付款 {new Date(snapshot.paidAt).toLocaleString('zh-CN')}</p>}
      {snapshot.alipay && <p>支付宝 {formatCurrency(snapshot.alipay.amount)} · {snapshot.alipay.tradeNo || snapshot.alipay.outTradeNo}</p>}
      {snapshot.credit && (
        <p>
          {snapshot.credit.debtorId && `授信客户 ${snapshot.credit.debtorId} ·`}
          {snapshot.credit.paymentTermDays != null && `账期 ${snapshot.credit.paymentTermDays} 天`}
          {snapshot.credit.availableAmount != null && ` · 可用授信 ${formatCurrency(snapshot.credit.availableAmount)}`}
          {snapshot.credit.status && ` · ${CREDIT_STATUS_LABELS[snapshot.credit.status] || snapshot.credit.status}`}
        </p>
      )}
      {snapshot.recipient && (
        <p>
          收货信息 {[snapshot.recipient.name, snapshot.recipient.institution, snapshot.recipient.phone, snapshot.recipient.address].filter(Boolean).join(' · ')}
        </p>
      )}
      <ul className="space-y-1">
        {snapshot.lines.map((line) => (
          <li key={line.id}>
            {[line.brand, line.name, line.catalogNumber, line.spec].filter(Boolean).join(' · ')}，{formatCurrency(line.unitPrice)} × {line.quantity}{line.unit}
            {line.leadTime && <p>货期 {line.leadTime}</p>}
            {line.conditions && <p>{line.conditions}</p>}
          </li>
        ))}
      </ul>
      <p>商品金额 {formatCurrency(snapshot.subtotal)}</p>
      {snapshot.adjustments.map((row) => <p key={row.id}>{row.label} {formatCurrency(row.amount)}</p>)}
      {snapshot.pointsDiscount > 0 && <p>积分抵扣 {formatCurrency(snapshot.pointsDiscount)}</p>}
      <p className="font-medium">订单合计 {formatCurrency(snapshot.total)}</p>
      {stale && <p role="alert" className="text-[var(--brand-color-warning-text)]">订单明细已更新，请关闭后重新核对。</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={stale || submitting || disabled} onClick={onConfirm}
          className={`rounded-lg px-3 py-2 text-white disabled:opacity-50 ${uiSurfaces.buttonPrimary}`}>
          {title}
        </button>
        <button type="button" onClick={onClose} className={`rounded-lg px-3 py-2 ${uiSurfaces.buttonGhost}`}>关闭明细</button>
      </div>
    </section>
  );
}
