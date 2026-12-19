'use client';

import { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { workbenchCompactControl } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import {
  detectCarrierCode,
  getCarrierMetadata,
  isCarrierApiIntegrated,
  isCarrierRequiresPhoneLast4,
  normalizeCarrierCode,
} from '@/lib/logistics/carrier-registry';
import { LOGISTICS_STAGE_LABELS } from '@/lib/logistics/status-dictionary';
import type { AdminTrackingDiagnosticView, LogisticsDisplayStage } from '@/lib/logistics/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

function stageBadgeClass(stage: LogisticsDisplayStage): string {
  if (stage === 'signed') return uiSurfaces.badgeSuccess;
  if (stage === 'exception') return uiSurfaces.badgeError;
  if (stage === 'pending_pickup' || stage === 'voided') return uiSurfaces.badge;
  return uiSurfaces.badgeInfo;
}

function emptyReasonHint(reason: string | null, carrierLabel: string): string | null {
  if (reason === 'phone_mismatch_or_no_permission') {
    return `${carrierLabel}返回空轨迹或无权限，请核对校验手机后 4 位。`;
  }
  if (reason === 'expired_over_90d') {
    return `运单已超过${carrierLabel} 3 个月查询窗口，已停止自动轮询。`;
  }
  return null;
}

export type SfTrackingInlineBlockProps = {
  carrier?: string | null;
  trackingNumber?: string | null;
  tracking?: AdminTrackingDiagnosticView | null;
  patchUrl: string;
  refreshUrl: string;
  canWrite: boolean;
  directionLabel?: string;
  onUpdated?: () => Promise<void> | void;
};

export default function SfTrackingInlineBlock({
  carrier,
  trackingNumber,
  tracking: initialTracking,
  patchUrl,
  refreshUrl,
  canWrite,
  directionLabel,
  onUpdated,
}: SfTrackingInlineBlockProps) {
  const { show } = useToast();
  const [localTracking, setLocalTracking] = useState<AdminTrackingDiagnosticView | null>(
    initialTracking ?? null,
  );
  const tracking = initialTracking !== undefined ? (localTracking ?? initialTracking) : localTracking;

  const [editing, setEditing] = useState(false);
  const [phoneInput, setPhoneInput] = useState(tracking?.checkPhoneLast4 ?? '');
  const [labelInput, setLabelInput] = useState(tracking?.packageLabel ?? '');
  const [busy, setBusy] = useState(false);

  if (!tracking && !isCarrierApiIntegrated(carrier, trackingNumber)) {
    return null;
  }

  const carrierCode = tracking
    ? normalizeCarrierCode(tracking.carrierCode)
    : detectCarrierCode(carrier, trackingNumber);
  const carrierMeta = getCarrierMetadata(carrierCode);
  const carrierLabel = carrierCode === 'OTHER' && carrier?.trim() ? carrier.trim() : carrierMeta.label;
  const showPhoneLast4 = isCarrierRequiresPhoneLast4(carrierCode) || Boolean(tracking?.checkPhoneLast4);

  async function handleRefresh() {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch(refreshUrl, { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        cooledDown?: boolean;
        degraded?: boolean;
        tracking?: AdminTrackingDiagnosticView | null;
      };
      if (!response.ok) {
        show(data.error || `${carrierLabel}轨迹刷新失败`, 'error');
        return;
      }
      if (data.tracking) setLocalTracking(data.tracking);
      if (data.cooledDown) {
        show('操作过于频繁（60 秒冷却），当前展示最近一次同步结果。', 'info');
      } else if (data.degraded) {
        show(`${carrierLabel}同步暂不可用，请检查开关或凭据配置。`, 'error');
      } else {
        show(`${carrierLabel}轨迹已刷新`, 'success');
      }
      await onUpdated?.();
    } catch {
      show(`${carrierLabel}轨迹刷新失败`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveMeta() {
    if (busy) return;
    const trimmedPhone = phoneInput.trim();
    if (showPhoneLast4 && trimmedPhone && !/^\d{4}$/.test(trimmedPhone)) {
      show('校验尾号须为 4 位数字', 'error');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(patchUrl, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(showPhoneLast4 ? { checkPhoneLast4: trimmedPhone || null } : {}),
          packageLabel: labelInput.trim() || null,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        tracking?: AdminTrackingDiagnosticView | null;
      };
      if (!response.ok) {
        show(data.error || `保存${carrierLabel}追踪信息失败`, 'error');
        return;
      }
      if (data.tracking) setLocalTracking(data.tracking);
      setEditing(false);
      show(`${carrierLabel}追踪信息已保存`, 'success');
      await onUpdated?.();
    } catch {
      show(`保存${carrierLabel}追踪信息失败`, 'error');
    } finally {
      setBusy(false);
    }
  }

  const diagnostic = tracking?.syncFailReason || emptyReasonHint(tracking?.emptyReason ?? null, carrierLabel);

  return (
    <div className={`mt-2 space-y-2 rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] p-2.5 text-xs ${uiSurfaces.panel}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {tracking ? (
            <span className={stageBadgeClass(tracking.displayStage)}>
              {tracking.isException && <AlertTriangle className="mr-0.5 inline h-3 w-3" aria-hidden="true" />}
              {carrierLabel} · {LOGISTICS_STAGE_LABELS[tracking.displayStage]}
            </span>
          ) : (
            <span className={uiSurfaces.badge}>{carrierLabel} · 待初始化追踪</span>
          )}
          {directionLabel && <span className={uiSurfaces.badge}>{directionLabel}</span>}
          {tracking?.packageLabel && <span className={uiSurfaces.badge}>{tracking.packageLabel}</span>}
          {tracking && showPhoneLast4 && (
            <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
              尾号 {tracking.checkPhoneLast4 ?? '未填'}
            </span>
          )}
          {tracking?.lastSyncAt && (
            <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
              · 同步于 {new Date(tracking.lastSyncAt).toLocaleString('zh-CN')}
            </span>
          )}
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPhoneInput(tracking?.checkPhoneLast4 ?? '');
                setLabelInput(tracking?.packageLabel ?? '');
                setEditing((v) => !v);
              }}
              className={`px-2 text-xs ${uiSurfaces.buttonGhost} ${workbenchCompactControl}`}
            >
              {editing ? '取消' : tracking ? (showPhoneLast4 ? '修正尾号/标签' : '修正标签') : '初始化追踪'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRefresh()}
              className={`inline-flex items-center gap-1 px-2 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`}
            >
              <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              刷新轨迹
            </button>
          </div>
        )}
      </div>

      {tracking?.latestRemark && (
        <p className={`tabular-nums ${uiSurfaces.text}`}>
          最新节点：{tracking.latestAcceptTime ? `${new Date(tracking.latestAcceptTime).toLocaleString('zh-CN')} · ` : ''}
          {tracking.latestAcceptAddress ? `${tracking.latestAcceptAddress} · ` : ''}
          {tracking.latestRemark}
        </p>
      )}

      {diagnostic && (
        <p role="alert" className={uiSurfaces.statusWarning}>
          {diagnostic}
          {tracking?.syncFailCount ? `（失败 ${tracking.syncFailCount} 次）` : ''}
        </p>
      )}

      {editing && canWrite && (
        <div
          className={`grid grid-cols-1 gap-2 rounded-[var(--brand-border-radius)] p-2 ${
            showPhoneLast4 ? 'sm:grid-cols-[140px_1fr_auto]' : 'sm:grid-cols-[1fr_auto]'
          } ${uiSurfaces.toolbar}`}
        >
          {showPhoneLast4 && (
            <label className={`text-xs ${uiSurfaces.textSecondary}`}>
              校验手机后4位
              <input
                type="text"
                maxLength={4}
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="如 1234"
                className={`mt-1 w-full px-2 py-1 font-mono text-xs ${uiSurfaces.inputCompact}`}
              />
            </label>
          )}
          <label className={`text-xs ${uiSurfaces.textSecondary}`}>
            包裹标签（可选）
            <input
              type="text"
              maxLength={40}
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              placeholder="如 干冰低温箱 / 常温箱"
              className={`mt-1 w-full px-2 py-1 text-xs ${uiSurfaces.inputCompact}`}
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveMeta()}
              className={`px-3 text-xs ${uiSurfaces.buttonPrimary} ${workbenchCompactControl}`}
            >
              保存
            </button>
          </div>
        </div>
      )}

      {tracking && tracking.nodes.length > 0 && (
        <details className="pt-0.5">
          <summary className={`cursor-pointer font-medium ${uiSurfaces.textInteractive}`}>
            展开{carrierLabel}路由明细（{tracking.nodes.length} 条）
          </summary>
          <ol className={`mt-2 space-y-1.5 border-l-2 border-[var(--border-subtle)] pl-2.5 tabular-nums ${uiSurfaces.text}`}>
            {tracking.nodes.map((node) => (
              <li key={node.id}>
                <div className={uiSurfaces.textSecondary}>
                  {new Date(node.acceptTime).toLocaleString('zh-CN')}
                  {node.acceptAddress ? ` · ${node.acceptAddress}` : ''}
                  {node.opCode ? ` · op:${node.opCode}` : ''}
                  {node.source === 'push' ? ' · 推送' : ''}
                </div>
                <div>{node.remark}</div>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
