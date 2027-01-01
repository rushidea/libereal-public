'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Inbox,
  LayoutGrid,
  List,
  RefreshCw,
  RotateCcw,
  Server,
} from 'lucide-react';
import DeliveryReview, { DeliveryTargets, deliveryOutcomes } from './DeliveryReview';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  adminErrorMessage,
  useAdminAccess,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchBadgeText,
  workbenchControl,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import type { BrainReviewTaskView } from '@/lib/harness-tools/brain-review';
import { getCloudMailUrl } from '@/lib/cloud-mail';
import type { DeliveryScope } from '@/lib/task-delivery-review';
import { uiSurfaces } from '@/lib/ui-surfaces';

type TaskCategory = 'delivery' | 'mail' | 'inquiry' | 'order_purchase' | 'finance_after_sale' | 'system';
type ViewMode = 'board' | 'list' | 'system';

type Task = {
  id: string;
  type: string;
  category?: TaskCategory;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  runAt: string;
  completedAt?: string | null;
  createdAt: string;
  orderId?: string | null;
  canRetry?: boolean;
  deliveryVersion?: string | null;
  deliveryOutcome?: string | null;
  deliveryScope?: DeliveryScope | null;
  inquiryId?: string | null;
  mailEmailId?: number | null;
  mailConflict?: boolean;
  mailReviewVersion?: string | null;
  brainReview?: BrainReviewTaskView | null;
};

type TaskResponse = {
  tasks: Task[];
  total: number;
  page: number;
  pageCount: number;
  counts: Record<string, number>;
  scopedCounts?: Record<string, number>;
  viewCounts?: {
    inbox: number;
    system: number;
    attention: number;
    failed: number;
  };
  categoryCounts?: Partial<Record<'all' | TaskCategory, number>>;
  types: string[];
};

const STATUS_LABELS: Record<string, string> = {
  awaiting_human: '待人工核查',
  order_ready: '待接续采购准备',
  pending: '待执行',
  running: '执行中',
  failed: '执行失败',
  delivery_reviewed: '已登记投递核查',
  succeeded: '成功',
};

const STATUS_TONES: Record<string, keyof typeof uiSurfaces.semantic.badge> = {
  pending: 'warning',
  awaiting_human: 'warning',
  order_ready: 'warning',
  delivery_reviewed: 'info',
  running: 'info',
  succeeded: 'success',
  failed: 'error',
};

const STAT_CARD_TONES: Record<string, AdminStatCard['tone']> = {
  pending: 'warning',
  awaiting_human: 'warning',
  order_ready: 'warning',
  delivery_reviewed: 'info',
  running: 'info',
  succeeded: 'success',
  failed: 'error',
};

const CATEGORY_LABELS: Record<'all' | TaskCategory, string> = {
  all: '全部',
  delivery: '外发投递核查',
  mail: '供应商来信',
  inquiry: '询价与报价',
  order_purchase: '订单与采购',
  finance_after_sale: '票款与售后',
  system: '系统队列',
};

const INBOX_CATEGORY_PILLS: readonly ('all' | TaskCategory)[] = [
  'all',
  'delivery',
  'mail',
  'inquiry',
  'order_purchase',
  'finance_after_sale',
];

const TASK_LABELS: Record<string, string> = {
  'email.send': '外发邮件投递',
  'sms.send': '外发短信投递',
  'order.reminder': '应付款逾期催办',
  'order.purchase_prepare': '订单采购准备',
  'inquiry.supplier_written_quote': '供应商书面询价',
  'inquiry.supplier_mail_headers': '供应商来信待核对',
  'inquiry.supplier_mail_received': '供应商收件待核对',
  'harness.brain.review': '智能体人工复核',
  'points.settle_pending_rebate': '绿色积分待解冻结算',
  'quote.expire': '报价到期自动结算',
  'search.index_update': '商品搜索索引刷新',
  'security.mfa_cleanup': '安全验证记录清理',
  'news.update': '历史新闻任务',
};

const INBOX_STAT_KEYS = ['awaiting_human', 'order_ready', 'pending', 'failed', 'delivery_reviewed', 'succeeded'] as const;
const SYSTEM_STAT_KEYS = ['pending', 'running', 'failed', 'succeeded'] as const;

const SYSTEM_TYPE_SET = new Set([
  'quote.expire',
  'search.index_update',
  'news.update',
  'security.mfa_cleanup',
  'points.settle_pending_rebate',
]);

const KANBAN_COLUMNS: readonly {
  id: string;
  title: string;
  tone: keyof typeof uiSurfaces.semantic.badge;
  empty: string;
  match: (task: Task) => boolean;
}[] = [
  {
    id: 'attention',
    title: '待人工核查',
    tone: 'warning',
    empty: '暂无待人工核查事项',
    match: (task) => task.status === 'awaiting_human',
  },
  {
    id: 'in_progress',
    title: '待接续处理',
    tone: 'info',
    empty: '暂无待接续或排队事项',
    match: (task) => task.status === 'order_ready' || task.status === 'pending' || task.status === 'running',
  },
  {
    id: 'failed',
    title: '执行失败',
    tone: 'error',
    empty: '暂无执行失败任务',
    match: (task) => task.status === 'failed',
  },
  {
    id: 'done',
    title: '近期已完成',
    tone: 'success',
    empty: '暂无近期已完成记录',
    match: (task) => task.status === 'delivery_reviewed' || task.status === 'succeeded',
  },
];

const SHANGHAI_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? value : SHANGHAI_FORMATTER.format(dt);
}

function inferCategory(task: Pick<Task, 'type' | 'category'>): TaskCategory {
  if (task.category) return task.category;
  if (SYSTEM_TYPE_SET.has(task.type)) return 'system';
  if (['email.send', 'sms.send', 'order.reminder'].includes(task.type)) return 'delivery';
  if (task.type.includes('supplier_mail')) return 'mail';
  if (task.type === 'inquiry.supplier_written_quote') return 'inquiry';
  return 'order_purchase';
}

function taskStatusLabel(task: Pick<Task, 'type' | 'status'>): string {
  if (task.type === 'inquiry.supplier_mail_headers' && task.status === 'succeeded') {
    return '收件待办已关闭';
  }
  return STATUS_LABELS[task.status] || task.status;
}

function taskHeadline(task: Task): string {
  if (task.brainReview?.headline) return task.brainReview.headline;
  if (task.type === 'email.send') {
    return task.deliveryScope?.kind === 'business_letter' ? '商务信函投递核查' : '外发邮件投递核查';
  }
  if (task.type === 'sms.send') return '外发短信投递核查';
  if (task.type === 'order.reminder') return '应付款提醒投递核查';
  if (task.type === 'inquiry.supplier_mail_headers') {
    return task.mailConflict ? '供应商来信邮件头冲突' : '供应商来信待核对';
  }
  return TASK_LABELS[task.type] || task.type;
}

function taskReference(task: Task): string {
  if (task.mailEmailId) return `邮件 #${task.mailEmailId}`;
  if (task.deliveryScope?.reference) return task.deliveryScope.reference;
  if (task.inquiryId) return `询价 ${task.inquiryId}`;
  if (task.orderId) return `订单 ${task.orderId}`;
  if (task.brainReview?.references[0]) {
    const first = task.brainReview.references[0];
    return `${first.label} ${first.id}`;
  }
  return task.id;
}

function taskSummaryText(task: Task): string {
  if (task.mailConflict) return '同一邮件编号存在多个不同邮件头，须在原询价或邮箱中人工核对。';
  if (task.brainReview?.reason) return task.brainReview.reason;
  if (task.lastError) return task.lastError;
  if (task.deliveryOutcome) return deliveryOutcomes[task.deliveryOutcome] || task.deliveryOutcome;
  if (task.type === 'inquiry.supplier_mail_headers') {
    return task.status === 'awaiting_human'
      ? '请核对收件内容与关联询价，处理完后可关闭此待办提醒。'
      : '收件核对已关闭。';
  }
  if (task.type === 'order.purchase_prepare') return '订单已具备采购准备条件，请进采购单继续办理。';
  if (task.type === 'inquiry.supplier_written_quote') return '等待供应商书面报价回复，请在原询价记录中核对与回填。';
  if (task.deliveryScope?.targets.length) {
    return `待核查 ${task.deliveryScope.targets.length} 个投递目标，请对照真实回执登记核查结果。`;
  }
  return task.status === 'succeeded' ? '后台执行已完成。' : '请核对任务状态及原单据记录。';
}

export default function AdminTasksPage() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canManageTasks = !accessLoaded || can('tasks.manage');
  const canWriteInquiries = !accessLoaded || can('inquiries.write');

  const [data, setData] = useState<TaskResponse>({
    tasks: [],
    total: 0,
    page: 1,
    pageCount: 1,
    counts: {},
    types: [],
  });
  const [viewMode, setViewMode] = useState<ViewMode>('board');
  const [category, setCategory] = useState<'all' | TaskCategory>('all');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retrying, setRetrying] = useState('');
  const [drawerSnapshot, setDrawerSnapshot] = useState<Task | null>(null);
  const [confirmAckTask, setConfirmAckTask] = useState<Task | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('view', viewMode === 'system' ? 'system' : 'inbox');
      if (viewMode === 'board') {
        params.set('page', '1');
        params.set('limit', '100');
      } else {
        params.set('page', String(page));
        params.set('limit', String(pageSize));
      }
      if (viewMode !== 'system' && category !== 'all') params.set('category', category);
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      if (query.trim()) params.set('q', query.trim());

      const response = await fetch(`/api/admin/tasks?${params}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: unknown } | null;
        throw new Error(adminErrorMessage(body?.error, {
          status: response.status,
          fallback: '队列读取失败，请刷新或重新登录。',
        }));
      }
      setData(await response.json());
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '队列读取失败，请刷新或重新登录。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [viewMode, page, pageSize, category, status, type, query]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  const selectedTask = useMemo(() => {
    if (!drawerSnapshot) return null;
    return data.tasks.find((item) => item.id === drawerSnapshot.id) ?? drawerSnapshot;
  }, [data.tasks, drawerSnapshot]);

  const updateTask = async (id: string, action: 'retry' | 'acknowledge_supplier_mail', mailReviewVersion?: string) => {
    setRetrying(id);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/admin/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, mailReviewVersion }),
      });
      const body = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) {
        const fallback = action === 'retry'
          ? '重新执行失败，请刷新核对任务状态。'
          : '收件核对未关闭，请刷新或检查操作权限。';
        setError(adminErrorMessage(body?.error, { status: response.status, fallback }));
        return;
      }
      setNotice(action === 'retry' ? '已重新加入执行队列。' : '邮件待办已关闭。');
      if (drawerSnapshot?.id === id && action === 'acknowledge_supplier_mail') {
        setDrawerSnapshot((prev) => (prev ? { ...prev, status: 'succeeded', mailReviewVersion: null } : null));
      }
      await load();
    } catch {
      setError(action === 'retry' ? '重新执行失败，请刷新核对任务状态。' : '收件核对未关闭，请刷新或检查操作权限。');
    } finally {
      setRetrying('');
    }
  };

  const switchView = (next: ViewMode) => {
    if (next === viewMode) return;
    setViewMode(next);
    setStatus('');
    setType('');
    setPage(1);
    if (next === 'system') setCategory('all');
  };

  const resetFilters = () => {
    setQuery('');
    setCategory('all');
    setStatus('');
    setType('');
    setPage(1);
    setResetKey((current) => current + 1);
  };

  const statCards: AdminStatCard[] = useMemo(() => {
    const countsSource = data.scopedCounts ?? data.counts;
    const keys = viewMode === 'system' ? SYSTEM_STAT_KEYS : INBOX_STAT_KEYS;
    return keys.map((key) => ({
      id: key,
      label: STATUS_LABELS[key] || key,
      value: countsSource[key] || 0,
      tone: STAT_CARD_TONES[key] ?? 'default',
      active: status === key,
    }));
  }, [data.counts, data.scopedCounts, status, viewMode]);

  const visibleTypes = useMemo(
    () => (viewMode === 'system'
      ? data.types.filter((item) => SYSTEM_TYPE_SET.has(item))
      : data.types.filter((item) => !SYSTEM_TYPE_SET.has(item))),
    [data.types, viewMode],
  );

  const typeOptions = useMemo(
    () => [
      { value: '', label: '全部任务类型' },
      ...visibleTypes.map((item) => ({ value: item, label: TASK_LABELS[item] || item })),
    ],
    [visibleTypes],
  );

  const visibleTasks = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return data.tasks.filter((task) => {
      if (task.type === 'aiops.run' || task.type.startsWith('aiops.control.')) return false;
      const inSystem = inferCategory(task) === 'system';
      if (viewMode === 'system' && !inSystem) return false;
      if (viewMode !== 'system' && inSystem) return false;
      if (!keyword) return true;
      return [
        task.id,
        task.type,
        taskHeadline(task),
        task.lastError,
        task.orderId,
        task.inquiryId,
        task.mailEmailId ? String(task.mailEmailId) : null,
      ].some((field) => field?.toLowerCase().includes(keyword));
    });
  }, [data.tasks, query, viewMode]);

  const viewTabs: { id: ViewMode; label: string; badge?: number; icon: typeof LayoutGrid }[] = [
    {
      id: 'board',
      label: '待办看板',
      badge: data.viewCounts?.attention,
      icon: LayoutGrid,
    },
    {
      id: 'list',
      label: '列表视图',
      badge: data.viewCounts?.inbox,
      icon: List,
    },
    {
      id: 'system',
      label: '系统队列',
      badge: data.viewCounts?.failed ? data.viewCounts.failed : undefined,
      icon: Server,
    },
  ];

  const renderQuickAction = (task: Task) => {
    if (task.type === 'inquiry.supplier_mail_headers' && task.mailReviewVersion && canManageTasks && canWriteInquiries) {
      return (
        <button
          type="button"
          disabled={retrying === task.id}
          className={`inline-flex items-center px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
          onClick={() => setConfirmAckTask(task)}
        >
          结束邮件核对
        </button>
      );
    }
    if (task.canRetry && canManageTasks) {
      return (
        <button
          type="button"
          onClick={() => void updateTask(task.id, 'retry')}
          disabled={retrying === task.id}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          重新执行
        </button>
      );
    }
    if (task.brainReview?.href) {
      return (
        <a
          href={task.brainReview.href}
          className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
        >
          核对原单据
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      );
    }
    if (task.orderId) {
      return (
        <a
          href={`/admin/purchases?orderId=${encodeURIComponent(task.orderId)}`}
          className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
        >
          查看采购准备
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      );
    }
    if (task.inquiryId) {
      return (
        <a
          href={`/admin/inquiries?inquiryId=${encodeURIComponent(task.inquiryId)}`}
          className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
        >
          核对原询价
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="待办与系统队列"
        description="Harness 离线或需人工介入时的业务兜底台：集中处理外发投递核查、供应商来信、智能体复核与系统后台任务。"
        secondaryActions={(
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {loading ? '刷新中…' : '刷新队列'}
          </button>
        )}
      />

      {accessLoaded && !canManageTasks && (
        <div role="status" className={`flex items-center gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          <span>当前账号仅有队列只读权限（缺少任务管理权限），重试、投递核查及邮件核对操作已锁定。</span>
        </div>
      )}

      {error && <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>{error}</p>}
      {notice && <p role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusSuccess}`}>{notice}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="队列视图切换"
          className={`inline-flex flex-wrap items-center gap-1.5 rounded-[var(--brand-border-radius-lg)] p-1.5 ${uiSurfaces.toolbar}`}
        >
          {viewTabs.map((tab) => {
            const Icon = tab.icon;
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchView(tab.id)}
                className={`inline-flex items-center gap-2 rounded-[var(--brand-border-radius)] px-3.5 py-2 text-sm font-medium ${uiSurfaces.buttonGhost} ${workbenchControl} ${active ? workbenchSelected : ''}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className={`${uiSurfaces.badge} ${workbenchBadgeText} tabular-nums`}>
                    {tab.badge.toLocaleString('zh-CN')}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {viewMode !== 'system' && (
          <div role="group" aria-label="按业务分类筛选" className="flex flex-wrap items-center gap-1.5">
            {INBOX_CATEGORY_PILLS.map((pill) => {
              const active = category === pill;
              const pillCount = data.categoryCounts?.[pill];
              return (
                <button
                  key={pill}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setCategory(pill);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 text-xs font-medium tabular-nums ${uiSurfaces.ghostPill} ${workbenchControl} ${active ? workbenchSelected : ''}`}
                >
                  <span>{CATEGORY_LABELS[pill]}</span>
                  {typeof pillCount === 'number' && pillCount > 0 && (
                    <span className={`text-[11px] ${uiSurfaces.mutedText}`}>
                      {pillCount.toLocaleString('zh-CN')}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {viewMode !== 'board' && (
        <AdminStatCards
          cards={statCards}
          onSelect={(next) => {
            setStatus(next ?? '');
            setPage(1);
          }}
        />
      )}

      <AdminFilterBar
        value={query}
        resetKey={resetKey}
        onSearch={(next) => {
          setQuery(next);
          setPage(1);
        }}
        placeholder="搜索任务编号、单据号、邮件编号、类型或报错"
        groups={viewMode === 'board'
          ? []
          : [{
              id: 'type',
              label: '按任务类型筛选',
              value: type,
              options: typeOptions,
              onChange: (next) => {
                setType(next);
                setPage(1);
              },
            }]}
        onReset={resetFilters}
      />

      {viewMode === 'board' ? (
        <div className="space-y-3">
          {!loading && visibleTasks.length === 0 ? (
            <div className={`flex flex-col items-center justify-center gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-12 text-center ${uiSurfaces.panel}`}>
              <Inbox className={`h-8 w-8 ${uiSurfaces.mutedText}`} aria-hidden="true" />
              <p className={`text-sm font-medium ${uiSurfaces.titleText}`}>当前筛选下暂无待办事项</p>
              <p className={`text-xs ${uiSurfaces.mutedText}`}>可切换业务分类，或前往「系统队列」查看自动后台任务状态。</p>
            </div>
          ) : (
            <div className="dv-admin-scroll pb-2" role="region" aria-label="待办看板" tabIndex={0}>
              <div className="grid min-w-[1040px] grid-cols-4 gap-3.5">
                {KANBAN_COLUMNS.map((col) => {
                  const colTasks = visibleTasks.filter(col.match);
                  return (
                    <section
                      key={col.id}
                      aria-label={col.title}
                      className="flex min-h-72 flex-col gap-3 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3"
                    >
                      <header className="flex items-center justify-between gap-2 px-1">
                        <h2 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{col.title}</h2>
                        <span className={`${uiSurfaces.semantic.badge[col.tone]} ${workbenchBadgeText} tabular-nums`}>
                          {colTasks.length.toLocaleString('zh-CN')}
                        </span>
                      </header>
                      <div className="flex flex-1 flex-col gap-2.5">
                        {colTasks.length === 0 ? (
                          <p className={`rounded-[var(--brand-border-radius)] border border-dashed border-[var(--surface-border)] px-3 py-8 text-center text-xs ${uiSurfaces.mutedText}`}>
                            {col.empty}
                          </p>
                        ) : (
                          colTasks.map((task) => {
                            const statusBadgeTone = STATUS_TONES[task.status] ?? 'default';
                            const catLabel = CATEGORY_LABELS[inferCategory(task)];
                            const quickAction = renderQuickAction(task);
                            return (
                              <article
                                key={task.id}
                                className={`space-y-2.5 rounded-[var(--brand-border-radius)] p-3.5 ${uiSurfaces.panel}`}
                              >
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`${uiSurfaces.badge} ${workbenchBadgeText}`}>{catLabel}</span>
                                  <span className={`${uiSurfaces.semantic.badge[statusBadgeTone]} ${workbenchBadgeText}`}>
                                    {taskStatusLabel(task)}
                                  </span>
                                </div>
                                <div>
                                  <h3 className={`text-sm font-medium leading-5 ${uiSurfaces.titleText}`}>
                                    {taskHeadline(task)}
                                  </h3>
                                  <p className={`mt-0.5 break-all font-mono text-xs ${uiSurfaces.mutedText}`}>
                                    {taskReference(task)}
                                  </p>
                                </div>
                                <p className={`line-clamp-2 text-xs leading-5 ${task.mailConflict || task.lastError ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.textSecondary}`}>
                                  {taskSummaryText(task)}
                                </p>
                                <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                                  {formatDateTime(task.runAt)} · 尝试 {task.attempts} / {task.maxAttempts}
                                </p>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--surface-border)] pt-2">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {quickAction}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setDrawerSnapshot(task)}
                                    className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                                  >
                                    核对详情
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </article>
                            );
                          })
                        )}
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
          {data.total > visibleTasks.length && (
            <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
              看板仅展示最近 {visibleTasks.length.toLocaleString('zh-CN')} 条业务待办（共 {data.total.toLocaleString('zh-CN')} 条）；如需翻查全部历史记录，请切换到「列表视图」。
            </p>
          )}
        </div>
      ) : (
        <>
          <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label={viewMode === 'system' ? '系统队列列表' : '人工待办列表'} tabIndex={0}>
            <table className="min-w-[920px] w-full text-left text-sm tabular-nums">
              <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
                <tr>
                  <th className="px-4 py-3">状态</th>
                  <th className="px-4 py-3">事项与分类</th>
                  <th className="px-4 py-3">执行时间</th>
                  <th className="px-4 py-3">尝试次数</th>
                  <th className="px-4 py-3">摘要 / 报错</th>
                  <th className="px-4 py-3 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--surface-border)]">
                {!loading && visibleTasks.length === 0 && (
                  <tr>
                    <td colSpan={6} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>
                      {viewMode === 'system' ? '暂无符合条件的系统队列任务' : '暂无符合条件的业务待办'}
                    </td>
                  </tr>
                )}
                {visibleTasks.map((task) => {
                  const statusBadgeTone = STATUS_TONES[task.status] ?? 'default';
                  const catLabel = CATEGORY_LABELS[inferCategory(task)];
                  return (
                    <tr key={task.id} className="align-top">
                      <td className="px-4 py-3">
                        <span className={`${uiSurfaces.semantic.badge[statusBadgeTone]} ${workbenchBadgeText}`}>
                          {taskStatusLabel(task)}
                        </span>
                      </td>
                      <td className={`px-4 py-3 font-medium ${uiSurfaces.titleText}`}>
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{taskHeadline(task)}</span>
                          <span className={`${uiSurfaces.badge} ${workbenchBadgeText} font-normal`}>{catLabel}</span>
                        </div>
                        <span className={`mt-1 block break-all font-mono text-xs font-normal ${uiSurfaces.mutedText}`}>
                          {taskReference(task)}
                        </span>
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap ${uiSurfaces.textSecondary}`}>
                        {formatDateTime(task.runAt)}
                      </td>
                      <td className={`px-4 py-3 whitespace-nowrap ${uiSurfaces.textSecondary}`}>
                        {task.attempts} / {task.maxAttempts}
                      </td>
                      <td className={`max-w-md px-4 py-3 text-xs leading-5 ${task.mailConflict || task.lastError ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.textSecondary}`}>
                        {taskSummaryText(task)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {renderQuickAction(task)}
                          <button
                            type="button"
                            onClick={() => setDrawerSnapshot(task)}
                            className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                          >
                            核对详情
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={page}
            pageSize={pageSize}
            pageSizeOptions={[10, 30, 50, 100]}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(nextSize, nextPage) => {
              setPageSize(nextSize);
              setPage(nextPage);
            }}
          />
        </>
      )}

      <AdminDrawer
        open={selectedTask !== null}
        width="lg"
        title={selectedTask ? taskHeadline(selectedTask) : '任务核对详情'}
        subtitle={selectedTask ? `${CATEGORY_LABELS[inferCategory(selectedTask)]} · ${taskReference(selectedTask)}` : undefined}
        onClose={() => setDrawerSnapshot(null)}
        footer={selectedTask ? (
          <>
            {selectedTask.type === 'inquiry.supplier_mail_headers' && selectedTask.mailReviewVersion && canManageTasks && canWriteInquiries && (
              <button
                type="button"
                disabled={retrying === selectedTask.id}
                onClick={() => setConfirmAckTask(selectedTask)}
                className={`inline-flex items-center px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchPrimaryHover} ${workbenchControl}`}
              >
                结束邮件核对
              </button>
            )}
            {selectedTask.canRetry && canManageTasks && (
              <button
                type="button"
                disabled={retrying === selectedTask.id}
                onClick={() => void updateTask(selectedTask.id, 'retry')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchPrimaryHover} ${workbenchControl}`}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                重新执行
              </button>
            )}
            <button
              type="button"
              onClick={() => setDrawerSnapshot(null)}
              className={`px-4 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
            >
              关闭
            </button>
          </>
        ) : undefined}
      >
        {selectedTask && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`${uiSurfaces.semantic.badge[STATUS_TONES[selectedTask.status] ?? 'default']} ${workbenchBadgeText}`}>
                {taskStatusLabel(selectedTask)}
              </span>
              <span className={`${uiSurfaces.badge} ${workbenchBadgeText}`}>
                {CATEGORY_LABELS[inferCategory(selectedTask)]}
              </span>
              <span className={`break-all font-mono text-xs ${uiSurfaces.mutedText}`}>
                {selectedTask.id}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 text-xs tabular-nums sm:grid-cols-3">
              <div>
                <dt className={uiSurfaces.mutedText}>任务类型</dt>
                <dd className={`mt-1 break-all font-medium ${uiSurfaces.titleText}`}>{TASK_LABELS[selectedTask.type] || selectedTask.type}</dd>
              </div>
              <div>
                <dt className={uiSurfaces.mutedText}>计划执行</dt>
                <dd className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{formatDateTime(selectedTask.runAt)}</dd>
              </div>
              <div>
                <dt className={uiSurfaces.mutedText}>完成时间</dt>
                <dd className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{formatDateTime(selectedTask.completedAt)}</dd>
              </div>
              <div>
                <dt className={uiSurfaces.mutedText}>尝试次数</dt>
                <dd className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{selectedTask.attempts} / {selectedTask.maxAttempts}</dd>
              </div>
              <div>
                <dt className={uiSurfaces.mutedText}>创建时间</dt>
                <dd className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{formatDateTime(selectedTask.createdAt)}</dd>
              </div>
              <div>
                <dt className={uiSurfaces.mutedText}>关联凭证</dt>
                <dd className={`mt-1 break-all font-mono font-medium ${uiSurfaces.titleText}`}>{taskReference(selectedTask)}</dd>
              </div>
            </dl>

            {(selectedTask.mailConflict || selectedTask.lastError) && (
              <div role="alert" className={`rounded-[var(--brand-border-radius)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>
                {selectedTask.mailConflict
                  ? '同一邮件编号的邮件头存在差异，请前往原询价或云邮箱核对原文，不要凭摘要推断。'
                  : selectedTask.lastError}
              </div>
            )}

            {selectedTask.brainReview && (
              <section className="space-y-3 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>智能体复核摘要与依据</h3>
                <p className={`text-sm leading-6 ${uiSurfaces.textSecondary}`}>{selectedTask.brainReview.reason}</p>
                <p className={`rounded-[var(--brand-border-radius)] px-3 py-2 text-xs ${uiSurfaces.statusInfo}`}>
                  下一步：{selectedTask.brainReview.nextStep}
                </p>
                {selectedTask.brainReview.facts.length > 0 && (
                  <dl className="grid grid-cols-2 gap-2.5 tabular-nums">
                    {selectedTask.brainReview.facts.map(({ label, value }) => (
                      <div key={label} className="rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] bg-[var(--surface-muted)] p-2.5 text-xs">
                        <dt className={uiSurfaces.mutedText}>{label}</dt>
                        <dd className={`mt-1 text-sm font-medium ${uiSurfaces.titleText}`}>
                          {typeof value === 'boolean' ? (value ? '是' : '否') : value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {selectedTask.brainReview.references.length > 0 && (
                  <ul className={`space-y-1 text-xs ${uiSurfaces.textSecondary}`}>
                    {selectedTask.brainReview.references.map(({ label, id, quantity }, index) => (
                      <li key={index} className="break-all font-mono">
                        {label} {id}{quantity ? ` · 数量 ${quantity}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                <div>
                  <a
                    href={selectedTask.brainReview.href}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchPrimaryHover} ${workbenchControl}`}
                  >
                    核对原单据
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  </a>
                </div>
              </section>
            )}

            {selectedTask.deliveryOutcome && (
              <p className={`rounded-[var(--brand-border-radius)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
                核查结论：{deliveryOutcomes[selectedTask.deliveryOutcome] || selectedTask.deliveryOutcome}
              </p>
            )}

            {selectedTask.deliveryVersion && selectedTask.deliveryScope ? (
              <DeliveryReview
                key={selectedTask.deliveryVersion}
                id={selectedTask.id}
                version={selectedTask.deliveryVersion}
                scope={selectedTask.deliveryScope}
                reload={load}
                inline
              />
            ) : selectedTask.deliveryScope ? (
              <section className="rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4 text-xs">
                <h3 className={`mb-2 text-sm font-medium ${uiSurfaces.titleText}`}>投递范围记录</h3>
                <DeliveryTargets scope={selectedTask.deliveryScope} />
              </section>
            ) : null}

            {(selectedTask.orderId || selectedTask.inquiryId || selectedTask.type === 'email.send' || selectedTask.type === 'order.reminder' || (selectedTask.type === 'inquiry.supplier_mail_headers' && !selectedTask.inquiryId)) && (
              <section className="space-y-2.5 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>原业务入口</h3>
                <div className="flex flex-wrap items-center gap-2">
                  {(selectedTask.type === 'email.send' || selectedTask.type === 'order.reminder') && (
                    <a
                      href={`/admin/mail-logs?taskId=${encodeURIComponent(selectedTask.id)}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      查看邮件发送记录
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {selectedTask.orderId && (
                    <a
                      href={`/admin/purchases?orderId=${encodeURIComponent(selectedTask.orderId)}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      查看本单采购准备
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {selectedTask.inquiryId && (
                    <a
                      href={`/admin/inquiries?inquiryId=${encodeURIComponent(selectedTask.inquiryId)}`}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      核对原询价
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                  {selectedTask.type === 'inquiry.supplier_mail_headers' && !selectedTask.inquiryId && (
                    <a
                      href={getCloudMailUrl()}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      到邮箱人工核对
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={confirmAckTask !== null}
        title="确认结束邮件核对？"
        description="确认已处理这条收件待办？此操作仅关闭邮件核对提醒，不会确认供应商回复或生成报价。"
        confirmLabel="结束邮件核对"
        loading={confirmAckTask !== null && retrying === confirmAckTask.id}
        onCancel={() => setConfirmAckTask(null)}
        onConfirm={() => {
          if (!confirmAckTask) return;
          const target = confirmAckTask;
          setConfirmAckTask(null);
          void updateTask(target.id, 'acknowledge_supplier_mail', target.mailReviewVersion ?? undefined);
        }}
      />
    </div>
  );
}
