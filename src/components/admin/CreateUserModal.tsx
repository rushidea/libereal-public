'use client';

import { useId, useState } from 'react';
import { AdminDrawer, useAdminMfaAction } from '@/components/admin/workbench';
import { useToast } from '@/context/ToastContext';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/lib/password-policy';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { approvalLabels, roleLabels } from './users/user-display';
import { emptyInstitution, InstitutionFields, UserField, userInputClass, userPrimaryClass, type InstitutionDraft } from './users/user-form-fields';
import { userErrorMessage, userMutation } from './users/users-api';
import type { UsersMeta } from './users/types';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  tiers: UsersMeta['tiers'];
  canWritePricing: boolean;
  canManageRoles: boolean;
};

type Draft = {
  name: string;
  email: string;
  password: string;
  role: keyof typeof roleLabels;
  institution: InstitutionDraft;
  phone: string;
  tier: string;
  approvalStatus: keyof typeof approvalLabels;
};

const initialDraft: Draft = {
  name: '', email: '', password: '', role: 'customer', phone: '', tier: '', approvalStatus: 'approved',
  institution: { ...emptyInstitution, institutionType: '高校' },
};

export default function CreateUserModal({ open, ...props }: Props) {
  return open ? <CreateUserDrawer {...props} /> : null;
}

function CreateUserDrawer({ onClose, onCreated, tiers, canWritePricing, canManageRoles }: Omit<Props, 'open'>) {
  const formId = useId();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();
  const { show } = useToast();
  const [draft, setDraft] = useState(initialDraft);
  const [error, setError] = useState('');
  const role = canManageRoles ? draft.role : 'customer';
  const tier = canWritePricing && tiers.some(item => item.name === draft.tier) ? draft.tier : '';

  function change<K extends keyof Draft>(field: K, value: Draft[K]) {
    setDraft(current => ({ ...current, [field]: value }));
  }

  function fail(message: string) {
    setError(message);
    show(message, 'error');
  }

  async function submit() {
    if (mfaPending) return;
    setError('');
    const body = {
      ...draft.institution,
      name: draft.name.trim(),
      email: draft.email.trim(),
      password: draft.password,
      phone: draft.phone.trim(),
      role,
      approvalStatus: draft.approvalStatus,
      ...(tier ? { tier } : {}),
    };
    try {
      const result = await runWithMfa(token => userMutation<{ user: { email: string } }>(
        '/api/admin/users', 'POST', body, token,
      ));
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (result.kind !== 'response') return;
      if (!result.response.ok) {
        fail(userErrorMessage(result.response, '创建用户失败，请检查资料后重试。'));
        return;
      }
      show(`已创建 ${result.response.data?.user?.email ?? body.email}`, 'success');
      onCreated();
      onClose();
    } catch {
      fail('创建用户失败，请检查网络后重试。');
    }
  }

  return (
    <>
      <AdminDrawer
        open title="创建用户" width="xl"
        onClose={() => { if (!mfaPending) onClose(); }}
        dirty={!mfaPending && JSON.stringify(draft) !== JSON.stringify(initialDraft)}
        footer={<button type="submit" form={formId} className={userPrimaryClass} disabled={mfaPending}>{mfaPending ? '创建中…' : '创建用户'}</button>}
      >
        <form id={formId} className="space-y-4" aria-busy={mfaPending} onSubmit={event => { event.preventDefault(); void submit(); }}>
          <fieldset disabled={mfaPending} className="grid gap-3 sm:grid-cols-2">
            <UserField label="用户名">
              <input className={userInputClass} value={draft.name} onChange={event => change('name', event.target.value)} />
            </UserField>
            <UserField label="邮箱">
              <input required type="email" maxLength={254} autoComplete="off" className={userInputClass} value={draft.email} onChange={event => change('email', event.target.value)} />
            </UserField>
            <UserField label="初始密码">
              <input
                required type="password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH}
                autoComplete="new-password" className={userInputClass} value={draft.password}
                onChange={event => change('password', event.target.value)} placeholder={`至少 ${PASSWORD_MIN_LENGTH} 位`}
              />
            </UserField>
            <UserField label="电话">
              <input type="tel" className={userInputClass} value={draft.phone} onChange={event => change('phone', event.target.value)} />
            </UserField>
            <UserField label="角色">
              <select className={userInputClass} value={role} disabled={!canManageRoles} onChange={event => change('role', event.target.value as Draft['role'])}>
                <option value="customer">{roleLabels.customer}</option>
                {canManageRoles && <option value="admin">{roleLabels.admin}</option>}
              </select>
            </UserField>
            <UserField label="等级">
              <select className={userInputClass} value={tier} disabled={!canWritePricing || !tiers.length} onChange={event => change('tier', event.target.value)}>
                <option value="">按系统默认等级</option>
                {tiers.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </UserField>
            <UserField label="审核状态">
              <select className={userInputClass} value={draft.approvalStatus} onChange={event => change('approvalStatus', event.target.value as Draft['approvalStatus'])}>
                {Object.entries(approvalLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </UserField>
          </fieldset>
          <fieldset disabled={mfaPending} className="grid gap-3 sm:grid-cols-2">
            <legend className={`mb-2 text-sm font-semibold ${uiSurfaces.titleText}`}>机构资料</legend>
            <InstitutionFields value={draft.institution} onChange={(field, value) => change('institution', { ...draft.institution, [field]: value })} />
          </fieldset>
          {role === 'admin' && <p className={uiSurfaces.statusInfo}>创建后可在「权限与审计」中分配后台权限。</p>}
          {error && <p role="alert" className={uiSurfaces.statusError}>{error}</p>}
        </form>
      </AdminDrawer>
      {mfaDialog}
    </>
  );
}
