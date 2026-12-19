'use client';

import ShipmentProgress, { OrderListLogisticsBadge } from '@/components/customer/ShipmentProgress';
import type { CustomerTrackingSummary } from '@/lib/sf-express/types';

import React, { useEffect, useLayoutEffect, useMemo, useState, useRef, Suspense, startTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';

import { Package, Search, Filter, Check, Truck, Eye, XCircle, RotateCcw } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import SiteFooter from '@/components/SiteFooter';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';

import Breadcrumb from '@/components/Breadcrumb';
import AlipayPaymentButton from '@/components/account/AlipayPaymentButton';
import OrderPrepaySettlement from '@/components/account/OrderPrepaySettlement';
import AlipayPaymentStatusView from '@/components/payment/AlipayPaymentStatus';
import type { AlipayPaymentSummary } from '@/data/alipay-payment';
import { formatOrderPaymentMethod } from '@/data/payment-methods';
import PricingBreakdown from '@/components/order/PricingBreakdown';
import { AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { EmptyState } from '@/components/ui/EmptyState';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { StatusDot } from '@/components/ui/StatusDot';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { useAccountRecord } from '@/components/account/useAccountRecord';
import { isOrderRecord } from '@/lib/account-record-view';
import {
  canCustomerCancelOrder,
  canReorderFromOrderStatus,
  displayedOrderStatus,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
} from '@/lib/order-domain';

function translatePaymentMethod(method: string): string {
  return formatOrderPaymentMethod(method);
}

type OrderItem = {
  productId?: string;
  catalogNumber?: string;
  name?: string;
  price?: number;
  quantity?: number;
  shippedQty?: number;
  leadTime?: string;
  status?: string;
  pricingSnapshot?: string | null;
};

type Order = {
  id: string;
  inquiryId: string;
  organizationId?: string | null;
  ownerScope?: 'personal' | 'organization';
  email: string;
  userName: string;
  userInstitution: string;
  userPhone: string;
  userDepartment: string;
  addressSnapshot?: { name: string; phone: string; address: string; institution?: string };
  items: OrderItem[];
  subtotal: number;
  adjustmentTotal: number;
  total: number;
  status: string;
  creditReviewPending?: boolean;
  paymentMethod?: string;
  invoiceTitle?: string | null;
  invoiceTaxId?: string | null;
  paidAt?: string | null;
  payment?: AlipayPaymentSummary | null;
  adjustments: Array<{ id: string; label: string; amount: number; reason?: string | null }>;
  shipments: Array<{
    id: string; method: string; carrier?: string; trackingNumber?: string; pickupPoint?: string;
    contactName?: string; contactPhone?: string; shippedAt?: string; deliveredAt?: string | null;
    fulfillmentParcel?: { status: string } | null; tracking?: CustomerTrackingSummary | null;
  }>;
  createdAt: string;
  updatedAt: string;
  leadTime?: string;
  notes?: string;
  pointsPersonal?: number;
  pointsGroup?: number;
  pointsGroupId?: string | null;
  ownerPrepaySettlement?: {
    eligible: boolean;
    couponCode: string | null;
    personalPoints: number;
    groupPoints: number;
    groupId: string | null;
  } | null;
};

const STATUS_OPTIONS = [...ORDER_STATUSES];
const STATUS_LABELS: Record<string, string> = ORDER_STATUS_LABELS;
const STATUS_TONES: Record<string, 'neutral' | 'success' | 'warning' | 'info'> = {
  unpaid: 'warning',
  pending: 'warning',
  confirmed: 'info',
  partially_shipped: 'info',
  shipped: 'info',
  completed: 'success',
  cancelled: 'neutral',
  closed: 'neutral',
};

const SHIPPING_LABELS: Record<string, string> = {
  'logistics': '物流',
  'self_pickup': '自提',
  'dedicated_delivery': '专送',
};

const formatPrice = (price: number) =>
  new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

function parseItems(items: OrderItem[]): OrderItem[] { return items; }

function canCancelOrder(order: Order): boolean {
  return canCustomerCancelOrder(order);
}

function canReorderOrder(order: Order): boolean {
  return canReorderFromOrderStatus(order.status) && order.items.length > 0;
}

function orderActionErrorMessage(error: string | undefined): string {
  if (error === 'PAID_ORDER_REFUND_REQUIRED') return '已付款订单需要退款审核，暂时不能自助取消。';
  if (error === 'ALIPAY_RECEIPT_PENDING_REVIEW') return '已记录取消申请。支付宝到账正由财务核对。';
  if (error === 'INVALID_ORDER_TRANSITION') return '订单当前状态不能取消。';
  if (error === 'POINTS_REFUND_FAILED') return '积分没有退回，订单没有取消。请稍后重试。';
  if (error === 'REORDER_PRODUCT_UNAVAILABLE') return '订单中的部分商品已下架，暂时无法再次下单。';
  return error || '操作失败，请稍后重试。';
}

function isOrderList(value: unknown): value is Order[] {
  return Array.isArray(value) && value.every(isOrderRecord);
}

function OrdersContent({ viewer }: { viewer: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  useMarkNotificationModuleRead('orders');
  const { result, retry, update: setOrders } = useAccountRecord('/api/orders', isOrderList);
  const orders = result.status === 'ready' ? result.value : [];
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const actionPending = useRef(false);
  const mounted = useRef(false);
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const scope = useMemo(() => result.status === 'ready' ? JSON.stringify([viewer, result.value]) : null, [viewer, result]);
  const { requestConfirmation, confirmation } = useAccountConfirmation(scope);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const bannerDismissed = useRef(false);

  const newId = searchParams.get('new');
  const newIdInitialized = useRef(false);
  useEffect(() => {
    if (newId && !bannerDismissed.current && !newIdInitialized.current) {
      newIdInitialized.current = true;
      startTransition(() => {
        setNewOrderId(newId);
      });
      const timer = setTimeout(() => {
        startTransition(() => {
          setNewOrderId(null);
        });
        bannerDismissed.current = true;
        router.replace('/account/orders');
      }, 10000);
      return () => clearTimeout(timer);
    }
  }, [newId, router]);

  function cancelOrder(order: Order) {
    if (!canCancelOrder(order) || actionPending.current) return;
    clearNotice();
    requestConfirmation({
      title: '取消订单',
      description: `确定取消订单 ${order.id} 吗？`,
      variant: 'destructive',
      confirmLabel: '确认取消订单',
      failureMessage: '网络错误，请稍后重试。',
      async perform(isCurrent) {
        if (!isCurrent() || actionPending.current) return;
        actionPending.current = true;
        setOrderActionId(order.id);
        try {
          const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'cancelled', reason: '用户取消订单' }),
          });
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!isCurrent()) return;
          if (!response.ok) {
            showNotice(orderActionErrorMessage(data.error));
            return;
          }
          setOrders((current) => current.map((item) => item.id === order.id ? { ...item, status: 'cancelled', creditReviewPending: false } : item));
          setSelectedOrder((current) => current?.id === order.id ? { ...current, status: 'cancelled', creditReviewPending: false } : current);
        } finally {
          actionPending.current = false;
          if (mounted.current) setOrderActionId(null);
        }
      },
    });
  }

  async function reorderOrder(order: Order) {
    if (!canReorderOrder(order) || actionPending.current) return;
    clearNotice();
    actionPending.current = true;
    setOrderActionId(order.id);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/reorder`, { method: 'POST' });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!mounted.current) return;
      if (!response.ok) {
        showNotice(orderActionErrorMessage(data.error));
        return;
      }
      router.push('/cart');
    } catch {
      if (mounted.current) showNotice('网络错误，请稍后重试。');
    } finally {
      actionPending.current = false;
      if (mounted.current) setOrderActionId(null);
    }
  }

  const filtered = orders.filter(o => {
    const keyword = search.trim().toLocaleLowerCase();
    const productText = parseItems(o.items)
      .flatMap(item => [item.name, item.catalogNumber, item.productId])
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    const searchableText = [
      o.id,
      o.addressSnapshot?.name,
      o.addressSnapshot?.phone,
      o.addressSnapshot?.address,
      o.addressSnapshot?.institution,
      productText,
    ].filter(Boolean).join(' ').toLocaleLowerCase();
    const matchSearch = !keyword || searchableText.includes(keyword);
    const matchStatus = !statusFilter || displayedOrderStatus(o) === statusFilter;
    return matchSearch && matchStatus;
  });

  const paginatedOrders = filtered.slice((page - 1) * pageSize, page * pageSize);
  const totalPages = Math.ceil(filtered.length / pageSize);


  if (result.status === 'loading') return <AccountRecordLoading shape="list" message="正在加载订单…" />;
  if (result.status !== 'ready') return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <h1 className="mb-4 text-[length:var(--type-display)] font-medium">我的订单</h1>
        <AccountRecordState message="订单暂时加载失败，请重试。" onRetry={retry} />
      </main>
      <MobileBottomNav />
      <SiteFooter />
    </div>
  );

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <div className="flex-1">
        <div className="max-w-6xl mx-auto px-4">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户', href: '/account' },
            { label: '我的订单' }
          ]} />

          <div className={`mb-4 rounded-brand-lg p-4 ${uiSurfaces.panelStrong}`}>
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Package className={`${uiSurfaces.textInteractive}`} size={22} />
                <div>
                  <h1 className="text-[length:var(--type-display)] font-medium text-gray-900 dark:text-slate-900">我的订单</h1>
                  <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">管理您的订单</p>
                </div>
              </div>
            </div>
          </div>

          {notice && <div className="mb-4">{notice}</div>}
          {confirmation}

          {newOrderId && (
            <div className="bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-700 rounded-xl px-5 py-4 mb-6 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-brand-500 rounded-full flex items-center justify-center flex-shrink-0">
                  <Check className="w-4 h-4 text-white" />
                </div>
                <div>
                  <p className={`font-medium ${uiSurfaces.textInteractive} dark:text-brand-200`}>订单已生成！</p>
                  <p className={`text-[length:var(--type-body)] ${uiSurfaces.textInteractive}`}>订单号：<span className="font-mono">{newOrderId}</span></p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => { setNewOrderId(null); bannerDismissed.current = true; router.replace('/account/orders'); }} className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} p-2 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}>✕</button>
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-slate-200/65 rounded-xl shadow-sm border border-gray-200 dark:border-slate-400 p-4 mb-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-600" />
              <input
                type="text"
                placeholder="搜索订单号/产品/收货人/地址..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className={`w-full pl-9 pr-3 py-2 border border-gray-200 dark:border-slate-400 rounded-lg text-[length:var(--type-body)] text-gray-800 dark:text-slate-900 focus:outline-none focus:border-brand-400 placeholder:text-gray-500 dark:placeholder:text-gray-500 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
              />
            </div>
            <div className="flex items-center gap-2">
              <Filter className="w-4 h-4 text-gray-600" />
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value)}
                className={`border border-gray-200 dark:border-slate-400 rounded-lg px-3 py-2 text-[length:var(--type-body)] text-gray-800 dark:text-slate-900 focus:outline-none focus:border-brand-400 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
              >
                <option value="">全部状态</option>
                {STATUS_OPTIONS.map(s => (
                  <option key={s} value={s}>{STATUS_LABELS[s] || s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-200/65 rounded-xl shadow-sm border border-gray-200 dark:border-slate-400 overflow-hidden">
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[length:var(--type-body)]">
                <thead>
                  <tr className="bg-gray-50 dark:bg-slate-200/65 border-b border-gray-200 dark:border-slate-400">
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">订单号</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">收货人</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">收货地址</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">金额</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">状态</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900">时间</th>
                    <th className="text-left px-4 py-3 font-medium text-gray-700 dark:text-slate-900"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr><td colSpan={7} className="text-center py-12 text-gray-600"><EmptyState title={orders.length ? "没有符合条件的订单" : "暂无订单"} icon={<Package className="size-5" />} /></td></tr>
                  ) : paginatedOrders.map(order => (
                    <React.Fragment key={order.id}>
                      <tr
                        className={`border-b border-gray-100 dark:border-slate-400 cursor-pointer ${selectedOrder?.id === order.id ? 'bg-brand-100/50 hover:bg-brand-100/50' : 'hover:bg-gray-50/50 dark:hover:bg-gray-300/50'}`}
                        onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                      >
                        <td className="px-4 py-3 font-mono text-[length:var(--type-meta)] text-gray-600 whitespace-nowrap">
                          {order.id}
                          {order.ownerScope === 'organization' && <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 font-sans text-[10px] text-blue-700">组织采购</span>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-gray-900 dark:text-slate-900">{order.addressSnapshot?.name || '-'}</div>
                        </td>
                        <td className="px-4 py-3 text-gray-700 dark:text-slate-900 truncate max-w-[180px]">{order.addressSnapshot?.address || '-'}</td>
                        <td className="tabular-nums px-4 py-3 font-medium text-gray-900 dark:text-slate-900">¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col items-start gap-1.5">
                            <StatusDot label={STATUS_LABELS[displayedOrderStatus(order)] || order.status} tone={STATUS_TONES[displayedOrderStatus(order)]} />
                            {order.status === 'pending' && order.creditReviewPending && (
                              <StatusDot label="待授信审核" tone="warning" />
                            )}
                            {order.shipments?.length > 0 && (
                              <OrderListLogisticsBadge orderId={order.id} shipments={order.shipments} />
                            )}
                            {order.payment && <AlipayPaymentStatusView payment={order.payment} compact />}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-gray-600 text-[length:var(--type-meta)]"><RelativeTime value={order.createdAt} /></td>
                        <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                              className={`${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} font-medium text-[length:var(--type-meta)] flex items-center gap-1 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                            >
                              <Eye className="w-3.5 h-3.5" /> {selectedOrder?.id === order.id ? '收起' : '详情'}
                            </button>
                            {canCancelOrder(order) && (
                              <LoadingButton onClick={() => cancelOrder(order)} disabled={orderActionId !== null} className="inline-flex items-center gap-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-error-text)] dark:text-red-200 hover:underline disabled:opacity-50" loading={orderActionId === order.id} loadingLabel="正在处理订单…">
                                <XCircle className="w-3.5 h-3.5" />取消订单
                              </LoadingButton>
                            )}
                            {canReorderOrder(order) && (
                              <LoadingButton onClick={() => void reorderOrder(order)} disabled={orderActionId !== null} className={`inline-flex items-center gap-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} disabled:opacity-50`} loading={orderActionId === order.id} loadingLabel="正在再次下单…">
                                <RotateCcw className="w-3.5 h-3.5" />再来一单
                              </LoadingButton>
                            )}
                          </div>
                        </td>
                      </tr>
                      {selectedOrder?.id === order.id && (
                        <tr>
                          <td colSpan={7} className="bg-brand-100/70 dark:bg-brand-900/30 p-4 border-b border-brand-200 dark:border-brand-700">
                            <div className="bg-white dark:bg-slate-200/65 rounded-lg border border-brand-300 dark:border-brand-700 shadow-sm p-4 space-y-4">
                              <div className="space-y-2">
                                <p className="text-[length:var(--type-meta)] text-gray-600 font-medium">发货记录</p>
                                {selectedOrder.shipments.length === 0 ? <p className="text-[length:var(--type-body)] text-gray-500">暂未发货</p> : selectedOrder.shipments.map((shipment) => (
                                  <div key={shipment.id} className="flex items-start gap-2 text-[length:var(--type-body)] text-gray-600">
                                    <Truck className="w-4 h-4 mt-0.5" />
                                    <span>{SHIPPING_LABELS[shipment.method] || shipment.method}{shipment.carrier ? ` · ${shipment.carrier}` : ''}{shipment.trackingNumber ? ` · ${shipment.trackingNumber}` : ''}{shipment.pickupPoint ? ` · ${shipment.pickupPoint}` : ''}<ShipmentProgress shipment={shipment}/></span>
                                  </div>
                                ))}
                              </div>

                              <div>
                                <p className="text-[length:var(--type-meta)] text-gray-600 mb-2 font-medium">产品清单</p>
                                <div className="space-y-3">
                                  {parseItems(selectedOrder.items).map((item, i) => {
                                    const qty = item.quantity || 1;
                                    const shipped = item.shippedQty || 0;
                                    return (
                                      <div key={i} className="bg-gray-50 dark:bg-slate-200/65 rounded-xl p-4 border border-gray-100 dark:border-slate-400">
                                        <div className="flex items-start gap-3 mb-3">
                                          <div className={`w-8 h-8 rounded flex items-center justify-center flex-shrink-0 bg-brand-50 ${uiSurfaces.textInteractive}`}>
                                            <Package className="w-4 h-4" />
                                          </div>
                                          <div className="flex-1">
                                            <p className="text-[length:var(--type-body)] font-medium text-gray-900 dark:text-slate-900">{item.name || '未知产品'}</p>
                                            {item.productId && <p className="text-[length:var(--type-meta)] text-gray-500">SKU: {item.productId}</p>}
                                          </div>
                                        </div>
                                        <div className="grid grid-cols-3 gap-3 text-[length:var(--type-body)]">
                                          <div>
                                            <p className="text-[length:var(--type-meta)] text-gray-600 mb-1">单价</p>
                                            <p className={`tabular-nums font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(item.price || 0)}</p>
                                          </div>
                                          <div>
                                            <p className="text-[length:var(--type-meta)] text-gray-600 mb-1">数量</p>
                                            <p className="tabular-nums font-medium text-gray-700">× {qty}
                                              {shipped > 0 && <span className="tabular-nums text-[length:var(--type-meta)] text-purple-600 ml-1">（已发 {shipped}）</span>}
                                            </p>
                                          </div>
                                          <div>
                                            <p className="text-[length:var(--type-meta)] text-gray-600 mb-1">货期</p>
                                            <p className="font-medium text-gray-700 text-[length:var(--type-meta)]">{item.leadTime || '-'}</p>
                                          </div>
                                        </div>
                                        <div className="mt-2 text-right">
                                          <p className="tabular-nums text-[length:var(--type-body)] font-medium text-gray-800 dark:text-slate-900">小计：{formatPrice((item.price || 0) * qty)}</p>
                                        </div>
                                        <PricingBreakdown snapshot={item.pricingSnapshot} />
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="space-y-2 border-t border-gray-200 pt-4 dark:border-slate-400">
                                <div className="flex justify-between text-[length:var(--type-body)]">
                                  <span className="text-gray-600">商品合计</span>
                                  <span className="tabular-nums text-gray-800 dark:text-slate-900">{formatPrice(selectedOrder.subtotal)}</span>
                                </div>
                                {selectedOrder.adjustments.map((adjustment) => (
                                  <div key={adjustment.id} className="flex justify-between text-[length:var(--type-body)]">
                                    <span className="text-gray-600">{adjustment.label}{adjustment.reason ? ` · ${adjustment.reason}` : ''}</span>
                                    <span className="tabular-nums text-gray-800 dark:text-slate-900">{adjustment.amount >= 0 ? '+' : '−'} {formatPrice(Math.abs(adjustment.amount))}</span>
                                  </div>
                                ))}
                                <div className="flex justify-between items-center border-t border-gray-100 pt-2 dark:border-slate-400">
                                  <span className="font-medium text-gray-700">订单总计</span>
                                  <span className={`text-[length:var(--type-section)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>{formatPrice(selectedOrder.total)}</span>
                                </div>
                              </div>
                              {selectedOrder.paymentMethod && (
                                <div className="space-y-1 text-right text-[length:var(--type-body)] text-gray-600">
                                  <div>
                                    付款方式：<span className="font-medium text-orange-600">{translatePaymentMethod(selectedOrder.paymentMethod)}</span>
                                  </div>
                                  {selectedOrder.invoiceTitle && (
                                    <div>发票抬头：<span className="text-gray-800 dark:text-slate-900">{selectedOrder.invoiceTitle}</span></div>
                                  )}
                                  {selectedOrder.invoiceTaxId && (
                                    <div>统一社会信用代码（税号）：<span className="font-mono tabular-nums text-gray-800 dark:text-slate-900">{selectedOrder.invoiceTaxId}</span></div>
                                  )}
                                </div>
                              )}
                              {selectedOrder.status === 'pending' && selectedOrder.creditReviewPending && (
                                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[length:var(--type-meta)] leading-5 text-amber-900 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-200">
                                  <strong>订单已提交，待人工授信审核：</strong>
                                  当前订单金额超出可用授信额度，暂未占用额度或锁价，待财务审核并确认接单后生效。
                                </div>
                              )}
                              {selectedOrder.ownerPrepaySettlement?.eligible && (
                                <OrderPrepaySettlement
                                  orderId={selectedOrder.id}
                                  paymentMethod={selectedOrder.paymentMethod || ''}
                                  personalPoints={selectedOrder.pointsPersonal ?? selectedOrder.ownerPrepaySettlement.personalPoints}
                                  groupPoints={selectedOrder.pointsGroup ?? selectedOrder.ownerPrepaySettlement.groupPoints}
                                  groupId={selectedOrder.pointsGroupId ?? selectedOrder.ownerPrepaySettlement.groupId}
                                  couponCode={selectedOrder.ownerPrepaySettlement.couponCode}
                                  onSettled={(patch) => {
                                    setOrders((current) => current.map((item) => item.id === patch.id ? { ...item, ...patch } : item));
                                    setSelectedOrder((current) => current?.id === patch.id ? { ...current, ...patch } : current);
                                  }}
                                />
                              )}
                              <AlipayPaymentButton order={selectedOrder} payment={selectedOrder.payment} />
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-700">
              {filtered.length === 0 ? (
                <div className="text-center py-12 text-gray-600"><EmptyState title={orders.length ? "没有符合条件的订单" : "暂无订单"} icon={<Package className="size-5" />} /></div>
              ) : paginatedOrders.map(order => (
                <div key={order.id} className="p-4">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <p className="font-mono text-[length:var(--type-meta)] text-gray-500 mb-1">{order.id}</p>
                      <StatusDot label={STATUS_LABELS[displayedOrderStatus(order)] || order.status} tone={STATUS_TONES[displayedOrderStatus(order)]} />
                      {order.status === 'pending' && order.creditReviewPending && (
                        <StatusDot label="待授信审核" tone="warning" />
                      )}
                      {order.shipments?.length > 0 && (
                        <div className="mt-1"><OrderListLogisticsBadge orderId={order.id} shipments={order.shipments} /></div>
                      )}
                      {order.payment && <div className="mt-1.5"><AlipayPaymentStatusView payment={order.payment} compact /></div>}
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums font-medium text-gray-900 dark:text-slate-900">¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</p>
                      <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]"><RelativeTime value={order.createdAt} /></p>
                    </div>
                  </div>
                  <div className="text-[length:var(--type-body)] text-gray-600 mb-2">
                    收货人：{order.addressSnapshot?.name || '-'}{order.addressSnapshot?.phone ? ` · ${order.addressSnapshot.phone}` : ''}
                  </div>
                  {order.addressSnapshot?.address && (
                    <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mb-3">{order.addressSnapshot.address}</div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => setSelectedOrder(selectedOrder?.id === order.id ? null : order)}
                      className={`min-w-0 flex-1 py-2 text-[length:var(--type-body)] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} font-medium border border-brand-200 dark:border-brand-700 rounded-lg hover:bg-brand-50 dark:hover:bg-brand-900/30 transition-colors min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}
                    >
                      {selectedOrder?.id === order.id ? '收起详情' : '查看详情'}
                    </button>
                    {canCancelOrder(order) && (
                      <LoadingButton onClick={() => cancelOrder(order)} disabled={orderActionId !== null} className="inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 px-3 py-2 text-[length:var(--type-body)] font-medium text-[var(--brand-color-error-text)] dark:text-red-200 hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50" loading={orderActionId === order.id} loadingLabel="正在处理订单…">
                        <XCircle className="h-4 w-4" />取消
                      </LoadingButton>
                    )}
                    {canReorderOrder(order) && (
                      <LoadingButton onClick={() => void reorderOrder(order)} disabled={orderActionId !== null} className={`inline-flex items-center justify-center gap-1 rounded-lg border border-brand-200 px-3 py-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)] disabled:opacity-50`} loading={orderActionId === order.id} loadingLabel="正在再次下单…">
                        <RotateCcw className="h-4 w-4" />再来一单
                      </LoadingButton>
                    )}
                  </div>
                  {selectedOrder?.id === order.id && (
                    <div className="mt-4 p-4 bg-gray-50 dark:bg-slate-200/65 rounded-xl space-y-3 text-[length:var(--type-body)]">
                      {selectedOrder.shipments.length > 0 && (
                        <div>
                          <p className="text-[length:var(--type-meta)] text-gray-500 mb-1">发货记录</p>
                          {selectedOrder.shipments.map((shipment) => <p key={shipment.id} className="text-gray-700 dark:text-slate-900">{SHIPPING_LABELS[shipment.method] || shipment.method}{shipment.trackingNumber ? ` · ${shipment.trackingNumber}` : ''}<ShipmentProgress shipment={shipment}/></p>)}
                        </div>
                      )}
                      {selectedOrder.paymentMethod && (
                        <div className="space-y-1">
                          <p className="text-[length:var(--type-meta)] text-gray-500">付款方式</p>
                          <p className="text-orange-600 font-medium">{translatePaymentMethod(selectedOrder.paymentMethod)}</p>
                          {selectedOrder.invoiceTitle && (
                            <p className="text-[length:var(--type-meta)] text-gray-700 dark:text-slate-900">发票抬头：{selectedOrder.invoiceTitle}</p>
                          )}
                          {selectedOrder.invoiceTaxId && (
                            <p className="font-mono text-[length:var(--type-meta)] tabular-nums text-gray-700 dark:text-slate-900">统一社会信用代码（税号）：{selectedOrder.invoiceTaxId}</p>
                          )}
                        </div>
                      )}
                      {selectedOrder.status === 'pending' && selectedOrder.creditReviewPending && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[length:var(--type-meta)] leading-5 text-amber-900 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-200">
                          <strong>订单已提交，待人工授信审核：</strong>
                          当前订单金额超出可用授信额度，暂未占用额度或锁价，待财务审核并确认接单后生效。
                        </div>
                      )}
                      {selectedOrder.ownerPrepaySettlement?.eligible && (
                        <OrderPrepaySettlement
                          orderId={selectedOrder.id}
                          paymentMethod={selectedOrder.paymentMethod || ''}
                          personalPoints={selectedOrder.pointsPersonal ?? selectedOrder.ownerPrepaySettlement.personalPoints}
                          groupPoints={selectedOrder.pointsGroup ?? selectedOrder.ownerPrepaySettlement.groupPoints}
                          groupId={selectedOrder.pointsGroupId ?? selectedOrder.ownerPrepaySettlement.groupId}
                          couponCode={selectedOrder.ownerPrepaySettlement.couponCode}
                          onSettled={(patch) => {
                            setOrders((current) => current.map((item) => item.id === patch.id ? { ...item, ...patch } : item));
                            setSelectedOrder((current) => current?.id === patch.id ? { ...current, ...patch } : current);
                          }}
                        />
                      )}
                      <AlipayPaymentButton order={selectedOrder} payment={selectedOrder.payment} />
                      <div>
                        <p className="text-[length:var(--type-meta)] text-gray-500 mb-2">产品清单</p>
                        <div className="space-y-2">
                          {parseItems(selectedOrder.items).map((item, i) => (
                            <div key={i} className="bg-white dark:bg-slate-200/75 rounded-lg p-3 border border-gray-100 dark:border-slate-400">
                              <p className="text-gray-800 dark:text-slate-900 font-medium">{item.name || '未知产品'}</p>
                              <p className="tabular-nums text-[length:var(--type-meta)] text-gray-500">¥{item.price} × {item.quantity || 1}</p>
                              <PricingBreakdown snapshot={item.pricingSnapshot} />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 mt-6">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1} className={`px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-400 text-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-800 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}>上一页</button>
              <span className="tabular-nums text-[length:var(--type-body)] text-gray-600">{page} / {totalPages}</span>
              <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={page === totalPages} className={`px-3 py-1.5 rounded-lg border border-gray-200 dark:border-slate-400 text-gray-600 disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-800 min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}>下一页</button>
            </div>
          )}
        </div>
      </div>

      <MobileBottomNav />
      <SiteFooter />
    </div>
  );
}

function OrdersSession() {
  const router = useRouter();
  const { data: session, status } = useSession();
  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login?callbackUrl=/account/orders');
  }, [status, router]);
  if (status !== 'authenticated') return <AccountRecordLoading shape="list" message="正在加载订单…" />;
  const viewer = JSON.stringify([session?.user?.id, session?.user?.email, session?.user?.role]);
  return <OrdersContent key={viewer} viewer={viewer} />;
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<AccountRecordLoading shape="list" message="正在加载订单…" />}>
      <OrdersSession />
    </Suspense>
  );
}
