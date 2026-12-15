'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { useRef, useState, type FormEvent } from 'react';
import { AdminConfirmDialog, adminErrorMessage } from '@/components/admin/workbench';
import { workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { formatBluePointsFromCents, parseBluePointsToCents } from '@/lib/points';
import { PointsUserSearchField } from './PointsUserSearchField';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { pointsRequest, usePointsMutation } from './points-workbench-requests';
import {
  pointsButton, pointsField, pointsInput, pointsPanel, pointsPrimaryButton,
  workbenchErrorBox, workbenchSubtleBox, workbenchSuccessBox,
} from './points-styles';
import { userTarget, type ResearchGroup, type UserSearchHit } from './types';

export default function PointsInjectPanel() {
  const { loading, canWrite, canReadCustomers, denyCustomerRead } = useAdminPointsPermissions();
  const { mutate, error, setError, saving, mfaDialog } = usePointsMutation();
  const [targetType, setTargetType] = useState<'personal' | 'group'>('personal');
  const [selected, setSelected] = useState<UserSearchHit | null>(null);
  const [manual, setManual] = useState('');
  const [groupId, setGroupId] = useState('');
  const [groups, setGroups] = useState<ResearchGroup[] | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState('');
  const groupRequest = useRef<Promise<void> | null>(null);
  const [reverse, setReverse] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [points, setPoints] = useState('');
  const amountCents = parseBluePointsToCents(points);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');

  async function loadGroups(force = false) {
    // An initial list request may still be active when a reload is requested.
    if (groupRequest.current) {
      if (!force) return groupRequest.current;
      await groupRequest.current;
    }
    if (groups && !force) return;
    const fallback = force ? '蓝色积分已变更，课题组余额暂未刷新。请重新加载。' : '读取课题组失败，请重试。';
    const request = (async () => {
      setGroupsLoading(true);
      setGroupsError('');
      try {
        const response = await pointsRequest<{ groups?: ResearchGroup[] }>('/api/admin/research-groups');
        if (!response.ok) {
          setGroupsError(adminErrorMessage(response.error, { status: response.status, fallback }));
          return;
        }
        const active = (response.data.groups ?? []).filter(({ status }) => status === 'active');
        setGroups(active);
        setGroupId((id) => active.some((group) => group.id === id) ? id : '');
      } catch {
        setGroupsError(adminErrorMessage(null, { fallback }));
      } finally {
        setGroupsLoading(false);
      }
    })();
    groupRequest.current = request;
    await request;
    if (groupRequest.current === request) groupRequest.current = null;
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving || groupsLoading) return;
    setError('');
    setNotice('');
    if (!amountCents) {
      setError('请输入正数，最多保留两位小数。');
      return;
    }
    if (reverse && !reason.trim()) {
      setError('请填写冲红原因。');
      return;
    }
    if (!target) {
      setError(targetType === 'group' ? '请选择课题组。' : '请选择用户或手动填写用户 ID 或邮箱。');
      return;
    }
    if (reverse) setConfirming(true);
    else void apply();
  }

  const target = targetType === 'group' ? (groupId ? { groupId } : null) : userTarget(selected, manual);

  async function apply() {
    setConfirming(false);
    if (!target || !amountCents || saving || !canWrite || (reverse && !reason.trim())) return;
    const result = await mutate<{ newBalance: number }>('/api/admin/points/inject', 'POST', {
      targetType, ...target, walletType: 'cash_wallet', direction: reverse ? 'reverse' : 'inject', amountCents, reason: reason.trim() || undefined,
    }, '蓝色积分变更失败，请重试。');
    if (!result) return;
    setNotice(`已${reverse ? '冲红' : '注入'} ${formatBluePointsFromCents(amountCents)} 蓝分，余额 ${formatBluePointsFromCents(result.newBalance)} 蓝分。`);
    setReverse(false);
    setPoints('');
    setReason('');
    if (targetType === 'group') await loadGroups(true);
    else {
      setSelected(null);
      setManual('');
    }
  }

  if (loading) return null;
  if (!canWrite) return <p className={workbenchSubtleBox}>需要积分写入权限才能注入积分。</p>;

  return (
    <>
      <form className={`max-w-2xl ${pointsPanel}`} onSubmit={submit}>
        <label className={pointsField}>操作方向
          <select className={pointsInput} disabled={saving} value={reverse ? 'reverse' : 'inject'}
            onChange={event => { setReverse(event.target.value === 'reverse'); setNotice(''); setError(''); }}>
            <option value="inject">蓝色积分注入</option>
            <option value="reverse">蓝色积分冲红</option>
          </select>
        </label>
        <div role="group" aria-label="注入对象" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={targetType === 'personal'} disabled={saving}
            className={`${pointsButton} ${targetType === 'personal' ? workbenchSelected : ''}`} onClick={() => setTargetType('personal')}>个人账户</button>
          <button type="button" aria-pressed={targetType === 'group'} disabled={saving}
            className={`${pointsButton} ${targetType === 'group' ? workbenchSelected : ''}`} onClick={() => {
              setTargetType('group');
              void loadGroups();
            }}>课题组账户</button>
        </div>
        {targetType === 'personal' ? (
          <PointsUserSearchField label="目标用户" selected={selected} onSelect={setSelected} manual={manual}
            onManualChange={setManual} canReadCustomers={canReadCustomers} denyCustomerRead={denyCustomerRead} disabled={saving} />
        ) : <>
          <label className={pointsField}>目标课题组
            <select className={pointsInput} value={groupId} disabled={groupsLoading || saving} onChange={(event) => setGroupId(event.target.value)}>
              <option value="">{groupsLoading ? '正在加载…' : groups?.length ? '选择课题组' : '没有可用课题组'}</option>
              {groups?.map((group) => <option key={group.id} value={group.id}>{group.name} · {formatBluePointsFromCents(group.cashWalletCents ?? 0)} 蓝分</option>)}
            </select>
          </label>
          {groupsError && <div className="space-y-2">
            <p role="alert" className={workbenchErrorBox}>{groupsError}</p>
            <button type="button" className={pointsButton} disabled={groupsLoading} onClick={() => void loadGroups(true)}>重新加载</button>
          </div>}
        </>}
        <label className={pointsField}>蓝色积分（蓝分）
          <input type="number" className={pointsInput} min="0.01" step="0.01" placeholder="如 1.11" required value={points} disabled={saving}
            onChange={(event) => setPoints(event.target.value)} />
        </label>
        <label className={pointsField}>{reverse ? '冲红原因（必填）' : '注入原因（选填）'}
          <textarea required={reverse} className={pointsInput} rows={2} value={reason} disabled={saving} onChange={(event) => setReason(event.target.value)} />
        </label>
        {error && <p role="alert" className={workbenchErrorBox}>{pointsDisplayText(error)}</p>}
        {notice && <p role="status" className={workbenchSuccessBox}>{notice}</p>}
        <button type="submit" className={pointsPrimaryButton} disabled={saving || groupsLoading}>{reverse ? '冲红' : '确认注入'}</button>
      </form>
      <AdminConfirmDialog open={confirming} title="蓝色积分冲红" tone="danger" confirmLabel="确认冲红"
        description={`将从 ${targetType === 'group' ? groups?.find(group => group.id === groupId)?.name : selected?.email || manual} 扣除 ${formatBluePointsFromCents(amountCents ?? 0)} 蓝分。原因：${reason.trim()}`}
        onCancel={() => setConfirming(false)} onConfirm={() => void apply()} />
      {mfaDialog}
    </>
  );
}
