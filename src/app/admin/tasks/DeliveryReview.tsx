'use client';

import { useState, type FormEvent } from 'react';
import DocumentDigestField from '@/components/admin/purchases/DocumentDigestField';
import { adminErrorMessage } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import type { DeliveryScope } from '@/lib/task-delivery-review';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const deliveryOutcomes: Record<string, string> = {
  all_accepted: '已核实全部渠道和收件方均受理',
  none_accepted: '已核实全部渠道和收件方均未受理',
  partial: '只有部分结果已核实',
  unknown: '目前尚无确定结果',
};

export function DeliveryTargets({ scope }: { scope: DeliveryScope }) {
  return (
    <div className={`grid gap-1 ${uiSurfaces.textSecondary}`}>
      {scope.reference && (
        <p>原业务记录 {scope.reference}{scope.kind === 'credit_reminder' && scope.sourceVersion ? ` · ${scope.sourceVersion}` : ''}</p>
      )}
      {scope.targets.length ? (
        <ul>
          {scope.targets.map((target) => (
            <li key={target.id} className="break-all">
              {target.channel === 'email' ? '邮件' : '短信'} · {target.recipient}
            </li>
          ))}
        </ul>
      ) : (
        <p>原记录缺少可核实的收件范围，仍需凭原投递档案核对。</p>
      )}
    </div>
  );
}

export default function DeliveryReview({ id, version, scope, reload, inline = false }: {
  id: string; version: string; scope: DeliveryScope; reload: () => Promise<void>; inline?: boolean;
}) {
  const [outcome, setOutcome] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [reference, setReference] = useState('');
  const [sha256, setSha256] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const targetIds = outcome === 'partial'
        ? selected
        : outcome === 'all_accepted' || outcome === 'none_accepted'
          ? scope.targets.map((target) => target.id)
          : [];
      const response = await fetch('/api/admin/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action: 'record_delivery_review', version, outcome, reference, sha256: sha256.toLowerCase(), targetIds }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: unknown } | null;
        throw new Error(adminErrorMessage(body?.error, {
          status: response.status,
          fallback: response.status === 403 ? '需要任务管理权限' : '任务或凭据已变化，请刷新核对',
        }));
      }
      await reload();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : '登记失败');
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form
      onSubmit={submit}
      className={inline
        ? 'mt-3 grid gap-2.5'
        : 'mt-2 grid min-w-56 gap-2.5 rounded-lg border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3'}
    >
      <DeliveryTargets scope={scope} />
      <label className={`grid gap-1 ${uiSurfaces.titleText}`}>
        核查结果
        <select
          required
          value={outcome}
          onChange={(event) => setOutcome(event.target.value)}
          className={`block w-full px-3 py-2 text-xs ${uiSurfaces.input} ${workbenchControl}`}
        >
          <option value="">请选择</option>
          {Object.entries(deliveryOutcomes)
            .filter(([key]) => scope.targets.length > 0 || key === 'unknown')
            .map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      {outcome === 'partial' && (
        <fieldset className="space-y-1">
          <legend className={uiSurfaces.titleText}>本次回执涉及的渠道和收件方</legend>
          {scope.targets.map((target) => (
            <label key={target.id} className={`flex min-h-11 cursor-pointer items-center gap-2 ${uiSurfaces.text}`}>
              <input
                type="checkbox"
                checked={selected.includes(target.id)}
                onChange={(event) => {
                  const check = event.target.checked;
                  setSelected((current) => (check ? [...current, target.id] : current.filter((item) => item !== target.id)));
                }}
              />
              <span className="break-all">{target.channel === 'email' ? '邮件' : '短信'} · {target.recipient}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className={`grid gap-1 ${uiSurfaces.titleText}`}>
        回执编号或书证位置
        <input
          required
          maxLength={500}
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          className={`block w-full px-3 py-2 text-xs ${uiSurfaces.input} ${workbenchControl}`}
        />
      </label>
      <DocumentDigestField label="书证 SHA-256" value={sha256} onChange={setSha256} required />
      <button
        type="submit"
        disabled={busy || (outcome === 'partial' && !selected.length)}
        className={`px-3 py-2 text-xs ${uiSurfaces.button} ${workbenchControl}`}
      >
        确认登记核查结果
      </button>
      {error && <p role="alert" className={`rounded px-2.5 py-2 ${uiSurfaces.statusError}`}>{error}</p>}
    </form>
  );

  if (inline) {
    return (
      <section aria-label="登记投递核查" className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-4 text-xs">
        <h4 className={`text-sm font-medium ${uiSurfaces.titleText}`}>登记投递核查</h4>
        {form}
      </section>
    );
  }

  return (
    <details className="text-left text-xs">
      <summary className={`inline-flex cursor-pointer items-center py-1 underline ${uiSurfaces.textInteractive} ${workbenchControl}`}>
        登记投递核查
      </summary>
      {form}
    </details>
  );
}
