'use client';

import { CheckCircle2, Circle, Clock3, FileClock } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { formatUserDate, formatUserMoney } from './user-display';
import type { UserDetail } from './types';

type TierHistoryRow = UserDetail['tierHistory'][number];
type AuditRow = UserDetail['auditLogs'][number];

const tierReasonLabels: Record<string, string> = {
  manual_admin: '管理员手动调整',
  monthly_upgrade: '月度升级',
  monthly_retention_started: '进入保级期',
  monthly_downgrade_after_12m_retention: '保级期结束后降级',
  monthly_retention_cleared: '保级期已清除',
};

function timelineLine(last = false) {
  return last ? '' : 'after:absolute after:bottom-[-1.1rem] after:left-[0.58rem] after:top-7 after:w-px after:bg-[var(--brand-color-border)]';
}

export function TierHistoryTimeline({ history, canReadSpend = true }: { history: TierHistoryRow[]; canReadSpend?: boolean }) {
  if (!history.length) {
    return <p className={`rounded-brand border p-4 text-sm ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}>暂无等级变更记录。</p>;
  }
  return (
    <ol aria-label="等级历史" className="space-y-5">
      {history.map((item, index) => (
        <li key={item.id} className={`relative flex gap-3 ${timelineLine(index === history.length - 1)}`}>
          <span className="relative z-10 mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--brand-color-bg-container)]">
            {item.toTier !== item.fromTier ? <CheckCircle2 size={17} className="text-[var(--brand-color-success)]" aria-hidden="true" /> : <Circle size={15} className={uiSurfaces.textQuaternary} aria-hidden="true" />}
          </span>
          <div className="min-w-0 flex-1 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className={`font-medium ${uiSurfaces.titleText}`}>
                {item.fromTier || '—'} <span className={uiSurfaces.textSecondary}>→</span> {item.toTier || '—'}
              </p>
              <time dateTime={item.createdAt} className={`text-xs ${uiSurfaces.textSecondary}`}>{formatUserDate(item.createdAt)}</time>
            </div>
            <p className={`mt-1 ${uiSurfaces.textSecondary}`}>
              {tierReasonLabels[item.reason] ?? item.reason ?? '等级变更'}
              {canReadSpend && <> · 24 月消费 {formatUserMoney(item.rollingSpend)}</>}
            </p>
            <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
              计算区间 {formatUserDate(item.calculationFrom, false)} – {formatUserDate(item.calculationTo, false)} · 操作人 {item.actorId || '系统'}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

const auditActionLabels: Record<string, string> = {
  'customer.created': '创建用户',
  'customer.profile_changed': '修改基本资料',
  'customer.account_status_changed': '变更账号状态',
  'customer.approve': '批量审核通过',
  'customer.reject': '批量拒绝审核',
  'customer.freeze': '批量冻结账户',
  'customer.unfreeze': '批量解除冻结',
  'customer.deactivated': '停用账户',
  'customer.reactivate': '重新启用账户',
  'points.adjusted': '调整积分',
  'organization.creation_permission_changed': '调整组织创建授权',
};

export function AuditTimeline({ logs }: { logs: AuditRow[] }) {
  if (!logs.length) {
    return <p className={`rounded-brand border p-4 text-sm ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}>暂无操作审计记录。</p>;
  }
  return (
    <ol aria-label="操作审计记录" className="space-y-5">
      {logs.map((item, index) => {
        const label = item.action ? auditActionLabels[item.action] : undefined;
        return (
          <li key={item.id} className={`relative flex gap-3 ${timelineLine(index === logs.length - 1)}`}>
            <span className="relative z-10 mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--brand-color-bg-container)]">
              <FileClock size={16} className={uiSurfaces.textInteractive} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className={`break-words font-medium ${uiSurfaces.titleText}`}>
                  {label ?? (item.action || '未命名操作')}
                  {label && item.action && (
                    <span className={`ms-2 font-mono text-xs font-normal ${uiSurfaces.textSecondary}`}>{item.action}</span>
                  )}
                </p>
                <time dateTime={item.createdAt} className={`text-xs ${uiSurfaces.textSecondary}`}>{formatUserDate(item.createdAt)}</time>
              </div>
              <p className={`mt-1 ${uiSurfaces.textSecondary}`}>
                {item.resource || '—'} · 用户操作 · 操作人 {item.actorId || '系统'}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function RetentionStatus({ user }: { user: Pick<UserDetail, 'tierBelowSince' | 'tierEvaluatedAt' | 'retentionMonthsElapsed' | 'retentionMonthsRemaining'> }) {
  const elapsed = user.retentionMonthsElapsed ?? 0;
  const remaining = user.retentionMonthsRemaining ?? 0;
  const active = Boolean(user.tierBelowSince);
  return (
    <div className={`rounded-brand-lg border p-4 ${uiSurfaces.border} ${active ? 'bg-[var(--brand-color-warning-bg)]' : uiSurfaces.panel}`}>
      <div className="flex items-start gap-3">
        <Clock3 size={18} className={active ? 'text-[var(--brand-color-warning)]' : uiSurfaces.textInteractive} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${uiSurfaces.titleText}`}>{active ? '正在保级期' : '当前不在保级期'}</p>
          <p className={`mt-1 text-sm ${uiSurfaces.textSecondary}`}>
            {active ? `第 ${elapsed}/12 个连续不达标月，还剩 ${remaining} 个月` : '按月评估最近 24 个月的已完成消费。'}
          </p>
          {active && <progress className="mt-3 h-2 w-full overflow-hidden rounded-full accent-[var(--brand-color-primary)]" max={12} value={Math.min(12, elapsed)} aria-label={`保级进度 ${elapsed}/12 个月`} />}
          {active && <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>保级起点 {formatUserDate(user.tierBelowSince, false)} · 最近评估 {formatUserDate(user.tierEvaluatedAt, false)}</p>}
        </div>
      </div>
    </div>
  );
}
