'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { History, LockKeyhole, Save, UserPlus } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminPagination,
  adminErrorMessage,
  useAdminAccess,
  useAdminMfaAction,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchPrimaryHover,
  workbenchSelected,
} from '@/components/admin/workbench/workbench-styles';
import { formatAdminMfaScenarioCount, getAdminMfaProtectionView } from '@/lib/admin-mfa-protection-view';
import { PASSWORD_MIN_LENGTH } from '@/lib/password-policy';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Role = { id: string; key: string; name: string; description?: string; permissions: Array<{ permission: { key: string; name: string } }> };
type AdminUser = { id: string; name?: string; email: string; adminRoleAssignments: Array<{ roleId: string }> };
type AuditLog = {
  id: string;
  actorEmail?: string;
  action: string;
  resource: string;
  targetType: string;
  targetId?: string;
  reason?: string;
  beforeData?: string | null;
  afterData?: string | null;
  createdAt: string;
};
type MfaScenario = { id: string; label: string; detail: string };
type MfaScenarioGroup = { id: string; title: string; summary: string; items: MfaScenario[] };
type MfaSettings = {
  enabled: boolean;
  available: boolean;
  scenariosEnforced?: boolean;
  protection?: { badge: string; tone: 'unavailable' | 'off' | 'on'; hint: string };
  scenarios: Record<string, boolean>;
  groups: MfaScenarioGroup[];
  updatedAt: string | null;
  updatedByEmail: string | null;
  policySummary: {
    adminLogin: string;
    userLogin: string;
    sensitiveOperations: string;
    ordinaryOperations: string;
    adjustment: string;
  };
};

const RESOURCE_OPTIONS = [
  { value: '', label: '全部资源' },
  { value: 'roles', label: '角色与权限 (roles)' },
  { value: 'security', label: '安全规则 (security)' },
  { value: 'orders', label: '订单 (orders)' },
  { value: 'products', label: '商品 (products)' },
  { value: 'pricing', label: '价格与折扣 (pricing)' },
  { value: 'points', label: '积分 (points)' },
  { value: 'tasks', label: '任务 (tasks)' },
  { value: 'content', label: '内容与合规 (content)' },
  { value: 'organizations', label: '组织 (organizations)' },
];

function prettyAuditJson(raw: string | null | undefined): string {
  if (!raw) return '无';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export default function AdminAccessPage() {
  const { can, loaded: accessLoaded } = useAdminAccess();
  const canManageRoles = !accessLoaded || can('roles.manage');
  const canReadAudit = !accessLoaded || can('audit.read');

  const sensitiveMfa = useAdminMfaAction();
  const policyMfa = useAdminMfaAction({ action: 'admin_mfa_policy' });

  const [roles, setRoles] = useState<Role[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [canManageSuperAdmin, setCanManageSuperAdmin] = useState(false);
  const [manageLoaded, setManageLoaded] = useState(false);
  const [manageError, setManageError] = useState('');

  const [selectedUser, setSelectedUser] = useState('');
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [savingRoles, setSavingRoles] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [roleMessage, setRoleMessage] = useState<{ type: 'success' | 'error'; text: string; authSetupHref?: string } | null>(null);

  const [createDrawerOpen, setCreateDrawerOpen] = useState(false);
  const [internalName, setInternalName] = useState('');
  const [internalEmail, setInternalEmail] = useState('');
  const [internalPassword, setInternalPassword] = useState('');
  const [internalRoleIds, setInternalRoleIds] = useState<string[]>([]);
  const [creatingUser, setCreatingUser] = useState(false);
  const [internalMessage, setInternalMessage] = useState<{ type: 'success' | 'error'; text: string; authSetupHref?: string } | null>(null);

  const [mfaSettings, setMfaSettings] = useState<MfaSettings | null>(null);
  const [mfaScenarios, setMfaScenarios] = useState<Record<string, boolean>>({});
  const [mfaWorking, setMfaWorking] = useState(false);
  const [mfaMessage, setMfaMessage] = useState<{ type: 'success' | 'error'; text: string; authSetupHref?: string } | null>(null);

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditQuery, setAuditQuery] = useState('');
  const [auditResource, setAuditResource] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState(20);
  const [auditTotal, setAuditTotal] = useState(0);
  const [inspectLog, setInspectLog] = useState<AuditLog | null>(null);

  const loadManage = useCallback(async () => {
    if (!canManageRoles) {
      setManageLoaded(false);
      return;
    }
    setManageError('');
    try {
      const [manageRes, mfaRes] = await Promise.all([
        fetch('/api/admin/access?view=manage', { cache: 'no-store' }),
        fetch('/api/admin/access?view=mfa-policy', { cache: 'no-store' }),
      ]);
      if (manageRes.ok) {
        const data = await manageRes.json();
        setRoles(data.roles || []);
        setUsers(data.users || []);
        setCanManageSuperAdmin(Boolean(data.canManageSuperAdmin));
        setManageLoaded(true);
      } else if (manageRes.status !== 403) {
        const body = await manageRes.json().catch(() => null) as { error?: unknown } | null;
        setManageError(adminErrorMessage(body?.error, { status: manageRes.status, fallback: '角色数据读取失败' }));
      }
      if (mfaRes.ok) {
        const data = (await mfaRes.json()) as MfaSettings;
        setMfaSettings(data);
        setMfaScenarios(data.scenarios || {});
      }
    } catch {
      setManageError('权限管理数据读取失败，请刷新重试。');
    }
  }, [canManageRoles]);

  const loadAudit = useCallback(async () => {
    if (!canReadAudit) {
      setLogs([]);
      return;
    }
    setAuditLoading(true);
    setAuditError('');
    try {
      const params = new URLSearchParams({ view: 'audit', page: String(auditPage), pageSize: String(auditPageSize) });
      if (auditResource) params.set('resource', auditResource);
      if (auditQuery.trim()) params.set('q', auditQuery.trim());
      const res = await fetch(`/api/admin/access?${params}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null) as {
        logs?: AuditLog[];
        total?: number;
        pageCount?: number;
        error?: unknown;
      } | null;
      if (!res.ok) {
        if (res.status !== 403) {
          setAuditError(adminErrorMessage(data?.error, { status: res.status, fallback: '审计记录读取失败' }));
        }
        return;
      }
      setLogs(data?.logs || []);
      setAuditTotal(data?.total ?? (data?.logs?.length ?? 0));
    } catch {
      setAuditError('审计记录读取失败，请刷新重试。');
    } finally {
      setAuditLoading(false);
    }
  }, [canReadAudit, auditPage, auditPageSize, auditResource, auditQuery]);

  useEffect(() => {
    if (!accessLoaded) return;
    void loadManage();
  }, [accessLoaded, loadManage]);

  useEffect(() => {
    if (!accessLoaded) return;
    void loadAudit();
  }, [accessLoaded, loadAudit]);

  const superAdminRoleId = useMemo(
    () => roles.find((role) => role.key === 'super_admin')?.id ?? null,
    [roles],
  );

  const selectedAdminUser = useMemo(
    () => users.find((user) => user.id === selectedUser) ?? null,
    [users, selectedUser],
  );

  const selectedIsLockedSuperAdmin = useMemo(() => {
    if (!selectedAdminUser || canManageSuperAdmin || !superAdminRoleId) return false;
    return selectedAdminUser.adminRoleAssignments.some((a) => a.roleId === superAdminRoleId);
  }, [selectedAdminUser, canManageSuperAdmin, superAdminRoleId]);

  useEffect(() => {
    setRoleIds(selectedAdminUser?.adminRoleAssignments.map((item) => item.roleId) || []);
    setRoleMessage(null);
  }, [selectedAdminUser]);

  const executeRoleSave = async () => {
    if (!selectedUser) return;
    setSavingRoles(true);
    setRoleMessage(null);
    try {
      const mfaResult = await sensitiveMfa.runWithMfa(async (grantToken) => {
        const response = await fetch('/api/admin/access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: selectedUser,
            roleIds,
            reason: '后台角色设置',
            ...(grantToken ? { grantToken } : {}),
          }),
        });
        const data = await response.json().catch(() => ({})) as { error?: unknown };
        return { status: response.status, error: data.error, ok: response.ok };
      });
      if (mfaResult.kind === 'cancelled' || mfaResult.kind === 'busy') return;
      if (mfaResult.kind === 'authenticator-required') {
        setRoleMessage({ type: 'error', text: mfaResult.message, authSetupHref: mfaResult.href });
        return;
      }
      if (mfaResult.response.ok) {
        setRoleMessage({
          type: 'success',
          text: roleIds.length === 0 ? '已清空管理角色并降级为普通用户。' : '角色保存成功，相关会话权限已同步。',
        });
        await Promise.all([loadManage(), loadAudit()]);
      } else {
        setRoleMessage({
          type: 'error',
          text: adminErrorMessage(mfaResult.response.error, { status: mfaResult.response.status, fallback: '角色保存失败' }),
        });
      }
    } finally {
      setSavingRoles(false);
    }
  };

  const handleSaveRolesClick = () => {
    if (!selectedUser || selectedIsLockedSuperAdmin) return;
    if (roleIds.length === 0) {
      setConfirmClearOpen(true);
      return;
    }
    void executeRoleSave();
  };

  const createInternalUser = async () => {
    setInternalMessage(null);
    if (!internalName.trim() || !internalEmail.trim() || internalPassword.length < PASSWORD_MIN_LENGTH || internalRoleIds.length === 0) {
      setInternalMessage({ type: 'error', text: `请填写姓名、邮箱、至少 ${PASSWORD_MIN_LENGTH} 位密码并选择管理角色。` });
      return;
    }
    setCreatingUser(true);
    try {
      const mfaResult = await sensitiveMfa.runWithMfa(async (grantToken) => {
        const response = await fetch('/api/admin/access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            view: 'create-internal-user',
            name: internalName.trim(),
            email: internalEmail.trim(),
            password: internalPassword,
            roleIds: internalRoleIds,
            ...(grantToken ? { grantToken } : {}),
          }),
        });
        const data = await response.json().catch(() => ({})) as { user?: { email?: string }; error?: unknown };
        return { status: response.status, error: data.error, ok: response.ok, email: data.user?.email };
      });
      if (mfaResult.kind === 'cancelled' || mfaResult.kind === 'busy') return;
      if (mfaResult.kind === 'authenticator-required') {
        setInternalMessage({ type: 'error', text: mfaResult.message, authSetupHref: mfaResult.href });
        return;
      }
      if (!mfaResult.response.ok) {
        setInternalMessage({
          type: 'error',
          text: adminErrorMessage(mfaResult.response.error, { status: mfaResult.response.status, fallback: '内部用户创建失败' }),
        });
        return;
      }
      setInternalName('');
      setInternalEmail('');
      setInternalPassword('');
      setInternalRoleIds([]);
      setInternalMessage({ type: 'success', text: `内部用户 ${mfaResult.response.email || ''} 创建成功。` });
      await Promise.all([loadManage(), loadAudit()]);
    } finally {
      setCreatingUser(false);
    }
  };

  const saveMfaSettings = async () => {
    if (!mfaSettings?.available || mfaWorking) return;
    setMfaWorking(true);
    setMfaMessage(null);
    try {
      const mfaResult = await policyMfa.runWithMfa(async (grantToken) => {
        const response = await fetch('/api/admin/access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            view: 'mfa-policy',
            scenarios: mfaScenarios,
            ...(grantToken ? { grantToken } : {}),
          }),
        });
        const data = await response.json().catch(() => null) as { scenarios?: Record<string, boolean>; error?: unknown } | null;
        return { status: response.status, error: data?.error, ok: response.ok, scenarios: data?.scenarios };
      });
      if (mfaResult.kind === 'cancelled' || mfaResult.kind === 'busy') return;
      if (mfaResult.kind === 'authenticator-required') {
        setMfaMessage({ type: 'error', text: mfaResult.message, authSetupHref: mfaResult.href });
        return;
      }
      if (!mfaResult.response.ok) {
        setMfaMessage({
          type: 'error',
          text: adminErrorMessage(mfaResult.response.error, { status: mfaResult.response.status, fallback: '安全规则保存失败。' }),
        });
        return;
      }
      if (mfaResult.response.scenarios) setMfaScenarios(mfaResult.response.scenarios);
      setMfaMessage({ type: 'success', text: '安全规则已保存。' });
      await Promise.all([loadManage(), loadAudit()]);
    } finally {
      setMfaWorking(false);
    }
  };

  const toggleMfaScenario = (id: string) => {
    if (!mfaSettings?.available || mfaWorking) return;
    setMfaScenarios((current) => ({ ...current, [id]: !current[id] }));
    setMfaMessage(null);
  };

  const assignableRoles = roles.filter((role) => canManageSuperAdmin || role.key !== 'super_admin');
  const mfaProtection = mfaSettings
    ? getAdminMfaProtectionView({ available: mfaSettings.available, enabled: mfaSettings.enabled })
    : null;
  const mfaScenariosEnforced = mfaProtection?.scenariosEnforced ?? false;

  const badgeTone = mfaProtection?.tone === 'on'
    ? uiSurfaces.semantic.badge.success
    : mfaProtection?.tone === 'off'
      ? uiSurfaces.semantic.badge.warning
      : uiSurfaces.semantic.badge.default;

  return (
    <div className="space-y-8">
      <AdminPageHeader
        title="权限与审计"
        description="管理内部后台账号、角色授权、双因素认证规则与全站管理员操作审计日志。"
        primaryAction={canManageRoles && manageLoaded ? {
          label: '创建内部用户',
          onClick: () => {
            setInternalMessage(null);
            setCreateDrawerOpen(true);
          },
        } : undefined}
      />

      {manageError && <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>{manageError}</p>}

      {accessLoaded && !canManageRoles && !canReadAudit && (
        <div role="status" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-4 text-sm ${uiSurfaces.statusWarning}`}>
          当前账号缺少角色管理（`roles.manage`）与审计查看（`audit.read`）权限。
        </div>
      )}

      {canManageRoles && manageLoaded && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className={`text-lg font-medium ${uiSurfaces.titleText}`}>管理角色分配</h2>
              <p className={`mt-0.5 text-sm ${uiSurfaces.textSecondary}`}>选择内部账号并勾选其后台角色；清空所有角色会将账号降级为普通用户并失效现有登录。</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setInternalMessage(null);
                setCreateDrawerOpen(true);
              }}
              className={`inline-flex items-center gap-2 px-3 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
            >
              <UserPlus className="h-4 w-4" />
              创建内部用户
            </button>
          </div>

          <div className={`grid gap-4 rounded-[var(--brand-border-radius-lg)] p-4 lg:grid-cols-[280px_1fr] ${uiSurfaces.panel}`}>
            <div className="space-y-2">
              <label className={`block text-sm font-medium ${uiSurfaces.titleText}`} htmlFor="admin-user">管理账户</label>
              <select
                id="admin-user"
                value={selectedUser}
                onChange={(event) => setSelectedUser(event.target.value)}
                className={`w-full px-3 py-2 text-sm ${uiSurfaces.input} ${workbenchControl}`}
              >
                <option value="">选择账户</option>
                {users.map((user) => <option key={user.id} value={user.id}>{user.name || user.email} · {user.email}</option>)}
              </select>
              {selectedIsLockedSuperAdmin && (
                <p className={`rounded-lg px-3 py-2 text-xs ${uiSurfaces.statusWarning}`}>
                  该账号持有超级管理员角色，仅超级管理员本人可调整或移除其权限。
                </p>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {assignableRoles.map((role) => {
                const disabled = !selectedUser || selectedIsLockedSuperAdmin;
                const checked = roleIds.includes(role.id);
                return (
                  <label
                    key={role.id}
                    className={`flex min-h-11 gap-3 rounded-lg border p-4 transition-colors ${
                      disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                    } ${checked ? `${workbenchSelected} border-[var(--focus-ring)]` : `${uiSurfaces.panel} ${uiSurfaces.text}`}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={(event) => setRoleIds((current) => (event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id)))}
                      className="mt-1 h-4 w-4 shrink-0"
                    />
                    <span>
                      <span className={`block text-sm font-medium ${uiSurfaces.titleText}`}>{role.name}</span>
                      <span className={`mt-1 block text-xs leading-5 ${uiSurfaces.textSecondary}`}>{role.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveRolesClick}
              disabled={!selectedUser || selectedIsLockedSuperAdmin || savingRoles}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
            >
              <Save className="h-4 w-4" />
              保存角色
            </button>
            {roleMessage && (
              <p
                role={roleMessage.type === 'error' ? 'alert' : 'status'}
                className={`rounded-lg px-3 py-2 text-sm ${roleMessage.type === 'error' ? uiSurfaces.statusError : uiSurfaces.statusSuccess}`}
              >
                {roleMessage.text}
                {roleMessage.authSetupHref && (
                  <>
                    {' '}
                    <Link href={roleMessage.authSetupHref} className="font-medium underline underline-offset-2">
                      前往绑定
                    </Link>
                  </>
                )}
              </p>
            )}
          </div>
        </section>
      )}

      {mfaSettings && mfaProtection && canManageRoles && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className={`flex items-center gap-2 text-lg font-medium ${uiSurfaces.titleText}`}>
                <LockKeyhole className={`h-5 w-5 ${uiSurfaces.textInteractive}`} />
                管理员双因素认证设置
              </h2>
              <p className={`mt-1 text-sm leading-6 ${uiSurfaces.textSecondary}`}>{mfaProtection.hint}</p>
            </div>
            <span className={badgeTone}>{mfaProtection.badge}</span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {mfaSettings.groups.map((group) => {
              const enabledCount = group.items.filter((item) => mfaScenarios[item.id]).length;
              return (
                <section key={group.id} className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{group.title}</h3>
                      <p className={`mt-1 text-xs leading-5 ${uiSurfaces.textSecondary}`}>{group.summary}</p>
                    </div>
                    <span className={`shrink-0 text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                      {formatAdminMfaScenarioCount(enabledCount, mfaScenariosEnforced)}
                    </span>
                  </div>
                  <div className="mt-3 divide-y divide-[var(--surface-border)]">
                    {group.items.map((item) => {
                      const on = Boolean(mfaScenarios[item.id]);
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                          <div className="min-w-0">
                            <p className={`text-sm ${uiSurfaces.titleText}`}>{item.label}</p>
                            <p className={`mt-0.5 text-xs ${uiSurfaces.textSecondary}`}>{item.detail}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => toggleMfaScenario(item.id)}
                            disabled={mfaWorking || !mfaSettings.available}
                            aria-pressed={on}
                            aria-label={`${item.label}是否需要再次验证`}
                            className={`inline-flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs font-medium ${workbenchControl} ${
                              on ? `${uiSurfaces.buttonPrimary} ${workbenchPrimaryHover}` : uiSurfaces.button
                            }`}
                          >
                            {on ? '已启用验证' : '未开启'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>

          <section className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
            <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>登录与操作总策略</h3>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                ['管理员登录', mfaSettings.policySummary.adminLogin],
                ['普通用户登录', mfaSettings.policySummary.userLogin],
                ['敏感操作', mfaSettings.policySummary.sensitiveOperations],
                ['一般操作', mfaSettings.policySummary.ordinaryOperations],
                ['安全规则调整', mfaSettings.policySummary.adjustment],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-[var(--surface-muted)] px-3 py-3">
                  <p className={`text-xs ${uiSurfaces.mutedText}`}>{label}</p>
                  <p className={`mt-1 text-sm font-medium ${uiSurfaces.titleText}`}>{value}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {mfaMessage ? (
              <p
                role={mfaMessage.type === 'error' ? 'alert' : 'status'}
                className={`rounded-lg px-3 py-2 text-sm ${mfaMessage.type === 'error' ? uiSurfaces.statusError : uiSurfaces.statusSuccess}`}
              >
                {mfaMessage.text}
                {mfaMessage.authSetupHref && (
                  <>
                    {' '}
                    <Link href={mfaMessage.authSetupHref} className="font-medium underline underline-offset-2">
                      前往安全中心
                    </Link>
                  </>
                )}
              </p>
            ) : <span />}
            <button
              type="button"
              onClick={() => void saveMfaSettings()}
              disabled={mfaWorking || !mfaSettings.available}
              className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
            >
              <Save className="h-4 w-4" />
              保存安全规则
            </button>
          </div>
        </section>
      )}

      {canReadAudit && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <History className={`h-5 w-5 ${uiSurfaces.textInteractive}`} />
            <h2 className={`text-lg font-medium ${uiSurfaces.titleText}`}>审计记录</h2>
          </div>

          <AdminFilterBar
            value={auditQuery}
            onSearch={(next) => { setAuditQuery(next); setAuditPage(1); }}
            placeholder="搜索操作人邮箱、动作、对象或原因"
            groups={[{
              id: 'resource',
              label: '资源模块',
              value: auditResource,
              options: RESOURCE_OPTIONS,
              onChange: (next) => { setAuditResource(next); setAuditPage(1); },
            }]}
            onReset={() => { setAuditQuery(''); setAuditResource(''); setAuditPage(1); }}
          />

          {auditError && <p role="alert" className={`rounded-[var(--brand-border-radius-lg)] px-4 py-3 text-sm ${uiSurfaces.statusError}`}>{auditError}</p>}

          <div className={`dv-admin-scroll rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`} role="region" aria-label="审计记录表格，可横向滚动" tabIndex={0}>
            <table className="w-full min-w-[820px] text-left text-[length:var(--type-body)] tabular-nums">
              <thead className={`border-b border-[var(--surface-border)] bg-[var(--surface-muted)] text-xs ${uiSurfaces.mutedText}`}>
                <tr>
                  <th scope="col" className="dv-sticky-col px-3 py-3">时间</th>
                  <th scope="col" className="px-4 py-3">操作人</th>
                  <th scope="col" className="px-4 py-3">操作</th>
                  <th scope="col" className="px-4 py-3">资源</th>
                  <th scope="col" className="px-4 py-3">对象</th>
                  <th scope="col" className="px-4 py-3">原因</th>
                  <th scope="col" className="px-4 py-3 text-right">详情</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--surface-border)]">
                {!auditLoading && logs.length === 0 && (
                  <tr>
                    <td colSpan={7} className={`px-4 py-10 text-center ${uiSurfaces.mutedText}`}>暂无符合条件的审计记录</td>
                  </tr>
                )}
                {logs.map((log) => (
                  <tr key={log.id}>
                    <th scope="row" className="dv-sticky-col px-3 py-3 text-left font-normal">
                      <span className="block w-[clamp(5rem,25vw,9rem)]">{new Date(log.createdAt).toLocaleString('zh-CN')}</span>
                    </th>
                    <td className={`px-4 py-3 ${uiSurfaces.titleText}`}>{log.actorEmail || '系统'}</td>
                    <td className={`px-4 py-3 ${uiSurfaces.text}`}>{log.action}</td>
                    <td className={`px-4 py-3 ${uiSurfaces.textSecondary}`}>{log.resource}</td>
                    <td className={`px-4 py-3 ${uiSurfaces.textSecondary}`}>
                      {log.targetType}{log.targetId ? ` · ${log.targetId}` : ''}
                    </td>
                    <td className={`px-4 py-3 ${uiSurfaces.textSecondary}`}>{log.reason || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectLog(log)}
                        className={`inline-flex items-center px-3 py-1.5 text-xs ${uiSurfaces.button} ${workbenchControl}`}
                      >
                        查看变更
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <AdminPagination
            page={auditPage}
            pageSize={auditPageSize}
            total={auditTotal}
            onPageChange={setAuditPage}
            onPageSizeChange={(nextSize, nextPage) => {
              setAuditPageSize(nextSize);
              setAuditPage(nextPage);
            }}
          />
        </section>
      )}

      <AdminDrawer
        open={createDrawerOpen}
        onClose={() => setCreateDrawerOpen(false)}
        title="创建内部用户"
        subtitle="创建后自动加入管理员列表，并按所选角色赋予权限。"
      >
        <div className="space-y-4">
          <label className={`block text-sm ${uiSurfaces.titleText}`}>
            姓名
            <input
              value={internalName}
              onChange={(event) => setInternalName(event.target.value)}
              className={`mt-1 w-full px-3 py-2 text-sm ${uiSurfaces.input} ${workbenchControl}`}
              placeholder="内部用户姓名"
            />
          </label>
          <label className={`block text-sm ${uiSurfaces.titleText}`}>
            邮箱
            <input
              type="email"
              value={internalEmail}
              onChange={(event) => setInternalEmail(event.target.value)}
              className={`mt-1 w-full px-3 py-2 text-sm ${uiSurfaces.input} ${workbenchControl}`}
              placeholder="name@example.com"
            />
          </label>
          <label className={`block text-sm ${uiSurfaces.titleText}`}>
            初始密码
            <input
              type="password"
              minLength={PASSWORD_MIN_LENGTH}
              value={internalPassword}
              onChange={(event) => setInternalPassword(event.target.value)}
              className={`mt-1 w-full px-3 py-2 text-sm ${uiSurfaces.input} ${workbenchControl}`}
              placeholder={`至少 ${PASSWORD_MIN_LENGTH} 位`}
            />
          </label>
          <div className="space-y-2 text-sm">
            <p className={`font-medium ${uiSurfaces.titleText}`}>管理角色</p>
            <div className="grid gap-2">
              {assignableRoles.map((role) => (
                <label
                  key={role.id}
                  className={`flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5 ${
                    internalRoleIds.includes(role.id) ? `${workbenchSelected} border-[var(--focus-ring)]` : `${uiSurfaces.panel} ${uiSurfaces.text}`
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={internalRoleIds.includes(role.id)}
                    onChange={(event) => setInternalRoleIds((current) => (event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id)))}
                    className="mt-1 h-4 w-4 shrink-0"
                  />
                  <span>
                    <span className={`block font-medium ${uiSurfaces.titleText}`}>{role.name}</span>
                    <span className={`mt-0.5 block text-xs leading-5 ${uiSurfaces.textSecondary}`}>{role.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
          {internalMessage && (
            <p role={internalMessage.type === 'error' ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-sm ${internalMessage.type === 'error' ? uiSurfaces.statusError : uiSurfaces.statusSuccess}`}>
              {internalMessage.text}
              {internalMessage.authSetupHref && (
                <>
                  {' '}
                  <Link href={internalMessage.authSetupHref} className="font-medium underline underline-offset-2">
                    前往绑定
                  </Link>
                </>
              )}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateDrawerOpen(false)}
              className={`px-4 py-2 text-sm ${uiSurfaces.button} ${workbenchControl}`}
            >
              关闭
            </button>
            <button
              type="button"
              onClick={() => void createInternalUser()}
              disabled={creatingUser}
              className={`px-4 py-2 text-sm font-medium ${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`}
            >
              确认创建
            </button>
          </div>
        </div>
      </AdminDrawer>

      <AdminDrawer
        open={inspectLog !== null}
        onClose={() => setInspectLog(null)}
        title={inspectLog ? `审计详情 · ${inspectLog.action}` : '审计详情'}
        subtitle={inspectLog ? `${inspectLog.actorEmail || '系统'} · ${new Date(inspectLog.createdAt).toLocaleString('zh-CN')}` : undefined}
      >
        {inspectLog && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--surface-muted)] p-3">
              <div>
                <p className={`text-xs ${uiSurfaces.mutedText}`}>资源模块</p>
                <p className={uiSurfaces.titleText}>{inspectLog.resource}</p>
              </div>
              <div>
                <p className={`text-xs ${uiSurfaces.mutedText}`}>操作对象</p>
                <p className={`break-all ${uiSurfaces.titleText}`}>{inspectLog.targetType}{inspectLog.targetId ? ` · ${inspectLog.targetId}` : ''}</p>
              </div>
              <div className="col-span-2">
                <p className={`text-xs ${uiSurfaces.mutedText}`}>操作原因</p>
                <p className={uiSurfaces.titleText}>{inspectLog.reason || '—'}</p>
              </div>
            </div>
            <div>
              <p className={`mb-1 text-xs font-medium ${uiSurfaces.textSecondary}`}>变更前 (beforeData)</p>
              <pre className={`max-h-56 overflow-auto rounded-lg bg-[var(--surface-muted)] p-3 text-xs ${uiSurfaces.text}`}>{prettyAuditJson(inspectLog.beforeData)}</pre>
            </div>
            <div>
              <p className={`mb-1 text-xs font-medium ${uiSurfaces.textSecondary}`}>变更后 (afterData)</p>
              <pre className={`max-h-56 overflow-auto rounded-lg bg-[var(--surface-muted)] p-3 text-xs ${uiSurfaces.text}`}>{prettyAuditJson(inspectLog.afterData)}</pre>
            </div>
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={confirmClearOpen}
        title="确认清空全部管理角色？"
        description="未分配任何管理角色时，该账号将降级为普通客户并立即注销当前全部后台会话。"
        tone="danger"
        confirmLabel="确认清空并降级"
        loading={savingRoles}
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setConfirmClearOpen(false);
          void executeRoleSave();
        }}
      />

      {sensitiveMfa.mfaDialog}
      {policyMfa.mfaDialog}
    </div>
  );
}
