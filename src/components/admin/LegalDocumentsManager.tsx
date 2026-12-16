'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ExternalLink, FileText, RefreshCw } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminFilterBar,
  AdminPageHeader,
  adminErrorMessage,
  useAdminAccess,
  type AdminFilterGroup,
} from '@/components/admin/workbench';
import { workbenchBadgeText, workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

type AdminLegalDoc = {
  id: string;
  title: string;
  category: string;
  kind: string;
  fileName: string | null;
  sitePath: string | null;
  description: string | null;
  published: boolean;
  requireRegister: boolean;
  requireCheckout: boolean;
  showOnLegalPage: boolean;
  showOnOpenPlatform: boolean;
  sortOrder: number;
};

type LegalPatch = Partial<
  Pick<AdminLegalDoc, 'published' | 'requireRegister' | 'requireCheckout' | 'showOnLegalPage' | 'showOnOpenPlatform'>
>;

type PendingToggleConfirm = {
  doc: AdminLegalDoc;
  patch: LegalPatch;
  title: string;
  description: string;
  tone: 'default' | 'danger';
};

const CATEGORY_LABELS: Record<string, string> = {
  site: '站内政策',
  index: '索引',
  contract: '合同',
  attachment: '附件',
  sop: '内部流程',
};

const CATEGORY_OPTIONS = [
  { value: '', label: '全部类型' },
  { value: 'site', label: '站内政策' },
  { value: 'index', label: '索引' },
  { value: 'contract', label: '合同' },
  { value: 'attachment', label: '附件' },
  { value: 'sop', label: '内部流程' },
];

const PUBLISH_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'published', label: '已发布' },
  { value: 'unpublished', label: '未发布' },
];

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs ${disabled ? 'cursor-not-allowed opacity-60' : ''} ${uiSurfaces.textSecondary}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-[var(--surface-border)] text-brand-600"
      />
      {label}
    </label>
  );
}

export default function LegalDocumentsManager() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canWrite = !accessLoaded || can('content.write');

  const [documents, setDocuments] = useState<AdminLegalDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingIds, setSavingIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [publishFilter, setPublishFilter] = useState('');
  const [confirmToggle, setConfirmToggle] = useState<PendingToggleConfirm | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/legal-documents', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = await res.json().catch(() => null) as { documents?: AdminLegalDoc[]; error?: unknown } | null;
      if (!res.ok) {
        throw new Error(adminErrorMessage(data?.error, { status: res.status, fallback: '文书数据加载失败，请确认数据库迁移已执行。' }));
      }
      setDocuments(data?.documents ?? []);
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError(e instanceof Error ? e.message : '文书数据加载失败，请确认数据库迁移已执行。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void load(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  const applyPatch = async (doc: AdminLegalDoc, patch: LegalPatch) => {
    if (!canWrite) return;
    setSavingIds((prev) => new Set(prev).add(doc.id));
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/legal-documents', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: doc.id, ...patch }),
      });
      const data = await res.json().catch(() => null) as { document?: AdminLegalDoc; error?: unknown } | null;
      if (!res.ok) {
        throw new Error(adminErrorMessage(data?.error, { status: res.status, fallback: '文书保存失败，请确认数据库迁移已执行。' }));
      }
      if (data?.document) {
        setDocuments((prev) => prev.map((item) => (item.id === doc.id ? { ...item, ...data.document } : item)));
      }
      setNotice(`已更新「${doc.title}」的合规发布配置。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '文书保存失败，请确认数据库迁移已执行。');
    } finally {
      setSavingIds((prev) => {
        const next = new Set(prev);
        next.delete(doc.id);
        return next;
      });
    }
  };

  const requestPatch = (doc: AdminLegalDoc, patch: LegalPatch) => {
    if (!canWrite) return;
    if ('published' in patch) {
      const enabling = Boolean(patch.published);
      setConfirmToggle({
        doc,
        patch,
        tone: enabling ? 'default' : 'danger',
        title: enabling ? `确认发布「${doc.title}」？` : `确认下线「${doc.title}」？`,
        description: enabling
          ? '发布后将对已勾选的注册、下单或公开法律页入口立即生效。'
          : '下线后，即使仍勾选注册/下单必同意或法律页展示，前台也不会再展示或校验本文书。',
      });
      return;
    }
    if ('requireRegister' in patch || 'requireCheckout' in patch) {
      const fieldLabel = 'requireRegister' in patch ? '注册必同意' : '下单必同意';
      const enabling = Boolean('requireRegister' in patch ? patch.requireRegister : patch.requireCheckout);
      setConfirmToggle({
        doc,
        patch,
        tone: enabling ? 'default' : 'danger',
        title: `${enabling ? '开启' : '取消'}「${doc.title}」${fieldLabel}？`,
        description: enabling
          ? `开启后用户在${fieldLabel === '注册必同意' ? '注册账号' : '提交订单'}前必须勾选同意本文书。`
          : `取消后用户在${fieldLabel === '注册必同意' ? '注册账号' : '提交订单'}时不再需要勾选同意本文书。`,
      });
      return;
    }
    void applyPatch(doc, patch);
  };

  const filteredDocuments = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter && doc.category !== categoryFilter) return false;
      if (publishFilter === 'published' && !doc.published) return false;
      if (publishFilter === 'unpublished' && doc.published) return false;
      if (!keyword) return true;
      return [doc.title, doc.id, doc.fileName, doc.sitePath, doc.description]
        .some((value) => value?.toLowerCase().includes(keyword));
    });
  }, [documents, query, categoryFilter, publishFilter]);

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'category',
        label: '文书类型',
        value: categoryFilter,
        options: CATEGORY_OPTIONS,
        onChange: setCategoryFilter,
      },
      {
        id: 'publish',
        label: '发布状态',
        value: publishFilter,
        options: PUBLISH_OPTIONS,
        onChange: setPublishFilter,
      },
    ],
    [categoryFilter, publishFilter],
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="文书管理"
        description="配置律师审定商事文书的发布范围与注册/下单必同意要求（PDF 源文件位于 docs/legal/）。"
        secondaryActions={(
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新文书
          </button>
        )}
      />

      {accessLoaded && !canWrite && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          当前账号仅有内容只读权限（缺少内容编辑权限），文书发布与必同意开关处于只读模式。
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
        value={query}
        onSearch={setQuery}
        placeholder="搜索文书标题、编号、文件名或路径"
        groups={filterGroups}
        onReset={() => {
          setQuery('');
          setCategoryFilter('');
          setPublishFilter('');
        }}
      />

      {loading ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
        </div>
      ) : (
        <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label="法律文书列表" tabIndex={0}>
          <table className="min-w-[920px] w-full text-left text-sm tabular-nums">
            <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
              <tr>
                <th className="px-4 py-3 font-medium">文书</th>
                <th className="px-3 py-3 font-medium">类型与源路径</th>
                <th className="px-3 py-3 font-medium">发布</th>
                <th className="px-3 py-3 font-medium">注册必同意</th>
                <th className="px-3 py-3 font-medium">下单必同意</th>
                <th className="px-3 py-3 font-medium">法律页</th>
                <th className="px-3 py-3 font-medium">开放平台</th>
                <th className="px-4 py-3 text-right font-medium">预览</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-border)]">
              {filteredDocuments.length === 0 ? (
                <tr>
                  <td colSpan={8} className={`px-4 py-12 text-center ${uiSurfaces.mutedText}`}>
                    暂无符合条件的法律文书
                  </td>
                </tr>
              ) : (
                filteredDocuments.map((doc) => {
                  const isSaving = savingIds.has(doc.id);
                  const hasInactiveRules =
                    !doc.published &&
                    (doc.requireRegister || doc.requireCheckout || doc.showOnLegalPage || doc.showOnOpenPlatform);
                  return (
                    <tr key={doc.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className={`font-medium ${uiSurfaces.titleText}`}>{doc.title}</p>
                          {hasInactiveRules && (
                            <span className={`inline-flex items-center gap-1 ${uiSurfaces.semantic.badge.warning} ${workbenchBadgeText}`}>
                              <AlertTriangle className="h-3 w-3" />
                              未发布（入口未生效）
                            </span>
                          )}
                        </div>
                        <p className={`mt-0.5 font-mono text-xs ${uiSurfaces.mutedText}`}>{doc.id}</p>
                        {doc.description && (
                          <p className={`mt-1 line-clamp-2 text-xs leading-5 ${uiSurfaces.textSecondary}`}>{doc.description}</p>
                        )}
                      </td>
                      <td className={`px-3 py-3 text-xs whitespace-nowrap ${uiSurfaces.textSecondary}`}>
                        <span>{CATEGORY_LABELS[doc.category] ?? doc.category}</span>
                        <span className={`mt-1 block ${uiSurfaces.mutedText}`}>
                          {doc.kind === 'site' ? doc.sitePath : doc.fileName || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <Toggle
                          checked={doc.published}
                          disabled={!canWrite || isSaving}
                          onChange={(v) => requestPatch(doc, { published: v })}
                          label="已发布"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Toggle
                          checked={doc.requireRegister}
                          disabled={!canWrite || isSaving}
                          onChange={(v) => requestPatch(doc, { requireRegister: v })}
                          label="注册"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Toggle
                          checked={doc.requireCheckout}
                          disabled={!canWrite || isSaving}
                          onChange={(v) => requestPatch(doc, { requireCheckout: v })}
                          label="下单"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Toggle
                          checked={doc.showOnLegalPage}
                          disabled={!canWrite || isSaving}
                          onChange={(v) => requestPatch(doc, { showOnLegalPage: v })}
                          label="展示"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <Toggle
                          checked={doc.showOnOpenPlatform}
                          disabled={!canWrite || isSaving}
                          onChange={(v) => requestPatch(doc, { showOnOpenPlatform: v })}
                          label="展示"
                        />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {doc.kind === 'pdf' ? (
                          <a
                            href={`/api/legal/documents/${encodeURIComponent(doc.id)}/download`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
                          >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                          </a>
                        ) : doc.sitePath ? (
                          <a
                            href={doc.sitePath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium underline ${uiSurfaces.textInteractive} ${workbenchControl}`}
                          >
                            查看页面
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        ) : null}
                        {isSaving && <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>保存中…</p>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      <AdminConfirmDialog
        open={confirmToggle !== null}
        title={confirmToggle?.title ?? '确认调整合规配置？'}
        description={confirmToggle?.description}
        tone={confirmToggle?.tone ?? 'default'}
        confirmLabel="确认更新"
        loading={confirmToggle !== null && savingIds.has(confirmToggle.doc.id)}
        onCancel={() => setConfirmToggle(null)}
        onConfirm={() => {
          if (!confirmToggle) return;
          const next = confirmToggle;
          setConfirmToggle(null);
          void applyPatch(next.doc, next.patch);
        }}
      />
    </div>
  );
}
