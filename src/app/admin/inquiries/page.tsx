'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Archive, Check, Clock, MessageSquare, RotateCcw, XCircle } from 'lucide-react';
import { AdminSelectionCheckbox, useAdminBatchAction } from '@/components/admin/AdminBatchToolbar';
import { AdminInquiryTimelineWorkspace } from '@/components/admin/AdminInquiryTimelineWorkspace';
import {
  AdminConfirmDialog,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  AdminStickyBatchBar,
  adminErrorMessage,
  type AdminStatCard,
} from '@/components/admin/workbench';
import { workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { InquiryIdDisplay } from '@/components/InquiryIdDisplay';
import { useToast } from '@/context/ToastContext';
import type { AdminInquiryRecord } from '@/lib/admin-inquiry-timeline';
import { effectiveInquiryStatus } from '@/lib/quote-expiry';
import { uiSurfaces } from '@/lib/ui-surfaces';

type InquiriesTab = 'active' | 'archived';

const TAB_ITEMS: readonly { id: InquiriesTab; label: string }[] = [
  { id: 'active', label: '活跃询价' },
  { id: 'archived', label: '已归档' },
];

const GRID_COLUMNS_CLASS =
  'xl:grid xl:grid-cols-[44px_minmax(0,1.55fr)_minmax(0,1.35fr)_minmax(0,1fr)_5.25rem_6.5rem_4.75rem_auto] xl:items-center xl:gap-2.5';

const STATUS_META: Record<string, { label: string; color: string; tone?: AdminStatCard['tone'] }> = {
  pending_quote: { label: '待报价', color: 'border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]', tone: 'warning' },
  quote_sent: { label: '已发报价', color: 'border border-[var(--brand-color-info-border)] bg-[var(--brand-color-info-bg)] text-[var(--brand-color-info-text)]', tone: 'info' },
  quote_expired: { label: '已过期', color: 'border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] text-[var(--brand-color-warning-text)]', tone: 'warning' },
  declined: { label: '已放弃', color: 'border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-neutral-bg)] text-[var(--brand-color-text-secondary)]' },
  closed: { label: '已关闭', color: 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]', tone: 'success' },
};

type InquiryConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
};

function readInitialTabFromUrl(): InquiriesTab {
  if (typeof window === 'undefined') return 'active';
  return new URLSearchParams(window.location.search).get('tab') === 'archived' ? 'archived' : 'active';
}

export default function AdminInquiriesPage() {
  return <InquiriesWorkbench />;
}

function InquiriesWorkbench() {
  const router = useRouter();
  const { show } = useToast();

  const [tab, setTab] = useState<InquiriesTab>(readInitialTabFromUrl);
  const [inquiries, setInquiries] = useState<AdminInquiryRecord[]>([]);
  const [archivedInquiries, setArchivedInquiries] = useState<AdminInquiryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const { pending: batchPending, run: runBatch } = useAdminBatchAction();

  const [search, setSearch] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [statusFilter, setStatusFilter] = useState('');
  const [inquiryDateFrom, setInquiryDateFrom] = useState('');
  const [inquiryDateTo, setInquiryDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [selectedInquiry, setSelectedInquiry] = useState<AdminInquiryRecord | null>(null);
  const [selectedInquiries, setSelectedInquiries] = useState<Set<string>>(new Set());
  const [confirmState, setConfirmState] = useState<InquiryConfirmState | null>(null);

  const initialQueryAppliedRef = useRef(false);
  const listRequest = useRef<AbortController | null>(null);
  const archivedTab = tab === 'archived';

  const fetchData = useCallback(async (options?: { silent?: boolean }) => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    const { signal } = controller;
    if (!options?.silent) setLoading(true);
    setRefreshing(true);
    setLoadError('');

    try {
      if (archivedTab) {
        const res = await fetch('/api/admin/inquiries/archived', { cache: 'no-store', signal });
        if (!res.ok) throw new Error('Could not load archived inquiries');
        const data = (await res.json()) as { inquiries?: AdminInquiryRecord[] };
        if (signal.aborted) return;
        const rows = Array.isArray(data.inquiries) ? data.inquiries : [];
        setArchivedInquiries(rows);
        setSelectedInquiry((current) => (current ? (rows.find((row) => row.id === current.id) ?? null) : null));
        return;
      }

      const res = await fetch('/api/inquiries', { cache: 'no-store', signal });
      if (!res.ok) throw new Error('Could not load inquiries');
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error('Invalid inquiries response');
      if (signal.aborted) return;
      const rows = data as AdminInquiryRecord[];
      setInquiries(rows);
      let initialTargetId: string | null = null;
      if (!initialQueryAppliedRef.current) {
        initialQueryAppliedRef.current = true;
        initialTargetId = typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search).get('inquiryId')
          : null;
      }
      setSelectedInquiry((current) => {
        const targetId = current?.id ?? initialTargetId;
        return targetId ? (rows.find((row) => row.id === targetId) ?? null) : null;
      });
    } catch {
      if (!signal.aborted) setLoadError(archivedTab ? '已归档询价加载失败，请重试。' : '询价单加载失败，请重试。');
    } finally {
      if (!signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [archivedTab]);

  useEffect(() => {
    void fetchData();
    return () => listRequest.current?.abort();
  }, [fetchData]);

  function switchTab(nextTab: InquiriesTab) {
    setTab(nextTab);
    setPage(1);
    setSelectedInquiry(null);
    setSelectedInquiries(new Set());
    setStatusFilter('');
    setActionError('');
    router.push(nextTab === 'archived' ? '/admin/inquiries?tab=archived' : '/admin/inquiries');
  }

  async function executeArchiveAction(inquiryIds: string[], action: 'archive' | 'unarchive') {
    setActionError('');
    try {
      const res = await fetch('/api/admin/inquiries/archive', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inquiryIds, action }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        const message = adminErrorMessage(err.error, {
          status: res.status,
          fallback: action === 'archive' ? '归档失败，请稍后重试。' : '还原失败，请稍后重试。',
        });
        setActionError(message);
        show(message, 'error');
        return;
      }
      setSelectedInquiries((current) => {
        const next = new Set(current);
        for (const id of inquiryIds) next.delete(id);
        return next;
      });
      await fetchData();
      setSelectedInquiry(null);
      show(action === 'archive' ? '询价单已归档' : '询价单已还原至活跃列表', 'success');
    } catch {
      const fallback = action === 'archive' ? '归档失败，请稍后重试。' : '还原失败，请稍后重试。';
      setActionError(fallback);
      show(fallback, 'error');
    }
  }

  function requestArchive(inquiryIds: string[]) {
    if (!inquiryIds.length) return;
    setConfirmState({
      title: '确认归档询价单',
      description: `确定要归档 ${inquiryIds.length} 个询价单吗？归档后可随时在「已归档」标签页还原。`,
      confirmLabel: '确认归档',
      action: () => runBatch(() => executeArchiveAction(inquiryIds, 'archive')),
    });
  }

  function requestUnarchive(inquiryIds: string[]) {
    if (!inquiryIds.length) return;
    setConfirmState({
      title: '确认还原询价单',
      description: `确定要还原 ${inquiryIds.length} 个已归档询价单吗？`,
      confirmLabel: '确认还原',
      action: () => runBatch(() => executeArchiveAction(inquiryIds, 'unarchive')),
    });
  }

  const sourceList = archivedTab ? archivedInquiries : inquiries;
  const statusCounts = sourceList.reduce<Record<string, number>>((acc, item) => {
    const shown = effectiveInquiryStatus(item.status, item.activeQuote);
    acc[shown] = (acc[shown] ?? 0) + 1;
    return acc;
  }, {});

  const filteredInquiries = sourceList.filter((i) => {
    const needle = search.trim().toLowerCase();
    const matchSearch = !needle
      || i.name.toLowerCase().includes(needle)
      || i.email.toLowerCase().includes(needle)
      || (i.institution && i.institution.toLowerCase().includes(needle))
      || i.id.toLowerCase().includes(needle);
    if (!matchSearch) return false;
    if (!archivedTab && statusFilter) {
      const shown = effectiveInquiryStatus(i.status, i.activeQuote);
      if (shown !== statusFilter) return false;
    }
    if (!archivedTab && (inquiryDateFrom || inquiryDateTo)) {
      const inquiryDate = new Date(i.createdAt);
      if (inquiryDateFrom && inquiryDate < new Date(inquiryDateFrom)) return false;
      if (inquiryDateTo && inquiryDate > new Date(`${inquiryDateTo}T23:59:59`)) return false;
    }
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filteredInquiries.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedInquiries = filteredInquiries.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const visibleSelectedIds = paginatedInquiries.map((i) => i.id).filter((id) => selectedInquiries.has(id));
  const allSelected = paginatedInquiries.length > 0 && visibleSelectedIds.length === paginatedInquiries.length;
  const selectionDisabled = refreshing || batchPending || Boolean(loadError);

  const selectVisible = (checked: boolean) => {
    setSelectedInquiries((current) => {
      const next = new Set(current);
      paginatedInquiries.forEach(({ id }) => {
        if (checked) next.add(id);
        else next.delete(id);
      });
      return next;
    });
  };

  const statCards: AdminStatCard[] = Object.entries(STATUS_META).map(([key, meta]) => ({
    id: key,
    label: meta.label,
    value: statusCounts[key] ?? 0,
    active: statusFilter === key,
    tone: meta.tone,
  }));

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--brand-color-primary)] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-14 min-w-0">
      <AdminPageHeader
        title={<span className="inline-flex items-center gap-2"><MessageSquare className="h-6 w-6 text-[var(--brand-color-primary)]" />询价管理</span>}
        description="统一跟进活跃询价与已归档记录，支持行内报价提交、价格预警确认与时间线协同。"
      />

      <div role="tablist" aria-label="询价视图切换" className={`flex flex-wrap gap-2 rounded-[var(--brand-border-radius-lg)] p-2 ${uiSurfaces.toolbar}`}>
        {TAB_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => switchTab(item.id)}
              className={`rounded-[var(--brand-border-radius)] px-4 text-sm font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${active ? workbenchSelected : ''}`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {!archivedTab && (
        <AdminStatCards
          label="询价状态筛选"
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
        placeholder={archivedTab ? '搜索已归档询价单（单号、客户、机构）...' : '搜索询价单...'}
        searchLabel="搜索询价单"
        onSearch={(text) => {
          setSearch(text);
          setPage(1);
        }}
        onReset={() => {
          setSearch('');
          setStatusFilter('');
          setInquiryDateFrom('');
          setInquiryDateTo('');
          setPage(1);
          setResetKey((k) => k + 1);
        }}
      >
        {!archivedTab && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)]">
            <span>从</span>
            <input
              type="date"
              aria-label="询价开始日期"
              value={inquiryDateFrom}
              onChange={(e) => { setInquiryDateFrom(e.target.value); setPage(1); }}
              className={`px-2 py-1.5 text-sm ${uiSurfaces.input} ${workbenchControl}`}
            />
            <span>至</span>
            <input
              type="date"
              aria-label="询价结束日期"
              value={inquiryDateTo}
              onChange={(e) => { setInquiryDateTo(e.target.value); setPage(1); }}
              className={`px-2 py-1.5 text-sm ${uiSurfaces.input} ${workbenchControl}`}
            />
          </div>
        )}
      </AdminFilterBar>

      {loadError && (
        <div className="flex flex-wrap items-center gap-3" role="alert">
          <p className={uiSurfaces.statusError}>{loadError}</p>
          <button type="button" onClick={() => void fetchData()} className={`min-h-[44px] text-[length:var(--type-button)] ${uiSurfaces.button}`}>
            重试
          </button>
        </div>
      )}
      {actionError && <p role="alert" className={uiSurfaces.statusError}>{actionError}</p>}

      <div className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] min-w-0 ${uiSurfaces.panel}`}>
        <div className={`flex items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-panel-muted)] px-4 py-3 text-sm font-semibold text-[var(--text-title)] min-w-0 ${GRID_COLUMNS_CLASS}`}>
          <div className="min-w-0">
            <AdminSelectionCheckbox
              label="全选当前筛选结果"
              checked={allSelected}
              mixed={visibleSelectedIds.length > 0 && !allSelected}
              disabled={selectionDisabled || !paginatedInquiries.length}
              onChange={selectVisible}
            />
            <span aria-hidden="true" className="text-[length:var(--type-meta)] text-[var(--text-secondary)] xl:hidden">全选本页</span>
          </div>
          <span className="hidden xl:block min-w-0">编号</span>
          <span className="hidden xl:block min-w-0">客户</span>
          <span className="hidden xl:block min-w-0">机构</span>
          <span className="hidden xl:block min-w-0">金额</span>
          <span className="hidden xl:block min-w-0">状态</span>
          <span className="hidden xl:block min-w-0">{archivedTab ? '归档时间' : '提交时间'}</span>
          <span className="hidden xl:block min-w-0">操作</span>
        </div>

        <div>
          {paginatedInquiries.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[var(--text-secondary)]">
              {archivedTab ? '暂无已归档询价单' : '暂无询价单'}
            </div>
          ) : paginatedInquiries.map((inquiry) => (
            <InquiryRow
              key={inquiry.id}
              inquiry={inquiry}
              archivedTab={archivedTab}
              isExpanded={selectedInquiry?.id === inquiry.id}
              onToggleExpand={() => setSelectedInquiry(selectedInquiry?.id === inquiry.id ? null : inquiry)}
              isSelected={selectedInquiries.has(inquiry.id)}
              selectionDisabled={selectionDisabled}
              onToggleSelect={(checked) => {
                setSelectedInquiries((current) => {
                  const next = new Set(current);
                  if (checked) next.add(inquiry.id);
                  else next.delete(inquiry.id);
                  return next;
                });
              }}
              fetchData={fetchData}
              onArchive={() => requestArchive([inquiry.id])}
              onUnarchive={() => requestUnarchive([inquiry.id])}
            />
          ))}
        </div>
      </div>

      <AdminPagination
        page={currentPage}
        pageSize={pageSize}
        total={filteredInquiries.length}
        pageSizeOptions={[20, 50, 100]}
        onPageChange={setPage}
        onPageSizeChange={(nextSize, nextPage) => {
          setPageSize(nextSize);
          setPage(nextPage);
        }}
        disabled={refreshing}
      />

      <AdminStickyBatchBar
        selectedCount={loadError ? 0 : visibleSelectedIds.length}
        allSelected={allSelected}
        onSelectAll={() => selectVisible(true)}
        onClearSelection={() => selectVisible(false)}
        actions={archivedTab ? [
          {
            id: 'unarchive',
            label: `批量还原 (${visibleSelectedIds.length})`,
            disabled: selectionDisabled,
            onClick: () => requestUnarchive(visibleSelectedIds),
          },
        ] : [
          {
            id: 'archive',
            label: `批量归档 (${visibleSelectedIds.length})`,
            disabled: selectionDisabled,
            onClick: () => requestArchive(visibleSelectedIds),
          },
        ]}
      />

      <AdminConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description}
        confirmLabel={confirmState?.confirmLabel}
        loading={batchPending}
        onCancel={() => { if (!batchPending) setConfirmState(null); }}
        onConfirm={async () => {
          const current = confirmState;
          if (!current) return;
          setConfirmState(null);
          await current.action();
        }}
      />
    </div>
  );
}

function InquiryRow({
  inquiry,
  archivedTab,
  isExpanded,
  onToggleExpand,
  isSelected,
  selectionDisabled,
  onToggleSelect,
  fetchData,
  onArchive,
  onUnarchive,
}: {
  inquiry: AdminInquiryRecord;
  archivedTab: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  isSelected: boolean;
  selectionDisabled: boolean;
  onToggleSelect: (checked: boolean) => void;
  fetchData: (options?: { silent?: boolean }) => Promise<void>;
  onArchive: () => void;
  onUnarchive: () => void;
}) {
  const shownStatus = effectiveInquiryStatus(inquiry.status, inquiry.activeQuote);
  const pendingFeedbackCount = inquiry.feedbackSummary?.pendingCount ?? 0;
  const rawDate = archivedTab && inquiry.archivedAt ? inquiry.archivedAt : inquiry.createdAt;
  const parsedDate = rawDate ? new Date(rawDate) : null;
  const dateLabel = parsedDate && !Number.isNaN(parsedDate.getTime())
    ? parsedDate.toLocaleDateString('zh-CN')
    : '—';

  return (
    <div className="min-w-0">
      <div
        data-testid={`inquiry-row-${inquiry.id}`}
        role="button"
        tabIndex={0}
        aria-expanded={isExpanded}
        onClick={onToggleExpand}
        onKeyDown={(e) => {
          if (
            (e.key === 'Enter' || e.key === ' ')
            && !(e.target instanceof HTMLElement && e.target !== e.currentTarget && e.target.closest('button, a, input, select, textarea'))
          ) {
            e.preventDefault();
            onToggleExpand();
          }
        }}
        className={`cursor-pointer border-b border-[var(--border-subtle)] px-4 py-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
          isExpanded ? 'bg-[var(--surface-active)]/50' : 'hover:bg-[var(--surface-hover)]'
        }`}
      >
        <div className={`grid grid-cols-[auto_1fr_auto] items-start gap-x-3 gap-y-1.5 min-w-0 ${GRID_COLUMNS_CLASS}`}>
          <div className="col-start-1 row-start-1 min-w-0" onClick={(e) => e.stopPropagation()}>
            <AdminSelectionCheckbox
              label={`选择询价单 ${inquiry.id}`}
              checked={isSelected}
              disabled={selectionDisabled}
              onChange={onToggleSelect}
            />
          </div>

          <div className="col-start-2 row-start-1 min-w-0 xl:col-start-2 xl:row-start-1">
            <InquiryIdDisplay id={inquiry.id} size="compact" className="text-[var(--text-title)]" />
          </div>

          <div className="col-start-2 col-span-2 row-start-2 min-w-0 xl:col-span-1 xl:col-start-3 xl:row-start-1">
            <div className="break-words break-all font-medium text-[var(--text-title)]">
              {inquiry.name}（{inquiry.email}）
            </div>
          </div>

          <div className="col-start-2 col-span-2 row-start-3 min-w-0 break-words text-[var(--text-secondary)] xl:col-span-1 xl:col-start-4 xl:row-start-1">
            {inquiry.institution}
          </div>

          <div className="col-start-2 row-start-4 min-w-0 font-semibold tabular-nums text-[var(--text-title)] xl:col-start-5 xl:row-start-1">
            {inquiry.hasUnresolvedPricing
              ? '待报价确认'
              : `¥${inquiry.subtotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}`}
          </div>

          <div className="col-start-2 col-span-2 row-start-5 min-w-0 xl:col-span-1 xl:col-start-6 xl:row-start-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                STATUS_META[shownStatus]?.color ?? 'border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] text-[var(--brand-color-success-text)]'
              }`}>
                {shownStatus === 'closed' || shownStatus === 'declined' ? <XCircle className="h-3 w-3" /> :
                 shownStatus === 'pending_quote' || shownStatus === 'quote_expired' ? <Clock className="h-3 w-3" /> :
                 <Check className="h-3 w-3" />}
                {STATUS_META[shownStatus]?.label ?? shownStatus}
              </span>
              {pendingFeedbackCount > 0 && (
                <span
                  data-testid={`pending-feedback-badge-${inquiry.id}`}
                  className="inline-flex items-center rounded-full border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-2 py-0.5 text-xs font-medium text-[var(--brand-color-warning-text)]"
                >
                  待处理反馈 {pendingFeedbackCount}
                </span>
              )}
            </div>
          </div>

          <div className="col-start-3 row-start-4 min-w-0 justify-self-end text-xs text-[var(--text-secondary)] xl:col-start-7 xl:row-start-1 xl:justify-self-start">
            {dateLabel}
          </div>

          <div
            className="col-start-3 row-start-1 min-w-0 justify-self-end xl:col-start-8 xl:row-start-1 xl:justify-self-start"
            onClick={(e) => e.stopPropagation()}
          >
            {archivedTab ? (
              <button
                type="button"
                onClick={onUnarchive}
                disabled={selectionDisabled}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                title="还原此询价单"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                还原
              </button>
            ) : (
              <button
                type="button"
                onClick={onArchive}
                disabled={selectionDisabled}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-purple-600 hover:bg-purple-50 hover:text-purple-700 disabled:opacity-60"
                title="归档"
                aria-label="归档"
              >
                <Archive className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {isExpanded && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-active)]/25 p-3 sm:p-4 min-w-0">
          {archivedTab ? (
            <div className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium text-[var(--text-title)]">
                  已归档询价明细（共 {inquiry.items.length} 项，小计 ¥{inquiry.subtotal.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}）
                </span>
                <button
                  type="button"
                  onClick={onUnarchive}
                  disabled={selectionDisabled}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  还原此询价单
                </button>
              </div>
              {inquiry.notes && (
                <p className="rounded bg-[var(--surface-panel-muted)] p-2.5 text-xs text-[var(--text-secondary)]">
                  备注：{inquiry.notes}
                </p>
              )}
              <ul className="divide-y divide-[var(--border-subtle)] text-xs">
                {inquiry.items.map((item, idx) => (
                  <li key={item.id ?? idx} className="flex flex-wrap justify-between gap-2 py-2">
                    <span className="font-medium text-[var(--text-title)]">
                      {item.name} {[item.brand, item.catalogNumber].filter(Boolean).join(' · ')}
                    </span>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      ¥{(item.price ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 })} × {item.quantity ?? 1}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <AdminInquiryTimelineWorkspace
              key={inquiry.id}
              inquiry={inquiry}
              fetchData={fetchData}
            />
          )}
        </div>
      )}
    </div>
  );
}
