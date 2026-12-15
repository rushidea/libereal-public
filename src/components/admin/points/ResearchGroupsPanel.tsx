'use client';

import { formatBluePointsFromCents } from '@/lib/points';

import { useRef, useState, type FormEvent } from 'react';
import { AdminConfirmDialog, AdminFilterBar, AdminPagination, AdminStatCards, adminErrorMessage } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { PointsTable } from './PointsTable';
import { PointsUserSearchField } from './PointsUserSearchField';
import { ResearchGroupDetails } from './ResearchGroupDetails';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsMutation, usePointsResource } from './points-workbench-requests';
import {
  groupBadge, groupStatuses, pointsButton, pointsDangerButton, pointsField, pointsInput,
  pointsPanel, pointsPrimaryButton, workbenchErrorBox, workbenchSuccessBox,
} from './points-styles';
import { userTarget, type ResearchGroup, type ResearchGroupMember, type UserSearchHit } from './types';

const path = '/api/admin/research-groups';
const statuses = [{ value: '', label: '全部课题组', tone: 'default' }, ...groupStatuses] as const;

type GroupPatch =
  | { action: 'approve' | 'reject' }
  | { action: 'set_status'; status: 'active' | 'archived' }
  | ({ action: 'add_member' | 'remove_member' } & { userId?: string; email?: string });

type GroupConfirmation = {
  group: ResearchGroup;
  body: GroupPatch;
  title: string;
  description: string;
  success: string;
};

export function ResearchGroupsPanel() {
  const { canRead, canWrite, canReadCustomers, denyCustomerRead } = useAdminPointsPermissions();
  const list = usePointsResource<{ groups?: ResearchGroup[] }>(canRead ? path : null, '课题组列表读取失败，请重试。');
  const { mutate, error, setError, saving, mfaDialog } = usePointsMutation();
  const locks = useRef(new Set<string>());
  const [lockedAction, setLockedAction] = useState<string | null>(null);
  const [query, setQuery] = useState({ q: '', status: '', page: 1, pageSize: 20 });
  const [detailId, setDetailId] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<GroupConfirmation | null>(null);
  const [name, setName] = useState('');
  const [owner, setOwner] = useState<UserSearchHit | null>(null);
  const [manual, setManual] = useState('');
  const [notice, setNotice] = useState('');
  const groups = list.data?.groups ?? [];
  const keyword = query.q.trim().toLowerCase();
  const matches = groups.filter((group) => !keyword ||
    [group.name, ...group.members.flatMap(({ user }) => [user.email, user.name])].some((value) => value?.toLowerCase().includes(keyword)),
  );
  const filtered = matches.filter((group) => !query.status || group.status === query.status);
  const pending = filtered.filter((group) => group.status === 'pending');
  const reviewed = filtered.filter((group) => group.status !== 'pending');
  const page = Math.min(query.page, Math.max(1, Math.ceil(reviewed.length / query.pageSize)));
  const rows = reviewed.slice((page - 1) * query.pageSize, page * query.pageSize);
  const detail = groups.find(({ id }) => id === detailId);
  const busy = saving || lockedAction !== null;

  if (list.data && !list.loading && page !== query.page) setQuery({ ...query, page });

  function filterBy(status: string) {
    setQuery((current) => ({ ...current, status, page: 1 }));
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || busy) return;
    setNotice('');
    const target = userTarget(owner, manual);
    if (!name.trim() || !target) {
      setError('请填写课题组名称并指定负责人。');
      return;
    }
    const result = await mutate<{ id: string; name: string }>(path, 'POST', {
      name: name.trim(), ownerUserId: target.userId, ownerEmail: target.email,
    }, '创建课题组失败，请重试。');
    if (!result) return;
    setName('');
    setOwner(null);
    setManual('');
    setNotice(`已创建并锁定「${result.name}」。`);
    setDetailId(result.id);
    list.reload();
  }

  async function patchGroup(group: ResearchGroup, body: GroupPatch, success: string): Promise<boolean> {
    const key = `${group.id}:${body.action}`;
    if (!canWrite || busy || locks.current.has(key)) return false;
    locks.current.add(key);
    setLockedAction(key);
    setNotice('');
    const fallback = '更新课题组失败，请重试。';
    try {
      const result = await mutate(`${path}/${encodeURIComponent(group.id)}`, 'PATCH', body, fallback);
      if (!result) return false;
      if (body.action === 'reject') setDetailId((id) => id === group.id ? null : id);
      setNotice(success);
      list.reload();
      return true;
    } catch {
      setError(adminErrorMessage(null, { fallback }));
      return false;
    } finally {
      locks.current.delete(key);
      setLockedAction(null);
    }
  }

  function reject(group: ResearchGroup) {
    setConfirmation({
      group, body: { action: 'reject' }, title: '拒绝课题组申请',
      description: `将永久删除「${group.name}」的申请和已有成员关系。`, success: `已拒绝「${group.name}」。`,
    });
  }

  function archive(group: ResearchGroup) {
    const restoring = group.status === 'archived';
    setConfirmation({
      group, body: { action: 'set_status', status: restoring ? 'active' : 'archived' },
      title: restoring ? '取消课题组归档' : '归档课题组',
      description: restoring ? `将恢复「${group.name}」为正常使用状态。` : `归档后「${group.name}」将停止使用，已有积分流水会保留。`,
      success: restoring ? '课题组已恢复。' : '课题组已归档。',
    });
  }

  function remove(group: ResearchGroup, member: ResearchGroupMember) {
    setConfirmation({
      group, body: { action: 'remove_member', userId: member.user.id }, title: '移除课题组成员',
      description: `用户 ${member.user.email} 将退出「${group.name}」。`, success: `已移除 ${member.user.email}。`,
    });
  }

  function openDetail(id: string) {
    setNotice('');
    setError('');
    setDetailId(id);
  }

  return (
    <div className="space-y-4">
      <AdminStatCards label="课题组状态统计" cards={statuses.map(({ value, label, tone }) => ({
        id: value || 'all', label, tone,
        value: list.data ? matches.filter(({ status }) => !value || status === value).length : '—',
        active: query.status === value,
      }))} onSelect={(id) => filterBy(!id || id === 'all' ? '' : id)} />
      <AdminFilterBar value={query.q} placeholder="课题组名称、成员姓名或邮箱"
        onSearch={(q) => setQuery((current) => ({ ...current, q, page: 1 }))}
        onReset={() => setQuery((current) => ({ ...current, q: '', status: '', page: 1 }))}
        groups={[{ id: 'status', label: '课题组状态', value: query.status, options: statuses, onChange: filterBy }]} />
      {canWrite && (
        <form onSubmit={create} className={`max-w-2xl ${pointsPanel}`}>
          <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>创建课题组</h2>
          <label className={pointsField}>课题组名称
            <input className={pointsInput} required maxLength={80} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />
          </label>
          <PointsUserSearchField label="负责人" selected={owner} onSelect={setOwner} manual={manual}
            onManualChange={setManual} canReadCustomers={canReadCustomers} denyCustomerRead={denyCustomerRead} disabled={busy} />
          <button type="submit" className={pointsPrimaryButton} disabled={busy}>创建并锁定</button>
        </form>
      )}
      {(list.error || (error && !detail)) && <p role="alert" className={workbenchErrorBox}>{list.error || error}</p>}
      {notice && !detail && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
      {pending.length > 0 && (
        <section aria-label="待审核课题组" className="grid gap-3 md:grid-cols-2">
          {pending.map((group) => (
            <article key={group.id} className={pointsPanel}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className={`break-all text-sm font-medium ${uiSurfaces.titleText}`}>{group.name}</h3>
                <span className={groupBadge(group.status).className}>待审核</span>
              </div>
              <p className={`break-all text-sm tabular-nums ${uiSurfaces.textSecondary}`}>
                {group.members.find(({ role }) => role === 'owner')?.user.email || '—'} · {new Date(group.createdAt).toLocaleString('zh-CN')}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={pointsButton} onClick={() => openDetail(group.id)}>查看详情</button>
                {canWrite && <>
                  <button type="button" className={pointsPrimaryButton} disabled={busy}
                    onClick={() => void patchGroup(group, { action: 'approve' }, `已通过并锁定「${group.name}」。`)}>通过</button>
                  <button type="button" className={pointsDangerButton} disabled={busy} onClick={() => reject(group)}>拒绝</button>
                </>}
              </div>
            </article>
          ))}
        </section>
      )}
      {query.status === 'pending' && !list.loading && !pending.length && <p className={uiSurfaces.textSecondary}>没有匹配的待审核课题组。</p>}
      {(query.status !== 'pending' || list.loading) && <>
        <PointsTable label="课题组列表" columns={['课题组', '成员', '余额', '状态', '创建时间', '操作']} loading={list.loading} empty={!rows.length}>
          {rows.map((group) => {
            const badge = groupBadge(group.status);
            return (
              <tr key={group.id}>
                <td className="min-w-32 break-all">{group.name}{group.locked && <p className={`text-xs ${uiSurfaces.textSecondary}`}>已锁定</p>}</td>
                <td>{group.memberCount}</td>
                <td>{group.rebatePoints ?? 0} 绿分 · {formatBluePointsFromCents(group.cashWalletCents ?? 0)} 蓝分</td>
                <td className="whitespace-nowrap"><span className={badge.className}>{badge.label}</span></td>
                <td className="whitespace-nowrap">{new Date(group.createdAt).toLocaleString('zh-CN')}</td>
                <td><button type="button" className={`whitespace-nowrap ${pointsButton}`} onClick={() => openDetail(group.id)}>查看详情</button></td>
              </tr>
            );
          })}
        </PointsTable>
        <AdminPagination page={page} pageSize={query.pageSize} total={reviewed.length} disabled={list.loading}
          onPageChange={(page) => setQuery((current) => ({ ...current, page }))}
          onPageSizeChange={(pageSize, page) => setQuery((current) => ({ ...current, pageSize, page }))} />
      </>}
      {detail && <ResearchGroupDetails key={detail.id} group={detail} saving={busy} error={error} notice={notice}
        onClose={() => setDetailId(null)}
        onAdd={(target, label) => patchGroup(detail, { action: 'add_member', ...target }, `已添加 ${label}。`)}
        onRemove={(member) => remove(detail, member)} onArchive={() => archive(detail)} />}
      <AdminConfirmDialog open={confirmation !== null} title={confirmation?.title} description={confirmation?.description}
        tone="danger" onCancel={() => setConfirmation(null)} onConfirm={() => {
          if (!confirmation) return;
          setConfirmation(null);
          void patchGroup(confirmation.group, confirmation.body, confirmation.success);
        }} />
      {mfaDialog}
    </div>
  );
}
