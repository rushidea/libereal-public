'use client';

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import CreateUserModal from '@/components/admin/CreateUserModal';
import {
  AdminConfirmDialog, AdminFilterBar, AdminPageHeader, AdminPagination, AdminStatCards,
  useAdminMfaAction,
  type AdminActiveFilterChip, type AdminFilterGroup, type AdminStatCard,
} from '@/components/admin/workbench';
import { UserBatchBar } from '@/components/admin/users/UserBatchBar';
import { UserDetailDrawer } from '@/components/admin/users/UserDetailDrawer';
import { UsersTable, type UserDetailTab, type UserQuickAction } from '@/components/admin/users/UsersTable';
import { approvalLabels, roleLabels } from '@/components/admin/users/user-display';
import { userErrorMessage, userMutation, usersJson, userStatusActionConfigs } from '@/components/admin/users/users-api';
import type { UserListRow, UsersList, UsersMeta } from '@/components/admin/users/types';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

const allStatuses = {
  reviewQueue: 'all',
  approvalStatus: 'all',
  registrationStage: 'all',
  frozen: 'all',
  deactivated: 'all',
  creditStatus: 'all',
  inRetention: 'all',
};
const emptyFilters = { q: '', tier: 'all', ...allStatuses, organizationId: 'all', sourceTemplateId: 'all', role: 'all' };
const emptyMeta: UsersMeta = { tiers: [], templates: [], organizations: [], groups: [] };

type StatusFilter = keyof typeof allStatuses;
type Filters = typeof emptyFilters;
type FilterKey = Exclude<keyof Filters, 'q'>;
type Query = { filters: Filters; page: number; pageSize: number };
type ListResult = { key: string; url?: string; data?: UsersList; error?: string; denied?: boolean };

const cards = [
  { id: 'total', label: '全部用户', filter: {} },
  { id: 'readyForReview', label: '待审核', filter: { reviewQueue: 'pending' }, tone: 'warning' },
  { id: 'pendingProfile', label: '待完善资料', filter: { approvalStatus: 'pending', registrationStage: 'email_verified', deactivated: 'active' }, tone: 'warning' },
  { id: 'frozen', label: '临时冻结', filter: { frozen: 'true' }, tone: 'warning' },
  { id: 'deactivated', label: '已停用', filter: { deactivated: 'deactivated' }, tone: 'error' },
  { id: 'overdueCredit', label: '账期逾期', filter: { creditStatus: 'overdue' }, tone: 'error' },
  { id: 'inRetention', label: '保级观察中', filter: { inRetention: 'true' }, tone: 'info' },
] satisfies { id: keyof UsersList['stats']; label: string; filter: Partial<Record<StatusFilter, string>>; tone?: AdminStatCard['tone'] }[];

const withAll = (label: string, options: Record<string, string>) => [
  { value: 'all', label }, ...Object.entries(options).map(([value, label]) => ({ value, label })),
];

function userListQueryParam(name: string) {
  return typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get(name)?.trim() ?? '';
}

function usersListUrl({ filters, page, pageSize }: Query) {
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  for (const [key, value] of Object.entries(filters)) {
    if (value && (key === 'q' || value !== 'all')) params.set(key, value);
  }
  return `/api/admin/users?${params}`;
}

export default function AdminUsersPage() {
  const { data: session, status } = useSession();
  if (status === 'loading') return <p role="status" className={uiSurfaces.textSecondary}>正在加载用户…</p>;
  if (session?.user?.role !== 'admin') notFound();
  return <UsersWorkbench key={session.user.id} actorId={session.user.id} />;
}

function initialUserFilters(): Filters {
  const reviewQueue = userListQueryParam('reviewQueue');
  const approval = userListQueryParam('approvalStatus');
  const stage = userListQueryParam('registrationStage');
  const deactivated = userListQueryParam('deactivated');
  return {
    ...emptyFilters,
    q: userListQueryParam('q'),
    reviewQueue: reviewQueue === 'pending' ? 'pending' : 'all',
    approvalStatus: ['pending', 'approved', 'rejected'].includes(approval) ? approval : 'all',
    registrationStage: ['formal', 'email_verified'].includes(stage) ? stage : 'all',
    deactivated: ['active', 'deactivated'].includes(deactivated) ? deactivated : 'all',
  };
}

function UsersWorkbench({ actorId }: { actorId: string }) {
  const [query, setQuery] = useState<Query>(() => ({
    filters: initialUserFilters(),
    page: 1,
    pageSize: 25,
  }));
  const { filters, page, pageSize } = query;
  const [revision, setRevision] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [list, setList] = useState<ListResult>();
  const [meta, setMeta] = useState<UsersMeta>();
  const [metaError, setMetaError] = useState('');
  const [metaRevision, setMetaRevision] = useState(0);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [permissionError, setPermissionError] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [drawer, setDrawer] = useState<{ id: string; tab?: UserDetailTab } | undefined>(() => {
    const creditUserId = userListQueryParam('creditUserId');
    if (creditUserId) return { id: creditUserId, tab: 'credit' };
    const userId = userListQueryParam('userId');
    return userId ? { id: userId, tab: 'profile' } : undefined;
  });
  const [createOpen, setCreateOpen] = useState(false);
  const [quickAction, setQuickAction] = useState<{ user: UserListRow; action: UserQuickAction }>();
  const [quickActionError, setQuickActionError] = useState('');
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();

  const listUrl = usersListUrl(query);
  const requestKey = `${listUrl}:${revision}`;
  const loading = list?.key !== requestKey;
  const listError = loading ? undefined : list?.error;
  const dataCurrent = list?.url === listUrl;
  const actionsDisabled = loading || !!listError || !dataCurrent || mfaPending;
  const rows = list?.data?.users ?? [];
  const canWriteCustomers = permissions.includes('customers.write');
  const canWritePricing = permissions.includes('pricing.write');
  const canReadCredit = permissions.includes('finance.read');
  const selectableIds = (canWriteCustomers || canWritePricing) && dataCurrent
    ? rows.filter(user => user.role !== 'admin' && user.id !== actorId).map(user => user.id)
    : [];
  const selectedIds = selectableIds.filter(id => selected.has(id));
  const selectedUsers = rows.filter(user => selectedIds.includes(user.id));

  useEffect(() => {
    const controller = new AbortController();
    const fallback = '操作权限暂时无法读取。';
    void usersJson<{ permissions: string[] }>('/api/admin/access?view=current', { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.ok && Array.isArray(result.data?.permissions)) setPermissions(result.data.permissions);
        else setPermissionError(userErrorMessage(result, fallback));
      }).catch(() => {
        if (!controller.signal.aborted) setPermissionError(fallback);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const fallback = '等级、模板与组织选项加载失败。';
    void usersJson<UsersMeta>('/api/admin/users/meta', { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const data = result.data;
      if (result.ok && data && Array.isArray(data.tiers) && Array.isArray(data.templates) && Array.isArray(data.organizations) && Array.isArray(data.groups)) {
        setMeta(data);
        setMetaError('');
      } else setMetaError(userErrorMessage(result, fallback));
    }).catch(() => {
      if (!controller.signal.aborted) setMetaError(fallback);
    });
    return () => controller.abort();
  }, [metaRevision]);

  useEffect(() => {
    const controller = new AbortController();
    const fallback = '用户列表加载失败，请重试。';
    void usersJson<UsersList>(listUrl, { signal: controller.signal }).then(result => {
      if (controller.signal.aborted) return;
      const data = result.data;
      if (!result.ok || !Array.isArray(data?.users) || !data.stats || !Number.isFinite(data.total)) {
        setList(previous => ({
          ...previous, key: requestKey, error: userErrorMessage(result, fallback),
          denied: result.status === 401 || result.status === 403,
        }));
        return;
      }
      const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
      if (page > lastPage) {
        setQuery(previous => usersListUrl(previous) === listUrl ? { ...previous, page: lastPage } : previous);
        return;
      }
      setList({ key: requestKey, url: listUrl, data });
    }).catch(() => {
      if (!controller.signal.aborted) setList(previous => ({ ...previous, key: requestKey, error: fallback, denied: false }));
    });
    return () => controller.abort();
  }, [listUrl, page, pageSize, requestKey]);

  if (!loading && list?.denied) notFound();

  const refresh = () => setRevision(value => value + 1);
  const clearSelection = () => setSelected(new Set());

  function changePage(nextPage: number, nextSize = pageSize) {
    setQuery(previous => ({ ...previous, page: nextPage, pageSize: nextSize }));
    clearSelection();
  }

  function updateFilters(patch: Partial<Filters>) {
    setQuery(previous => ({ ...previous, filters: { ...previous.filters, ...patch }, page: 1 }));
    clearSelection();
  }

  function selectStat(id: string | null) {
    updateFilters({ ...allStatuses, ...cards.find(card => card.id === id)?.filter });
  }

  function toggleUser(id: string) {
    if (actionsDisabled || !selectableIds.includes(id)) return;
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function performQuickAction(reason: string) {
    if (!quickAction || mfaPending) return;
    const { user, action } = quickAction;
    if (action === 'deactivate' && !reason.trim()) return;
    setQuickAction(undefined);
    setQuickActionError('');
    if (action === 'approve' && user.registrationStage === 'email_verified') {
      const message = '该用户尚未完成手机号与机构资料填写，暂不可审核通过。';
      setQuickActionError(message);
      show(message, 'error');
      return;
    }
    const config = userStatusActionConfigs[action];
    const endpoint = `/api/admin/users/${encodeURIComponent(user.id)}`;
    const body = { ...config.body, ...(action === 'deactivate' ? { deactivatedReason: reason.trim() } : {}) };
    try {
      const result = await runWithMfa((stepUpToken) => userMutation(endpoint, 'PATCH', body, stepUpToken));
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setQuickActionError(result.message);
        return;
      }
      if (!result.response.ok) {
        const message = userErrorMessage(result.response, '用户操作失败，请重试。');
        setQuickActionError(message);
        show(message, 'error');
        return;
      }
      show(config.message, 'success');
      refresh();
    } catch {
      const message = '用户操作失败，请检查网络后重试。';
      setQuickActionError(message);
      show(message, 'error');
    }
  }

  const selectAll = () => setSelected(new Set(selectableIds));
  const allSelected = selectableIds.length > 0 && selectedIds.length === selectableIds.length;
  const metadata = meta ?? emptyMeta;
  const filter = (id: FilterKey, label: string, options: AdminFilterGroup['options'], disabled = false): AdminFilterGroup => ({
    id, label, options, disabled, value: filters[id], onChange: value => updateFilters({ [id]: value }),
  });

  const primaryGroups: AdminFilterGroup[] = [
    filter('tier', '等级', withAll('全部', Object.fromEntries(metadata.tiers.map(tier => [tier.name, tier.name]))), !meta),
    filter('organizationId', '所属组织', withAll('全部', Object.fromEntries(metadata.organizations.map(org => [org.id, org.name]))), !meta),
  ];

  const advancedGroups: AdminFilterGroup[] = [
    filter('reviewQueue', '待审队列', withAll('全部', { pending: '全部待审核（含身份认证）' })),
    filter('approvalStatus', '审批状态', withAll('全部', approvalLabels)),
    filter('registrationStage', '资料状态', withAll('全部', { formal: '已完善资料', email_verified: '待完善资料' })),
    filter('frozen', '冻结状态', withAll('全部', { true: '临时冻结', false: '未冻结' })),
    filter('deactivated', '停用状态', withAll('全部', { active: '未停用', deactivated: '已停用' })),
    ...(canReadCredit ? [filter('creditStatus', '账期状态', withAll('全部', { normal: '正常', suspended: '已暂停', overdue: '逾期' }))] : []),
    filter('sourceTemplateId', '价格模板', withAll('全部', Object.fromEntries(metadata.templates.map(template => [template.id, template.name]))), !meta),
    filter('role', '用户角色', withAll('全部', roleLabels)),
    filter('inRetention', '保级状态', withAll('全部', { true: '保级观察中' })),
  ];

  const activeFilterChips: AdminActiveFilterChip[] = [...primaryGroups, ...advancedGroups]
    .filter((group) => group.value !== 'all' && group.value !== '')
    .map((group) => {
      const optionLabel = group.options.find((option) => option.value === group.value)?.label ?? group.value;
      return {
        id: group.id,
        label: `${group.label}：${optionLabel}`,
        onRemove: () => updateFilters({ [group.id]: 'all' } as Partial<Filters>),
      };
    });

  const hasActiveFilters = Boolean(filters.q) || activeFilterChips.length > 0;
  const quickActionConfig = quickAction ? userStatusActionConfigs[quickAction.action] : undefined;

  return (
    <div className={`min-w-0 space-y-3 ${selectedIds.length > 0 ? 'pb-32 sm:pb-24' : ''}`}>
      <AdminPageHeader
        title="用户管理"
        primaryAction={canWriteCustomers ? {
          label: <><Plus size={15} aria-hidden="true" />创建用户</>, onClick: () => setCreateOpen(true),
        } : undefined}
        secondaryActions={permissions.includes('pricing.read') ? (
          <Link href="/admin/discounts" className={`${uiSurfaces.buttonGhost} text-[13px]`}>折扣模板</Link>
        ) : undefined}
      />

      <AdminStatCards cards={cards.filter(card => canReadCredit || card.id !== 'overdueCredit').map(card => {
        const target = { ...allStatuses, ...card.filter };
        const statValue = list?.data?.stats[card.id] ?? (card.id === 'readyForReview' ? list?.data?.stats.pendingApproval : undefined) ?? '—';
        return {
          id: card.id, label: card.label, tone: card.tone,
          value: statValue,
          active: (Object.keys(allStatuses) as StatusFilter[]).every(field => target[field] === filters[field]),
        };
      })} onSelect={selectStat} label="用户统计筛选" />

      <AdminFilterBar
        searchLabel="用户搜索"
        placeholder="搜索姓名、邮箱、电话、机构、组织或用户 ID"
        value={filters.q}
        onSearch={value => updateFilters({ q: value.trim() })}
        groups={primaryGroups}
        advancedGroups={advancedGroups}
        activeFilterChips={activeFilterChips}
        hasActiveFilters={hasActiveFilters}
        resetKey={resetKey}
        onReset={() => {
          setResetKey(value => value + 1);
          updateFilters(emptyFilters);
        }}
      />

      {permissionError && <p role="alert" className={uiSurfaces.statusWarning}>{permissionError}</p>}
      {metaError && (
        <div role="alert" className={uiSurfaces.statusWarning}>
          {metaError} <button type="button" className={uiSurfaces.linkButton} onClick={() => setMetaRevision(value => value + 1)}>重试加载选项</button>
        </div>
      )}
      {listError && (
        <div role="alert" className={uiSurfaces.statusError}>
          {listError} <button type="button" className={uiSurfaces.linkButton} onClick={refresh}>重试加载列表</button>
        </div>
      )}
      {quickActionError && <p role="alert" className={uiSurfaces.statusError}>{quickActionError}</p>}

      <UsersTable
        users={rows}
        canSelect={canWriteCustomers || canWritePricing}
        canReadCredit={canReadCredit}
        canReadSpend={canReadCredit || permissions.includes('orders.read') || permissions.includes('pricing.read')}
        canWriteCustomers={canWriteCustomers}
        actorId={actorId}
        selectableIds={selectableIds}
        selected={selected}
        loading={loading}
        disabled={actionsDisabled}
        onToggle={toggleUser}
        onTogglePage={allSelected ? clearSelection : selectAll}
        onOpen={(id, tab) => setDrawer({ id, tab })}
        onQuickAction={(user, action) => {
          setQuickActionError('');
          if (action === 'approve' && user.kycStatus === 'pending') {
            setDrawer({ id: user.id, tab: 'profile' });
            return;
          }
          setQuickAction({ user, action });
        }}
      />

      <AdminPagination
        page={dataCurrent ? page : list?.data?.page ?? page}
        pageSize={dataCurrent ? pageSize : list?.data?.pageSize ?? pageSize}
        total={list?.data?.total ?? 0}
        pageSizeOptions={[25, 50, 100]}
        disabled={actionsDisabled}
        onPageChange={changePage}
        onPageSizeChange={(nextSize, firstPage) => changePage(firstPage, nextSize)}
      />

      <UserBatchBar
        selectedIds={selectedIds}
        selectedUsers={selectedUsers}
        meta={metadata}
        canWriteCustomers={canWriteCustomers}
        canWritePricing={canWritePricing}
        allSelected={allSelected}
        disabled={actionsDisabled}
        onSelectAll={selectAll}
        onClearSelection={clearSelection}
        onChanged={() => { clearSelection(); refresh(); }}
      />

      {drawer && (
        <UserDetailDrawer
          key={`${drawer.id}:${drawer.tab ?? 'profile'}`} userId={drawer.id} initialTab={drawer.tab} meta={metadata} permissions={permissions} actorId={actorId} revision={revision}
          onClose={() => setDrawer(undefined)} onChanged={refresh} onMetaChanged={() => setMetaRevision(value => value + 1)}
        />
      )}

      {canWriteCustomers && createOpen && (
        <CreateUserModal
          open={createOpen} onClose={() => setCreateOpen(false)} onCreated={refresh}
          tiers={metadata.tiers} canWritePricing={canWritePricing} canManageRoles={permissions.includes('roles.manage')}
        />
      )}

      {quickAction && quickActionConfig && (
        <AdminConfirmDialog
          open
          title={`${quickActionConfig.title.replace(/？$/, '')} · ${quickAction.user.name || quickAction.user.email}`}
          description={'description' in quickActionConfig ? quickActionConfig.description : undefined}
          confirmLabel="确认操作"
          tone={quickAction.action === 'deactivate' || quickAction.action === 'reject' ? 'danger' : 'default'}
          reason={quickAction.action === 'deactivate' ? { label: '停用原因', placeholder: '请说明停用原因' } : undefined}
          loading={mfaPending}
          onCancel={() => setQuickAction(undefined)}
          onConfirm={(reason) => { void performQuickAction(reason); }}
        />
      )}
      {mfaDialog}
    </div>
  );
}
