'use client';

import { useEffect, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import {
  AdminConfirmDialog, AdminFilterBar, AdminPageHeader, AdminStatCards, type AdminStatCard,
} from '@/components/admin/workbench';
import { workbenchControl, workbenchPrimaryHover, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { workbenchErrorBox, workbenchSuccessBox } from '@/components/admin/purchases/PurchaseLineForm';
import { ADMIN_TODO_REFRESH_EVENT } from '@/lib/admin-inquiry-todo';
import { uiSurfaces } from '@/lib/ui-surfaces';

type PendingOrganization = {
  id: string;
  name: string;
  status: 'pending' | 'pending_reapproval' | string;
  createdAt: string;
  owner: { email: string; name: string | null };
  memberCount: number;
  pendingName: string | null;
};

type CreationGrant = {
  userId: string;
  email: string;
  name: string | null;
  grantedAt: string;
  grantedBy: { id: string; email: string; name: string | null } | null;
};

type CreationCandidate = { id: string; email: string; name: string | null };
type OrgStatusFilter = 'all' | 'pending' | 'pending_reapproval';
type PendingConfirmation =
  | { kind: 'review'; organization: PendingOrganization; action: 'approve' | 'reject' }
  | { kind: 'revoke_grant'; grant: CreationGrant }
  | null;

function statusLabel(status: string) {
  return status === 'pending_reapproval' ? '资料待复核' : '待审核';
}

export default function AdminOrganizationsPage() {
  const [organizations, setOrganizations] = useState<PendingOrganization[]>([]);
  const [creationGrants, setCreationGrants] = useState<CreationGrant[]>([]);
  const [creationSearch, setCreationSearch] = useState('');
  const [creationSearchResults, setCreationSearchResults] = useState<CreationCandidate[]>([]);
  const [selectedCreationUserId, setSelectedCreationUserId] = useState('');
  const [canManageCreation, setCanManageCreation] = useState(false);
  const [creationSaving, setCreationSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrgStatusFilter>('all');
  const [showOnlyGrants, setShowOnlyGrants] = useState(false);
  const [confirmation, setConfirmation] = useState<PendingConfirmation>(null);

  const loadOrganizations = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/admin/organizations', { cache: 'no-store' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || '组织审核列表暂时不可用');
      setOrganizations(Array.isArray(data.organizations) ? data.organizations : []);
      setCreationGrants(Array.isArray(data.organizationCreationGrants) ? data.organizationCreationGrants : []);
      setCreationSearchResults(Array.isArray(data.organizationCreationCandidates) ? data.organizationCreationCandidates : []);
      setCanManageCreation(data.canManageOrganizationCreation === true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '组织审核列表暂时不可用');
    } finally {
      setLoading(false);
    }
  };

  const updateCreationAccess = async (userId: string, allowed: boolean, label?: string) => {
    setCreationSaving(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/admin/organizations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, allowed }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || '组织创建权限保存失败');
      await loadOrganizations();
      setSelectedCreationUserId('');
      if (allowed) setCreationSearch('');
      setNotice(allowed ? `已授权账号${label ? `「${label}」` : ''}创建组织。` : `已撤销账号${label ? `「${label}」` : ''}的组织创建授权。`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '组织创建权限保存失败');
    } finally {
      setCreationSaving(false);
      setConfirmation(null);
    }
  };

  useEffect(() => {
    void loadOrganizations();
  }, []);

  useEffect(() => {
    if (!canManageCreation) return;
    const query = creationSearch.trim();
    if (query.length < 2) {
      setCreationSearchResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/admin/organizations?q=${encodeURIComponent(query)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || '用户搜索失败');
        setCreationSearchResults(Array.isArray(data.organizationCreationCandidates) ? data.organizationCreationCandidates : []);
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
        setError(cause instanceof Error ? cause.message : '用户搜索失败');
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [canManageCreation, creationSearch]);

  const review = async (organization: PendingOrganization, action: 'approve' | 'reject') => {
    setProcessingId(organization.id);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/admin/organizations/${organization.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || '组织审核操作失败');
      setOrganizations((current) => current.filter((item) => item.id !== organization.id));
      window.dispatchEvent(new Event(ADMIN_TODO_REFRESH_EVENT));
      const isReapproval = organization.status === 'pending_reapproval';
      setNotice(
        action === 'approve'
          ? (isReapproval ? `已通过「${organization.name}」的名称变更申请。` : `已通过「${organization.name}」的创建申请。`)
          : (isReapproval ? `已拒绝「${organization.name}」的名称变更申请。` : `已拒绝「${organization.name}」的创建申请。`),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '组织审核操作失败');
    } finally {
      setProcessingId(null);
      setConfirmation(null);
    }
  };

  const pendingCount = organizations.filter((item) => item.status !== 'pending_reapproval').length;
  const reapprovalCount = organizations.filter((item) => item.status === 'pending_reapproval').length;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredOrganizations = organizations.filter((item) => {
    if (statusFilter === 'pending' && item.status === 'pending_reapproval') return false;
    if (statusFilter === 'pending_reapproval' && item.status !== 'pending_reapproval') return false;
    if (!normalizedQuery) return true;
    const haystack = [item.name, item.pendingName ?? '', item.owner.name ?? '', item.owner.email].join(' ').toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const statCards: AdminStatCard[] = [
    { id: 'all', label: '待审核总数', value: organizations.length, active: !showOnlyGrants && statusFilter === 'all' },
    { id: 'pending', label: '创建待审', value: pendingCount, active: !showOnlyGrants && statusFilter === 'pending', tone: 'warning' },
    { id: 'pending_reapproval', label: '资料待复核', value: reapprovalCount, active: !showOnlyGrants && statusFilter === 'pending_reapproval', tone: 'info' },
    { id: 'grants', label: '已授权创建账号', value: creationGrants.length, active: showOnlyGrants, tone: 'success' },
  ];

  const availableCandidates = creationSearchResults.filter((candidate) => !creationGrants.some((grant) => grant.userId === candidate.id));
  const selectedCandidate = creationSearchResults.find((candidate) => candidate.id === selectedCreationUserId);

  const confirmBusy = Boolean(processingId) || creationSaving;
  const confirmTitle = confirmation?.kind === 'review'
    ? (confirmation.action === 'approve'
      ? (confirmation.organization.status === 'pending_reapproval' ? '确认通过组织名称变更' : '确认通过组织创建申请')
      : (confirmation.organization.status === 'pending_reapproval' ? '确认拒绝组织名称变更' : '确认拒绝组织创建申请'))
    : confirmation?.kind === 'revoke_grant'
      ? '确认撤销组织创建授权'
      : '';
  const confirmDescription = confirmation?.kind === 'review' ? (
    <div className="space-y-1.5">
      <p>
        目标组织：<strong className={uiSurfaces.titleText}>{confirmation.organization.name}</strong>
        {confirmation.organization.status === 'pending_reapproval' && confirmation.organization.pendingName
          ? `（拟修改为「${confirmation.organization.pendingName}」）`
          : ''}
      </p>
      <p>所有者：{confirmation.organization.owner.name || '未设置'} · {confirmation.organization.owner.email}</p>
      <p>
        {confirmation.action === 'approve'
          ? (confirmation.organization.status === 'pending_reapproval' ? '通过后组织将立即启用新名称并通知所有者。' : '通过后该组织立即可正常使用并通知所有者。')
          : (confirmation.organization.status === 'pending_reapproval' ? '拒绝后组织名称保持不变，并通知所有者。' : '拒绝后申请将被驳回，申请人需删除后重新提交。')}
      </p>
    </div>
  ) : confirmation?.kind === 'revoke_grant' ? (
    <div className="space-y-1.5">
      <p>目标账号：<strong className={uiSurfaces.titleText}>{confirmation.grant.name ? `${confirmation.grant.name} · ` : ''}{confirmation.grant.email}</strong></p>
      <p>撤销后该账号将无法发起新的组织创建申请，不影响已创建组织。</p>
    </div>
  ) : undefined;

  return (
    <div className={`space-y-3 ${uiSurfaces.text}`}>
      <AdminPageHeader
        title="组织审核"
        titleExtra={<span className={`tabular-nums ${uiSurfaces.badge}`}>待审 {organizations.length} 条</span>}
        description="审核组织创建申请与资料变更，并管理指定账号的组织创建授权。"
        secondaryActions={
          <button
            type="button"
            disabled={loading || confirmBusy}
            onClick={() => void loadOrganizations()}
            className={`${uiSurfaces.buttonSecondary} ${workbenchControl}`}
          >
            <RefreshCw size={15} aria-hidden="true" />
            刷新列表
          </button>
        }
      />

      <AdminStatCards
        cards={statCards}
        label="组织审核状态统计"
        onSelect={(selected) => {
          if (selected === 'grants') {
            setShowOnlyGrants(true);
            return;
          }
          setShowOnlyGrants(false);
          setStatusFilter((selected as OrgStatusFilter | null) ?? 'all');
        }}
      />

      <div role="tablist" aria-label="组织管理分区" className={`flex flex-wrap gap-1.5 rounded-[var(--brand-border-radius-lg)] p-1.5 ${uiSurfaces.toolbar}`}>
        <button
          type="button"
          role="tab"
          aria-selected={!showOnlyGrants}
          onClick={() => setShowOnlyGrants(false)}
          className={`inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[13px] font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${!showOnlyGrants ? workbenchSelected : ''}`}
        >
          <span>待审核组织</span>
          {organizations.length > 0 && (
            <span className={`tabular-nums ${uiSurfaces.badgeWarning}`}>{organizations.length}</span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={showOnlyGrants}
          onClick={() => setShowOnlyGrants(true)}
          className={`inline-flex items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[13px] font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${showOnlyGrants ? workbenchSelected : ''}`}
        >
          <span>创建权限授权</span>
          <span className={`tabular-nums ${uiSurfaces.badge}`}>{creationGrants.length}</span>
        </button>
      </div>

      {error && <div className={workbenchErrorBox} role="alert">{error}</div>}
      {notice && <div className={workbenchSuccessBox} role="status">{notice}</div>}

      {showOnlyGrants ? (
        <section className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>组织创建权限</h2>
              <p className={`mt-1 text-sm ${uiSurfaces.textSecondary}`}>默认关闭，仅对指定账号开放组织创建入口；组织提交后仍需平台审核。</p>
            </div>
            <div className="flex min-w-0 flex-col gap-2 sm:items-end">
              <span className={`tabular-nums ${creationGrants.length > 0 ? uiSurfaces.badgeSuccess : uiSurfaces.badgeWarning}`}>
                {creationGrants.length > 0 ? `已授权 ${creationGrants.length} 个账号` : '暂无授权账号'}
              </span>
              {canManageCreation && (
                <>
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    <input
                      value={creationSearch}
                      onChange={(event) => {
                        setCreationSearch(event.target.value);
                        setSelectedCreationUserId('');
                      }}
                      placeholder="搜索邮箱、姓名或用户编号"
                      disabled={creationSaving}
                      className={`w-full min-w-0 px-3 text-sm sm:w-72 ${uiSurfaces.input} ${workbenchControl}`}
                      aria-label="搜索组织创建授权账号"
                    />
                    <button
                      type="button"
                      onClick={() => void updateCreationAccess(selectedCreationUserId, true, selectedCandidate?.email)}
                      disabled={creationSaving || !selectedCreationUserId}
                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} text-xs`}
                    >
                      {creationSaving ? '保存中…' : '授权创建'}
                    </button>
                  </div>
                  {creationSearch.trim().length >= 2 && (
                    <div className={`mt-2 w-full max-w-xl rounded-[var(--brand-border-radius)] p-2 ${uiSurfaces.toolbar}`}>
                      {availableCandidates.length > 0 ? (
                        <div className="space-y-1">
                          {availableCandidates.map((candidate) => (
                            <button
                              key={candidate.id}
                              type="button"
                              onClick={() => setSelectedCreationUserId(candidate.id)}
                              className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-[var(--brand-border-radius)] px-3 py-2 text-left text-sm ${
                                selectedCreationUserId === candidate.id ? workbenchSelected : `${uiSurfaces.text} hover:bg-[var(--surface-hover)]`
                              } ${uiSurfaces.focusRing}`}
                            >
                              <span className="min-w-0 truncate">{candidate.name ? `${candidate.name} · ` : ''}{candidate.email}</span>
                              <span className={`shrink-0 text-xs ${uiSurfaces.textSecondary}`}>选择</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className={`px-3 py-2 text-sm ${uiSurfaces.textSecondary}`}>没有匹配的用户。</p>
                      )}
                    </div>
                  )}
                  {selectedCreationUserId && (
                    <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
                      已选择：{selectedCandidate?.email || selectedCreationUserId}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
          {creationGrants.length > 0 && (
            <div className="mt-4 space-y-2 border-t border-[var(--brand-color-hairline)] pt-4">
              {creationGrants.map((grant) => (
                <div key={grant.userId} className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--brand-border-radius)] px-3 py-2 text-sm ${uiSurfaces.toolbar}`}>
                  <div className="min-w-0 space-y-0.5">
                    <div className={uiSurfaces.titleText}>{grant.name ? `${grant.name} · ` : ''}{grant.email}</div>
                    <div className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                      授权于 {new Date(grant.grantedAt).toLocaleString('zh-CN')}
                      {grant.grantedBy ? ` · 操作人 ${grant.grantedBy.email}` : ''}
                    </div>
                  </div>
                  {canManageCreation && (
                    <button
                      type="button"
                      onClick={() => setConfirmation({ kind: 'revoke_grant', grant })}
                      disabled={creationSaving}
                      className={`${uiSurfaces.buttonDanger} ${workbenchControl} text-xs`}
                    >
                      撤销授权
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-3">
          <AdminFilterBar
            value={searchQuery}
            onSearch={setSearchQuery}
            searchLabel="搜索待审核组织"
            placeholder="搜索组织名称、拟修改名称或所有者"
            hasActiveFilters={Boolean(normalizedQuery || statusFilter !== 'all')}
            groups={[{
              id: 'status',
              label: '审核类型',
              variant: 'pills',
              value: statusFilter,
              options: [
                { value: 'all', label: '全部待审' },
                { value: 'pending', label: '待审核' },
                { value: 'pending_reapproval', label: '资料待复核' },
              ],
              onChange: (value) => setStatusFilter(value as OrgStatusFilter),
            }]}
            onReset={normalizedQuery || statusFilter !== 'all' ? () => {
              setSearchQuery('');
              setStatusFilter('all');
            } : undefined}
          />

          {loading ? (
            <div className={`rounded-[var(--brand-border-radius-lg)] p-6 text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>正在加载组织审核列表…</div>
          ) : organizations.length === 0 ? (
            <div className={`rounded-[var(--brand-border-radius-lg)] p-6 text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>当前没有待审核组织。</div>
          ) : filteredOrganizations.length === 0 ? (
            <div className={`rounded-[var(--brand-border-radius-lg)] p-6 text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>没有符合筛选条件的待审核组织。</div>
          ) : (
            <>
              <div className={`hidden overflow-hidden rounded-[var(--brand-border-radius-lg)] lg:block ${uiSurfaces.panel}`}>
                <div className="dv-admin-scroll" role="region" aria-label="组织审核表格">
                  <table className="w-full text-left text-[13px] tabular-nums">
                    <thead className={`border-b border-[var(--border-subtle)] ${uiSurfaces.toolbar} text-xs ${uiSurfaces.textSecondary}`}>
                      <tr>
                        <th scope="col" className="px-4 py-2.5 font-medium">组织名称</th>
                        <th scope="col" className="px-3 py-2.5 font-medium">申请状态</th>
                        <th scope="col" className="px-3 py-2.5 font-medium">所有者</th>
                        <th scope="col" className="px-3 py-2.5 font-medium">成员与提交时间</th>
                        <th scope="col" className="px-4 py-2.5 text-right font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {filteredOrganizations.map((organization) => {
                        const processing = processingId === organization.id;
                        const isReapproval = organization.status === 'pending_reapproval';
                        return (
                          <tr key={organization.id} className="hover:bg-[var(--surface-hover)]">
                            <td className="px-4 py-2.5 align-top">
                              <div className={`font-medium ${uiSurfaces.titleText}`}>{organization.name}</div>
                              {isReapproval && organization.pendingName && (
                                <div className={`mt-0.5 text-xs ${uiSurfaces.text}`}>拟修改名称：{organization.pendingName}</div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-2.5 align-top">
                              <span className={isReapproval ? uiSurfaces.badgeInfo : uiSurfaces.badgeWarning}>
                                {statusLabel(organization.status)}
                              </span>
                            </td>
                            <td className={`px-3 py-2.5 align-top ${uiSurfaces.textSecondary}`}>
                              {organization.owner.name || '未设置'} · {organization.owner.email}
                            </td>
                            <td className={`whitespace-nowrap px-3 py-2.5 align-top text-xs ${uiSurfaces.textSecondary}`}>
                              {organization.memberCount} 人 · {new Date(organization.createdAt).toLocaleString('zh-CN')}
                            </td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-right align-top">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {canManageCreation ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={processing || confirmBusy}
                                      onClick={() => setConfirmation({ kind: 'review', organization, action: 'approve' })}
                                      className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} text-xs`}
                                    >
                                      <Check size={14} aria-hidden="true" />
                                      通过
                                    </button>
                                    <button
                                      type="button"
                                      disabled={processing || confirmBusy}
                                      onClick={() => setConfirmation({ kind: 'review', organization, action: 'reject' })}
                                      className={`${uiSurfaces.buttonSecondary} ${workbenchControl} text-xs`}
                                    >
                                      <X size={14} aria-hidden="true" />
                                      {isReapproval ? '拒绝修改' : '拒绝'}
                                    </button>
                                  </>
                                ) : (
                                  <span className={uiSurfaces.badge}>仅查看权限</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2.5 lg:hidden">
                {filteredOrganizations.map((organization) => {
                  const processing = processingId === organization.id;
                  const isReapproval = organization.status === 'pending_reapproval';
                  return (
                    <section key={organization.id} className={`rounded-[var(--brand-border-radius-lg)] p-3.5 ${uiSurfaces.panel}`}>
                      <div className="flex flex-col gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{organization.name}</h2>
                            <span className={isReapproval ? uiSurfaces.badgeInfo : uiSurfaces.badgeWarning}>
                              {statusLabel(organization.status)}
                            </span>
                          </div>
                          {isReapproval && organization.pendingName && (
                            <p className={`text-xs ${uiSurfaces.text}`}>拟修改名称：{organization.pendingName}</p>
                          )}
                          <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                            所有者：{organization.owner.name || '未设置'} · {organization.owner.email}
                          </p>
                          <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                            创建于 {new Date(organization.createdAt).toLocaleString('zh-CN')} · 当前成员 {organization.memberCount} 人
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {canManageCreation ? (
                            <>
                              <button
                                type="button"
                                disabled={processing || confirmBusy}
                                onClick={() => setConfirmation({ kind: 'review', organization, action: 'approve' })}
                                className={`${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} text-xs`}
                              >
                                <Check size={14} aria-hidden="true" />
                                通过
                              </button>
                              <button
                                type="button"
                                disabled={processing || confirmBusy}
                                onClick={() => setConfirmation({ kind: 'review', organization, action: 'reject' })}
                                className={`${uiSurfaces.buttonSecondary} ${workbenchControl} text-xs`}
                              >
                                <X size={14} aria-hidden="true" />
                                {isReapproval ? '拒绝修改' : '拒绝'}
                              </button>
                            </>
                          ) : (
                            <span className={uiSurfaces.badge}>仅查看权限</span>
                          )}
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      <AdminConfirmDialog
        open={confirmation !== null}
        title={confirmTitle}
        description={confirmDescription}
        confirmLabel={
          confirmation?.kind === 'revoke_grant'
            ? '确认撤销'
            : confirmation?.kind === 'review' && confirmation.action === 'reject'
              ? (confirmation.organization.status === 'pending_reapproval' ? '确认拒绝修改' : '确认拒绝')
              : '确认通过'
        }
        tone={
          confirmation?.kind === 'revoke_grant'
          || (confirmation?.kind === 'review' && confirmation.action === 'reject')
            ? 'danger'
            : 'default'
        }
        loading={confirmBusy}
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          if (!confirmation) return;
          if (confirmation.kind === 'review') {
            void review(confirmation.organization, confirmation.action);
            return;
          }
          void updateCreationAccess(
            confirmation.grant.userId,
            false,
            confirmation.grant.name ? `${confirmation.grant.name} (${confirmation.grant.email})` : confirmation.grant.email,
          );
        }}
      />
    </div>
  );
}
