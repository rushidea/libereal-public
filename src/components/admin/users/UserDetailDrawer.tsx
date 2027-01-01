'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  useAdminMfaAction,
} from '@/components/admin/workbench';
import { WorkbenchPortal } from '@/components/admin/workbench/workbench-dialog';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { validateNewPasswordLengthRange } from '@/lib/password-policy';
import { CreditTab, OrganizationTab, ProfileTab, TierTab, type CreditDraft, type ProfileDraft, type StatusActionKind } from './UserDetailPanels';
import { roleLabels, UserBadge, userLabel, UserStatusBadges } from './user-display';
import { userErrorMessage, userMutation, usersJson, userStatusActionConfigs } from './users-api';
import type { TierRecalculation, UserDetail, UsersMeta } from './types';

const tabLabels = {
  profile: '资料与审批',
  tier: '等级与积分',
  credit: '账期与授信',
  organization: '组织与审计',
};

const accountActions = {
  ...userStatusActionConfigs,
  promote: {
    title: '设为管理员？', description: '确认目标账户后，可在权限管理中分配后台角色。',
    confirmLabel: '继续设置', message: '管理员身份已设置。', body: { role: 'admin' },
  },
  clearTemplate: {
    title: '清除价格模板？', description: '清除该账户的模板和对应折扣设置。',
    confirmLabel: '清除模板', message: '价格模板已清除。', body: { sourceTemplateId: null },
  },
} satisfies Record<StatusActionKind | 'promote' | 'clearTemplate', {
  title: string; description?: string; confirmLabel?: string; message: string; body: object;
}>;

type AccountAction = keyof typeof accountActions;

type OrgGroupConfirmAction =
  | { kind: 'grantOrgCreate' }
  | { kind: 'revokeOrgCreate' }
  | { kind: 'createGroup'; name: string }
  | { kind: 'joinGroup'; groupId: string; groupName: string }
  | { kind: 'approveGroup'; groupId: string; groupName: string }
  | { kind: 'rejectGroup'; groupId: string; groupName: string }
  | { kind: 'removeGroupMember'; groupId: string; groupName: string };

function stringValue(value: unknown) {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function dateTimeInput(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function profileFromUser(user: UserDetail): ProfileDraft {
  return {
    name: stringValue(user.name),
    email: stringValue(user.email),
    phone: stringValue(user.phone),
    identity: stringValue(user.identity),
    password: '',
    institutionType: stringValue(user.institutionType),
    institutionName: stringValue(user.institutionName ?? user.school ?? user.institution),
    institutionUnit: stringValue(user.institutionUnit ?? user.college),
    institutionDepartment: stringValue(user.department ?? user.major),
    institutionFacility: stringValue(user.institutionFacility ?? user.building),
    piLab: stringValue(user.piLab),
    affiliatedLab: stringValue(user.affiliatedLab),
  };
}

function creditFromUser(user: UserDetail): CreditDraft {
  const account = user.creditAccount;
  return {
    overrideLimit: account?.overrideLimit == null ? '' : String(account.overrideLimit),
    temporaryLimit: account ? String(account.temporaryLimit ?? 0) : '0',
    temporaryUntil: dateTimeInput(account?.temporaryUntil),
    paymentTermDays: account ? String(account.paymentTermDays ?? '') : '',
    status: account?.status ?? 'active',
    reason: '',
  };
}

function LoadingState({ text = '正在加载用户详情…' }: { text?: string }) {
  return <p role="status" className={`flex items-center justify-center gap-2 py-12 text-sm ${uiSurfaces.textSecondary}`}><Loader2 size={18} className="animate-spin" aria-hidden="true" />{text}</p>;
}

type DetailResponse = { key: string; data?: UserDetail; loadedAt?: number; error?: string };

function editDraft<T, K extends keyof T>(edits: Partial<T>, base: T, field: K, value: T[K]) {
  const next = { ...edits };
  if (value === base[field]) delete next[field];
  else next[field] = value;
  return next;
}

function creditPatch(edits: Partial<CreditDraft>) {
  const { overrideLimit, temporaryLimit, temporaryUntil, paymentTermDays, status, reason } = edits;
  const body: Record<string, unknown> = {};
  if (overrideLimit !== undefined) {
    const limit = overrideLimit.trim() ? Number(overrideLimit) : null;
    if (limit !== null && (!Number.isFinite(limit) || limit < 0)) return '覆盖额度必须大于等于 0。';
    body.overrideLimit = limit;
  }
  if (temporaryLimit !== undefined) {
    const limit = Number(temporaryLimit);
    if (!Number.isFinite(limit) || limit < 0) return '临时额度必须大于等于 0。';
    body.temporaryLimit = limit;
  }
  if (temporaryUntil !== undefined) {
    const date = temporaryUntil ? new Date(temporaryUntil) : null;
    if (date && !Number.isFinite(date.getTime())) return '请填写有效的临时额度截止时间。';
    body.temporaryUntil = date?.toISOString() ?? null;
  }
  if (paymentTermDays !== undefined) {
    const days = Number(paymentTermDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) return '账期天数须为 1 到 365 的整数。';
    body.paymentTermDays = days;
  }
  if (status !== undefined) body.status = status;
  if (Object.keys(body).length && reason?.trim()) body.reason = reason.trim();
  return body;
}

export type UserDetailDrawerProps = {
  userId: string;
  meta: UsersMeta;
  permissions: readonly string[];
  actorId: string;
  revision: number;
  initialTab?: keyof typeof tabLabels;
  onClose: () => void;
  onChanged: () => void;
  onMetaChanged?: () => void;
};

export function UserDetailDrawer({ userId, meta, permissions, actorId, revision, initialTab, onClose, onChanged, onMetaChanged }: UserDetailDrawerProps) {
  const [tab, setTab] = useState<keyof typeof tabLabels>(initialTab ?? 'profile');
  const [received, setReceived] = useState<DetailResponse>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [action, setAction] = useState<AccountAction>();
  const [orgAction, setOrgAction] = useState<OrgGroupConfirmAction>();
  const [recalculation, setRecalculation] = useState<TierRecalculation | null>(null);
  const [profileEdits, setProfileEdits] = useState<Partial<ProfileDraft>>({});
  const [creditEdits, setCreditEdits] = useState<Partial<CreditDraft>>({});
  const [tierEdit, setTierEdit] = useState<string>();
  const [templateEdit, setTemplateEdit] = useState<string>();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();

  const url = `/api/admin/users/${encodeURIComponent(userId)}`;
  const key = `${url}:${revision}:${retry}`;
  const loading = received?.key !== key;
  const loadError = loading ? undefined : received.error;
  const busy = mfaPending || loading || !!loadError;

  useEffect(() => {
    const controller = new AbortController();
    const fallback = '用户详情加载失败，请重试。';
    void usersJson<{ user: UserDetail }>(url, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.ok && result.data?.user) setReceived({ key, data: result.data.user, loadedAt: Date.now() });
        else setReceived(previous => ({ ...previous, key, error: userErrorMessage(result, fallback) }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setReceived(previous => ({ ...previous, key, error: fallback }));
      });
    return () => controller.abort();
  }, [key, url]);

  const user = received?.data;
  const profile = user ? profileFromUser(user) : null;
  const credit = user ? creditFromUser(user) : null;
  const tier = tierEdit ?? user?.tier ?? '';
  const template = templateEdit ?? user?.sourceTemplateId ?? '';
  const dirty = !!(Object.keys(profileEdits).length || Object.keys(creditEdits).length || tierEdit !== undefined || templateEdit !== undefined);
  const canWriteCustomers = permissions.includes('customers.write');
  const canReadPricing = permissions.includes('pricing.read');
  const canReadCredit = permissions.includes('finance.read');
  const canReadSpend = canReadCredit || permissions.includes('orders.read') || canReadPricing;
  const canManageRoles = permissions.includes('roles.manage');
  const canWriteProfile = canWriteCustomers && (user?.role !== 'admin' || canManageRoles);
  const canWritePricing = permissions.includes('pricing.write') && (user?.role !== 'admin' || canManageRoles);
  const canWriteStatus = canWriteCustomers && user?.role !== 'admin';
  const canPromote = canWriteStatus && canManageRoles && !user?.isFrozen && !user?.isBlacklisted && !user?.deactivatedAt;
  const canReadOrganizations = permissions.includes('organizations.read') || permissions.includes('organizations.write');
  const canWriteOrganizations = permissions.includes('organizations.write');
  const canWritePoints = permissions.includes('points.write');
  const approval = user ? (user.approvalStatus || (user.isNewUser ? 'pending' : 'approved')) : undefined;
  const isIncompleteProfile = user?.registrationStage === 'email_verified';
  const showQuickApproval = Boolean(user && canWriteStatus && approval === 'pending' && !user.deactivatedAt);

  function fail(message: string) {
    setError(message);
    show(message, 'error');
  }

  async function mutate<T extends object = Record<string, unknown>>(
    method: 'PATCH' | 'POST', endpoint: string, body: object, message: string,
  ) {
    if (busy) return null;
    setError('');
    try {
      const result = await runWithMfa(token => userMutation<T>(endpoint, method, body, token));
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return null;
      }
      if (result.kind !== 'response') return null;
      if (!result.response.ok || !result.response.data) {
        fail(userErrorMessage(result.response, '用户操作失败，请重试。'));
        return null;
      }
      show(message, 'success');
      onChanged();
      return result.response.data;
    } catch {
      fail('用户操作失败，请检查网络后重试。');
      return null;
    }
  }

  async function saveProfile() {
    if (!canWriteProfile || !Object.keys(profileEdits).length) return;
    if (profileEdits.email !== undefined && !profileEdits.email.trim()) {
      fail('请填写邮箱。');
      return;
    }
    const passwordError = profileEdits.password && validateNewPasswordLengthRange(profileEdits.password);
    if (passwordError) { fail(passwordError); return; }
    if (await mutate('PATCH', url, profileEdits, '基本资料已保存。')) setProfileEdits({});
  }

  async function saveTier() {
    if (!canWritePricing || tier === user?.tier || !meta.tiers.some(policy => policy.name === tier)) return;
    if (await mutate('PATCH', url, { tier }, '客户等级已保存。')) {
      setTierEdit(undefined);
      setRecalculation(null);
    }
  }

  async function recalculateTier() {
    if (!canWriteCustomers || user?.role !== 'customer') return;
    const data = await mutate<TierRecalculation>('POST', `${url}/recalculate-tier`, {}, '等级已重新计算。');
    if (data) setRecalculation(data);
  }

  async function saveCredit() {
    if (!permissions.includes('finance.write')) return;
    const patch = creditPatch(creditEdits);
    if (typeof patch === 'string') { fail(patch); return; }
    if (!Object.keys(patch).length) return;
    if (await mutate('PATCH', `${url}/credit`, patch, '授信调整已保存。')) setCreditEdits({});
  }

  async function saveTemplate() {
    if (!canWritePricing || template === (user?.sourceTemplateId ?? '') || !meta.templates.some(option => option.id === template)) return;
    if (await mutate('PATCH', url, { sourceTemplateId: template }, '价格模板已更新。')) setTemplateEdit(undefined);
  }

  async function performAccountAction(reason: string) {
    if (busy || !action || !user) return;
    setAction(undefined);
    if (action === 'promote' ? !canPromote : action === 'clearTemplate' ? !canWritePricing : !canWriteStatus) return;
    if (action === 'approve' && user.registrationStage === 'email_verified') {
      fail('该用户尚未完成手机号与机构资料填写，暂不可审核通过。');
      return;
    }
    if (action === 'approve' && user.kycStatus === 'pending') {
      fail('该用户有待审核的身份认证照片，请先在下方「身份认证」面板核验照片并通过。');
      return;
    }
    if (action === 'deactivate' && (user.id === actorId || !reason)) return;
    const { body, message } = accountActions[action];
    const saved = await mutate('PATCH', url, { ...body, ...(action === 'deactivate' ? { deactivatedReason: reason } : {}) }, message);
    if (saved && action === 'clearTemplate') setTemplateEdit(undefined);
  }

  function orgConfirmMeta(current: OrgGroupConfirmAction) {
    switch (current.kind) {
      case 'grantOrgCreate':
        return { title: '授权创建组织？', description: '授权后，该用户可在个人中心申请创建采购组织。', confirmLabel: '确认授权', tone: 'default' as const };
      case 'revokeOrgCreate':
        return { title: '撤销组织创建授权？', description: '撤销后，该用户将无法再新建组织，已有组织成员身份不受影响。', confirmLabel: '确认撤销', tone: 'danger' as const };
      case 'createGroup':
        return { title: `创建研究组「${current.name}」？`, description: '创建后立即生效，并将该用户设为研究组负责人。', confirmLabel: '确认创建', tone: 'default' as const };
      case 'joinGroup':
        return { title: `加入研究组「${current.groupName}」？`, description: '将该用户设为该研究组成员，可共享课题组积分池。', confirmLabel: '确认加入', tone: 'default' as const };
      case 'approveGroup':
        return { title: `通过研究组「${current.groupName}」审核？`, description: '审核通过后课题组立即生效并锁定名称。', confirmLabel: '确认通过', tone: 'default' as const };
      case 'rejectGroup':
        return { title: `拒绝研究组「${current.groupName}」申请？`, description: '拒绝后课题组将被归档，不会投入使用。', confirmLabel: '确认拒绝', tone: 'danger' as const };
      case 'removeGroupMember':
        return { title: `移出研究组「${current.groupName}」？`, description: '移出后该用户将不再共享该课题组积分池。', confirmLabel: '确认移出', tone: 'danger' as const };
    }
  }

  async function performOrgAction() {
    if (busy || !orgAction || !user) return;
    const current = orgAction;
    setOrgAction(undefined);
    switch (current.kind) {
      case 'grantOrgCreate':
        if (!canWriteOrganizations) return;
        await mutate('PATCH', '/api/admin/organizations', { userId: user.id, allowed: true }, '已授权该用户创建组织。');
        return;
      case 'revokeOrgCreate':
        if (!canWriteOrganizations) return;
        await mutate('PATCH', '/api/admin/organizations', { userId: user.id, allowed: false }, '已撤销该用户的组织创建授权。');
        return;
      case 'createGroup': {
        if (!canWritePoints) return;
        const created = await mutate('POST', '/api/admin/research-groups', { name: current.name, ownerUserId: user.id }, `已为用户创建研究组「${current.name}」。`);
        if (created) onMetaChanged?.();
        return;
      }
      case 'joinGroup':
        if (!canWritePoints) return;
        await mutate('PATCH', `/api/admin/research-groups/${encodeURIComponent(current.groupId)}`, { action: 'add_member', userId: user.id }, `已将用户加入研究组「${current.groupName}」。`);
        return;
      case 'approveGroup': {
        if (!canWritePoints) return;
        const approved = await mutate('PATCH', `/api/admin/research-groups/${encodeURIComponent(current.groupId)}`, { action: 'approve' }, `研究组「${current.groupName}」已审核通过。`);
        if (approved) onMetaChanged?.();
        return;
      }
      case 'rejectGroup': {
        if (!canWritePoints) return;
        const rejected = await mutate('PATCH', `/api/admin/research-groups/${encodeURIComponent(current.groupId)}`, { action: 'reject' }, `已拒绝研究组「${current.groupName}」申请。`);
        if (rejected) onMetaChanged?.();
        return;
      }
      case 'removeGroupMember':
        if (!canWritePoints) return;
        await mutate('PATCH', `/api/admin/research-groups/${encodeURIComponent(current.groupId)}`, { action: 'remove_member', userId: user.id }, `已将用户移出研究组「${current.groupName}」。`);
        return;
    }
  }

  const content: Record<keyof typeof tabLabels, ReactNode> | undefined = user && profile && credit ? {
    profile: (
      <ProfileTab
        user={user} draft={{ ...profile, ...profileEdits }} actorId={actorId} busy={busy}
        canEditProfile={canWriteProfile} canEditStatus={canWriteStatus} canManageRoles={canManageRoles} canPromote={canPromote}
        onChange={(field, value) => setProfileEdits(edits => editDraft(edits, profile, field, value))}
        onSave={() => void saveProfile()} onStatusAction={setAction} onPromote={() => setAction('promote')} onKycChanged={onChanged}
      />
    ),
    tier: (
      <TierTab
        user={user} meta={meta} tierDraft={tier} recalculation={recalculation} busy={busy}
        canEdit={canWritePricing} canReadPricing={canReadPricing} canReadCredit={canReadCredit} canReadSpend={canReadSpend}
        canRecalculate={canWriteCustomers && user.role === 'customer'}
        onTierChange={value => setTierEdit(value === user.tier ? undefined : value)} onSaveTier={() => void saveTier()}
        onRecalculate={() => void recalculateTier()}
      />
    ),
    credit: (
      <CreditTab
        user={user} draft={{ ...credit, ...creditEdits }} canEdit={permissions.includes('finance.write')} canReadCredit={canReadCredit}
        busy={busy} asOf={received?.loadedAt ?? 0}
        onChange={(field, value) => setCreditEdits(edits => editDraft(edits, credit, field, value))}
        onSave={() => void saveCredit()}
      />
    ),
    organization: (
      <OrganizationTab
        user={user}
        meta={meta}
        canEdit={canWritePricing}
        canReadOrganizations={canReadOrganizations}
        canWriteOrganizations={canWriteOrganizations}
        canWritePoints={canWritePoints}
        templateDraft={template}
        busy={busy}
        onTemplateChange={value => setTemplateEdit(value === (user.sourceTemplateId ?? '') ? undefined : value)}
        onSaveTemplate={() => void saveTemplate()}
        onClearTemplate={() => setAction('clearTemplate')}
        onOrgCreationGrant={allowed => setOrgAction({ kind: allowed ? 'grantOrgCreate' : 'revokeOrgCreate' })}
        onCreateResearchGroup={name => setOrgAction({ kind: 'createGroup', name })}
        onJoinResearchGroup={groupId => {
          const groupName = meta.groups.find(group => group.id === groupId)?.name ?? groupId;
          setOrgAction({ kind: 'joinGroup', groupId, groupName });
        }}
        onApproveResearchGroup={groupId => setOrgAction({ kind: 'approveGroup', groupId, groupName: user.group?.name ?? groupId })}
        onRejectResearchGroup={groupId => setOrgAction({ kind: 'rejectGroup', groupId, groupName: user.group?.name ?? groupId })}
        onRemoveResearchGroupMember={groupId => setOrgAction({ kind: 'removeGroupMember', groupId, groupName: user.group?.name ?? groupId })}
      />
    ),
  } : undefined;
  const confirmation = action ? accountActions[action] : undefined;
  const orgConfirmation = orgAction ? orgConfirmMeta(orgAction) : undefined;

  return (
    <>
      <AdminDrawer
        open width="xl" title={user?.name || user?.email || '用户详情'}
        subtitle={user ? `${user.email} · ${userLabel(roleLabels, user.role)} · ${user.id}` : undefined}
        headerExtra={showQuickApproval ? (
          <>
            <button
              type="button"
              className={`${uiSurfaces.buttonPrimary} px-3 text-xs`}
              disabled={busy || isIncompleteProfile || user?.kycStatus === 'pending'}
              title={
                isIncompleteProfile
                  ? '该用户尚未完成手机号与机构资料填写，暂不可审核通过'
                  : user?.kycStatus === 'pending'
                    ? '请先在下方「身份认证」面板核验照片并通过'
                    : undefined
              }
              onClick={() => setAction('approve')}
            >
              通过审核
            </button>
            <button type="button" className={`${uiSurfaces.buttonDanger} px-3 text-xs`} disabled={busy} onClick={() => setAction('reject')}>
              拒绝
            </button>
          </>
        ) : undefined}
        tabs={(Object.keys(tabLabels) as Array<keyof typeof tabLabels>).map(id => ({
          id, label: tabLabels[id], content: content?.[id],
        }))}
        activeTab={tab}
        onTabChange={(next) => setTab(next as keyof typeof tabLabels)}
        dirty={dirty && !mfaPending}
        onClose={() => { if (!mfaPending) onClose(); }}
      >
        {loading && (user
          ? <p role="status" className="sr-only">正在同步最新详情…</p>
          : <LoadingState />)}
        {loadError && (
          <div role="alert" className={uiSurfaces.statusError}>
            {loadError} <button type="button" className={uiSurfaces.linkButton} onClick={() => setRetry(value => value + 1)}>重试详情</button>
          </div>
        )}
        {error && (
          <p role="alert" className={`flex items-start gap-2 ${uiSurfaces.statusError}`}>
            <AlertCircle size={16} className="shrink-0" aria-hidden="true" />{error}
          </p>
        )}
        {user && (
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 ${uiSurfaces.toolbar}`}>
            <div className="flex flex-wrap items-center gap-2">
              <UserStatusBadges user={user} />
              <UserBadge tone={user.role === 'admin' ? 'info' : 'default'}>{userLabel(roleLabels, user.role)}</UserBadge>
            </div>
            {user.deactivatedAt && (
              <span className={`text-xs ${uiSurfaces.textSecondary}`}>
                已停用{user.deactivatedReason ? ` · ${user.deactivatedReason}` : ''}
              </span>
            )}
          </div>
        )}
      </AdminDrawer>
      {confirmation && (
        <AdminConfirmDialog
          open title={confirmation.title}
          description={'description' in confirmation ? confirmation.description : undefined}
          confirmLabel={'confirmLabel' in confirmation ? confirmation.confirmLabel : '确认操作'}
          tone={action === 'deactivate' || action === 'reject' || action === 'clearTemplate' ? 'danger' : 'default'}
          reason={action === 'deactivate' ? { label: '停用原因' } : undefined}
          loading={busy} onCancel={() => setAction(undefined)} onConfirm={reason => void performAccountAction(reason)}
        />
      )}
      {orgConfirmation && (
        <AdminConfirmDialog
          open title={orgConfirmation.title}
          description={orgConfirmation.description}
          confirmLabel={orgConfirmation.confirmLabel}
          tone={orgConfirmation.tone}
          loading={busy}
          onCancel={() => setOrgAction(undefined)}
          onConfirm={() => void performOrgAction()}
        />
      )}
      {mfaDialog && <WorkbenchPortal>{mfaDialog}</WorkbenchPortal>}
    </>
  );
}
