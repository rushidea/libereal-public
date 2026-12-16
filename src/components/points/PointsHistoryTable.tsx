'use client';

import {
  POINTS_LOG_TYPE_LABELS,
  POINTS_LOG_TYPE_COLORS,
  WALLET_TYPE_LABELS,
  type PointsLogType,
  type WalletType,
  formatWalletDelta,
} from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';

export interface PointsLog {
  id: string;
  delta: number;
  type: string;
  walletType?: string | null;
  expiresAt?: string | null;
  expiredAt?: string | null;
  reason: string | null;
  adminEmail: string | null;
  createdAt: string;
}

function formatExpiryLabel(log: PointsLog): string {
  if (log.walletType === 'cash_wallet') return '永不过期';
  if (log.expiredAt) {
    return `${new Date(log.expiredAt).toLocaleDateString('zh-CN')} · 已过期`;
  }
  if (log.expiresAt) {
    return new Date(log.expiresAt).toLocaleDateString('zh-CN');
  }
  if (log.type === 'order_rebate_pending') return '确认收货后起算';
  return '—';
}

export default function PointsHistoryTable({ logs }: { logs: PointsLog[] }) {
  if (logs.length === 0) {
    return (
      <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-12 text-center`}>
        <p className={uiSurfaces.mutedText}>暂无积分记录</p>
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
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>钱包</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>类型</th>
              <th className={`px-4 py-3 text-right font-medium ${uiSurfaces.text}`}>变动</th>
              <th className={`px-4 py-3 text-left font-medium ${uiSurfaces.text}`}>有效期</th>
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
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${POINTS_LOG_TYPE_COLORS[log.type as PointsLogType] || 'bg-gray-100 text-gray-700'}`}>
                      {POINTS_LOG_TYPE_LABELS[log.type as PointsLogType] || log.type}
                    </span>
                  </td>
                  <td className={`px-4 py-3 text-right font-mono font-medium tabular-nums ${log.delta > 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {formatWalletDelta(log.delta, log.walletType)}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                    {formatExpiryLabel(log)}
                  </td>
                  <td className={`px-4 py-3 text-xs ${uiSurfaces.textSecondary}`}>
                    {log.reason || (log.adminEmail ? `by ${log.adminEmail}` : '-')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
