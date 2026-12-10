'use client';

import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  Search, Package, Archive, Ban, ChevronLeft, ChevronRight,
  Plus, Check, Clock, ClipboardList, Wallet, ShieldAlert, ExternalLink,
} from 'lucide-react';
import ProductSearchOverlayForOrder from '@/components/admin/ProductSearchOverlayForOrder';
import { CatalogRepricingFinance } from '@/components/admin/CatalogRepricingFinance';
import FulfillmentPanel from '@/components/admin/fulfillment/FulfillmentPanel';
import CarrierNoticeQueue from '@/components/admin/fulfillment/CarrierNoticeQueue';
import CustomerCreditEditor from '@/components/admin/CustomerCreditEditor';
import { AdminBatchToolbar, AdminSelectionCheckbox, useAdminBatchAction } from '@/components/admin/AdminBatchToolbar';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { isAdminMfaStepUpResponse, useAdminMfaStepUp } from '@/components/admin/AdminMfaStepUpDialog';
import { adminPermissionErrorMessage } from '@/data/admin-permission-message';
import { formatOrderPaymentMethod, isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod, ORDER_PAYMENT_METHODS } from '@/data/payment-methods';
import { orderStatusRequiresFinanceWrite } from '@/lib/order-finance-access';
import AlipayPaymentStatusView from '@/components/payment/AlipayPaymentStatus';
import type { AlipayPaymentSummary } from '@/data/alipay-payment';
import { canTransitionOrder, displayedOrderStatus, isOrderStatus } from '@/lib/order-domain';
import type { MerchantOrderApprovalPreview } from '@/lib/order-approval';
import { ADMIN_ORDER_LIST_PAGE_SIZE, toAdminOrderListSearchParams } from '@/data/admin-order-list-query';
import { commerceLineWarningList, commerceLineWarningPrompt } from '@/lib/commerce-line-review';
import {
  CREDIT_STATUS_LABELS,
  isOrderCreditReviewSummary,
  type OrderCreditReviewBadge,
  type OrderCreditReviewSummary,
} from '@/lib/credit-summary';

interface Order {
  id: string;
  name: string;
  email: string;
  phone: string;
  institution: string;
  department?: string;
  items: OrderItem[];
  subtotal: number;
  total: number;
  status: string;
  createdAt: string;
  paymentMethod?: string;
  paidAt?: string | null;
  receivable?: { id: string; amount: number; status: string; dueAt?: string | null; paidAt?: string | null } | null;
  payment?: AlipayPaymentSummary | null;
  leadTime?: string;
  notes?: string;
  quoteSent?: boolean;
  quoteSentAt?: string;
  quoteConfirmed?: boolean;
  acceptedAt?: string | null;
  approvalPreview?: MerchantOrderApprovalPreview | null;
  events?: Array<{ id: string; type: string; actorEmail?: string; message?: string; createdAt: string }>;
  shipments?: Array<{ id: string; method: string; carrier?: string; trackingNumber?: string; shippedAt?: string }>;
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
}

interface OrderItem {
  customerSupplyConditions?: string | null;
  id?: string;
  productId?: string;
  isQuickOrder?: boolean;
  name?: string;
  brand?: string;
  catalogNumber?: string;
  spec?: string;
  quantity?: number;
  shippedQty?: number;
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

type BeginAdminMfaStepUp = (action: (grantToken: string) => Promise<void>) => Promise<void>;

async function patchOrderItems(
  orderId: string,
  items: OrderItem[],
  options: { confirmed?: boolean; stepUpToken?: string } = {},
): Promise<{ ok: boolean; cancelled?: boolean; mfaRequired?: boolean; message?: string }> {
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
  const warnings = commerceLineWarningList(data);
  if (warnings && !confirmed) {
    if (!window.confirm(commerceLineWarningPrompt(warnings, '保存订单商品'))) return { ok: false, cancelled: true };
    return patchOrderItems(orderId, items, { confirmed: true, stepUpToken });
  }
  if (!response.ok) {
    if (!stepUpToken && isAdminMfaStepUpResponse(response.status, data.error)) {
      return { ok: false, mfaRequired: true };
    }
    return { ok: false, message: data.error || data.requiredPermission ? orderActionErrorMessage(data) : '保存失败' };
  }
  return { ok: true };
}

function hasUnsavedOrderItems(savedItems: OrderItem[] | undefined, draftItems: OrderItem[]): boolean {
  const baseline = Array.isArray(savedItems) ? savedItems : [];
  if (baseline.length !== draftItems.length) return true;
  return draftItems.some((draft, index) => {
    const saved = baseline[index];
    if (!saved) return true;
    return (draft.productId ?? null) !== (saved.productId ?? null)
      || (draft.name ?? '') !== (saved.name ?? '')
      || (draft.brand ?? '') !== (saved.brand ?? '')
      || (draft.catalogNumber ?? '') !== (saved.catalogNumber ?? '')
      || (draft.spec ?? '') !== (saved.spec ?? '')
      || (draft.price ?? 0) !== (saved.price ?? 0)
      || (draft.quantity ?? 1) !== (saved.quantity ?? 1)
      || (draft.leadTime ?? '') !== (saved.leadTime ?? '')
      || Boolean(draft.confirmed) !== Boolean(saved.confirmed);
  });
}

const ORDER_STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ComponentType<{ className?: string }> }> = {
  unpaid: { label: '未付款', color: 'bg-orange-100 text-orange-700', icon: Clock },
  pending: { label: '待确认', color: 'bg-yellow-100 text-yellow-700', icon: Clock },
  confirmed: { label: '已确认', color: 'bg-blue-100 text-blue-700', icon: Check },
  partially_shipped: { label: '部分发货', color: 'bg-purple-100 text-purple-700', icon: Package },
  shipped: { label: '已发货', color: 'bg-purple-100 text-purple-700', icon: Package },
  completed: { label: '已完成', color: 'bg-green-100 text-green-700', icon: Check },
  cancelled: { label: '已取消', color: 'bg-red-100 text-red-700', icon: Archive },
  closed: { label: '关闭', color: 'bg-gray-100 text-gray-600', icon: Archive },
};

function inferOpenReceivable(order: Order): boolean {
  if (order.receivable) return order.receivable.status === 'open' || order.receivable.status === 'overdue';
  if (order.receivable === null) return false;
  return isPostDeliveryPaymentMethod(order.paymentMethod)
    && ['confirmed', 'partially_shipped', 'shipped'].includes(order.status);
}

function canApplyOrderStatus(permissions: string[] | null, order: Order, nextStatus: string): boolean {
  if (!permissions) return true;
  const needsFinance = orderStatusRequiresFinanceWrite({
    currentStatus: order.status,
    nextStatus,
    paymentMethod: order.paymentMethod,
    hasOpenReceivable: inferOpenReceivable(order),
  });
  return permissions.includes(needsFinance ? 'finance.write' : 'orders.write');
}

function orderActionErrorMessage(data: { error?: string; requiredPermission?: string }): string {
  if (data.requiredPermission || data.error === 'Forbidden') {
    return adminPermissionErrorMessage(data.error, data.requiredPermission);
  }
  const messages: Record<string, string> = {
    ALIPAY_PAYMENT_REQUIRED: '支付宝订单尚未付款，不能确认订单。',
    PAID_ORDER_REFUND_REQUIRED: '支付宝订单已经付款，取消或关闭前需要先办理退款。',
    ALIPAY_RECEIPT_PENDING_REVIEW: '已记录本次请求。原支付宝到账等待财务核对，订单状态保留。',
    ORDER_ITEMS_LOCKED: '支付宝订单已经发起付款，不能再改商品。',
    INVALID_ORDER_AMOUNT: '订单金额无效，请检查商品价格和数量。',
    PAYMENT_METHOD_LOCKED: '该订单已经产生支付记录，付款方式不能修改。',
    PAYMENT_METHOD_REQUIRED: '请先选择有效的付款方式（对公转账、锐竞、喀斯玛或支付宝）后再确认订单，已有付款方式不能清空。',
    INVALID_ORDER_TRANSITION: '当前订单状态不允许执行该操作。',
    INVALID_STATUS_TRANSITION: '当前订单状态不允许执行该操作。',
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
  return messages[data.error || ''] || data.error || '操作失败';
}

function chineseOrFallback(error: unknown, fallback: string): string {
  return typeof error === 'string' && /[\u4e00-\u9fff]/.test(error) ? error : fallback;
}

function withdrawOrderErrorMessage(error: unknown, orderId: unknown): string {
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
    'Admin MFA required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Recent MFA verification required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Admin authenticator policy required': '请先完成再次确认身份，然后再取消并归档订单。',
    'Admin MFA state unavailable': '暂时无法确认身份，请稍后重试。订单未改动。',
  };
  return messages[code] || '取消并归档失败，请稍后重试。';
}

function withOrderDetail(summary: Order, detail: {
  pendingCatalogRepricing?: Order['pendingCatalogRepricing'];
  approvalPreview?: Order['approvalPreview'];
  acceptedAt?: Order['acceptedAt'];
  creditReview?: Order['creditReview'];
  items?: OrderItem[];
  events?: Order['events'];
  shipments?: Order['shipments'];
  payment?: Order['payment'];
  status?: string;
  paidAt?: string | null;
  paymentMethod?: string | null;
  subtotal?: number;
  total?: number;
  quoteSent?: boolean;
  quoteSentAt?: string | null;
  pointsPersonal?: number;
  pointsGroup?: number;
  pointsDiscount?: number;
  pointsApplied?: boolean;
  pointsRefundedPersonal?: number;
  pointsRefundedGroup?: number;
  addressSnapshot?: { name?: string | null; phone?: string | null; institution?: string | null } | null;
}): Order {
  return {
    ...summary,
    status: detail.status ?? summary.status,
    paidAt: detail.paidAt === undefined ? summary.paidAt : detail.paidAt,
    paymentMethod: detail.paymentMethod ?? summary.paymentMethod,
    subtotal: detail.subtotal ?? summary.subtotal,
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
    payment: detail.payment === undefined ? summary.payment : detail.payment,
    pendingCatalogRepricing: detail.pendingCatalogRepricing ?? null,
    creditReview: detail.creditReview === undefined ? summary.creditReview ?? null : detail.creditReview,
    name: detail.addressSnapshot?.name || summary.name,
    phone: detail.addressSnapshot?.phone || summary.phone,
    institution: detail.addressSnapshot?.institution || summary.institution,
    detailLoaded: true,
  };
}

export default function AdminOrdersPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <ClipboardList className="w-6 h-6 text-brand-600" /> 活跃订单
        </h1>
        <p className="text-sm text-gray-500 mt-1">查看和处理未付款、待确认、已确认与已发货的订单</p>
      </div>
      <Suspense fallback={<div className="flex items-center justify-center py-20"><div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full" /></div>}>
        <OrdersPanel />
      </Suspense>
    </div>
  );
}

function OrdersPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // ?view=receivable：工作台/侧边栏「待收款」入口进入的视图
  const receivableView = searchParams.get('view') === 'receivable';
  const initialOrderSearch = searchParams.get('orderId') ?? '';

  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [receivableSummary, setReceivableSummary] = useState<{ count: number; amount: number } | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState(initialOrderSearch);
  const [debouncedSearch, setDebouncedSearch] = useState(initialOrderSearch);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = ADMIN_ORDER_LIST_PAGE_SIZE;
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const [loadedOrderScope, setLoadedOrderScope] = useState('');
  const [ordersRefreshing, setOrdersRefreshing] = useState(true);
  const { pending: batchPending, run: runBatch } = useAdminBatchAction();
  const [addProductSearch, setAddProductSearch] = useState('');
  const [addingToOrder, setAddingToOrder] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [listError, setListError] = useState('');
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const { begin: beginMfaStepUp, dialog: mfaDialog } = useAdminMfaStepUp();
  const selectedIdRef = useRef<string | null>(null);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/access?view=current', { cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { permissions?: unknown } | null) => {
        if (active) setPermissions(Array.isArray(data?.permissions) ? data.permissions.filter((item): item is string => typeof item === 'string') : null);
      })
      .catch(() => { if (active) setPermissions(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    selectedIdRef.current = selectedOrder?.id ?? null;
  }, [selectedOrder]);

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(handle);
  }, [search]);

  const loadOrderDetail = useCallback(async (orderId: string, summary?: Order) => {
    const seq = ++detailRequestRef.current;
    setDetailError('');
    if (summary) {
      setSelectedOrder({ ...summary, items: [], detailLoaded: false });
      setOrderItems([]);
    }
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (seq !== detailRequestRef.current) return;
      if (!res.ok) {
        setDetailError(chineseOrFallback(data.error, '订单详情加载失败，请重试'));
        return;
      }
      if (selectedIdRef.current !== orderId && !summary) return;
      const loadedItems = Array.isArray(data.order?.items) ? data.order.items : [];
      setSelectedOrder((current) => {
        if (current?.id !== orderId) return current;
        return withOrderDetail(current, data.order ?? {});
      });
      setOrderItems(loadedItems);
    } catch (e) {
      console.error(e);
      if (seq === detailRequestRef.current) setDetailError('订单详情加载失败，请重试');
    }
  }, []);

  const openOrder = (order: Order) => {
    if (selectedOrder?.id === order.id) {
      detailRequestRef.current += 1;
      setSelectedOrder(null);
      setOrderItems([]);
      setDetailError('');
      return;
    }
    selectedIdRef.current = order.id;
    void loadOrderDetail(order.id, order);
  };

  const query = { page, pageSize, status: statusFilter, dateFrom, dateTo, receivableOpen: receivableView };
  const orderScope = toAdminOrderListSearchParams({ ...query, search }).toString();
  const requestedOrderScope = toAdminOrderListSearchParams({ ...query, search: debouncedSearch }).toString();

  const fetchData = useCallback(async () => {
    const seq = ++listRequestRef.current;
    setOrdersRefreshing(true);
    try {
      const res = await fetch(`/api/admin/orders?${requestedOrderScope}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (seq !== listRequestRef.current) return;
      if (!res.ok) {
        setLoadError(chineseOrFallback(data.error, '订单加载失败，请重试'));
        return;
      }
      setLoadError('');
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setLoadedOrderScope(requestedOrderScope);
      setTotal(typeof data.total === 'number' ? data.total : 0);
      setStatusCounts(data.statusCounts && typeof data.statusCounts === 'object' ? data.statusCounts : {});
      setReceivableSummary(data.receivableSummary ?? null);
      const openId = selectedIdRef.current;
      if (openId) await loadOrderDetail(openId);
    } catch (e) {
      console.error(e);
      if (seq === listRequestRef.current) setLoadError('订单加载失败，请重试');
    } finally {
      if (seq === listRequestRef.current) {
        setInitialLoading(false);
        setOrdersRefreshing(false);
      }
    }
  }, [loadOrderDetail, requestedOrderScope]);

  const latestOrderRefresh = useRef(fetchData);
  useEffect(() => {
    latestOrderRefresh.current = fetchData;
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    setSelectedOrders(new Set());
  }, [orderScope]);

  useEffect(() => {
    if (selectedOrder?.detailLoaded) setOrderItems(selectedOrder.items || []);
    else if (!selectedOrder) setOrderItems([]);
  }, [selectedOrder]);

  const paginatedOrders = orders;
  const readyOrderSelection = loadedOrderScope === orderScope && !ordersRefreshing && !loadError;
  const selectionPending = batchPending || Boolean(mfaDialog);
  const selectionDisabled = !readyOrderSelection || selectionPending;
  const visibleSelectedIds = readyOrderSelection ? paginatedOrders.filter((order) => selectedOrders.has(order.id)).map((order) => order.id) : [];
  const pageSelected = paginatedOrders.length > 0 && visibleSelectedIds.length === paginatedOrders.length;
  const selectPage = (checked: boolean) => setSelectedOrders(checked ? new Set(paginatedOrders.map((order) => order.id)) : new Set());
  const selectOrder = (orderId: string, checked: boolean) => {
    setSelectedOrders((current) => {
      const next = new Set(current);
      if (checked) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
  };
  const totalPages = Math.max(0, Math.ceil(total / pageSize));

  useEffect(() => {
    if (totalPages > 0 && page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    setPage(1);
  }, [receivableView]);

  async function updateOrderStatus(
    orderId: string,
    newStatus: string,
    onError?: (message: string) => void,
    stepUpToken?: string,
  ): Promise<string | null> {
    const response = await fetch(`/api/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus, ...(stepUpToken ? { stepUpToken } : {}) }),
    });
    const data = await response.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
    if (!response.ok) {
      if (!stepUpToken && isAdminMfaStepUpResponse(response.status, data.error)) {
        await beginMfaStepUp(async (grantToken) => {
          onError?.('');
          const retryMessage = await updateOrderStatus(orderId, newStatus, onError, grantToken);
          onError?.(retryMessage || '');
        });
        return null;
      }
      return orderActionErrorMessage(data);
    }
    fetchData();
    setSelectedOrder(prev => prev && prev.id === orderId ? { ...prev, status: newStatus } : prev);
    return null;
  }

  async function submitArchiveOrders(orderIds: string[], stepUpToken?: string) {
    setListError('');
    try {
      const res = await fetch('/api/admin/orders/archive', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds, action: 'archive', ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => runBatch(() => submitArchiveOrders(orderIds, grantToken)));
          return;
        }
        setListError(orderActionErrorMessage(data));
        return;
      }
      await latestOrderRefresh.current();
      setSelectedOrder(null);
      setSelectedOrders(new Set());
    } catch (e) {
      console.error(e);
      setListError('归档失败，请稍后重试。');
    }
  }

  async function archiveOrders(orderIds: string[]) {
    if (selectionDisabled || !orderIds.length || !confirm(`确定要归档 ${orderIds.length} 个订单吗？`)) return;
    await runBatch(() => submitArchiveOrders(orderIds));
  }

  async function submitDeleteOrders(orderIds: string[], stepUpToken?: string) {
    setListError('');
    try {
      const res = await fetch('/api/admin/orders/archive', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds, action: 'delete', ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; orderId?: unknown };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => runBatch(() => submitDeleteOrders(orderIds, grantToken)));
          return;
        }
        setListError(withdrawOrderErrorMessage(data.error, data.orderId));
        return;
      }
      await latestOrderRefresh.current();
      setSelectedOrder(null);
      setSelectedOrders(new Set());
    } catch (e) {
      console.error(e);
      setListError('取消并归档失败，请稍后重试。');
    }
  }

  async function deleteOrders(orderIds: string[]) {
    if (selectionDisabled || !orderIds.length || !confirm(`确定取消并归档 ${orderIds.length} 个订单吗？未发货的订单会取消，并释放预占库存、授信和已扣积分。已发货、已完成或已付款的订单不会移除。`)) return;
    await runBatch(() => submitDeleteOrders(orderIds));
  }

  async function submitAddProductToOrder(orderId: string, updatedItems: OrderItem[], newSubtotal: number, stepUpToken?: string) {
    try {
      const result = await patchOrderItems(orderId, updatedItems, { stepUpToken });
      if (!result.ok) {
        if (result.mfaRequired && !stepUpToken) {
          await beginMfaStepUp((grantToken) => submitAddProductToOrder(orderId, updatedItems, newSubtotal, grantToken));
          return;
        }
        if (!result.cancelled) alert(result.message || '保存失败');
        return;
      }
      setOrderItems(updatedItems);
      setSelectedOrder(prev => prev && prev.id === orderId ? { ...prev, items: updatedItems, subtotal: newSubtotal, approvalPreview: null } : prev);
      setAddProductSearch('');
      setAddingToOrder(false);
      fetchData();
    } catch (e) { console.error(e); }
  }

  async function handleAddProductToOrder(product: { id?: string; name: string; brand: string; catalogNumber: string; spec?: string; price?: number; promotionalPrice?: number }) {
    if (!selectedOrder) return;
    const newItem: OrderItem = {
      productId: product.id,
      name: product.name,
      brand: product.brand,
      catalogNumber: product.catalogNumber,
      spec: product.spec,
      price: product.promotionalPrice ?? product.price ?? 0,
      quantity: 1,
      leadTime: '',
      confirmed: false,
    };
    const updatedItems = [...orderItems, newItem];
    const newSubtotal = updatedItems.reduce((sum, it) => sum + (it.price || 0) * (it.quantity || 1), 0);
    await submitAddProductToOrder(selectedOrder.id, updatedItems, newSubtotal);
  }

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

  if (initialLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin w-8 h-8 border-2 border-brand-500 border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <CarrierNoticeQueue/>
      <div className="flex flex-wrap gap-4 items-center justify-between">
        <div className="flex gap-2 items-center flex-wrap w-full lg:w-auto">
          <div className="relative w-full sm:w-auto">
            <Search className="w-4 h-4 text-gray-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input type="text" placeholder="搜索订单..."
              value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}
              className="pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 w-full sm:w-64 text-gray-900" />
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="text-sm text-gray-500">从</span>
            <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(1); }}
              className="px-2 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 min-w-36" />
            <span className="text-sm text-gray-500">至</span>
            <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(1); }}
              className="px-2 py-2 border border-gray-200 rounded-lg text-sm text-gray-900 min-w-36" />
            {(dateFrom || dateTo) && (
              <button onClick={() => { setDateFrom(''); setDateTo(''); setPage(1); }}
                className="px-2 py-1.5 text-xs text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded">
                清除
              </button>
            )}
          </div>
          <button onClick={() => router.push('/admin/orders/archived')}
            className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-sm font-medium flex items-center gap-1.5">
            <Package className="w-4 h-4" /> 已归档
          </button>
        </div>
        {receivableView && (
          <div className="flex items-center gap-3 flex-wrap rounded-xl px-4 py-3 bg-brand-50/60 border border-brand-100">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-gray-800">
              <Wallet className="w-4 h-4 text-brand-600" /> 待收款视图
            </span>
            <span className="text-sm text-gray-600">
              共 <b className="text-gray-900">{receivableSummary?.count ?? 0}</b> 笔待回款
            </span>
            <span className="text-sm text-gray-600">
              金额 <b className="text-gray-900">¥{(receivableSummary?.amount ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b>
            </span>
            <button
              onClick={() => { router.push('/admin/orders'); }}
              className="ml-auto text-xs font-medium text-brand-600 hover:text-brand-700"
            >
              退出待收款视图
            </button>
          </div>
        )}
        <div className="flex gap-2 text-sm w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {(Object.keys(ORDER_STATUS_CONFIG)).map(s => {
            const count = statusCounts[s] ?? 0;
            const active = statusFilter === s;
            return (
              <button
                key={s}
                onClick={() => {
                  setStatusFilter(active ? '' : s);
                  setPage(1);
                }}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 whitespace-nowrap flex-shrink-0 border transition-colors ${
                  active
                    ? 'bg-brand-500 text-white border-brand-500 shadow-sm'
                    : 'bg-white/70 border-white/70 hover:border-brand-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${ORDER_STATUS_CONFIG[s].color.replace('bg-', 'bg-').split(' ')[0]}`} />
                <span className={active ? 'text-white' : 'text-gray-600'}>{ORDER_STATUS_CONFIG[s].label} {count}</span>
              </button>
            );
          })}
          {statusFilter && (
            <button
              onClick={() => {
                setStatusFilter('');
                setPage(1);
              }}
              className="flex items-center gap-1.5 rounded-full px-2.5 py-1 whitespace-nowrap flex-shrink-0 bg-gray-100 text-gray-600 border border-gray-200 hover:bg-gray-200 transition-colors"
            >
              全部
            </button>
          )}
        </div>
      </div>

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          <span>{loadError}</span>
          <button type="button" onClick={() => { void fetchData(); }} className="font-medium text-red-800 hover:text-red-900">重试</button>
        </div>
      )}
      {listError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{listError}</p>}

      <AdminBatchToolbar count={visibleSelectedIds.length} scope="本页" pending={selectionPending} onClear={() => setSelectedOrders(new Set())}>
        <button type="button" disabled={selectionDisabled} onClick={() => void archiveOrders(visibleSelectedIds)} className={`min-h-[44px] gap-2 text-[length:var(--type-button)] ${uiSurfaces.button} disabled:opacity-60`}>
          <Archive className="h-4 w-4" aria-hidden="true" /> 批量归档
        </button>
        <button type="button" disabled={selectionDisabled} onClick={() => void deleteOrders(visibleSelectedIds)} className={`min-h-[44px] gap-2 text-[length:var(--type-button)] ${uiSurfaces.buttonDanger} disabled:opacity-60`}>
          <Ban className="h-4 w-4" aria-hidden="true" /> 取消并归档
        </button>
      </AdminBatchToolbar>

      <div className="lg:hidden space-y-3">
        {paginatedOrders.length > 0 && <AdminSelectionCheckbox label="全选本页订单" checked={pageSelected} mixed={visibleSelectedIds.length > 0 && !pageSelected} disabled={selectionDisabled} showLabel onChange={selectPage} />}
        {paginatedOrders.map(order => (
          <MobileOrderCard
            key={order.id}
            order={order}
            selected={visibleSelectedIds.includes(order.id)}
            selectionDisabled={selectionDisabled}
            onSelect={(checked) => selectOrder(order.id, checked)}
            selectedOrder={selectedOrder}
            openOrder={openOrder}
            detailError={detailError}
            retryDetail={() => { if (selectedOrder) void loadOrderDetail(selectedOrder.id); }}
            orderItems={orderItems}
            setOrderItems={setOrderItems}
            addingToOrder={addingToOrder}
            setAddingToOrder={setAddingToOrder}
            addProductSearch={addProductSearch}
            setAddProductSearch={setAddProductSearch}
            updateOrderStatus={updateOrderStatus}
            archiveOrders={archiveOrders}
            deleteOrders={deleteOrders}
            handleAddProductToOrder={handleAddProductToOrder}
            formatPrice={formatPrice}
            fetchData={fetchData}
            permissions={permissions}
            beginMfaStepUp={beginMfaStepUp}
          />
        ))}
        {paginatedOrders.length === 0 && (
          <div className="bg-white/80 rounded-xl border border-white/80 px-4 py-12 text-center text-gray-600">暂无订单</div>
        )}
      </div>

      <div className="hidden lg:block bg-white/70 backdrop-blur-md rounded-2xl border border-white/70 overflow-hidden">
        <div className="dv-admin-scroll" role="region" aria-label="订单表格，可横向滚动" tabIndex={0}>
          <table className="w-full min-w-[52rem] table-fixed border-separate border-spacing-0 text-[length:var(--type-body)] tabular-nums">
            <colgroup>
              <col className="w-[44px]" />
              <col className="w-[9rem]" />
              <col className="w-auto" />
              <col className="w-auto" />
              <col className="w-[8.5rem]" />
              <col className="w-[8rem]" />
              <col className="w-[6rem]" />
              <col className="w-[4rem]" />
            </colgroup>
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-200">
                <th scope="col" className="dv-sticky-col dv-sticky-select">
                  <AdminSelectionCheckbox label="全选本页订单" checked={pageSelected} mixed={visibleSelectedIds.length > 0 && !pageSelected} disabled={selectionDisabled || !paginatedOrders.length} onChange={selectPage} />
                </th>
                <th scope="col" className="dv-sticky-col dv-sticky-after-select whitespace-nowrap px-3 py-3 text-left font-medium">订单号</th>
                <th className="px-3 py-3 text-left font-semibold text-gray-700">客户</th>
                <th className="px-3 py-3 text-left font-semibold text-gray-700">机构</th>
                <th className="whitespace-nowrap px-3 py-3 text-left font-semibold text-gray-700">金额</th>
                <th className="whitespace-nowrap px-3 py-3 text-left font-semibold text-gray-700">状态</th>
                <th className="whitespace-nowrap px-3 py-3 text-left font-semibold text-gray-700">时间</th>
                <th className="whitespace-nowrap px-3 py-3 text-left font-semibold text-gray-700">操作</th>
              </tr>
            </thead>
            <tbody>
              {paginatedOrders.map(order => (
                <OrdersRow
                  key={order.id}
                  order={order}
                  selectedOrder={selectedOrder}
                  openOrder={openOrder}
                  detailError={detailError}
                  retryDetail={() => { if (selectedOrder) void loadOrderDetail(selectedOrder.id); }}
                  selected={visibleSelectedIds.includes(order.id)}
                  selectionDisabled={selectionDisabled}
                  onSelect={(checked) => selectOrder(order.id, checked)}
                  orderItems={orderItems}
                  setOrderItems={setOrderItems}
                  addingToOrder={addingToOrder}
                  setAddingToOrder={setAddingToOrder}
                  addProductSearch={addProductSearch}
                  setAddProductSearch={setAddProductSearch}
                  updateOrderStatus={updateOrderStatus}
                  archiveOrders={archiveOrders}
                  deleteOrders={deleteOrders}
                  handleAddProductToOrder={handleAddProductToOrder}
                  formatPrice={formatPrice}
                  fetchData={fetchData}
                  permissions={permissions}
                  beginMfaStepUp={beginMfaStepUp}
                />
              ))}
              {paginatedOrders.length === 0 && (
                <tr><td colSpan={8} className="px-4 py-12 text-center text-gray-600">暂无订单</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-white/70 rounded-xl">
          <span className="text-sm text-gray-600">
            显示 {(page - 1) * pageSize + 1}-{Math.min(page * pageSize, total)} / {total}
          </span>
          <div className="flex gap-1">
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}
              className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const p = page <= 3 ? i + 1 : page + i - 2;
              if (p < 1 || p > totalPages) return null;
              return (
                <button key={p} onClick={() => setPage(p)}
                  className={`w-8 h-8 rounded text-sm ${p === page ? 'bg-brand-500 text-white' : 'hover:bg-gray-100 text-gray-700'}`}>
                  {p}
                </button>
              );
            })}
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages}
              className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
          </div>
        </div>
      )}
      {mfaDialog}
    </div>
  );
}

function OrdersRow({
  order, selectedOrder, openOrder, detailError, retryDetail, selected, selectionDisabled, onSelect,
  orderItems, setOrderItems, addingToOrder, setAddingToOrder, addProductSearch, setAddProductSearch,
  updateOrderStatus, archiveOrders, deleteOrders, handleAddProductToOrder,
  formatPrice, fetchData, permissions, beginMfaStepUp,
}: {
  order: Order;
  selectedOrder: Order | null;
  openOrder: (order: Order) => void;
  detailError: string;
  retryDetail: () => void;
  selected: boolean;
  selectionDisabled: boolean;
  onSelect: (checked: boolean) => void;
  orderItems: OrderItem[];
  setOrderItems: (i: OrderItem[]) => void;
  addingToOrder: boolean;
  setAddingToOrder: (b: boolean) => void;
  addProductSearch: string;
  setAddProductSearch: (s: string) => void;
  updateOrderStatus: (id: string, s: string, onError?: (msg: string) => void, stepUpToken?: string) => Promise<string | null>;
  archiveOrders: (ids: string[]) => Promise<void>;
  deleteOrders: (ids: string[]) => Promise<void>;
  handleAddProductToOrder: (p: { name: string; brand: string; catalogNumber: string; price?: number; promotionalPrice?: number }) => Promise<void>;
  formatPrice: (p: number) => string;
  fetchData: () => Promise<void>;
  permissions: string[] | null;
  beginMfaStepUp: BeginAdminMfaStepUp;
}) {
  const isExpanded = selectedOrder?.id === order.id;

  return (
    <>
      <tr aria-selected={selected} className={`border-b border-gray-100 cursor-pointer ${isExpanded ? 'bg-brand-50/50' : 'hover:bg-gray-50/50'}`}
        onClick={() => openOrder(order)}>
        <td className="dv-sticky-col dv-sticky-select align-top" onClick={(event) => event.stopPropagation()}>
          <AdminSelectionCheckbox label={`选择订单 ${order.id}`} checked={selected} disabled={selectionDisabled} onChange={onSelect} />
        </td>
        <th scope="row" className="dv-sticky-col dv-sticky-after-select px-3 py-3 text-left align-top font-normal">
          <div className="break-all font-mono text-[length:var(--type-meta)]" title={order.id}>{order.id}</div>
        </th>
        <td className="min-w-0 px-3 py-3 align-top">
          <div className="break-words font-medium text-gray-900" title={order.name || order.email}>{order.name || order.email}</div>
          <div className="break-all text-xs text-gray-600" title={order.email}>{order.email}</div>
        </td>
        <td className="min-w-0 px-3 py-3 align-top">
          <div className="break-words text-gray-700" title={order.institution || undefined}>{order.institution || '-'}</div>
          {(order.userDepartment || order.department) && (
            <div className="break-words text-xs text-gray-500" title={order.userDepartment || order.department}>
              {order.userDepartment || order.department}
            </div>
          )}
        </td>
        <td className="whitespace-nowrap px-3 py-3 align-top font-semibold text-gray-900">¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</td>
        <td className="px-3 py-3 align-top">
          <div className="flex flex-col items-start gap-1.5">
            <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${ORDER_STATUS_CONFIG[displayedOrderStatus(order)]?.color || 'bg-gray-100 text-gray-700'}`}>
              {(() => { const Ic = ORDER_STATUS_CONFIG[displayedOrderStatus(order)]?.icon; return Ic ? <Ic className="w-3 h-3" /> : null; })()}
              {ORDER_STATUS_CONFIG[displayedOrderStatus(order)]?.label || order.status}
            </span>
            {order.status === 'pending' && order.creditReview?.needsReview && (
              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                order.creditReview.suspended ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
              }`}>
                <ShieldAlert className="h-3 w-3" />
                {order.creditReview.suspended ? '授信暂停待审' : '超授信待审'}
              </span>
            )}
            {order.payment && <AlipayPaymentStatusView payment={order.payment} compact />}
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-3 align-top text-xs text-gray-600">{new Date(order.createdAt).toLocaleDateString('zh-CN')}</td>
        <td className="whitespace-nowrap px-3 py-3 align-top" onClick={e => e.stopPropagation()}>
          <div className="flex items-center gap-2">
            <button onClick={() => void archiveOrders([order.id])} disabled={selectionDisabled}
              className="text-purple-600 hover:text-purple-700 text-xs flex items-center gap-1" title="归档">
              <Archive className="w-3.5 h-3.5" />
            </button>
            <button onClick={() => void deleteOrders([order.id])} disabled={selectionDisabled}
              className="text-red-600 hover:text-red-700 text-xs flex items-center gap-1" title="取消并归档" aria-label="取消并归档">
              <Ban className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
      {isExpanded && (
        <tr>
          <td colSpan={8} className="bg-brand-50/70 p-3 border-b border-brand-200">
            <div className="w-full min-w-0 overflow-hidden">
              <OrderDetailSlot
                selectedOrder={selectedOrder}
                detailError={detailError}
                retryDetail={retryDetail}
                orderItems={orderItems}
                setOrderItems={setOrderItems}
                addingToOrder={addingToOrder}
                setAddingToOrder={setAddingToOrder}
                addProductSearch={addProductSearch}
                setAddProductSearch={setAddProductSearch}
                updateOrderStatus={updateOrderStatus}
                handleAddProductToOrder={handleAddProductToOrder}
                formatPrice={formatPrice}
                fetchData={fetchData}
                permissions={permissions}
                beginMfaStepUp={beginMfaStepUp}
              />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function MobileOrderCard({
  order, selectedOrder, openOrder, detailError, retryDetail, selected, selectionDisabled, onSelect,
  orderItems, setOrderItems, addingToOrder, setAddingToOrder, addProductSearch, setAddProductSearch,
  updateOrderStatus, archiveOrders, deleteOrders, handleAddProductToOrder,
  formatPrice, fetchData, permissions, beginMfaStepUp,
}: {
  order: Order;
  selectedOrder: Order | null;
  selected: boolean;
  selectionDisabled: boolean;
  onSelect: (checked: boolean) => void;
  openOrder: (order: Order) => void;
  detailError: string;
  retryDetail: () => void;
  orderItems: OrderItem[];
  setOrderItems: (i: OrderItem[]) => void;
  addingToOrder: boolean;
  setAddingToOrder: (b: boolean) => void;
  addProductSearch: string;
  setAddProductSearch: (s: string) => void;
  updateOrderStatus: (id: string, s: string, onError?: (msg: string) => void, stepUpToken?: string) => Promise<string | null>;
  archiveOrders: (ids: string[]) => Promise<void>;
  deleteOrders: (ids: string[]) => Promise<void>;
  handleAddProductToOrder: (p: { name: string; brand: string; catalogNumber: string; price?: number; promotionalPrice?: number }) => Promise<void>;
  formatPrice: (p: number) => string;
  fetchData: () => Promise<void>;
  permissions: string[] | null;
  beginMfaStepUp: BeginAdminMfaStepUp;
}) {
  const isExpanded = selectedOrder?.id === order.id;
  const status = ORDER_STATUS_CONFIG[displayedOrderStatus(order)];
  const StatusIcon = status?.icon;

  return (
    <div className={`bg-white/85 backdrop-blur-md rounded-xl border shadow-sm overflow-hidden ${isExpanded ? 'border-brand-200' : 'border-white/80'}`}>
      <AdminSelectionCheckbox label={`选择订单 ${order.id}`} checked={selected} disabled={selectionDisabled} onChange={onSelect} />
      <button
        onClick={() => openOrder(order)}
        className="w-full text-left p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[11px] text-gray-600 truncate max-w-[210px]">{order.id}</div>
            <div className="mt-1 font-semibold text-gray-900 truncate max-w-[220px]">{order.name || order.email}</div>
            <div className="mt-0.5 text-xs text-gray-600 truncate max-w-[240px]">{order.email}</div>
          </div>
          <div className="flex flex-col items-end gap-1 flex-shrink-0">
            <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${status?.color || 'bg-gray-100 text-gray-700'}`}>
              {StatusIcon && <StatusIcon className="w-3 h-3" />}
              {status?.label || order.status}
            </span>
            {order.status === 'pending' && order.creditReview?.needsReview && (
              <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${
                order.creditReview.suspended ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
              }`}>
                <ShieldAlert className="h-3 w-3" />
                {order.creditReview.suspended ? '授信暂停待审' : '超授信待审'}
              </span>
            )}
          </div>
        </div>
        {order.payment && <div className="mt-2"><AlipayPaymentStatusView payment={order.payment} compact /></div>}

        <div className="mt-3 grid grid-cols-[1fr_auto] gap-3 items-end">
          <div className="min-w-0">
            <div className="text-xs text-gray-500">机构</div>
            <div className="text-sm text-gray-700 truncate">{order.institution || '-'}</div>
            {(order.userDepartment || order.department) && (
              <div className="text-xs text-gray-500 truncate">{order.userDepartment || order.department}</div>
            )}
          </div>
          <div className="text-right">
            <div className="text-xs text-gray-500">{new Date(order.createdAt).toLocaleDateString('zh-CN')}</div>
            <div className="text-base font-bold text-gray-900">¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</div>
          </div>
        </div>
      </button>

      <div className="flex items-center justify-end gap-4 px-4 pb-4">
        <button onClick={() => void archiveOrders([order.id])} disabled={selectionDisabled}
          className="text-purple-600 text-sm font-medium flex items-center gap-1">
          <Archive className="w-4 h-4" /> 归档
        </button>
        <button onClick={() => void deleteOrders([order.id])} disabled={selectionDisabled}
          className="text-red-600 text-sm font-medium flex items-center gap-1">
          <Ban className="w-4 h-4" /> 取消并归档
        </button>
      </div>

      {isExpanded && (
        <div className="p-3 border-t border-brand-100 bg-brand-50/50">
          <OrderDetailSlot
            selectedOrder={selectedOrder}
            detailError={detailError}
            retryDetail={retryDetail}
            orderItems={orderItems}
            setOrderItems={setOrderItems}
            addingToOrder={addingToOrder}
            setAddingToOrder={setAddingToOrder}
            addProductSearch={addProductSearch}
            setAddProductSearch={setAddProductSearch}
            updateOrderStatus={updateOrderStatus}
            handleAddProductToOrder={handleAddProductToOrder}
            formatPrice={formatPrice}
            fetchData={fetchData}
            permissions={permissions}
            beginMfaStepUp={beginMfaStepUp}
          />
        </div>
      )}
    </div>
  );
}

function OrderDetailSlot({
  selectedOrder, detailError, retryDetail, orderItems, setOrderItems, addingToOrder, setAddingToOrder,
  addProductSearch, setAddProductSearch, updateOrderStatus, handleAddProductToOrder,
  formatPrice, fetchData, permissions, beginMfaStepUp,
}: {
  selectedOrder: Order | null;
  detailError: string;
  retryDetail: () => void;
  orderItems: OrderItem[];
  setOrderItems: (i: OrderItem[]) => void;
  addingToOrder: boolean;
  setAddingToOrder: (b: boolean) => void;
  addProductSearch: string;
  setAddProductSearch: (s: string) => void;
  updateOrderStatus: (id: string, s: string, onError?: (msg: string) => void, stepUpToken?: string) => Promise<string | null>;
  handleAddProductToOrder: (p: { name: string; brand: string; catalogNumber: string; price?: number; promotionalPrice?: number }) => Promise<void>;
  formatPrice: (p: number) => string;
  fetchData: () => Promise<void>;
  permissions: string[] | null;
  beginMfaStepUp: BeginAdminMfaStepUp;
}) {
  if (!selectedOrder) return null;
  if (detailError) {
    return (
      <div className="rounded-lg bg-white px-3 py-4 text-sm text-red-700">
        {detailError}
        <button type="button" onClick={retryDetail} className="ml-3 font-medium text-red-800">重试</button>
      </div>
    );
  }
  if (!selectedOrder.detailLoaded) {
    return <div className="px-3 py-6 text-sm text-gray-600">正在加载订单详情</div>;
  }
  return (
    <OrderDetailPanel
      order={selectedOrder}
      orderItems={orderItems}
      setOrderItems={setOrderItems}
      addingToOrder={addingToOrder}
      setAddingToOrder={setAddingToOrder}
      addProductSearch={addProductSearch}
      setAddProductSearch={setAddProductSearch}
      updateOrderStatus={updateOrderStatus}
      handleAddProductToOrder={handleAddProductToOrder}
      formatPrice={formatPrice}
      fetchData={fetchData}
      permissions={permissions}
      beginMfaStepUp={beginMfaStepUp}
    />
  );
}

type OrderApprovalIntent = {
  via: 'status' | 'quote';
  preview: MerchantOrderApprovalPreview;
};

function OrderDetailPanel({
  order, orderItems, setOrderItems, addingToOrder, setAddingToOrder,
  addProductSearch, setAddProductSearch, updateOrderStatus, handleAddProductToOrder,
  formatPrice, fetchData, permissions, beginMfaStepUp,
}: {
  order: Order;
  orderItems: OrderItem[];
  setOrderItems: (i: OrderItem[]) => void;
  addingToOrder: boolean;
  setAddingToOrder: (b: boolean) => void;
  addProductSearch: string;
  setAddProductSearch: (s: string) => void;
  updateOrderStatus: (id: string, s: string, onError?: (msg: string) => void, stepUpToken?: string) => Promise<string | null>;
  handleAddProductToOrder: (p: { catalogNumber: string; name: string; price?: number; brand: string }) => Promise<void>;
  formatPrice: (p: number) => string;
  fetchData: () => Promise<void>;
  permissions: string[] | null;
  beginMfaStepUp: BeginAdminMfaStepUp;
}) {
  const canWriteOrders = !permissions || permissions.includes('orders.write');
  const canWriteFinance = !permissions || permissions.includes('finance.write');
  const [actionError, setActionError] = useState('');
  const [approval, setApproval] = useState<OrderApprovalIntent | null>(null);
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [pendingEdits, setPendingEdits] = useState(0);
  const [creditEditorOpen, setCreditEditorOpen] = useState(false);
  const [pointsRefundYuan, setPointsRefundYuan] = useState('');
  const [pointsRefundMsg, setPointsRefundMsg] = useState('');
  const [pointsRefundLoading, setPointsRefundLoading] = useState(false);
  const paymentMethodLocked = Boolean(order.paidAt || order.payment?.outTradeNo);
  const detailCreditReview = order.status === 'pending' && isOrderCreditReviewSummary(order.creditReview)
    ? order.creditReview
    : null;
  const showCreditReviewPanel = Boolean(
    detailCreditReview && (detailCreditReview.needsReview || detailCreditReview.flaggedAtSubmission),
  );

  const editingTerms = pendingEdits > 0 || addingToOrder || creditEditorOpen || pointsRefundLoading;
  const unsavedItems = hasUnsavedOrderItems(order.items, orderItems);
  const acceptanceNeedsVerification = !order.acceptedAt
    && ['confirmed', 'partially_shipped', 'shipped', 'completed'].includes(order.status);
  const displayedStatus = displayedOrderStatus(order);

  async function persistItems(items: OrderItem[], stepUpToken?: string) {
    setApproval(null);
    setPendingEdits((value) => value + 1);
    try {
      const result = await patchOrderItems(order.id, items, { stepUpToken });
      if (!result.ok) {
        if (result.mfaRequired && !stepUpToken) {
          await beginMfaStepUp(async (grantToken) => {
            setActionError('');
            await persistItems(items, grantToken);
          });
          return;
        }
        if (!result.cancelled) setActionError(result.message || '保存失败');
      }
      await fetchData();
    } catch {
      setActionError('保存商品失败，请重试。');
    } finally {
      setPendingEdits((value) => value - 1);
    }
  }

  async function updatePaymentMethod(newMethod: string, stepUpToken?: string) {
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

  async function openOrderApproval(via: OrderApprovalIntent['via']) {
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
  }

  async function submitOrderApproval(intent: OrderApprovalIntent, stepUpToken?: string) {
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

  async function refundPoints(stepUpToken?: string) {
    setPointsRefundMsg('');
    const refundYuan = Number(pointsRefundYuan);
    if (!Number.isFinite(refundYuan) || refundYuan <= 0) {
      setPointsRefundMsg('请输入有效退款金额');
      return;
    }
    setPointsRefundLoading(true);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}/points-refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          refundYuan,
          reason: '管理员按退款金额退回积分',
          ...(stepUpToken ? { stepUpToken } : {}),
        }),
      });
      const data = await res.json().catch(() => ({})) as {
        error?: string;
        requiredPermission?: string;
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
      setPointsRefundMsg(`已退个人 ${data.personal} 分、课题组 ${data.group} 分`);
      setPointsRefundYuan('');
      await fetchData();
    } catch {
      setPointsRefundMsg('网络错误');
    } finally {
      setPointsRefundLoading(false);
    }
  }

  return (
    <div className="bg-white rounded-lg border border-brand-300 shadow-sm p-3 sm:p-4 space-y-4 min-w-0 overflow-hidden">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0">
        <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">客户姓名</p><p className="font-medium text-gray-800 break-words">{order.name || order.email}</p></div>
        <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">邮箱</p><p className="text-sm text-gray-700 break-all">{order.email}</p></div>
        <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">电话</p><p className="text-sm text-gray-700 break-words">{order.phone || '-'}</p></div>
        <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">机构</p><p className="text-sm text-gray-700 break-words">{order.institution || '-'}</p></div>
        {order.userDepartment && (
          <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">部门</p><p className="text-sm text-gray-700 break-words">{order.userDepartment}</p></div>
        )}
        {order.department && !order.userDepartment && (
          <div className="min-w-0"><p className="text-xs text-gray-600 mb-1">部门</p><p className="text-sm text-gray-700 break-words">{order.department}</p></div>
        )}
        {order.paymentMethod !== undefined && (
          <div className="min-w-0">
            <p className="text-xs text-gray-600 mb-1">付款方式</p>
            <select value={normalizeOrderPaymentMethod(order.paymentMethod) ?? order.paymentMethod ?? ''}
              disabled={paymentMethodLocked}
              onChange={async e => {
                setActionError('');
                await updatePaymentMethod(e.target.value);
              }}
              className="text-sm px-2 py-1 border border-gray-200 rounded w-full text-gray-900 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-500">
              {!normalizeOrderPaymentMethod(order.paymentMethod) && (
                <option value="">未选择</option>
              )}
              {ORDER_PAYMENT_METHODS.map(method => (
                <option key={method.value} value={method.value}>{method.label}</option>
              ))}
              {order.paymentMethod && normalizeOrderPaymentMethod(order.paymentMethod) === undefined && (
                <option value={order.paymentMethod} disabled>{order.paymentMethod}</option>
              )}
            </select>
            {paymentMethodLocked && <p className="mt-1 text-xs text-gray-500">已经产生支付记录，付款方式已锁定。</p>}
          </div>
        )}
      </div>
      {order.payment && <AlipayPaymentStatusView payment={order.payment} showReferences />}
      {showCreditReviewPanel && detailCreditReview && (
        <section
          aria-label="订单授信人工审批"
          className={`space-y-3 rounded-lg border p-3 sm:p-4 ${
            detailCreditReview.needsReview
              ? detailCreditReview.suspended
                ? 'border-red-200 bg-red-50/80'
                : 'border-amber-200 bg-amber-50'
              : 'border-emerald-200 bg-emerald-50/80'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldAlert className={`h-4 w-4 shrink-0 ${
                  detailCreditReview.needsReview
                    ? detailCreditReview.suspended ? 'text-red-700' : 'text-amber-700'
                    : 'text-emerald-700'
                }`} />
                <h3 className="text-sm font-semibold text-gray-900">
                  {detailCreditReview.needsReview
                    ? detailCreditReview.suspended
                      ? '授信账户不可用，暂不能按账期接单'
                      : '超授信待人工审批'
                    : '授信额度核对已达标，可人工确认接单'}
                </h3>
                <span className="rounded bg-white/90 px-2 py-0.5 text-xs text-gray-700 border border-gray-200">
                  授信状态：{CREDIT_STATUS_LABELS[detailCreditReview.summary.status] || detailCreditReview.summary.status}
                </span>
              </div>
              <p className="text-xs leading-5 text-gray-700">
                客户提交不等于 Libereal 接受订单；只有在额度核对通过并点击「已确认」或「确认订单」后，系统才会占用授信、生成应收并锁价。
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/admin/users?q=${encodeURIComponent(order.email)}&creditUserId=${encodeURIComponent(detailCreditReview.userId)}`}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                去用户管理查看
              </Link>
              {canWriteFinance && (
                <button
                  type="button"
                  onClick={() => setCreditEditorOpen((open) => !open)}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700"
                >
                  {creditEditorOpen ? '收起调额面板' : '调整永久 / 临时额度'}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/80 bg-white/80 p-2.5 text-xs sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <div className="text-gray-500">客户等级 / 默认</div>
              <div className="mt-0.5 font-semibold text-gray-900">
                {detailCreditReview.tier || '—'} · {formatPrice(detailCreditReview.summary.tierDefaultLimit)}
              </div>
            </div>
            <div>
              <div className="text-gray-500">当前生效总额度</div>
              <div className="mt-0.5 font-semibold text-gray-900">{formatPrice(detailCreditReview.summary.effectiveLimit)}</div>
            </div>
            <div>
              <div className="text-gray-500">已用额度</div>
              <div className="mt-0.5 font-semibold text-gray-800">{formatPrice(detailCreditReview.summary.usedAmount)}</div>
            </div>
            <div>
              <div className="text-gray-500">当前可用额度</div>
              <div className="mt-0.5 font-semibold text-gray-900">{formatPrice(detailCreditReview.summary.availableAmount)}</div>
            </div>
            <div>
              <div className="text-gray-500">本单金额</div>
              <div className="mt-0.5 font-semibold text-gray-900">{formatPrice(detailCreditReview.orderTotal)}</div>
            </div>
            <div>
              <div className="text-gray-500">{detailCreditReview.shortfall > 0 ? '授信缺口' : '审核结果'}</div>
              <div className={`mt-0.5 font-semibold ${detailCreditReview.shortfall > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                {detailCreditReview.shortfall > 0 ? `超额 ${formatPrice(detailCreditReview.shortfall)}` : '额度充足'}
              </div>
            </div>
          </div>

          {!canWriteFinance && (
            <p className="text-xs text-amber-800">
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
      {order.pendingCatalogRepricing && <section className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <h3 className="font-medium">目录调价后的订单复核</h3>
        <p className="text-sm">本订单尚未由 Libereal 接受，价格复核仍在处理中。客户回复由询价工作人员登记。</p>
        {permissions?.includes('finance.write')
          ? <CatalogRepricingFinance key={order.pendingCatalogRepricing.proposalHash} {...order.pendingCatalogRepricing} onRecorded={fetchData} />
          : <p className="text-sm">需要财务核对的订单，由财务人员在此接续。</p>}
      </section>}
      {((order.pointsPersonal || 0) > 0 || (order.pointsGroup || 0) > 0) && (
        <div className="rounded-lg border border-gray-200 bg-white p-3 space-y-2">
          <p className="text-xs text-gray-600">积分抵扣</p>
          <p className="text-sm text-gray-800">
            个人 {order.pointsPersonal || 0} · 课题组 {order.pointsGroup || 0}
            · 抵扣 {formatPrice(order.pointsDiscount || 0)}
            {order.pointsApplied ? ' · 已扣减' : ' · 未扣减'}
          </p>
          {(order.pointsRefundedPersonal || 0) + (order.pointsRefundedGroup || 0) > 0 && (
            <p className="text-xs text-gray-500">
              已退回 个人 {order.pointsRefundedPersonal || 0} · 课题组 {order.pointsRefundedGroup || 0}
            </p>
          )}
          {order.pointsApplied && canWriteFinance && (
            <div className="flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                type="number"
                min={0.01}
                step={0.01}
                value={pointsRefundYuan}
                onChange={(e) => setPointsRefundYuan(e.target.value)}
                placeholder="按退款金额退积分"
                className="flex-1 px-2 py-1.5 border border-gray-200 rounded text-sm text-gray-900"
              />
              <button
                type="button"
                onClick={() => void refundPoints()}
                disabled={pointsRefundLoading}
                className="px-3 py-1.5 bg-brand-600 text-white text-sm rounded-lg disabled:opacity-50"
              >
                退积分
              </button>
            </div>
          )}
          {pointsRefundMsg && <p className="text-xs text-gray-700">{pointsRefundMsg}</p>}
        </div>
      )}
      <div>
        <p className="text-xs text-gray-600 mb-2">状态更新</p>
        <div className="flex flex-wrap gap-2 min-w-0">
          {Object.keys(ORDER_STATUS_CONFIG).filter((s) => (
            order.status === s
            || (isOrderStatus(order.status) && isOrderStatus(s) && canTransitionOrder(order.status, s)
              && canApplyOrderStatus(permissions, order, s)
              && (s !== 'confirmed' || order.approvalPreview?.action === 'accept_order')
              && !(s === 'closed' && normalizeOrderPaymentMethod(order.paymentMethod) === 'alipay' && order.paidAt))
          )).map(s => (
            <button key={s} type="button" disabled={order.status === s} onClick={async () => {
              if (s === 'confirmed') {
                await openOrderApproval('status');
                return;
              }
              setActionError('');
              setActionError(await updateOrderStatus(order.id, s, setActionError) || '');
            }}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium ${order.status === s ? ORDER_STATUS_CONFIG[s].color : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
              {s === 'confirmed' && order.status !== s ? '核对接单明细' : ORDER_STATUS_CONFIG[s].label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs text-gray-600">订单产品</p>
          {canWriteOrders && (
            <button onClick={() => setAddingToOrder(!addingToOrder)}
              className="flex items-center gap-1 px-3 py-1.5 bg-brand-600 text-white text-xs rounded-lg hover:bg-brand-700">
              <Plus className="w-3.5 h-3.5" /> 添加产品
            </button>
          )}
        </div>
        {addingToOrder && (
          <div className="mb-3 p-3 bg-gray-50 rounded-lg border border-gray-200 min-w-0">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" placeholder="搜索产品名称、CAS号、品牌..."
                value={addProductSearch} onChange={e => setAddProductSearch(e.target.value)} autoFocus
                className="pl-9 pr-4 py-2 border border-gray-200 rounded-lg text-sm w-full text-gray-900" />
            </div>
            {addProductSearch.trim().length >= 2 && (
              <ProductSearchOverlayForOrder
                query={addProductSearch}
                onClose={() => { setAddingToOrder(false); setAddProductSearch(''); }}
                onAddProduct={handleAddProductToOrder}
              />
            )}
          </div>
        )}
        <div className="border border-gray-200 rounded-lg overflow-hidden min-w-0">
          {(() => {
            try {
              return orderItems.map((item, i) => {
                const name = item.name || item.product?.name || '未知产品';
                const brand = item.brand || item.product?.brand || '';
                const catalogNumber = item.catalogNumber || item.product?.catalogNumber || '';
                const isConfirmed = item.confirmed;
                return (
                  <div key={i} className={`px-3 sm:px-4 py-4 border-b border-gray-100 last:border-0 min-w-0 ${isConfirmed ? 'bg-green-50/30' : ''}`}>
                    <div className="flex items-start gap-3">
                      <div className={`w-8 h-8 rounded flex items-center justify-center flex-shrink-0 ${item.isQuickOrder ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600'}`}>
                        <Package className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
                          <p className="text-sm font-medium text-gray-900 break-words sm:truncate min-w-0">{name}</p>
                          {isConfirmed ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">
                              <Check className="w-3 h-3" /> 已确认
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
                              <Clock className="w-3 h-3" /> 待确认
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-600 break-words">{brand} · {catalogNumber}</p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
                      <div className="min-w-0">
                        <label className="text-xs text-gray-600 mb-1 block">单价</label>
                        <input type="number" step="0.01" value={item.price || ''}
                          onChange={e => {
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], price: parseFloat(e.target.value) || 0 };
                            setOrderItems(updated);
                          }}
                          onBlur={async e => {
                            const newPrice = parseFloat(e.target.value) || 0;
                            if (newPrice === (order.items[i]?.price ?? 0)) return;
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], price: newPrice };
                            await persistItems(updated);
                          }}
                          className="text-sm px-2 py-1 border border-gray-200 rounded w-full text-gray-900" />
                      </div>
                      <div className="min-w-0">
                        <label className="text-xs text-gray-600 mb-1 block">数量</label>
                        <input type="number" min="1" value={item.quantity || 1}
                          onChange={e => {
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], quantity: parseInt(e.target.value) || 1 };
                            setOrderItems(updated);
                          }}
                          onBlur={async e => {
                            const raw = e.target.value.trim();
                            const parsed = Number(raw);
                            const validQty = Number.isInteger(parsed) && parsed > 0;
                            if (validQty && parsed === (order.items[i]?.quantity ?? 1)) return;
                            const quantity = validQty ? parsed : raw;
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], quantity: quantity as number };
                            await persistItems(updated);
                          }}
                          className="text-sm px-2 py-1 border border-gray-200 rounded w-full text-gray-900" />
                      </div>
                      <div className="min-w-0">
                        <label className="text-xs text-gray-600 mb-1 block">货期</label>
                        <input type="text" value={item.leadTime || ''}
                          onChange={e => {
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], leadTime: e.target.value };
                            setOrderItems(updated);
                          }}
                          onBlur={async e => {
                            if (e.target.value === (order.items[i]?.leadTime ?? '')) return;
                            const updated = [...orderItems];
                            updated[i] = { ...updated[i], leadTime: e.target.value };
                            await persistItems(updated);
                          }}
                          placeholder="如：3-5个工作日"
                          className="text-sm px-2 py-1 border border-gray-200 rounded w-full text-gray-900" />
                      </div>
                    </div>
                    {item.customerSupplyConditions && <p className="mt-2 text-sm text-gray-700">供货条件：{item.customerSupplyConditions}</p>}
                    <div className="mt-2 text-right"><p className="text-xs text-gray-600">小计 {formatPrice((item.price || 0) * (item.quantity || 1))}</p></div>
                  </div>
                );
              });
            } catch { return <p className="px-4 py-3 text-gray-600 text-sm">无法解析产品数据</p>; }
          })()}
        </div>
      </div>
      <ShipmentPanel order={order} orderItems={orderItems} fetchData={fetchData} canWriteOrders={canWriteOrders} beginMfaStepUp={beginMfaStepUp} />
      {['confirmed','partially_shipped','shipped','completed','cancelled','closed'].includes(order.status) &&
        <FulfillmentPanel key={order.id} orderId={order.id} canWrite={permissions?.includes('orders.write') === true} stepUp={beginMfaStepUp} onUpdated={fetchData}/>}

      {permissions?.includes('orders.read') && (
        <Link href={`/admin/after-sales?orderId=${encodeURIComponent(order.id)}`} className="inline-flex text-sm font-medium text-brand-700 underline">查看本单售后</Link>
      )}
      {permissions?.includes('finance.read') && (
        <Link href={`/admin/finance?orderId=${encodeURIComponent(order.id)}`} className="inline-flex text-sm font-medium text-brand-700 underline">查看本单票款</Link>
      )}
      {permissions?.includes('purchases.read') && ['confirmed','partially_shipped','shipped','completed'].includes(order.status) && (
        <Link href={`/admin/purchases?orderId=${encodeURIComponent(order.id)}`} className="inline-flex text-sm font-medium text-brand-700 underline">查看本单采购</Link>
      )}
      <div className="flex flex-wrap justify-between items-center gap-2 pt-4 border-t border-gray-200">
        <span className="text-gray-700 font-medium">订单总计</span>
        <span className="text-xl font-bold text-brand-600">¥{orderItems.reduce((s, it) => s + (it.price||0)*(it.quantity||1), 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</span>
      </div>
      <div className="pt-4 border-t border-gray-200 space-y-2">
        {actionError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{actionError}</p>}
        {(order.acceptedAt || acceptanceNeedsVerification) && (
          <p className="text-sm text-gray-700">当前订单状态 {ORDER_STATUS_CONFIG[displayedStatus]?.label ?? displayedStatus}</p>
        )}
        {order.acceptedAt ? (
          <div className="flex items-center gap-2 text-green-600 bg-green-50 p-3 rounded-lg">
            <Check className="w-5 h-5" />
            <div>
              <p className="text-sm font-medium">Libereal 已接单</p>
              <p className="text-xs">接单时间 {new Date(order.acceptedAt).toLocaleString('zh-CN')}</p>
            </div>
          </div>
        ) : order.quoteSent ? (
          <div className="flex items-center gap-2 text-blue-700 bg-blue-50 p-3 rounded-lg">
            <Clock className="w-5 h-5" />
            <div>
              <p className="text-sm font-medium">报价已发送</p>
              {displayedStatus === 'unpaid' && <p className="text-xs">等待客户付款</p>}
              {displayedStatus === 'pending' && <p className="text-xs">等待 Libereal 接单</p>}
              {order.quoteSentAt && <p className="text-xs">发送时间 {new Date(order.quoteSentAt).toLocaleString('zh-CN')}</p>}
            </div>
          </div>
        ) : null}
        {acceptanceNeedsVerification && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">平台接单记录待核实</p>
        )}
        {canWriteOrders && order.approvalPreview && (order.approvalPreview.action === 'accept_order' || !order.quoteSent) && (
          <button type="button" onClick={() => void openOrderApproval('quote')}
            className="w-full py-3 bg-brand-600 text-white rounded-lg font-medium hover:bg-brand-700">
            {order.approvalPreview.action === 'accept_order' ? '核对接单并通知客户' : '核对并发送报价'}
          </button>
        )}
        {approval && <MerchantOrderApproval
          intent={approval}
          formatPrice={formatPrice}
          stale={approval.preview.version !== order.approvalPreview?.version}
          submitting={submittingApproval}
          disabled={editingTerms || unsavedItems || !canWriteOrders}
          onConfirm={() => void submitOrderApproval(approval)}
          onClose={() => setApproval(null)}
        />}
      </div>
      <OrderEvents events={order.events} />
      {order.notes && <div><p className="text-xs text-gray-600 mb-1">备注</p><p className="text-sm text-gray-700 bg-gray-50 p-3 rounded-lg">{order.notes}</p></div>}
      <div><p className="text-xs text-gray-600 mb-1">下单时间</p><p className="text-sm text-gray-700">{new Date(order.createdAt).toLocaleString('zh-CN')}</p></div>
    </div>
  );

function MerchantOrderApproval({ intent, formatPrice, stale, submitting, disabled, onConfirm, onClose }: {
  intent: OrderApprovalIntent;
  formatPrice: (amount: number) => string;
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
    <section aria-label="订单确认明细" className="rounded-lg border border-brand-300 bg-white p-4 text-sm text-gray-800 space-y-2">
      <p className="font-semibold">{title} · 订单 {snapshot.orderId}</p>
      <p>客户 {snapshot.customerEmail}{snapshot.organizationId && ` · 组织 ${snapshot.organizationId}`}</p>
      <p>收款方 {snapshot.payee} · {payment}</p>
      {snapshot.paidAt && <p>已付款 {new Date(snapshot.paidAt).toLocaleString('zh-CN')}</p>}
      {snapshot.alipay && <p>支付宝 {formatPrice(snapshot.alipay.amount)} · {snapshot.alipay.tradeNo || snapshot.alipay.outTradeNo}</p>}
      {snapshot.credit && <p>
        {snapshot.credit.debtorId && `授信客户 ${snapshot.credit.debtorId} · `}
        {snapshot.credit.paymentTermDays != null && `账期 ${snapshot.credit.paymentTermDays} 天`}
        {snapshot.credit.availableAmount != null && ` · 可用授信 ${formatPrice(snapshot.credit.availableAmount)}`}
        {snapshot.credit.status && ` · ${CREDIT_STATUS_LABELS[snapshot.credit.status] || snapshot.credit.status}`}
      </p>}
      {snapshot.recipient && <p>收货信息 {[snapshot.recipient.name, snapshot.recipient.institution,
        snapshot.recipient.phone, snapshot.recipient.address].filter(Boolean).join(' · ')}</p>}
      <ul className="space-y-1">
        {snapshot.lines.map((line) => <li key={line.id}>
          {[line.brand, line.name, line.catalogNumber, line.spec].filter(Boolean).join(' · ')}，{formatPrice(line.unitPrice)} × {line.quantity}{line.unit}
          {line.leadTime && <p>货期 {line.leadTime}</p>}
          {line.conditions && <p>{line.conditions}</p>}
        </li>)}
      </ul>
      <p>商品金额 {formatPrice(snapshot.subtotal)}</p>
      {snapshot.adjustments.map((row) => <p key={row.id}>{row.label} {formatPrice(row.amount)}</p>)}
      {snapshot.pointsDiscount > 0 && <p>积分抵扣 {formatPrice(snapshot.pointsDiscount)}</p>}
      <p className="font-semibold">订单合计 {formatPrice(snapshot.total)}</p>
      {stale && <p role="alert" className="text-amber-800">订单明细已更新，请关闭后重新核对。</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={stale || submitting || disabled} onClick={onConfirm}
          className="rounded-lg bg-brand-600 px-3 py-2 text-white disabled:opacity-50">
          {title}
        </button>
        <button type="button" onClick={onClose} className="rounded-lg border border-gray-300 px-3 py-2">关闭明细</button>
      </div>
    </section>
  );
}

function ShipmentPanel({ order, orderItems, fetchData, canWriteOrders, beginMfaStepUp }: { order: Order; orderItems: OrderItem[]; fetchData: () => Promise<void>; canWriteOrders: boolean; beginMfaStepUp: BeginAdminMfaStepUp }) {
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [shipmentError, setShipmentError] = useState('');
  const canShip = canWriteOrders && ['confirmed', 'partially_shipped'].includes(order.status);

  const submit = async (stepUpToken?: string) => {
    const items = orderItems
      .filter((item): item is OrderItem & { id: string } => Boolean(item.id))
      .map((item) => ({ orderItemId: item.id, quantity: quantities[item.id] || 0 }))
      .filter((item) => item.quantity > 0);
    if (!carrier.trim() || !trackingNumber.trim() || items.length === 0) return;
    setShipmentError('');
    setSubmitting(true);
    try {
      const response = await fetch(`/api/admin/orders/${order.id}/shipments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: 'logistics',
          carrier: carrier.trim(),
          trackingNumber: trackingNumber.trim(),
          items,
          ...(stepUpToken ? { stepUpToken } : {}),
        }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; requiredPermission?: string };
      if (response.ok) {
        setCarrier('');
        setTrackingNumber('');
        setQuantities({});
        await fetchData();
      } else if (!stepUpToken && isAdminMfaStepUpResponse(response.status, data.error)) {
        await beginMfaStepUp((grantToken) => submit(grantToken));
      } else {
        setShipmentError(orderActionErrorMessage(data));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pt-4 border-t border-gray-200 space-y-3">
      <p className="text-xs text-gray-600 font-medium">发货记录</p>
      {shipmentError && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{shipmentError}</p>}
      {order.shipments?.length ? order.shipments.map((shipment) => (
        <div key={shipment.id} className="text-sm text-gray-700 rounded-lg bg-gray-50 px-3 py-2">
          {shipment.carrier || '物流'} · {shipment.trackingNumber || '-'}
          {shipment.shippedAt && <span className="ml-2 text-xs text-gray-500">{new Date(shipment.shippedAt).toLocaleString('zh-CN')}</span>}
        </div>
      )) : <p className="text-sm text-gray-500">暂未发货</p>}

      {canShip && (
        <div className="rounded-lg border border-gray-200 p-3 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input value={carrier} onChange={(event) => setCarrier(event.target.value)} placeholder="物流公司" className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900" />
            <input value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} placeholder="运单号" className="px-3 py-2 border border-gray-200 rounded-lg text-sm text-gray-900" />
          </div>
          <div className="space-y-2">
            {orderItems.filter((item) => item.id && (item.shippedQty || 0) < (item.quantity || 1)).map((item) => {
              const remaining = (item.quantity || 1) - (item.shippedQty || 0);
              return (
                <label key={item.id} className="grid grid-cols-[1fr_88px] gap-3 items-center text-sm">
                  <span className="text-gray-700 truncate">{item.name || '未知产品'} <span className="text-gray-500">剩余 {remaining}</span></span>
                  <input type="number" min="0" max={remaining} value={quantities[item.id!] || 0}
                    onChange={(event) => setQuantities((current) => ({ ...current, [item.id!]: Math.min(remaining, Math.max(0, Number(event.target.value) || 0)) }))}
                    className="px-2 py-1.5 border border-gray-200 rounded text-sm text-gray-900" />
                </label>
              );
            })}
          </div>
          <button onClick={() => void submit()} disabled={submitting || !carrier.trim() || !trackingNumber.trim()}
            className="w-full py-2 rounded-lg bg-brand-600 text-white text-sm font-medium disabled:opacity-50">
            {submitting ? '提交中' : '创建发货单'}
          </button>
        </div>
      )}
    </div>
  );
}

function OrderEvents({ events }: { events?: Array<{ id: string; type: string; actorEmail?: string; message?: string; createdAt: string }> }) {
  if (!events?.length) return null;
  return (
    <div className="mt-4 pt-4 border-t border-gray-200">
      <p className="text-xs text-gray-600 mb-2 font-medium">操作日志</p>
      <div className="space-y-2">
        {events.map((event) => (
          <div key={event.id} className="bg-blue-50 border border-blue-100 rounded-lg p-3 text-xs min-w-0">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 text-blue-700 mb-1 min-w-0">
              <span className="font-medium break-all">{event.actorEmail || event.type}</span>
              <span className="whitespace-nowrap">{new Date(event.createdAt).toLocaleString('zh-CN')}</span>
            </div>
            {event.message && <div className="text-gray-700 break-words">
              {event.type === 'organization_order_approved' ? '客户单位已通过当时版本的内部审核。' : event.message}
            </div>}
          </div>
        ))}
      </div>
    </div>
  );
}

}
