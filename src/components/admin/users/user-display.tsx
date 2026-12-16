import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { UserListRow } from './types';

export const approvalLabels = { pending: '待审核', approved: '已通过', rejected: '已拒绝' } as const;
export const roleLabels = { customer: '客户', admin: '管理员' } as const;
export const creditStatusLabels = { active: '正常', paused: '授信暂停', credit_limited: '授信限额', overdue_hold: '逾期停单' } as const;

const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });

export function formatUserMoney(amount: number | null | undefined) {
  return amount == null ? '—' : yuan.format(amount);
}

export function formatUserDate(value: string | null | undefined, withTime = true) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? (withTime ? dateTime : dateOnly).format(date) : '—';
}

export function userLabel(labels: Readonly<Record<string, string>>, value: string) {
  return Object.hasOwn(labels, value) ? labels[value] : value || '—';
}

export function UserBadge({ children, tone = 'default' }: {
  children: ReactNode;
  tone?: keyof typeof uiSurfaces.semantic.badge;
}) {
  return <span className={`${uiSurfaces.semantic.badge[tone]} max-w-full tabular-nums`}>{children}</span>;
}

export function UserStatusBadges({ user }: { user: UserListRow }) {
  const approval = user.approvalStatus || (user.isNewUser ? 'pending' : 'approved');
  return (
    <div className="flex flex-wrap gap-1.5">
      <UserBadge tone={approval === 'approved' ? 'success' : approval === 'rejected' ? 'error' : 'warning'}>
        {userLabel(approvalLabels, approval)}
      </UserBadge>
      {user.registrationStage === 'email_verified' && <UserBadge tone="warning">待完善资料</UserBadge>}
      {user.isFrozen && <UserBadge tone="warning">临时冻结</UserBadge>}
      {user.deactivatedAt && <UserBadge tone="error">已停用</UserBadge>}
      {user.isBlacklisted && <UserBadge tone="warning">账户限制</UserBadge>}
    </div>
  );
}
