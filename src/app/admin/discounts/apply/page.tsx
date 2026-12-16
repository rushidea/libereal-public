'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Loader2, Search } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminPageHeader,
  AdminPagination,
  AdminStatCards,
  AdminStickyBatchBar,
  adminErrorMessage,
  useAdminMfaAction,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import {
  formatFoldLabel,
  stepUpHeaders,
  usePricingPermissions,
} from '@/components/admin/discounts/usePricingPermissions';
import {
  detectDiscountConflicts,
  type DiscountConflictInfo,
  type DiscountConflictUser,
  type DiscountTemplateForConflict,
} from '@/lib/discountConflicts';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface FilteredUser {
  id: string;
  name: string | null;
  email: string;
  role: string;
  institution: string | null;
  department: string | null;
  institutionName?: string | null;
  institutionUnit?: string | null;
  institutionFacility?: string | null;
  school?: string | null;
  college?: string | null;
  major?: string | null;
  building?: string | null;
  piLab?: string | null;
  affiliatedLab?: string | null;
  tier: string;
  points: number;
  discountRate: number | null;
  brandDiscounts: string | null;
  sourceTemplateId: string | null;
}

interface DiscountTemplate {
  id: string;
  name: string;
  discountRate: number | string;
  brandDiscounts: string;
  description: string | null;
}

interface FilterForm {
  tiers: string[];
  institution: string;
  department: string;
  pointsMin: string;
  pointsMax: string;
}

interface FilterResponse {
  total: number;
  users: FilteredUser[];
  facets: {
    institutions: string[];
    departments: string[];
    tiers?: string[];
  };
}

const DEFAULT_FORM: FilterForm = {
  tiers: [],
  institution: '',
  department: '',
  pointsMin: '',
  pointsMax: '',
};

const DEFAULT_PAGE_SIZE = 50;

function brandCount(json: string | null): number {
  if (!json) return 0;
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? Object.keys(parsed).length
      : 0;
  } catch {
    return 0;
  }
}

export default function AdminDiscountsApplyPage() {
  const formId = useId();
  const { canWrite } = usePricingPermissions();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const [form, setForm] = useState<FilterForm>(DEFAULT_FORM);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [results, setResults] = useState<FilterResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [selectedMap, setSelectedMap] = useState<Map<string, FilteredUser>>(() => new Map());
  const [viewMode, setViewMode] = useState<'all' | 'selected'>('all');

  const [templates, setTemplates] = useState<DiscountTemplate[]>([]);
  const [templatesError, setTemplatesError] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [confirm, setConfirm] = useState<{
    template: DiscountTemplate;
    conflicts: DiscountConflictInfo;
    pickedUsers: FilteredUser[];
  } | null>(null);
  const [applying, setApplying] = useState(false);
  const [appliedMsg, setAppliedMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [authenticatorHref, setAuthenticatorHref] = useState<string | null>(null);

  const searchControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/discount-templates', { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setTemplatesError(adminErrorMessage(data?.error, { status: res.status, fallback: '折扣模板读取失败' }));
          return;
        }
        const arr: DiscountTemplate[] = Array.isArray(data) ? data : [];
        setTemplates(arr);
        setSelectedTemplateId((prev) => prev || arr[0]?.id || '');
      })
      .catch(() => {
        if (!controller.signal.aborted) setTemplatesError('折扣模板读取失败，请刷新重试');
      });
    return () => controller.abort();
  }, []);

  const fetchUsers = useCallback(async (targetPage: number, targetPageSize: number, targetForm: FilterForm) => {
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    setLoading(true);
    setSearchError('');

    const sp = new URLSearchParams();
    sp.set('customersOnly', '1');
    if (targetForm.tiers.length > 0) sp.set('tiers', targetForm.tiers.join(','));
    if (targetForm.institution.trim()) sp.set('institution', targetForm.institution.trim());
    if (targetForm.department.trim()) sp.set('department', targetForm.department.trim());
    if (targetForm.pointsMin) sp.set('pointsMin', targetForm.pointsMin);
    if (targetForm.pointsMax) sp.set('pointsMax', targetForm.pointsMax);
    sp.set('limit', String(targetPageSize));
    sp.set('offset', String((targetPage - 1) * targetPageSize));

    try {
      const res = await fetch(`/api/admin/users/filter?${sp.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      const data = await res.json().catch(() => null) as (FilterResponse & { error?: unknown }) | null;
      if (controller.signal.aborted) return;
      if (!res.ok || !data) {
        setSearchError(adminErrorMessage(data?.error, { status: res.status, fallback: '客户筛选失败' }));
        return;
      }
      setResults(data);
      // Keep any selected users on the visible page synced with freshest server fields
      setSelectedMap((prev) => {
        if (prev.size === 0) return prev;
        let changed = false;
        const next = new Map(prev);
        for (const u of data.users) {
          if (next.has(u.id)) {
            next.set(u.id, u);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    } catch {
      if (!controller.signal.aborted) {
        setSearchError('客户筛选网络失败，请稍后重试');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchUsers(1, DEFAULT_PAGE_SIZE, DEFAULT_FORM);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      searchControllerRef.current?.abort();
    };
  }, [fetchUsers]);

  const templateNameById = useMemo(
    () => new Map(templates.map((t) => [t.id, t.name])),
    [templates],
  );

  const activeTemplates = useMemo(
    () => templates.filter((t) => t.discountRate !== '' || (t.brandDiscounts && t.brandDiscounts !== '')),
    [templates],
  );

  const availableTiers = useMemo(() => {
    const serverTiers = results?.facets?.tiers?.filter(Boolean) ?? [];
    const merged = Array.from(new Set([...serverTiers, ...form.tiers]));
    return merged.length > 0 ? merged : ['standard'];
  }, [results?.facets?.tiers, form.tiers]);

  const displayedUsers = useMemo(() => {
    if (viewMode === 'selected') {
      return Array.from(selectedMap.values());
    }
    return results?.users ?? [];
  }, [viewMode, results?.users, selectedMap]);

  function toggleTier(t: string) {
    setForm((f) => ({
      ...f,
      tiers: f.tiers.includes(t) ? f.tiers.filter((x) => x !== t) : [...f.tiers, t],
    }));
  }

  function toggleSelect(user: FilteredUser) {
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(user.id)) next.delete(user.id);
      else next.set(user.id, user);
      return next;
    });
  }

  function toggleSelectAllPage() {
    if (displayedUsers.length === 0) return;
    const allSelected = displayedUsers.every((u) => selectedMap.has(u.id));
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (allSelected) {
        displayedUsers.forEach((u) => next.delete(u.id));
      } else {
        displayedUsers.forEach((u) => next.set(u.id, u));
      }
      return next;
    });
  }

  function handleSearch() {
    setPage(1);
    setViewMode('all');
    void fetchUsers(1, pageSize, form);
  }

  function handleClear() {
    setForm(DEFAULT_FORM);
    setSelectedMap(new Map());
    setPage(1);
    setViewMode('all');
    void fetchUsers(1, pageSize, DEFAULT_FORM);
  }

  function handleApplyClick() {
    setActionError('');
    setAuthenticatorHref(null);
    if (!canWrite) return;
    if (selectedMap.size === 0) {
      setActionError('请先勾选至少一位客户');
      return;
    }
    if (!selectedTemplateId) {
      setActionError('请先选择要应用的折扣模板');
      return;
    }
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (!tpl) {
      setActionError('所选折扣模板不存在');
      return;
    }
    const pickedUsers = Array.from(selectedMap.values());
    const conflicts = detectDiscountConflicts(
      pickedUsers as DiscountConflictUser[],
      tpl as DiscountTemplateForConflict,
    );
    setConfirm({ template: tpl, conflicts, pickedUsers });
  }

  async function confirmAndApply() {
    if (!confirm || !canWrite || applying || mfaPending) return;
    setApplying(true);
    setActionError('');
    setAppliedMsg('');
    setAuthenticatorHref(null);

    const payload = {
      templateId: confirm.template.id,
      userIds: confirm.pickedUsers.map((u) => u.id),
    };
    const templateName = confirm.template.name;

    try {
      const result = await runWithMfa(async (grantToken) => {
        const res = await fetch('/api/admin/discount-templates/apply', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({
            ...payload,
            ...(grantToken ? { stepUpToken: grantToken } : {}),
          }),
        });
        const data = await res.json().catch(() => ({})) as { error?: unknown; appliedCount?: number };
        return { status: res.status, ok: res.ok, error: data.error, data };
      });

      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setActionError(result.message);
        setAuthenticatorHref(result.href);
        setConfirm(null);
        return;
      }
      const { response } = result;
      if (!response.ok) {
        setActionError(adminErrorMessage(response.error, { status: response.status, fallback: '批量应用折扣失败' }));
        setConfirm(null);
        return;
      }

      const appliedCount = response.data.appliedCount ?? payload.userIds.length;
      setAppliedMsg(`已为 ${appliedCount} 位客户应用模板「${templateName}」`);
      setConfirm(null);
      setSelectedMap(new Map());
      setViewMode('all');
      await fetchUsers(page, pageSize, form);
    } catch {
      setActionError('批量应用时发生网络错误，请稍后重试');
      setConfirm(null);
    } finally {
      setApplying(false);
    }
  }

  const allDisplayedSelected = displayedUsers.length > 0 && displayedUsers.every((u) => selectedMap.has(u.id));
  const statCards: AdminStatCard[] = [
    {
      id: 'all',
      label: '匹配客户总数',
      value: results?.total ?? 0,
      active: viewMode === 'all',
    },
    {
      id: 'selected',
      label: '已选客户（支持跨页）',
      value: selectedMap.size,
      active: viewMode === 'selected',
      tone: selectedMap.size > 0 ? 'info' : 'default',
      description: viewMode === 'selected' ? '当前仅看已选用户，再点返回全部' : '点击可集中核对已勾选客户',
    },
    {
      id: 'templates',
      label: '可用折扣模板',
      value: activeTemplates.length,
      active: false,
      description: templates.length > activeTemplates.length ? `另有 ${templates.length - activeTemplates.length} 个空模板` : undefined,
    },
  ];

  return (
    <>
      {mfaDialog}
      <div className="space-y-5 pb-24">
        <AdminPageHeader
          title="批量应用折扣"
          description="按单位、部门、客户等级和积分筛选客户，跨页勾选后先核对折扣冲突再一键应用模板。"
          backLink={{ href: '/admin/discounts', label: '返回折扣模板' }}
        />

        {!canWrite && (
          <div role="status" className={uiSurfaces.statusWarning}>
            当前账号缺少定价写入权限（pricing.write），仅支持筛选预览客户当前折扣，无法执行批量覆盖。
          </div>
        )}

        <AdminStatCards
          cards={statCards}
          label="批量折扣应用统计"
          onSelect={(next) => {
            if (next === 'selected' && selectedMap.size > 0) setViewMode('selected');
            else setViewMode('all');
          }}
        />

        {appliedMsg && (
          <div role="status" className={`flex items-center gap-2 ${uiSurfaces.statusSuccess}`}>
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{appliedMsg}</span>
          </div>
        )}

        {(templatesError || searchError || actionError) && (
          <div role="alert" className={uiSurfaces.statusError}>
            <span>{actionError || searchError || templatesError}</span>
            {authenticatorHref && (
              <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                前往绑定验证器
              </Link>
            )}
          </div>
        )}

        <section aria-label="客户筛选条件" className={`space-y-4 rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
          <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor={`${formId}-inst`} className={`mb-1 block text-xs font-medium ${uiSurfaces.textSecondary}`}>
                单位（模糊匹配）
              </label>
              <input
                id={`${formId}-inst`}
                type="text"
                value={form.institution}
                onChange={(e) => setForm((f) => ({ ...f, institution: e.target.value }))}
                placeholder="如：清华、北大"
                list="apply-institutions"
                className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
              />
              {results?.facets.institutions && (
                <datalist id="apply-institutions">
                  {results.facets.institutions.slice(0, 50).map((v) => <option key={v} value={v} />)}
                </datalist>
              )}
            </div>

            <div>
              <label htmlFor={`${formId}-dept`} className={`mb-1 block text-xs font-medium ${uiSurfaces.textSecondary}`}>
                部门 / 课题组（模糊匹配）
              </label>
              <input
                id={`${formId}-dept`}
                type="text"
                value={form.department}
                onChange={(e) => setForm((f) => ({ ...f, department: e.target.value }))}
                placeholder="如：化学系、计算所"
                list="apply-departments"
                className={`w-full px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
              />
              {results?.facets.departments && (
                <datalist id="apply-departments">
                  {results.facets.departments.slice(0, 50).map((v) => <option key={v} value={v} />)}
                </datalist>
              )}
            </div>

            <div>
              <label htmlFor={`${formId}-pmin`} className={`mb-1 block text-xs font-medium ${uiSurfaces.textSecondary}`}>
                积分下限
              </label>
              <input
                id={`${formId}-pmin`}
                type="number"
                value={form.pointsMin}
                onChange={(e) => setForm((f) => ({ ...f, pointsMin: e.target.value }))}
                placeholder="0"
                className={`w-full px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
              />
            </div>

            <div>
              <label htmlFor={`${formId}-pmax`} className={`mb-1 block text-xs font-medium ${uiSurfaces.textSecondary}`}>
                积分上限
              </label>
              <input
                id={`${formId}-pmax`}
                type="number"
                value={form.pointsMax}
                onChange={(e) => setForm((f) => ({ ...f, pointsMax: e.target.value }))}
                placeholder="不限"
                className={`w-full px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className={`block text-xs font-medium ${uiSurfaces.textSecondary}`}>
              客户等级（多选，不选默认全部）
            </span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="客户等级筛选">
              {availableTiers.map((t) => {
                const active = form.tiers.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTier(t)}
                    className={`px-3 text-xs ${uiSurfaces.ghostPill} ${workbenchControl} ${active ? workbenchSelected : ''}`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--brand-color-hairline)] pt-3">
            <button
              type="button"
              onClick={handleSearch}
              disabled={loading}
              className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} gap-1.5`}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {loading ? '搜索中…' : '搜索客户'}
            </button>
            <button
              type="button"
              onClick={handleClear}
              disabled={loading}
              className={`${uiSurfaces.buttonGhost} ${workbenchControl}`}
            >
              重置筛选
            </button>
            <div className="ms-auto flex flex-wrap items-center gap-2">
              <label htmlFor={`${formId}-template`} className={`text-sm font-medium ${uiSurfaces.titleText}`}>
                目标模板
              </label>
              <select
                id={`${formId}-template`}
                value={selectedTemplateId}
                onChange={(e) => setSelectedTemplateId(e.target.value)}
                disabled={!canWrite || activeTemplates.length === 0}
                className={`min-w-44 px-3 py-2 ${uiSurfaces.input} ${workbenchControl}`}
              >
                {activeTemplates.length === 0 && <option value="">（无可用模板，请先创建）</option>}
                {activeTemplates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
          {loading ? (
            <div className={`flex items-center justify-center gap-2 py-12 text-sm ${uiSurfaces.textSecondary}`}>
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              正在加载客户列表…
            </div>
          ) : displayedUsers.length === 0 ? (
            <div className={`px-5 py-12 text-center text-sm ${uiSurfaces.textSecondary}`}>
              {viewMode === 'selected' ? '当前没有已选中的客户。' : '当前条件下无匹配客户。'}
            </div>
          ) : (
            <div className="dv-admin-scroll" role="region" aria-label="批量应用客户表格，可横向滚动" tabIndex={0}>
              <table className="w-full min-w-[920px] text-left text-sm tabular-nums">
                <thead className={`bg-[var(--brand-color-bg-subtle)] text-xs ${uiSurfaces.textSecondary}`}>
                  <tr className="border-b border-[var(--brand-color-hairline)]">
                    <th scope="col" className="w-12 px-4 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="全选当前列表客户"
                        checked={allDisplayedSelected}
                        onChange={toggleSelectAllPage}
                        className={`h-5 w-5 rounded border border-[var(--brand-color-border)] ${uiSurfaces.focusRing}`}
                      />
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">客户</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">机构 / 部门</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">等级</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">积分</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">当前折扣 / 来源模板</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedUsers.map((u) => {
                    const checked = selectedMap.has(u.id);
                    const bCount = brandCount(u.brandDiscounts);
                    const fold = formatFoldLabel(u.discountRate);
                    const resolvedTemplateName = u.sourceTemplateId
                      ? templateNameById.get(u.sourceTemplateId) ?? '模板设置'
                      : null;

                    return (
                      <tr
                        key={u.id}
                        className={`border-t border-[var(--brand-color-hairline)] transition-colors ${
                          checked ? 'bg-[var(--surface-active)]' : 'hover:bg-[var(--surface-hover)]'
                        }`}
                      >
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            aria-label={`选择客户 ${u.name || u.email}`}
                            checked={checked}
                            onChange={() => toggleSelect(u)}
                            className={`h-5 w-5 rounded border border-[var(--brand-color-border)] ${uiSurfaces.focusRing}`}
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className={`font-medium ${uiSurfaces.titleText}`}>{u.name || '（未设置姓名）'}</div>
                          <div className={`text-xs ${uiSurfaces.textSecondary}`}>{u.email}</div>
                        </td>
                        <td className={`px-3 py-2.5 text-xs ${uiSurfaces.textSecondary}`}>
                          {[
                            u.institutionName || u.school || u.institution,
                            u.institutionUnit || u.college,
                            u.department || u.major,
                            u.institutionFacility || u.building,
                            u.affiliatedLab || u.piLab,
                          ].filter(Boolean).join(' · ') || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <span className={uiSurfaces.badge}>{u.tier}</span>
                        </td>
                        <td className={`px-3 py-2.5 text-xs tabular-nums ${uiSurfaces.titleText}`}>
                          {u.points.toLocaleString('zh-CN')}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {resolvedTemplateName ? (
                              <span className={uiSurfaces.badgeInfo}>{resolvedTemplateName}</span>
                            ) : (u.discountRate != null || bCount > 0) ? (
                              <span className={uiSurfaces.badgeWarning}>手动设置</span>
                            ) : (
                              <span className={uiSurfaces.textSecondary}>—</span>
                            )}
                            {fold !== '—' && (
                              <span className={`tabular-nums ${uiSurfaces.titleText}`}>{fold}</span>
                            )}
                            {bCount > 0 && (
                              <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>· {bCount} 品牌</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {viewMode === 'all' && results && results.total > 0 && (
          <AdminPagination
            page={page}
            pageSize={pageSize}
            total={results.total}
            pageSizeOptions={[25, 50, 100]}
            disabled={loading}
            onPageChange={(nextPage) => {
              setPage(nextPage);
              void fetchUsers(nextPage, pageSize, form);
            }}
            onPageSizeChange={(nextSize, nextPage) => {
              setPageSize(nextSize);
              setPage(nextPage);
              void fetchUsers(nextPage, nextSize, form);
            }}
          />
        )}
      </div>

      <AdminStickyBatchBar
        selectedCount={selectedMap.size}
        onSelectAll={displayedUsers.length > 0 ? toggleSelectAllPage : undefined}
        allSelected={allDisplayedSelected}
        selectAllLabel={allDisplayedSelected ? '本页已全选' : '全选本页'}
        onClearSelection={() => {
          setSelectedMap(new Map());
          if (viewMode === 'selected') setViewMode('all');
        }}
        actions={[
          {
            id: 'apply-template',
            label: `应用模板到 ${selectedMap.size} 位客户`,
            disabled: !canWrite || !selectedTemplateId || applying || mfaPending,
            permissionHint: !canWrite ? '需要定价写入权限' : !selectedTemplateId ? '请先在上方选择模板' : undefined,
            onClick: handleApplyClick,
          },
        ]}
      />

      <AdminConfirmDialog
        open={Boolean(confirm)}
        title="确认批量应用折扣模板"
        description={confirm && (
          <div className="space-y-2.5 text-sm">
            <p>
              即将为 <strong className="tabular-nums">{confirm.pickedUsers.length}</strong> 位客户应用模板
              <strong>「{confirm.template.name}」</strong>，并覆盖其当前个人统一折扣率与品牌覆盖折扣。
            </p>
            {confirm.conflicts.withPersonalDiscount > 0 && (
              <div className={uiSurfaces.statusWarning}>
                其中 <strong className="tabular-nums">{confirm.conflicts.withPersonalDiscount}</strong> 位客户已设置个人统一折扣率，本次将被覆盖。
              </div>
            )}
            {confirm.conflicts.withBrandDiscounts > 0 && (
              <div className={uiSurfaces.statusWarning}>
                其中 <strong className="tabular-nums">{confirm.conflicts.withBrandDiscounts}</strong> 位客户已设置品牌折扣，本次将被替换。
              </div>
            )}
            {confirm.conflicts.brandConflicts.length > 0 && (
              <div className={uiSurfaces.statusWarning}>
                <div>
                  发现 <strong className="tabular-nums">{confirm.conflicts.brandConflicts.length}</strong> 处品牌折扣数值冲突。
                </div>
                {confirm.conflicts.brandConflicts[0] && (
                  <div className="mt-1 text-xs tabular-nums">
                    示例：{confirm.conflicts.brandConflicts[0].userName} 的「{confirm.conflicts.brandConflicts[0].brand}」当前 {formatFoldLabel(confirm.conflicts.brandConflicts[0].existing)} → 模板 {formatFoldLabel(confirm.conflicts.brandConflicts[0].incoming)}
                  </div>
                )}
              </div>
            )}
            {confirm.conflicts.hasOtherTemplate > 0 && (
              <div className={uiSurfaces.statusInfo}>
                其中 <strong className="tabular-nums">{confirm.conflicts.hasOtherTemplate}</strong> 位客户此前套用了其他模板，来源模板标记将同步更新。
              </div>
            )}
            {confirm.conflicts.withPersonalDiscount === 0
              && confirm.conflicts.withBrandDiscounts === 0
              && confirm.conflicts.brandConflicts.length === 0
              && confirm.conflicts.hasOtherTemplate === 0 && (
              <div className={uiSurfaces.statusSuccess}>
                所选客户当前无冲突折扣设置，可直接应用。
              </div>
            )}
          </div>
        )}
        confirmLabel={applying ? '应用中…' : '确认覆盖应用'}
        loading={applying || mfaPending}
        onCancel={() => { if (!applying && !mfaPending) setConfirm(null); }}
        onConfirm={() => void confirmAndApply()}
      />
    </>
  );
}
