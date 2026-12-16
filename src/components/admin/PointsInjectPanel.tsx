'use client';

import { useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { adminSurfaceClasses } from '@/lib/admin-surfaces';
import { formatPoints, formatYuanFromCents } from '@/lib/points';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { isAdminMfaStepUpResponse, useAdminMfaStepUp } from '@/components/admin/AdminMfaStepUpDialog';

interface InjectUserHit {
  id: string;
  name: string | null;
  email: string;
  points: number;
  cashWalletCents: number;
}

interface InjectGroupHit {
  id: string;
  name: string;
  points: number;
  cashWalletCents: number;
}

function formatBluePointLabel(user: InjectUserHit): string {
  return `${user.email}${user.name ? ` · ${user.name}` : ''}（${formatPoints(user.cashWalletCents)} Blue Point · 折合 ${formatYuanFromCents(user.cashWalletCents)}）`;
}

export default function PointsInjectPanel() {
  const { begin: beginMfaStepUp, dialog: mfaDialog } = useAdminMfaStepUp();
  const [targetType, setTargetType] = useState<'personal' | 'group'>('personal');
  const [userQuery, setUserQuery] = useState('');
  const [userId, setUserId] = useState('');
  const [selectedUser, setSelectedUser] = useState<InjectUserHit | null>(null);
  const [selectedLabel, setSelectedLabel] = useState('');
  const [matches, setMatches] = useState<InjectUserHit[]>([]);
  const [groupId, setGroupId] = useState('');
  const [groups, setGroups] = useState<InjectGroupHit[]>([]);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [groupsLoaded, setGroupsLoaded] = useState(false);

  const parsedAmount = Number.isSafeInteger(Number(points)) && Number(points) > 0 ? Number(points) : null;
  const selectedGroup = groups.find((g) => g.id === groupId) ?? null;

  async function searchUsers(q: string) {
    setUserQuery(q);
    if (q.trim().length < 2) {
      setMatches([]);
      return;
    }
    try {
      const res = await fetch(`/api/admin/users/search?q=${encodeURIComponent(q.trim())}&limit=8`);
      if (!res.ok) return;
      const data = await res.json();
      setMatches((data.users || []).map((u: {
        id: string;
        name: string | null;
        email: string;
        points?: number;
        cashWalletCents?: number;
      }) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        points: u.points ?? 0,
        cashWalletCents: u.cashWalletCents ?? 0,
      })));
    } catch {
      setMatches([]);
    }
  }

  async function ensureGroups() {
    if (groupsLoaded) return;
    try {
      const res = await fetch('/api/admin/research-groups');
      if (res.ok) {
        const data = await res.json();
        setGroups((data.groups || [])
          .filter((g: { status: string }) => g.status === 'active')
          .map((g: { id: string; name: string; points?: number; cashWalletCents?: number }) => ({
            id: g.id,
            name: g.name,
            points: g.points ?? 0,
            cashWalletCents: g.cashWalletCents ?? 0,
          })));
      }
    } finally {
      setGroupsLoaded(true);
    }
  }

  async function submitInject(
    body: {
      targetType: 'personal' | 'group';
      userId?: string;
      groupId?: string;
      points: number;
      walletType: 'cash_wallet';
      reason?: string;
      stepUpToken?: string;
    },
    allowMfaStepUp = true,
  ) {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/points/inject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (allowMfaStepUp && isAdminMfaStepUpResponse(res.status, data.error)) {
        await beginMfaStepUp((grantToken) => submitInject({ ...body, stepUpToken: grantToken }, false));
        return;
      }
      if (!res.ok) {
        setMessage({ type: 'error', text: data.error || '蓝色积分（Blue Point）注入失败' });
        return;
      }

      const newBalance = typeof data.newBalance === 'number' ? data.newBalance : null;
      const balanceSuffix = newBalance !== null
        ? `，当前余额 ${formatPoints(newBalance)} Blue Point（折合 ${formatYuanFromCents(newBalance)}）`
        : '';
      setMessage({
        type: 'success',
        text: `已注入 ${formatPoints(body.points)} 蓝色积分（Blue Point，折合 ${formatYuanFromCents(body.points)}）${balanceSuffix}`,
      });
      setPoints('');
      setReason('');
      if (body.targetType === 'group') {
        setGroupsLoaded(false);
        await ensureGroups();
      } else if (newBalance !== null) {
        setSelectedUser((prev) => {
          if (!prev || prev.id !== body.userId) return prev;
          const updated = { ...prev, cashWalletCents: newBalance };
          setSelectedLabel(formatBluePointLabel(updated));
          return updated;
        });
      }
    } catch {
      setMessage({ type: 'error', text: '网络错误' });
    } finally {
      setLoading(false);
    }
  }

  async function handleInject() {
    setMessage(null);
    const amount = Math.floor(Number(points));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setMessage({ type: 'error', text: '蓝色积分（Blue Point）数量须为正整数' });
      return;
    }
    if (targetType === 'personal' && !userId) {
      setMessage({ type: 'error', text: '请选择用户' });
      return;
    }
    if (targetType === 'group' && !groupId) {
      setMessage({ type: 'error', text: '请选择课题组' });
      return;
    }

    await submitInject({
      targetType,
      userId: targetType === 'personal' ? userId : undefined,
      groupId: targetType === 'group' ? groupId : undefined,
      points: amount,
      walletType: 'cash_wallet',
      reason: reason.trim() || undefined,
    });
  }

  return (
    <div className={`max-w-2xl space-y-4 p-5 ${adminSurfaceClasses.panel}`}>
      <h3 className={`font-semibold flex items-center gap-2 ${uiSurfaces.titleText}`}>
        <Plus className="w-4 h-4 text-brand-600" /> 蓝色积分注入（Blue Point）
      </h3>
      <p className={`text-sm ${uiSurfaces.textSecondary}`}>
        向个人或课题组账户注入蓝色积分（Blue Point，100 积分 = ¥1.00），流水类型为管理员注入。
      </p>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTargetType('personal')}
          className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            targetType === 'personal'
              ? 'bg-brand-600 text-white'
              : `${uiSurfaces.buttonSecondary}`
          }`}
        >
          个人账户（Blue Point）
        </button>
        <button
          type="button"
          onClick={() => {
            setTargetType('group');
            void ensureGroups();
          }}
          className={`min-h-11 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            targetType === 'group'
              ? 'bg-brand-600 text-white'
              : `${uiSurfaces.buttonSecondary}`
          }`}
        >
          课题组账户（Blue Point）
        </button>
      </div>

      {targetType === 'personal' ? (
        <div className="relative space-y-2">
          <label className={`block text-sm font-medium ${uiSurfaces.text}`}>用户</label>
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={selectedLabel || userQuery}
              onChange={(e) => {
                setSelectedLabel('');
                setSelectedUser(null);
                setUserId('');
                void searchUsers(e.target.value);
              }}
              placeholder="搜索邮箱或姓名"
              className={`w-full pl-9 pr-3 py-2 min-h-11 text-sm ${adminSurfaceClasses.input}`}
            />
          </div>
          {matches.length > 0 && !selectedLabel && (
            <div className={`absolute z-10 mt-1 max-h-48 w-full overflow-y-auto ${adminSurfaceClasses.panelStrong} rounded-brand shadow-[var(--shadow-panel)]`}>
              {matches.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="w-full text-left px-3 py-2.5 text-sm hover:bg-gray-50 tabular-nums"
                  onClick={() => {
                    setUserId(u.id);
                    setSelectedUser(u);
                    setSelectedLabel(formatBluePointLabel(u));
                    setUserQuery('');
                    setMatches([]);
                  }}
                >
                  {formatBluePointLabel(u)}
                </button>
              ))}
            </div>
          )}
          {selectedUser && (
            <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
              当前个人蓝色积分（Blue Point）：<strong>{formatPoints(selectedUser.cashWalletCents)}</strong>（折合 {formatYuanFromCents(selectedUser.cashWalletCents)}）
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <label className={`block text-sm font-medium ${uiSurfaces.text}`}>课题组</label>
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            onFocus={() => void ensureGroups()}
            className={`w-full px-3 py-2 min-h-11 text-sm tabular-nums ${adminSurfaceClasses.input}`}
          >
            <option value="">选择课题组</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}（{formatPoints(g.cashWalletCents)} Blue Point · 折合 {formatYuanFromCents(g.cashWalletCents)}）
              </option>
            ))}
          </select>
          {selectedGroup && (
            <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
              当前课题组蓝色积分（Blue Point）：<strong>{formatPoints(selectedGroup.cashWalletCents)}</strong>（折合 {formatYuanFromCents(selectedGroup.cashWalletCents)}）
            </p>
          )}
        </div>
      )}

      <div>
        <label className={`block text-sm font-medium mb-1 ${uiSurfaces.text}`}>
          蓝色积分（Blue Point）数量
        </label>
        <input
          type="number"
          min={1}
          value={points}
          onChange={(e) => setPoints(e.target.value)}
          placeholder="请输入正整数（100 积分 = ¥1.00）"
          className={`w-full px-3 py-2 min-h-11 text-sm tabular-nums ${adminSurfaceClasses.input}`}
        />
        <p className={`mt-1 text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
          {parsedAmount !== null
            ? `100 积分 = ¥1.00，本次注入折合 ${formatYuanFromCents(parsedAmount)}`
            : '100 积分 = ¥1.00（1 蓝色积分 = ¥0.01）'}
        </p>
      </div>
      <div>
        <label className={`block text-sm font-medium mb-1 ${uiSurfaces.text}`}>原因</label>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="可选"
          className={`w-full px-3 py-2 min-h-11 text-sm ${adminSurfaceClasses.input}`}
        />
      </div>

      <button
        type="button"
        onClick={handleInject}
        disabled={loading}
        className="min-h-11 px-4 py-2 bg-brand-600 text-white text-sm font-medium rounded-lg hover:bg-brand-700 disabled:opacity-50"
      >
        {loading ? '提交中…' : '注入蓝色积分（Blue Point）'}
      </button>
      {message && (
        <p className={`p-3 rounded-lg text-sm tabular-nums ${message.type === 'success' ? uiSurfaces.statusSuccess : uiSurfaces.statusError}`}>
          {message.text}
        </p>
      )}
      {mfaDialog}
    </div>
  );
}
