'use client';

import { useState } from 'react';
import { AdminFilterBar, AdminPagination, AdminStatCards } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PointsTable } from './PointsTable';
import { RedemptionProcessDrawer } from './RedemptionProcessDrawer';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsList } from './points-workbench-requests';
import { pointsButton, redemptionBadge, redemptionStatuses, workbenchErrorBox, workbenchSuccessBox } from './points-styles';
import { safeParseShippingInfo, type Redemption } from './types';

const statuses = [{ value: '', label: '全部兑换', tone: 'default' }, ...redemptionStatuses] as const;

export function PointsRedemptionsPanel() {
  const { canRead, canWrite } = useAdminPointsPermissions();
  const list = usePointsList<{ redemptions?: Redemption[]; total?: number; counts?: Record<string, number> }>(
    canRead ? '/api/admin/points/redemptions' : null, 'status', '兑换订单读取失败，请重试。',
  );
  const [editing, setEditing] = useState<Redemption | null>(null);
  const [notice, setNotice] = useState('');
  const records = list.data?.redemptions ?? [];

  return (
    <div className="space-y-4">
      <AdminStatCards label="兑换状态统计" cards={statuses.map(({ value, label, tone }) => ({
        id: value || 'all', label, tone,
        value: list.data?.counts?.[value || 'all'] ?? '—', active: list.filter === value,
      }))} onSelect={(id) => list.filterBy(!id || id === 'all' ? '' : id)} />
      <AdminFilterBar value={list.q} onSearch={list.search} onReset={list.reset}
        placeholder="用户姓名、邮箱、礼遇或物流单号"
        groups={[{ id: 'status', label: '兑换状态', value: list.filter, options: statuses, onChange: list.filterBy }]} />
      {list.error && <p role="alert" className={workbenchErrorBox}>{list.error}</p>}
      {notice && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
      <PointsTable label="兑换订单列表" columns={['礼遇', '用户', '积分', '状态', '收货 / 物流', '下单时间', '操作']}
        loading={list.loading} empty={!records.length}>
        {records.map((record) => {
          const badge = redemptionBadge(record.status);
          const shipping = safeParseShippingInfo(record.shippingInfo);
          return (
            <tr key={record.id}>
              <td className="min-w-36">{record.productName}{record.variantName && <p className={uiSurfaces.textSecondary}>{record.variantName}</p>}</td>
              <td className="min-w-36 break-all">{record.userName && <p>{record.userName}</p>}{record.userEmail || record.userId}</td>
              <td>{record.pointsCost.toLocaleString('zh-CN')}</td>
              <td className="whitespace-nowrap"><span className={badge.className}>{badge.label}</span></td>
              <td className="min-w-32 break-all">{(shipping?.name || shipping?.phone) && <p>{[shipping.name, shipping.phone].filter(Boolean).join(' · ')}</p>}
                {record.trackingNumber || '—'}</td>
              <td className="whitespace-nowrap">{new Date(record.createdAt).toLocaleString('zh-CN')}</td>
              <td><button type="button" className={`whitespace-nowrap ${pointsButton}`}
                onClick={() => { setNotice(''); setEditing(record); }}>{canWrite ? '处理' : '查看详情'}</button></td>
            </tr>
          );
        })}
      </PointsTable>
      <AdminPagination {...list.pagination} />
      {editing && <RedemptionProcessDrawer key={editing.id} redemption={editing} canWrite={canWrite} onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); setNotice('兑换订单已保存。'); list.reload(); }} />}
    </div>
  );
}
