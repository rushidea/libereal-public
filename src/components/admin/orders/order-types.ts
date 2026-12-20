import { isAdminMfaStepUpResponse } from '@/components/admin/AdminMfaStepUpDialog';
import { adminErrorMessage } from '@/components/admin/workbench';
import { adminPermissionErrorMessage } from '@/data/admin-permission-message';
import { isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import type { AlipayPaymentSummary } from '@/data/alipay-payment';
import type { ShipmentHistory, ShipmentSuggestedBatch } from '@/components/admin/orders/ShipmentPanel';
import type { SfDisplayStage } from '@/lib/sf-express/types';
import type { MerchantOrderApprovalPreview } from '@/lib/order-approval';
import { commerceLineWarningList } from '@/lib/commerce-line-review';
import type { OrderCreditReviewBadge, OrderCreditReviewSummary } from '@/lib/credit-summary';
import { isAutoCloseableOrderStatus } from '@/lib/order-domain';
import { orderStatusRequiresFinanceWrite } from '@/lib/order-finance-access';
import { Check, Clock, Package, Archive } from 'lucide-react';
import type { ComponentType } from 'react';

export interface AdminOrderAdjustment {
  id: string;
  type: string;
  label: string;
  amount: number;
  reason?: string | null;
  createdBy?: string | null;
  createdAt?: string;
}

export interface AdminOrderAddressSnapshot {
  id?: string;
  name?: string | null;
  phone?: string | null;
  address?: string | null;
  institution?: string | null;
}

export interface AdminOrderRebateSettlement {
  status: 'not_credited' | 'pending' | 'settled' | 'clawed_back';
  reason: string | null;
  receivedAt: string | null;
  unlockAt: string | null;
}

export interface AdminOrderItem {
  marginTier?: string | null;
  realTimeMarginBps?: number | null;
  resolvedUnitCostCents?: number | null;
  rebateRate?: number | null;
  redemptionCapRate?: number | null;
  rebateBasisCents?: number | null;
  promoGroupId?: string | null;
  rebatePointsAllocated?: number;
  cashWalletCentsAllocated?: number;
  lineCashPaidCents?: number;
  rebatePointsEarned?: number;
  rebatePointsRefunded?: number;
  cashWalletCentsRefunded?: number;
  rebatePointsClawedBack?: number;
  returnedQuantity?: number;
  customerSupplyConditions?: string | null;
  id?: string;
  productId?: string;
  variantId?: string | null;
  isQuickOrder?: boolean;
  name?: string;
  brand?: string;
  catalogNumber?: string;
  spec?: string;
  unit?: string | null;
  quantity?: number;
  shippedQty?: number;
  inventoryAccountId?: string;
  supplierBackorderQty?: number;
  suggestedBatchAllocations?: ShipmentSuggestedBatch[];
  price?: number;
  leadTime?: string;
  customerLeadTime?: string | null;
  actualLeadTime?: string | null;
  available?: boolean;
  confirmed?: boolean;
  product?: {
    id?: string;
    name?: string;
    brand?: string;
    catalogNumber?: string;
    promotionalPrice?: number;
    price?: number;
  };
}

export interface AdminOrderLogisticsSummary {
  parcelCount: number;
  shipmentCount: number;
  latestCarrier: string | null;
  latestTrackingNumber: string | null;
  latestRoute: string | null;
  latestStatus: string | null;
  latestTrackingStage?: SfDisplayStage | null;
  hasException: boolean;
}

export interface AdminOrderRecord {
  cashWalletCentsUsed?: number;
  cashWalletCentsRefunded?: number;
  rebatePointsUsed?: number;
  rebatePointsRefunded?: number;
  rebatePointsEarned?: number;
  rebatePointsClawedBack?: number;
  rebatePointsPolicyVersion?: string | null;
  rebateSettlement?: AdminOrderRebateSettlement | null;
  canSeeCostAndMargin?: boolean;
  id: string;
  inquiryId?: string | null;
  inquiryOrderSeq?: number | null;
  name: string;
  email: string;
  phone: string;
  institution: string;
  department?: string;
  items: AdminOrderItem[];
  subtotal: number;
  adjustmentTotal?: number;
  total: number;
  status: string;
  createdAt: string;
  archivedAt?: string | null;
  paymentMethod?: string;
  invoiceTitle?: string | null;
  invoiceTaxId?: string | null;
  paidAt?: string | null;
  receivable?: { id: string; amount: number; status: string; dueAt?: string | null; paidAt?: string | null } | null;
  payment?: AlipayPaymentSummary | null;
  addressSnapshot?: AdminOrderAddressSnapshot | null;
  adjustments?: AdminOrderAdjustment[];
  leadTime?: string;
  notes?: string;
  quoteSent?: boolean;
  quoteSentAt?: string;
  quoteConfirmed?: boolean;
  acceptedAt?: string | null;
  approvalPreview?: MerchantOrderApprovalPreview | null;
  events?: Array<{ id: string; type: string; actorEmail?: string; message?: string; createdAt: string }>;
  shipments?: ShipmentHistory[];
  userDepartment?: string;
  pointsPersonal?: number;
  pointsGroup?: number;
  pointsDiscount?: number;
  pointsApplied?: boolean;
  pointsRefundedPersonal?: number;
  pointsRefundedGroup?: number;
  detailLoaded?: boolean;
  pendingCatalogRepricing?: { inquiryId: string; quoteId: string; orderId: string; proposalHash: string } | null;
  creditReview?: OrderCreditReviewBadge | OrderCreditReviewSummary | null;
  logisticsSummary?: AdminOrderLogisticsSummary | null;
}

export type BeginAdminMfaStepUp = (action: (grantToken: string) => Promise<void>) => Promise<void>;
export type CommerceWarnings = NonNullable<ReturnType<typeof commerceLineWarningList>>;

export type OrderConfirmationRequest = {
  title: string;
  description: string;
  confirmLabel?: string;
  tone?: 'default' | 'danger';
  action: () => void | Promise<void>;
};

export const ORDER_STATUS_CONFIG: Record<string, { label: string; color: string; icon: ComponentType<{ className?: string }> }> = {
  unpaid: { label: '未付款', color: 'border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]', icon: Clock },
  pending: { label: '待确认', color: 'border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]', icon: Clock },
  confirmed: { label: '已确认', color: 'border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]', icon: Check },
  partially_shipped: { label: '部分发货', color: 'border border-purple-200 bg-purple-100 text-purple-700 dark:border-purple-700/60 dark:bg-purple-950/60 dark:text-purple-200', icon: Package },
  shipped: { label: '已发货', color: 'border border-purple-200 bg-purple-100 text-purple-700 dark:border-purple-700/60 dark:bg-purple-950/60 dark:text-purple-200', icon: Package },
  completed: { label: '已完成', color: 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]', icon: Check },
  cancelled: { label: '已取消', color: 'border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)]', icon: Archive },
  closed: { label: '关闭', color: 'border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-neutral-bg)] text-[var(--brand-color-text-secondary)]', icon: Archive },
};

export function formatCurrency(price: number): string {
  const safe = Number.isFinite(price) ? price : 0;
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(safe);
}

export function inferOpenReceivable(order: AdminOrderRecord): boolean {
  if (order.receivable) return order.receivable.status === 'open' || order.receivable.status === 'overdue';
  if (order.receivable === null) return false;
  return isPostDeliveryPaymentMethod(order.paymentMethod)
    && ['confirmed', 'partially_shipped', 'shipped'].includes(order.status);
}

export function isPaymentMethodLocked(order: AdminOrderRecord): boolean {
  return Boolean(
    order.paidAt
    || order.payment?.outTradeNo
    || !isAutoCloseableOrderStatus(order.status)
    || inferOpenReceivable(order),
  );
}

export function paymentMethodLockReason(order: AdminOrderRecord): string | null {
  if (order.paidAt || order.payment?.outTradeNo) return '已经产生支付记录，付款方式已锁定。';
  if (inferOpenReceivable(order)) return '订单已占用授信账期，付款方式已锁定。';
  if (!isAutoCloseableOrderStatus(order.status)) return '订单确认后付款方式已锁定。';
  return null;
}

export function canApplyOrderStatus(permissions: string[] | null, order: AdminOrderRecord, nextStatus: string): boolean {
  if (!permissions) return true;
  const needsFinance = orderStatusRequiresFinanceWrite({
    currentStatus: order.status,
    nextStatus,
    paymentMethod: order.paymentMethod,
    hasOpenReceivable: inferOpenReceivable(order),
  });
  return permissions.includes(needsFinance ? 'finance.write' : 'orders.write');
}

export function chineseOrFallback(error: unknown, fallback: string): string {
  return typeof error === 'string' && /[\u4e00-\u9fff]/.test(error) ? error : fallback;
}

export function orderActionErrorMessage(data: { error?: string; requiredPermission?: string; orderId?: unknown }): string {
  if (data.requiredPermission || data.error === 'Forbidden') {
    return adminPermissionErrorMessage(data.error, data.requiredPermission);
  }
  const target = typeof data.orderId === 'string' && data.orderId ? `订单 ${data.orderId} ` : '';
  const messages: Record<string, string> = {
    ALIPAY_PAYMENT_REQUIRED: '支付宝订单尚未付款，不能确认订单。',
    PAID_ORDER_REFUND_REQUIRED: '支付宝订单已经付款，取消或关闭前需要先办理退款。',
    ALIPAY_RECEIPT_PENDING_REVIEW: '已记录本次请求。原支付宝到账等待财务核对，订单状态保留。',
    ORDER_ARCHIVE_BLOCKED: `${target}尚未完成或仍有未结应收款，不能归档；未完成订单请先完成、取消或使用「取消并归档」。`,
    ORDER_ITEMS_LOCKED: '订单已确认或已发起支付，不能再修改商品明细；如需调价请使用「费用构成与金额调整」。',
    DUAL_WALLET_ORDER_ITEMS_LOCKED: '该订单的积分钱包状态已锁定或无法重算，不能直接修改商品明细；请使用「费用构成与金额调整」或取消后重新下单。',
    DUAL_WALLET_REDEEM_CAP_EXCEEDED: '当前折扣已导致已用绿色积分超过新毛利上限，请先取消/退回积分或改走售后处理。',
    DUAL_WALLET_RECALC_CONFLICT: '订单积分状态已变化，请刷新后重试。',
    INVALID_ORDER_AMOUNT: '订单金额无效，请检查商品价格和数量。',
    PAYMENT_METHOD_LOCKED: '订单已确认、已支付或存在未结应收款，付款方式已锁定。',
    PAYMENT_METHOD_REQUIRED: '请先选择有效的付款方式（对公转账、锐竞、喀斯玛或支付宝）后再确认订单，已有付款方式不能清空。',
    INVALID_ORDER_TRANSITION: '当前订单状态不允许执行该操作。',
    INVALID_STATUS_TRANSITION: '当前订单状态不允许执行该操作。',
    ORDER_AMOUNT_LOCKED: '订单已付款、已关闭或存在未结约束，当前金额调整已锁定。',
    INVALID_ADJUSTMENT: '费用/优惠调整信息无效，请填写名称和有效金额。',
    ADJUSTMENT_NOT_FOUND: '未找到该条费用调整记录，请刷新后重试。',
    POINTS_REFUND_FAILED: '积分没有退回，订单状态未更改。请稍后重试。',
    CREDIT_LIMIT_EXCEEDED: '客户可用授信额度不足，无法确认接单；请先由财务调高永久/临时额度，或改选支付宝付款。',
    CREDIT_ACCOUNT_SUSPENDED: '客户授信账户当前已暂停或处于逾期限制状态，无法按账期确认接单。',
    CREDIT_USER_NOT_FOUND: '未找到订单对应的客户授信账户，请核对客户信息后再确认。',
    QUOTE_REPRICE_REQUIRED: '商品价格已变化，请先完成原订单价格复核后再确认。',
    INSUFFICIENT_AVAILABLE_INVENTORY: '可用库存不足，暂时无法确认订单。',
    'Admin MFA required': '请先完成管理员身份确认后再执行订单确认。',
    'Recent MFA verification required': '请先完成管理员身份确认后再执行订单确认。',
    'Admin authenticator policy required': '请先完成验证器身份策略校验后再执行订单确认。',
    'Admin MFA state unavailable': '暂时无法确认身份验证状态，请稍后重试。',
  };
  return messages[data.error || ''] || adminErrorMessage(data.error, { fallback: '操作失败' });
}

export function withdrawOrderErrorMessage(error: unknown, orderId: unknown): string {
  const code = typeof error === 'string' ? error : '';
  const target = typeof orderId === 'string' && orderId ? `订单 ${orderId}` : '所选订单';
  const messages: Record<string, string> = {
    PAID_ORDER_REFUND_REQUIRED: `${target}已经付款，需要先办理退款。本次没有改动任何订单。`,
    ALIPAY_RECEIPT_PENDING_REVIEW: `已记录${target}的移除请求。请在票款页面核对原支付宝到账。`,
    ORDER_DELETE_BLOCKED: `${target}已发货或已完成，不能移除。请保留订单记录。本次没有改动任何订单。`,
    ORDER_NOT_FOUND: '有订单不存在或已被处理，请刷新后重试。本次没有改动任何订单。',
    POINTS_REFUND_FAILED: '积分未能退回，订单未移除。请刷新后重试。',
    CREDIT_ACCOUNT_NOT_FOUND: '找不到对应的授信账户，订单未移除。请先核对客户授信。',
    CREDIT_RESERVATION_REVIEW_REQUIRED: `请先核对${target}原有的授信预占流水。`,
    Forbidden: '取消并归档占用授信的订单需要财务权限（finance.write）。',
    'Admin MFA required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Recent MFA verification required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Admin authenticator policy required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Admin MFA state unavailable': '暂时无法确认身份，请稍后重试。订单未改动。',
  };
  return messages[code] || '取消并归档失败，请稍后重试。';
}

export function normalizeOrderItemsSnapshot(items: AdminOrderItem[]) {
  return items.map((item) => ({
    id: item.id ?? null,
    productId: item.productId ?? null,
    variantId: item.variantId ?? null,
    name: item.name ?? '',
    brand: item.brand ?? '',
    catalogNumber: item.catalogNumber ?? '',
    spec: item.spec ?? '',
    unit: item.unit ?? '',
    price: item.price ?? 0,
    quantity: item.quantity ?? 1,
    leadTime: item.leadTime ?? '',
  }));
}

export function hasUnsavedOrderItems(saved: AdminOrderItem[], draft: AdminOrderItem[]): boolean {
  return JSON.stringify(normalizeOrderItemsSnapshot(saved)) !== JSON.stringify(normalizeOrderItemsSnapshot(draft));
}

export function withOrderDetail(summary: AdminOrderRecord, detail: Partial<AdminOrderRecord>): AdminOrderRecord {
  return {
    ...summary,
    id: detail.id ?? summary.id,
    email: detail.email ?? summary.email,
    createdAt: detail.createdAt ?? summary.createdAt,
    archivedAt: detail.archivedAt === undefined ? summary.archivedAt : detail.archivedAt,
    receivable: detail.receivable === undefined ? summary.receivable : detail.receivable,
    logisticsSummary: detail.logisticsSummary === undefined ? summary.logisticsSummary : detail.logisticsSummary,
    cashWalletCentsUsed: detail.cashWalletCentsUsed ?? summary.cashWalletCentsUsed,
    cashWalletCentsRefunded: detail.cashWalletCentsRefunded ?? summary.cashWalletCentsRefunded,
    rebatePointsUsed: detail.rebatePointsUsed ?? summary.rebatePointsUsed,
    rebatePointsRefunded: detail.rebatePointsRefunded ?? summary.rebatePointsRefunded,
    rebatePointsEarned: detail.rebatePointsEarned ?? summary.rebatePointsEarned,
    rebatePointsClawedBack: detail.rebatePointsClawedBack ?? summary.rebatePointsClawedBack,
    rebatePointsPolicyVersion: detail.rebatePointsPolicyVersion === undefined ? summary.rebatePointsPolicyVersion : detail.rebatePointsPolicyVersion,
    rebateSettlement: detail.rebateSettlement === undefined ? summary.rebateSettlement ?? null : detail.rebateSettlement,
    canSeeCostAndMargin: detail.canSeeCostAndMargin ?? summary.canSeeCostAndMargin,
    status: detail.status ?? summary.status,
    paidAt: detail.paidAt === undefined ? summary.paidAt : detail.paidAt,
    paymentMethod: detail.paymentMethod ?? summary.paymentMethod,
    invoiceTitle: detail.invoiceTitle === undefined ? summary.invoiceTitle : detail.invoiceTitle,
    invoiceTaxId: detail.invoiceTaxId === undefined ? summary.invoiceTaxId : detail.invoiceTaxId,
    subtotal: detail.subtotal ?? summary.subtotal,
    adjustmentTotal: detail.adjustmentTotal ?? summary.adjustmentTotal,
    total: detail.total ?? summary.total,
    quoteSent: detail.quoteSent ?? summary.quoteSent,
    quoteSentAt: detail.quoteSentAt ?? summary.quoteSentAt,
    acceptedAt: detail.acceptedAt ?? null,
    approvalPreview: detail.approvalPreview ?? null,
    pointsPersonal: detail.pointsPersonal ?? summary.pointsPersonal,
    pointsGroup: detail.pointsGroup ?? summary.pointsGroup,
    pointsDiscount: detail.pointsDiscount ?? summary.pointsDiscount,
    pointsApplied: detail.pointsApplied ?? summary.pointsApplied,
    pointsRefundedPersonal: detail.pointsRefundedPersonal ?? summary.pointsRefundedPersonal,
    pointsRefundedGroup: detail.pointsRefundedGroup ?? summary.pointsRefundedGroup,
    items: detail.items ?? [],
    events: detail.events ?? [],
    shipments: detail.shipments ?? [],
    adjustments: detail.adjustments ?? summary.adjustments ?? [],
    addressSnapshot: detail.addressSnapshot === undefined ? summary.addressSnapshot : detail.addressSnapshot,
    payment: detail.payment === undefined ? summary.payment : detail.payment,
    pendingCatalogRepricing: detail.pendingCatalogRepricing ?? null,
    creditReview: detail.creditReview === undefined ? summary.creditReview ?? null : detail.creditReview,
    name: detail.addressSnapshot?.name || summary.name,
    phone: detail.addressSnapshot?.phone || summary.phone,
    institution: detail.addressSnapshot?.institution || summary.institution,
    detailLoaded: true,
  };
}

export async function patchOrderItems(
  orderId: string,
  items: AdminOrderItem[],
  options: { confirmed?: boolean; stepUpToken?: string } = {},
): Promise<{ ok: boolean; cancelled?: boolean; mfaRequired?: boolean; message?: string; warnings?: CommerceWarnings }> {
  const { confirmed = false, stepUpToken } = options;
  const response = await fetch(`/api/orders/${orderId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items,
      ...(confirmed ? { confirmWarnings: true } : {}),
      ...(stepUpToken ? { stepUpToken } : {}),
    }),
  });
  const data = await response.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
  if (response.ok) return { ok: true };
  if (isAdminMfaStepUpResponse(response.status, data.error)) return { ok: false, mfaRequired: true };
  const warnings = response.status === 409 ? commerceLineWarningList(data) : null;
  if (warnings?.length) return { ok: false, warnings };
  return { ok: false, message: orderActionErrorMessage(data) };
}

export function canEditOrderLines(order: AdminOrderRecord, canWriteOrders: boolean): boolean {
  if (!canWriteOrders) return false;
  if (!isAutoCloseableOrderStatus(order.status)) return false;
  if (normalizeOrderPaymentMethod(order.paymentMethod) === 'alipay' && (order.paidAt || order.payment?.outTradeNo)) return false;
  return true;
}
