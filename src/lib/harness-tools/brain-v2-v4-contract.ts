import { z } from 'zod';
import { inquiryStages, orderStages, type BrainStage, type InquiryStage, type OrderStage } from './brain-contract';
import { brainEventTypes } from './brain-events';

export const V4_PROJECTION_SCHEMA_VERSION = 4 as const;

export const BRAIN_V2_EVENT_TYPE_LIST = Object.keys(brainEventTypes) as ReadonlyArray<keyof typeof brainEventTypes>;

export const BRAIN_V2_STAGE_LABELS: Readonly<Record<BrainStage, string>> = Object.freeze({
  inquiry: '待核价询价',
  pricing: '核算报价中',
  awaiting_customer: '等待客户确认',
  converted: '已转订单',
  order: '待确认接单',
  purchase: '待采购备货',
  fulfillment: '在途履约',
  finance: '待结算票款',
  after_sale: '售后处理中',
  completed: '已办结',
});

export const BRAIN_V2_ACTION_LABELS: Readonly<Record<string, string>> = Object.freeze({
  'inquiry.publish_quote': '发布客户报价',
  'inquiry.record_supplier_quote': '登记供应商书面报价',
  'order.accept': '确认接单',
  'order.adjust_amount': '调整订单金额',
  'order.cancel_or_close': '取消或关闭订单',
  'order.update_invoice_profile': '补录/更新开票抬头与税号',
  'order.update_shipping_info': '更新收货地址与联系信息',
  'order.archive_settled': '归档已结清订单',
  'purchase.create_order': '建立采购草稿',
  'purchase.set_delivery_route': '设置采购发货路径',
  'purchase.approve': '审批采购单',
  'purchase.confirm_and_pay': '确认采购并登记付款',
  'purchase.record_payment': '登记供应商付款',
  'purchase.record_offline_or_manual': '登记线下/手工采购',
  'purchase.register_order': '登记供应商已下单回执',
  'fulfillment.record_dispatch': '登记供应商直发/发运包裹',
  'fulfillment.confirm_inbound_receipt': '确认中转仓入库实收',
  'fulfillment.dispatch_from_warehouse': '中转仓二次发货',
  'fulfillment.update_parcel_tracking': '更新包裹快递单号',
  'fulfillment.sync_tracking': '同步快递物流轨迹',
  'finance.record_cash_posting': '登记客户回款核销',
  'finance.record_supplier_invoice': '登记供应商进项发票',
  'finance.set_customer_invoice_condition': '调整客户开票条件',
  'finance.record_customer_invoice': '登记并交付客户电子发票',
  'after_sale.create_case': '新建售后工单',
});

export function buildAdminPaths() {
  return {
    orderDetail: (orderId: string) => `/admin/orders?orderId=${encodeURIComponent(orderId)}`,
    orderLogistics: (orderId: string) => `/admin/orders?orderId=${encodeURIComponent(orderId)}&section=logistics`,
    orderPurchases: (orderId: string) => `/admin/purchases?orderId=${encodeURIComponent(orderId)}`,
    orderFinance: (orderId: string) => `/admin/finance?orderId=${encodeURIComponent(orderId)}`,
    orderAfterSales: (orderId: string) => `/admin/after-sales?orderId=${encodeURIComponent(orderId)}`,
    inquiryDetail: (inquiryId: string, archived = false) =>
      `/admin/inquiries?${archived ? 'tab=archived&' : ''}inquiryId=${encodeURIComponent(inquiryId)}`,
    userDetail: (userId: string) =>
      `/admin/users?userId=${encodeURIComponent(userId)}&q=${encodeURIComponent(userId)}`,
    userSearch: (query: string) => `/admin/users?q=${encodeURIComponent(query)}`,
    productSearch: (query: string) => `/admin/products?search=${encodeURIComponent(query)}`,
    suppliers: () => '/admin/suppliers',
    promotions: () => '/admin/promotions',
  };
}

export const adminPaths = buildAdminPaths();

export interface OrderAdminPaths {
  detail: string;
  logistics: string;
  purchases: string;
  finance: string;
  afterSales: string;
  customer: string | null;
}

export interface InquiryAdminPaths {
  detail: string;
  customer: string | null;
}

export interface RecommendedActionProjection {
  action: string;
  label: string;
  riskTier: 1 | 2 | 3;
  enabled: boolean;
  blockers: string[];
  expectedVersion?: string;
}

export interface OrderWorkbenchProjection {
  schemaVersion: typeof V4_PROJECTION_SCHEMA_VERSION;
  currentStage: OrderStage;
  stageLabel: string;
  hasOpenWork: boolean;
  archived: boolean;
  isPrepay: boolean;
  isPostDelivery: boolean;
  totalCents: number;
  subtotalCents: number;
  cashPostedCents: number;
  cashOutstandingCents: number | null;
  customerInvoicedCents: number;
  customerRemainingInvoiceableCents: number;
  invoiceRequired: boolean;
  invoiceConditionSatisfied: boolean;
  invoicePortalMounted: boolean;
  shortageLineCount: number;
  openPurchaseOrderCount: number;
  openAfterSaleCount: number;
  nextRecommendedActions: RecommendedActionProjection[];
  adminPaths: OrderAdminPaths;
}

export interface InquiryWorkbenchProjection {
  schemaVersion: typeof V4_PROJECTION_SCHEMA_VERSION;
  currentStage: InquiryStage;
  stageLabel: string;
  hasOpenWork: boolean;
  archived: boolean;
  convertedOrderId: string | null;
  pendingFeedbackCount: number;
  unresolvedLineCount: number;
  pricedSubtotalCents: number | null;
  nextRecommendedActions: RecommendedActionProjection[];
  adminPaths: InquiryAdminPaths;
}

export type AvailableActionSummary = {
  action: string;
  enabled: boolean;
  riskTier?: number;
  blockers?: string[];
  expectedVersion?: string;
};

const TIER1_SAFE_ACTIONS = new Set<string>(['fulfillment.sync_tracking']);
const TIER3_DEFAULT_ACTIONS = new Set<string>([
  'purchase.approve',
  'purchase.confirm_and_pay',
  'purchase.record_payment',
  'finance.record_cash_posting',
  'finance.record_customer_invoice',
  'order.adjust_amount',
  'order.cancel_or_close',
  'after_sale.approve_refund',
]);

function normalizeRiskTier(action: AvailableActionSummary): 1 | 2 | 3 {
  if (action.riskTier === 3 || TIER3_DEFAULT_ACTIONS.has(action.action)) return 3;
  if (action.riskTier === 1 || TIER1_SAFE_ACTIONS.has(action.action)) return 1;
  return 2;
}

export function yuanToCents(amount: number | null | undefined): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function computeOrderWorkbenchProjection(input: {
  orderId: string;
  status: string;
  archivedAt: Date | string | null;
  customerId?: string | null;
  isPostDelivery: boolean;
  totalYuan: number;
  subtotalYuan: number;
  principalCents: number;
  cashPostedCents: number;
  postingOutstandingCents: number | null;
  customerInvoicedCents: number;
  customerRemainingInvoiceableCents: number;
  invoiceRequired: boolean;
  invoiceConditionSatisfied: boolean;
  invoicePortalMounted: boolean;
  shortageLineCount: number;
  openPurchaseOrderCount: number;
  openFulfillmentCount: number;
  openSupplierInvoiceCount: number;
  openAfterSaleCount: number;
  hasOpenFinanceWork?: boolean;
  availableActions: ReadonlyArray<AvailableActionSummary>;
}): OrderWorkbenchProjection {
  const archived = Boolean(input.archivedAt);
  const totalCents = yuanToCents(input.totalYuan);
  const subtotalCents = yuanToCents(input.subtotalYuan);
  const cashOutstandingCents = input.postingOutstandingCents === null
    ? null
    : Math.max(0, Math.trunc(input.postingOutstandingCents));
  const cashPostedCents = Math.max(0, Math.trunc(input.cashPostedCents));
  const customerInvoicedCents = Math.max(0, Math.trunc(input.customerInvoicedCents));
  const customerRemainingInvoiceableCents = Math.max(0, Math.trunc(input.customerRemainingInvoiceableCents));

  const isTerminalStatus = ['completed', 'closed', 'cancelled'].includes(input.status);
  const fallbackOpenFinance = (cashOutstandingCents ?? 0) > 0
    || (input.invoiceRequired && customerRemainingInvoiceableCents > 0)
    || input.openSupplierInvoiceCount > 0;
  const openFinance = !['cancelled', 'closed'].includes(input.status)
    && (input.hasOpenFinanceWork !== undefined ? input.hasOpenFinanceWork : fallbackOpenFinance);
  const openPurchase = !isTerminalStatus && (input.openPurchaseOrderCount > 0 || input.shortageLineCount > 0);
  const openFulfillment = !isTerminalStatus && (
    ['partially_shipped', 'shipped'].includes(input.status) || input.openFulfillmentCount > 0
  );
  const openAfterSale = input.openAfterSaleCount > 0;
  const hasOpenWork = !archived && (!isTerminalStatus || openPurchase || openFulfillment || openFinance || openAfterSale);

  let currentStage: OrderStage;
  if (openAfterSale) currentStage = 'after_sale';
  else if (input.status === 'pending' || input.status === 'unpaid') currentStage = 'order';
  else if (openPurchase) currentStage = 'purchase';
  else if (openFulfillment) currentStage = 'fulfillment';
  else if (openFinance) currentStage = 'finance';
  else if (isTerminalStatus || archived) currentStage = 'completed';
  else currentStage = 'order';

  const priorityOrder = [
    'order.accept',
    'purchase.create_order',
    'purchase.approve',
    'purchase.confirm_and_pay',
    'purchase.register_order',
    'fulfillment.record_dispatch',
    'fulfillment.confirm_inbound_receipt',
    'fulfillment.dispatch_from_warehouse',
    'fulfillment.sync_tracking',
    'finance.record_cash_posting',
    'finance.set_customer_invoice_condition',
    'finance.record_customer_invoice',
    'finance.record_supplier_invoice',
    'order.update_invoice_profile',
    'order.archive_settled',
  ];
  const priorityMap = new Map(priorityOrder.map((name, idx) => [name, idx]));
  const nextRecommendedActions: RecommendedActionProjection[] = [...input.availableActions]
    .filter(a => a.action !== 'order.cancel_or_close' && (a.enabled || (a.action === 'order.accept' && input.status === 'pending')))
    .sort((a, b) => (priorityMap.get(a.action) ?? 999) - (priorityMap.get(b.action) ?? 999))
    .slice(0, 6)
    .map(a => ({
      action: a.action,
      label: BRAIN_V2_ACTION_LABELS[a.action] ?? a.action,
      riskTier: normalizeRiskTier(a),
      enabled: a.enabled,
      blockers: Array.isArray(a.blockers) ? a.blockers : [],
      ...(a.expectedVersion ? { expectedVersion: a.expectedVersion } : {}),
    }));

  const customerId = (input.customerId || '').trim();
  return {
    schemaVersion: V4_PROJECTION_SCHEMA_VERSION,
    currentStage,
    stageLabel: BRAIN_V2_STAGE_LABELS[currentStage],
    hasOpenWork,
    archived,
    isPrepay: !input.isPostDelivery,
    isPostDelivery: input.isPostDelivery,
    totalCents,
    subtotalCents,
    cashPostedCents,
    cashOutstandingCents,
    customerInvoicedCents,
    customerRemainingInvoiceableCents,
    invoiceRequired: input.invoiceRequired,
    invoiceConditionSatisfied: input.invoiceConditionSatisfied,
    invoicePortalMounted: input.invoicePortalMounted,
    shortageLineCount: Math.max(0, Math.trunc(input.shortageLineCount)),
    openPurchaseOrderCount: Math.max(0, Math.trunc(input.openPurchaseOrderCount)),
    openAfterSaleCount: Math.max(0, Math.trunc(input.openAfterSaleCount)),
    nextRecommendedActions,
    adminPaths: {
      detail: adminPaths.orderDetail(input.orderId),
      logistics: adminPaths.orderLogistics(input.orderId),
      purchases: adminPaths.orderPurchases(input.orderId),
      finance: adminPaths.orderFinance(input.orderId),
      afterSales: adminPaths.orderAfterSales(input.orderId),
      customer: customerId ? adminPaths.userDetail(customerId) : null,
    },
  };
}

export function computeInquiryWorkbenchProjection(input: {
  inquiryId: string;
  status: string;
  archivedAt: Date | string | null;
  userId?: string | null;
  convertedOrderId: string | null;
  pendingFeedbackCount: number;
  hasPendingPriceNegotiation?: boolean;
  unresolvedLineCount: number;
  hasUnresolvedPricing: boolean;
  pricedSubtotalYuan: number | null;
  availableActions: ReadonlyArray<AvailableActionSummary>;
}): InquiryWorkbenchProjection {
  const archived = Boolean(input.archivedAt);
  const isClosed = archived || ['declined', 'closed'].includes(input.status);
  let currentStage: InquiryStage;
  if (input.convertedOrderId) currentStage = 'converted';
  else if (!isClosed && (input.hasUnresolvedPricing || input.hasPendingPriceNegotiation || input.unresolvedLineCount > 0)) currentStage = 'pricing';
  else if (!isClosed && input.status === 'quote_sent') currentStage = 'awaiting_customer';
  else currentStage = 'inquiry';

  const hasOpenWork = !isClosed && (!input.convertedOrderId || input.pendingFeedbackCount > 0);
  const userId = (input.userId || '').trim();

  return {
    schemaVersion: V4_PROJECTION_SCHEMA_VERSION,
    currentStage,
    stageLabel: BRAIN_V2_STAGE_LABELS[currentStage],
    hasOpenWork,
    archived,
    convertedOrderId: input.convertedOrderId,
    pendingFeedbackCount: Math.max(0, Math.trunc(input.pendingFeedbackCount)),
    unresolvedLineCount: Math.max(0, Math.trunc(input.unresolvedLineCount)),
    pricedSubtotalCents: typeof input.pricedSubtotalYuan === 'number' && Number.isFinite(input.pricedSubtotalYuan)
      ? yuanToCents(input.pricedSubtotalYuan)
      : null,
    nextRecommendedActions: input.availableActions
      .filter(a => a.enabled)
      .map(a => ({
        action: a.action,
        label: BRAIN_V2_ACTION_LABELS[a.action] ?? a.action,
        riskTier: normalizeRiskTier(a),
        enabled: a.enabled,
        blockers: Array.isArray(a.blockers) ? a.blockers : [],
        ...(a.expectedVersion ? { expectedVersion: a.expectedVersion } : {}),
      })),
    adminPaths: {
      detail: adminPaths.inquiryDetail(input.inquiryId, archived),
      customer: userId ? adminPaths.userDetail(userId) : null,
    },
  };
}

export const v4QueueQuerySchema = z.strictObject({
  kind: z.enum(['all', 'inquiry', 'order']).default('all'),
  stage: z.enum([...inquiryStages, ...orderStages] as [BrainStage, ...BrainStage[]]).optional(),
  includeSettled: z.enum(['0', '1']).default('0'),
  limit: z.string().regex(/^(?:[1-9]\d?|100)$/).transform(Number).default(50),
  cursor: z.string().regex(/^[\w-]{1,512}$/).optional(),
});

export const v4EventsQuerySchema = z.strictObject({
  since: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/).optional(),
  cursor: z.string().regex(/^[A-Za-z0-9_-]{44,8192}$/).optional(),
  limit: z.string().regex(/^(?:[1-9]\d?|100)$/).transform(Number).default(50),
}).refine(v => Boolean(v.since) !== Boolean(v.cursor), {
  message: 'Exactly one of since or cursor is required',
});
