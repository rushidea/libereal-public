'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import {
  POINTS_LOG_TYPE_LABELS,
  WALLET_TYPE_LABELS,
  type PointsLogType,
  type WalletType,
  formatWalletDelta,
} from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type GroupPointsLog = {
  id: string;
  delta: number;
  type: string;
  walletType?: string | null;
  expiresAt?: string | null;
  expiredAt?: string | null;
  reason: string | null;
  relatedId: string | null;
  createdAt: string;
};

function formatGroupExpiryLabel(log: GroupPointsLog): string {
  if (log.walletType === 'cash_wallet') return '永不过期';
  if (log.expiredAt) return `${new Date(log.expiredAt).toLocaleDateString('zh-CN')} · 已过期`;
  if (log.type === 'order_rebate_pending') return '收到回款且确认收货满 30 天过投诉期后自动解冻入账';
  if (log.expiresAt) return new Date(log.expiresAt).toLocaleDateString('zh-CN');
  return '—';
}

export default function GroupPointsHistoryTable({ logs }: { logs: GroupPointsLog[] }) {
  if (logs.length === 0) {
    return (
      <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-8 text-center`}>
        <p className={uiSurfaces.mutedText}>暂无课题组积分记录</p>
      </div>
    );
  }

  return (
    <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={uiSurfaces.toolbar}>
            <tr className="border-b border-[var(--surface-border)]">
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>时间</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>积分账户</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>类型</th>
              <th className={`px-4 py-3 text-right font-medium ${uiSurfaces.text}`}>变动</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>有效期</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>归属记录</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>说明</th>
            </tr>
          </thead>
          <tbody>
            {logs.map((log) => {
              const walletKey = (log.walletType || 'legacy') as Exclude<WalletType, 'all'>;
              const walletLabel = WALLET_TYPE_LABELS[walletKey] || WALLET_TYPE_LABELS.legacy;
              return (
                <tr key={log.id} className="border-b border-[var(--surface-border)] last:border-0 hover:bg-[var(--surface-hover)]">
                  <td className={`whitespace-nowrap px-4 py-3 text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                    {new Date(log.createdAt).toLocaleString('zh-CN')}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded border px-2 py-0.5 text-xs ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}>
                      {walletLabel}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${uiSurfaces.semantic.badge.default}`}>
                      {POINTS_LOG_TYPE_LABELS[log.type as PointsLogType] || log.type}
                    </span>
                  </td>
                  <td className={`px-4 py-3 text-right font-mono font-medium tabular-nums ${log.delta > 0 ? uiSurfaces.textInteractive : uiSurfaces.titleText}`}>
                    {formatWalletDelta(log.delta, log.walletType)}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                    {formatGroupExpiryLabel(log)}
                  </td>
                  <td className={`px-4 py-3 text-xs ${uiSurfaces.textSecondary}`}>
                    课题组账户
                    {log.relatedId && <span className="ml-1 font-mono">· {log.relatedId}</span>}
                  </td>
                  <td className={`px-4 py-3 text-xs ${uiSurfaces.textSecondary}`}>{pointsDisplayText(log.reason) || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
