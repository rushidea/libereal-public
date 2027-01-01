'use client';

import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { formatBluePointsFromCents } from '@/lib/points';
import { workbenchCompactControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { UserListRow } from './types';
import {
  creditStatusLabels,
  formatCompactDate,
  formatUserDate,
  formatUserMoney,
  roleLabels,
  StatusDotBadge,
  UserBadge,
  userLabel,
  UserStatusBadges,
} from './user-display';

export type UserDetailTab = 'profile' | 'tier' | 'credit' | 'organization';
export type UserQuickAction =
  | 'approve'
  | 'reject'
  | 'freeze'
  | 'unfreeze'
  | 'blacklist'
  | 'unblacklist'
  | 'deactivate'
  | 'reactivate';

type UsersTableProps = {
  users: UserListRow[];
  canSelect: boolean;
  canReadCredit: boolean;
  canReadSpend: boolean;
  canWriteCustomers?: boolean;
  actorId?: string;
  selectableIds: readonly string[];
  selected: ReadonlySet<string>;
  loading: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
  onTogglePage: () => void;
  onOpen: (id: string, tab?: UserDetailTab) => void;
  onQuickAction?: (user: UserListRow, action: UserQuickAction) => void;
};

const checkbox = `size-4 shrink-0 rounded accent-[var(--brand-color-primary)] disabled:opacity-50 ${uiSurfaces.focusRing}`;
const columnClass = 'min-w-0 space-y-0.5 md:px-3 md:py-2.5';
const columns = ['用户', '账号状态', '等级与24月消费', '账期授信', '组织与模板', '积分与活跃', '操作'] as const;

function ShortText({ value, title, className = '' }: { value: string | null | undefined; title?: string; className?: string }) {
  const text = value?.trim() || '—';
  return <div title={title ?? text} className={`max-w-full truncate ${className}`}>{text}</div>;
}

function UserCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td role="cell" className={columnClass}>
      <div className={`text-xs md:hidden ${uiSurfaces.textSecondary}`}>{label}</div>
      {children}
    </td>
  );
}

function shouldIgnoreRowClick(target: EventTarget | null) {
  return target instanceof Element
    && Boolean(target.closest('button, a, input, select, label, [role="menu"], [role="menuitem"]'));
}

export function UsersTable({
  users,
  canSelect,
  canReadCredit,
  canReadSpend,
  canWriteCustomers = false,
  actorId,
  selectableIds,
  selected,
  loading,
  disabled,
  onToggle,
  onTogglePage,
  onOpen,
  onQuickAction,
}: UsersTableProps) {
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selected.has(id));
  const someSelected = selectableIds.some(id => selected.has(id));
  const secondary = `text-xs ${uiSurfaces.textSecondary}`;

  useEffect(() => {
    if (!openMenuUserId) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpenMenuUserId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuUserId(null);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuUserId]);

  if (users.length === 0) {
    return (
      <p role="status" className={`rounded-brand-lg p-8 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
        {loading ? '正在加载用户…' : '没有符合条件的用户'}
      </p>
    );
  }

  return (
    <div className={`min-w-0 overflow-x-auto rounded-brand-lg ${uiSurfaces.panel} ${uiSurfaces.focusRing}`} tabIndex={0} role="region" aria-label="用户列表" aria-busy={loading}>
      <table role="table" aria-label="用户" className={`w-full text-left text-[13px] max-md:block md:min-w-[64rem] md:table-fixed ${uiSurfaces.text}`}>
        <thead role="rowgroup" className={`sticky top-0 z-10 text-xs font-medium ${uiSurfaces.textSecondary} ${uiSurfaces.toolbar} ${canSelect ? 'max-md:block' : 'max-md:sr-only'}`}>
          <tr role="row" className="max-md:block">
            {canSelect && (
              <th role="columnheader" scope="col" className="w-10 px-3 py-2.5 max-md:block max-md:w-auto">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox" className={checkbox} checked={allSelected} onChange={onTogglePage}
                    ref={element => { if (element) element.indeterminate = !allSelected && someSelected; }}
                    disabled={disabled || selectableIds.length === 0} aria-label="选择本页用户"
                  />
                  <span className="md:sr-only">选择本页用户</span>
                </label>
              </th>
            )}
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[23%]">用户</th>
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[11%]">账号状态</th>
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[13%]">等级与24月消费</th>
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[13%]">账期授信</th>
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[16%]">组织与模板</th>
            <th role="columnheader" scope="col" className="px-3 py-2.5 font-medium max-md:sr-only md:w-[14%]">积分与活跃</th>
            <th role="columnheader" scope="col" className={`px-3 py-2.5 text-right font-medium max-md:sr-only md:sticky md:right-0 md:z-10 md:w-[116px] md:border-l md:border-[var(--line-subtle)] ${uiSurfaces.toolbar}`}>
              {columns[6]}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-[var(--line-subtle)] max-md:block">
          {users.map((user, rowIndex) => {
            const name = user.name?.trim() || user.email;
            const role = userLabel(roleLabels, user.role);
            const institution = [user.institutionName || user.school || user.institution, user.institutionUnit || user.college].filter(Boolean).join(' · ');
            const isSelected = selectableIds.includes(user.id) && selected.has(user.id);
            const account = user.creditAccount;
            const creditTone = account?.status === 'paused' || account?.status === 'overdue_hold' ? 'error' : account?.status === 'credit_limited' ? 'warning' : 'default';
            const template = user.sourceTemplateName ?? (user.sourceTemplateId ? '模板已不可用' : '未分配模板');
            const approval = user.approvalStatus || (user.isNewUser ? 'pending' : 'approved');
            const canReview = approval === 'pending' && !user.deactivatedAt && user.registrationStage !== 'email_verified' && canWriteCustomers;
            const canMutateCustomer = Boolean(onQuickAction && canWriteCustomers && user.role !== 'admin' && user.id !== actorId);
            const pendingRebate = user.pendingRebatePoints ?? 0;
            const pointsSummary = `绿 ${user.rebatePoints ?? 0}${pendingRebate > 0 ? ` (+${pendingRebate}待)` : ''} · 蓝 ${formatBluePointsFromCents(user.cashWalletCents ?? 0)}`;
            const pointsTitle = `绿色积分：可用 ${user.rebatePoints ?? 0} 绿分 · 待解冻 ${pendingRebate} 绿分；蓝色积分：${formatBluePointsFromCents(user.cashWalletCents ?? 0)} 蓝分`;
            const menuOpen = openMenuUserId === user.id;
            const flipMenuUp = users.length > 3 && rowIndex >= users.length - 2;
            const stickyCellSurface = isSelected
              ? 'md:bg-[var(--surface-active)]'
              : 'md:bg-[var(--brand-color-bg-container)] md:group-hover:bg-[var(--surface-hover)]';

            const handleRowClick = (event: MouseEvent<HTMLTableRowElement>) => {
              if (disabled || shouldIgnoreRowClick(event.target)) return;
              onOpen(user.id);
            };

            return (
              <tr
                role="row"
                key={user.id}
                onClick={handleRowClick}
                className={`group relative cursor-pointer align-top transition-colors hover:bg-[var(--surface-hover)] max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4 ${isSelected ? 'bg-[var(--surface-active)]' : ''}`}
              >
                {canSelect && (
                  <td role="cell" className="max-md:absolute max-md:start-4 max-md:top-4 md:px-3 md:py-3">
                    <input
                      type="checkbox" className={checkbox} checked={isSelected} aria-label={`选择 ${name}`}
                      disabled={disabled || !selectableIds.includes(user.id)} onChange={() => onToggle(user.id)}
                    />
                  </td>
                )}
                <th role="rowheader" scope="row" className={`${columnClass} text-left font-normal max-md:col-span-2 ${canSelect ? 'max-md:ps-8' : ''}`}>
                  <div className="flex min-w-0 items-center gap-1.5">
                    <button
                      type="button" title={name} onClick={() => onOpen(user.id)} disabled={disabled}
                      className={`max-w-full min-w-0 truncate rounded-sm text-left font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                    >{name}</button>
                    {user.role === 'admin' && (
                      <UserBadge tone="info">
                        <span title={role} className="truncate">{role}</span>
                      </UserBadge>
                    )}
                  </div>
                  <div className={`flex min-w-0 items-center gap-1.5 ${secondary}`}>
                    <span title={user.email} className="min-w-0 max-w-full truncate">{user.email}</span>
                    {user.phone && (
                      <>
                        <span aria-hidden="true" className="shrink-0 opacity-60">·</span>
                        <span title={user.phone} className="min-w-0 max-w-full truncate tabular-nums">{user.phone}</span>
                      </>
                    )}
                  </div>
                  {(institution || user.piLab) && (
                    <ShortText
                      value={[institution, user.piLab ? `PI:${user.piLab}` : ''].filter(Boolean).join(' · ')}
                      title={institution || `PI：${user.piLab}`}
                      className={`text-[11px] ${uiSurfaces.mutedText}`}
                    />
                  )}
                </th>

                <UserCell label="账号状态">
                  <UserStatusBadges user={user} compact />
                </UserCell>

                <UserCell label="等级与24月消费">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <UserBadge tone="info">{user.tier || '—'}</UserBadge>
                    <span className="font-medium tabular-nums">{formatUserMoney(canReadSpend ? user.spend24m : null)}</span>
                  </div>
                  {user.tierBelowSince && (
                    <div
                      title={`12个月保级进度 ${user.retentionMonthsElapsed}/12 · 剩 ${user.retentionMonthsRemaining} 个月`}
                      className="text-[11px] tabular-nums text-[var(--brand-color-warning-text)]"
                    >
                      保级进度 {user.retentionMonthsElapsed}/12 · 剩{user.retentionMonthsRemaining}月
                    </div>
                  )}
                </UserCell>

                <UserCell label="账期授信">
                  {!canReadCredit ? <span className={secondary}>需要财务权限</span> : account ? (
                    <>
                      <StatusDotBadge tone={creditTone} title={`已用 ${formatUserMoney(account.usedAmount)} / 额度 ${formatUserMoney(account.effectiveLimit)}`}>
                        {userLabel(creditStatusLabels, account.status)}
                      </StatusDotBadge>
                      <div className={`truncate tabular-nums ${secondary}`} title={`已用 ${formatUserMoney(account.usedAmount)} · 额度 ${formatUserMoney(account.effectiveLimit)}`}>
                        已用 {formatUserMoney(account.usedAmount)} / {formatUserMoney(account.effectiveLimit)}
                      </div>
                    </>
                  ) : <span className={secondary}>未开通</span>}
                  {canReadCredit && user.overdueBalance != null && user.overdueBalance > 0 && (
                    <div className="text-[11px] font-medium tabular-nums text-[var(--brand-color-error-text)]">
                      逾期 {formatUserMoney(user.overdueBalance)}
                    </div>
                  )}
                </UserCell>

                <UserCell label="组织与模板">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ShortText value={user.organization?.name || '—'} title={user.organization?.name || '暂无组织'} />
                    {user.isOrganizationLeader && <UserBadge tone="info">负责人</UserBadge>}
                  </div>
                  <div className={`flex min-w-0 items-center gap-1.5 ${secondary}`}>
                    {user.group?.name && (
                      <>
                        <span title={user.group.name} className="min-w-0 max-w-full truncate">{user.group.name}</span>
                        <span aria-hidden="true" className="shrink-0 opacity-60">·</span>
                      </>
                    )}
                    <span title={template} className="min-w-0 max-w-full truncate">{template}</span>
                  </div>
                </UserCell>

                <UserCell label="积分与活跃">
                  <div className="truncate font-medium tabular-nums" title={pointsTitle}>
                    {pointsSummary}
                  </div>
                  <ShortText
                    value={user.lastLoginAt ? formatCompactDate(user.lastLoginAt) : `注册 ${formatCompactDate(user.createdAt)}`}
                    title={user.lastLoginAt ? `最近活跃：${formatUserDate(user.lastLoginAt)}` : `注册时间：${formatUserDate(user.createdAt)}`}
                    className={`${secondary} tabular-nums`}
                  />
                </UserCell>

                <td
                  role="cell"
                  className={`max-md:col-span-2 md:sticky md:right-0 md:border-l md:border-[var(--line-subtle)] md:px-2.5 md:py-2.5 ${stickyCellSurface} ${menuOpen ? 'z-20' : 'z-[1]'}`}
                >
                  <div
                    ref={menuOpen ? menuContainerRef : undefined}
                    className="relative flex items-center justify-end gap-1"
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onOpen(user.id, 'profile')}
                      className={`${canReview ? uiSurfaces.buttonPrimary : uiSurfaces.button} ${workbenchCompactControl} px-2.5 text-xs`}
                    >
                      {canReview ? '审核' : '详情'}
                    </button>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label="更多操作"
                      title={`更多操作 (${name})`}
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      onClick={() => setOpenMenuUserId((current) => (current === user.id ? null : user.id))}
                      className={`inline-flex items-center justify-center rounded-[var(--brand-border-radius)] px-2 ${uiSurfaces.buttonGhost} ${workbenchCompactControl}`}
                    >
                      <MoreHorizontal size={16} aria-hidden="true" />
                    </button>

                    {menuOpen && (
                      <div
                        role="menu"
                        aria-label={`${name} 更多操作`}
                        className={`libereal-popover-enter absolute end-0 z-30 w-44 rounded-[var(--brand-border-radius-lg)] p-1.5 text-xs ${uiSurfaces.modal} ${
                          flipMenuUp ? 'bottom-full mb-1' : 'top-full mt-1'
                        }`}
                      >
                        <button
                          type="button" role="menuitem"
                          onClick={() => { setOpenMenuUserId(null); onOpen(user.id, 'profile'); }}
                          className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                        >
                          编辑资料
                        </button>
                        <button
                          type="button" role="menuitem"
                          onClick={() => { setOpenMenuUserId(null); onOpen(user.id, 'tier'); }}
                          className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                        >
                          调整等级与积分
                        </button>
                        <button
                          type="button" role="menuitem"
                          onClick={() => { setOpenMenuUserId(null); onOpen(user.id, 'credit'); }}
                          className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                        >
                          管理账期授信
                        </button>
                        <button
                          type="button" role="menuitem"
                          onClick={() => { setOpenMenuUserId(null); onOpen(user.id, 'organization'); }}
                          className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                        >
                          组织与价格模板
                        </button>

                        {canMutateCustomer && onQuickAction && (
                          <>
                            <div className={`my-1 border-t ${uiSurfaces.border}`} />
                            {user.kycStatus === 'pending' && !user.deactivatedAt && (
                              <button
                                type="button" role="menuitem"
                                onClick={() => { setOpenMenuUserId(null); onOpen(user.id, 'profile'); }}
                                className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left text-[var(--brand-color-warning-text)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                              >
                                核验身份认证
                              </button>
                            )}
                            {approval === 'pending' && !user.deactivatedAt && (
                              <>
                                <button
                                  type="button" role="menuitem"
                                  disabled={user.registrationStage === 'email_verified'}
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    if (user.kycStatus === 'pending') {
                                      onOpen(user.id, 'profile');
                                    } else {
                                      onQuickAction(user, 'approve');
                                    }
                                  }}
                                  className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left text-[var(--brand-color-success-text)] hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${uiSurfaces.focusRing}`}
                                >
                                  {user.kycStatus === 'pending' ? '查看照片并审批' : '通过审核'}
                                </button>
                                <button
                                  type="button" role="menuitem"
                                  onClick={() => { setOpenMenuUserId(null); onQuickAction(user, 'reject'); }}
                                  className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left text-[var(--brand-color-error-text)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                                >
                                  拒绝审核
                                </button>
                              </>
                            )}
                            <button
                              type="button" role="menuitem"
                              onClick={() => { setOpenMenuUserId(null); onQuickAction(user, user.isFrozen ? 'unfreeze' : 'freeze'); }}
                              className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                            >
                              {user.isFrozen ? '解除冻结' : '临时冻结'}
                            </button>
                            <button
                              type="button" role="menuitem"
                              onClick={() => { setOpenMenuUserId(null); onQuickAction(user, user.isBlacklisted ? 'unblacklist' : 'blacklist'); }}
                              className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
                            >
                              {user.isBlacklisted ? '解除限制' : '账户限制'}
                            </button>
                            <div className={`my-1 border-t ${uiSurfaces.border}`} />
                            <button
                              type="button" role="menuitem"
                              onClick={() => { setOpenMenuUserId(null); onQuickAction(user, user.deactivatedAt ? 'reactivate' : 'deactivate'); }}
                              className={`flex w-full items-center rounded-[var(--brand-border-radius-sm)] px-2.5 py-2 text-left hover:bg-[var(--surface-hover)] ${
                                user.deactivatedAt ? uiSurfaces.text : 'text-[var(--brand-color-error-text)]'
                              } ${uiSurfaces.focusRing}`}
                            >
                              {user.deactivatedAt ? '重新启用' : '停用账户'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
