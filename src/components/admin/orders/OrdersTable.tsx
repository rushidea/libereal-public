'use client';

import { AlertTriangle, Archive, Ban, RotateCcw, ShieldAlert, Truck } from 'lucide-react';
import { AdminSelectionCheckbox } from '@/components/admin/AdminBatchToolbar';
import type { OrderDrawerTab } from '@/components/admin/orders/OrderDetailDrawer';
import { workbenchCompactControl, workbenchControl, workbenchDanger } from '@/components/admin/workbench/workbench-styles';
import AlipayPaymentStatusView from '@/components/payment/AlipayPaymentStatus';
import { formatOrderPaymentMethod } from '@/data/payment-methods';
import { displayedOrderStatus } from '@/lib/order-domain';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatCurrency, ORDER_STATUS_CONFIG, type AdminOrderRecord } from './order-types';

export type OrdersTableProps = {
  orders: AdminOrderRecord[];
  archivedTab: boolean;
  selectedOrderId: string | null;
  selectedIds: readonly string[];
  pageSelected: boolean;
  selectionDisabled: boolean;
  onSelectPage: (checked: boolean) => void;
  onSelectOrder: (orderId: string, checked: boolean) => void;
  onOpenOrder: (order: AdminOrderRecord, tab?: OrderDrawerTab) => void;
  onArchiveOrders: (orderIds: string[]) => void;
  onDeleteOrders: (orderIds: string[]) => void;
  onRestoreOrders: (orderIds: string[]) => void;
};

const LOGISTICS_STATUS_LABELS: Record<string, string> = {
  pending_pickup: '待揽收',
  collected: '已揽收',
  dispatched: '已发出',
  in_transit: '运输中',
  delivering: '派送中',
  partially_received: '部分签收',
  delivered: '已签收',
  signed: '已签收',
  exception: '物流异常',
  shortfall: '短失核实',
  voided: '已作废',
  shipped: '已发货',
  pending: '待发',
};

function logisticsBadgeClass(status: string | null | undefined, hasException: boolean): string {
  if (hasException || status === 'exception' || status === 'shortfall') return uiSurfaces.badgeError;
  if (status === 'delivered' || status === 'signed') return uiSurfaces.badgeSuccess;
  if (status === 'partially_received') return uiSurfaces.badgeWarning;
  return uiSurfaces.badgeInfo;
}

function renderLogisticsCell(order: AdminOrderRecord) {
  const summary = order.logisticsSummary;
  if (summary && summary.parcelCount > 0) {
    const effectiveStatus = summary.latestTrackingStage ?? summary.latestStatus;
    const statusLabel = summary.hasException
      ? '物流异常'
      : effectiveStatus
        ? (LOGISTICS_STATUS_LABELS[effectiveStatus] ?? effectiveStatus)
        : '已发运';
    return (
      <div className="space-y-1 text-left">
        <div className="flex flex-wrap items-center gap-1">
          <span className={logisticsBadgeClass(effectiveStatus, summary.hasException)}>
            {summary.hasException && <AlertTriangle className="mr-0.5 inline h-3 w-3" aria-hidden="true" />}
            {statusLabel}
          </span>
          {summary.parcelCount > 1 && (
            <span className={uiSurfaces.badge}>{summary.parcelCount} 包裹</span>
          )}
        </div>
        {(summary.latestCarrier || summary.latestTrackingNumber) && (
          <div className={`break-all text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
            {[summary.latestCarrier, summary.latestTrackingNumber].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
    );
  }
  if (['cancelled', 'closed'].includes(order.status)) {
    return <span className={`text-xs ${uiSurfaces.mutedText}`}>—</span>;
  }
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${uiSurfaces.textSecondary}`}>
      <Truck className="h-3.5 w-3.5" aria-hidden="true" />
      待发货
    </span>
  );
}

export function OrdersTable({
  orders,
  archivedTab,
  selectedOrderId,
  selectedIds,
  pageSelected,
  selectionDisabled,
  onSelectPage,
  onSelectOrder,
  onOpenOrder,
  onArchiveOrders,
  onDeleteOrders,
  onRestoreOrders,
}: OrdersTableProps) {
  const selectedSet = new Set(selectedIds);

  return (
    <div className="space-y-3">
      {/* Mobile cards */}
      <div className="space-y-2.5 lg:hidden">
        {orders.map((order) => {
          const displayed = displayedOrderStatus(order);
          const status = ORDER_STATUS_CONFIG[displayed];
          const StatusIcon = status?.icon;
          const isOpen = selectedOrderId === order.id;

          return (
            <article
              key={order.id}
              className={`rounded-[var(--brand-border-radius-lg)] border p-3.5 transition-colors ${
                isOpen
                  ? 'border-[var(--focus-ring)] bg-[var(--surface-active)]/40'
                  : 'border-[var(--border-subtle)] bg-[var(--surface-panel)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2">
                  <AdminSelectionCheckbox
                    label={`选择订单 ${order.id}（移动端）`}
                    checked={selectedSet.has(order.id)}
                    disabled={selectionDisabled}
                    onChange={(checked) => onSelectOrder(order.id, checked)}
                  />
                  <button
                    type="button"
                    onClick={() => onOpenOrder(order, 'overview')}
                    className={`min-w-0 text-left ${uiSurfaces.focusRing}`}
                  >
                    <p className={`break-all font-mono text-xs font-medium ${uiSurfaces.titleText}`}>{order.id}</p>
                    {order.inquiryId && (
                      <p className={`mt-0.5 break-all font-mono text-[11px] ${uiSurfaces.textSecondary}`}>
                        来源 {order.inquiryId}{order.inquiryOrderSeq ? ` · 第 ${order.inquiryOrderSeq} 批` : ''}
                      </p>
                    )}
                    <p className={`mt-1 text-sm font-medium ${uiSurfaces.titleText}`}>{order.name || order.email}</p>
                    <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                      {[order.institution, formatOrderPaymentMethod(order.paymentMethod || '')].filter(Boolean).join(' · ') || '—'}
                    </p>
                  </button>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>{formatCurrency(order.total)}</p>
                  <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${status?.color || 'border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-neutral-bg)] text-[var(--brand-color-text-secondary)]'}`}>
                    {StatusIcon && <StatusIcon className="h-3 w-3" />}
                    {status?.label || order.status}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
                <button
                  type="button"
                  onClick={() => onOpenOrder(order, 'logistics')}
                  className={`min-w-0 rounded-[var(--brand-border-radius)] py-1 text-left ${uiSurfaces.focusRing}`}
                >
                  {renderLogisticsCell(order)}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenOrder(order, 'logistics')}
                  className={`shrink-0 px-2.5 text-xs ${uiSurfaces.buttonSecondary} ${workbenchControl}`}
                >
                  物流
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-xs">
                <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
                  {archivedTab && order.archivedAt
                    ? `归档于 ${new Date(order.archivedAt).toLocaleDateString('zh-CN')}`
                    : new Date(order.createdAt).toLocaleDateString('zh-CN')}
                </span>
                <div className="flex items-center gap-2">
                  {archivedTab ? (
                    <button
                      type="button"
                      disabled={selectionDisabled}
                      onClick={() => onRestoreOrders([order.id])}
                      title="还原订单"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      还原
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={selectionDisabled}
                        onClick={() => onArchiveOrders([order.id])}
                        title="归档"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs ${uiSurfaces.buttonGhost} ${workbenchControl}`}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        归档
                      </button>
                      <button
                        type="button"
                        disabled={selectionDisabled}
                        onClick={() => onDeleteOrders([order.id])}
                        title="取消并归档"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs ${uiSurfaces.buttonDanger} ${workbenchDanger} ${workbenchControl}`}
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        取消并归档
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
        {orders.length === 0 && (
          <div className={`rounded-[var(--brand-border-radius-lg)] px-4 py-12 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
            {archivedTab ? '暂无已归档订单' : '暂无订单'}
          </div>
        )}
      </div>

      {/* Desktop high-density table */}
      <div className={`hidden overflow-hidden rounded-[var(--brand-border-radius-lg)] lg:block ${uiSurfaces.panel}`}>
        <div className="dv-admin-scroll" role="region" aria-label="订单表格，可横向滚动" tabIndex={0}>
          <table className="w-full min-w-[62rem] table-fixed border-separate border-spacing-0 text-[13px] tabular-nums">
            <colgroup>
              <col className="w-[44px]" />
              <col className="w-[9rem]" />
              <col className="w-auto" />
              <col className="w-[8.5rem]" />
              <col className="w-[7.5rem]" />
              <col className="w-[12.5rem]" />
              <col className="w-[6rem]" />
              <col className="w-[7rem]" />
            </colgroup>
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-panel-muted)]">
                <th scope="col" className="dv-sticky-col dv-sticky-select">
                  <AdminSelectionCheckbox
                    label="全选本页订单"
                    checked={pageSelected}
                    mixed={selectedIds.length > 0 && !pageSelected}
                    disabled={selectionDisabled || orders.length === 0}
                    onChange={onSelectPage}
                  />
                </th>
                <th scope="col" className="dv-sticky-col dv-sticky-after-select whitespace-nowrap px-3 py-2.5 text-left font-medium text-[var(--text-secondary)]">订单号</th>
                <th scope="col" className="px-3 py-2.5 text-left font-medium text-[var(--text-secondary)]">客户与机构</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-[var(--text-secondary)]">金额与方式</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-[var(--text-secondary)]">状态</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-[var(--text-secondary)]">发货与物流</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-left font-medium text-[var(--text-secondary)]">{archivedTab ? '归档时间' : '下单时间'}</th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right font-medium text-[var(--text-secondary)]">操作</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const isOpen = selectedOrderId === order.id;
                const displayed = displayedOrderStatus(order);
                const statusCfg = ORDER_STATUS_CONFIG[displayed];
                const StatusIcon = statusCfg?.icon;
                const isSelected = selectedSet.has(order.id);
                const dateValue = archivedTab && order.archivedAt ? order.archivedAt : order.createdAt;
                const paymentLabel = order.paymentMethod ? formatOrderPaymentMethod(order.paymentMethod) : '';

                return (
                  <tr
                    key={order.id}
                    aria-selected={isSelected}
                    onClick={() => onOpenOrder(order, 'overview')}
                    className={`cursor-pointer border-b border-[var(--border-subtle)] transition-colors ${
                      isOpen ? 'bg-[var(--surface-active)]/50' : 'hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    <td className="dv-sticky-col dv-sticky-select align-top" onClick={(event) => event.stopPropagation()}>
                      <AdminSelectionCheckbox
                        label={`选择订单 ${order.id}`}
                        checked={isSelected}
                        disabled={selectionDisabled}
                        onChange={(checked) => onSelectOrder(order.id, checked)}
                      />
                    </td>
                    <th scope="row" className="dv-sticky-col dv-sticky-after-select px-3 py-2 text-left align-top font-normal">
                      <div className="break-all font-mono text-xs text-[var(--text-title)]" title={order.id}>
                        {order.id}
                      </div>
                      {order.inquiryId && (
                        <div
                          className="mt-0.5 break-all font-mono text-[11px] text-[var(--text-secondary)]"
                          title={`来源询价 ${order.inquiryId}${order.inquiryOrderSeq ? ` · 第 ${order.inquiryOrderSeq} 批` : ''}`}
                        >
                          来源 {order.inquiryId}{order.inquiryOrderSeq ? ` · 第 ${order.inquiryOrderSeq} 批` : ''}
                        </div>
                      )}
                    </th>
                    <td className="min-w-0 px-3 py-2 align-top">
                      <div className="break-words font-medium text-[var(--text-title)]" title={order.name || order.email}>
                        {order.name || order.email}
                      </div>
                      <div className="break-all text-xs text-[var(--text-secondary)]" title={order.email}>
                        {order.email}
                      </div>
                      <div
                        className="mt-0.5 break-words text-xs text-[var(--text-secondary)]"
                        title={order.institution || undefined}
                      >
                        {order.institution || '-'}
                      </div>
                      {(order.userDepartment || order.department) && (
                        <div className="break-words text-xs text-[var(--text-secondary)]" title={order.userDepartment || order.department}>
                          {order.userDepartment || order.department}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top">
                      <div className="whitespace-nowrap font-medium text-[var(--text-title)]">
                        {formatCurrency(order.total)}
                      </div>
                      {paymentLabel && (
                        <div className="mt-0.5 whitespace-nowrap text-xs text-[var(--text-secondary)]">
                          {paymentLabel}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <div className="flex flex-col items-start gap-1">
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${statusCfg?.color || 'border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-neutral-bg)] text-[var(--brand-color-text-secondary)]'}`}>
                          {StatusIcon && <StatusIcon className="h-3 w-3" />}
                          {statusCfg?.label || order.status}
                        </span>
                        {order.status === 'pending' && order.creditReview?.needsReview && (
                          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                            order.creditReview.suspended
                              ? 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)]'
                              : 'border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]'
                          }`}>
                            <ShieldAlert className="h-3 w-3" />
                            {order.creditReview.suspended ? '授信暂停待审' : '超授信待审'}
                          </span>
                        )}
                        {order.receivable && (order.receivable.status === 'open' || order.receivable.status === 'overdue') && (
                          <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                            order.receivable.status === 'overdue'
                              ? 'border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] text-[var(--brand-color-error-text)]'
                              : 'border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]'
                          }`}>
                            {order.receivable.status === 'overdue' ? '账期逾期' : '待回款'}
                          </span>
                        )}
                        {order.payment && <AlipayPaymentStatusView payment={order.payment} compact />}
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top" onClick={(event) => event.stopPropagation()}>
                      <button
                        type="button"
                        aria-label={`查看订单 ${order.id} 发货与物流`}
                        onClick={() => onOpenOrder(order, 'logistics')}
                        className={`w-full rounded-[var(--brand-border-radius)] p-1 text-left transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                      >
                        {renderLogisticsCell(order)}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 align-top text-xs text-[var(--text-secondary)]">
                      {dateValue ? new Date(dateValue).toLocaleDateString('zh-CN') : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right align-top" onClick={(event) => event.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenOrder(order, 'overview')}
                          className={`px-2 text-xs ${uiSurfaces.buttonGhost} ${workbenchCompactControl}`}
                        >
                          详情
                        </button>
                        {archivedTab ? (
                          <button
                            type="button"
                            disabled={selectionDisabled}
                            onClick={() => onRestoreOrders([order.id])}
                            title="还原订单"
                            className={`inline-flex items-center gap-1 px-2 text-xs ${uiSurfaces.button} ${workbenchCompactControl}`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                            还原
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={selectionDisabled}
                              onClick={() => onArchiveOrders([order.id])}
                              title="归档"
                              aria-label="归档"
                              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md text-purple-600 hover:bg-purple-50 hover:text-purple-700 disabled:opacity-50 dark:text-purple-300 dark:hover:bg-purple-950/60 dark:hover:text-purple-200"
                            >
                              <Archive className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={selectionDisabled}
                              onClick={() => onDeleteOrders([order.id])}
                              title="取消并归档"
                              aria-label="取消并归档"
                              className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] disabled:opacity-50"
                            >
                              <Ban className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {orders.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-[var(--text-secondary)]">
                    {archivedTab ? '暂无已归档订单' : '暂无订单'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
