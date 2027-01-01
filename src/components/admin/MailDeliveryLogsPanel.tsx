'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, ExternalLink, Mail, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  adminErrorMessage,
  useAdminAccess,
  type AdminFilterGroup,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchBadgeText,
  workbenchControl,
} from '@/components/admin/workbench/workbench-styles';
import { MAIL_WEBHOOK_BADGE_TONES, MAIL_WEBHOOK_LABELS } from '@/lib/mail-delivery-ui';
import { uiSurfaces } from '@/lib/ui-surfaces';

type MailLogRow = {
  id: string;
  eventType: string;
  eventLabel: string;
  channel: string;
  triggerMode: string;
  provider: string;
  status: string;
  deliveryState: string | null;
  fromAddress: string | null;
  recipients: string[];
  replyTo: string | null;
  subject: string;
  bodyPreview: string | null;
  isSensitive: boolean;
  targetType: string | null;
  targetId: string | null;
  taskId: string | null;
  actorId: string | null;
  actorEmail: string | null;
  idempotencyKey: string | null;
  providerMessageId: string | null;
  httpStatus: number | null;
  latencyMs: number | null;
  errorMessage: string | null;
  metadata: Record<string, unknown> | null;
  webhookStatus: string | null;
  webhookUpdatedAt: string | null;
  webhookEventId: string | null;
  webhookDetail: string | null;
  createdAt: string;
};

type MailLogsResponse = {
  logs: MailLogRow[];
  total: number;
  page: number;
  limit: number;
  pageCount: number;
  counts: Record<string, number>;
  webhookCounts: Record<string, number>;
  webhookConfigured: boolean;
  eventTypes: Array<{ value: string; label: string }>;
};

export type MailDeliveryLogsPanelProps = {
  embedded?: boolean;
  initialQuery?: string;
  initialTaskId?: string;
  initialTargetType?: string;
  initialTargetId?: string;
  onOpenBusinessLetter?: (letterIdOrQuery: string) => void;
};

const STATUS_LABELS: Record<string, string> = {
  all: '全部记录',
  accepted: '已受理',
  failed: '发送失败',
  skipped: '已跳过',
  unknown: '状态未知',
};

const STATUS_BADGE_TONES: Record<string, keyof typeof uiSurfaces.semantic.badge> = {
  accepted: 'success',
  failed: 'error',
  skipped: 'warning',
  unknown: 'info',
};

const STAT_TONES: Record<string, AdminStatCard['tone']> = {
  accepted: 'success',
  failed: 'error',
  skipped: 'warning',
  unknown: 'info',
};

const TRIGGER_LABELS: Record<string, string> = {
  sync: '同步调用',
  background_async: '后台异步',
  worker_task: '任务队列',
};

const PROVIDER_OPTIONS = [
  { value: '', label: '全部通道' },
  { value: 'resend', label: 'Resend' },
  { value: 'console', label: '控制台模拟 (console)' },
  { value: 'http', label: 'HTTP 网关' },
  { value: 'disabled', label: '已禁用 (disabled)' },
  { value: 'smtp', label: 'SMTP（预留）' },
  { value: 'directmail', label: 'DirectMail（预留）' },
];

const WEBHOOK_OPTIONS = [
  { value: '', label: '全部送达回执' },
  { value: 'pending', label: '待回执 (Resend 已受理)' },
  { value: 'delivered', label: '已送达' },
  { value: 'delivery_delayed', label: '投递延迟' },
  { value: 'bounced', label: '退信' },
  { value: 'complained', label: '垃圾投诉' },
  { value: 'failed', label: '上游投递失败' },
  { value: 'sent', label: '已投递至上游' },
  { value: 'opened', label: '已打开' },
  { value: 'clicked', label: '已点击' },
];

const DAYS_OPTIONS = [
  { value: '1', label: '近 24 小时' },
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: 'all', label: '全部时间' },
];

const SHANGHAI_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? value : SHANGHAI_FORMATTER.format(dt);
}

function buildTargetLink(row: MailLogRow): { href: string; label: string } | null {
  if (!row.targetType || !row.targetId) return null;
  const encoded = encodeURIComponent(row.targetId);
  switch (row.targetType) {
    case 'Order':
      return { href: `/admin/orders?q=${encoded}`, label: `订单 ${row.targetId}` };
    case 'Inquiry':
      return { href: `/admin/inquiries?inquiryId=${encoded}`, label: `询价 ${row.targetId}` };
    case 'Quote': {
      const inquiryId = typeof row.metadata?.inquiryId === 'string' ? row.metadata.inquiryId : '';
      return {
        href: inquiryId ? `/admin/inquiries?inquiryId=${encodeURIComponent(inquiryId)}` : '/admin/inquiries',
        label: `报价 ${row.targetId}`,
      };
    }
    case 'Organization':
    case 'OrganizationApprovalRequest':
      return { href: '/admin/organizations', label: `组织 ${row.targetId}` };
    case 'BusinessLetterDraft':
      return { href: `/admin/business-letters?tab=records&q=${encoded}`, label: `信函 ${row.targetId}` };
    case 'AccountReceivable': {
      const orderId = typeof row.metadata?.orderId === 'string' ? row.metadata.orderId : '';
      return {
        href: orderId ? `/admin/orders?q=${encodeURIComponent(orderId)}` : '/admin/finance',
        label: orderId ? `订单 ${orderId}` : `应收 ${row.targetId}`,
      };
    }
    case 'User':
      return { href: `/admin/users?q=${encoded}`, label: `用户 ${row.targetId}` };
    default:
      return null;
  }
}

export default function MailDeliveryLogsPanel({
  embedded = false,
  initialQuery = '',
  initialTaskId = '',
  initialTargetType = '',
  initialTargetId = '',
  onOpenBusinessLetter,
}: MailDeliveryLogsPanelProps) {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canReadAudit = !accessLoaded || can('audit.read');

  const [data, setData] = useState<MailLogsResponse>({
    logs: [],
    total: 0,
    page: 1,
    limit: 30,
    pageCount: 1,
    counts: {},
    webhookCounts: {},
    webhookConfigured: false,
    eventTypes: [],
  });
  const [query, setQuery] = useState(initialQuery || initialTaskId || initialTargetId);
  const [taskIdFilter, setTaskIdFilter] = useState(initialTaskId);
  const [targetTypeFilter, setTargetTypeFilter] = useState(initialTargetType);
  const [targetIdFilter, setTargetIdFilter] = useState(initialTargetId);
  const [eventType, setEventType] = useState('');
  const [status, setStatus] = useState('');
  const [webhookStatus, setWebhookStatus] = useState('');
  const [provider, setProvider] = useState('');
  const [days, setDays] = useState(initialTaskId || initialTargetId ? 'all' : '30');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<MailLogRow | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    if (accessLoaded && !canReadAudit) {
      setLoading(false);
      return;
    }
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(pageSize));
      params.set('days', days);
      if (query.trim()) params.set('q', query.trim());
      if (eventType) params.set('eventType', eventType);
      if (status) params.set('status', status);
      if (webhookStatus) params.set('webhookStatus', webhookStatus);
      if (provider) params.set('provider', provider);
      if (taskIdFilter) params.set('taskId', taskIdFilter);
      if (targetTypeFilter) params.set('targetType', targetTypeFilter);
      if (targetIdFilter) params.set('targetId', targetIdFilter);

      const response = await fetch(`/api/admin/mail-logs?${params.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const body = await response.json().catch(() => null) as (MailLogsResponse & { error?: unknown }) | null;
      if (!response.ok) {
        throw new Error(adminErrorMessage(body?.error, {
          status: response.status,
          fallback: '邮件日志读取失败，请刷新重试。',
        }));
      }
      if (body) setData(body);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '邮件日志读取失败，请刷新重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [accessLoaded, canReadAudit, page, pageSize, days, query, eventType, status, webhookStatus, provider, taskIdFilter, targetTypeFilter, targetIdFilter]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  const statCards: AdminStatCard[] = useMemo(() => {
    const keys = ['all', 'accepted', 'failed', 'skipped', 'unknown'] as const;
    return keys.map((key) => ({
      id: key === 'all' ? '' : key,
      label: STATUS_LABELS[key],
      value: data.counts[key] ?? 0,
      tone: STAT_TONES[key] ?? 'default',
      active: key === 'all' ? status === '' : status === key,
    }));
  }, [data.counts, status]);

  const eventOptions = useMemo(
    () => [
      { value: '', label: '全部触发事件' },
      ...data.eventTypes,
    ],
    [data.eventTypes],
  );

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'eventType',
        label: '触发事件',
        value: eventType,
        options: eventOptions,
        onChange: (next) => { setEventType(next); setPage(1); },
      },
      {
        id: 'webhookStatus',
        label: '送达回执',
        value: webhookStatus,
        options: WEBHOOK_OPTIONS,
        onChange: (next) => { setWebhookStatus(next); setPage(1); },
      },
      {
        id: 'provider',
        label: '发信通道',
        value: provider,
        options: PROVIDER_OPTIONS,
        onChange: (next) => { setProvider(next); setPage(1); },
      },
      {
        id: 'days',
        label: '时间范围',
        value: days,
        options: DAYS_OPTIONS,
        onChange: (next) => { setDays(next || '30'); setPage(1); },
      },
    ],
    [eventType, eventOptions, webhookStatus, provider, days],
  );

  const handleReset = () => {
    setQuery('');
    setTaskIdFilter('');
    setTargetTypeFilter('');
    setTargetIdFilter('');
    setEventType('');
    setStatus('');
    setWebhookStatus('');
    setProvider('');
    setDays('30');
    setPage(1);
    setResetKey((v) => v + 1);
  };

  const copyMessageId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
  };

  const refreshButton = (
    <button
      type="button"
      onClick={() => void load()}
      disabled={loading}
      className={`inline-flex min-h-[44px] items-center gap-2 px-3.5 py-2 text-sm sm:min-h-[36px] ${uiSurfaces.button} ${workbenchControl}`}
    >
      <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
      {loading ? '刷新中…' : '刷新记录'}
    </button>
  );

  if (accessLoaded && !canReadAudit) {
    return (
      <div className="space-y-5">
        {!embedded && (
          <AdminPageHeader
            title="邮件追溯"
            description="查看系统事件触发的每一封外发邮件、服务商受理回执与最终送达状态。"
          />
        )}
        <div role="alert" className={`flex items-center gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusWarning}`}>
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>当前账号缺少审计查看权限（audit.read），无法查阅系统邮件发送日志。</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {!embedded && (
        <AdminPageHeader
          title="邮件追溯"
          description="统一排查全站事件触发的外发邮件：发没发、发给谁、跳过或失败原因、Resend 回执编号与送达回执。"
          secondaryActions={refreshButton}
        />
      )}

      {!loading && !error && !data.webhookConfigured && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-xs leading-6 ${uiSurfaces.statusInfo}`}>
          送达回执同步（Resend Webhook）尚未配置密钥 `RESEND_WEBHOOK_SECRET`。当前仅记录发信受理结果；在部署环境配置密钥并将 Resend Webhook 指向 `/api/webhooks/resend` 后，可自动回写已送达、退信与投诉状态。
        </div>
      )}

      {(taskIdFilter || targetIdFilter) && (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius-lg)] px-4 py-2.5 text-xs ${uiSurfaces.panel}`}>
          <span className={uiSurfaces.textSecondary}>
            当前已按关联编号精准筛选：
            {taskIdFilter && <span className="ml-1.5 font-mono text-[var(--brand-color-text)]">任务 {taskIdFilter}</span>}
            {targetIdFilter && <span className="ml-1.5 font-mono text-[var(--brand-color-text)]">{targetTypeFilter || '单据'} {targetIdFilter}</span>}
          </span>
          <button
            type="button"
            onClick={handleReset}
            className={`min-h-[44px] px-2.5 text-xs underline sm:min-h-[32px] ${uiSurfaces.textInteractive}`}
          >
            清除筛选
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>
          {error}
        </p>
      )}

      <AdminStatCards
        cards={statCards}
        onSelect={(next) => {
          setStatus(next ?? '');
          setPage(1);
        }}
      />

      <AdminFilterBar
        value={query}
        resetKey={resetKey}
        onSearch={(next) => {
          setQuery(next);
          setTaskIdFilter('');
          setTargetTypeFilter('');
          setTargetIdFilter('');
          setPage(1);
        }}
        placeholder="搜索收件人邮箱、主题、单据号、任务号或 Resend 回执号"
        groups={filterGroups}
        onReset={handleReset}
      >
        {embedded ? refreshButton : null}
      </AdminFilterBar>

      <div
        className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}
        role="region"
        aria-label="系统邮件发送记录列表"
        tabIndex={0}
      >
        <table className="min-w-[1000px] w-full text-left text-sm tabular-nums">
          <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
            <tr>
              <th className="px-4 py-3">发送时间</th>
              <th className="px-4 py-3">发信 / 送达</th>
              <th className="px-4 py-3">触发事件</th>
              <th className="px-4 py-3">收件人</th>
              <th className="px-4 py-3">主题与摘要</th>
              <th className="px-4 py-3">关联单据</th>
              <th className="px-4 py-3">通道与耗时</th>
              <th className="px-4 py-3 text-right">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--surface-border)]">
            {!loading && data.logs.length === 0 && (
              <tr>
                <td colSpan={8} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>
                  <div className="flex flex-col items-center gap-2">
                    <Mail className="h-7 w-7 opacity-60" aria-hidden="true" />
                    <span>当前筛选条件下暂无邮件发送记录</span>
                  </div>
                </td>
              </tr>
            )}
            {data.logs.map((row) => {
              const targetLink = buildTargetLink(row);
              const sendTone = STATUS_BADGE_TONES[row.status] ?? 'default';
              const webhookTone = row.webhookStatus ? (MAIL_WEBHOOK_BADGE_TONES[row.webhookStatus] ?? 'default') : null;
              return (
                <tr key={row.id} className="align-top">
                  <td className={`whitespace-nowrap px-4 py-3 text-xs ${uiSurfaces.textSecondary}`}>
                    {formatDateTime(row.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1">
                      <span className={`${uiSurfaces.semantic.badge[sendTone]} ${workbenchBadgeText}`}>
                        {STATUS_LABELS[row.status] || row.status}
                      </span>
                      {row.webhookStatus && webhookTone && (
                        <span className={`${uiSurfaces.semantic.badge[webhookTone]} ${workbenchBadgeText}`}>
                          {MAIL_WEBHOOK_LABELS[row.webhookStatus] || row.webhookStatus}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>{row.eventLabel}</p>
                    <p className={`mt-0.5 text-[11px] ${uiSurfaces.mutedText}`}>
                      {TRIGGER_LABELS[row.triggerMode] || row.triggerMode}
                    </p>
                  </td>
                  <td className="max-w-[200px] px-4 py-3 text-xs">
                    {row.recipients.length > 0 ? (
                      <div className="space-y-0.5 break-all">
                        {row.recipients.slice(0, 2).map((addr) => (
                          <p key={addr} className={uiSurfaces.text}>{addr}</p>
                        ))}
                        {row.recipients.length > 2 && (
                          <p className={uiSurfaces.mutedText}>+{row.recipients.length - 2} 个收件人</p>
                        )}
                      </div>
                    ) : (
                      <span className={uiSurfaces.mutedText}>无收件人</span>
                    )}
                  </td>
                  <td className="max-w-[280px] px-4 py-3">
                    <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>{row.subject}</p>
                    {row.errorMessage ? (
                      <p className="mt-1 line-clamp-2 text-[11px] text-[var(--brand-color-error-text)]">
                        {row.errorMessage}
                      </p>
                    ) : row.webhookDetail ? (
                      <p className="mt-1 line-clamp-2 text-[11px] text-[var(--brand-color-error-text)]">
                        {row.webhookDetail}
                      </p>
                    ) : row.bodyPreview ? (
                      <p className={`mt-1 line-clamp-2 text-[11px] ${uiSurfaces.mutedText}`}>
                        {row.bodyPreview}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div className="flex flex-col items-start gap-1">
                      {row.targetType === 'BusinessLetterDraft' && row.targetId && onOpenBusinessLetter ? (
                        <button
                          type="button"
                          onClick={() => onOpenBusinessLetter(row.targetId!)}
                          className={`inline-flex items-center gap-1 break-all font-mono underline ${uiSurfaces.textInteractive}`}
                        >
                          信函 {row.targetId}
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </button>
                      ) : targetLink ? (
                        <Link
                          href={targetLink.href}
                          className={`inline-flex items-center gap-1 break-all font-mono underline ${uiSurfaces.textInteractive}`}
                        >
                          {targetLink.label}
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </Link>
                      ) : row.targetId ? (
                        <span className={`break-all font-mono ${uiSurfaces.textSecondary}`}>
                          {row.targetType ? `${row.targetType} ` : ''}{row.targetId}
                        </span>
                      ) : (
                        <span className={uiSurfaces.mutedText}>—</span>
                      )}
                      {row.taskId && (
                        <Link
                          href={`/admin/tasks?q=${encodeURIComponent(row.taskId)}`}
                          className={`font-mono text-[11px] underline ${uiSurfaces.mutedText}`}
                        >
                          任务 {row.taskId.slice(0, 12)}
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs ${uiSurfaces.textSecondary}`}>
                    <p className="font-mono">{row.provider}</p>
                    <p className={`mt-0.5 text-[11px] ${uiSurfaces.mutedText}`}>
                      {row.httpStatus ? `HTTP ${row.httpStatus}` : '—'}
                      {typeof row.latencyMs === 'number' ? ` · ${row.latencyMs}ms` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => { setCopiedId(false); setSelected(row); }}
                      className={`inline-flex min-h-[44px] items-center px-3 py-1.5 text-xs font-medium sm:min-h-[34px] ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      查看详情
                    </button>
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

      <AdminDrawer
        open={selected !== null}
        width="lg"
        title={selected ? selected.eventLabel : '邮件发送详情'}
        subtitle={selected ? `${formatDateTime(selected.createdAt)} · ${selected.id}` : undefined}
        onClose={() => setSelected(null)}
        footer={selected ? (
          <button
            type="button"
            onClick={() => setSelected(null)}
            className={`min-h-[44px] px-4 py-2 text-sm sm:min-h-[36px] ${uiSurfaces.button} ${workbenchControl}`}
          >
            关闭
          </button>
        ) : undefined}
      >
        {selected && (() => {
          const targetLink = buildTargetLink(selected);
          const sendTone = STATUS_BADGE_TONES[selected.status] ?? 'default';
          const webhookTone = selected.webhookStatus ? (MAIL_WEBHOOK_BADGE_TONES[selected.webhookStatus] ?? 'default') : null;
          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`${uiSurfaces.semantic.badge[sendTone]} ${workbenchBadgeText}`}>
                  发信：{STATUS_LABELS[selected.status] || selected.status}
                </span>
                {selected.webhookStatus && webhookTone && (
                  <span className={`${uiSurfaces.semantic.badge[webhookTone]} ${workbenchBadgeText}`}>
                    送达回执：{MAIL_WEBHOOK_LABELS[selected.webhookStatus] || selected.webhookStatus}
                  </span>
                )}
                {selected.isSensitive && (
                  <span className={`${uiSurfaces.badge} ${workbenchBadgeText}`}>
                    敏感内容已脱敏保护
                  </span>
                )}
              </div>

              <dl className="grid grid-cols-1 gap-3 rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 text-xs tabular-nums sm:grid-cols-2">
                <div>
                  <dt className={uiSurfaces.mutedText}>事件编码</dt>
                  <dd className={`mt-1 break-all font-mono font-medium ${uiSurfaces.titleText}`}>{selected.eventType}</dd>
                </div>
                <div>
                  <dt className={uiSurfaces.mutedText}>触发方式 / 来源</dt>
                  <dd className={`mt-1 font-medium ${uiSurfaces.titleText}`}>
                    {TRIGGER_LABELS[selected.triggerMode] || selected.triggerMode} · {selected.channel === 'business_letter' ? '商务信函' : '系统邮件'}
                  </dd>
                </div>
                <div>
                  <dt className={uiSurfaces.mutedText}>发件人</dt>
                  <dd className={`mt-1 break-all ${uiSurfaces.titleText}`}>{selected.fromAddress || '—'}</dd>
                </div>
                <div>
                  <dt className={uiSurfaces.mutedText}>回复地址 (Reply-To)</dt>
                  <dd className={`mt-1 break-all ${uiSurfaces.titleText}`}>{selected.replyTo || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className={uiSurfaces.mutedText}>收件人</dt>
                  <dd className={`mt-1 break-all ${uiSurfaces.titleText}`}>
                    {selected.recipients.length > 0 ? selected.recipients.join(', ') : '（无收件人）'}
                  </dd>
                </div>
                <div>
                  <dt className={uiSurfaces.mutedText}>发信通道 / HTTP / 耗时</dt>
                  <dd className={`mt-1 font-mono ${uiSurfaces.titleText}`}>
                    {selected.provider}
                    {selected.httpStatus ? ` · HTTP ${selected.httpStatus}` : ''}
                    {typeof selected.latencyMs === 'number' ? ` · ${selected.latencyMs}ms` : ''}
                  </dd>
                </div>
                <div>
                  <dt className={uiSurfaces.mutedText}>投递判定 (deliveryState)</dt>
                  <dd className={`mt-1 font-mono ${uiSurfaces.titleText}`}>{selected.deliveryState || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className={uiSurfaces.mutedText}>服务商回执号 (Resend Message ID)</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <span className={`break-all font-mono ${uiSurfaces.titleText}`}>
                      {selected.providerMessageId || '—'}
                    </span>
                    {selected.providerMessageId && (
                      <button
                        type="button"
                        onClick={() => void copyMessageId(selected.providerMessageId!)}
                        className={`inline-flex min-h-[36px] items-center gap-1 rounded-[var(--brand-border-radius)] border border-[var(--surface-border)] px-2.5 text-[11px] ${uiSurfaces.textInteractive}`}
                      >
                        {copiedId ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                        {copiedId ? '已复制' : '复制'}
                      </button>
                    )}
                  </dd>
                </div>
                {selected.webhookUpdatedAt && (
                  <div className="sm:col-span-2">
                    <dt className={uiSurfaces.mutedText}>最近送达回执时间 / 事件 ID</dt>
                    <dd className={`mt-1 break-all font-mono ${uiSurfaces.titleText}`}>
                      {formatDateTime(selected.webhookUpdatedAt)}
                      {selected.webhookEventId ? ` · ${selected.webhookEventId}` : ''}
                    </dd>
                  </div>
                )}
                {(selected.actorEmail || selected.actorId) && (
                  <div className="sm:col-span-2">
                    <dt className={uiSurfaces.mutedText}>触发操作人</dt>
                    <dd className={`mt-1 break-all ${uiSurfaces.titleText}`}>
                      {selected.actorEmail || selected.actorId}
                    </dd>
                  </div>
                )}
                {selected.idempotencyKey && (
                  <div className="sm:col-span-2">
                    <dt className={uiSurfaces.mutedText}>幂等键</dt>
                    <dd className={`mt-1 break-all font-mono text-[11px] ${uiSurfaces.textSecondary}`}>
                      {selected.idempotencyKey}
                    </dd>
                  </div>
                )}
              </dl>

              {selected.errorMessage && (
                <section className={`rounded-[var(--brand-border-radius)] px-4 py-3 text-xs leading-6 ${uiSurfaces.statusError}`}>
                  <p className="font-medium">跳过 / 失败原因</p>
                  <p className="mt-1 break-all">{selected.errorMessage}</p>
                </section>
              )}

              {selected.webhookDetail && (
                <section className={`rounded-[var(--brand-border-radius)] px-4 py-3 text-xs leading-6 ${
                  selected.webhookStatus === 'clicked' ? uiSurfaces.statusInfo : uiSurfaces.statusError
                }`}>
                  <p className="font-medium">送达回执详情</p>
                  <p className="mt-1 break-all">{selected.webhookDetail}</p>
                </section>
              )}

              <section className="space-y-2 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4 text-xs">
                <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>主题与内容摘要</h3>
                <p className={`font-medium ${uiSurfaces.titleText}`}>{selected.subject}</p>
                <p className={`leading-6 ${uiSurfaces.textSecondary}`}>
                  {selected.bodyPreview || '无正文摘要'}
                </p>
              </section>

              {(targetLink || selected.taskId) && (
                <section className="space-y-2 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4 text-xs">
                  <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>关联记录</h3>
                  <div className="flex flex-wrap items-center gap-2">
                    {selected.targetType === 'BusinessLetterDraft' && selected.targetId && onOpenBusinessLetter ? (
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = selected.targetId!;
                          setSelected(null);
                          onOpenBusinessLetter(targetId);
                        }}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 text-xs font-medium sm:min-h-[34px] ${uiSurfaces.button} ${workbenchControl}`}
                      >
                        信函 {selected.targetId}
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : targetLink && (
                      <Link
                        href={targetLink.href}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 text-xs font-medium sm:min-h-[34px] ${uiSurfaces.button} ${workbenchControl}`}
                      >
                        {targetLink.label}
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                    {selected.taskId && (
                      <Link
                        href={`/admin/tasks?q=${encodeURIComponent(selected.taskId)}`}
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 text-xs font-medium sm:min-h-[34px] ${uiSurfaces.button} ${workbenchControl}`}
                      >
                        查看队列任务
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </section>
              )}

              {selected.metadata && Object.keys(selected.metadata).length > 0 && (
                <section className="space-y-2 rounded-[var(--brand-border-radius-lg)] border border-[var(--surface-border)] p-4 text-xs">
                  <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>扩展上下文</h3>
                  <pre className={`overflow-x-auto rounded-[var(--brand-border-radius)] bg-[var(--surface-muted)] p-3 font-mono text-[11px] leading-5 ${uiSurfaces.textSecondary}`}>
                    {JSON.stringify(selected.metadata, null, 2)}
                  </pre>
                </section>
              )}
            </div>
          );
        })()}
      </AdminDrawer>
    </div>
  );
}
