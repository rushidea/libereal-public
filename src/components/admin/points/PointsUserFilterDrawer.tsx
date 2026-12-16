'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { AdminDrawer, AdminPagination, adminErrorMessage } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { pointsButton, pointsField, pointsInput, pointsPrimaryButton, workbenchErrorBox, workbenchSubtleBox } from './points-styles';
import { pointsRequest } from './points-workbench-requests';
import { PointsTable } from './PointsTable';
import type { UserSearchHit } from './types';

const emptyFilters = { tiers: [] as string[], institution: '', department: '', pointsMin: '', pointsMax: '' };
const fallbackTiers = ['standard'];

type FilterUser = UserSearchHit & {
  institutionName?: string | null;
  institution?: string | null;
  school?: string | null;
  department?: string | null;
  institutionUnit?: string | null;
};
type FilterResult = {
  users: FilterUser[];
  total: number;
  facets?: { tiers?: string[]; institutions?: string[]; departments?: string[] };
};

export function PointsUserFilterDrawer({ onClose, onAddToBatch, canReadCustomers, denyCustomerRead }: {
  onClose: () => void;
  onAddToBatch: (emails: string[]) => void;
  canReadCustomers: boolean;
  denyCustomerRead: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(emptyFilters);
  const [request, setRequest] = useState({ filters: emptyFilters, page: 1, pageSize: 50 });
  const [result, setResult] = useState<FilterResult>();
  const [loadedRequest, setLoadedRequest] = useState<typeof request>();
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(new Map<string, string>());
  const { filters, page, pageSize } = request;
  const loading = canReadCustomers && loadedRequest !== request;

  useEffect(() => {
    if (!canReadCustomers) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      limit: String(pageSize),
      offset: String((page - 1) * pageSize),
    });
    for (const [key, value] of Object.entries(filters)) {
      if (value.length) params.set(key, Array.isArray(value) ? value.join(',') : value.trim());
    }
    const fallback = '读取筛选用户失败，请重试。';
    async function load() {
      setError('');
      try {
        const { ok, error, status, data } = await pointsRequest<FilterResult>(
          `/api/admin/users/filter?${params}`, { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        if (status === 403) denyCustomerRead();
        else if (ok) setResult(data);
        else setError(adminErrorMessage(error, { status, fallback }));
      } catch {
        if (!controller.signal.aborted) setError(adminErrorMessage(null, { fallback }));
      } finally {
        if (!controller.signal.aborted) setLoadedRequest(request);
      }
    }
    void load();
    return () => controller.abort();
  }, [request, filters, page, pageSize, canReadCustomers, denyCustomerRead]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRequest({ filters: draft, page: 1, pageSize });
  }

  function clear() {
    setDraft(emptyFilters);
    setRequest({ filters: emptyFilters, page: 1, pageSize });
  }

  function selectUsers(users: FilterUser[], checked: boolean) {
    setSelected((previous) => {
      const next = new Map(previous);
      for (const user of users) {
        if (checked) next.set(user.id, user.email);
        else next.delete(user.id);
      }
      return next;
    });
  }

  const users = error ? [] : result?.users ?? [];
  const tiers = result?.facets?.tiers ?? fallbackTiers;

  return (
    <AdminDrawer open title="筛选批量调整用户" width="xl" onClose={onClose} footer={
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-sm tabular-nums ${uiSurfaces.textSecondary}`}>已选 {selected.size} 位用户</span>
        <button type="button" className={pointsPrimaryButton} disabled={!selected.size || !canReadCustomers}
          onClick={() => onAddToBatch([...selected.values()])}>加入批量名单</button>
      </div>
    }>
      <div className="space-y-4">
        {!canReadCustomers ? <p role="status" className={workbenchSubtleBox}>缺少客户读取权限（customers.read），请在批量名单中直接填写邮箱。</p> : <>
          <form className="space-y-3" onSubmit={search}>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-1 text-sm">会员等级</legend>
              {tiers.map((tier) => (
                <label key={tier} className={`inline-flex items-center gap-2 px-2 ${workbenchControl}`}>
                  <input type="checkbox" className={workbenchControl} checked={draft.tiers.includes(tier)}
                    onChange={(event) => setDraft({ ...draft, tiers: event.target.checked ? [...draft.tiers, tier] : draft.tiers.filter((item) => item !== tier) })} />
                  {tier}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={pointsField}>机构
                <input className={pointsInput} list={`${id}-institutions`} value={draft.institution}
                  onChange={(event) => setDraft({ ...draft, institution: event.target.value })} />
              </label>
              <datalist id={`${id}-institutions`}>{result?.facets?.institutions?.map((item) => <option key={item} value={item} />)}</datalist>
              <label className={pointsField}>部门
                <input className={pointsInput} list={`${id}-departments`} value={draft.department}
                  onChange={(event) => setDraft({ ...draft, department: event.target.value })} />
              </label>
              <datalist id={`${id}-departments`}>{result?.facets?.departments?.map((item) => <option key={item} value={item} />)}</datalist>
              <label className={pointsField}>最低历史积分
                <input type="number" className={pointsInput} value={draft.pointsMin}
                  onChange={(event) => setDraft({ ...draft, pointsMin: event.target.value })} />
              </label>
              <label className={pointsField}>最高历史积分
                <input type="number" className={pointsInput} value={draft.pointsMax}
                  onChange={(event) => setDraft({ ...draft, pointsMax: event.target.value })} />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={pointsPrimaryButton}>搜索</button>
              <button type="button" className={pointsButton} onClick={clear}>清除</button>
            </div>
          </form>
          {error && <p role="alert" className={workbenchErrorBox}>{error}</p>}
          <button type="button" className={pointsButton} disabled={loading || !users.length}
            onClick={() => selectUsers(users, !users.every((user) => selected.has(user.id)))}>
            {users.length > 0 && users.every((user) => selected.has(user.id)) ? '取消选择本页' : '选择本页'}
          </button>
          <PointsTable label="筛选用户" columns={['选择', '用户', '等级', '机构 / 部门', '历史积分']} loading={loading} empty={!users.length}>
            {users.map((user) => (
              <tr key={user.id}>
                <td><label className={`inline-flex min-w-11 items-center justify-center ${workbenchControl}`}>
                  <input type="checkbox" className={workbenchControl} aria-label={`选择 ${user.email}`} checked={selected.has(user.id)}
                    onChange={(event) => selectUsers([user], event.target.checked)} />
                </label></td>
                <td className="min-w-36 break-all">{user.name && <div>{user.name}</div>}{user.email}</td>
                <td>{user.tier || '—'}</td>
                <td className="min-w-32">{user.institutionName || user.institution || user.school || '—'}<br />{user.institutionUnit || user.department || '—'}</td>
                <td>{user.points.toLocaleString('zh-CN')}</td>
              </tr>
            ))}
          </PointsTable>
          <AdminPagination page={page} pageSize={pageSize} total={result?.total ?? 0} disabled={loading || Boolean(error)}
            onPageChange={(page) => setRequest({ filters, page, pageSize })}
            onPageSizeChange={(pageSize, page) => setRequest({ filters, page, pageSize })} />
        </>}
      </div>
    </AdminDrawer>
  );
}
