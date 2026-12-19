'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { formatBluePointsFromCents, formatWalletDelta } from '@/lib/points';

import { useState, type FormEvent } from 'react';
import { AdminDrawer } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PointsTable } from './PointsTable';
import { PointsUserSearchField } from './PointsUserSearchField';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsResource } from './points-workbench-requests';
import { logBadge, pointsButton, pointsDangerButton, pointsPrimaryButton, workbenchErrorBox, workbenchSuccessBox } from './points-styles';
import { userTarget, type GroupLog, type ResearchGroup, type ResearchGroupMember, type UserSearchHit, type UserTarget } from './types';

export function ResearchGroupDetails({ group, saving, error, notice, onClose, onAdd, onRemove, onArchive }: {
  group: ResearchGroup;
  saving: boolean;
  error: string;
  notice: string;
  onClose: () => void;
  onAdd: (target: UserTarget, label: string) => Promise<boolean>;
  onRemove: (member: ResearchGroupMember) => void;
  onArchive: () => void;
}) {
  const { canRead, canWrite, canReadCustomers, denyCustomerRead } = useAdminPointsPermissions();
  const logs = usePointsResource<{ logs?: GroupLog[] }>(
    canRead ? `/api/admin/research-groups/${encodeURIComponent(group.id)}/logs` : null, '课题组流水读取失败，请重试。',
  );
  const [selected, setSelected] = useState<UserSearchHit | null>(null);
  const [manual, setManual] = useState('');
  const [validation, setValidation] = useState('');
  const entries = logs.data?.logs ?? [];

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !canWrite) return;
    const target = userTarget(selected, manual);
    if (!target) {
      setValidation('请选择成员或手动填写用户 ID 或邮箱。');
      return;
    }
    if (group.members.some(({ user }) => user.id === target.userId || user.email.toLowerCase() === target.email?.toLowerCase())) {
      setValidation('该用户已在这个课题组内。');
      return;
    }
    setValidation('');
    if (await onAdd(target, selected?.email || manual.trim())) {
      setSelected(null);
      setManual('');
    }
  }

  return (
    <AdminDrawer open title={group.name} subtitle={<span className="tabular-nums">{group.rebatePoints ?? 0} 绿分 · {formatBluePointsFromCents(group.cashWalletCents ?? 0)} 蓝分 · {group.memberCount} 位成员</span>}
      width="xl" onClose={() => { if (!saving) onClose(); }}>
      <div className="space-y-4">
        {(error || validation) && <p role="alert" className={workbenchErrorBox}>{validation || error}</p>}
        {notice && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
        <section aria-label="课题组成员" className="space-y-2">
          <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>成员</h3>
          <ul className="divide-y divide-[var(--brand-color-hairline)]">
            {group.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-all">{member.user.name && `${member.user.name} · `}{member.user.email} · {member.role === 'owner' ? '负责人' : '成员'}</span>
                {canWrite && member.role !== 'owner' && <button type="button" className={pointsDangerButton} disabled={saving}
                  aria-label={`移除 ${member.user.email}`} onClick={() => onRemove(member)}>移除</button>}
              </li>
            ))}
          </ul>
          {canWrite && group.status === 'active' && (
            <form className="space-y-2" onSubmit={add}>
              <PointsUserSearchField label="添加成员" selected={selected} onSelect={setSelected} manual={manual}
                onManualChange={setManual} canReadCustomers={canReadCustomers} denyCustomerRead={denyCustomerRead} disabled={saving} />
              <button type="submit" className={pointsPrimaryButton} disabled={saving}>添加所选成员</button>
            </form>
          )}
          {canWrite && group.status !== 'pending' && <button type="button" className={pointsButton} disabled={saving}
            onClick={onArchive}>{group.status === 'archived' ? '取消归档' : '归档课题组'}</button>}
        </section>
        {logs.error && <p role="alert" className={workbenchErrorBox}>{logs.error}</p>}
        <PointsTable label="课题组积分流水" columns={['时间', '类型', '变动', '操作人 / 原因']} loading={logs.loading} empty={!entries.length}>
          {entries.map((log) => {
            const badge = logBadge(log.type);
            return (
              <tr key={log.id}>
                <td className="whitespace-nowrap">{new Date(log.createdAt).toLocaleString('zh-CN')}</td>
                <td><span className={badge.className}>{badge.label}</span></td>
                <td>{formatWalletDelta(log.delta, log.walletType)}</td>
                <td className="min-w-36 break-all">
                  <p>{log.actorName || log.adminEmail || '管理员'}</p>
                  {log.reason && <p className={uiSurfaces.textSecondary}>{pointsDisplayText(log.reason)}</p>}
                  {log.relatedId && <p className={`text-xs ${uiSurfaces.textSecondary}`}>{log.relatedId}</p>}
                </td>
              </tr>
            );
          })}
        </PointsTable>
      </div>
    </AdminDrawer>
  );
}
