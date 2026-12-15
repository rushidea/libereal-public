'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bell, ExternalLink, Eye, Loader2, Megaphone, RefreshCw, Trash2 } from 'lucide-react';
import { InquiryIdText } from '@/components/InquiryIdDisplay';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  adminErrorMessage,
  useAdminAccess,
  type AdminFilterGroup,
} from '@/components/admin/workbench';
import {
  workbenchBadgeText,
  workbenchControl,
  workbenchDanger,
  workbenchPrimaryHover,
} from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

type AdminNotification = {
  id: string;
  email: string;
  role: string;
  type: string;
  title: string;
  content: string;
  linkUrl?: string | null;
  scope: string;
  requiresAck: boolean;
  createdByUserId: string | null;
  deletedAt: string | null;
  createdAt: string;
  isRead: boolean;
};

type ScopeFilter = 'all' | 'broadcast' | 'personal';

const SCOPE_OPTIONS = [
  { value: 'all', label: '全部范围' },
  { value: 'broadcast', label: '公共公告' },
  { value: 'personal', label: '客户私信' },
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

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : SHANGHAI_FORMATTER.format(date);
}

function isSafeDisplayLink(linkUrl: string | null | undefined): linkUrl is string {
  if (!linkUrl) return false;
  if (linkUrl.startsWith('/') && !linkUrl.startsWith('//')) return true;
  return /^https?:\/\//i.test(linkUrl);
}

export default function AdminNotificationsManager() {
  const titleId = useId();
  const contentId = useId();
  const linkId = useId();
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canWrite = !accessLoaded || can('content.write');

  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [includeDeleted, setIncludeDeleted] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [requiresAck, setRequiresAck] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<AdminNotification | null>(null);
  const [inspectItem, setInspectItem] = useState<AdminNotification | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (scopeFilter !== 'all') params.set('scope', scopeFilter);
      if (includeDeleted) params.set('includeDeleted', '1');
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      params.set('take', String(pageSize));
      params.set('skip', String((page - 1) * pageSize));
      const res = await fetch(`/api/admin/notifications?${params.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = await res.json().catch(() => null) as {
        notifications?: AdminNotification[];
        total?: number;
        error?: unknown;
      } | null;
      if (!res.ok) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '消息列表加载失败' }));
        setNotifications([]);
        return;
      }
      setNotifications(data?.notifications ?? []);
      setTotal(data?.total ?? 0);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError('消息列表加载失败，请刷新重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [scopeFilter, includeDeleted, searchQuery, page, pageSize]);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          content: content.trim(),
          linkUrl: linkUrl.trim() || undefined,
          requiresAck,
        }),
      });
      const data = await res.json().catch(() => null) as { error?: unknown } | null;
      if (!res.ok) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '公共通知发布失败' }));
        return;
      }
      setTitle('');
      setContent('');
      setLinkUrl('');
      setRequiresAck(false);
      setNotice('公共通知已发布。');
      if (page !== 1) setPage(1);
      else await load();
    } catch {
      setError('公共通知发布失败，请检查网络或表单内容后重试。');
    } finally {
      setSaving(false);
    }
  }

  async function executeDelete(target: AdminNotification) {
    if (!canWrite) return;
    setDeletingId(target.id);
    setError('');
    setNotice('');
    try {
      const res = await fetch(`/api/admin/notifications/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => null) as { error?: unknown } | null;
      if (!res.ok) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '消息删除失败' }));
        return;
      }
      if (inspectItem?.id === target.id) setInspectItem(null);
      setNotice(`已删除消息「${target.title}」。`);
      await load();
    } catch {
      setError('消息删除失败，请刷新重试。');
    } finally {
      setDeletingId(null);
    }
  }

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'scope',
        label: '消息范围',
        variant: 'pills',
        value: scopeFilter,
        options: SCOPE_OPTIONS,
        onChange: (next) => {
          setScopeFilter((next === 'broadcast' || next === 'personal' ? next : 'all'));
          setPage(1);
        },
      },
    ],
    [scopeFilter],
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="消息管理"
        description="发布公共通知、查看与删除站内消息。强制确认类通知会在客户未确认前遮罩全站。"
        secondaryActions={(
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新消息
          </button>
        )}
      />

      {accessLoaded && !canWrite && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          当前账号仅有内容只读权限（缺少内容编辑权限），不可发布或删除站内消息。
        </div>
      )}

      {error && (
        <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusSuccess}`}>
          {notice}
        </p>
      )}

      <form
        onSubmit={handlePublish}
        className={`space-y-4 rounded-[var(--brand-border-radius-lg)] p-4 sm:p-5 ${uiSurfaces.panel}`}
      >
        <div className="flex items-center gap-2">
          <Megaphone className={`h-5 w-5 ${uiSurfaces.textInteractive}`} />
          <h2 className={`text-lg font-medium ${uiSurfaces.titleText}`}>发布公共通知</h2>
        </div>
        <p className={`text-sm leading-6 ${uiSurfaces.textSecondary}`}>
          公共通知对所有已登录客户可见。勾选强制确认后，客户须在全站弹窗中确认后才能继续操作。
        </p>
        <div>
          <label htmlFor={titleId} className={`mb-1 block text-sm font-medium ${uiSurfaces.titleText}`}>
            标题
          </label>
          <input
            id={titleId}
            className={`${uiSurfaces.input} ${workbenchControl} w-full`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            required
            disabled={!canWrite}
            placeholder="通知标题"
          />
        </div>
        <div>
          <label htmlFor={contentId} className={`mb-1 block text-sm font-medium ${uiSurfaces.titleText}`}>
            正文
          </label>
          <textarea
            id={contentId}
            className={`${uiSurfaces.input} min-h-[120px] w-full py-2.5`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={5000}
            required
            disabled={!canWrite}
            placeholder="通知正文"
          />
        </div>
        <div>
          <label htmlFor={linkId} className={`mb-1 block text-sm font-medium ${uiSurfaces.titleText}`}>
            跳转链接（可选）
          </label>
          <input
            id={linkId}
            className={`${uiSurfaces.input} ${workbenchControl} w-full`}
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            disabled={!canWrite}
            placeholder="/help 或 https://..."
          />
        </div>
        <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm ${uiSurfaces.titleText}`}>
          <input
            type="checkbox"
            checked={requiresAck}
            onChange={(e) => setRequiresAck(e.target.checked)}
            disabled={!canWrite}
            className="h-4 w-4 rounded border-[var(--surface-border)] text-brand-600"
          />
          发布后强制用户查看并确认
        </label>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!canWrite || saving || !title.trim() || !content.trim()}
            className={`px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
          >
            {saving ? '发布中…' : '发布公共通知'}
          </button>
        </div>
      </form>

      <section aria-labelledby="notifications-list-heading" className={`space-y-4 rounded-[var(--brand-border-radius-lg)] p-4 sm:p-5 ${uiSurfaces.panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className={`h-5 w-5 ${uiSurfaces.textInteractive}`} />
            <h2 id="notifications-list-heading" className={`text-lg font-medium ${uiSurfaces.titleText}`}>消息列表</h2>
            <span className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>共 {total.toLocaleString('zh-CN')} 条</span>
          </div>
        </div>

        <AdminFilterBar
          value={searchQuery}
          onSearch={(next) => {
            setSearchQuery(next);
            setPage(1);
          }}
          placeholder="搜索标题、正文、收件邮箱或消息类型"
          groups={filterGroups}
          onReset={() => {
            setSearchQuery('');
            setScopeFilter('all');
            setIncludeDeleted(false);
            setPage(1);
          }}
        >
          <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 px-2 text-sm ${uiSurfaces.textSecondary}`}>
            <input
              type="checkbox"
              checked={includeDeleted}
              onChange={(e) => {
                setIncludeDeleted(e.target.checked);
                setPage(1);
              }}
              className="h-4 w-4 rounded border-[var(--surface-border)] text-brand-600"
            />
            包含已删除
          </label>
        </AdminFilterBar>

        {loading ? (
          <div className={`flex items-center justify-center py-10 ${uiSurfaces.mutedText}`}>
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : notifications.length === 0 ? (
          <p className={`py-8 text-center text-sm ${uiSurfaces.mutedText}`}>暂无符合条件的站内消息</p>
        ) : (
          <ul className="divide-y divide-[var(--surface-border)]">
            {notifications.map((item) => (
              <li key={item.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-sm font-semibold ${uiSurfaces.titleText}`}>{item.title}</span>
                    <span className={`${uiSurfaces.semantic.badge.default} ${workbenchBadgeText}`}>
                      {item.scope === 'broadcast' ? '公共' : '私信'}
                    </span>
                    {item.requiresAck && (
                      <span className={`${uiSurfaces.semantic.badge.warning} ${workbenchBadgeText}`}>
                        需确认
                      </span>
                    )}
                    {item.deletedAt && (
                      <span className={`${uiSurfaces.semantic.badge.error} ${workbenchBadgeText}`}>
                        已删除
                      </span>
                    )}
                  </div>
                  <InquiryIdText text={item.content} className={`line-clamp-2 text-sm leading-6 ${uiSurfaces.textSecondary}`} />
                  <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                    {item.type}
                    {item.scope === 'personal' ? ` · ${item.email}` : ''}
                    {' · '}
                    {formatDateTime(item.createdAt)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setInspectItem(item)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    详情
                  </button>
                  {!item.deletedAt && canWrite && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(item)}
                      disabled={deletingId === item.id}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        <AdminPagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(nextSize, nextPage) => {
            setPageSize(nextSize);
            setPage(nextPage);
          }}
        />
      </section>

      <AdminDrawer
        open={inspectItem !== null}
        onClose={() => setInspectItem(null)}
        title={inspectItem ? inspectItem.title : '消息详情'}
        subtitle={inspectItem ? `${inspectItem.type} · ${formatDateTime(inspectItem.createdAt)}` : undefined}
      >
        {inspectItem && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <span className={`${uiSurfaces.semantic.badge.default} ${workbenchBadgeText}`}>
                {inspectItem.scope === 'broadcast' ? '公共通知' : '个人私信'}
              </span>
              {inspectItem.requiresAck && (
                <span className={`${uiSurfaces.semantic.badge.warning} ${workbenchBadgeText}`}>强制确认</span>
              )}
              {inspectItem.deletedAt && (
                <span className={`${uiSurfaces.semantic.badge.error} ${workbenchBadgeText}`}>
                  已于 {formatDateTime(inspectItem.deletedAt)} 删除
                </span>
              )}
            </div>

            {inspectItem.scope === 'personal' && (
              <div className="rounded-lg bg-[var(--surface-muted)] p-3">
                <p className={`text-xs ${uiSurfaces.mutedText}`}>接收邮箱</p>
                <p className={`mt-0.5 break-all ${uiSurfaces.titleText}`}>{inspectItem.email}</p>
              </div>
            )}

            <div className="rounded-lg bg-[var(--surface-muted)] p-3">
              <p className={`mb-1 text-xs ${uiSurfaces.mutedText}`}>完整正文</p>
              <InquiryIdText text={inspectItem.content} className={`whitespace-pre-wrap leading-6 ${uiSurfaces.text}`} />
            </div>

            {isSafeDisplayLink(inspectItem.linkUrl) && (
              <div>
                <p className={`mb-1 text-xs ${uiSurfaces.mutedText}`}>关联链接</p>
                <a
                  href={inspectItem.linkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 break-all underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
                >
                  {inspectItem.linkUrl}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              </div>
            )}

            {!inspectItem.deletedAt && canWrite && (
              <div className="flex justify-end border-t border-[var(--surface-border)] pt-4">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(inspectItem)}
                  disabled={deletingId === inspectItem.id}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                >
                  <Trash2 className="h-4 w-4" />
                  删除消息
                </button>
              </div>
            )}
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={confirmDelete !== null}
        title="确认删除该站内消息？"
        description={confirmDelete ? `确认删除「${confirmDelete.title}」？删除后客户侧将不再显示，若开启过强制确认也会解除拦截。` : undefined}
        tone="danger"
        confirmLabel="确认删除"
        loading={confirmDelete !== null && deletingId === confirmDelete.id}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => {
          if (!confirmDelete) return;
          const target = confirmDelete;
          setConfirmDelete(null);
          void executeDelete(target);
        }}
      />
    </div>
  );
}
