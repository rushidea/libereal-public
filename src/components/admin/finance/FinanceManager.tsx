'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminMfaStepUp } from '@/components/admin/AdminMfaStepUpDialog';
import { AdminFilterBar, AdminPageHeader, AdminStatCards, type AdminStatCard } from '@/components/admin/workbench';
import { workbenchCompactControl, workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import {
  button, money, workbenchCard, workbenchErrorBox, workbenchSubtleBox, workbenchSuccessBox, workbenchWarningBox,
} from '@/components/admin/purchases/PurchaseLineForm';
import type { FinanceInput } from '@/lib/finance-actions';
import type { FinanceWorkspace } from '@/lib/finance-workspace';
import { isOrderStatus, ORDER_STATUS_LABELS } from '@/lib/order-domain';
import { uiSurfaces } from '@/lib/ui-surfaces';
import FinanceForm, { actionLabels, canReviewInvoiceCoverage, dateLabel, invoiceStateLabels, paymentCaseProgressLabels, triggerLabels } from './FinanceForm';
import FinancePreview, { type FinancePreviewResult } from './FinancePreview';

type OrderRow = { id: string; status: string; amount: number; receivableStatus: string | null; supplierCount: number;
  attention: { supplierDifferences: number; invoiceFollowups: number } | null };
type FinanceFilter = 'all' | 'open' | 'overdue' | 'supplier';
const arLabel: Record<string, string> = { open: '待回款', overdue: '逾期未结', paid: '已结清', cancelled: '已取消' };
const arBadge = (status: string | null) => status === 'overdue' ? uiSurfaces.badgeError : status === 'paid' ? uiSurfaces.badgeSuccess : status === 'open' ? uiSurfaces.badgeInfo : uiSurfaces.badge;
const orderLabel = (status: string) => isOrderStatus(status) ? ORDER_STATUS_LABELS[status] : status;
const heading = `text-base font-semibold ${uiSurfaces.titleText}`;

export default function FinanceManager({ initialOrder }: { initialOrder: string }) {
  const [query, setQuery] = useState('');
  const [view, setView] = useState<FinanceWorkspace | null>(null);
  const [list, setList] = useState<OrderRow[]>([]);
  const [statFilter, setStatFilter] = useState<FinanceFilter>('all');
  const [canWrite, setCanWrite] = useState(false);
  const [action, setAction] = useState<FinanceInput['action'] | null>(null);
  const [actionPlanId, setActionPlanId] = useState<string | undefined>();
  const [pending, setPending] = useState<{ input: FinanceInput; preview: FinancePreviewResult } | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [attentionOnly, setAttentionOnly] = useState(false);
  const generation = useRef(0);
  const selected = useRef('');
  const { begin, dialog } = useAdminMfaStepUp();

  const load = useCallback(async (orderId: string, { search = '', attention = false, signal }:
    { search?: string; attention?: boolean; signal?: AbortSignal } = {}) => {
    const id = ++generation.current;
    selected.current = orderId;
    if (!orderId) setAttentionOnly(attention);
    setBusy(true); setLoaded(false); setError(''); setMessage(''); setView(null); setList([]); setPending(null); setAction(null); setCanWrite(false);
    try {
      const params = new URLSearchParams(orderId ? { orderId } : { search });
      if (!orderId && attention) params.set('attention', '1');
      const response = await fetch('/api/admin/finance?' + params, { cache: 'no-store', signal });
      const body = await response.json();
      if (generation.current !== id || signal?.aborted) return;
      if (!response.ok) throw new Error(response.status === 403 ? '当前账号没有财务查看权限' : body.error || '账务读取失败');
      setCanWrite(body.canWrite === true); setView(body.workspace ?? null); setList(body.orders ?? []); setLoaded(true);
    } catch (err) { if (generation.current === id && !signal?.aborted) setError(err instanceof Error ? err.message : '账务读取失败'); }
    finally { if (generation.current === id && !signal?.aborted) setBusy(false); }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void load(initialOrder, { signal: controller.signal }); });
    return () => controller.abort();
  }, [initialOrder, load]);

  async function send(input: FinanceInput, approval?: { hash: string; token: string }) {
    if (selected.current !== input.orderId) return;
    const id = generation.current;
    setError(''); setMessage(''); setBusy(true);
    try {
      const response = await fetch('/api/admin/finance', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, stage: approval ? 'confirm' : 'preview', actionHash: approval?.hash, stepUpToken: approval?.token }) });
      const body = await response.json();
      if (generation.current !== id) return;
      if (!response.ok) throw new Error(body.error || '票款登记未完成');
      if (approval) {
        setView(body.workspace); setAction(null); setPending(null); setMessage('已登记 · ' + body.eventId);
      } else setPending({ input, preview: body.preview });
    } catch (err) { if (generation.current === id) setError(err instanceof Error ? err.message : '请刷新原单核对登记结果'); }
    finally { if (generation.current === id) setBusy(false); }
  }

  const actions: FinanceInput['action'][] = [];
  if (view && canWrite) {
    if (!view.archived && !['closed','cancelled'].includes(view.status)) actions.push('verify_bank_receipt');
    if (view.acceptanceId && view.banks.some(row => row.availableCents > 0) && !view.authorityConflict
      && !view.paidAt && (view.postingOutstandingCents ?? 0) > 0) actions.push('record_customer_receipt');
    if (view.postingPrincipal && view.acceptanceId && view.receipts.some(row => row.counted && !view.cash.some(post => post.bankAllocationId === row.id))
      || view.nativePaymentId && !view.cash.some(post => post.paymentAttemptId === view.nativePaymentId)) actions.push('post_existing');
    if (view.receivable?.needsPrincipalReview && view.acceptanceId && !view.archived && !['closed','cancelled'].includes(view.status)) actions.push('verify_receivable_principal');
    if (view.receivable && ['open', 'overdue'].includes(view.receivable.status) && view.acceptanceId) {
      if (!view.receivable.termStartedAt && !view.receivable.dueAt) actions.push('restore_term');
      actions.push('set_term');
    }
    const canArrangeCustomerInvoice = view.acceptanceId && !view.archived && !['closed', 'cancelled'].includes(view.status);
    if (canArrangeCustomerInvoice && view.principalCents <= 0
      && (view.customerInvoiceFamilies?.length || view.originalInvoiceLines?.some(row => row.unverifiedQuantity > 0))) {
      actions.push('verify_customer_invoice_scope');
    }
    if (canArrangeCustomerInvoice && (view.principalCents > 0 || view.customerInvoiceScopes?.some(row => (row.remainingCents ?? 0) > 0))
      || view.purchases.some(row => row.agreedCents !== null)) actions.push('create_plan');
    const active = view.invoicePlans.filter(row => !row.closed);
    if (view.invoicePlans.some(row => row.recordable)) actions.push('record_invoice');
    if (view.invoicePlans.some(canReviewInvoiceCoverage)) actions.push('verify_invoice_coverage');
    if (active.some(row => row.scheduledRemainingCents > 0)) actions.push('amend_plan');
    if (active.some(row => Math.min(row.remainingCents, row.scheduledRemainingCents) > 0)) actions.push('close_plan');
    if (active.some(row => row.trigger === 'manual' && !row.manualAt)) actions.push('confirm_condition');
    if (active.some(row => row.side === 'supplier' && row.remainingCents > 0)) actions.push('chase_invoice');
    if (view.invoicePlans.some(row => row.allocations.some(a => a.status === 'recorded'))) actions.push('open_correction');
    if (view.invoicePlans.some(row => row.allocations.some(a => a.status === 'correction_pending'))) actions.push('resolve_correction');
    if (view.purchases.length) actions.push('reconcile_supplier');
    const cases = [...view.latePayments.filter(row=>!row.refund), ...view.receipts.filter(row => !row.counted && !row.reconciled)];
    if (cases.some(row => !row.review)) actions.push('review_payment_case');
    if (cases.some(row => row.review)) actions.push('update_payment_case');
    if (view.latePayments.some(row => !row.refund && row.status === 'paid_stock_shortfall_reconciliation_required' && row.tradeNo)) actions.push('resume_alipay_payment');
  }
  const statCards: AdminStatCard[] = [
    { id: 'all', label: '票款订单', value: list.length, active: statFilter === 'all' },
    { id: 'open', label: '待回款', value: list.filter(row => row.receivableStatus === 'open').length, active: statFilter === 'open', tone: 'info' },
    { id: 'overdue', label: '逾期未结', value: list.filter(row => row.receivableStatus === 'overdue').length, active: statFilter === 'overdue', tone: 'error' },
    { id: 'supplier', label: '含供方采购单', value: list.filter(row => row.supplierCount > 0).length, active: statFilter === 'supplier', tone: 'warning' },
  ];
  const filteredList = list.filter(row => {
    if (statFilter === 'open') return row.receivableStatus === 'open';
    if (statFilter === 'overdue') return row.receivableStatus === 'overdue';
    if (statFilter === 'supplier') return row.supplierCount > 0;
    return true;
  });

  return <div className={`space-y-3 ${uiSurfaces.text}`}>
    <AdminPageHeader
      title="票款与对账"
      titleExtra={loaded && !view ? (
        <span className={`tabular-nums ${uiSurfaces.badge}`}>共 {filteredList.length} 单</span>
      ) : undefined}
      description="核验客户回款与授信核销、安排销项/进项发票、跟进供方差异与到期追票。"
      secondaryActions={view ? <>
        <button type="button" className={button} disabled={busy} onClick={() => { setStatFilter('all'); void load('', { search: query, attention: attentionOnly }); }}>返回票款列表</button>
        <Link className={button} href={'/admin/orders?orderId=' + encodeURIComponent(view.orderId)}>查看原订单</Link>
        <Link className={button} href={'/admin/purchases?orderId=' + encodeURIComponent(view.orderId)}>本单采购</Link>
        <button type="button" className={button} disabled={busy} onClick={() => void load(view.orderId)}>刷新原单</button>
      </> : undefined}
    />
    <AdminFilterBar
      value={query}
      searchLabel="订单、客户邮箱、采购单或发票号"
      placeholder="订单、客户邮箱、采购单或发票号"
      hasActiveFilters={Boolean(query || statFilter !== 'all' || attentionOnly)}
      onSearch={(nextQuery) => {
        setQuery(nextQuery);
        setStatFilter('all');
        void load('', { search: nextQuery, attention: attentionOnly });
      }}
      onReset={query || statFilter !== 'all' || attentionOnly ? () => {
        setQuery('');
        setStatFilter('all');
        void load('', { search: '', attention: false });
      } : undefined}
    >
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setQuery('');
          setStatFilter('all');
          void load('', { attention: view ? true : !attentionOnly });
        }}
        className={`px-3 text-[13px] font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${attentionOnly && !view ? workbenchSelected : ''}`}
      >
        {attentionOnly && !view ? '查看全部票款' : '供方差异与到期追票'}
      </button>
    </AdminFilterBar>
    {error && <p role="alert" className={workbenchErrorBox}>{error}</p>}
    {message && <p role="status" className={workbenchSuccessBox}>{message}</p>}
    {busy && <p role="status" className={`text-sm ${uiSurfaces.textSecondary}`}>正在核对账务记录…</p>}
    {loaded && !view && <section className="space-y-3">
      <AdminStatCards cards={statCards} label="票款订单状态统计" onSelect={next => setStatFilter((next as FinanceFilter | null) ?? 'all')}/>
      {filteredList.length ? <div className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
        <div className="dv-admin-scroll" role="region" aria-label="票款表格，可横向滚动" tabIndex={0}><table className="w-full min-w-[600px] text-left text-[13px] tabular-nums">
          <thead className={`bg-[var(--brand-color-bg-subtle)] text-xs ${uiSurfaces.textSecondary}`}><tr><th scope="col" className="dv-sticky-col px-3 py-2.5 font-medium">客户订单</th><th scope="col" className="px-3 py-2.5 font-medium">履约状态</th><th scope="col" className="px-3 py-2.5 text-right font-medium">订单金额</th><th scope="col" className="px-3 py-2.5 font-medium">应收</th>{attentionOnly && <th scope="col" className="px-3 py-2.5 font-medium">待办</th>}<th scope="col" className="px-3 py-2.5 text-right font-medium">操作</th></tr></thead><tbody>{filteredList.map(row =>
            <tr key={row.id} className="border-t border-[var(--brand-color-hairline)] hover:bg-[var(--surface-hover)]"><th scope="row" className="dv-sticky-col px-3 py-2 text-left font-normal"><button type="button" className={`min-h-9 w-[clamp(5.5rem,30vw,12rem)] break-all rounded-brand text-left font-mono text-xs font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`} onClick={() => void load(row.id)}>{row.id}</button></th>
              <td className="px-3 py-2"><span className={uiSurfaces.badge}>{orderLabel(row.status)}</span></td><td className="px-3 py-2 text-right font-medium">{money(Math.round(row.amount * 100))}</td><td className="px-3 py-2"><span className={arBadge(row.receivableStatus)}>{arLabel[row.receivableStatus ?? ''] ?? '另按订单核对'}</span></td>
              {attentionOnly && <td className="px-3 py-2 text-[var(--brand-color-warning-text)]">{row.attention?.supplierDifferences ? `供方差异 ${row.attention.supplierDifferences} 项` : ''}
                {row.attention?.invoiceFollowups ? ` 到期追票 ${row.attention.invoiceFollowups} 项` : ''}</td>}
              <td className="px-3 py-2 text-right"><button type="button" disabled={busy} className={`px-2.5 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`} onClick={() => void load(row.id)}>核对票款</button></td></tr>)}</tbody></table></div>
      </div> : <p className={`text-sm ${uiSurfaces.textSecondary}`}>{attentionOnly ? '没有待跟进的供方差异或到期追票。' : '未找到对应票款记录。'}</p>}
    </section>}
    {view && <><section className={`space-y-3 tabular-nums ${workbenchCard}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={heading}>客户订单 {view.orderId}</h2>
          <span className={uiSurfaces.badgeInfo}>{orderLabel(view.status)}</span>
        </div>
        <span className={`text-xs ${uiSurfaces.textSecondary}`}>{view.customerEmail}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className={workbenchSubtleBox}><div className={`text-xs ${uiSurfaces.textSecondary}`}>订单总额</div><div className={`mt-0.5 text-base font-semibold ${uiSurfaces.titleText}`}>{money(view.principalCents)}</div></div>
        <div className={workbenchSubtleBox}><div className={`text-xs ${uiSurfaces.textSecondary}`}>已核销/确认</div><div className={`mt-0.5 text-base font-semibold ${uiSurfaces.titleText}`}>{money(view.settlementCents)}</div></div>
        <div className={workbenchSubtleBox}><div className={`text-xs ${uiSurfaces.textSecondary}`}>核验可归属</div><div className={`mt-0.5 text-base font-semibold ${uiSurfaces.titleText}`}>{money(view.verifiedCents)}</div></div>
        <div className={workbenchSubtleBox}><div className={`text-xs ${uiSurfaces.textSecondary}`}>应收余额</div><div className={`mt-0.5 text-base font-semibold ${uiSurfaces.titleText}`}>{view.receivable ? money(view.receivable.outstandingCents) : '无应收单'}</div></div>
      </div>
      <p className="text-sm">{view.customerEmail} · {orderLabel(view.status)} · 订单金额 {money(view.principalCents)}</p>
      <p className="text-sm">已核销或平台确认 {money(view.settlementCents)} · 已核验可归属 {money(view.verifiedCents)}
        {view.receivable && ' · 应收余额 ' + money(view.receivable.outstandingCents)}</p>
      {view.receivable && <p className="text-sm">账期 {view.receivable.terms} 天 · 起算 {dateLabel(view.receivable.termStartedAt)} · 到期 {dateLabel(view.receivable.dueAt)}</p>}
      {view.receivable?.needsPrincipalReview && <p className={workbenchWarningBox}>保留原应收余额。订单面额待财务核对后再核销。</p>}
      {view.postingPrincipal?.reviewId && <p className="text-sm">原应收金额已核对 {money(view.postingPrincipal.cents)} · 核对记录 {view.postingPrincipal.reviewId}</p>}
      {view.customerInvoiceScopes?.map(scope => {
        const amounts = view.customerInvoiceFamilies?.find(row => row.id === scope.id);
        const cumulative = scope.change?.mode === 'restate' ? scope.change.amountCents : null;
        return <div key={scope.id} className={workbenchSubtleBox}>
          <p>{cumulative !== null ? '历史客户开票累计书证' : amounts ? '历史客户可开票范围' : '历史客户开票补证'}
            {' ' + money(cumulative ?? scope.grossCents)}
            {' · ' + scope.issuer + ' 开给 ' + scope.recipient + ' · 原书证 ' + scope.reference}
            {scope.documentRow && ' · 第 ' + scope.documentRow + ' 行'}
            {scope.occurredAt && ' · 生效 ' + dateLabel(scope.occurredAt)}</p>
          <p>{scope.lines.map(line => line.name + ' ' + line.quantity + ' 件').join('、')}</p>
          {scope.remainingCents != null && scope.remainingCents > 0 && <p>
            {scope.sharesCumulativeLimit ? '累计范围共享额度尚可安排' : '本份增额尚可安排'} {money(scope.remainingCents)}
          </p>}
          {amounts && <>
            <p>累计可开 {money(amounts.authorizedCents ?? undefined)} · 已开及更正中 {money(amounts.issuedCents)}
              {' · 尚可安排 ' + money(amounts.availableCents ?? undefined)}</p>
            {amounts.timeline?.some(row => row.needsReview) && <p className={workbenchWarningBox}>书证生效顺序待核
              {' · ' + amounts.timeline.filter(row => row.needsReview).map(row => dateLabel(row.at)).join('、')}
              {' · 请凭明确的澄清书证核对历史客户可开票范围。'}</p>}
            {amounts.invoiceConflicts?.map(row => <p key={row.id} className={workbenchWarningBox}>
              原票 {row.number} · 票面日期 {dateLabel(row.issuedAt)}{row.ownerId && ' · 原安排经办人 ' + row.ownerId}
              {' · 请核对当日书证或登记发票更正待办。'}
            </p>)}
          </>}
        </div>;
      })}
      {view.receivable?.needsTermReview && <p className={workbenchWarningBox}>旧账期的起算日期与平台接单日期不同，请核对本单书面约定。</p>}
      <p className={`text-sm ${uiSurfaces.textSecondary}`}>平台接单 {dateLabel(view.acceptedAt)} · 客户已签收 {dateLabel(view.shipmentDates.delivered)}</p>
      {view.authorityConflict && <p role="alert" className={workbenchErrorBox}>到账来源有重叠，须由财务核对原件。</p>}
      {view.nativePaymentId && <p className="text-sm">支付宝原生交易 {view.nativePaymentId}</p>}
      {view.cancellationRequest && <p className={workbenchWarningBox}>取消或移除申请已记录 · {dateLabel(view.cancellationRequest.recordedAt)} · 等待财务核对原到账和处理意愿。</p>}
      {view.latePayments.map(row => <div key={row.id} className={`text-sm ${workbenchSubtleBox}`}>
        <p>{row.refund ? row.refund.paidCents>=row.refund.receivedCents?'原平台实收已退回':'原平台实收由售后接续' : '平台到账待核对'}
          {' · '+row.outTradeNo+' · '+money(row.amountCents)}{row.tradeNo && ' · 支付宝流水 ' + row.tradeNo}</p>
        {row.refund && <p>售后经办 {row.refund.ownerId} · 已实际退回 {money(row.refund.paidCents)} · <a className={`underline ${uiSurfaces.textInteractive}`}
          href={'/admin/after-sales?orderId='+encodeURIComponent(view.orderId)}>查看原售后记录</a></p>}
        {row.review && <p>{row.refund?'原财务跟进人 ':'跟进负责人 '}{row.review.ownerId}
          {' · ' + (row.refund?'已移交售后':paymentCaseProgressLabels[String(row.review.lastRecord.operation.outcome)] ?? '已领取待核对')}</p>}
      </div>)}
      {!view.acceptanceId && view.banks.length > 0 && <p className={workbenchWarningBox}>银行回单已留存。核销前请在采购页补齐平台接单依据。</p>}
    </section>
    {view.banks.length > 0 && <section aria-label="客户银行回款" className={`space-y-2 tabular-nums ${workbenchCard}`}><h2 className={heading}>客户银行回款</h2>
      {view.banks.map(bank => <p key={bank.id} className="text-sm">{bank.bankTrace} · {bank.payer} · 到账 {money(bank.totalCents)} · 尚可分配 {money(bank.availableCents)}</p>)}
      {view.cash.map(post => <p key={post.id} className="text-sm">本单核销 {money(post.amountCents)} · 释放授信 {money(post.releasedCents)} · {post.id}</p>)}</section>}
    {view.purchases.length > 0 && <section aria-label="采购付款与来票" className="space-y-3"><h2 className={heading}>采购付款与来票</h2>
      {view.purchases.map(po => <article key={po.id} className={`space-y-1 text-sm tabular-nums ${workbenchCard}`}>
        <h3 className={`font-semibold ${uiSurfaces.titleText}`}>{po.supplier ?? '供方须核对'} · {po.id}</h3>
        <p>收款方 {po.payees.join('、')} · 原采购 {money(po.originalCents)} · 已登记付款 {money(po.paidCents)} · 余款 {money(po.dueCents ?? undefined)}</p>
        {po.disputedPaidCents > 0 && <p className={workbenchWarningBox}>已登记付款中 {money(po.disputedPaidCents)} 归属待核。请到采购页处理原付款。</p>}
        <p>有效来票 {money(po.invoicedCents)} · 更正中 {money(po.underCorrectionCents)} · 待收票 {money(po.pendingInvoiceCents ?? undefined)} · {po.reconciled ? '已记录本版对账结果' : '待对账'}</p>
        {po.supplierFollowup && <p className={workbenchWarningBox}>供方差异待跟进 · 经办人 {po.supplierFollowup.actorId} · {String(po.supplierFollowup.reference)}</p>}
        {po.paymentExceptions.filter(row => row.pending || row.awaitingTarget).map(row => <p key={row.id} className={workbenchWarningBox}>
          {row.awaitingTarget ? '原付款待确定目标采购单' : '付款待核对'} {money(row.original.amountCents)}
          {' · 原流水 ' + row.original.paymentEvidence.bankTrace + ' · 跟进人 ' + row.currentOwnerId} · {row.followup?.operation.description ?? row.original.description}</p>)}
        {po.paymentCorrections.map(row => <p key={row.id}>已记实付等额归属更正 {money(row.operation.amountCents)}
          {' · 原采购单 ' + row.operation.source.purchaseOrderId + ' · 目标采购单 ' + row.targetPurchaseOrderId + ' · 原流水 ' + row.operation.paymentEvidence.bankTrace}</p>)}
        {po.payments.map(row => <p key={row.id}>付款凭据 {row.reference} · {money(row.amountCents)} · 实际付款 {dateLabel(row.occurredAt)}
          {' · 原登记 ' + dateLabel(row.recordedAt)}{row.reviewedBy && ' · 补核人 ' + row.reviewedBy}</p>)}
      </article>)}</section>}
    {view.invoicePlans.length > 0 && <section aria-label="发票安排与原件" className="space-y-3"><h2 className={heading}>发票安排与原件</h2>
      {view.invoicePlans.map(plan => <article key={plan.id} className={`space-y-1.5 text-sm tabular-nums ${workbenchCard}`}>
        <h3 className={`font-semibold ${uiSurfaces.titleText}`}>{plan.side === 'customer' ? '客户开票' : '供应商来票'} · {plan.reference}{plan.closed && ' · 已关闭'}</h3>
        <p>{plan.issuer} 开给 {plan.recipient} · 原安排 {money(plan.grossCents)} · 已开及更正中 {money(plan.usedCents)}
          {' · 安排未开 ' + money(plan.remainingCents)} · {triggerLabels[plan.trigger]}</p>
        {plan.remainingCents > 0 && <p>{plan.issuableCents == null ? '当前可办理金额待核对'
          : '当前可办理 ' + money(plan.issuableCents)}
          {(plan.readyAt === null || !plan.recordable) && ' · 等待约定条件达成'}</p>}
        {plan.readyAt && plan.remainingCents > 0 && (plan.issuableCents == null || plan.issuableCents < plan.remainingCents)
          && canReviewInvoiceCoverage(plan) && <div className="space-y-2">
          <p className={workbenchWarningBox}>未开金额超过已有书证支持的额度，或商品归属待核。请由原安排经办人核对。</p>
          {canWrite && !action && <button type="button" className={button} disabled={busy} onClick={() => {
            setError(''); setMessage(''); setActionPlanId(plan.id); setAction('verify_invoice_coverage');
          }}>核对商品和书证</button>}
        </div>}
        {plan.effectiveAt && <p>约定生效 {dateLabel(plan.effectiveAt)}</p>}
        {plan.invoiceScopeId && <p>对应原书证 {view.customerInvoiceScopes.find(row => row.id === plan.invoiceScopeId)?.reference ?? '待核实'}</p>}
        {plan.amendedFromPlanId && plan.effectiveAllocationCents !== plan.grossCents && <p>结合原安排的实际票面，本版可用的总额度 {money(plan.effectiveAllocationCents)}</p>}
        <p className={uiSurfaces.textSecondary}>经办人 {plan.ownerId}</p>
        {!plan.closed && plan.remainingCents > 0 && plan.lastFollowup && <p>下次追票 {dateLabel(String(plan.lastFollowup.operation.nextReviewAt))}
          {' · 跟进人 ' + plan.lastFollowup.actorId}</p>}
        {plan.coverageReview && plan.remainingCents > 0 && <p>{plan.coverageReview.remaining
          ? '当前未开商品和书证已核对 · 经办人 ' + plan.coverageReview.actorId : '当前未开金额或安排已变化，商品和书证待复核'}</p>}
        {plan.allocations.map(doc => <div key={doc.id}>
          <p>票号 {doc.number} · {invoiceStateLabels[doc.status]} · 票面 {money(doc.grossCents)} · 本项 {money(doc.amountCents)}</p>
          {doc.scopePortions?.map(part => <p key={part.invoiceScopeId}>已核额度 {money(part.amountCents)}
            {' · 书证 ' + (view.customerInvoiceScopes.find(row => row.id === part.invoiceScopeId)?.reference ?? part.invoiceScopeId)}</p>)}
        </div>)}
      </article>)}</section>}
    {actions.length > 0 && !action && <section className={`space-y-3 ${workbenchCard}`}><h2 className={heading}>办理事项</h2><div className="flex flex-wrap gap-2">
      {actions.map(key => <button key={key} className={button} disabled={busy} onClick={() => { setError(''); setMessage(''); setActionPlanId(undefined); setAction(key); }}>{actionLabels[key]}</button>)}</div></section>}
    {action && !pending && <FinanceForm key={view.version + action} view={view} action={action} initialPlanId={actionPlanId} busy={busy} onError={setError}
      onCancel={() => setAction(null)} onPreview={input => send(input)}/>}
    {pending && <FinancePreview preview={pending.preview} busy={busy} onBack={() => setPending(null)} onConfirm={() => {
      const current = pending;
      void begin(async token => { await send(current.input, { token, hash: current.preview.actionHash }); });
    }}/>}
    {view.events.length > 0 && <section className={`space-y-2 ${workbenchCard}`}><h2 className={heading}>办理记录</h2><ol className="space-y-2 text-sm tabular-nums">{view.events.map(event =>
      <li key={event.id} className="border-t border-[var(--brand-color-hairline)] pt-2"><strong>{actionLabels[event.action as FinanceInput['action']] ?? event.action}</strong> · {dateLabel(event.occurredAt)} · {event.actorId}
        <p className={uiSurfaces.textSecondary}>{String(event.operation.description ?? '')} · {String(event.operation.reference ?? '')}</p></li>)}</ol></section>}</>}
    {dialog}
  </div>;
}
