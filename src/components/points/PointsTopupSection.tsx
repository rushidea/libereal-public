'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useAccountConfirmation, useAccountNotice } from '@/components/account/AccountRecordState';
import { EmptyState, InputAffix, KeyValueList, LoadingButton, StatusDot } from '@/components/ui';
import { Coins, Users, Plus, Trash2 } from 'lucide-react';
import { pointsDisplayText } from '@/components/points/PointsHistoryTable';
import { formatBluePointsFromCents, parseBluePointsToCents, formatPoints, formatYuanFromCents } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { CheckoutDualWalletBalance } from '@/components/checkout/CheckoutPaymentFields';

export type PointsBalanceView = {
  personalPoints: number;
  group: {
    id: string;
    name: string;
    points: number;
    role: string;
    status: string;
    locked: boolean;
    usable: boolean;
    members?: Array<{
      id: string;
      role: string;
      user: { id: string; email: string | null; name: string | null };
    }>;
  } | null;
  dualWallet?: CheckoutDualWalletBalance | null;
};

type Props = {
  balance: PointsBalanceView | null;
  onBalanceChange: () => void;
  topupEnabled?: boolean;
};

export default function PointsTopupSection({ balance, onBalanceChange, topupEnabled = false }: Props) {
  const [targetType, setTargetType] = useState<'personal' | 'group'>('personal');
  const [points, setPoints] = useState('');
  const cents = parseBluePointsToCents(points);
  const [error, setError] = useState('');
  const [groupName, setGroupName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const { showNotice, clearNotice, notice } = useAccountNotice();
  const { data: session, status } = useSession();
  const ownerId = status === 'authenticated' ? session?.user?.id : null;
  const group = balance?.group;
  const actionIdentity = JSON.stringify([ownerId, group?.id, group?.role, group?.status, group?.locked, group?.usable]);
  const actionScope = useMemo(() => ({ identity: actionIdentity }), [actionIdentity]);
  const activeScope = useRef<object | null>(null);
  const activeAction = useRef<object | null>(null);
  const [pendingScope, setPendingScope] = useState<object | null>(null);
  const loading = pendingScope === actionScope;
  useLayoutEffect(() => {
    activeScope.current = actionScope;
    return () => { activeScope.current = null; };
  }, [actionScope]);

  function beginAction() {
    if (!ownerId || activeScope.current !== actionScope || activeAction.current === actionScope) return null;
    activeAction.current = actionScope;
    setPendingScope(actionScope);
    const isCurrent = () => activeScope.current === actionScope;
    return {
      isCurrent,
      finish: () => {
        if (activeAction.current === actionScope) activeAction.current = null;
        if (isCurrent()) setPendingScope(null);
      },
    };
  }

  const membershipVersion = group?.members?.map(({ id, role, user }) => [id, role, user.id, user.name, user.email]);
  const { requestConfirmation, confirmation } = useAccountConfirmation(
    ownerId && group?.role === 'owner' && group.status !== 'pending'
      ? JSON.stringify([ownerId, group.id, group.status, group.role, group.locked, membershipVersion])
      : null,
  );
  const [removingMemberId, setRemovingMemberId] = useState('');

  const groupUsable = Boolean(balance?.group?.usable);
  const groupPending = balance?.group?.status === 'pending';

  async function handleTopup() {
    setError('');
    if (!cents) {
      setError('请输入正数，最多保留两位小数。');
      return;
    }
    const amountYuan = cents / 100;
    if (targetType === 'group' && !groupUsable) {
      setError(groupPending ? '课题组待审核通过后方可充值' : '未加入可用课题组');
      return;
    }
    const request = beginAction();
    if (!request) return;
    try {
      const res = await fetch('/api/points/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, amountYuan }),
      });
      const data = await res.json();
      if (!request.isCurrent()) return;
      if (!res.ok) {
        setError(data.error || '创建充值单失败');
        return;
      }
      window.location.href = data.redirectUrl;
    } catch {
      if (request.isCurrent()) setError('网络错误');
    } finally {
      request.finish();
    }
  }

  async function handleCreateGroup() {
    clearNotice();
    const name = groupName.trim();
    if (!name) {
      showNotice('请填写课题组名称');
      return;
    }
    const request = beginAction();
    if (!request) return;
    try {
      const res = await fetch('/api/research-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!request.isCurrent()) return;
      if (!res.ok) {
        showNotice(data.error || '提交失败');
        return;
      }
      setGroupName('');
      showNotice('已提交，等待管理员审核通过后生效', 'success');
      onBalanceChange();
    } catch {
      if (request.isCurrent()) showNotice('网络错误');
    } finally {
      request.finish();
    }
  }

  async function handleInvite() {
    clearNotice();
    const email = inviteEmail.trim();
    if (!email) {
      showNotice('请填写成员邮箱');
      return;
    }
    const request = beginAction();
    if (!request) return;
    try {
      const res = await fetch('/api/research-groups', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!request.isCurrent()) return;
      if (!res.ok) {
        showNotice(data.error || '添加失败');
        return;
      }
      setInviteEmail('');
      showNotice(`已添加 ${data.member?.user?.name || data.member?.user?.email || email}`, 'success');
      onBalanceChange();
    } catch {
      if (request.isCurrent()) showNotice('网络错误');
    } finally {
      request.finish();
    }
  }

  function handleRemoveMember(memberId: string, memberName: string) {
    requestConfirmation({
      title: '移除课题组成员？',
      description: `「${memberName}」移除后将无法继续使用课题组积分。`,
      variant: 'destructive',
      confirmLabel: '移除成员',
      failureMessage: '移除成员失败，请重试。',
      perform: async (isCurrent) => {
        if (!isCurrent() || loading) return;
        clearNotice();
        setRemovingMemberId(memberId);
        try {
          const response = await fetch('/api/research-groups', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ memberId }),
          });
          const data = await response.json();
          if (!isCurrent()) return;
          if (!response.ok) {
            showNotice(data.error || '移除成员失败，请重试。');
            return;
          }
          showNotice(`已移除 ${data.member?.name || memberName}`, 'success');
          onBalanceChange();
        } finally {
          setRemovingMemberId('');
        }
      },
    });
  }

  return (
    <div className="space-y-4 tabular-nums">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-4`}>
          <div className={`mb-1 flex items-center gap-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
            <Coins className="w-4 h-4" /> 个人积分
          </div>
          {balance?.dualWallet ? (
            <div className="space-y-1.5">
              <div className={`text-[length:var(--type-section)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                蓝色积分 {formatBluePointsFromCents(balance.dualWallet.personal.cashWalletCents)} 蓝分
              </div>
              <KeyValueList className="tabular-nums" items={[
                { label: '可用绿色积分', value: `${formatPoints(balance.dualWallet.personal.rebatePoints)} 绿分` },
                { label: '待解冻绿色积分', value: `${formatPoints(balance.dualWallet.personal.pendingRebatePoints)} 绿分` },
              ]} />
              {(balance.personalPoints ?? 0) > 0 && (
                <p className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                  历史积分 {formatPoints(balance.personalPoints)}（1 积分 = 1 元）
                </p>
              )}
            </div>
          ) : (
            <>
              <div className={`text-[length:var(--type-display)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                {formatPoints(balance?.personalPoints ?? 0)}
              </div>
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>1 积分 = 1 元，结账可抵扣</p>
            </>
          )}
        </div>
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-4`}>
          <div className={`mb-1 flex items-center gap-2 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
            <Users className="w-4 h-4" /> 课题组积分
          </div>
          {balance?.group ? (
            <>
              {balance.dualWallet?.group ? (
                <div className="space-y-1">
                  <div className={`text-[length:var(--type-section)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                    {groupUsable ? `蓝色积分 ${formatBluePointsFromCents(balance.dualWallet.group.cashWalletCents)} 蓝分` : '—'}
                  </div>
                  <p className={`text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.mutedText}`}>
                    {groupUsable ? `可用绿色积分 ${formatPoints(balance.dualWallet.group.rebatePoints)} 绿分` : '待审核通过后可用'}
                    {balance.group.points > 0 ? ` · 历史 ${formatPoints(balance.group.points)}` : ''}
                  </p>
                </div>
              ) : (
                <div className={`text-[length:var(--type-display)] font-medium tabular-nums ${uiSurfaces.titleText}`}>
                  {groupUsable ? formatPoints(balance.group.points) : '—'}
                </div>
              )}
              <p className={`mt-1 text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                {balance.group.name}
                {balance.group.role === 'owner' ? ' · 负责人' : ' · 成员'}
                {groupPending && <StatusDot label="待审核" tone="warning" className="ml-2" />}
                {!groupPending && balance.group.locked && <StatusDot label="已锁定" className="ml-2" />}
              </p>
            </>
          ) : (
            <p className={`mt-2 text-[length:var(--type-body)] ${uiSurfaces.mutedText}`}>尚未加入课题组</p>
          )}
        </div>
      </div>

      {topupEnabled ? (
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-5`}>
          <h3 className={`mb-3 font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>购买蓝色积分（1 蓝分 = 1 元，保留两位小数）</h3>
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTargetType('personal')} aria-pressed={targetType === 'personal'}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-[length:var(--type-body)] font-medium ${
                targetType === 'personal' ? `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!` : uiSurfaces.button
              } min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}
            >
              个人账户
            </button>
            <button
              type="button"
              onClick={() => setTargetType('group')} aria-pressed={targetType === 'group'}
              disabled={!groupUsable}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-[length:var(--type-body)] font-medium disabled:opacity-40 ${
                targetType === 'group' ? `${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!` : uiSurfaces.button
              } min-w-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-color-focus-ring-readable)]`}
            >
              课题组账户
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 max-w-md">
            <InputAffix
              label="购买蓝色积分"
              suffix="蓝分"
              type="number"
              min={0.01}
              step="0.01"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="输入蓝色积分（如 1.11）"
              className="flex-1 tabular-nums"
            />
            <LoadingButton onClick={handleTopup} loading={loading} disabled={!cents} className={`self-end ${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
              支付宝支付 {formatYuanFromCents(cents ?? 0)}
            </LoadingButton>
          </div>
          <p className="text-[length:var(--type-meta)] text-[var(--brand-color-text)] mt-2">
            1 蓝分 = 1 元，保留两位小数。下单可全额抵扣，永不过期。
          </p>
          {error && <p role="alert" className="mt-2 text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{pointsDisplayText(error)}</p>}
        </div>
      ) : (
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-5`}>
          <h3 className={`mb-2 font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>预付充值说明</h3>
          <p className={`text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
            在线现金充值通道已关闭。采购订单可直接在结算页使用支付宝即时支付；已有钱包与课题组余额仍可在订单结算时正常抵扣。如需对公预付款，请联系商务（
            <a href="mailto:sales@libereal.cn" className={`${uiSurfaces.textInteractive} hover:underline`}>sales@libereal.cn</a>
            ）办理线下对公转账。
          </p>
        </div>
      )}

      <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-5`}>
        <h3 className={`mb-3 flex items-center gap-2 font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>
          <Plus className="w-4 h-4" /> 课题组
        </h3>
        {!balance?.group ? (
          <div className="space-y-2">
            <p className={`text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>提交后需管理员审核，通过后锁定生效；不通过则申请作废。</p>
            <div className="flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                aria-label="课题组名称" placeholder="课题组名称"
                className={`min-h-[44px] min-w-0 flex-1 ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
              />
              <LoadingButton onClick={handleCreateGroup} loading={loading} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
                提交申请
              </LoadingButton>
            </div>
          </div>
        ) : groupPending ? (
          <p className={`rounded-brand px-3 py-2 ${uiSurfaces.statusWarning}`}>
            「{balance.group.name}」待管理员审核。通过后锁定生效，期间不可充值、抵扣或添加成员。
          </p>
        ) : balance.group.role === 'owner' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                aria-label="成员邮箱" placeholder="成员邮箱"
                className={`min-h-[44px] min-w-0 flex-1 ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
              />
              <LoadingButton onClick={handleInvite} loading={loading} className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>
                添加成员
              </LoadingButton>
            </div>

            <div className="border-t border-[var(--surface-border)] pt-3">
              <h4 className={`mb-2 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText} libereal-heading-balance`}>成员管理</h4>
              {balance.group.members?.length ? (
                <div className="space-y-2">
                  {balance.group.members.map((member) => {
                    const displayName = member.user.name || member.user.email || '未设置姓名';
                    return (
                      <div
                        key={member.id}
                        className="flex flex-col gap-2 rounded-lg border border-[var(--surface-border)] px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <p className={`truncate text-[length:var(--type-body)] ${uiSurfaces.titleText}`}>{displayName}</p>
                          <p className={`truncate text-[length:var(--type-meta)] ${uiSurfaces.mutedText}`}>
                            {member.user.email || '未填写邮箱'} · {member.role === 'owner' ? '负责人' : '成员'}
                          </p>
                        </div>
                        {member.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(member.id, displayName)}
                            disabled={!ownerId || loading || Boolean(removingMemberId)}
                            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 self-start ${uiSurfaces.buttonDanger} hover:bg-[var(--brand-color-error-bg)]! dark:text-red-200! ${uiSurfaces.focusRing} sm:self-auto min-w-[44px]`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            {removingMemberId === member.id ? '处理中…' : '移除'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState title="暂无成员信息" />
              )}
            </div>
          </div>
        ) : (
          <p className="text-[length:var(--type-body)] text-[var(--brand-color-text-secondary)]">已加入「{balance.group.name}」，共享课题组积分。</p>
        )}
        {notice}
        {confirmation}
      </div>
    </div>
  );
}
