import Link from 'next/link';
import { formatBluePointsFromCents, validatePointsTarget } from '@/lib/points';
import { usePointsMutation } from '../points/points-workbench-requests';
import { useAdminPointsPermissions } from '../points/useAdminPointsPermissions';
import { useState, type ReactNode } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { CUSTOMER_IDENTITY_OPTIONS, INTERNAL_IDENTITY_OPTIONS, isAssignableIdentity } from '@/lib/identity-options';
import { PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '@/lib/password-policy';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { RetentionStatus, AuditTimeline, TierHistoryTimeline } from './UserDetailTimeline';
import { UserField, InstitutionFields, userButtonClass, userInputClass, userPrimaryClass, type InstitutionDraft } from './user-form-fields';
import { useAdminMfaAction } from '@/components/admin/workbench';
import { getKycDocTypeLabel, getKycExpiresAt, resolveEffectiveKycStatus } from '@/lib/kyc';
import { userErrorMessage, userMutation } from './users-api';
import { approvalLabels, creditStatusLabels, formatUserDate, formatUserMoney, roleLabels, UserBadge, userLabel, UserStatusBadges } from './user-display';
import type { TierRecalculation, UserDetail, UsersMeta } from './types';

export type ProfileDraft = InstitutionDraft & {
  name: string;
  email: string;
  phone: string;
  identity: string;
  password: string;
};

export type CreditDraft = {
  overrideLimit: string;
  temporaryLimit: string;
  temporaryUntil: string;
  paymentTermDays: string;
  status: string;
  reason: string;
};

export type StatusActionKind = 'approve' | 'pending' | 'reject' | 'freeze' | 'unfreeze' | 'blacklist' | 'unblacklist' | 'deactivate' | 'reactivate';

function Panel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className={`space-y-3 rounded-brand-lg p-4 ${uiSurfaces.panel}`}>
      <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{title}</h3>
      {description && <p className={`text-xs leading-5 ${uiSurfaces.textSecondary}`}>{description}</p>}
      {children}
    </section>
  );
}

function DetailValue({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={`text-xs ${uiSurfaces.textSecondary}`}>{label}</dt>
      <dd className={`mt-1 break-words text-sm font-medium tabular-nums ${uiSurfaces.titleText}`}>{value}</dd>
    </div>
  );
}

const groupStatusLabels: Record<string, string> = { pending: '待审核', active: '已生效', archived: '已归档' };
const identityOptions = [...CUSTOMER_IDENTITY_OPTIONS, ...INTERNAL_IDENTITY_OPTIONS];

function reviewValue(value: string | null | undefined) {
  return value?.trim() || '未填写';
}

function UserPoints({ user }: { user: UserDetail }) {
  const { canWrite } = useAdminPointsPermissions();
  const { mutate, saving, error, setError, mfaDialog } = usePointsMutation();
  const [amount, setAmount] = useState('');
  const [saved, setSaved] = useState<number>();
  async function save() {
    const setTo = Number(amount);
    const check = validatePointsTarget(setTo);
    if (!amount.trim() || !check.valid) return setError(check.error || '请填写绿色积分余额。');
    const result = await mutate<{ newPoints: number }>('/api/admin/points/adjust', 'POST', {
      userId: user.id, walletType: 'rebate_points', setTo, reason: '管理员设置绿色积分余额',
    }, '绿色积分调整失败。');
    if (result) {
      setSaved(result.newPoints);
      setAmount('');
    }
  }
  return (
    <Panel title="积分账户">
      <div className="space-y-2 text-sm tabular-nums">
        <p>绿色积分 · 可用 {saved ?? user.rebatePoints ?? 0} 绿分 · 待解冻 {user.pendingRebatePoints ?? 0} 绿分</p>
        <p>蓝色积分 · {formatBluePointsFromCents(user.cashWalletCents ?? 0)} 蓝分，请前往
          <Link className={`inline-flex min-h-11 md:min-h-8 items-center ${uiSurfaces.textInteractive}`} href="/admin/points/inject">蓝色积分注入</Link>管理。
        </p>
        {canWrite && (
          <div className="flex flex-wrap items-end gap-2">
            <label>绿色积分目标余额
              <input
                className={userInputClass} type="number" min="0" step="1" value={amount} disabled={saving}
                onChange={event => setAmount(event.target.value)}
              />
            </label>
            <button type="button" className={userButtonClass} disabled={saving || !amount} onClick={() => void save()}>设置绿色积分</button>
          </div>
        )}
        {error && <p role="alert" className={uiSurfaces.statusError}>{error}</p>}
        {saved !== undefined && <p role="status">已更新为 {saved} 绿分</p>}
        {mfaDialog}
      </div>
    </Panel>
  );
}

function AdminKycReviewPanel({
  user,
  canEditStatus,
  onChanged,
}: {
  user: UserDetail;
  canEditStatus: boolean;
  onChanged?: () => void;
}) {
  const [imageOpen, setImageOpen] = useState(false);
  const [imageKey, setImageKey] = useState(0);
  const [rejectNote, setRejectNote] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const rawKycStatus = user.kycStatus ?? 'none';
  const latest = user.kycSubmissions?.[0] ?? null;
  const effectiveKyc = resolveEffectiveKycStatus({
    kycStatus: rawKycStatus,
    kycVerifiedAt: user.kycVerifiedAt,
    kycDocType: user.kycDocType,
    userIdentity: user.identity,
  });
  const kycStatus = effectiveKyc.status;
  const kycExpiresAt = rawKycStatus === 'approved'
    ? getKycExpiresAt(user.kycVerifiedAt, { kycDocType: user.kycDocType, userIdentity: user.identity })
    : null;
  const tone = effectiveKyc.expired
    ? 'warning'
    : kycStatus === 'approved' ? 'success' : kycStatus === 'pending' ? 'warning' : kycStatus === 'rejected' ? 'error' : 'default';
  const label = effectiveKyc.expired
    ? '已到期'
    : kycStatus === 'approved' ? '已通过' : kycStatus === 'pending' ? '待审核' : kycStatus === 'rejected' ? '已驳回' : '未认证';

  const canApproveAccountTogether = user.role !== 'admin'
    && (user.approvalStatus || (user.isNewUser ? 'pending' : 'approved')) === 'pending'
    && user.registrationStage === 'formal';

  async function submitReview(action: 'approve' | 'reject' | 'purge_image', deleteImageNow = false, approveAccount = false) {
    if (working || mfaPending) return;
    setWorking(true);
    setError('');
    setStatusMsg('');
    try {
      const result = await runWithMfa(token =>
        userMutation<{ ok?: boolean; accountApproved?: boolean; invitationRewarded?: boolean; rewardPoints?: number }>(
          `/api/admin/users/${encodeURIComponent(user.id)}/kyc/review`,
          'POST',
          {
            action,
            note: rejectNote.trim() || undefined,
            deleteImageNow,
            approveAccount,
          },
          token,
        ),
      );
      if (result.kind === 'authenticator-required') {
        setError(result.message);
        return;
      }
      if (result.kind !== 'response') return;
      if (!result.response.ok) {
        setError(userErrorMessage(result.response, '操作失败，请重试。'));
        return;
      }
      const rewardSuffix = result.response.data?.invitationRewarded
        ? ` 双方已各获得 ${(result.response.data.rewardPoints ?? 2000).toLocaleString('zh-CN')} 绿色积分。`
        : '';
      setStatusMsg(
        action === 'approve'
          ? (result.response.data?.accountApproved ? `已通过身份认证并批准账号。${rewardSuffix}` : `已通过身份认证。${rewardSuffix}`)
          : action === 'reject'
            ? '已驳回，已通知用户重新提交。'
            : '已立即销毁证件原图。',
      );
      if (action === 'purge_image' || deleteImageNow) {
        setImageOpen(false);
      }
      setRejectNote('');
      onChanged?.();
    } finally {
      setWorking(false);
    }
  }

  return (
    <Panel title="身份认证">
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className={uiSurfaces.textSecondary}>当前状态：</span>
          <UserBadge tone={tone}>{label}</UserBadge>
          {user.kycDocType && <span className={uiSurfaces.textSecondary}>证件：{getKycDocTypeLabel(user.kycDocType)}</span>}
          {user.kycVerifiedAt && <span className={uiSurfaces.textSecondary}>通过于 {formatUserDate(user.kycVerifiedAt)}</span>}
          {!latest && kycExpiresAt && <span className={uiSurfaces.textSecondary}>预计到期时间：{formatUserDate(kycExpiresAt.toISOString())}</span>}
        </div>
        {user.kycRejectReason && (
          <p className={uiSurfaces.statusError}>上次驳回原因：{user.kycRejectReason}</p>
        )}
        {latest && (
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <DetailValue label="提交时间" value={formatUserDate(latest.createdAt)} />
            <DetailValue label="拍摄方式" value={latest.captureSource === 'mobile_handoff' ? '手机扫码拍照' : '本机拍照'} />
            <DetailValue label="原图状态" value={latest.hasImage ? '已加密保存（含核验水印）' : (latest.imageDeletedAt ? `已销毁（${formatUserDate(latest.imageDeletedAt)}）` : '无原图')} />
            <DetailValue label="计划销毁时间" value={latest.imageDeleteAfterAt ? formatUserDate(latest.imageDeleteAfterAt) : '—'} />
            {kycExpiresAt && (
              <DetailValue label="预计到期时间" value={formatUserDate(kycExpiresAt.toISOString())} />
            )}
          </dl>
        )}
        {latest?.hasImage && (
          <div className="space-y-2">
            <button
              type="button"
              className={userButtonClass}
              onClick={() => {
                setImageOpen(prev => !prev);
                setImageKey(v => v + 1);
              }}
            >
              {imageOpen ? '隐藏核验照片' : '查看核验照片（将记录审计日志）'}
            </button>
            {imageOpen && (
              <div className={`overflow-hidden rounded-lg border p-2 ${uiSurfaces.border} ${uiSurfaces.bgContainer}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  key={imageKey}
                  src={`/api/admin/users/${encodeURIComponent(user.id)}/kyc/image?v=${imageKey}`}
                  alt="已加水印的身份认证证件照片"
                  className="max-h-96 w-full object-contain"
                />
              </div>
            )}
          </div>
        )}
        {canEditStatus && latest && (
          <div className={`space-y-2 border-t pt-3 ${uiSurfaces.border}`}>
            <input
              type="text"
              placeholder="审核备注 / 驳回原因（可选）"
              value={rejectNote}
              onChange={e => setRejectNote(e.target.value)}
              className={`${userInputClass} w-full`}
            />
            <div className="flex flex-wrap gap-2">
              {kycStatus !== 'approved' && (
                <button
                  type="button"
                  className={userPrimaryClass}
                  disabled={working || mfaPending}
                  onClick={() => void submitReview('approve', false, canApproveAccountTogether)}
                >
                  {canApproveAccountTogether ? '通过认证并批准账号' : '通过认证（7 日后自动删图）'}
                </button>
              )}
              {kycStatus !== 'rejected' && (
                <button type="button" className={`${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`} disabled={working || mfaPending} onClick={() => void submitReview('reject', false)}>
                  驳回重交
                </button>
              )}
              {latest.hasImage && (
                <button type="button" className={userButtonClass} disabled={working || mfaPending} onClick={() => void submitReview('purge_image', true)}>
                  立即销毁原图
                </button>
              )}
            </div>
          </div>
        )}
        {error && <p role="alert" className={uiSurfaces.statusError}>{error}</p>}
        {statusMsg && <p role="status" className={uiSurfaces.statusSuccess}>{statusMsg}</p>}
        {mfaDialog}
      </div>
    </Panel>
  );
}

export function ProfileTab({
  user, draft, actorId, busy, canEditProfile, canEditStatus, canManageRoles, canPromote, onChange, onSave, onStatusAction, onPromote, onKycChanged,
}: {
  user: UserDetail;
  draft: ProfileDraft;
  actorId: string;
  busy: boolean;
  canEditProfile: boolean;
  canEditStatus: boolean;
  canManageRoles: boolean;
  canPromote: boolean;
  onChange: (field: keyof ProfileDraft, value: string) => void;
  onSave: () => void;
  onStatusAction: (action: StatusActionKind) => void;
  onPromote: () => void;
  onKycChanged?: () => void;
}) {
  const approval = user.approvalStatus || (user.isNewUser ? 'pending' : 'approved');
  const isAdmin = user.role === 'admin';
  const isIncompleteProfile = user.registrationStage === 'email_verified';
  const approvalLabel = userLabel(approvalLabels, approval);

  const reviewItems: Array<{ label: string; value: ReactNode }> = [
    { label: '姓名', value: reviewValue(user.name) },
    { label: '身份', value: reviewValue(user.identity) },
    {
      label: '邮箱与验证',
      value: `${reviewValue(user.email)}（${user.emailVerified ? `已验证 · ${formatUserDate(user.emailVerified)}` : '未验证'}）`,
    },
    {
      label: '手机号与验证',
      value: `${reviewValue(user.phone)}（${user.phoneVerifiedAt ? `已验证 · ${formatUserDate(user.phoneVerifiedAt)}` : '未验证'}）`,
    },
    { label: '机构类型', value: reviewValue(user.institutionType) },
    { label: '机构名称', value: reviewValue(user.institutionName || user.school || user.institution) },
    { label: '组织单元', value: reviewValue(user.institutionUnit || user.college) },
    { label: '部门 / 学系', value: reviewValue(user.department || user.major) },
    { label: '具体单元', value: reviewValue(user.institutionFacility || user.building) },
    { label: 'PI 实验室', value: reviewValue(user.piLab) },
    { label: '依托实验室', value: reviewValue(user.affiliatedLab) },
    { label: '注册时间', value: formatUserDate(user.createdAt) },
    { label: '资料完善时间', value: isIncompleteProfile ? '尚未完善' : formatUserDate(user.profileCompletedAt) },
    { label: '协议签署时间', value: formatUserDate(user.legalAcceptedAt) },
  ];

  return (
    <div className="space-y-4" data-testid="user-detail-profile-tab">
      <Panel title="注册资料与审核">
        <UserStatusBadges user={user} />
        {isIncompleteProfile ? (
          <p role="note" className={`rounded-lg px-3 py-2 text-sm leading-6 ${uiSurfaces.statusWarning}`}>
            该用户仅完成第 1 步邮箱验证，尚未提交手机号与机构资料，暂不可审核通过（用户下次登录将自动前往完善资料页）。
          </p>
        ) : approval === 'pending' ? (
          <p role="note" className={`rounded-lg px-3 py-2 text-sm leading-6 ${uiSurfaces.statusInfo}`}>
            该用户已完成邮箱与手机验证并提交机构资料，请核对以下信息后决定是否通过。
          </p>
        ) : null}

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="注册资料核验摘要">
          {reviewItems.map(item => (
            <DetailValue key={item.label} label={item.label} value={item.value} />
          ))}
        </dl>

        {canEditStatus && (
          <div className={`space-y-3 border-t pt-3 ${uiSurfaces.border}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs ${uiSurfaces.textSecondary}`}>当前审批状态：</span>
                <UserBadge tone={approval === 'approved' ? 'success' : approval === 'rejected' ? 'error' : 'warning'}>
                  {approvalLabel}
                </UserBadge>
              </div>
              <div className="flex flex-wrap gap-2">
                {approval !== 'approved' && (
                  <button
                    type="button"
                    className={userPrimaryClass}
                    disabled={busy || isIncompleteProfile || user.kycStatus === 'pending'}
                    title={
                      isIncompleteProfile
                        ? '该用户尚未完成手机号与机构资料填写，暂不可审核通过'
                        : user.kycStatus === 'pending'
                          ? '请先在下方「身份认证」面板核验照片并通过认证并批准账号'
                          : undefined
                    }
                    onClick={() => onStatusAction('approve')}
                  >
                    通过审核
                  </button>
                )}
                {approval !== 'pending' && (
                  <button type="button" className={userButtonClass} disabled={busy} onClick={() => onStatusAction('pending')}>
                    设为待审核
                  </button>
                )}
                {approval !== 'rejected' && (
                  <button type="button" className={`${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`} disabled={busy} onClick={() => onStatusAction('reject')}>
                    拒绝审核
                  </button>
                )}
              </div>
            </div>

            <div className={`space-y-3 border-t pt-3 ${uiSurfaces.border}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>临时冻结</p>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>可正常登录查看历史记录，但暂停折扣价、下单和询价功能。</p>
                </div>
                <button type="button" className={userButtonClass} disabled={busy} onClick={() => onStatusAction(user.isFrozen ? 'unfreeze' : 'freeze')}>
                  {user.isFrozen ? '解除冻结' : '冻结账户'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>账户限制</p>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>风控标记状态，用于限制高风险业务操作。</p>
                </div>
                <button type="button" className={userButtonClass} disabled={busy} onClick={() => onStatusAction(user.isBlacklisted ? 'unblacklist' : 'blacklist')}>
                  {user.isBlacklisted ? '解除账户限制' : '限制账户'}
                </button>
              </div>

              {user.id !== actorId && (
                <div className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${uiSurfaces.border}`}>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--brand-color-error-text)]">危险操作 · 停用账号</p>
                    <p className={`text-xs ${uiSurfaces.textSecondary}`}>禁止登录并立即撤销现有会话，历史订单、积分与授信记录保留。</p>
                  </div>
                  <button
                    type="button" className={user.deactivatedAt ? userButtonClass : `${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`} disabled={busy}
                    onClick={() => onStatusAction(user.deactivatedAt ? 'reactivate' : 'deactivate')}
                  >
                    {user.deactivatedAt ? '重新启用' : '停用账户'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {user.deactivatedAt && (
          <p className={`text-sm ${uiSurfaces.textSecondary}`}>
            停用时间 {formatUserDate(user.deactivatedAt)}{user.deactivatedReason && ` · ${user.deactivatedReason}`}
          </p>
        )}
      </Panel>

      <AdminKycReviewPanel user={user} canEditStatus={canEditStatus} onChanged={onKycChanged} />

      <Panel title="编辑基本资料">
        <fieldset disabled={busy || !canEditProfile} className="grid gap-3 sm:grid-cols-2">
          <UserField label="姓名"><input className={userInputClass} value={draft.name} onChange={event => onChange('name', event.target.value)} /></UserField>
          <UserField label="邮箱"><input type="email" maxLength={254} className={userInputClass} value={draft.email} onChange={event => onChange('email', event.target.value)} /></UserField>
          <UserField label="电话"><input type="tel" className={userInputClass} value={draft.phone} onChange={event => onChange('phone', event.target.value)} /></UserField>
          <UserField label="身份">
            <select className={userInputClass} value={draft.identity} onChange={event => onChange('identity', event.target.value)}>
              <option value="">未填写</option>
              {identityOptions.map(option => <option key={option} value={option}>{option}</option>)}
              {draft.identity && !isAssignableIdentity(draft.identity) && <option value={draft.identity}>{draft.identity}（历史值）</option>}
            </select>
          </UserField>
          <InstitutionFields value={draft} onChange={onChange} />
          {canEditProfile && (
            <UserField label="新密码（可选）">
              <input
                type="password" autoComplete="new-password" className={userInputClass} value={draft.password}
                minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} onChange={event => onChange('password', event.target.value)}
              />
            </UserField>
          )}
        </fieldset>
        {canEditProfile && (
          <button type="button" data-testid="user-detail-save-profile" className={userPrimaryClass} onClick={onSave} disabled={busy}>保存基本资料</button>
        )}
      </Panel>

      <Panel title="账户角色">
        <UserBadge tone={isAdmin ? 'info' : 'default'}>{userLabel(roleLabels, user.role)}</UserBadge>
        {isAdmin && canManageRoles && <Link href="/admin/access" className={`ms-3 ${uiSurfaces.linkButton}`}>管理后台权限</Link>}
        {!isAdmin && canEditStatus && canManageRoles && (
          <div>
            <button type="button" className={userButtonClass} disabled={busy || !canPromote} onClick={onPromote}>
              <ShieldCheck size={16} aria-hidden="true" />设为管理员
            </button>
            {!canPromote && <p className={`mt-2 text-sm ${uiSurfaces.textSecondary}`}>请先解除账号冻结、停用或限制。</p>}
          </div>
        )}
      </Panel>
    </div>
  );
}

const tierActions = { maintain: '维持', upgrade: '升级', retained: '保级', downgrade: '降级' };
const discount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export function TierTab({
  user, meta, tierDraft, recalculation, canEdit, canReadPricing, canReadCredit, canReadSpend, canRecalculate, busy, onTierChange, onSaveTier, onRecalculate,
}: {
  user: UserDetail;
  meta: UsersMeta;
  tierDraft: string;
  recalculation: TierRecalculation | null;
  canEdit: boolean;
  canReadPricing: boolean;
  canReadCredit: boolean;
  canReadSpend: boolean;
  canRecalculate: boolean;
  busy: boolean;
  onTierChange: (value: string) => void;
  onSaveTier: () => void;
  onRecalculate: () => void;
}) {
  const { tiers } = meta;
  return (
    <div className="space-y-4" data-testid="user-detail-tier-tab">
      <Panel title="等级与 24 月消费">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <DetailValue label="当前等级" value={user.tier} />
          <DetailValue label="最近 24 月已完成消费" value={formatUserMoney(canReadSpend ? user.spend24m : null)} />
          <DetailValue label="等级评估时间" value={formatUserDate(user.tierEvaluatedAt)} />
        </dl>
        {canEdit && (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <UserField label="手动调整等级">
                <select className={userInputClass} value={tierDraft} disabled={busy || !tiers.length} onChange={event => onTierChange(event.target.value)}>
                  {tiers.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
                  {!tiers.some(item => item.name === tierDraft) && <option value={tierDraft}>{tierDraft}</option>}
                </select>
              </UserField>
              <button type="button" className={userPrimaryClass} disabled={busy || !tiers.length || tierDraft === user.tier} onClick={onSaveTier}>保存等级</button>
            </div>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>手动改级会清除当前保级进度，并写入等级历史。</p>
          </>
        )}
        {canRecalculate && (
          <button type="button" className={userButtonClass} disabled={busy} onClick={onRecalculate}>
            <RefreshCw size={16} aria-hidden="true" />手动重算等级
          </button>
        )}
        {recalculation && (
          <div role="status" className={`space-y-1 ${uiSurfaces.statusInfo}`}>
            <p className="font-medium">本次重算 {userLabel(tierActions, recalculation.action)}（{recalculation.action}）</p>
            <p>{recalculation.previousTier} → {recalculation.newTier} · 合格等级 {recalculation.qualifiedTier}{canReadSpend && <> · 24 月消费 {formatUserMoney(recalculation.spend24m)}</>}</p>
          </div>
        )}
      </Panel>

      <UserPoints key={user.id} user={user} />

      <RetentionStatus user={user} />

      <Panel title="等级策略">
        {!canReadPricing && !canReadCredit ? <p className={`text-sm ${uiSurfaces.textSecondary}`}>等级门槛与折扣需要价格读取权限。</p> : tiers.length > 0 ? (
          <div className={`overflow-x-auto ${uiSurfaces.focusRing}`} role="region" aria-label="等级策略表" tabIndex={0}>
            <table className="w-full min-w-[23rem] text-sm">
              <thead className={uiSurfaces.toolbar}><tr>
                {['等级', ...(canReadPricing ? ['24 月消费门槛', '折扣'] : []), ...(canReadCredit ? ['基础授信'] : [])].map(label => <th key={label} scope="col" className="px-2 py-2 text-left font-medium">{label}</th>)}
              </tr></thead>
              <tbody>{tiers.map(item => (
                <tr key={item.name} className={`border-t tabular-nums ${uiSurfaces.border}`}>
                  <th scope="row" className="px-2 py-2 text-left font-medium">{item.name}</th>
                  {canReadPricing && <>
                    <td className="px-2 py-2">{formatUserMoney(item.min)}</td>
                    <td className="px-2 py-2">{item.discountRate == null ? '—' : `${discount.format(item.discountRate * 10)} 折`}</td>
                  </>}
                  {canReadCredit && <td className="px-2 py-2">{formatUserMoney(item.creditLimit)}</td>}
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>等级策略暂不可用。</p>}
      </Panel>
      <Panel title="等级历史"><TierHistoryTimeline history={user.tierHistory} canReadSpend={canReadSpend} /></Panel>
    </div>
  );
}

function isOverdue(row: NonNullable<UserDetail['receivables']>[number], now: number) {
  return row.status === 'overdue' || !!(row.dueAt && new Date(row.dueAt).getTime() < now);
}

export function CreditTab({ user, draft, canEdit, canReadCredit, busy, asOf, onChange, onSave }: {
  user: UserDetail;
  draft: CreditDraft;
  canEdit: boolean;
  canReadCredit: boolean;
  busy: boolean;
  asOf: number;
  onChange: (field: keyof CreditDraft, value: string) => void;
  onSave: () => void;
}) {
  const account = user.creditAccount;
  const receivables = user.receivables ?? [];
  const unsettled = receivables.reduce((sum, row) => sum + row.amount, 0);
  const creditFields = [
    ['overrideLimit', '永久覆盖额度（留空清除）', 'decimal'],
    ['temporaryLimit', '临时额度', 'decimal'],
    ['paymentTermDays', '账期天数', 'numeric'],
    ['reason', '调整原因（可选）', 'text'],
  ] as const;

  return (
    <div className="space-y-4" data-testid="user-detail-credit-tab">
      <Panel title="授信账户">
        {!canReadCredit ? <p className={`text-sm ${uiSurfaces.textSecondary}`}>授信与应收信息需要财务读取权限。</p> : account ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <DetailValue label="基础额度" value={formatUserMoney(account.baseLimit)} />
            <DetailValue label="永久覆盖额度" value={formatUserMoney(account.overrideLimit)} />
            <DetailValue label="有效额度" value={formatUserMoney(account.effectiveLimit)} />
            <DetailValue label="已用额度" value={formatUserMoney(account.usedAmount)} />
            <DetailValue label="可用额度" value={formatUserMoney(account.availableAmount)} />
            <DetailValue label="临时额度" value={formatUserMoney(account.temporaryLimit)} />
            <DetailValue label="临时额度截止" value={formatUserDate(account.temporaryUntil)} />
            <DetailValue label="账期" value={`${account.paymentTermDays} 天`} />
            <DetailValue label="授信状态" value={userLabel(creditStatusLabels, account.status)} />
            <DetailValue label="状态来源" value={userLabel({ system: '系统', manual: '人工' }, account.statusSource)} />
            <DetailValue label="人工解锁时间" value={formatUserDate(account.manuallyUnlockedAt)} />
          </dl>
        ) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>尚未建立授信账户。</p>}
      </Panel>

      {canEdit && (
        <Panel title="调整授信" description={account ? undefined : '首次保存时会按当前等级建立授信账户。'}>
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            {creditFields.map(([key, label, inputMode]) => (
              <UserField key={key} label={label}>
                <input inputMode={inputMode} className={userInputClass} value={draft[key]} onChange={event => onChange(key, event.target.value)} />
              </UserField>
            ))}
            <UserField label="临时额度截止">
              <input type="datetime-local" className={userInputClass} value={draft.temporaryUntil} onChange={event => onChange('temporaryUntil', event.target.value)} />
            </UserField>
            <UserField label="授信状态">
              <select className={userInputClass} value={draft.status} onChange={event => onChange('status', event.target.value)}>
                {Object.entries(creditStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </UserField>
          </fieldset>
          <button type="button" className={userPrimaryClass} disabled={busy} onClick={onSave}>保存授信调整</button>
        </Panel>
      )}

      <Panel title="未结应收与逾期">
        {!canReadCredit ? <p className={`text-sm ${uiSurfaces.textSecondary}`}>授信与应收信息需要财务读取权限。</p> : <>
          <dl className="grid grid-cols-3 gap-3">
            <DetailValue label="未结笔数" value={receivables.length.toLocaleString('zh-CN')} />
            <DetailValue label="未结金额" value={formatUserMoney(unsettled)} />
            <DetailValue label="逾期金额" value={formatUserMoney(user.overdueBalance)} />
          </dl>
          {receivables.length > 0 ? (
            <div role="region" aria-label="未结应收表" tabIndex={0} className={`overflow-x-auto ${uiSurfaces.focusRing}`}>
              <table className="w-full min-w-[25rem] text-sm">
                <thead className={uiSurfaces.toolbar}><tr>
                  {['订单', '金额', '状态', '到期时间'].map(label => <th key={label} scope="col" className="px-2 py-2 text-left font-medium">{label}</th>)}
                </tr></thead>
                <tbody>{receivables.map(row => {
                  const overdue = isOverdue(row, asOf);
                  return (
                    <tr key={row.id} className={`border-t tabular-nums ${uiSurfaces.border}`}>
                      <th scope="row" className="max-w-40 break-all px-2 py-2 text-left font-normal">{row.orderId}</th>
                      <td className="whitespace-nowrap px-2 py-2">{formatUserMoney(row.amount)}</td>
                      <td className="whitespace-nowrap px-2 py-2"><UserBadge tone={overdue ? 'error' : 'default'}>{overdue ? '逾期' : '未结'}</UserBadge></td>
                      <td className="whitespace-nowrap px-2 py-2">{formatUserDate(row.dueAt)}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          ) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无未结应收。</p>}
        </>}
      </Panel>
    </div>
  );
}

export function OrganizationTab({
  user,
  meta,
  canEdit,
  canReadOrganizations,
  canWriteOrganizations,
  canWritePoints,
  templateDraft,
  busy,
  onTemplateChange,
  onSaveTemplate,
  onClearTemplate,
  onOrgCreationGrant,
  onCreateResearchGroup,
  onJoinResearchGroup,
  onApproveResearchGroup,
  onRejectResearchGroup,
  onRemoveResearchGroupMember,
}: {
  user: UserDetail;
  meta: UsersMeta;
  canEdit: boolean;
  canReadOrganizations: boolean;
  canWriteOrganizations: boolean;
  canWritePoints: boolean;
  templateDraft: string;
  busy: boolean;
  onTemplateChange: (value: string) => void;
  onSaveTemplate: () => void;
  onClearTemplate: () => void;
  onOrgCreationGrant: (allowed: boolean) => void;
  onCreateResearchGroup: (name: string) => void;
  onJoinResearchGroup: (groupId: string) => void;
  onApproveResearchGroup: (groupId: string) => void;
  onRejectResearchGroup: (groupId: string) => void;
  onRemoveResearchGroupMember: (groupId: string) => void;
}) {
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const organizations = user.organizations ?? (user.organization ? [{ ...user.organization, isLeader: user.isOrganizationLeader }] : []);
  const templateName = user.sourceTemplateName || (user.sourceTemplateId ? '模板已不可用' : '未分配模板');
  const selectedTemplate = meta.templates.some(template => template.id === templateDraft);
  const activeGroups = meta.groups.filter(group => !group.status || group.status === 'active');
  const effectiveSelectedGroupId = activeGroups.some(group => group.id === selectedGroupId) ? selectedGroupId : '';
  const orgGrant = user.organizationCreationGrant;
  const groupStatus = user.group?.status ?? 'active';
  const isGroupOwner = user.groupRole === 'owner';

  return (
    <div className="space-y-4" data-testid="user-detail-organization-tab">
      <Panel title="组织与创建授权" description="组织用于团队采购协作、成员角色分工与订单审批。">
        <div className={`space-y-2 rounded-lg border p-3 ${uiSurfaces.border}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs ${uiSurfaces.textSecondary}`}>创建组织权限</span>
                {!canReadOrganizations ? (
                  <UserBadge tone="default">需要组织查看权限</UserBadge>
                ) : orgGrant ? (
                  <UserBadge tone="success">已授权创建组织</UserBadge>
                ) : (
                  <UserBadge tone="default">未授权创建组织</UserBadge>
                )}
              </div>
              {canReadOrganizations && orgGrant && (
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                  授权时间 {formatUserDate(orgGrant.grantedAt)}
                  {orgGrant.grantedBy && ` · 操作人 ${orgGrant.grantedBy.name || orgGrant.grantedBy.email}`}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canWriteOrganizations && user.role !== 'admin' && (
                orgGrant ? (
                  <button
                    type="button"
                    className={`${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`}
                    disabled={busy}
                    onClick={() => onOrgCreationGrant(false)}
                  >
                    撤销创建授权
                  </button>
                ) : (
                  <button
                    type="button"
                    className={userPrimaryClass}
                    disabled={busy}
                    onClick={() => onOrgCreationGrant(true)}
                  >
                    授权创建组织
                  </button>
                )
              )}
              <Link href="/admin/organizations" className={`inline-flex min-h-11 md:min-h-9 items-center ${uiSurfaces.linkButton}`}>
                前往组织审核
              </Link>
            </div>
          </div>
        </div>

        {organizations.length > 0 ? (
          <ul aria-label="有效组织成员关系" className={`divide-y ${uiSurfaces.border}`}>
            {organizations.map(organization => (
              <li key={organization.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="min-w-0 break-words font-medium">{organization.name}</span>
                {organization.isLeader && <UserBadge tone="info">组织负责人</UserBadge>}
              </li>
            ))}
          </ul>
        ) : <p className={`text-sm ${uiSurfaces.textSecondary}`}>暂无有效组织成员关系。</p>}
      </Panel>

      <Panel title="研究组（课题组）与积分池" description="课题组用于共享蓝色与绿色积分池，一人仅可属于一个课题组。">
        <dl className="grid grid-cols-2 gap-3">
          <DetailValue
            label="当前研究组"
            value={user.group ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span>{user.group.name}</span>
                <UserBadge tone={groupStatus === 'pending' ? 'warning' : groupStatus === 'archived' ? 'default' : 'success'}>
                  {userLabel(groupStatusLabels, groupStatus)}
                </UserBadge>
                {user.groupRole && (
                  <UserBadge tone={isGroupOwner ? 'info' : 'default'}>
                    {isGroupOwner ? '负责人' : '成员'}
                  </UserBadge>
                )}
              </span>
            ) : '未加入研究组'}
          />
          <DetailValue label="历史积分" value={user.pointsBalance.toLocaleString('zh-CN')} />
        </dl>

        {user.group && groupStatus === 'pending' && canWritePoints && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={userPrimaryClass}
              disabled={busy}
              onClick={() => onApproveResearchGroup(user.group!.id)}
            >
              通过建组审核
            </button>
            <button
              type="button"
              className={`${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`}
              disabled={busy}
              onClick={() => onRejectResearchGroup(user.group!.id)}
            >
              拒绝建组申请
            </button>
          </div>
        )}

        {user.group && groupStatus === 'active' && canWritePoints && (
          isGroupOwner ? (
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>该用户为研究组负责人，不可直接移出；如需调整请前往全部研究组管理页面。</p>
          ) : (
            <div>
              <button
                type="button"
                className={`${uiSurfaces.buttonDanger} min-h-11 md:min-h-9`}
                disabled={busy}
                onClick={() => onRemoveResearchGroupMember(user.group!.id)}
              >
                移出研究组
              </button>
            </div>
          )
        )}

        {!user.group && canWritePoints && user.role !== 'admin' && !user.deactivatedAt && (
          <div className={`space-y-3 border-t pt-3 ${uiSurfaces.border}`}>
            <div className="flex flex-wrap items-end gap-2">
              <UserField label="为该用户新建研究组（设为负责人）">
                <input
                  className={userInputClass}
                  maxLength={80}
                  placeholder="输入研究组 / 课题组名称"
                  value={newGroupName}
                  disabled={busy}
                  onChange={event => setNewGroupName(event.target.value)}
                />
              </UserField>
              <button
                type="button"
                className={userPrimaryClass}
                disabled={busy || !newGroupName.trim()}
                onClick={() => {
                  const trimmed = newGroupName.trim();
                  if (!trimmed) return;
                  onCreateResearchGroup(trimmed);
                  setNewGroupName('');
                }}
              >
                设为负责人并创建
              </button>
            </div>
            {activeGroups.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <UserField label="加入已有研究组（设为成员）">
                  <select
                    className={userInputClass}
                    value={effectiveSelectedGroupId}
                    disabled={busy}
                    onChange={event => setSelectedGroupId(event.target.value)}
                  >
                    <option value="">选择研究组</option>
                    {activeGroups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                  </select>
                </UserField>
                <button
                  type="button"
                  className={userButtonClass}
                  disabled={busy || !effectiveSelectedGroupId}
                  onClick={() => {
                    if (!effectiveSelectedGroupId) return;
                    onJoinResearchGroup(effectiveSelectedGroupId);
                    setSelectedGroupId('');
                  }}
                >
                  加入研究组
                </button>
              </div>
            )}
          </div>
        )}

        <div>
          <Link href="/admin/points/groups" className={`inline-flex min-h-11 md:min-h-9 items-center ${uiSurfaces.linkButton}`}>
            管理全部研究组
          </Link>
        </div>
      </Panel>

      <Panel title="价格模板">
        <p className={`break-words text-sm ${uiSurfaces.text}`}>{templateName}</p>
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <UserField label="选择价格模板">
              <select className={userInputClass} value={selectedTemplate ? templateDraft : ''} disabled={busy || !meta.templates.length} onChange={event => onTemplateChange(event.target.value)}>
                <option value="" disabled>选择模板</option>
                {meta.templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </UserField>
            <button type="button" className={userPrimaryClass} disabled={busy || !selectedTemplate || templateDraft === user.sourceTemplateId} onClick={onSaveTemplate}>保存模板</button>
            {user.sourceTemplateId && <button type="button" className={userButtonClass} disabled={busy} onClick={onClearTemplate}>清除模板</button>}
          </div>
        )}
      </Panel>
      <Panel title="操作审计"><AuditTimeline logs={user.auditLogs} /></Panel>
    </div>
  );
}
