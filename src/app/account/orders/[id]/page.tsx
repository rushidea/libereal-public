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
  ArrowLeft, XCircle, RotateCcw, User, CreditCard, FileText, Download
} from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import AccountSidebar from '@/components/account/AccountSidebar';
import Breadcrumb from '@/components/Breadcrumb';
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
  customerInvoices?: Array<{
    id: string;
    number: string;
    issuer: string;
    recipient: string;
    amountCents: number;
    grossCents: number;
    issuedAt: string;
    downloadable: boolean;
    ext: 'pdf' | 'ofd' | null;
  }>;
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
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
          <Breadcrumb items={[
            { label: '首页', href: '/' },
            { label: '我的账户', href: '/account' },
            { label: '我的订单', href: '/account/orders' },
            { label: '订单详情' },
          ]} />
          <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
            <AccountSidebar activeKey="orders" />
            <div className="min-w-0 flex-1">
              <h1 className={`mb-4 libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>订单详情</h1>
              <AccountRecordState message={missing ? '订单不存在' : '订单详情暂时加载失败，请重试。'} onRetry={missing ? undefined : retry} back={{ href: '/account/orders', label: '返回我的订单' }} />
            </div>
          </div>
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

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 sm:px-6 lg:pb-12">
        <Breadcrumb items={[
          { label: '首页', href: '/' },
          { label: '我的账户', href: '/account' },
          { label: '我的订单', href: '/account/orders' },
          { label: '订单详情' },
        ]} />
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          <AccountSidebar activeKey="orders" />
          <div className="min-w-0 flex-1 space-y-5">
        {notice}
        {confirmation}

        <div className={`rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Link href="/account/orders" aria-label="返回我的订单" className={`grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-brand border border-[var(--brand-color-border)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}>
                <ArrowLeft aria-hidden="true" className={`h-4 w-4 ${uiSurfaces.textSecondary}`} />
              </Link>
              <div>
                <h1 className={`libereal-heading-balance text-[length:var(--type-display)] font-medium leading-[1.15] tracking-[-0.03em] ${uiSurfaces.titleText}`}>订单详情</h1>
                <p className={`mt-1 text-[length:var(--type-meta)] font-mono ${uiSurfaces.mutedText}`}>{order.id}</p>
                <p className={`mt-0.5 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                  {formatDate(order.createdAt)}
                </p>
                {order.ownerScope === 'organization' && <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>组织采购记录 · {order.inquiry?.institution || '当前组织'}</p>}
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <StatusDot label={s.label} tone={s.tone} />
              <div className="flex flex-wrap justify-end gap-2">
                {canCancel && (
                  <LoadingButton onClick={cancelOrder} loading={actionLoading} loadingLabel="正在处理订单…" className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand border border-[var(--brand-color-error-border)] px-3 py-1.5 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50 ${uiSurfaces.focusRing}`}>
                    <XCircle className="h-3.5 w-3.5" />取消订单
                  </LoadingButton>
                )}
                {canReorder && (
                  <LoadingButton onClick={() => void reorderOrder()} loading={actionLoading} loadingLabel="正在再次下单…" className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand border border-[var(--brand-color-primary-border)] px-3 py-1.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} hover:bg-[var(--surface-hover)] disabled:opacity-50 ${uiSurfaces.focusRing}`}>
                    <RotateCcw className="h-3.5 w-3.5" />再来一单
                  </LoadingButton>
                )}
              </div>
            </div>
          </div>

          {order.status === 'pending' && order.creditReviewPending && (
            <div className="mb-4 rounded-brand border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] p-4 text-[length:var(--type-body)] text-[var(--brand-color-warning-text)]">
              <p className="font-medium">订单已提交，待人工授信审核</p>
              <p className="mt-1 text-[length:var(--type-meta)] leading-5 opacity-90">
                本单金额超出您当前的可用授信额度，暂未占用授信额度也尚未正式接单。请等待 Libereal 工作人员人工核对授信后再确认接单；如需尽快安排采购，也可以联系客服沟通调额或改用支付宝付款。
              </p>
            </div>
          )}

          <OrderLogisticsCard orderId={order.id} initialShipments={order.shipments} />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">

          <div className="space-y-5 lg:col-span-1">
            {order.inquiry && (
              <div className={`rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
                <h2 className={`mb-4 flex items-center gap-2 font-medium ${uiSurfaces.titleText}`}>
                  <User className={`h-4 w-4 ${uiSurfaces.textInteractive}`} /> 采购信息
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

            <div className={`rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
              <h2 className={`mb-4 flex items-center gap-2 font-medium ${uiSurfaces.titleText}`}>
                <CreditCard className={`h-4 w-4 ${uiSurfaces.textInteractive}`} /> 订单信息
              </h2>
              <div className="space-y-3 text-[length:var(--type-body)]">
                {order.quoteOrigin && (
                  <div className="rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--brand-color-primary-bg)] p-3">
                    <p className={`text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>报价来源追溯</p>
                    <div className={`mt-2 space-y-1 text-[length:var(--type-meta)] leading-5 ${uiSurfaces.textSecondary}`}>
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

            {order.customerInvoices && order.customerInvoices.length > 0 && (
              <div className={`rounded-brand-lg p-5 ${uiSurfaces.panelStrong}`}>
                <h2 className={`mb-4 flex items-center gap-2 font-medium ${uiSurfaces.titleText}`}>
                  <FileText className={`h-4 w-4 ${uiSurfaces.textInteractive}`} /> 电子发票
                </h2>
                <div className="space-y-4">
                  {order.customerInvoices.map((inv) => (
                    <div key={inv.id} className="space-y-3 border-t border-[var(--brand-color-hairline)] pt-3 first:border-t-0 first:pt-0">
                      <KeyValueList items={[
                        { label: '发票号码', value: <span className="font-mono tabular-nums">{inv.number}</span> },
                        { label: '开票金额', value: <span className="tabular-nums">{formatPrice(inv.amountCents / 100)}</span> },
                        { label: '开票时间', value: <span className="tabular-nums">{formatDate(inv.issuedAt)}</span> },
                        ...(inv.recipient ? [{ label: '受票方', value: inv.recipient }] : []),
                      ]} />
                      {inv.downloadable ? (
                        <a
                          href={`/api/orders/${encodeURIComponent(order.id)}/invoices/${encodeURIComponent(inv.id)}/download`}
                          download
                          className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] px-4 py-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-primary-text)] transition-[background-color,transform] duration-150 [transition-timing-function:var(--brand-motion-ease-out)] hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] ${uiSurfaces.focusRing}`}
                        >
                          <Download className="h-4 w-4 shrink-0" />
                          <span>下载电子发票{inv.ext ? `（${inv.ext.toUpperCase()}）` : ''}</span>
                        </a>
                      ) : (
                        <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                          电子发票文件上传后可在此下载
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-2">
            <div className={`overflow-hidden rounded-brand-lg ${uiSurfaces.panelStrong}`}>
              <div className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-5 py-4">
                <h2 className={`font-medium ${uiSurfaces.titleText}`}>订单产品明细</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[length:var(--type-body)] tabular-nums">
                  <thead className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[var(--brand-color-text-secondary)]">
                    <tr>
                      <th className="px-4 py-3 font-medium">产品</th>
                      <th className="px-4 py-3 font-medium text-center">单价</th>
                      <th className="px-4 py-3 font-medium text-center">数量</th>
                      <th className="px-4 py-3 font-medium text-center">已发货</th>
                      <th className="px-4 py-3 font-medium text-right">小计</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--brand-color-hairline)]">
                    {parsedItems.map((item, i) => {
                      const qty = item.quantity || 1;
                      const shipped = item.shippedQty || 0;

                      return (
                        <Fragment key={item.id || `${item.catalogNumber || item.productId || 'item'}-${i}`}>
                        <tr className="hover:bg-[var(--surface-hover)]">
                          <td className="px-4 py-3">
                            <div className={`font-medium ${uiSurfaces.titleText}`}>{item.name || '未知产品'}</div>
                            {(item.spec || item.unit) && <div className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>规格：{item.spec || '-'} · 单位：{item.unit || '-'}</div>}
                            {item.productId ? (
                              <div className={`mt-0.5 font-mono text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                                SKU: {item.productId}
                                <PriceTraceCode itemKey={`acct-order-item:${order.id}:${item.productId}`} separator=" · " />
                              </div>
                            ) : (
                              <PriceTraceCode itemKey={`acct-order-item:${order.id}:${i}`} className="mt-0.5 inline-block" />
                            )}
                            {item.leadTime && (
                              <div className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>货期: {item.leadTime}</div>
                            )}
                          </td>
                          <td className={`px-4 py-3 text-center ${uiSurfaces.textInteractive} font-medium tabular-nums`}>
                            <div className="relative isolate -mx-1 overflow-hidden rounded px-1 py-0.5">
                              <PriceTraceSurface itemKey={`acct-order-unit:${order.id}:${item.productId || i}`} />
                              <span className="relative z-10">{formatPrice(item.price || 0)}</span>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex h-6 w-8 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)] tabular-nums">
                              × {qty}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center">
                            {shipped > 0 ? (
                              <span className={`tabular-nums text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>{shipped}</span>
                            ) : (
                              <span className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>-</span>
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
              <div className="relative isolate overflow-hidden border-t border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-5 py-4 tabular-nums">
                <PriceTraceSurface itemKey={`acct-order-total:${order.id}`} guardTamper />
                <div className="relative z-10 ml-auto max-w-sm space-y-2">
                  <div className="flex justify-between gap-8 text-[length:var(--type-body)]">
                    <span className={uiSurfaces.mutedText}>商品合计</span>
                    <span className={`tabular-nums ${uiSurfaces.titleText}`}>{formatPrice(order.subtotal)}</span>
                  </div>
                  {order.adjustments.map((adjustment) => (
                    <div key={adjustment.id} className="flex justify-between gap-8 text-[length:var(--type-body)]">
                      <span className={uiSurfaces.mutedText}>{adjustment.label}{adjustment.reason ? ` · ${adjustment.reason}` : ''}</span>
                      <span className={`tabular-nums ${uiSurfaces.titleText}`}>{adjustment.amount >= 0 ? '+' : '−'} {formatPrice(Math.abs(adjustment.amount))}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-8 border-t border-[var(--brand-color-border)] pt-2">
                    <span className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.textSecondary}`}>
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

          </div>
        </div>
      </main>

      <MobileBottomNav />
      <SiteFooter />

    </div>
  );
}
