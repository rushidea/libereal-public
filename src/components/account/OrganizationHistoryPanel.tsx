'use client';

import { useSession } from 'next-auth/react';
import { AccountRecordLoading, AccountRecordState, useAccountConfirmation } from '@/components/account/AccountRecordState';
import { EmptyState, RelativeTime, StatusDot } from '@/components/ui';
import { formatDate as formatAccountDate } from '@/components/ui/formatDate';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Building2, FileText, Info, ReceiptText, X } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import { formatOrderPaymentMethod } from '@/data/payment-methods';
import type { OrganizationOrderReviewPreview } from '@/lib/organization-order-review';

type Receivable = {
  id: string;
  amount: number;
  status: string;
  dueAt: string | null;
  paidAt: string | null;
  overdueDays: number;
  trigger: 'normal' | 'reminder' | 'credit_limited' | 'order_hold';
};

type OrganizationOrder = {
  id: string;
  status: string;
  subtotal: number;
  adjustmentTotal: number;
  total: number;
  paymentMethod: string | null;
  pointsPersonal: number;
  pointsGroup: number;
  pointsGroupId: string | null;
  pointsDiscount: number;
  pointsRefundedPersonal: number;
  pointsRefundedGroup: number;
  researchGroup: { id: string; name: string } | null;
  createdAt: string;
  archivedAt: string | null;
  receivable: Receivable | null;
  canCancel: boolean;
  canReview: boolean;
  organizationReview: 'current' | 'historical' | null;
};

type OrganizationInquiry = {
  id: string;
  status: string;
  subtotal: number;
  createdAt: string;
  archivedAt: string | null;
};

type HistoryResponse = {
  organization: { id: string; name: string };
  canReviewOrders: boolean;
  payableSummary: {
    totalOutstanding: number;
    maxOverdueDays: number;
    restriction: 'active' | 'credit_limited' | 'overdue_hold';
    policy: { reminderAfterDays: number; limitedAfterDays: number; limitedCreditLimit: number; holdAfterDays: number };
    checkedAt: string;
  };
  orders: OrganizationOrder[];
  inquiries: OrganizationInquiry[];
  payables: Array<Receivable & { orderId: string }>;
};

function formatDate(value: string | null): string {
  return value ? formatAccountDate(value) : '—';
}

function formatPrice(value: number): string {
  return new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' }).format(value);
}

function formatPoints(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: '待确认',
    unpaid: '未付款',
    confirmed: '已确认',
    partially_shipped: '部分发货',
    shipped: '已发货',
    completed: '已完成',
    cancelled: '已取消',
    pending_quote: '待报价',
    quote_sent: '已报价',
    quote_expired: '已过期',
    declined: '已放弃',
    closed: '已关闭',
    open: '待回款',
    overdue: '已逾期',
    paid: '已付款',
  };
  return labels[status] || status;
}

type HistoryView = 'orders' | 'inquiries' | 'payables';

type HistoryProps = { organizationId: string; view: HistoryView };

export function SessionOrganizationHistoryPanel(props: HistoryProps) {
  const { data: session, status } = useSession();
  const viewerId = status === 'authenticated' ? session?.user?.id ?? null : null;
  if (status === 'loading') return <AccountRecordLoading inline shape="table" message="正在读取组织历史记录…" />;
  if (!viewerId) return <AccountRecordState message="登录后可查看组织历史记录" back={{ label: '前往登录', href: '/login' }} />;
  return <OrganizationHistoryPanel key={JSON.stringify([viewerId, props.organizationId, props.view])} {...props} viewerId={viewerId} />;
}

export default function OrganizationHistoryPanel({ organizationId, view, viewerId }: HistoryProps & { viewerId?: string }) {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [error, setError] = useState(organizationId ? '' : '缺少组织信息。');
  const [loading, setLoading] = useState(Boolean(organizationId));
  const [reviewingOrderId, setReviewingOrderId] = useState<string | null>(null);
  const [reviewPreview, setReviewPreview] = useState<OrganizationOrderReviewPreview | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [payablePolicyOpen, setPayablePolicyOpen] = useState(false);
  const payablePolicyTriggerRef = useRef<HTMLButtonElement>(null);
  const payablePolicyDialogRef = useRef<HTMLDivElement>(null);

  const orderVersion = data?.organization.id === organizationId
    ? data.orders.map(({ id, status, total, archivedAt, canCancel, organizationReview }) => [id, status, total, archivedAt, canCancel, organizationReview])
    : null;
  const { requestConfirmation, confirmation } = useAccountConfirmation(
    viewerId && orderVersion ? JSON.stringify([viewerId, organizationId, view, historyRefresh, orderVersion]) : null,
  );

  useEffect(() => {
    if (!payablePolicyOpen) return;
    const trigger = payablePolicyTriggerRef.current;
    const onKeyDown = (event: KeyboardEvent) => {
      const dialog = payablePolicyDialogRef.current;
      if (event.key === 'Escape') {
        setPayablePolicyOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
        .filter((element) => !element.hasAttribute('disabled'));
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
      if (event.shiftKey && activeIndex <= 0) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (activeIndex === -1 || activeIndex === focusable.length - 1)) {
        event.preventDefault();
        first.focus();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    payablePolicyDialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      trigger?.focus();
    };
  }, [payablePolicyOpen]);

  const reviewOrder = async (orderId: string, action: 'preview' | 'approve' | 'cancel', isCurrent = () => true) => {
    if (!isCurrent()) return;
    if (action === 'approve' && reviewPreview?.orderId !== orderId) return;
    setReviewingOrderId(orderId);
    setReviewError('');
    try {
      const reviewUrl = `/api/organizations/${encodeURIComponent(organizationId)}/orders/${encodeURIComponent(orderId)}/review`;
      const response = action === 'preview'
        ? await fetch(reviewUrl, { cache: 'no-store' })
        : await fetch(action === 'approve' ? reviewUrl : `/api/orders/${encodeURIComponent(orderId)}`, {
          method: action === 'approve' ? 'POST' : 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action === 'approve' ? { version: reviewPreview?.version } : { status: 'cancelled' }),
        });
      const body = await response.json().catch(() => ({}));
      if (!isCurrent()) return;
      if (!response.ok) {
        if (response.status === 409) setHistoryRefresh((value) => value + 1);
        throw new Error(body.error || '订单审核失败');
      }
      if (action === 'preview') {
        setReviewPreview(body);
        setData((current) => current && {
          ...current,
          orders: current.orders.map((order) => order.id !== orderId ? order : {
            ...order,
            total: body.total,
            organizationReview: body.reviewed ? 'current' : order.organizationReview && 'historical',
          }),
        });
        return;
      }
      setReviewPreview(null);
      setHistoryRefresh((value) => value + 1);
    } catch (reason) {
      if (!isCurrent()) return;
      setReviewPreview(null);
      setReviewError(reason instanceof Error ? reason.message : '订单审核失败');
    } finally {
      setReviewingOrderId(null);
    }
  };

  function cancelOrder(order: OrganizationOrder) {
    if (!order.canCancel) return;
    requestConfirmation({
      title: '取消组织订单？',
      description: `将提交订单 ${order.id} 的取消请求。`,
      variant: 'destructive',
      confirmLabel: '确认取消订单',
      perform: async (isCurrent) => {
        if (reviewingOrderId !== null) return;
        await reviewOrder(order.id, 'cancel', isCurrent);
      },
    });
  }

  useEffect(() => {
    if (!organizationId) return;
    let active = true;
    fetch(`/api/organizations/${encodeURIComponent(organizationId)}/history`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || '组织历史记录读取失败');
        return body as HistoryResponse;
      })
      .then((body) => {
        if (active) setData(body);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : '组织历史记录读取失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [organizationId, historyRefresh]);

  if (loading) {
    return <AccountRecordLoading inline shape="table" message="正在读取组织历史记录…" />;
  }

  if (error) {
    return (
      <section className={`rounded-brand-lg border ${uiSurfaces.border} ${uiSurfaces.panelStrong} p-6`}>
        <p className={`text-[length:var(--type-body)] ${uiSurfaces.statusError}`} role="alert">{error}</p>
        <Link href="/account/organizations" className={`${uiSurfaces.buttonGhost} mt-4 inline-flex items-center gap-2 text-[length:var(--type-body)] min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}><ArrowLeft size={15} />返回组织管理</Link>
      </section>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6 tabular-nums">
      {confirmation}
      <section className={`rounded-brand-lg border ${uiSurfaces.border} ${uiSurfaces.panelStrong} p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Building2 className={uiSurfaces.textInteractive} size={22} aria-hidden="true" />
            <div>
              <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>{data.organization.name} · 应付款记录</h2>
              <p className={`mt-1 text-[length:var(--type-body)] leading-6 ${uiSurfaces.mutedText}`}>组织端属于客户侧，查看订单应付款、提醒和下单限制。</p>
            </div>
          </div>
          <Link href="/account/organizations" className={`${uiSurfaces.buttonGhost} inline-flex items-center gap-2 text-[length:var(--type-body)] min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}><ArrowLeft size={15} />返回组织管理</Link>
        </div>
        <nav className="mt-5 grid gap-2 sm:grid-cols-3" aria-label="组织记录分类">
          <Link href={`/account/organizations/history?organizationId=${encodeURIComponent(organizationId)}&view=orders`} className={`rounded-brand border px-3 py-2 text-[length:var(--type-body)] font-medium ${view === 'orders' ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-light)]' : `${uiSurfaces.border} ${uiSurfaces.toolbar}`} min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>订单记录</Link>
          <Link href={`/account/organizations/history?organizationId=${encodeURIComponent(organizationId)}&view=inquiries`} className={`rounded-brand border px-3 py-2 text-[length:var(--type-body)] font-medium ${view === 'inquiries' ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-light)]' : `${uiSurfaces.border} ${uiSurfaces.toolbar}`} min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>询价记录</Link>
          <Link href={`/account/organizations/history?organizationId=${encodeURIComponent(organizationId)}&view=payables`} className={`rounded-brand border px-3 py-2 text-[length:var(--type-body)] font-medium ${view === 'payables' ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-light)]' : `${uiSurfaces.border} ${uiSurfaces.toolbar}`} min-h-[44px] inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>应付款记录</Link>
        </nav>
      </section>

      {view === 'orders' && <section className={`rounded-brand-lg border ${uiSurfaces.border} ${uiSurfaces.panelStrong} p-5`}>
        <div className="flex items-center gap-3">
          <ReceiptText className={uiSurfaces.textInteractive} size={20} aria-hidden="true" />
          <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>组织采购</h2>
        </div>
        {reviewError && <p className={`mt-3 text-[length:var(--type-body)] ${uiSurfaces.statusError}`} role="alert">{reviewError}</p>}
        {data.orders.length === 0 ? <EmptyState title="暂无组织采购记录" /> : (
          <div className="mt-5 space-y-3">
            {data.orders.map((order) => (
              <div key={order.id} className={`rounded-brand border ${uiSurfaces.border} ${uiSurfaces.toolbar} p-4`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className={`break-all font-mono text-[length:var(--type-body)] ${uiSurfaces.titleText}`}>{order.id}</p>
                    <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}><RelativeTime value={order.createdAt} /> · <StatusDot label={statusLabel(order.status)} /></p>
                    {order.organizationReview === 'current' && <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                      本版已通过组织审核{order.status === 'pending' && !order.archivedAt ? '，等待 Libereal 接单' : ''}
                    </p>}
                    {order.organizationReview === 'historical' && <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>曾有组织审核记录</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(order.total)}</p>
                    {order.canCancel && <button type="button" onClick={() => cancelOrder(order)} disabled={reviewingOrderId !== null} className={`${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! text-[length:var(--type-meta)] min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>取消订单</button>}
                    {order.canReview && <button type="button" onClick={() => void reviewOrder(order.id, 'preview')} disabled={reviewingOrderId !== null} className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! text-[length:var(--type-meta)] min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>{reviewingOrderId === order.id ? '处理中…' : '查看组织审核明细'}</button>}
                  </div>
                </div>
                {reviewPreview?.orderId === order.id && (
                  <section aria-label="组织审核明细" className={`mt-4 grid gap-2 border-t pt-3 text-[length:var(--type-body)] ${uiSurfaces.border}`}>
                    <p>下单客户 {reviewPreview.customerEmail}</p>
                    <p>收款方 {reviewPreview.payee} · {formatOrderPaymentMethod(reviewPreview.paymentMethod ?? '') || '付款方式待确认'}</p>
                    <ul>{reviewPreview.lines.map(line => <li key={line.id} className="mb-2">
                      <span>{[line.brand, line.name, line.catalogNumber, line.spec].filter(Boolean).join(' · ')}，{formatPrice(line.unitPrice)} × {line.quantity}{line.unit}</span>
                      {line.leadTime && <p>货期 {line.leadTime}</p>}
                      {line.conditions && <p>{line.conditions}</p>}
                    </li>)}</ul>
                    {reviewPreview.adjustments.map(row => <p key={row.id}>{row.label} {formatPrice(row.amount)}</p>)}
                    {reviewPreview.pointsDiscount > 0 && <p>积分抵扣 {formatPrice(reviewPreview.pointsDiscount)}</p>}
                    {reviewPreview.recipient && <p>收货信息 {[reviewPreview.recipient.name, reviewPreview.recipient.institution, reviewPreview.recipient.phone, reviewPreview.recipient.address].filter(Boolean).join(' · ')}</p>}
                    <p>合计 {formatPrice(reviewPreview.total)}</p>
                    <div className="flex items-center gap-2">
                      {reviewPreview.reviewed ? <span>本版已通过组织审核</span> :
                        <button type="button" disabled={reviewingOrderId !== null} onClick={() => void reviewOrder(order.id, 'approve')} className={`${uiSurfaces.primaryButton} hover:bg-[var(--brand-color-primary-active)]! text-[length:var(--type-meta)] min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>通过组织审核，提交 Libereal 接单</button>}
                      <button type="button" onClick={() => setReviewPreview(null)} className={`${uiSurfaces.buttonGhost} text-[length:var(--type-meta)] min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}>收起明细</button>
                    </div>
                  </section>
                )}
                {order.receivable && <p className={`mt-3 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>应付款：{formatPrice(order.receivable.amount)} · {statusLabel(order.receivable.status)} · 到期 {formatDate(order.receivable.dueAt)}</p>}
                {order.pointsDiscount > 0 && (
                  <div className={`mt-3 space-y-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                    <p>积分抵扣：{formatPrice(order.pointsDiscount)}</p>
                    <p>
                      积分来源：
                      {order.pointsPersonal > 0 && `个人 ${formatPoints(order.pointsPersonal)} 分`}
                      {order.pointsPersonal > 0 && order.pointsGroup > 0 && ' + '}
                      {order.pointsGroup > 0 && `课题组「${order.researchGroup?.name || '历史课题组'}」${formatPoints(order.pointsGroup)} 分`}
                    </p>
                    {(order.pointsRefundedPersonal > 0 || order.pointsRefundedGroup > 0) && (
                      <p>
                        已退回：个人 {formatPoints(order.pointsRefundedPersonal)} 分，课题组 {formatPoints(order.pointsRefundedGroup)} 分
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>}

      {view === 'inquiries' && <section className={`rounded-brand-lg border ${uiSurfaces.border} ${uiSurfaces.panelStrong} p-5`}>
        <div className="flex items-center gap-3">
          <FileText className={uiSurfaces.textInteractive} size={20} aria-hidden="true" />
          <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>组织询价</h2>
        </div>
        {data.inquiries.length === 0 ? <EmptyState title="暂无组织询价记录" /> : (
          <div className="mt-5 space-y-3">
            {data.inquiries.map((inquiry) => (
              <div key={inquiry.id} className={`flex flex-wrap items-start justify-between gap-3 rounded-brand border ${uiSurfaces.border} ${uiSurfaces.toolbar} p-4`}>
                <div>
                  <InquiryIdDisplay id={inquiry.id} className={uiSurfaces.titleText} />
                  <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}><RelativeTime value={inquiry.createdAt} /> · <StatusDot label={statusLabel(inquiry.status)} /></p>
                </div>
                <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(inquiry.subtotal)}</p>
              </div>
            ))}
          </div>
        )}
      </section>}

      {view === 'payables' && <section className={`rounded-brand-lg border ${uiSurfaces.border} ${uiSurfaces.panelStrong} p-5`}>
          <div className="flex items-center gap-3">
            <ReceiptText className={uiSurfaces.textInteractive} size={20} aria-hidden="true" />
            <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>应付款记录</h2>
          </div>
        <div className={`mt-4 rounded-brand border p-4 ${uiSurfaces.border} ${uiSurfaces.toolbar}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>当前组织未结清应付款</p><p className={`mt-1 text-[length:var(--type-section)] font-medium ${uiSurfaces.titleText}`}>{formatPrice(data.payableSummary.totalOutstanding)}</p></div>
            <span className={`${data.payableSummary.restriction === 'active' ? uiSurfaces.badgeSuccess : uiSurfaces.badgeWarning} text-[length:var(--type-meta)]`}>{data.payableSummary.restriction === 'active' ? '正常下单' : data.payableSummary.restriction === 'credit_limited' ? '限额下单' : '限制下单'}</span>
          </div>
          <button ref={payablePolicyTriggerRef} type="button" onClick={() => setPayablePolicyOpen(true)} className={`${uiSurfaces.buttonGhost} mt-4 inline-flex items-center gap-2 text-[length:var(--type-meta)] min-h-[44px] min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`} aria-haspopup="dialog">
            <Info size={15} aria-hidden="true" />查看应付款规则
          </button>
        </div>
        {data.payables.length === 0 ? <EmptyState title="暂无应付款记录" /> : (
          <div className="mt-5 space-y-3">
            {data.payables.map((receivable) => (
              <div key={receivable.id} className={`flex flex-wrap items-start justify-between gap-3 rounded-brand border ${uiSurfaces.border} ${uiSurfaces.toolbar} p-4`}>
                <div>
                  <p className={`break-all font-mono text-[length:var(--type-body)] ${uiSurfaces.titleText}`}>{receivable.orderId}</p>
                  <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>{statusLabel(receivable.status)} · 到期 {formatDate(receivable.dueAt)}{receivable.overdueDays >= 0 ? ` · 已超过 ${receivable.overdueDays} 天` : ''}</p>
                </div>
                <p className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.textInteractive}`}>{formatPrice(receivable.amount)}</p>
              </div>
            ))}
          </div>
        )}
      </section>}

      {payablePolicyOpen && view === 'payables' && (
        <div className={`fixed inset-0 z-site-overlay flex items-end justify-center overflow-y-auto px-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-[calc(var(--site-header-height)+var(--site-header-gap)+1rem)] sm:items-center sm:p-6 ${uiSurfaces.modalBackdrop}`} role="presentation">
          <button type="button" aria-label="关闭应付款规则窗口" className="absolute inset-0 cursor-default" onClick={() => setPayablePolicyOpen(false)} />
          <div ref={payablePolicyDialogRef} tabIndex={-1} className={`relative z-10 w-full max-w-md overflow-hidden rounded-t-[var(--brand-border-radius-lg)] sm:rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.modal}`} role="dialog" aria-modal="true" aria-labelledby="payable-policy-title" aria-describedby="payable-policy-description">
            <div className="flex items-start gap-3 border-b border-[var(--brand-color-border)] px-5 py-4 sm:px-6">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--brand-border-radius)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]" aria-hidden="true">
                <Info size={19} />
              </div>
              <div className="min-w-0 flex-1">
                <h2 id="payable-policy-title" className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>应付款规则</h2>
                <p id="payable-policy-description" className={`mt-1 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary}`}>系统根据未结清订单的逾期天数更新提醒和下单状态。</p>
              </div>
              <button type="button" onClick={() => setPayablePolicyOpen(false)} className={`rounded-full p-2 ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing} min-h-[44px] min-w-[44px]`} aria-label="关闭应付款规则窗口">
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className={`space-y-3 px-5 py-5 text-[length:var(--type-body)] leading-6 ${uiSurfaces.textSecondary} sm:px-6`}>
              <p>超过 {data.payableSummary.policy.reminderAfterDays} 天未付款，将发送付款提醒。</p>
              <p>超过 {data.payableSummary.policy.limitedAfterDays} 天未付款，下单额度上限为 {formatPrice(data.payableSummary.policy.limitedCreditLimit)}。</p>
              <p>超过 {data.payableSummary.policy.holdAfterDays} 天未付款，将限制新订单。</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
