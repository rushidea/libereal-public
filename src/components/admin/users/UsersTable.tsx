import { formatBluePointsFromCents } from '@/lib/points';
import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { UserListRow } from './types';
import { creditStatusLabels, formatUserDate, formatUserMoney, roleLabels, UserBadge, userLabel, UserStatusBadges } from './user-display';

type UsersTableProps = {
  users: UserListRow[];
  canSelect: boolean;
  canReadCredit: boolean;
  canReadSpend: boolean;
  selectableIds: readonly string[];
  selected: ReadonlySet<string>;
  loading: boolean;
  disabled: boolean;
  onToggle: (id: string) => void;
  onTogglePage: () => void;
  onOpen: (id: string) => void;
};

const checkbox = `size-5 shrink-0 rounded accent-[var(--brand-color-primary)] disabled:opacity-50 ${uiSurfaces.focusRing}`;
const columnClass = 'min-w-0 space-y-1 md:px-3 md:py-4';
const columns = ['用户', '账号状态', '等级与24月消费', '账期授信', '组织与模板', '积分与活跃', '操作'];

function ShortText({ value, className = '' }: { value: string | null | undefined; className?: string }) {
  const text = value?.trim() || '—';
  return <div title={text} className={`max-w-full truncate ${className}`}>{text}</div>;
}

function UserCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td role="cell" className={columnClass}>
      <div className={`text-xs md:hidden ${uiSurfaces.textSecondary}`}>{label}</div>
      {children}
    </td>
  );
}

export function UsersTable({ users, canSelect, canReadCredit, canReadSpend, selectableIds, selected, loading, disabled, onToggle, onTogglePage, onOpen }: UsersTableProps) {
  const allSelected = selectableIds.length > 0 && selectableIds.every(id => selected.has(id));
  const someSelected = selectableIds.some(id => selected.has(id));
  const secondary = `text-xs ${uiSurfaces.textSecondary}`;

  if (users.length === 0) {
    return <p role="status" className={`rounded-xl p-8 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
      {loading ? '正在加载用户…' : '没有符合条件的用户'}
    </p>;
  }

  return (
    <div className={`min-w-0 overflow-x-auto rounded-xl ${uiSurfaces.panel} ${uiSurfaces.focusRing}`} tabIndex={0} role="region" aria-label="用户列表" aria-busy={loading}>
      <table role="table" aria-label="用户" className={`w-full text-left text-sm max-md:block md:min-w-[64rem] md:table-fixed ${uiSurfaces.text}`}>
        <thead role="rowgroup" className={`text-xs font-medium ${uiSurfaces.textSecondary} ${uiSurfaces.toolbar} ${canSelect ? 'max-md:block' : 'max-md:sr-only'}`}>
          <tr role="row" className="max-md:block">
            {canSelect && (
              <th role="columnheader" scope="col" className="w-11 p-3 max-md:block max-md:w-auto">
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
            {columns.map((label, index) => (
              <th role="columnheader" scope="col" className={`px-3 py-3 font-semibold max-md:sr-only ${index === 0 ? 'md:w-[23%]' : ''}`} key={label}>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-[var(--line-subtle)] max-md:block">
          {users.map(user => {
            const name = user.name?.trim() || user.email;
            const role = userLabel(roleLabels, user.role);
            const institution = [user.institutionName || user.school || user.institution, user.institutionUnit || user.college].filter(Boolean).join(' · ');
            const isSelected = selectableIds.includes(user.id) && selected.has(user.id);
            const account = user.creditAccount;
            const creditTone = account?.status === 'paused' || account?.status === 'overdue_hold' ? 'error' : account?.status === 'credit_limited' ? 'warning' : 'default';
            const template = user.sourceTemplateName ?? (user.sourceTemplateId ? '模板已不可用' : '未分配模板');
            const approval = user.approvalStatus || (user.isNewUser ? 'pending' : 'approved');
            const readyToReview = approval === 'pending' && user.registrationStage !== 'email_verified' && !user.deactivatedAt;
            return (
              <tr role="row" key={user.id} className={`relative align-top max-md:grid max-md:grid-cols-2 max-md:gap-3 max-md:p-4 ${isSelected ? 'bg-[var(--surface-active)]' : ''}`}>
                {canSelect && (
                  <td role="cell" className="max-md:absolute max-md:start-4 max-md:top-4 md:px-3 md:py-4">
                    <input
                      type="checkbox" className={checkbox} checked={isSelected} aria-label={`选择 ${name}`}
                      disabled={disabled || !selectableIds.includes(user.id)} onChange={() => onToggle(user.id)}
                    />
                  </td>
                )}
                <th role="rowheader" scope="row" className={`${columnClass} text-left font-normal max-md:col-span-2 ${canSelect ? 'max-md:ps-8' : ''}`}>
                  <button
                    type="button" title={name} onClick={() => onOpen(user.id)} disabled={disabled}
                    className={`block max-w-full truncate rounded-sm text-left font-semibold ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >{name}</button>
                  <ShortText value={user.email} className={secondary} />
                  {user.phone && <ShortText value={user.phone} className={`${secondary} tabular-nums`} />}
                  {institution && <ShortText value={institution} className={secondary} />}
                  {user.piLab && <ShortText value={`PI：${user.piLab}`} className={secondary} />}
                  <ShortText value={`注册 ${formatUserDate(user.createdAt, false)}`} className={`${secondary} tabular-nums`} />
                  <UserBadge tone={user.role === 'admin' ? 'info' : 'default'}>
                    <span title={role} className="max-w-full truncate">{role}</span>
                  </UserBadge>
                </th>
                <UserCell label="账号状态"><UserStatusBadges user={user} /></UserCell>
                <UserCell label="等级与24月消费">
                  <UserBadge tone="info">{user.tier || '—'}</UserBadge>
                  <div className="font-medium tabular-nums">{formatUserMoney(canReadSpend ? user.spend24m : null)}</div>
                  {user.tierBelowSince && (
                    <UserBadge tone="warning">12个月保级进度 {user.retentionMonthsElapsed}/12 · 剩 {user.retentionMonthsRemaining} 个月</UserBadge>
                  )}
                </UserCell>
                <UserCell label="账期授信">
                  {!canReadCredit ? <span className={secondary}>需要财务权限</span> : account ? (
                    <>
                      <UserBadge tone={creditTone}>{userLabel(creditStatusLabels, account.status)}</UserBadge>
                      <div className={`tabular-nums ${secondary}`}>已用 {formatUserMoney(account.usedAmount)}</div>
                      <div className={`tabular-nums ${secondary}`}>额度 {formatUserMoney(account.effectiveLimit)}</div>
                    </>
                  ) : <span className={secondary}>未开通授信</span>}
                  {canReadCredit && user.overdueBalance != null && user.overdueBalance > 0 && <UserBadge tone="error">逾期 {formatUserMoney(user.overdueBalance)}</UserBadge>}
                </UserCell>
                <UserCell label="组织与模板">
                  <ShortText value={user.organization?.name || '暂无组织'} />
                  {user.isOrganizationLeader && <UserBadge tone="info">组织负责人</UserBadge>}
                  {user.group && <ShortText value={user.group.name} className={secondary} />}
                  <ShortText value={template} className={secondary} />
                </UserCell>
                <UserCell label="积分与活跃">
                  <div className="font-medium tabular-nums">绿色积分 · 可用 {user.rebatePoints ?? 0} 绿分 · 待解冻 {user.pendingRebatePoints ?? 0} 绿分</div>
                  <div className="tabular-nums">蓝色积分 · {formatBluePointsFromCents(user.cashWalletCents ?? 0)} 蓝分</div>
                  <div className={secondary}>最近活跃</div>
                  <ShortText value={formatUserDate(user.lastLoginAt)} className={`${secondary} tabular-nums`} />
                </UserCell>
                <UserCell label="操作">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onOpen(user.id)}
                    className={`${readyToReview ? uiSurfaces.buttonPrimary : uiSurfaces.button} min-h-11 whitespace-nowrap`}
                  >
                    {readyToReview ? '查看并审核' : '查看资料'}
                  </button>
                </UserCell>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
