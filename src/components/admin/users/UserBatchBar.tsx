'use client';

import { useState, type ReactNode } from 'react';
import {
  AdminConfirmDialog,
  AdminStickyBatchBar,
  useAdminMfaAction,
} from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { userErrorMessage, userMutation } from './users-api';
import type { UsersMeta } from './types';

type BatchAction =
  | 'approve'
  | 'reject'
  | 'freeze'
  | 'unfreeze'
  | 'deactivate'
  | 'reactivate'
  | 'assign_template'
  | 'clear_template'
  | 'setTier';

type PendingAction = {
  action: BatchAction;
  optionId: string;
  userIds: readonly string[];
};

type BatchResponse = {
  success?: boolean;
  updated?: number;
  deactivated?: number;
};

export type UserBatchBarProps = {
  selectedIds: readonly string[];
  meta: UsersMeta;
  canWriteCustomers: boolean;
  canWritePricing: boolean;
  allSelected: boolean;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onChanged: () => void;
  disabled?: boolean;
};

const actionLabels: Record<BatchAction, string> = {
  approve: '批量通过',
  reject: '批量拒绝',
  freeze: '批量冻结',
  unfreeze: '批量解冻',
  deactivate: '批量停用',
  reactivate: '批量启用',
  assign_template: '批量分配模板',
  clear_template: '批量清除模板',
  setTier: '批量调等级',
};

const customerActions: readonly BatchAction[] = ['approve', 'reject', 'freeze', 'unfreeze', 'deactivate', 'reactivate'];
const pricingActions: readonly BatchAction[] = ['assign_template', 'clear_template', 'setTier'];

function actionDescription(action: BatchAction, count: number): ReactNode {
  switch (action) {
    case 'approve': return `审核通过选中的 ${count} 个用户。`;
    case 'reject': return `将选中的 ${count} 个用户标记为审核不通过。`;
    case 'freeze': return `对选中的 ${count} 个用户暂停折扣价格、下单和询价功能。`;
    case 'unfreeze': return `解除选中的 ${count} 个用户的冻结状态。`;
    case 'deactivate': return `停用选中的 ${count} 个用户。停用会撤销其活动会话，但订单、积分和授信记录会保留。`;
    case 'reactivate': return `重新启用选中的 ${count} 个用户。`;
    case 'assign_template': return `为选中的 ${count} 个用户套用折扣模板，覆盖当前账户折扣设置。`;
    case 'clear_template': return `清除选中的 ${count} 个用户的折扣模板及模板折扣。`;
    case 'setTier': return `将选中的 ${count} 个用户设置为指定等级。等级发生变化时会清除当前保级进度。`;
  }
}

function optionLabel(action: BatchAction) {
  return action === 'assign_template' ? '折扣模板' : '客户等级';
}

export function UserBatchBar({
  selectedIds,
  meta,
  canWriteCustomers,
  canWritePricing,
  allSelected,
  onSelectAll,
  onClearSelection,
  onChanged,
  disabled = false,
}: UserBatchBarProps) {
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [error, setError] = useState('');

  if (!canWriteCustomers && !canWritePricing) return null;

  function optionsFor(action: BatchAction) {
    if (action === 'assign_template') return meta.templates.map(option => ({ value: option.id, label: option.name }));
    if (action === 'setTier') return meta.tiers.map(tier => ({ value: tier.name, label: tier.name }));
    return [];
  }

  function permissionHint(action: BatchAction) {
    if (customerActions.includes(action) && !canWriteCustomers) return '需要客户管理权限';
    if (pricingActions.includes(action) && !canWritePricing) return '需要价格权限';
    if (action === 'assign_template' && !meta.templates.length) return '暂无折扣模板';
    if (action === 'setTier' && !meta.tiers.length) return '暂无客户等级';
    return undefined;
  }

  function actionDisabled(action: BatchAction) {
    return disabled || mfaPending || !selectedIds.length || Boolean(permissionHint(action));
  }

  function beginAction(action: BatchAction) {
    if (actionDisabled(action)) return;
    setError('');
    const options = optionsFor(action);
    setPending({ action, optionId: options[0]?.value ?? '', userIds: [...selectedIds] });
  }

  function fail(message: string) {
    setError(message);
    show(message, 'error');
  }

  async function confirmAction(reason: string) {
    if (!pending || mfaPending) return;
    const current = pending;
    if (actionDisabled(current.action) || current.userIds.some(id => !selectedIds.includes(id))) {
      setPending(null);
      fail('当前选择已更新，请重新选择用户。');
      return;
    }
    const options = optionsFor(current.action);
    if ((current.action === 'assign_template' || current.action === 'setTier')
      && !options.some((option) => option.value === current.optionId)) {
      setError(`请选择${optionLabel(current.action)}。`);
      return;
    }
    if (current.action === 'deactivate' && !reason.trim()) {
      setError('请填写停用原因。');
      return;
    }

    const body: Record<string, unknown> = { userIds: current.userIds, action: current.action };
    if (current.action === 'assign_template') body.sourceTemplateId = current.optionId;
    if (current.action === 'setTier') body.tier = current.optionId;
    if (current.action === 'deactivate') body.deactivatedReason = reason.trim();

    // Close the confirmation before starting the request so an MFA dialog can take focus.
    setPending(null);
    setError('');
    try {
      const result = await runWithMfa((stepUpToken) => userMutation<BatchResponse>(
        '/api/admin/users/batch', 'POST', body, stepUpToken,
      ));
      if (result.kind === 'cancelled' || result.kind === 'busy') return;
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (!result.response.ok) {
        fail(userErrorMessage(result.response, `${actionLabels[current.action]}失败，请重试。`));
        return;
      }
      const changed = current.action === 'deactivate'
        ? result.response.data?.deactivated
        : result.response.data?.updated;
      show(`${actionLabels[current.action]}已完成${typeof changed === 'number' ? `，实际更新 ${changed} 个用户` : ''}`, 'success');
      onChanged();
    } catch {
      fail(`${actionLabels[current.action]}失败，请检查网络后重试。`);
    }
  }

  const pendingOptions = pending ? optionsFor(pending.action) : [];
  const pendingNeedsReason = pending?.action === 'deactivate';
  const pendingNeedsOption = pending?.action === 'assign_template' || pending?.action === 'setTier';

  const actions = [...customerActions, ...pricingActions].map((action) => ({
    id: action,
    label: actionLabels[action],
    onClick: () => beginAction(action),
    variant: action === 'deactivate' ? 'danger' as const : 'default' as const,
    disabled: actionDisabled(action),
    permissionHint: permissionHint(action),
  }));

  return (
    <>
      {error && (
        <p role="alert" className={`mb-2 rounded-lg border px-3 py-2 text-sm ${uiSurfaces.statusError}`}>
          {error}
        </p>
      )}
      <AdminStickyBatchBar
        selectedCount={selectedIds.length}
        actions={actions}
        onSelectAll={onSelectAll}
        onClearSelection={onClearSelection}
        allSelected={allSelected}
        selectAllLabel="全选本页"
      />
      <AdminConfirmDialog
        open={pending != null}
        title={pending ? actionLabels[pending.action] : ''}
        description={(
          <div className="space-y-3">
            <p>{pending ? actionDescription(pending.action, pending.userIds.length) : ''}</p>
            {pendingNeedsOption && pending && (
              <label className={`block space-y-1.5 text-sm ${uiSurfaces.textSecondary}`}>
                <span>{optionLabel(pending.action)}</span>
                <select
                  aria-label={optionLabel(pending.action)}
                  className={`w-full ${uiSurfaces.input}`}
                  value={pending.optionId}
                  onChange={(event) => setPending((current) => current ? { ...current, optionId: event.target.value } : current)}
                >
                  {pendingOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        tone={pending?.action === 'deactivate' || pending?.action === 'reject' ? 'danger' : 'default'}
        confirmLabel={pending ? `确认${actionLabels[pending.action]}` : '确认'}
        cancelLabel="取消"
        reason={pendingNeedsReason ? { label: '停用原因', placeholder: '请说明停用原因' } : undefined}
        onCancel={() => setPending(null)}
        onConfirm={(reason) => { void confirmAction(reason); }}
      />
      {mfaDialog}
    </>
  );
}
