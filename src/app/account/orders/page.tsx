'use client';

import ShipmentProgress, { OrderListLogisticsBadge } from '@/components/customer/ShipmentProgress';
import type { CustomerTrackingSummary } from '@/lib/sf-express/types';

import React, { useEffect, useLayoutEffect, useMemo, useState, useRef, Suspense, startTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';

import { Package, Search, Check, Truck, Eye, XCircle, RotateCcw } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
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
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">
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

      <main className="flex-1">
        <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 lg:pb-12">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户', href: '/account' },
            { label: '我的订单' }
          ]} />

          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <AccountSidebar activeKey="orders" />
            <div className="min-w-0 flex-1">
          <header className="mb-5 flex flex-wrap items-end justify-between gap-3 pt-1">
            <div>
              <h1 className="libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] text-[var(--brand-color-text)]">我的订单</h1>
              <p className="mt-1 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">管理您的订单</p>
            </div>
          </header>

          {notice && <div className="mb-4">{notice}</div>}
          {confirmation}

          {newOrderId && (
            <div className={`mb-5 flex items-center justify-between gap-4 rounded-brand border border-[var(--brand-color-border)] px-4 py-3 ${uiSurfaces.statusSuccess}`}>
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]">
                  <Check className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[length:var(--type-body)] font-medium">订单已生成</p>
                  <p className="text-[length:var(--type-meta)]">订单号：<span className="libereal-inline-code font-mono">{newOrderId}</span></p>
                </div>
              </div>
              <button
                type="button"
                aria-label="关闭订单生成提示"
                onClick={() => { setNewOrderId(null); bannerDismissed.current = true; router.replace('/account/orders'); }}
                className={`min-h-[44px] min-w-[44px] rounded-brand text-[length:var(--type-meta)] transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
              >
                ✕
              </button>
            </div>
          )}

          <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="订单状态筛选">
              <button
                type="button"
                aria-pressed={statusFilter === ''}
                onClick={() => { setStatusFilter(''); setPage(1); }}
                className={`min-h-[44px] rounded-brand border px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${
                  statusFilter === ''
                    ? uiSurfaces.buttonPrimary
                    : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                } ${uiSurfaces.focusRing}`}
              >
                全部
              </button>
              {STATUS_OPTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={statusFilter === s}
                  onClick={() => { setStatusFilter(s); setPage(1); }}
                  className={`min-h-[44px] rounded-brand border px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${
                    statusFilter === s
                      ? uiSurfaces.buttonPrimary
                      : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
                  } ${uiSurfaces.focusRing}`}
                >
                  {STATUS_LABELS[s] || s}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72 lg:shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]" />
              <input
                type="text"
                placeholder="搜索订单号或收货人..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                className={`${uiSurfaces.input} min-h-[44px] w-full pl-9 pr-3 text-[length:var(--type-meta)]`}
              />
            </div>
          </div>

          <div className={`${uiSurfaces.panel} overflow-hidden rounded-brand-lg`}>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[length:var(--type-card-body)]">
                <thead>
                  <tr className="border-b border-[var(--brand-color-border)] bg-[var(--surface-muted)]">
                    <th className="px-4 py-3 text-left text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">订单号</th>
                    <th className="px-4 py-3 text-left text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">收货人</th>
                    <th className="px-4 py-3 text-left text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">收货地址</th>
                    <th className="px-4 py-3 text-right text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">金额</th>
                    <th className="px-4 py-3 text-left text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">状态</th>
                    <th className="px-4 py-3 text-left text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">时间</th>
                    <th className="px-4 py-3 text-right text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-secondary)]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--brand-color-border)]">
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-[var(--brand-color-text-secondary)]">
                        <EmptyState title={orders.length ? '没有符合条件的订单' : '暂无订单'} icon={<Package className="size-5" />} />
                      </td>
                    </tr>
                  ) : paginatedOrders.map((order) => {
                    const isExpanded = selectedOrder?.id === order.id;
                    const displayStatus = displayedOrderStatus(order);
                    return (
                      <React.Fragment key={order.id}>
                        <tr
                          className={`cursor-pointer transition-colors ${isExpanded ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]'}`}
                          onClick={() => setSelectedOrder(isExpanded ? null : order)}
                        >
                          <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text)]">
                            {order.id}
                            {order.ownerScope === 'organization' && (
                              <span className="ml-2 inline-block rounded border border-[var(--brand-color-border)] px-1.5 py-0.5 font-sans text-[11px] font-normal text-[var(--brand-color-text-secondary)]">
                                组织采购
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-medium text-[var(--brand-color-text)]">{order.addressSnapshot?.name || '-'}</td>
                          <td className="max-w-[200px] truncate px-4 py-3.5 text-[var(--brand-color-text-secondary)]">{order.addressSnapshot?.address || '-'}</td>
                          <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-medium text-[var(--brand-color-text)]">
                            ¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex flex-col items-start gap-1">
                              <StatusDot label={STATUS_LABELS[displayStatus] || order.status} tone={STATUS_TONES[displayStatus]} />
                              {order.status === 'pending' && order.creditReviewPending && (
                                <StatusDot label="待授信审核" tone="warning" />
                              )}
                              {order.shipments?.length > 0 && (
                                <OrderListLogisticsBadge orderId={order.id} shipments={order.shipments} />
                              )}
                              {order.payment && <AlipayPaymentStatusView payment={order.payment} compact />}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                            <RelativeTime value={order.createdAt} />
                          </td>
                          <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(isExpanded ? null : order)}
                                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 px-1.5 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                              >
                                <Eye className="h-3.5 w-3.5" /> {isExpanded ? '收起' : '详情'}
                              </button>
                              {canCancelOrder(order) && (
                                <LoadingButton
                                  onClick={() => cancelOrder(order)}
                                  disabled={orderActionId !== null}
                                  className="inline-flex min-h-[44px] items-center gap-1 px-1.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-error-text)] hover:underline disabled:opacity-50"
                                  loading={orderActionId === order.id}
                                  loadingLabel="正在处理订单…"
                                >
                                  <XCircle className="h-3.5 w-3.5" />取消订单
                                </LoadingButton>
                              )}
                              {canReorderOrder(order) && (
                                <LoadingButton
                                  onClick={() => void reorderOrder(order)}
                                  disabled={orderActionId !== null}
                                  className={`inline-flex min-h-[44px] items-center gap-1 px-1.5 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} disabled:opacity-50`}
                                  loading={orderActionId === order.id}
                                  loadingLabel="正在再次下单…"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" />再来一单
                                </LoadingButton>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isExpanded && selectedOrder && (
                          <tr className="bg-[var(--surface-muted)]">
                            <td colSpan={7} className="p-5">
                              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                                <div className="space-y-4 lg:col-span-7">
                                  <div>
                                    <p className="mb-2.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">产品清单</p>
                                    <div className="divide-y divide-[var(--brand-color-border)] border-y border-[var(--brand-color-border)]">
                                      {parseItems(selectedOrder.items).map((item, i) => {
                                        const qty = item.quantity || 1;
                                        const shipped = item.shippedQty || 0;
                                        return (
                                          <div key={i} className="py-3">
                                            <div className="flex items-start justify-between gap-4">
                                              <div className="min-w-0 flex-1">
                                                <p className="text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">{item.name || '未知产品'}</p>
                                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                                  {item.productId && <span className="font-mono">{item.productId}</span>}
                                                  <span className="tabular-nums">单价 {formatPrice(item.price || 0)}</span>
                                                  <span className="tabular-nums">
                                                    数量 {qty}
                                                    {shipped > 0 ? ` · 已发 ${shipped}` : ''}
                                                  </span>
                                                  <span>货期：{item.leadTime || '-'}</span>
                                                </div>
                                              </div>
                                              <p className="tabular-nums shrink-0 text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-text)]">
                                                {formatPrice((item.price || 0) * qty)}
                                              </p>
                                            </div>
                                            <PricingBreakdown snapshot={item.pricingSnapshot} />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>

                                  <div className="space-y-1.5 pt-1 text-[length:var(--type-card-body)]">
                                    <div className="flex items-center justify-between">
                                      <span className="text-[var(--brand-color-text-secondary)]">商品合计</span>
                                      <span className="tabular-nums text-[var(--brand-color-text)]">{formatPrice(selectedOrder.subtotal)}</span>
                                    </div>
                                    {selectedOrder.adjustments.map((adjustment) => (
                                      <div key={adjustment.id} className="flex items-center justify-between">
                                        <span className="text-[var(--brand-color-text-secondary)]">
                                          {adjustment.label}{adjustment.reason ? ` · ${adjustment.reason}` : ''}
                                        </span>
                                        <span className={`tabular-nums ${adjustment.amount < 0 ? 'text-[var(--brand-color-error-text)]' : 'text-[var(--brand-color-text)]'}`}>
                                          {adjustment.amount >= 0 ? '+' : '−'} {formatPrice(Math.abs(adjustment.amount))}
                                        </span>
                                      </div>
                                    ))}
                                    <div className="flex items-baseline justify-between border-t border-[var(--brand-color-border)] pt-2.5">
                                      <span className="font-medium text-[var(--brand-color-text)]">订单总计</span>
                                      <span className={`tabular-nums text-[length:var(--type-section)] font-medium ${uiSurfaces.textInteractive}`}>
                                        {formatPrice(selectedOrder.total)}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="space-y-5 lg:col-span-5 lg:border-l lg:border-[var(--brand-color-border)] lg:pl-6">
                                  <div className="space-y-2">
                                    <p className="text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">发货记录</p>
                                    {selectedOrder.shipments.length === 0 ? (
                                      <p className="text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">暂未发货</p>
                                    ) : selectedOrder.shipments.map((shipment) => (
                                      <div key={shipment.id} className="flex items-start gap-2 text-[length:var(--type-card-body)] text-[var(--brand-color-text)]">
                                        <Truck className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" />
                                        <div className="min-w-0 flex-1">
                                          <p>
                                            {SHIPPING_LABELS[shipment.method] || shipment.method}
                                            {shipment.carrier ? ` · ${shipment.carrier}` : ''}
                                            {shipment.trackingNumber ? <span className="ml-1 font-mono">{shipment.trackingNumber}</span> : ''}
                                            {shipment.pickupPoint ? ` · ${shipment.pickupPoint}` : ''}
                                          </p>
                                          <ShipmentProgress shipment={shipment} />
                                        </div>
                                      </div>
                                    ))}
                                  </div>

                                  {selectedOrder.paymentMethod && (
                                    <div className="space-y-1.5 border-t border-[var(--brand-color-border)] pt-4 text-[length:var(--type-card-body)]">
                                      <p className="mb-2 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">付款与开票信息</p>
                                      <div className="flex items-baseline justify-between gap-4">
                                        <span className="text-[var(--brand-color-text-secondary)]">付款方式</span>
                                        <span className="font-medium text-[var(--brand-color-text)]">{translatePaymentMethod(selectedOrder.paymentMethod)}</span>
                                      </div>
                                      {selectedOrder.invoiceTitle && (
                                        <div className="flex items-baseline justify-between gap-4">
                                          <span className="shrink-0 text-[var(--brand-color-text-secondary)]">发票抬头</span>
                                          <span className="text-right text-[var(--brand-color-text)]">{selectedOrder.invoiceTitle}</span>
                                        </div>
                                      )}
                                      {selectedOrder.invoiceTaxId && (
                                        <div className="flex items-baseline justify-between gap-4">
                                          <span className="shrink-0 text-[var(--brand-color-text-secondary)]">统一社会信用代码（税号）</span>
                                          <span className="font-mono tabular-nums text-[var(--brand-color-text)]">{selectedOrder.invoiceTaxId}</span>
                                        </div>
                                      )}
                                    </div>
                                  )}

                                  {selectedOrder.status === 'pending' && selectedOrder.creditReviewPending && (
                                    <div className={`rounded-brand p-3 text-[length:var(--type-card-meta)] leading-5 ${uiSurfaces.statusWarning}`}>
                                      <span className="font-medium">订单已提交，待人工授信审核：</span>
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
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-[var(--brand-color-border)] md:hidden">
              {filtered.length === 0 ? (
                <div className="py-12 text-center text-[var(--brand-color-text-secondary)]">
                  <EmptyState title={orders.length ? '没有符合条件的订单' : '暂无订单'} icon={<Package className="size-5" />} />
                </div>
              ) : paginatedOrders.map((order) => {
                const isExpanded = selectedOrder?.id === order.id;
                const displayStatus = displayedOrderStatus(order);
                return (
                  <div key={order.id} className="p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="mb-1 font-mono text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{order.id}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusDot label={STATUS_LABELS[displayStatus] || order.status} tone={STATUS_TONES[displayStatus]} />
                          {order.status === 'pending' && order.creditReviewPending && (
                            <StatusDot label="待授信审核" tone="warning" />
                          )}
                        </div>
                        {order.shipments?.length > 0 && (
                          <div className="mt-1"><OrderListLogisticsBadge orderId={order.id} shipments={order.shipments} /></div>
                        )}
                        {order.payment && <div className="mt-1.5"><AlipayPaymentStatusView payment={order.payment} compact /></div>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="tabular-nums font-medium text-[var(--brand-color-text)]">¥{order.total.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}</p>
                        <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]"><RelativeTime value={order.createdAt} /></p>
                      </div>
                    </div>
                    <div className="mb-1 text-[length:var(--type-card-body)] text-[var(--brand-color-text-secondary)]">
                      收货人：{order.addressSnapshot?.name || '-'}{order.addressSnapshot?.phone ? ` · ${order.addressSnapshot.phone}` : ''}
                    </div>
                    {order.addressSnapshot?.address && (
                      <div className="mb-3 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{order.addressSnapshot.address}</div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedOrder(isExpanded ? null : order)}
                        className={`min-h-[44px] min-w-[44px] flex-1 rounded-brand border border-[var(--brand-color-border)] px-3 py-2 text-[length:var(--type-card-body)] font-medium transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                      >
                        {isExpanded ? '收起详情' : '查看详情'}
                      </button>
                      {canCancelOrder(order) && (
                        <LoadingButton
                          onClick={() => cancelOrder(order)}
                          disabled={orderActionId !== null}
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-brand border border-[var(--brand-color-error-border)] px-3 py-2 text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50`}
                          loading={orderActionId === order.id}
                          loadingLabel="正在处理订单…"
                        >
                          <XCircle className="h-4 w-4" />取消
                        </LoadingButton>
                      )}
                      {canReorderOrder(order) && (
                        <LoadingButton
                          onClick={() => void reorderOrder(order)}
                          disabled={orderActionId !== null}
                          className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-brand border border-[var(--brand-color-border)] px-3 py-2 text-[length:var(--type-card-body)] font-medium hover:bg-[var(--surface-hover)] disabled:opacity-50 ${uiSurfaces.textInteractive}`}
                          loading={orderActionId === order.id}
                          loadingLabel="正在再次下单…"
                        >
                          <RotateCcw className="h-4 w-4" />再来一单
                        </LoadingButton>
                      )}
                    </div>
                    {isExpanded && selectedOrder && (
                      <div className="mt-4 space-y-4 border-t border-[var(--brand-color-border)] pt-4 text-[length:var(--type-card-body)]">
                        {selectedOrder.shipments.length > 0 && (
                          <div className="space-y-1">
                            <p className="text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">发货记录</p>
                            {selectedOrder.shipments.map((shipment) => (
                              <div key={shipment.id} className="text-[var(--brand-color-text)]">
                                {SHIPPING_LABELS[shipment.method] || shipment.method}
                                {shipment.trackingNumber ? <span className="ml-1 font-mono">{shipment.trackingNumber}</span> : ''}
                                <ShipmentProgress shipment={shipment} />
                              </div>
                            ))}
                          </div>
                        )}
                        {selectedOrder.paymentMethod && (
                          <div className="space-y-1">
                            <p className="text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">付款与开票信息</p>
                            <p className="font-medium text-[var(--brand-color-text)]">{translatePaymentMethod(selectedOrder.paymentMethod)}</p>
                            {selectedOrder.invoiceTitle && (
                              <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">发票抬头：{selectedOrder.invoiceTitle}</p>
                            )}
                            {selectedOrder.invoiceTaxId && (
                              <p className="font-mono text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                                统一社会信用代码（税号）：{selectedOrder.invoiceTaxId}
                              </p>
                            )}
                          </div>
                        )}
                        {selectedOrder.status === 'pending' && selectedOrder.creditReviewPending && (
                          <div className={`rounded-brand p-3 text-[length:var(--type-card-meta)] leading-5 ${uiSurfaces.statusWarning}`}>
                            <span className="font-medium">订单已提交，待人工授信审核：</span>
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
                          <p className="mb-2 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-secondary)]">产品清单</p>
                          <div className="divide-y divide-[var(--brand-color-border)] border-y border-[var(--brand-color-border)]">
                            {parseItems(selectedOrder.items).map((item, i) => (
                              <div key={i} className="py-2.5">
                                <p className="font-medium text-[var(--brand-color-text)]">{item.name || '未知产品'}</p>
                                <p className="tabular-nums text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                                  ¥{item.price} × {item.quantity || 1}
                                </p>
                                <PricingBreakdown snapshot={item.pricingSnapshot} />
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {totalPages > 1 && (
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className={`min-h-[44px] min-w-[44px] rounded-brand border border-[var(--brand-color-border)] px-3.5 py-2 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40 ${uiSurfaces.focusRing}`}
              >
                上一页
              </button>
              <span className="tabular-nums text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">{page} / {totalPages}</span>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className={`min-h-[44px] min-w-[44px] rounded-brand border border-[var(--brand-color-border)] px-3.5 py-2 text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-40 ${uiSurfaces.focusRing}`}
              >
                下一页
              </button>
            </div>
          )}
            </div>
          </div>
        </div>
      </main>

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
