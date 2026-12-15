'use client';

import { pointsDisplayText } from '@/components/points/PointsHistoryTable';

import { useState } from 'react';
import { Coins, Users, Plus, Trash2 } from 'lucide-react';
import { AdminConfirmDialog } from '@/components/admin/workbench/AdminConfirmDialog';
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
};

export default function PointsTopupSection({ balance, onBalanceChange }: Props) {
  const [targetType, setTargetType] = useState<'personal' | 'group'>('personal');
  const [points, setPoints] = useState('');
  const cents = parseBluePointsToCents(points);
  const [removal, setRemoval] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [groupName, setGroupName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [groupMessage, setGroupMessage] = useState('');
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
    setLoading(true);
    try {
      const res = await fetch('/api/points/topup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, amountYuan }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '创建充值单失败');
        return;
      }
      window.location.href = data.redirectUrl;
    } catch {
      setError('网络错误');
    } finally {
      setLoading(false);
    }
  }

  async function handleCreateGroup() {
    setGroupMessage('');
    const name = groupName.trim();
    if (!name) {
      setGroupMessage('请填写课题组名称');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/research-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGroupMessage(data.error || '提交失败');
        return;
      }
      setGroupName('');
      setGroupMessage('已提交，等待管理员审核通过后生效');
      onBalanceChange();
    } catch {
      setGroupMessage('网络错误');
    } finally {
      setLoading(false);
    }
  }

  async function handleInvite() {
    setGroupMessage('');
    const email = inviteEmail.trim();
    if (!email) {
      setGroupMessage('请填写成员邮箱');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/research-groups', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGroupMessage(data.error || '添加失败');
        return;
      }
      setInviteEmail('');
      setGroupMessage(`已添加 ${data.member?.user?.name || data.member?.user?.email || email}`);
      onBalanceChange();
    } catch {
      setGroupMessage('网络错误');
    } finally {
      setLoading(false);
    }
  }

  async function handleRemoveMember(memberId: string, memberName: string) {
    setRemoval(null);
    setGroupMessage('');
    setRemovingMemberId(memberId);
    try {
      const res = await fetch('/api/research-groups', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGroupMessage(data.error || '移除失败');
        return;
      }
      setGroupMessage(`已移除 ${data.member?.name || memberName}`);
      onBalanceChange();
    } catch {
      setGroupMessage('网络错误');
    } finally {
      setRemovingMemberId('');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-4`}>
          <div className={`mb-1 flex items-center gap-2 text-sm ${uiSurfaces.textSecondary}`}>
            <Coins className="w-4 h-4" /> 个人积分
          </div>
          {balance?.dualWallet ? (
            <div className="space-y-1.5">
              <div className={`text-xl font-medium tabular-nums ${uiSurfaces.titleText}`}>
                蓝色积分 {formatBluePointsFromCents(balance.dualWallet.personal.cashWalletCents)} 蓝分
              </div>
              <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                可用绿色积分 {formatPoints(balance.dualWallet.personal.rebatePoints)} 绿分 · 待解冻 {formatPoints(balance.dualWallet.personal.pendingRebatePoints)} 绿分
              </p>
              {(balance.personalPoints ?? 0) > 0 && (
                <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                  历史积分 {formatPoints(balance.personalPoints)}（1 积分 = 1 元）
                </p>
              )}
            </div>
          ) : (
            <>
              <div className={`text-2xl font-medium tabular-nums ${uiSurfaces.titleText}`}>
                {formatPoints(balance?.personalPoints ?? 0)}
              </div>
              <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>1 积分 = 1 元，结账可抵扣</p>
            </>
          )}
        </div>
        <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-4`}>
          <div className={`mb-1 flex items-center gap-2 text-sm ${uiSurfaces.textSecondary}`}>
            <Users className="w-4 h-4" /> 课题组积分
          </div>
          {balance?.group ? (
            <>
              {balance.dualWallet?.group ? (
                <div className="space-y-1">
                  <div className={`text-xl font-medium tabular-nums ${uiSurfaces.titleText}`}>
                    {groupUsable ? `蓝色积分 ${formatBluePointsFromCents(balance.dualWallet.group.cashWalletCents)} 蓝分` : '—'}
                  </div>
                  <p className={`text-xs tabular-nums ${uiSurfaces.mutedText}`}>
                    {groupUsable ? `可用绿色积分 ${formatPoints(balance.dualWallet.group.rebatePoints)} 绿分` : '待审核通过后可用'}
                    {balance.group.points > 0 ? ` · 历史 ${formatPoints(balance.group.points)}` : ''}
                  </p>
                </div>
              ) : (
                <div className={`text-2xl font-medium tabular-nums ${uiSurfaces.titleText}`}>
                  {groupUsable ? formatPoints(balance.group.points) : '—'}
                </div>
              )}
              <p className={`mt-1 text-xs ${uiSurfaces.mutedText}`}>
                {balance.group.name}
                {balance.group.role === 'owner' ? ' · 负责人' : ' · 成员'}
                {groupPending ? ' · 待审核' : balance.group.locked ? ' · 已锁定' : ''}
              </p>
            </>
          ) : (
            <p className={`mt-2 text-sm ${uiSurfaces.mutedText}`}>尚未加入课题组</p>
          )}
        </div>
      </div>

      <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-5`}>
        <h3 className={`mb-3 font-medium ${uiSurfaces.titleText}`}>购买蓝色积分（1 蓝分 = 1 元，保留两位小数）</h3>
        <div className="flex gap-2 mb-3">
          <button
            type="button"
            onClick={() => setTargetType('personal')}
            className={`min-h-11 px-3 py-1.5 rounded-lg text-sm font-medium ${
              targetType === 'personal' ? uiSurfaces.buttonPrimary : uiSurfaces.button
            }`}
          >
            个人账户
          </button>
          <button
            type="button"
            onClick={() => setTargetType('group')}
            disabled={!groupUsable}
            className={`min-h-11 px-3 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40 ${
              targetType === 'group' ? uiSurfaces.buttonPrimary : uiSurfaces.button
            }`}
          >
            课题组账户
          </button>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 max-w-md">
          <input
            type="number"
            aria-label="购买蓝色积分"
            min={0.01}
            step="0.01"
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            placeholder="输入蓝色积分（如 1.11）"
            className={`min-h-11 flex-1 ${uiSurfaces.input} rounded-brand px-3 py-2 text-sm tabular-nums ${uiSurfaces.focusRing}`}
          />
          <button
            type="button"
            onClick={handleTopup}
            disabled={loading || !cents}
            className={`min-h-11 px-4 py-2 tabular-nums text-sm font-medium rounded-lg ${uiSurfaces.buttonPrimary} disabled:opacity-50`}
          >
            {loading ? '处理中…' : `支付宝支付 ${formatYuanFromCents(cents ?? 0)}`}
          </button>
        </div>
        <p className={`text-xs ${uiSurfaces.textSecondary} mt-2`}>
          蓝色积分下单时可全额抵扣，永不过期。
        </p>
        {error && <p className={`text-sm ${uiSurfaces.statusError} mt-2`}>{pointsDisplayText(error)}</p>}
      </div>

      <div className={`${uiSurfaces.panel} rounded-brand border-[var(--surface-border)] p-5`}>
        <h3 className={`mb-3 flex items-center gap-2 font-semibold ${uiSurfaces.titleText}`}>
          <Plus className="w-4 h-4" /> 课题组
        </h3>
        {!balance?.group ? (
          <div className="space-y-2">
            <p className={`text-xs ${uiSurfaces.mutedText}`}>提交后需管理员审核，通过后锁定生效；不通过则申请作废。</p>
            <div className="flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="课题组名称"
                className={`flex-1 px-3 py-2 min-h-11 text-sm ${uiSurfaces.input}`}
              />
              <button
                type="button"
                onClick={handleCreateGroup}
                disabled={loading}
                className={`min-h-11 px-4 py-2 min-h-11 tabular-nums text-sm font-medium rounded-lg ${uiSurfaces.buttonPrimary} disabled:opacity-50`}
              >
                提交申请
              </button>
            </div>
          </div>
        ) : groupPending ? (
          <p className={`text-sm ${uiSurfaces.statusWarning} rounded-lg px-3 py-2`}>
            「{balance.group.name}」待管理员审核。通过后锁定生效，期间不可充值、抵扣或添加成员。
          </p>
        ) : balance.group.role === 'owner' ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2 max-w-md">
              <input
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="成员邮箱"
                className={`flex-1 px-3 py-2 min-h-11 text-sm ${uiSurfaces.input}`}
              />
              <button
                type="button"
                onClick={handleInvite}
                disabled={loading}
                className={`min-h-11 px-4 py-2 min-h-11 tabular-nums text-sm font-medium rounded-lg ${uiSurfaces.buttonPrimary} disabled:opacity-50`}
              >
                添加成员
              </button>
            </div>

            <div className="border-t border-[var(--surface-border)] pt-3">
              <h4 className={`mb-2 text-sm font-medium ${uiSurfaces.titleText}`}>成员管理</h4>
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
                          <p className={`truncate text-sm ${uiSurfaces.titleText}`}>{displayName}</p>
                          <p className={`truncate text-xs ${uiSurfaces.mutedText}`}>
                            {member.user.email || '未填写邮箱'} · {member.role === 'owner' ? '负责人' : '成员'}
                          </p>
                        </div>
                        {member.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => setRemoval({ id: member.id, name: displayName })}
                            disabled={loading || removingMemberId === member.id}
                            className={`inline-flex shrink-0 items-center justify-center gap-1 self-start rounded-lg min-h-11 px-2.5 py-1.5 text-xs ${uiSurfaces.buttonDanger} disabled:opacity-50 sm:self-auto`}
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
                <p className={`text-sm ${uiSurfaces.mutedText}`}>暂无成员信息</p>
              )}
            </div>
          </div>
        ) : (
          <p className={`text-sm ${uiSurfaces.textSecondary}`}>已加入「{balance.group.name}」，共享课题组积分。</p>
        )}
        <AdminConfirmDialog open={!!removal} title="移除课题组成员" tone="danger" confirmLabel="确认移除"
          description={`移除后，${removal?.name} 将无法继续使用课题组积分。`}
          onCancel={() => setRemoval(null)} onConfirm={() => { if (removal) void handleRemoveMember(removal.id, removal.name); }} />
        {groupMessage && <p className={`text-sm ${uiSurfaces.textSecondary} mt-2`}>{groupMessage}</p>}
      </div>
    </div>
  );
}
