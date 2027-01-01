import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { UserListRow } from './types';

export const approvalLabels = { pending: '待审核', approved: '已通过', rejected: '已拒绝' } as const;
export const roleLabels = { customer: '客户', admin: '管理员' } as const;
export const creditStatusLabels = { active: '正常', paused: '授信暂停', credit_limited: '授信限额', overdue_hold: '逾期停单' } as const;

export type StatusTone = keyof typeof uiSurfaces.semantic.badge;

const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
const dateOnly = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' });
const compactMonthDayTime = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

const dotColors: Record<StatusTone, string> = {
  default: 'bg-[var(--brand-color-text-quaternary)]',
  info: 'bg-[var(--brand-color-info)]',
  warning: 'bg-[var(--brand-color-warning)]',
  error: 'bg-[var(--brand-color-error)]',
  success: 'bg-[var(--brand-color-success)]',
};

const dotTextColors: Record<StatusTone, string> = {
  default: uiSurfaces.textSecondary,
  info: 'text-[var(--brand-color-info-text)]',
  warning: 'text-[var(--brand-color-warning-text)]',
  error: 'text-[var(--brand-color-error-text)]',
  success: 'text-[var(--brand-color-success-text)]',
};

export function formatUserMoney(amount: number | null | undefined) {
  return amount == null ? '—' : yuan.format(amount);
}

export function formatUserDate(value: string | null | undefined, withTime = true) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? (withTime ? dateTime : dateOnly).format(date) : '—';
}

export function formatCompactDate(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  if (!date || !Number.isFinite(date.getTime())) return '—';
  const nowYear = new Date().getFullYear();
  if (date.getFullYear() === nowYear) {
    return compactMonthDayTime.format(date).replace(/\//g, '-');
  }
  const yy = String(date.getFullYear()).slice(-2);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function userLabel(labels: Readonly<Record<string, string>>, value: string) {
  return Object.hasOwn(labels, value) ? labels[value] : value || '—';
}

export function UserBadge({ children, tone = 'default' }: {
  children: ReactNode;
  tone?: StatusTone;
}) {
  return <span className={`${uiSurfaces.semantic.badge[tone]} max-w-full tabular-nums`}>{children}</span>;
}

export function StatusDotBadge({ children, tone = 'default', title }: {
  children: ReactNode;
  tone?: StatusTone;
  title?: string;
}) {
  return (
    <span title={title} className={`inline-flex max-w-full items-center gap-1.5 text-xs font-medium tabular-nums ${dotTextColors[tone]}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColors[tone]}`} aria-hidden="true" />
      <span className="truncate">{children}</span>
    </span>
  );
}

export function UserStatusBadges({ user, compact = false }: { user: UserListRow; compact?: boolean }) {
  const approval = user.approvalStatus || (user.isNewUser ? 'pending' : 'approved');
  const statuses: { key: string; label: string; tone: StatusTone }[] = [];

  if (user.deactivatedAt) statuses.push({ key: 'deactivated', label: '已停用', tone: 'error' });
  if (user.isFrozen) statuses.push({ key: 'frozen', label: '临时冻结', tone: 'warning' });
  if (user.isBlacklisted) statuses.push({ key: 'blacklist', label: '账户限制', tone: 'warning' });
  if (user.registrationStage === 'email_verified') statuses.push({ key: 'stage', label: '待完善资料', tone: 'warning' });
  if (user.kycStatus === 'pending') statuses.push({ key: 'kyc', label: '身份认证待审', tone: 'warning' });

  if (approval === 'pending') {
    statuses.push({ key: 'approval', label: '待审核', tone: 'warning' });
  } else if (approval === 'rejected') {
    statuses.push({ key: 'approval', label: '已拒绝', tone: 'error' });
  } else if (!compact || statuses.length === 0) {
    statuses.push({ key: 'approval', label: compact ? '正常' : '已通过', tone: 'success' });
  }

  if (compact) {
    const visible = statuses.slice(0, 2);
    const overflow = statuses.length - visible.length;
    const allLabels = statuses.map((item) => item.label).join(' · ');
    return (
      <div className="flex flex-col items-start gap-0.5" title={allLabels}>
        {visible.map((item) => (
          <StatusDotBadge key={item.key} tone={item.tone}>{item.label}</StatusDotBadge>
        ))}
        {overflow > 0 && (
          <span className={`text-[11px] tabular-nums ${uiSurfaces.mutedText}`}>+{overflow} 项状态</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {statuses.map((item) => (
        <UserBadge key={item.key} tone={item.tone}>{item.label}</UserBadge>
      ))}
    </div>
  );
}
