'use client';

import OrderLogisticsCard from '@/components/customer/OrderLogisticsCard';
import type { CustomerTrackingSummary } from '@/lib/sf-express/types';

import { Fragment, use } from 'react';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import OrderAfterSales from '@/components/account/OrderAfterSales';
import Link from 'next/link';
import {
  XCircle, RotateCcw, User, CreditCard
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import { useMarkNotificationModuleRead } from '@/context/CustomerNotificationsContext';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import AlipayPaymentButton from '@/components/account/AlipayPaymentButton';
import OrderPrepaySettlement from '@/components/account/OrderPrepaySettlement';
import { formatOrderPaymentMethod } from '@/data/payment-methods';
import type { AlipayPaymentSummary } from '@/data/alipay-payment';
import PricingBreakdown from '@/components/order/PricingBreakdown';
import { canCustomerCancelOrder, canReorderFromOrderStatus, displayedOrderStatus } from '@/lib/order-domain';
import { AccountInquiryId, AccountRecordLoading, AccountRecordState, useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { PriceTraceCode } from '@/components/price-trace/PriceTraceCode';
import { PriceTraceSurface } from '@/components/price-trace/PriceTraceSurface';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { formatDate } from '@/components/ui/formatDate';
import { KeyValueList } from '@/components/ui/KeyValueList';
import { StatusDot } from '@/components/ui/StatusDot';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatPoints } from '@/lib/points';
import { useAccountRecord } from '@/components/account/useAccountRecord';
import { isOrderRecord } from '@/lib/account-record-view';

function translatePaymentMethod(method: string): string {
  return formatOrderPaymentMethod(method);
}

type OrderItem = {
  id?: string;
  productId?: string;
  catalogNumber?: string;
  variantId?: string | null;
  spec?: string | null;
  unit?: string | null;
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
  ownerScope?: 'personal' | 'organization';
  email: string;
  items: OrderItem[];
  subtotal: number;
  adjustmentTotal: number;
  total: number;
  status: string;
  paymentMethod?: string;
  invoiceTitle?: string | null;
  invoiceTaxId?: string | null;
  paidAt?: string | null;
  payment?: AlipayPaymentSummary | null;
  adjustments: Array<{ id: string; label: string; amount: number; reason?: string | null }>;
  addressSnapshot?: { name: string; phone: string; address: string; institution?: string };
  shipments: Array<{
    id: string; method: string; status: string; carrier?: string; trackingNumber?: string;
    pickupPoint?: string; contactName?: string; contactPhone?: string; shippedAt?: string; deliveredAt?: string | null;
    fulfillmentParcel?: { status: string } | null; tracking?: CustomerTrackingSummary | null;
  }>;
  createdAt: string;
  updatedAt: string;
  inquiry?: {
    id: string;
    name: string;
    institution: string;
    department?: string;
    address?: string;
    phone?: string;
  };
  quoteOrigin?: { inquiryId: string; quoteId: string; quoteVersion: number; acceptedAt?: string | null } | null;
  pointsPersonal?: number;
  pointsGroup?: number;
  pointsGroupId?: string | null;
  pointsDiscount?: number;
  pointsApplied?: boolean;
  rebatePointsPolicyVersion?: string | null;
  rebatePointsEarned?: number;
  rebatePointsClawedBack?: number;
  rebateSettlementStatus?: 'not_credited' | 'pending' | 'settled' | 'clawed_back' | null;
  ownerPrepaySettlement?: {
    eligible: boolean;
    couponCode: string | null;
    personalPoints: number;
    groupPoints: number;
    groupId: string | null;
  } | null;
  creditReviewPending?: boolean;
};

const STATUS_CONFIG: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'error' | 'info' }> = {
  unpaid: { label: '未付款', tone: 'warning' },
  pending: { label: '待确认', tone: 'warning' },
  confirmed: { label: '已确认', tone: 'info' },
  partially_shipped: { label: '部分发货', tone: 'info' },
  shipped: { label: '已发货', tone: 'info' },
  completed: { label: '已完成', tone: 'success' },
  cancelled: { label: '已取消', tone: 'neutral' },
  closed: { label: '关闭', tone: 'neutral' },
};

const formatPrice = (price: number) =>
  new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(price);

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session, status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(`/login?callbackUrl=${encodeURIComponent(`/account/orders/${encodeURIComponent(id)}`)}`);
    }
  }, [id, status, router]);

  if (status !== 'authenticated') return <AccountRecordLoading shape="detail" message="正在加载订单详情…" />;
  const viewer = JSON.stringify([session?.user?.id, session?.user?.email, session?.user?.role, id]);
  return <OrderDetail key={viewer} id={id} viewer={viewer} />;
}

function validateOrder(value: unknown): value is Order {
  return isOrderRecord(value);
}

function OrderDetail({ id, viewer }: { id: string; viewer: string }) {
  useMarkNotificationModuleRead('orders');
  const router = useRouter();
  const { result, retry, update: setOrder } = useAccountRecord(`/api/orders/${encodeURIComponent(id)}`, validateOrder, id);
  const order = result.status === 'ready' ? result.value : null;
  const parsedItems = order?.items ?? [];
  const [actionLoading, setActionLoading] = useState(false);
  const actionPending = useRef(false);
  const mounted = useRef(false);
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const scope = useMemo(() => order ? JSON.stringify([viewer, order]) : null, [viewer, order]);
  const { requestConfirmation, confirmation } = useAccountConfirmation(scope);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const canCancel = Boolean(order && canCustomerCancelOrder(order));
  const canReorder = Boolean(order && canReorderFromOrderStatus(order.status) && order.items.length > 0);

  function cancelOrder() {
    if (!order || !canCancel || actionPending.current) return;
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
        setActionLoading(true);
        try {
          const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'cancelled', reason: '用户取消订单' }),
          });
          const data = await response.json().catch(() => ({})) as { error?: string };
          if (!isCurrent()) return;
          if (!response.ok) {
            showNotice(data.error === 'ALIPAY_RECEIPT_PENDING_REVIEW'
              ? '已记录取消申请。支付宝到账正由财务核对。'
              : data.error === 'PAID_ORDER_REFUND_REQUIRED'
              ? '已付款订单需要退款审核，暂时不能自助取消。'
              : data.error === 'POINTS_REFUND_FAILED'
                ? '积分没有退回，订单没有取消。请稍后重试。'
                : data.error || '取消订单失败，请稍后重试。');
            return;
          }
          setOrder((current) => ({ ...current, status: 'cancelled' }));
        } finally {
          actionPending.current = false;
          if (mounted.current) setActionLoading(false);
        }
      },
    });
  }

  async function reorderOrder() {
    if (!order || !canReorder || actionPending.current) return;
    clearNotice();
    actionPending.current = true;
    setActionLoading(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/reorder`, { method: 'POST' });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!mounted.current) return;
      if (!response.ok) {
        showNotice(data.error || '再次下单失败，请稍后重试。');
        return;
      }
      router.push('/cart');
    } catch {
      if (mounted.current) showNotice('网络错误，请稍后重试。');
    } finally {
      actionPending.current = false;
      if (mounted.current) setActionLoading(false);
    }
  }

  if (result.status === 'loading') return <AccountRecordLoading shape="detail" message="正在加载订单详情…" />;
  if (!order) {
    const missing = result.status === 'missing';
    return (
      <div className="min-h-screen libereal-service-page flex flex-col">
        <AdaptiveHeader />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
          <h1 className="mb-4 text-[length:var(--type-display)] font-medium">订单详情</h1>
          <AccountRecordState message={missing ? '订单不存在' : '订单详情暂时加载失败，请重试。'} onRetry={missing ? undefined : retry} back={{ href: '/account/orders', label: '返回我的订单' }} />
        </main>
        <MobileBottomNav />
        <SiteFooter />
      </div>
    );
  }

  const s = STATUS_CONFIG[displayedOrderStatus(order)] || STATUS_CONFIG['pending'];

  return (
    <div className="min-h-screen libereal-service-page flex flex-col">
      <AdaptiveHeader />

      <main className="flex-1 max-w-6xl mx-auto w-full px-4 py-8 space-y-5">
        {notice}
        {confirmation}

        <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-6">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="mb-1 text-[length:var(--type-display)] font-medium text-gray-900 dark:text-slate-900">订单详情</h1>
              <p className="text-[length:var(--type-meta)] font-mono text-[var(--brand-color-text-secondary)]">{order.id}</p>
              <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5">
                {formatDate(order.createdAt)}
              </p>
              {order.ownerScope === 'organization' && <p className="mt-1 text-[length:var(--type-meta)] text-gray-500 dark:text-slate-600">组织采购记录 · {order.inquiry?.institution || '当前组织'}</p>}
            </div>
            <div className="flex flex-col items-end gap-2">
              <StatusDot label={s.label} tone={s.tone} />
              <div className="flex flex-wrap justify-end gap-2">
                {canCancel && (
                  <LoadingButton onClick={cancelOrder} loading={actionLoading} loadingLabel="正在处理订单…" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-error-text)] dark:text-red-200 hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50">
                    <XCircle className="h-3.5 w-3.5" />取消订单
                  </LoadingButton>
                )}
                {canReorder && (
                  <LoadingButton onClick={() => void reorderOrder()} loading={actionLoading} loadingLabel="正在再次下单…" className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-brand-200 px-3 py-1.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)] disabled:opacity-50`}>
                    <RotateCcw className="h-3.5 w-3.5" />再来一单
                  </LoadingButton>
                )}
              </div>
            </div>
          </div>

          {order.status === 'pending' && order.creditReviewPending && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[length:var(--type-body)] text-amber-900 dark:border-amber-500/40 dark:bg-amber-900/20 dark:text-amber-100">
              <p className="font-medium">订单已提交，待人工授信审核</p>
              <p className="mt-1 text-[length:var(--type-meta)] leading-5 text-amber-800 dark:text-amber-200">
                本单金额超出您当前的可用授信额度，暂未占用授信额度也尚未正式接单。请等待 Libereal 工作人员人工核对授信后再确认接单；如需尽快安排采购，也可以联系客服沟通调额或改用支付宝付款。
              </p>
            </div>
          )}

          <OrderLogisticsCard orderId={order.id} initialShipments={order.shipments} />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">

          <div className="lg:col-span-1 space-y-5">
            {order.inquiry && (
              <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-5">
                <h2 className="font-medium text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                  <User className={`w-4 h-4 ${uiSurfaces.textInteractive}`} /> 采购信息
                </h2>
                <KeyValueList items={[
                  { label: '姓名', value: order.inquiry.name },
                  { label: '邮箱', value: order.email },
                  ...(order.inquiry.phone ? [{ label: '电话', value: order.inquiry.phone }] : []),
                  { label: '单位', value: order.inquiry.institution },
                  ...(order.inquiry.department ? [{ label: '部门', value: order.inquiry.department }] : []),
                  ...(order.inquiry.address ? [{ label: '通讯地址', value: order.inquiry.address }] : []),
                ]} />
              </div>
            )}

            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 p-5">
              <h2 className="font-medium text-gray-800 dark:text-slate-900 mb-4 flex items-center gap-2">
                <CreditCard className={`w-4 h-4 ${uiSurfaces.textInteractive}`} /> 订单信息
              </h2>
              <div className="space-y-3 text-[length:var(--type-body)]">
                {order.quoteOrigin && (
                  <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-3 dark:border-brand-500/30 dark:bg-brand-500/10">
                    <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>报价来源追溯</p>
                    <div className="mt-2 space-y-1 text-[length:var(--type-meta)] leading-5 text-gray-700 dark:text-slate-700">
                      <div className="flex flex-wrap items-start gap-1">
                        <span className="pt-1">询价</span>
                        <AccountInquiryId id={order.quoteOrigin.inquiryId} size="compact" />
                      </div>
                      <Link href={`/account/inquiries/${encodeURIComponent(order.quoteOrigin.inquiryId)}?quoteId=${encodeURIComponent(order.quoteOrigin.quoteId)}&version=${order.quoteOrigin.quoteVersion}`} className={`flex items-center break-all font-mono underline underline-offset-2 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} min-h-[44px] min-w-[44px] ${uiSurfaces.focusRing}`}>
                        报价 {order.quoteOrigin.quoteId} · v{order.quoteOrigin.quoteVersion} → 订单 {order.id}
                      </Link>
                    </div>
                  </div>
                )}
                <KeyValueList className="max-lg:[&>.dv-kv-row]:grid-cols-[minmax(0,1fr)_minmax(0,2.5fr)] max-lg:[&>.dv-kv-row]:gap-x-2" items={[
                  { label: '付款方式', value: translatePaymentMethod(order.paymentMethod || '') || '-' },
                  ...(order.invoiceTitle ? [{ label: '发票抬头', value: order.invoiceTitle }] : []),
                  ...(order.invoiceTaxId ? [{ label: '统一社会信用代码（税号）', value: <span className="font-mono tabular-nums">{order.invoiceTaxId}</span> }] : []),
                  { label: '下单时间', value: <span className="tabular-nums">{formatDate(order.createdAt)}</span> },
                  ...(order.inquiryId ? [{ label: '关联询价', value: <AccountInquiryId id={order.inquiryId} size="compact" className="max-w-full" /> }] : []),
                ]} />
                {order.ownerPrepaySettlement?.eligible && (
                  <OrderPrepaySettlement
                    orderId={order.id}
                    paymentMethod={order.paymentMethod || ''}
                    personalPoints={order.pointsPersonal ?? order.ownerPrepaySettlement.personalPoints}
                    groupPoints={order.pointsGroup ?? order.ownerPrepaySettlement.groupPoints}
                    groupId={order.pointsGroupId ?? order.ownerPrepaySettlement.groupId}
                    couponCode={order.ownerPrepaySettlement.couponCode}
                    onSettled={(patch) => setOrder((current) => current ? { ...current, ...patch } : current)}
                  />
                )}
                <AlipayPaymentButton order={order} payment={order.payment} className="pt-1" />
              </div>
            </div>
          </div>

          <div className="lg:col-span-2">
            <div className="bg-white dark:bg-slate-200/65 rounded-brand-lg shadow-sm border border-gray-100 dark:border-slate-400 overflow-hidden">
              <div className="px-5 py-4 border-b border-gray-100 dark:border-slate-400 bg-gray-50/50 dark:bg-slate-200/55">
                <h2 className="font-medium text-gray-800 dark:text-slate-900">订单产品明细</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[length:var(--type-body)] text-left">
                  <thead className="bg-gray-50 dark:bg-slate-200/55 text-gray-500 dark:text-slate-600 border-b border-gray-100 dark:border-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-medium">产品</th>
                      <th className="px-4 py-3 font-medium text-center">单价</th>
                      <th className="px-4 py-3 font-medium text-center">数量</th>
                      <th className="px-4 py-3 font-medium text-center">已发货</th>
                      <th className="px-4 py-3 font-medium text-right">小计</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50 dark:divide-slate-400">
                    {parsedItems.map((item, i) => {
                      const qty = item.quantity || 1;
                      const shipped = item.shippedQty || 0;

                      return (
                        <Fragment key={item.id || `${item.catalogNumber || item.productId || 'item'}-${i}`}>
                        <tr className="hover:bg-gray-50/30 dark:hover:bg-slate-200/45">
                          <td className="px-4 py-3">
                            <div className="font-medium text-gray-800 dark:text-slate-900">{item.name || '未知产品'}</div>
                            {(item.spec || item.unit) && <div className="text-[length:var(--type-meta)] text-gray-500">规格：{item.spec || '-'} · 单位：{item.unit || '-'}</div>}
                            {item.productId ? (
                              <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)] mt-0.5 font-mono">
                                SKU: {item.productId}
                                <PriceTraceCode itemKey={`acct-order-item:${order.id}:${item.productId}`} separator=" · " />
                              </div>
                            ) : (
                              <PriceTraceCode itemKey={`acct-order-item:${order.id}:${i}`} className="mt-0.5 inline-block" />
                            )}
                            {item.leadTime && (
                              <div className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">货期: {item.leadTime}</div>
                            )}
                          </td>
                          <td className={`px-4 py-3 text-center ${uiSurfaces.textInteractive} font-medium tabular-nums`}>
                            <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5">
                              <PriceTraceSurface itemKey={`acct-order-unit:${order.id}:${item.productId || i}`} />
                              <span className="relative z-10">{formatPrice(item.price || 0)}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex items-center justify-center w-8 h-6 bg-gray-100 dark:bg-slate-200 rounded text-gray-700 dark:text-slate-700 font-medium text-[length:var(--type-meta)]">
                              × {qty}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            {shipped > 0 ? (
                              <span className="tabular-nums text-[length:var(--type-meta)] text-purple-600 dark:text-orange-400 font-medium">{shipped}</span>
                            ) : (
                              <span className="text-[length:var(--type-meta)] text-[var(--brand-color-text-secondary)]">-</span>
                            )}
                          </td>
                          <td className={`px-4 py-3 text-right font-medium ${uiSurfaces.textInteractive} tabular-nums`}>
                            <div className="relative isolate -mx-1 inline-block overflow-hidden rounded px-1 py-0.5">
                              <PriceTraceSurface itemKey={`acct-order-sub:${order.id}:${item.productId || i}`} />
                              <span className="relative z-10">{formatPrice((item.price || 0) * qty)}</span>
                            </div>
                          </td>
                        </tr>
                        {item.pricingSnapshot && (
                          <tr>
                            <td colSpan={5} className="px-4 pb-4 pt-0">
                              <PricingBreakdown snapshot={item.pricingSnapshot} />
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="relative isolate overflow-hidden px-5 py-4 bg-gray-50 dark:bg-slate-200/55 border-t border-gray-100 dark:border-slate-400">
                <PriceTraceSurface itemKey={`acct-order-total:${order.id}`} guardTamper />
                <div className="relative z-10 ml-auto max-w-sm space-y-2">
                  <div className="flex justify-between gap-8 text-[length:var(--type-body)]">
                    <span className="text-gray-500">商品合计</span>
                    <span className="tabular-nums text-gray-800 dark:text-slate-900">{formatPrice(order.subtotal)}</span>
                  </div>
                  {order.adjustments.map((adjustment) => (
                    <div key={adjustment.id} className="flex justify-between gap-8 text-[length:var(--type-body)]">
                      <span className="text-gray-500">{adjustment.label}{adjustment.reason ? ` · ${adjustment.reason}` : ''}</span>
                      <span className="tabular-nums text-gray-800 dark:text-slate-900">{adjustment.amount >= 0 ? '+' : '−'} {formatPrice(Math.abs(adjustment.amount))}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-8 border-t border-gray-200 pt-2 dark:border-slate-400">
                    <span className="text-[length:var(--type-body)] font-medium text-gray-700">
                      订单合计
                      <PriceTraceCode itemKey={`acct-order-total:${order.id}`} separator=" · " />
                    </span>
                    <span className={`text-[length:var(--type-section)] font-medium tabular-nums ${uiSurfaces.textInteractive}`}>{formatPrice(order.total)}</span>
                  </div>
                  {order.rebatePointsPolicyVersion && !['cancelled', 'closed'].includes(order.status) && (order.rebatePointsEarned ?? 0) > 0 && (() => {
                    const netEarned = Math.max(0, (order.rebatePointsEarned ?? 0) - (order.rebatePointsClawedBack ?? 0));
                    const settled = order.rebateSettlementStatus === 'settled';
                    const statusText = order.rebateSettlementStatus === 'settled'
                      ? '已入账'
                      : order.rebateSettlementStatus === 'pending'
                        ? '待解冻'
                        : order.rebateSettlementStatus === 'clawed_back'
                          ? '已扣回'
                          : '待确认';
                    return (
                      <div className="flex justify-between gap-8 text-[length:var(--type-meta)] tabular-nums">
                        <span className="text-[var(--brand-color-text-secondary)]">
                          {settled ? '已获 Green Points' : '预计获得 Green Points'}
                        </span>
                        <span className={`font-medium ${uiSurfaces.textInteractive}`}>
                          +{formatPoints(netEarned)} Green Points · {statusText}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
            <OrderAfterSales key={order.id} orderId={order.id} items={parsedItems}/>
          </div>
        </div>

      </main>

      <MobileBottomNav />
      <SiteFooter />

    </div>
  );
}
