'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import AiOpsPanel from './AiOpsPanel';
import DeliveryReview, { DeliveryTargets, deliveryOutcomes } from './DeliveryReview';
import {
  AdminConfirmDialog,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  adminErrorMessage,
  useAdminAccess,
  type AdminStatCard,
} from '@/components/admin/workbench';
import { workbenchBadgeText, workbenchControl } from '@/components/admin/workbench/workbench-styles';
import type { BrainReviewTaskView } from '@/lib/harness-tools/brain-review';
import { getCloudMailUrl } from '@/lib/cloud-mail';
import type { DeliveryScope } from '@/lib/task-delivery-review';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Task = {
  id: string;
  type: string;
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
  types: string[];
};

const STATUS_LABELS: Record<string, string> = {
  pending: '待执行',
  awaiting_human: '等待人工处理',
  order_ready: '待接续采购准备',
  delivery_reviewed: '已登记投递核查',
  running: '执行中',
  succeeded: '成功',
  failed: '失败',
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

const TASK_LABELS: Record<string, string> = {
  'order.purchase_prepare': '订单采购准备',
  'inquiry.supplier_written_quote': '供应商书面询价',
  'inquiry.supplier_mail_headers': '邮件待核对',
  'harness.brain.review': '智能体人工复核',
  'points.settle_pending_rebate': '绿色积分待解冻结算',
};

export default function AdminTasksPage() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canManageTasks = !accessLoaded || can('tasks.manage');
  const canWriteInquiries = !accessLoaded || can('inquiries.write');

  const [data, setData] = useState<TaskResponse>({ tasks: [], total: 0, page: 1, pageCount: 1, counts: {}, types: [] });
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retrying, setRetrying] = useState('');
  const [confirmAckTask, setConfirmAckTask] = useState<Task | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
      if (status) params.set('status', status);
      if (type) params.set('type', type);
      const response = await fetch(`/api/admin/tasks?${params}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: unknown } | null;
        throw new Error(adminErrorMessage(body?.error, { status: response.status, fallback: '普通任务读取失败，请刷新或重新登录。' }));
      }
      setData(await response.json());
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '普通任务读取失败，请刷新或重新登录。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [page, pageSize, status, type]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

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
      await load();
    } catch {
      setError(action === 'retry' ? '重新执行失败，请刷新核对任务状态。' : '收件核对未关闭，请刷新或检查操作权限。');
    } finally {
      setRetrying('');
    }
  };

  const statCards: AdminStatCard[] = useMemo(
    () => Object.keys(STATUS_LABELS).map((key) => ({
      id: key,
      label: STATUS_LABELS[key],
      value: data.counts[key] || 0,
      tone: STAT_CARD_TONES[key] ?? 'default',
      active: status === key,
    })),
    [data.counts, status],
  );

  const typeOptions = useMemo(
    () => [
      { value: '', label: '全部任务类型' },
      ...data.types.map((item) => ({ value: item, label: TASK_LABELS[item] || item })),
    ],
    [data.types],
  );

  const visibleTasks = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return data.tasks.filter((task) => {
      if (task.type === 'aiops.run' || task.type.startsWith('aiops.control.')) return false;
      if (!keyword) return true;
      const label = task.brainReview?.headline || TASK_LABELS[task.type] || task.type;
      return [task.id, task.type, label, task.lastError, task.orderId, task.inquiryId]
        .some((field) => field?.toLowerCase().includes(keyword));
    });
  }, [data.tasks, query]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="任务与通知"
        description="上方为 AI 协助任务工作台，下方为邮件、采购与系统后台任务队列（站内公告请前往「消息管理」）。"
        secondaryActions={(
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? '刷新中…' : '刷新任务'}
          </button>
        )}
      />

      {accessLoaded && !canManageTasks && (
        <div role="status" className={`flex items-center gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          <span>当前账号仅有任务只读权限（缺少任务管理权限），重试、投递核查及邮件核对操作已锁定。</span>
        </div>
      )}

      <AiOpsPanel />

      <section aria-labelledby="background-tasks-heading" className="space-y-4">
        <div>
          <h2 id="background-tasks-heading" className={`text-lg font-medium ${uiSurfaces.titleText}`}>系统后台任务</h2>
          <p className={`mt-0.5 text-sm ${uiSurfaces.textSecondary}`}>查看邮件收件、采购准备、积分结算与投递核查任务。</p>
        </div>

        {error && <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>{error}</p>}
        {notice && <p role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusSuccess}`}>{notice}</p>}

        <AdminStatCards
          cards={statCards}
          onSelect={(next) => {
            setStatus(next ?? '');
            setPage(1);
          }}
        />

        <AdminFilterBar
          value={query}
          onSearch={setQuery}
          placeholder="筛选当前页任务编号、类型或报错"
          groups={[{
            id: 'type',
            label: '按任务类型筛选',
            value: type,
            options: typeOptions,
            onChange: (next) => { setType(next); setPage(1); },
          }]}
          onReset={() => { setQuery(''); setStatus(''); setType(''); setPage(1); }}
        />

        <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label="系统任务列表" tabIndex={0}>
          <table className="min-w-[900px] w-full text-left text-sm tabular-nums">
            <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
              <tr>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3">任务类型</th>
                <th className="px-4 py-3">执行时间</th>
                <th className="px-4 py-3">尝试次数</th>
                <th className="px-4 py-3">最近错误</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-border)]">
              {!loading && visibleTasks.length === 0 && (
                <tr>
                  <td colSpan={6} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>暂无符合条件的后台任务</td>
                </tr>
              )}
              {visibleTasks.map((task) => {
                const statusBadgeTone = STATUS_TONES[task.status] ?? 'default';
                const statusLabel = task.type === 'inquiry.supplier_mail_headers' && task.status === 'succeeded'
                  ? '收件待办已关闭'
                  : STATUS_LABELS[task.status] || task.status;
                return (
                  <tr key={task.id} className="align-top">
                    <td className="px-4 py-3">
                      <span className={`${uiSurfaces.semantic.badge[statusBadgeTone]} ${workbenchBadgeText}`}>
                        {statusLabel}
                      </span>
                    </td>
                    <td className={`px-4 py-3 font-medium ${uiSurfaces.titleText}`}>
                      {task.brainReview?.headline || TASK_LABELS[task.type] || task.type}
                      {task.brainReview && (
                        <>
                          <p className={`mt-1 text-xs font-normal ${uiSurfaces.textSecondary}`}>{task.brainReview.reason}</p>
                          {(task.brainReview.facts.length > 0 || task.brainReview.references.length > 0) && (
                            <details className={`mt-2 text-xs font-normal ${uiSurfaces.textSecondary}`}>
                              <summary className="cursor-pointer py-1">查看本次核对范围</summary>
                              <ul className="mt-1 space-y-1">
                                {task.brainReview.facts.map(({ label, value }) => (
                                  <li key={label}>{label} {typeof value === 'boolean' ? (value ? '是' : '否') : value}</li>
                                ))}
                                {task.brainReview.references.map(({ label, id, quantity }, index) => (
                                  <li key={index} className="break-all">{label} {id}{quantity ? `，数量 ${quantity}` : ''}</li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      )}
                      <span className={`mt-1 block break-all font-mono text-xs font-normal ${uiSurfaces.mutedText}`}>
                        {task.mailEmailId ? `邮件 #${task.mailEmailId}` : task.id}
                      </span>
                    </td>
                    <td className={`px-4 py-3 whitespace-nowrap ${uiSurfaces.textSecondary}`}>
                      {new Date(task.runAt).toLocaleString('zh-CN')}
                    </td>
                    <td className={`px-4 py-3 whitespace-nowrap ${uiSurfaces.textSecondary}`}>
                      {task.attempts} / {task.maxAttempts}
                    </td>
                    <td className={`max-w-md px-4 py-3 text-xs leading-5 ${task.mailConflict || task.lastError ? 'text-[var(--brand-color-error-text)]' : uiSurfaces.mutedText}`}>
                      {task.mailConflict ? '同一邮件编号的邮件头不同，须人工核对' : task.lastError || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {task.brainReview && (
                          <div className="w-full text-right">
                            <p className={`mb-1 text-xs ${uiSurfaces.textSecondary}`}>{task.brainReview.nextStep}</p>
                            <a href={task.brainReview.href} className={`inline-flex items-center px-2 py-1 text-sm underline ${uiSurfaces.textInteractive} ${workbenchControl}`}>
                              核对原单据
                            </a>
                          </div>
                        )}
                        {task.orderId && (
                          <a href={`/admin/purchases?orderId=${encodeURIComponent(task.orderId)}`} className={`inline-flex items-center px-2 py-1 text-sm underline ${uiSurfaces.textInteractive} ${workbenchControl}`}>
                            查看本单采购准备
                          </a>
                        )}
                        {task.deliveryOutcome && <p className={`text-xs ${uiSurfaces.textSecondary}`}>{deliveryOutcomes[task.deliveryOutcome]}</p>}
                        {task.deliveryVersion && task.deliveryScope && (
                          <DeliveryReview
                            key={task.deliveryVersion}
                            id={task.id}
                            version={task.deliveryVersion}
                            scope={task.deliveryScope}
                            reload={load}
                          />
                        )}
                        {task.status === 'delivery_reviewed' && task.deliveryScope && <DeliveryTargets scope={task.deliveryScope} />}
                        {task.inquiryId && (
                          <a href={`/admin/inquiries?inquiryId=${encodeURIComponent(task.inquiryId)}`} className={`inline-flex items-center px-2 py-1 text-sm underline ${uiSurfaces.textInteractive} ${workbenchControl}`}>
                            核对原询价
                          </a>
                        )}
                        {task.type === 'inquiry.supplier_mail_headers' && !task.inquiryId && (
                          <a href={getCloudMailUrl()} className={`inline-flex items-center px-2 py-1 text-sm underline ${uiSurfaces.textInteractive} ${workbenchControl}`}>
                            到邮箱人工核对
                          </a>
                        )}
                        {task.type === 'inquiry.supplier_mail_headers' && task.mailReviewVersion && canManageTasks && canWriteInquiries && (
                          <button
                            type="button"
                            disabled={retrying === task.id}
                            className={`inline-flex items-center px-3 py-2 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                            onClick={() => setConfirmAckTask(task)}
                          >
                            结束邮件核对
                          </button>
                        )}
                        {task.canRetry && canManageTasks && (
                          <button
                            type="button"
                            onClick={() => void updateTask(task.id, 'retry')}
                            disabled={retrying === task.id}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium ${uiSurfaces.button} ${workbenchControl}`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            重新执行
                          </button>
                        )}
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
      </section>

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
