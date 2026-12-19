'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, FileText, RefreshCw, RotateCcw, X } from 'lucide-react';
import type { ProtocolContent, RecipeContent, UserRecipe } from '@/components/community/types';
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

type StatusFilter = 'pending' | 'approved' | 'rejected' | 'draft' | 'all';
type TypeFilter = 'all' | 'protocol' | 'buffer';

type PendingAction = {
  recipe: UserRecipe;
  action: 'approve' | 'reject' | 'revoke';
};

const STATUS_META: Record<string, { label: string; tone: keyof typeof uiSurfaces.semantic.badge }> = {
  draft: { label: '草稿', tone: 'default' },
  pending: { label: '待审核', tone: 'warning' },
  approved: { label: '已批准', tone: 'success' },
  rejected: { label: '已拒绝', tone: 'error' },
};

const STATUS_OPTIONS = [
  { value: 'pending', label: '待审核' },
  { value: 'approved', label: '已批准' },
  { value: 'rejected', label: '已拒绝' },
  { value: 'draft', label: '草稿' },
  { value: 'all', label: '全部' },
];

const TYPE_OPTIONS = [
  { value: 'all', label: '全部类型' },
  { value: 'protocol', label: '实验方案' },
  { value: 'buffer', label: '配方' },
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
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? value : SHANGHAI_FORMATTER.format(dt);
}

export default function AdminCommunityPage() {
  return <CommunityPanel />;
}

function CommunityPanel() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canWrite = !accessLoaded || can('content.write');

  const [recipes, setRecipes] = useState<UserRecipe[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('pending');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedRecipe, setSelectedRecipe] = useState<UserRecipe | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionLoading, setActionLoading] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const fetchRecipes = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        status: filter,
        type: typeFilter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (search.trim()) params.set('q', search.trim());
      const res = await fetch(`/api/admin/community?${params.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = await res.json().catch(() => null) as {
        recipes?: UserRecipe[];
        total?: number;
        error?: unknown;
      } | null;
      if (!res.ok) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '社区内容加载失败' }));
        setRecipes([]);
        return;
      }
      setRecipes(data?.recipes ?? []);
      setTotal(data?.total ?? 0);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError('社区内容加载失败，请刷新重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [filter, typeFilter, page, pageSize, search]);

  useEffect(() => {
    const timer = setTimeout(() => { void fetchRecipes(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [fetchRecipes]);

  const executeAction = async (target: PendingAction, reasonText: string) => {
    if (!canWrite) return;
    setActionLoading(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/community', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipeId: target.recipe.id,
          action: target.action,
          rejectionReason: target.action === 'reject' ? reasonText.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => null) as { error?: unknown } | null;
      if (!res.ok) {
        setError(adminErrorMessage(data?.error, { status: res.status, fallback: '审核操作失败' }));
        return;
      }
      setSelectedRecipe(null);
      const verb = target.action === 'approve' ? '批准并公开' : target.action === 'reject' ? '拒绝' : '撤销公开资格';
      setNotice(`已${verb}「${target.recipe.name}」。`);
      await fetchRecipes();
    } catch {
      setError('审核操作失败，请刷新确认当前状态。');
    } finally {
      setActionLoading(false);
    }
  };

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'status',
        label: '审核状态',
        variant: 'pills',
        value: filter,
        options: STATUS_OPTIONS,
        onChange: (next) => {
          const valid: StatusFilter =
            next === 'approved' || next === 'rejected' || next === 'draft' || next === 'all' ? next : 'pending';
          setFilter(valid);
          setPage(1);
        },
      },
      {
        id: 'type',
        label: '内容类型',
        value: typeFilter,
        options: TYPE_OPTIONS,
        onChange: (next) => {
          setTypeFilter(next === 'protocol' || next === 'buffer' ? next : 'all');
          setPage(1);
        },
      },
    ],
    [filter, typeFilter],
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="社区共创"
        description="审核用户提交的研究方案、实验协议与缓冲液配方，支持详情查看、批准、拒绝原因反馈与撤销收录。"
        secondaryActions={(
          <button
            type="button"
            onClick={() => void fetchRecipes()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新列表
          </button>
        )}
      />

      {accessLoaded && !canWrite && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          当前账号仅有内容只读权限（缺少内容编辑权限），不可批准、拒绝或撤销社区投稿。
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

      <AdminFilterBar
        value={search}
        onSearch={(next) => {
          setSearch(next);
          setPage(1);
        }}
        placeholder="搜索方案名称、描述、作者姓名或邮箱"
        groups={filterGroups}
        onReset={() => {
          setSearch('');
          setFilter('pending');
          setTypeFilter('all');
          setPage(1);
        }}
      />

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
        </div>
      ) : recipes.length === 0 ? (
        <div className={`rounded-[var(--brand-border-radius-lg)] p-12 text-center ${uiSurfaces.panel}`}>
          <FileText className={`mx-auto mb-3 h-10 w-10 ${uiSurfaces.mutedText}`} />
          <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无符合条件的社区共创内容</p>
        </div>
      ) : (
        <div className="space-y-3">
          {recipes.map((recipe) => {
            const statusMeta = STATUS_META[recipe.status] ?? STATUS_META.draft;
            return (
              <div
                key={recipe.id}
                className={`flex flex-col gap-3 rounded-[var(--brand-border-radius-lg)] p-4 sm:flex-row sm:items-center sm:justify-between ${uiSurfaces.panel}`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className={`truncate text-base font-medium ${uiSurfaces.titleText}`}>{recipe.name}</h2>
                    <span className={`${uiSurfaces.semantic.badge[statusMeta.tone]} ${workbenchBadgeText}`}>
                      {statusMeta.label}
                    </span>
                    <span className={`${uiSurfaces.semantic.badge.default} ${workbenchBadgeText}`}>
                      {recipe.type === 'protocol' ? '实验方案' : '配方'}
                    </span>
                  </div>
                  <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                    作者：{recipe.userName || recipe.userEmail || '未知用户'} · 提交于 {formatDateTime(recipe.createdAt)}
                  </p>
                  {recipe.rejectionReason && (
                    <p className="text-xs text-[var(--brand-color-error-text)]">拒绝原因：{recipe.rejectionReason}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedRecipe(recipe)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    查看详情
                  </button>
                  {canWrite && recipe.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPendingAction({ recipe, action: 'approve' })}
                        disabled={actionLoading}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        批准
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingAction({ recipe, action: 'reject' })}
                        disabled={actionLoading}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                      >
                        <X className="h-3.5 w-3.5" />
                        拒绝
                      </button>
                    </>
                  )}
                  {canWrite && recipe.status === 'approved' && (
                    <button
                      type="button"
                      onClick={() => setPendingAction({ recipe, action: 'revoke' })}
                      disabled={actionLoading}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      撤销收录
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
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

      <AdminDrawer
        open={selectedRecipe !== null}
        onClose={() => setSelectedRecipe(null)}
        width="xl"
        title={selectedRecipe ? `内容预览 · ${selectedRecipe.name}` : '内容预览'}
        subtitle={
          selectedRecipe
            ? `${selectedRecipe.type === 'protocol' ? '实验方案' : '配方'} · 作者 ${selectedRecipe.userName || selectedRecipe.userEmail}`
            : undefined
        }
      >
        {selectedRecipe && (
          <div className="space-y-4 text-sm">
            {selectedRecipe.description && (
              <div className="rounded-lg bg-[var(--surface-muted)] p-3">
                <p className={`mb-1 text-xs ${uiSurfaces.mutedText}`}>描述</p>
                <p className={`leading-6 ${uiSurfaces.text}`}>{selectedRecipe.description}</p>
              </div>
            )}

            {selectedRecipe.type === 'protocol' && (
              <>
                {(selectedRecipe.content as ProtocolContent).steps?.length > 0 && (
                  <div>
                    <p className={`mb-1.5 text-xs font-medium ${uiSurfaces.mutedText}`}>实验步骤</p>
                    <ol className={`list-inside list-decimal space-y-1.5 leading-6 ${uiSurfaces.text}`}>
                      {(selectedRecipe.content as ProtocolContent).steps
                        .filter((s: string) => s.trim())
                        .map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                    </ol>
                  </div>
                )}
                {(selectedRecipe.content as ProtocolContent).tips?.length > 0 && (
                  <div>
                    <p className={`mb-1.5 text-xs font-medium ${uiSurfaces.mutedText}`}>注意事项</p>
                    <ul className={`list-inside list-disc space-y-1 leading-6 ${uiSurfaces.text}`}>
                      {(selectedRecipe.content as ProtocolContent).tips
                        .filter((s: string) => s.trim())
                        .map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                    </ul>
                  </div>
                )}
              </>
            )}

            {selectedRecipe.type === 'buffer' && (
              <>
                {(selectedRecipe.content as RecipeContent).components?.length > 0 && (
                  <div>
                    <p className={`mb-1.5 text-xs font-medium ${uiSurfaces.mutedText}`}>配方组分</p>
                    <table className="w-full text-left text-sm tabular-nums">
                      <tbody className="divide-y divide-[var(--surface-border)]">
                        {(selectedRecipe.content as RecipeContent).components
                          .filter((c) => c.name.trim())
                          .map((c, i) => (
                            <tr key={i}>
                              <td className={`py-2 ${uiSurfaces.titleText}`}>{c.name}</td>
                              <td className={`py-2 text-right font-mono text-xs ${uiSurfaces.textSecondary}`}>{c.amount}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {(selectedRecipe.content as RecipeContent).preparation?.length > 0 && (
                  <div>
                    <p className={`mb-1.5 text-xs font-medium ${uiSurfaces.mutedText}`}>配制步骤</p>
                    <ol className={`list-inside list-decimal space-y-1.5 leading-6 ${uiSurfaces.text}`}>
                      {(selectedRecipe.content as RecipeContent).preparation
                        .filter((s: string) => s.trim())
                        .map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                    </ol>
                  </div>
                )}
              </>
            )}

            {canWrite && selectedRecipe.status === 'pending' && (
              <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--surface-border)] pt-4">
                <button
                  type="button"
                  onClick={() => setPendingAction({ recipe: selectedRecipe, action: 'reject' })}
                  disabled={actionLoading}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm ${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`}
                >
                  <X className="h-4 w-4" />
                  拒绝投稿
                </button>
                <button
                  type="button"
                  onClick={() => setPendingAction({ recipe: selectedRecipe, action: 'approve' })}
                  disabled={actionLoading}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
                >
                  <Check className="h-4 w-4" />
                  批准并发布
                </button>
              </div>
            )}

            {canWrite && selectedRecipe.status === 'approved' && (
              <div className="flex justify-end border-t border-[var(--surface-border)] pt-4">
                <button
                  type="button"
                  onClick={() => setPendingAction({ recipe: selectedRecipe, action: 'revoke' })}
                  disabled={actionLoading}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
                >
                  <RotateCcw className="h-4 w-4" />
                  撤销公开收录
                </button>
              </div>
            )}
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.action === 'approve'
            ? `确认批准「${pendingAction.recipe.name}」并公开发布？`
            : pendingAction?.action === 'reject'
              ? `拒绝「${pendingAction.recipe.name}」投稿`
              : pendingAction
                ? `确认撤销「${pendingAction.recipe.name}」的公开收录？`
                : '确认操作？'
        }
        description={
          pendingAction?.action === 'approve'
            ? '批准后该内容将在社区公开展示，并向作者发送站内通过通知。'
            : pendingAction?.action === 'reject'
              ? '请填写拒绝原因，系统会将拒绝原因通知作者并保存审核记录。'
              : '撤销后将退回草稿状态，前台社区不再展示，并通知作者。'
        }
        tone={pendingAction?.action === 'reject' ? 'danger' : 'default'}
        confirmLabel={
          pendingAction?.action === 'approve'
            ? '确认批准'
            : pendingAction?.action === 'reject'
              ? '确认拒绝'
              : '确认撤销'
        }
        loading={actionLoading}
        reason={
          pendingAction?.action === 'reject'
            ? { label: '拒绝原因', placeholder: '请输入具体修改或拒绝说明（最多 500 字）', required: true }
            : undefined
        }
        onCancel={() => setPendingAction(null)}
        onConfirm={(reasonText) => {
          if (!pendingAction) return;
          const target = pendingAction;
          setPendingAction(null);
          void executeAction(target, reasonText);
        }}
      />
    </div>
  );
}
