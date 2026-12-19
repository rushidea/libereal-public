'use client';

import { useState, type FormEvent } from 'react';
import { AdminConfirmDialog } from '@/components/admin/workbench';
import { workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { validatePointsDelta, validatePointsTarget } from '@/lib/points';
import { PointsUserSearchField } from './PointsUserSearchField';
import { PointsUserFilterDrawer } from './PointsUserFilterDrawer';
import { PointsTable } from './PointsTable';
import { useAdminPointsPermissions } from './useAdminPointsPermissions';
import { usePointsMutation } from './points-workbench-requests';
import {
  pointsButton, pointsField, pointsInput, pointsPanel, pointsPrimaryButton,
  workbenchErrorBox, workbenchSubtleBox, workbenchSuccessBox,
} from './points-styles';
import { userTarget, type UserSearchHit } from './types';

const modes = { add: '增加积分', subtract: '扣除积分', set: '设置余额' };
type Mode = keyof typeof modes;
type BatchInput = { emails: string[]; mode: Mode; amount: number; reason: string };
type BalanceChange = { oldPoints: number; newPoints: number; delta: number };
type BatchResult = {
  succeededCount: number;
  failedCount: number;
  succeeded: (BalanceChange & { email: string; userName?: string })[];
  failed: { email: string; reason: string }[];
};

function emailList(value: string) {
  return [...new Set(value.split(/[\s,;，；]+/).map((email) => email.trim()).filter(Boolean))];
}

export function PointsAdjustPanel() {
  const { loading, canWrite, canReadCustomers, denyCustomerRead } = useAdminPointsPermissions();
  const { mutate, error, setError, saving, mfaDialog } = usePointsMutation();
  const [batch, setBatch] = useState(false);
  const [selected, setSelected] = useState<UserSearchHit | null>(null);
  const [manual, setManual] = useState('');
  const [mode, setMode] = useState<Mode>('add');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [emails, setEmails] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [pendingBatch, setPendingBatch] = useState<BatchInput | null>(null);
  const [batchResult, setBatchResult] = useState<BatchResult>();
  const [notice, setNotice] = useState('');

  async function submitBatch(body: BatchInput) {
    setPendingBatch(null);
    const result = await mutate<BatchResult>('/api/admin/points/adjust-batch', 'POST', { ...body, walletType: 'rebate_points' }, '批量调整失败，请重试。');
    if (!result) return;
    setBatchResult(result);
    // A retry should only include accounts that failed in this submission.
    setEmails(result.failed.map(({ email }) => email).join('\n'));
    setNotice(`批量调整完成，成功 ${result.succeededCount} 位，失败 ${result.failedCount} 位。`);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving || pendingBatch) return;
    setError('');
    setNotice('');
    setBatchResult(undefined);
    const value = amount.trim() ? Number(amount) : NaN;
    const validation = mode === 'set' ? validatePointsTarget(value) : validatePointsDelta(value);
    if (!validation.valid || value < 0) {
      setError(validation.error ?? '请输入有效的正整数。');
      return;
    }
    if ((batch || mode !== 'add') && !reason.trim()) {
      setError('请填写调整原因。');
      return;
    }
    if (batch) {
      const targets = emailList(emails);
      if (!targets.length) setError('请输入至少一个邮箱。');
      else setPendingBatch({ emails: targets, mode, amount: value, reason: reason.trim() });
      return;
    }
    const target = userTarget(selected, manual);
    if (!target) {
      setError('请选择用户或手动输入用户 ID 或邮箱。');
      return;
    }
    const change = mode === 'set' ? { setTo: value } : { delta: mode === 'subtract' ? -value : value };
    const data = await mutate<BalanceChange>('/api/admin/points/adjust', 'POST', {
      walletType: 'rebate_points', ...target, ...change, reason: reason.trim() || undefined,
    }, '调整积分失败，请重试。');
    if (!data) return;
    setNotice(`调整成功，绿色积分从 ${data.oldPoints} 变为 ${data.newPoints}（${data.delta > 0 ? '+' : ''}${data.delta}）。`);
    setSelected(null);
    setManual('');
    setAmount('');
    setReason('');
  }

  if (loading) return null;
  if (!canWrite) return <p className={workbenchSubtleBox}>需要积分写入权限才能调整余额。</p>;

  return (
    <div className="space-y-4">
      <form onSubmit={submit} className={`max-w-2xl ${pointsPanel}`}>
        <div role="group" aria-label="调整范围" className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!batch} disabled={saving}
            className={`${pointsButton} ${!batch ? workbenchSelected : ''}`} onClick={() => setBatch(false)}>单个用户</button>
          <button type="button" aria-pressed={batch} disabled={saving}
            className={`${pointsButton} ${batch ? workbenchSelected : ''}`} onClick={() => setBatch(true)}>批量调整</button>
        </div>
        {batch ? <>
          <label className={pointsField}>用户邮箱名单
            <textarea className={pointsInput} rows={4} value={emails} disabled={saving}
              placeholder="每行一个邮箱，也可使用逗号分隔" onChange={(event) => setEmails(event.target.value)} />
          </label>
          {canReadCustomers && <button type="button" className={pointsButton} disabled={saving} onClick={() => setFilterOpen(true)}>筛选用户</button>}
        </> : (
          <PointsUserSearchField label="目标用户" selected={selected} onSelect={setSelected} manual={manual}
            onManualChange={setManual} canReadCustomers={canReadCustomers} denyCustomerRead={denyCustomerRead} disabled={saving} />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={pointsField}>操作方式
            <select className={pointsInput} value={mode} disabled={saving} onChange={(event) => setMode(event.target.value as Mode)}>
              {Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={pointsField}>{mode === 'set' ? '目标余额' : '积分数量'}
            <input type="number" className={pointsInput} min={mode === 'set' ? 0 : 1} max={1000000}
              required value={amount} disabled={saving} onChange={(event) => setAmount(event.target.value)} />
          </label>
        </div>
        <label className={pointsField}>调整原因{batch || mode !== 'add' ? '（必填）' : '（选填）'}
          <textarea className={pointsInput} rows={2} value={reason} disabled={saving} onChange={(event) => setReason(event.target.value)} />
        </label>
        <button type="submit" className={pointsPrimaryButton} disabled={saving}>提交调整</button>
      </form>
      {error && <p role="alert" className={workbenchErrorBox}>{error}</p>}
      {notice && <p role="status" className={batchResult?.failedCount ? workbenchErrorBox : workbenchSuccessBox}>{notice}</p>}
      {batchResult && (
        <PointsTable label="批量调整结果" columns={['用户', '结果', '原余额', '新余额', '变动']}>
          {batchResult.succeeded.map((item) => <tr key={item.email}><td>{item.email}</td><td>成功</td><td>{item.oldPoints}</td><td>{item.newPoints}</td><td>{item.delta}</td></tr>)}
          {batchResult.failed.map((item) => <tr key={item.email}><td>{item.email}</td><td>{item.reason}</td><td>—</td><td>—</td><td>—</td></tr>)}
        </PointsTable>
      )}
      {filterOpen && <PointsUserFilterDrawer canReadCustomers={canReadCustomers} denyCustomerRead={denyCustomerRead}
        onClose={() => setFilterOpen(false)} onAddToBatch={(list) => {
          setEmails((value) => emailList([value, ...list].join('\n')).join('\n'));
          setFilterOpen(false);
        }} />}
      <AdminConfirmDialog open={pendingBatch !== null} title="确认批量调整积分" tone="danger" confirmLabel="确认批量调整"
        description={pendingBatch && <p className="tabular-nums">
          将对 {pendingBatch.emails.length} 位用户执行「{modes[pendingBatch.mode]}」，每位 {pendingBatch.amount.toLocaleString('zh-CN')} 绿分。请核对名单和调整原因。
        </p>}
        onCancel={() => setPendingBatch(null)} onConfirm={() => { if (pendingBatch) void submitBatch(pendingBatch); }} />
      {mfaDialog}
    </div>
  );
}
