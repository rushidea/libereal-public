'use client';

import { formatBluePointsFromCents } from '@/lib/points';

import { useEffect, useId, useRef, useState } from 'react';
import { adminErrorMessage } from '@/components/admin/workbench';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { pointsButton, pointsField, pointsInput, workbenchErrorBox, workbenchSubtleBox } from './points-styles';
import { pointsRequest } from './points-workbench-requests';
import type { UserSearchHit } from './types';

export function PointsUserSearchField({
  label, selected, onSelect, manual, onManualChange, canReadCustomers, denyCustomerRead, disabled,
}: {
  label: string;
  selected: UserSearchHit | null;
  onSelect: (user: UserSearchHit | null) => void;
  manual: string;
  onManualChange: (value: string) => void;
  canReadCustomers: boolean;
  denyCustomerRead: () => void;
  disabled?: boolean;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [result, setResult] = useState<{ query: string; users?: UserSearchHit[]; error?: string }>();
  const q = query.trim();
  const searching = canReadCustomers && !manualMode && !selected && q.length >= 2;
  const current = result?.query === q ? result : undefined;

  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const fallback = '用户搜索失败，请重试或手动输入。';
    const timer = window.setTimeout(async () => {
      try {
        const { ok, status, data, error } = await pointsRequest<{ users?: UserSearchHit[] }>(
          `/api/admin/users/search?q=${encodeURIComponent(q)}&limit=8`, { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (status === 403) {
          denyCustomerRead();
          return;
        }
        setResult(ok ? { query: q, users: data.users ?? [] } : { query: q, error: adminErrorMessage(error, { status, fallback }) });
      } catch {
        if (!controller.signal.aborted) setResult({ query: q, error: adminErrorMessage(null, { fallback }) });
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [q, searching, denyCustomerRead]);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const manualEntry = !canReadCustomers || manualMode;
  const dropdownOpen = open && searching && !disabled;

  function toggleMode() {
    onSelect(null);
    onManualChange('');
    setQuery('');
    setResult(undefined);
    setOpen(false);
    setManualMode(!manualMode);
  }

  return (
    <div ref={root} className="space-y-2" onKeyDown={(event) => {
      if (event.key === 'Escape' && dropdownOpen) {
        event.stopPropagation();
        setOpen(false);
        input.current?.focus();
      }
    }}>
      {!canReadCustomers && <p className={workbenchSubtleBox}>缺少客户读取权限（customers.read），请手动输入用户 ID 或邮箱。</p>}
      <label className={pointsField}>
        {label}{manualEntry ? '（用户 ID 或邮箱）' : ''}
        <input ref={input} className={pointsInput} disabled={disabled} autoComplete="off"
          aria-controls={dropdownOpen ? id : undefined} aria-describedby={dropdownOpen ? `${id}-status` : undefined}
          value={manualEntry ? manual || selected?.email || '' : selected?.email ?? query}
          placeholder={manualEntry ? '输入用户 ID 或邮箱' : '搜索姓名、邮箱或用户 ID'}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            onSelect(null);
            if (manualEntry) onManualChange(event.target.value);
            else {
              setQuery(event.target.value);
              setResult(undefined);
              setOpen(true);
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' || !searching) return;
            event.preventDefault();
            if (!dropdownOpen) setOpen(true);
            else root.current?.querySelector<HTMLButtonElement>('[data-user-result]')?.focus();
          }} />
      </label>
      {selected && !manualEntry && <p className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>{selected.name || selected.email} · 当前积分 {selected.rebatePoints ?? 0} 绿分 · {formatBluePointsFromCents(selected.cashWalletCents ?? 0)} 蓝分</p>}
      {dropdownOpen && (
        <div id={id} className={`max-h-64 space-y-1 overflow-auto rounded-lg p-2 ${uiSurfaces.panelStrong}`}>
          <p id={`${id}-status`} role={current?.error ? 'alert' : 'status'}
            className={current?.error ? workbenchErrorBox : `text-sm ${uiSurfaces.textSecondary}`}>
            {current?.error ?? (!current ? '正在搜索…' : current.users?.length ? '选择用户' : '没有匹配用户。')}
          </p>
          <ul className="space-y-1">
            {current?.users?.map((user) => (
              <li key={user.id}>
                <button data-user-result type="button" className={`w-full justify-start text-left tabular-nums ${pointsButton}`}
                  onClick={() => {
                    onSelect(user);
                    setQuery('');
                    setResult(undefined);
                    setOpen(false);
                    input.current?.focus();
                  }}>
                  {user.name ? `${user.name} · ` : ''}{user.email} · {user.rebatePoints ?? 0} 绿分 · {formatBluePointsFromCents(user.cashWalletCents ?? 0)} 蓝分
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {canReadCustomers && <button type="button" className={pointsButton} disabled={disabled} onClick={toggleMode}>
        {manualMode ? '搜索用户' : '手动输入'}
      </button>}
    </div>
  );
}
