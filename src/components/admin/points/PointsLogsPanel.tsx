'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { useState } from 'react';
import { AdminConfirmDialog, AdminFilterBar, AdminPagination } from '@/components/admin/workbench';
import { formatWalletDelta, WALLET_TYPE_LABELS } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PointsTable } from './PointsTable';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsList, usePointsMutation } from './points-workbench-requests';
import { logBadge, pointsButton, workbenchErrorBox, workbenchSuccessBox } from './points-styles';
import type { PointsLog } from './types';

const types = [
  { value: '', label: '全部类型' },
  { value: 'inject', label: '蓝色积分注入与冲红' },
  { value: 'earn', label: '系统获取' },
  { value: 'redeem', label: '礼遇兑换' },
  { value: 'admin_adjust', label: '管理员调整' },
  { value: 'refund', label: '退还' },
  { value: 'group', label: '课题组' },
];

export function PointsLogsPanel() {
  const { canRead, canWrite } = useAdminPointsPermissions();
  const list = usePointsList<{ logs?: PointsLog[]; total?: number }>(
    canRead ? '/api/admin/points/logs' : null, 'type', '积分日志读取失败，请重试。',
  );
  const { mutate, error, setError, saving, mfaDialog } = usePointsMutation();
  const [pending, setPending] = useState<PointsLog | null>(null);
  const [notice, setNotice] = useState('');
  const logs = list.data?.logs ?? [];

  async function undo(log: PointsLog) {
    setPending(null);
    setNotice('');
    const result = await mutate<{ oldPoints: number; newPoints: number; userEmail?: string }>(
      '/api/admin/points/undo', 'POST', { logId: log.id }, '撤销失败，请重试。',
    );
    if (!result) return;
    setNotice(`撤销成功，${result.userEmail || '用户'}的${WALLET_TYPE_LABELS[log.walletType ?? 'legacy']}从 ${result.oldPoints} 变为 ${result.newPoints}。`);
    list.reload();
  }

  return (
    <div className="space-y-4">
      <AdminFilterBar value={list.q} onSearch={list.search} onReset={list.reset}
        placeholder="用户邮箱、姓名、课题组名、用户 ID 或原因"
        groups={[{
          id: 'walletType', label: '积分账户', value: list.walletType, onChange: list.filterWallet,
          options: Object.entries(WALLET_TYPE_LABELS).map(([key, label]) => ({ value: key === 'all' ? '' : key, label })),
        }, { id: 'type', label: '流水类型', value: list.filter, options: types, onChange: list.filterBy }]} />
      {(error || list.error) && <p role="alert" className={workbenchErrorBox}>{error || list.error}</p>}
      {notice && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
      <PointsTable label="积分流水" columns={['时间', '账户', '类型', '变动', '原因 / 关联记录', '管理员', '操作']}
        loading={list.loading} empty={!logs.length}>
        {logs.map((log) => {
          const badge = logBadge(log.type);
          const rowKey = log.type.startsWith('group_') ? `group:${log.id}` : `user:${log.id}`;
          return (
            <tr key={rowKey}>
              <td className="whitespace-nowrap">{new Date(log.createdAt).toLocaleString('zh-CN')}</td>
              <td className="min-w-36 break-all">
                {log.groupName && <p>{log.groupName}</p>}
                {log.userName && <p>{log.userName}</p>}
                <p className={uiSurfaces.textSecondary}>{log.userEmail || log.userId || '—'}</p>
              </td>
              <td>
                <div className="space-y-1">
                  <p>{WALLET_TYPE_LABELS[log.walletType ?? 'legacy']}</p>
                  {log.expiresAt && <p>{new Date(log.expiresAt).toLocaleDateString('zh-CN')} 到期</p>}
                  <span className={badge.className}>{badge.label}</span>
                </div>
              </td>
              <td className={log.delta > 0 ? 'text-[var(--brand-color-success-text)]' : uiSurfaces.titleText}>
                {formatWalletDelta(log.delta, log.walletType)}
              </td>
              <td className="min-w-40">
                <p>{pointsDisplayText(log.reason) || '—'}</p>
                {log.relatedId && <p className={`break-all text-xs ${uiSurfaces.textSecondary}`}>{log.relatedId}</p>}
              </td>
              <td className="break-all">{log.adminEmail || '—'}</td>
              <td className="whitespace-nowrap">
                {log.isUndone ? '已撤销' : canWrite && log.type === 'admin_adjust' && log.walletType !== 'cash_wallet'
                  ? <button type="button" className={pointsButton} disabled={saving}
                      onClick={() => { setError(''); setPending(log); }}>撤销</button>
                  : '—'}
              </td>
            </tr>
          );
        })}
      </PointsTable>
      <AdminPagination {...list.pagination} />
      <AdminConfirmDialog open={pending !== null} title="撤销积分调整" tone="danger" confirmLabel="确认撤销"
        description="系统将写入一条反向流水并变更用户余额。这次撤销无法再撤销。"
        onCancel={() => setPending(null)} onConfirm={() => { if (pending && canWrite) void undo(pending); }} />
      {mfaDialog}
    </div>
  );
}
