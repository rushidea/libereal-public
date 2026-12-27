'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ExternalLink, RefreshCw, Save, X } from 'lucide-react';
import {
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  adminErrorMessage,
  useAdminAccess,
  type AdminFilterGroup,
} from '@/components/admin/workbench';
import { workbenchControl, workbenchPrimaryHover } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface ArticleListItem {
  slug: string;
  title: string;
  date: string;
  publishedDate: string;
  cover: string;
  issue: string;
  wechatUrl: string;
}

const PUBLISH_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'published', label: '已发表' },
  { value: 'unpublished', label: '未发表' },
];

const SHANGHAI_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getShanghaiToday(): string {
  return SHANGHAI_DATE_FORMATTER.format(new Date());
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export default function WechatArticlesAdminPage() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canWrite = !accessLoaded || can('content.write');

  const [articles, setArticles] = useState<ArticleListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatingSlug, setUpdatingSlug] = useState('');
  const [editDate, setEditDate] = useState<Record<string, string>>({});
  const [editPublished, setEditPublished] = useState<Record<string, string>>({});
  const [editUrl, setEditUrl] = useState<Record<string, string>>({});
  const [dirtySlugs, setDirtySlugs] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [publishFilter, setPublishFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const controllerRef = useRef<AbortController | null>(null);

  const fetchArticles = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/wechat-articles', {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = await res.json().catch(() => null) as { articles?: ArticleListItem[]; error?: unknown } | null;
      if (!res.ok) {
        throw new Error(adminErrorMessage(data?.error, { status: res.status, fallback: '文章列表加载失败' }));
      }
      const list: ArticleListItem[] = data?.articles ?? [];
      setArticles(list);
      const dMap: Record<string, string> = {};
      const pMap: Record<string, string> = {};
      const uMap: Record<string, string> = {};
      for (const a of list) {
        dMap[a.slug] = a.date ?? '';
        pMap[a.slug] = a.publishedDate ?? '';
        uMap[a.slug] = a.wechatUrl ?? '';
      }
      setEditDate(dMap);
      setEditPublished(pMap);
      setEditUrl(uMap);
      setDirtySlugs(new Set());
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') return;
      setError(e instanceof Error ? e.message : '文章列表加载失败');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { void fetchArticles(); }, 0);
    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [fetchArticles]);

  function markDirty(slug: string) {
    setDirtySlugs((prev) => new Set(prev).add(slug));
  }

  async function saveArticle(slug: string) {
    if (!canWrite) return;
    setUpdatingSlug(slug);
    setError('');
    setNotice('');
    try {
      const original = articles.find((a) => a.slug === slug);
      if (!original) return;
      const nextDate = editDate[slug] ?? '';
      const nextPublished = editPublished[slug] ?? '';
      const nextUrl = editUrl[slug] ?? '';

      const payload: Record<string, string> = { slug };
      if (nextDate !== original.date) payload.date = nextDate;
      if (nextPublished !== original.publishedDate) payload.publishedDate = nextPublished;
      if (nextUrl !== original.wechatUrl) payload.wechatUrl = nextUrl;

      const res = await fetch('/api/admin/wechat-articles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null) as { error?: unknown } | null;
      if (!res.ok) {
        throw new Error(adminErrorMessage(data?.error, { status: res.status, fallback: '文章保存失败' }));
      }
      setArticles((prev) =>
        prev.map((item) =>
          item.slug === slug
            ? { ...item, date: nextDate, publishedDate: nextPublished, wechatUrl: nextUrl }
            : item,
        ),
      );
      setDirtySlugs((prev) => {
        const next = new Set(prev);
        next.delete(slug);
        return next;
      });
      setNotice(`已保存「${original.title || slug}」的排期与链接设置。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : '文章保存失败');
    } finally {
      setUpdatingSlug('');
    }
  }

  function markToday(slug: string) {
    if (!canWrite) return;
    setEditPublished((prev) => ({ ...prev, [slug]: getShanghaiToday() }));
    markDirty(slug);
  }

  function clearPublished(slug: string) {
    if (!canWrite) return;
    setEditPublished((prev) => ({ ...prev, [slug]: '' }));
    markDirty(slug);
  }

  const filteredArticles = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return articles.filter((article) => {
      if (publishFilter === 'published' && !article.publishedDate) return false;
      if (publishFilter === 'unpublished' && Boolean(article.publishedDate)) return false;
      if (!keyword) return true;
      return [article.title, article.slug, article.issue]
        .some((item) => item?.toLowerCase().includes(keyword));
    });
  }, [articles, query, publishFilter]);

  const pagedArticles = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredArticles.slice(start, start + pageSize);
  }, [filteredArticles, page, pageSize]);

  const filterGroups: AdminFilterGroup[] = useMemo(
    () => [
      {
        id: 'publishFilter',
        label: '发表状态',
        value: publishFilter,
        options: PUBLISH_OPTIONS,
        onChange: (next) => {
          setPublishFilter(next);
          setPage(1);
        },
      },
    ],
    [publishFilter],
  );

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="服务号文章管理"
        description="修改排期日期、发表日期或文章链接后点击保存，/academic-support/articles 页面会在下次构建后同步更新。"
        backLink={{ href: '/admin', label: '返回管理工作台' }}
        secondaryActions={(
          <button
            type="button"
            onClick={() => void fetchArticles()}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新文章
          </button>
        )}
      />

      {accessLoaded && !canWrite && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusInfo}`}>
          当前账号仅有内容只读权限（缺少内容编辑权限），日期与服务号链接处于只读模式。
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
        onSearch={(next) => {
          setQuery(next);
          setPage(1);
        }}
        placeholder="搜索文章标题、期号或 slug"
        groups={filterGroups}
        onReset={() => {
          setQuery('');
          setPublishFilter('');
          setPage(1);
        }}
      />

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className={`rounded-[var(--brand-border-radius-lg)] p-8 text-center ${uiSurfaces.panel}`}>
          <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无符合条件的服务号文章</p>
        </div>
      ) : (
        <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label="服务号文章列表" tabIndex={0}>
          <table className="min-w-[840px] w-full text-left text-sm tabular-nums">
            <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
              <tr>
                <th className="px-4 py-3 font-medium">文章</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">排期日期</th>
                <th className="px-4 py-3 font-medium whitespace-nowrap">发表日期</th>
                <th className="px-4 py-3 font-medium">服务号链接</th>
                <th className="px-4 py-3 text-right font-medium whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--surface-border)]">
              {pagedArticles.map((article) => {
                const isDirty = dirtySlugs.has(article.slug);
                const liveUrl = editUrl[article.slug] ?? '';
                const safeHref = isHttpsUrl(article.wechatUrl) ? article.wechatUrl : null;
                return (
                  <tr key={article.slug} className="align-top">
                    <td className="px-4 py-3">
                      <div className={`font-medium ${uiSurfaces.titleText}`}>{article.title || article.slug}</div>
                      {article.issue && (
                        <div className={`mt-0.5 text-xs ${uiSurfaces.mutedText}`}>{article.issue}</div>
                      )}
                      <div className={`mt-0.5 font-mono text-xs ${uiSurfaces.mutedText}`}>{article.slug}</div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <input
                        type="date"
                        aria-label={`${article.title || article.slug} 排期日期`}
                        value={editDate[article.slug] ?? ''}
                        disabled={!canWrite}
                        onChange={(e) => {
                          setEditDate((prev) => ({ ...prev, [article.slug]: e.target.value }));
                          markDirty(article.slug);
                        }}
                        className={`px-2.5 py-1.5 font-mono text-xs ${uiSurfaces.input} ${workbenchControl}`}
                      />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          aria-label={`${article.title || article.slug} 发表日期`}
                          value={editPublished[article.slug] ?? ''}
                          disabled={!canWrite}
                          onChange={(e) => {
                            setEditPublished((prev) => ({ ...prev, [article.slug]: e.target.value }));
                            markDirty(article.slug);
                          }}
                          className={`px-2.5 py-1.5 font-mono text-xs ${uiSurfaces.input} ${workbenchControl}`}
                        />
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => markToday(article.slug)}
                            title="设为今天"
                            aria-label={`将「${article.title || article.slug}」发表日期设为今天`}
                            className={`inline-flex items-center justify-center px-2.5 ${uiSurfaces.button} ${workbenchControl}`}
                          >
                            <Calendar className="h-4 w-4" />
                          </button>
                        )}
                        {canWrite && editPublished[article.slug] && (
                          <button
                            type="button"
                            onClick={() => clearPublished(article.slug)}
                            title="清除"
                            aria-label={`清除「${article.title || article.slug}」发表日期`}
                            className={`inline-flex items-center justify-center px-2.5 ${uiSurfaces.button} ${workbenchControl}`}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          aria-label={`${article.title || article.slug} 服务号链接`}
                          value={liveUrl}
                          disabled={!canWrite}
                          onChange={(e) => {
                            setEditUrl((prev) => ({ ...prev, [article.slug]: e.target.value }));
                            markDirty(article.slug);
                          }}
                          placeholder="https://mp.weixin.qq.com/..."
                          className={`w-48 px-2.5 py-1.5 text-xs ${uiSurfaces.input} ${workbenchControl}`}
                        />
                        {safeHref && (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`打开「${article.title || article.slug}」链接`}
                            className={`inline-flex items-center justify-center px-2 ${uiSurfaces.textInteractive} ${workbenchControl}`}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void saveArticle(article.slug)}
                        disabled={!canWrite || updatingSlug === article.slug || !isDirty}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} disabled:cursor-not-allowed disabled:opacity-40`}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {updatingSlug === article.slug ? '保存中…' : '保存'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <AdminPagination
        page={page}
        pageSize={pageSize}
        total={filteredArticles.length}
        onPageChange={setPage}
        onPageSizeChange={(nextSize, nextPage) => {
          setPageSize(nextSize);
          setPage(nextPage);
        }}
      />

      <div className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
        <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>使用说明</h3>
        <ol className={`mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-5 ${uiSurfaces.textSecondary}`}>
          <li>排期日期和发表日期均可直接在表格中手动修改，修改后点击「保存」写入 frontmatter。</li>
          <li>发表日期列的日历图标可一键设为上海时区今日日期，清除按钮可清空发表日期。</li>
          <li>服务号链接仅支持以 https:// 开头的完整地址，保存时校验并记录操作审计。</li>
          <li>/academic-support/articles 页面在下次构建后显示更新后的排期与链接。</li>
        </ol>
      </div>
    </div>
  );
}
