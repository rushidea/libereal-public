'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Wallet } from 'lucide-react';
import { useAdminBatchAction } from '@/components/admin/AdminBatchToolbar';
import { isAdminMfaStepUpResponse, useAdminMfaStepUp } from '@/components/admin/AdminMfaStepUpDialog';
import CarrierNoticeQueue from '@/components/admin/fulfillment/CarrierNoticeQueue';
import SfExceptionQueue from '@/components/admin/fulfillment/SfExceptionQueue';
import {
  AdminConfirmDialog,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  AdminStickyBatchBar,
  type AdminActiveFilterChip,
  type AdminStatCard,
} from '@/components/admin/workbench';
import { workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { OrderDetailDrawer, type OrderDrawerTab } from '@/components/admin/orders/OrderDetailDrawer';
import { OrdersTable } from '@/components/admin/orders/OrdersTable';
import {
  chineseOrFallback,
  formatCurrency,
  ORDER_STATUS_CONFIG,
  orderActionErrorMessage,
  withdrawOrderErrorMessage,
  withOrderDetail,
  type AdminOrderItem,
  type AdminOrderRecord,
  type OrderConfirmationRequest,
} from '@/components/admin/orders/order-types';
import { useToast } from '@/context/ToastContext';
import { ADMIN_ORDER_LIST_PAGE_SIZE, toAdminOrderListSearchParams } from '@/data/admin-order-list-query';
import { uiSurfaces } from '@/lib/ui-surfaces';

type OrdersTab = 'active' | 'receivable' | 'notices' | 'archived';

const TAB_ITEMS: readonly { id: OrdersTab; label: string }[] = [
  { id: 'active', label: '活跃订单' },
  { id: 'receivable', label: '待收款 / 账期' },
  { id: 'notices', label: '待核物流' },
  { id: 'archived', label: '已归档' },
];

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className={`py-20 text-center text-sm ${uiSurfaces.textSecondary}`}>正在加载订单工作台…</div>}>
      <OrdersWorkbench />
    </Suspense>
  );
}

function OrdersWorkbench() {
  const { show } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const tabParam = searchParams?.get('tab') ?? '';
  const viewParam = searchParams?.get('view') ?? '';
  const urlTab: OrdersTab = tabParam === 'archived'
    ? 'archived'
    : tabParam === 'notices'
      ? 'notices'
      : (viewParam === 'receivable' || tabParam === 'receivable' ? 'receivable' : 'active');
  const initialSearch = searchParams?.get('search') || searchParams?.get('q') || '';
  const deepOrderId = searchParams?.get('orderId')?.trim() || '';
  const deepSection: OrderDrawerTab = searchParams?.get('section') === 'logistics' ? 'logistics' : 'overview';

  const [tab, setTab] = useState<OrdersTab>(urlTab);
  const [orders, setOrders] = useState<AdminOrderRecord[]>([]);
  const [archivedOrders, setArchivedOrders] = useState<AdminOrderRecord[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [listError, setListError] = useState('');
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [receivableSummary, setReceivableSummary] = useState<{ count: number; amount: number } | null>(null);
  const [noticeCount, setNoticeCount] = useState<number | null>(null);
  const [sfExceptionCount, setSfExceptionCount] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(ADMIN_ORDER_LIST_PAGE_SIZE);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState(initialSearch);
  const [resetKey, setResetKey] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loadedOrderScope, setLoadedOrderScope] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<AdminOrderRecord | null>(null);
  const [drawerTab, setDrawerTab] = useState<OrderDrawerTab>(deepSection);
  const [orderItems, setOrderItems] = useState<AdminOrderItem[]>([]);
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const [detailError, setDetailError] = useState('');
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const { begin: beginMfaStepUp, dialog: mfaDialog } = useAdminMfaStepUp();
  const { pending: batchPending, run: runBatch } = useAdminBatchAction();
  const [confirmation, setConfirmation] = useState<OrderConfirmationRequest | null>(null);
  const [confirmationLoading, setConfirmationLoading] = useState(false);

  const selectedIdRef = useRef<string | null>(null);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);
  const deepLinkedOrderRef = useRef<string>('');

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/access?view=current', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { permissions?: unknown } | null) => {
        if (active) {
          setPermissions(
            Array.isArray(data?.permissions)
              ? data.permissions.filter((item): item is string => typeof item === 'string')
              : null,
          );
        }
      })
      .catch(() => { if (active) setPermissions(null); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    selectedIdRef.current = selectedOrder?.id ?? null;
  }, [selectedOrder]);

  const receivableView = tab === 'receivable';
  const noticesTab = tab === 'notices';
  const archivedTab = tab === 'archived';
  const query = { page, pageSize, status: statusFilter, dateFrom, dateTo, receivableOpen: receivableView };
  const requestedOrderScope = archivedTab
    ? `archived:${page}:${pageSize}:${search}`
    : toAdminOrderListSearchParams({ ...query, search }).toString();

  const loadOrderDetail = useCallback(async (orderId: string, summary?: AdminOrderRecord) => {
    const seq = ++detailRequestRef.current;
    setDetailError('');
    if (summary) {
      selectedIdRef.current = orderId;
      setSelectedOrder({ ...summary, items: [], detailLoaded: false });
      setOrderItems([]);
    }
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (seq !== detailRequestRef.current) return false;
      if (!res.ok) {
        setDetailError(chineseOrFallback(data.error, '订单详情加载失败，请重试'));
        return false;
      }
      if (selectedIdRef.current !== orderId && !summary) return false;
      const loadedItems = Array.isArray(data.order?.items) ? data.order.items : [];
      setSelectedOrder((current) => {
        if (current?.id !== orderId) return current;
        return withOrderDetail(current, data.order ?? {});
      });
      setOrderItems(loadedItems);
      return true;
    } catch (e) {
      console.error(e);
      if (seq === detailRequestRef.current) setDetailError('订单详情加载失败，请重试');
      return false;
    }
  }, []);

  useEffect(() => {
    if (!deepOrderId || deepLinkedOrderRef.current === `${deepOrderId}:${deepSection}`) return;
    deepLinkedOrderRef.current = `${deepOrderId}:${deepSection}`;
    const placeholder: AdminOrderRecord = {
      id: deepOrderId,
      name: deepOrderId,
      email: '',
      phone: '',
      institution: '',
      items: [],
      subtotal: 0,
      total: 0,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    setDrawerTab(deepSection);
    void loadOrderDetail(deepOrderId, placeholder);
  }, [deepOrderId, deepSection, loadOrderDetail]);

  const fetchData = useCallback(async () => {
    if (noticesTab) {
      setInitialLoading(false);
      setOrdersRefreshing(false);
      return true;
    }
    const seq = ++listRequestRef.current;
    setOrdersRefreshing(true);
    try {
      if (archivedTab) {
        const res = await fetch('/api/admin/orders/archived', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (seq !== listRequestRef.current) return false;
        if (!res.ok) {
          setLoadError(chineseOrFallback(data.error, '已归档订单加载失败，请重试'));
          return false;
        }
        setLoadError('');
        setArchivedOrders(Array.isArray(data.orders) ? data.orders : []);
        setLoadedOrderScope(requestedOrderScope);
        const openId = selectedIdRef.current;
        return openId ? await loadOrderDetail(openId) : true;
      }

      const res = await fetch(`/api/admin/orders?${requestedOrderScope}`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (seq !== listRequestRef.current) return false;
      if (!res.ok) {
        setLoadError(chineseOrFallback(data.error, '订单加载失败，请重试'));
        return false;
      }
      setLoadError('');
      setOrders(Array.isArray(data.orders) ? data.orders : []);
      setLoadedOrderScope(requestedOrderScope);
      setTotal(typeof data.total === 'number' ? data.total : 0);
      setStatusCounts(data.statusCounts && typeof data.statusCounts === 'object' ? data.statusCounts : {});
      setReceivableSummary(data.receivableSummary ?? null);
      const openId = selectedIdRef.current;
      return openId ? await loadOrderDetail(openId) : true;
    } catch (e) {
      console.error(e);
      if (seq === listRequestRef.current) setLoadError('订单加载失败，请重试');
      return false;
    } finally {
      if (seq === listRequestRef.current) {
        setInitialLoading(false);
        setOrdersRefreshing(false);
      }
    }
  }, [archivedTab, loadOrderDetail, noticesTab, requestedOrderScope]);

  const latestOrderRefresh = useRef(fetchData);
  useEffect(() => {
    latestOrderRefresh.current = fetchData;
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    setSelectedOrders(new Set());
  }, [requestedOrderScope, tab]);

  useEffect(() => {
    if (selectedOrder?.detailLoaded) setOrderItems(selectedOrder.items || []);
    else if (!selectedOrder) setOrderItems([]);
  }, [selectedOrder]);

  const filteredArchived = archivedTab
    ? archivedOrders.filter((order) => {
      const needle = search.trim().toLowerCase();
      if (!needle) return true;
      return (
        order.id.toLowerCase().includes(needle)
        || (order.name || '').toLowerCase().includes(needle)
        || order.email.toLowerCase().includes(needle)
        || (order.institution || '').toLowerCase().includes(needle)
      );
    })
    : [];

  const displayTotal = archivedTab ? filteredArchived.length : total;
  const paginatedOrders = archivedTab
    ? filteredArchived.slice((page - 1) * pageSize, page * pageSize)
    : orders;
  const totalPages = Math.max(1, Math.ceil(displayTotal / pageSize));

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const readyOrderSelection = loadedOrderScope === requestedOrderScope && !ordersRefreshing && !loadError;
  const selectionPending = batchPending || Boolean(mfaDialog);
  const selectionDisabled = !readyOrderSelection || selectionPending;
  const visibleSelectedIds = readyOrderSelection
    ? paginatedOrders.filter((order) => selectedOrders.has(order.id)).map((order) => order.id)
    : [];
  const pageSelected = paginatedOrders.length > 0 && visibleSelectedIds.length === paginatedOrders.length;
  const selectPage = (checked: boolean) => {
    setSelectedOrders(checked ? new Set(paginatedOrders.map((order) => order.id)) : new Set());
  };
  const selectOrder = (orderId: string, checked: boolean) => {
    setSelectedOrders((current) => {
      const next = new Set(current);
      if (checked) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
  };

  function switchTab(nextTab: OrdersTab) {
    setTab(nextTab);
    setPage(1);
    setSelectedOrder(null);
    setSelectedOrders(new Set());
    setListError('');
    if (nextTab === 'archived') router.push('/admin/orders?tab=archived');
    else if (nextTab === 'notices') router.push('/admin/orders?tab=notices');
    else if (nextTab === 'receivable') router.push('/admin/orders?view=receivable');
    else router.push('/admin/orders');
  }

  function openOrder(order: AdminOrderRecord, targetTab: OrderDrawerTab = 'overview') {
    if (selectedOrder?.id === order.id && drawerTab === targetTab) {
      detailRequestRef.current += 1;
      setSelectedOrder(null);
      setOrderItems([]);
      setDetailError('');
      return;
    }
    setDrawerTab(targetTab);
    if (selectedOrder?.id === order.id) {
      return;
    }
    selectedIdRef.current = order.id;
    void loadOrderDetail(order.id, order);
  }

  function requestConfirmation(request: OrderConfirmationRequest) {
    setConfirmation(request);
  }

  async function updateOrderStatus(
    orderId: string,
    newStatus: string,
    onError?: (msg: string) => void,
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
          const message = await updateOrderStatus(orderId, newStatus, onError, grantToken);
          onError?.(message || '');
        });
        return null;
      }
      const message = orderActionErrorMessage(data);
      show(message, 'error');
      return message;
    }
    await fetchData();
    setSelectedOrder((prev) => (prev && prev.id === orderId ? { ...prev, status: newStatus } : prev));
    return null;
  }

  async function submitArchiveAction(
    orderIds: string[],
    action: 'archive' | 'unarchive' | 'delete',
    stepUpToken?: string,
  ) {
    setListError('');
    try {
      const res = await fetch('/api/admin/orders/archive', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds, action, ...(stepUpToken ? { stepUpToken } : {}) }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string; requiredPermission?: string; orderId?: unknown };
      if (!res.ok) {
        if (!stepUpToken && isAdminMfaStepUpResponse(res.status, data.error)) {
          await beginMfaStepUp((grantToken) => runBatch(() => submitArchiveAction(orderIds, action, grantToken)));
          return;
        }
        const message = action === 'delete'
          ? withdrawOrderErrorMessage(data.error, data.orderId)
          : orderActionErrorMessage(data);
        setListError(message);
        show(message, 'error');
        return;
      }
      await latestOrderRefresh.current();
      setSelectedOrder(null);
      setSelectedOrders(new Set());
      const okMsg = action === 'archive' ? '订单已归档' : action === 'unarchive' ? '订单已还原至活跃列表' : '订单已取消并归档';
      show(okMsg, 'success');
    } catch (e) {
      console.error(e);
      const fallback = action === 'unarchive' ? '还原失败，请稍后重试。' : '操作失败，请稍后重试。';
      setListError(fallback);
      show(fallback, 'error');
    }
  }

  function archiveOrders(orderIds: string[]) {
    if (selectionDisabled || !orderIds.length) return;
    requestConfirmation({
      title: '确认归档订单',
      description: `确定要归档 ${orderIds.length} 个订单吗？仅已完成、已取消或已关闭且无未结应收款的订单允许归档。`,
      confirmLabel: '确认归档',
      action: () => runBatch(() => submitArchiveAction(orderIds, 'archive')),
    });
  }

  function deleteOrders(orderIds: string[]) {
    if (selectionDisabled || !orderIds.length) return;
    requestConfirmation({
      title: '确认取消并归档订单',
      description: `确定取消并归档 ${orderIds.length} 个订单吗？未发货的订单会取消，并释放预占库存、授信和已扣积分。已发货、已完成或已付款的订单不会移除。`,
      confirmLabel: '取消并归档',
      tone: 'danger',
      action: () => runBatch(() => submitArchiveAction(orderIds, 'delete')),
    });
  }

  function restoreOrders(orderIds: string[]) {
    if (selectionDisabled || !orderIds.length) return;
    requestConfirmation({
      title: '还原订单',
      description: `确定要还原 ${orderIds.length} 个已归档订单吗？还原后将重新出现在活跃订单列表中。`,
      confirmLabel: '确认还原',
      action: () => runBatch(() => submitArchiveAction(orderIds, 'unarchive')),
    });
  }

  const statCards: AdminStatCard[] = Object.entries(ORDER_STATUS_CONFIG).map(([key, cfg]) => ({
    id: key,
    label: cfg.label,
    value: statusCounts[key] ?? 0,
    active: statusFilter === key,
    tone: key === 'cancelled' ? 'error' : key === 'unpaid' || key === 'pending' ? 'warning' : key === 'completed' ? 'success' : 'default',
  }));

  const activeFilterChips: AdminActiveFilterChip[] = [];
  if (statusFilter) {
    activeFilterChips.push({
      id: 'status',
      label: `状态：${ORDER_STATUS_CONFIG[statusFilter]?.label ?? statusFilter}`,
      onRemove: () => { setStatusFilter(''); setPage(1); },
    });
  }
  if (dateFrom || dateTo) {
    activeFilterChips.push({
      id: 'date',
      label: `下单日期：${dateFrom || '最早'} ~ ${dateTo || '至今'}`,
      onRemove: () => { setDateFrom(''); setDateTo(''); setPage(1); },
    });
  }

  const canWriteOrders = permissions === null || permissions.includes('orders.write');

  if (initialLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--brand-color-primary)] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-14">
      <AdminPageHeader
        title="订单管理"
        titleExtra={!noticesTab ? (
          <span className={`tabular-nums ${uiSurfaces.badge}`}>
            共 {displayTotal.toLocaleString('zh-CN')} 单
          </span>
        ) : undefined}
        description="统一处理订单履约、物流运单追踪、待核物流通知与账期回款。"
        primaryAction={canWriteOrders ? { label: '+ 代客下单', href: '/admin/orders/new' } : undefined}
      />

      {/* Unified Tabs: Active | Receivable | Notices | Archived */}
      <div role="tablist" aria-label="订单视图切换" className={`flex flex-wrap gap-1.5 rounded-[var(--brand-border-radius-lg)] p-1.5 ${uiSurfaces.toolbar}`}>
        {TAB_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[13px] font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${active ? workbenchSelected : ''}`}
            >
              <span>{item.label}</span>
              {item.id === 'notices' && ((noticeCount ?? 0) + (sfExceptionCount ?? 0)) > 0 && (
                <span className={`tabular-nums ${uiSurfaces.badgeWarning}`}>{(noticeCount ?? 0) + (sfExceptionCount ?? 0)}</span>
              )}
            </button>
          );
        })}
      </div>

      {noticesTab ? (
        <div className="space-y-4">
          <SfExceptionQueue onCountLoaded={setSfExceptionCount} />
          <CarrierNoticeQueue
            embedded
            onCountLoaded={setNoticeCount}
            onSearchTracking={(trackingNumber) => {
              setTab('active');
              setSearch(trackingNumber);
              setStatusFilter('');
              setPage(1);
              setResetKey((k) => k + 1);
              router.push('/admin/orders?search=' + encodeURIComponent(trackingNumber));
            }}
          />
        </div>
      ) : (
        <>
          {receivableView && (
            <div className="flex flex-wrap items-center gap-3 rounded-[var(--brand-border-radius-lg)] border border-[var(--focus-ring)] bg-[var(--surface-active)]/40 px-4 py-2.5 text-sm">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-title)]">
                <Wallet className="h-4 w-4 text-[var(--brand-color-primary)]" /> 待收款视图
              </span>
              <span className="text-[var(--text-secondary)]">
                共 <strong className="font-medium tabular-nums text-[var(--text-title)]">{receivableSummary?.count ?? 0}</strong> 笔待回款
              </span>
              <span className="text-[var(--text-secondary)]">
                金额 <strong className="font-medium tabular-nums text-[var(--text-title)]">{formatCurrency(receivableSummary?.amount ?? 0)}</strong>
              </span>
              <button
                type="button"
                onClick={() => switchTab('active')}
                className={`ml-auto text-xs font-medium ${uiSurfaces.textInteractive}`}
              >
                退出待收款视图
              </button>
            </div>
          )}

          {!archivedTab && (
            <AdminStatCards
              label="订单状态筛选"
              cards={statCards}
              onSelect={(nextStatus) => {
                setStatusFilter(nextStatus ?? '');
                setPage(1);
              }}
            />
          )}

          <AdminFilterBar
            value={search}
            resetKey={resetKey}
            placeholder={archivedTab ? '搜索已归档订单（订单号、客户、机构）...' : '搜索订单号、运单号、客户或机构...'}
            searchLabel="搜索订单"
            hasActiveFilters={Boolean(search || statusFilter || dateFrom || dateTo)}
            activeFilterChips={activeFilterChips}
            onSearch={(text) => {
              setSearch(text);
              setPage(1);
            }}
            onReset={!archivedTab ? () => {
              setSearch('');
              setStatusFilter('');
              setDateFrom('');
              setDateTo('');
              setPage(1);
              setResetKey((k) => k + 1);
            } : undefined}
          >
            {!archivedTab && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <span>下单</span>
                <input
                  type="date"
                  aria-label="下单开始日期"
                  value={dateFrom}
                  onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  className={`px-2 py-1 text-[13px] ${uiSurfaces.input} ${workbenchControl}`}
                />
                <span>至</span>
                <input
                  type="date"
                  aria-label="下单结束日期"
                  value={dateTo}
                  onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  className={`px-2 py-1 text-[13px] ${uiSurfaces.input} ${workbenchControl}`}
                />
              </div>
            )}
          </AdminFilterBar>

          {loadError && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-sm text-[var(--brand-color-error-text)]">
              <span>{loadError}</span>
              <button type="button" onClick={() => void fetchData()} className="font-medium underline">重试</button>
            </div>
          )}
          {listError && <p role="alert" className="rounded-lg border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] px-4 py-3 text-sm text-[var(--brand-color-error-text)]">{listError}</p>}

          <OrdersTable
            orders={paginatedOrders}
            archivedTab={archivedTab}
            selectedOrderId={selectedOrder?.id ?? null}
            selectedIds={visibleSelectedIds}
            pageSelected={pageSelected}
            selectionDisabled={selectionDisabled}
            onSelectPage={selectPage}
            onSelectOrder={selectOrder}
            onOpenOrder={openOrder}
            onArchiveOrders={archiveOrders}
            onDeleteOrders={deleteOrders}
            onRestoreOrders={restoreOrders}
          />

          <AdminPagination
            page={page}
            pageSize={pageSize}
            total={displayTotal}
            pageSizeOptions={[20, 50, 100]}
            onPageChange={setPage}
            onPageSizeChange={(nextSize, nextPage) => {
              setPageSize(nextSize);
              setPage(nextPage);
            }}
            disabled={ordersRefreshing}
          />

          <AdminStickyBatchBar
            selectedCount={visibleSelectedIds.length}
            allSelected={pageSelected}
            onSelectAll={() => selectPage(true)}
            onClearSelection={() => setSelectedOrders(new Set())}
            actions={archivedTab ? [
              {
                id: 'restore',
                label: '批量还原',
                disabled: selectionDisabled,
                onClick: () => restoreOrders(visibleSelectedIds),
              },
            ] : [
              {
                id: 'archive',
                label: '批量归档',
                disabled: selectionDisabled,
                onClick: () => archiveOrders(visibleSelectedIds),
              },
              {
                id: 'withdraw',
                label: '取消并归档',
                variant: 'danger',
                disabled: selectionDisabled,
                onClick: () => deleteOrders(visibleSelectedIds),
              },
            ]}
          />
        </>
      )}

      <OrderDetailDrawer
        order={selectedOrder}
        detailError={detailError}
        archivedTab={archivedTab}
        permissions={permissions}
        orderItems={orderItems}
        setOrderItems={setOrderItems}
        activeTab={drawerTab}
        onTabChange={setDrawerTab}
        onClose={() => {
          detailRequestRef.current += 1;
          setSelectedOrder(null);
          setOrderItems([]);
          setDetailError('');
        }}
        onRetryDetail={() => { if (selectedOrder) void loadOrderDetail(selectedOrder.id); }}
        fetchData={fetchData}
        updateOrderStatus={updateOrderStatus}
        beginMfaStepUp={beginMfaStepUp}
        requestConfirmation={requestConfirmation}
        onArchiveOrder={(id) => archiveOrders([id])}
        onDeleteOrder={(id) => deleteOrders([id])}
        onRestoreOrder={(id) => restoreOrders([id])}
      />

      {mfaDialog}

      <AdminConfirmDialog
        open={Boolean(confirmation)}
        title={confirmation?.title ?? ''}
        description={confirmation?.description}
        confirmLabel={confirmation?.confirmLabel}
        tone={confirmation?.tone}
        loading={confirmationLoading}
        onCancel={() => { if (!confirmationLoading) setConfirmation(null); }}
        onConfirm={async () => {
          const request = confirmation;
          if (!request) return;
          setConfirmation(null);
          setConfirmationLoading(false);
          try { await request.action(); }
          catch { show('操作失败，请稍后重试。', 'error'); }
        }}
      />
    </div>
  );
}
