'use client';

import { useId, useState, type FormEvent } from 'react';
import { AdminConfirmDialog, AdminDrawer } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { usePointsMutation } from './points-workbench-requests';
import {
  pointsField, pointsInput, pointsPrimaryButton, redemptionBadge, redemptionStatuses,
  workbenchErrorBox, workbenchSubtleBox,
} from './points-styles';
import { safeParseShippingInfo, type Redemption } from './types';

export function RedemptionProcessDrawer({ redemption, canWrite, onClose, onSaved }: {
  redemption: Redemption;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const [status, setStatus] = useState(redemption.status);
  const [trackingNumber, setTrackingNumber] = useState(redemption.trackingNumber ?? '');
  const [note, setNote] = useState(redemption.adminNote ?? '');
  const [confirming, setConfirming] = useState(false);
  const { mutate, error, saving, mfaDialog } = usePointsMutation();
  const shipping = safeParseShippingInfo(redemption.shippingInfo);
  const locked = redemption.pointsReturned === true;
  const dirty = status !== redemption.status || trackingNumber !== (redemption.trackingNumber ?? '') || note !== (redemption.adminNote ?? '');
  const currentStatus = redemptionBadge(redemption.status);

  async function save() {
    setConfirming(false);
    if (!canWrite || saving) return;
    const result = await mutate(`/api/admin/points/redemptions/${encodeURIComponent(redemption.id)}`, 'PATCH', {
      status: locked ? undefined : status,
      trackingNumber: trackingNumber.trim(),
      adminNote: note.trim(),
    }, '保存兑换订单失败，请重试。');
    if (result) onSaved();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWrite || saving) return;
    if (status === 'cancelled' && !locked) setConfirming(true);
    else void save();
  }

  return (
    <>
      <AdminDrawer open title={canWrite ? '处理兑换订单' : '兑换订单详情'} subtitle={redemption.productName}
        onClose={() => { if (!saving && !confirming) onClose(); }} dirty={dirty && !saving && !confirming}
        footer={canWrite && <div className="flex justify-end">
          <button type="submit" form={formId} className={pointsPrimaryButton}
            disabled={saving || (!dirty && (status !== 'cancelled' || locked))}>保存订单</button>
        </div>}>
        <div className="space-y-4 text-sm tabular-nums">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt className={uiSurfaces.textSecondary}>兑换用户</dt><dd className="break-all">{redemption.userName && `${redemption.userName} · `}{redemption.userEmail || redemption.userId}</dd></div>
            <div><dt className={uiSurfaces.textSecondary}>兑换积分</dt><dd>{redemption.pointsCost.toLocaleString('zh-CN')}</dd></div>
            {redemption.variantName && <div><dt className={uiSurfaces.textSecondary}>规格</dt><dd>{redemption.variantName}</dd></div>}
            <div><dt className={uiSurfaces.textSecondary}>当前状态</dt><dd><span className={currentStatus.className}>{currentStatus.label}</span></dd></div>
            <div><dt className={uiSurfaces.textSecondary}>下单时间</dt><dd>{new Date(redemption.createdAt).toLocaleString('zh-CN')}</dd></div>
          </dl>
          {shipping && <div className={workbenchSubtleBox}>
            <p>收货信息</p>
            <p>{[shipping.name, shipping.phone, shipping.address].filter(Boolean).join(' · ') || '—'}</p>
          </div>}
          {locked && <p role="status" className={workbenchSubtleBox}>积分已退回，兑换状态已锁定。</p>}
          <form id={formId} className="space-y-3" onSubmit={submit}>
            <label className={pointsField}>兑换状态
              <select className={pointsInput} value={status} disabled={locked || saving || !canWrite}
                onChange={(event) => setStatus(event.target.value)}>
                {!redemptionStatuses.some(({ value }) => value === status) && <option value={status}>{status}</option>}
                {redemptionStatuses.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label className={pointsField}>物流单号
              <input className={pointsInput} value={trackingNumber} readOnly={!canWrite} disabled={saving}
                onChange={(event) => setTrackingNumber(event.target.value)} />
            </label>
            <label className={pointsField}>管理员备注
              <textarea className={pointsInput} rows={3} value={note} readOnly={!canWrite} disabled={saving}
                onChange={(event) => setNote(event.target.value)} />
            </label>
          </form>
          {error && <p role="alert" className={workbenchErrorBox}>{error}</p>}
        </div>
      </AdminDrawer>
      <AdminConfirmDialog open={confirming} title="取消兑换订单" tone="danger" confirmLabel="确认取消兑换"
        description="取消后将退还用户积分，并恢复该礼遇的有限库存。积分退还后无法恢复订单状态。"
        onCancel={() => setConfirming(false)} onConfirm={() => void save()} />
      {mfaDialog}
    </>
  );
}
