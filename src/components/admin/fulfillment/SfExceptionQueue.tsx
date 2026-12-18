'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { workbenchCompactControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import {
  CARRIER_OPTIONS,
  detectCarrierCode,
  getCarrierMetadata,
  isCarrierRequiresPhoneLast4,
} from '@/lib/logistics/carrier-registry';
import {
  LOGISTICS_EXCEPTION_CATEGORY_LABELS,
  LOGISTICS_STAGE_LABELS,
} from '@/lib/logistics/status-dictionary';
import type {
  CarrierCode,
  LogisticsDirection,
  LogisticsExceptionCategory,
  LogisticsExceptionListItem,
} from '@/lib/logistics/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

type ExceptionCounts = {
  total: number;
  carrier_exception: number;
  pickup_overdue_24h: number;
  transit_stagnant_48h: number;
  sync_failed: number;
};

const CATEGORY_TABS: Array<{ id: '' | LogisticsExceptionCategory; label: string }> = [
  { id: '', label: '全部异常' },
  { id: 'carrier_exception', label: LOGISTICS_EXCEPTION_CATEGORY_LABELS.carrier_exception },
  { id: 'pickup_overdue_24h', label: LOGISTICS_EXCEPTION_CATEGORY_LABELS.pickup_overdue_24h },
  { id: 'transit_stagnant_48h', label: LOGISTICS_EXCEPTION_CATEGORY_LABELS.transit_stagnant_48h },
  { id: 'sync_failed', label: LOGISTICS_EXCEPTION_CATEGORY_LABELS.sync_failed },
];

export type SfExceptionQueueProps = {
  onCountLoaded?: (count: number) => void;
};

export default function SfExceptionQueue({ onCountLoaded }: SfExceptionQueueProps) {
  const { show } = useToast();
  const [items, setItems] = useState<LogisticsExceptionListItem[]>([]);
  const [counts, setCounts] = useState<ExceptionCounts | null>(null);
  const [carrierCounts, setCarrierCounts] = useState<Record<string, number>>({});
  const [category, setCategory] = useState<'' | LogisticsExceptionCategory>('');
  const [direction, setDirection] = useState<'' | LogisticsDirection>('');
  const [carrierFilter, setCarrierFilter] = useState<'' | CarrierCode>('');
  const [busy, setBusy] = useState(true);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const buildQueryUrl = useCallback(() => {
    const params = new URLSearchParams();
    if (category) params.set('category', category);
    if (direction) params.set('direction', direction);
    if (carrierFilter) params.set('carrier', carrierFilter);
    const query = params.toString();
    return `/api/admin/fulfillment/logistics-exceptions${query ? `?${query}` : ''}`;
  }, [category, direction, carrierFilter]);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(buildQueryUrl(), { cache: 'no-store' });
      const data = (await response.json()) as {
        error?: string;
        items?: LogisticsExceptionListItem[];
        counts?: ExceptionCounts;
        carrierCounts?: Record<string, number>;
      };
      if (!response.ok || !Array.isArray(data.items)) {
        throw new Error(data.error || '物流异常看板暂时无法读取');
      }
      setItems(data.items);
      if (data.carrierCounts) setCarrierCounts(data.carrierCounts);
      if (data.counts) {
        setCounts(data.counts);
        onCountLoaded?.(data.counts.total);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '物流异常看板暂时无法读取');
    } finally {
      setBusy(false);
    }
  }, [buildQueryUrl, onCountLoaded]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(buildQueryUrl(), { cache: 'no-store' });
        const data = (await response.json()) as {
          error?: string;
          items?: LogisticsExceptionListItem[];
          counts?: ExceptionCounts;
          carrierCounts?: Record<string, number>;
        };
        if (cancelled) return;
        if (!response.ok || !Array.isArray(data.items)) {
          throw new Error(data.error || '物流异常看板暂时无法读取');
        }
        setItems(data.items);
        if (data.carrierCounts) setCarrierCounts(data.carrierCounts);
        if (data.counts) {
          setCounts(data.counts);
          onCountLoaded?.(data.counts.total);
        }
        setError('');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : '物流异常看板暂时无法读取');
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [buildQueryUrl, onCountLoaded]);

  function copyTracking(waybillNo: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(waybillNo).then(() => show('已复制运单号', 'success')).catch(() => {});
    }
  }

  async function refreshItem(item: LogisticsExceptionListItem) {
    if (refreshingId) return;
    const url = item.shipmentId
      ? `/api/admin/orders/${encodeURIComponent(item.orderId)}/shipments/${encodeURIComponent(item.shipmentId)}/tracking/refresh`
      : item.fulfillmentParcelId
        ? `/api/admin/fulfillment/parcels/${encodeURIComponent(item.fulfillmentParcelId)}/tracking/refresh`
        : null;
    if (!url) return;

    setRefreshingId(item.id);
    try {
      const response = await fetch(url, { method: 'POST' });
      const data = (await response.json().catch(() => ({}))) as { error?: string; cooledDown?: boolean };
      if (!response.ok) {
        show(data.error || '刷新失败', 'error');
        return;
      }
      show(data.cooledDown ? '60 秒冷却期内，稍后再试' : '已触发刷新', data.cooledDown ? 'info' : 'success');
      await load();
    } catch {
      show('刷新失败', 'error');
    } finally {
      setRefreshingId(null);
    }
  }

  return (
    <section
      aria-label="物流异常与滞留包裹"
      className={`space-y-3 rounded-[var(--brand-border-radius-lg)] border border-[var(--border-subtle)] p-4 ${uiSurfaces.panel}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[var(--brand-color-warning-text)]" aria-hidden="true" />
          <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>物流异常与滞留包裹</h3>
          {counts && counts.total > 0 && (
            <span className={`tabular-nums ${uiSurfaces.badgeError}`}>{counts.total}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="物流公司筛选"
            value={carrierFilter}
            onChange={(e) => setCarrierFilter(e.target.value as '' | CarrierCode)}
            className={`px-2.5 text-xs ${uiSurfaces.inputCompact} ${workbenchCompactControl}`}
          >
            <option value="">全部物流</option>
            {CARRIER_OPTIONS.filter((opt) => opt.code !== 'OTHER').map((opt) => {
              const count = carrierCounts[opt.code] ?? 0;
              return (
                <option key={opt.code} value={opt.code}>
                  {opt.label}{count > 0 ? ` (${count})` : ''}
                </option>
              );
            })}
          </select>
          <select
            aria-label="物流方向筛选"
            value={direction}
            onChange={(e) => setDirection(e.target.value as '' | LogisticsDirection)}
            className={`px-2.5 text-xs ${uiSurfaces.inputCompact} ${workbenchCompactControl}`}
          >
            <option value="">全部方向</option>
            <option value="outbound">发往客户</option>
            <option value="inbound">供方入仓</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void load()}
            className={`inline-flex items-center gap-1 px-2.5 text-xs ${uiSurfaces.buttonGhost} ${workbenchCompactControl}`}
          >
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            刷新
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {CATEGORY_TABS.map((tab) => {
          const active = category === tab.id;
          const count = counts ? (tab.id ? counts[tab.id] : counts.total) : null;
          return (
            <button
              key={tab.id || 'all'}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`inline-flex items-center gap-1 rounded-[var(--brand-border-radius)] px-2.5 text-xs font-medium ${uiSurfaces.ghostPill} ${workbenchCompactControl} ${active ? workbenchSelected : ''}`}
            >
              <span>{tab.label}</span>
              {count !== null && count > 0 && <span className="tabular-nums">({count})</span>}
            </button>
          );
        })}
      </div>

      {error && <p role="alert" className={uiSurfaces.statusError}>{error}</p>}

      {!busy && items.length === 0 ? (
        <p className={`text-sm ${uiSurfaces.textSecondary}`}>当前没有物流异常或滞留包裹。</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => {
            const carrierCode = item.carrierCode ?? detectCarrierCode(null, item.waybillNo);
            const carrierLabel = item.carrierLabel ?? getCarrierMetadata(carrierCode).label;
            const showPhone = isCarrierRequiresPhoneLast4(carrierCode) || Boolean(item.checkPhoneLast4);
            return (
              <article
                key={item.id}
                className={`space-y-1.5 rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] p-3 text-xs ${uiSurfaces.toolbar}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={item.category === 'carrier_exception' ? uiSurfaces.badgeError : uiSurfaces.badgeWarning}>
                      {LOGISTICS_EXCEPTION_CATEGORY_LABELS[item.category]}
                    </span>
                    <span className={uiSurfaces.badgeInfo}>{carrierLabel}</span>
                    <span className={uiSurfaces.badge}>
                      {item.direction === 'inbound' ? '供方入仓' : '发往客户'}
                    </span>
                    <span className={uiSurfaces.badge}>{LOGISTICS_STAGE_LABELS[item.displayStage]}</span>
                    {item.packageLabel && <span className={uiSurfaces.badge}>{item.packageLabel}</span>}
                    <span className={`font-mono tabular-nums font-medium ${uiSurfaces.titleText}`}>
                      {item.waybillNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyTracking(item.waybillNo)}
                      aria-label={`复制运单号 ${item.waybillNo}`}
                      className={`rounded p-1 hover:bg-[var(--surface-hover)] ${uiSurfaces.textSecondary}`}
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={refreshingId === item.id}
                      onClick={() => void refreshItem(item)}
                      className={`inline-flex items-center gap-1 px-2 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`}
                    >
                      <RefreshCw className={`h-3 w-3 ${refreshingId === item.id ? 'animate-spin' : ''}`} aria-hidden="true" />
                      刷新
                    </button>
                    <Link
                      href={`/admin/orders?orderId=${encodeURIComponent(item.orderId)}&section=logistics`}
                      className={`inline-flex items-center gap-1 font-medium underline ${uiSurfaces.textInteractive}`}
                    >
                      打开订单
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                <div className={`flex flex-wrap gap-3 tabular-nums ${uiSurfaces.textSecondary}`}>
                  <span className="font-mono">订单 {item.orderId}</span>
                  {showPhone && <span>尾号 {item.checkPhoneLast4 ?? '未填'}</span>}
                  {item.lastSyncAt && <span>上次同步 {new Date(item.lastSyncAt).toLocaleString('zh-CN')}</span>}
                </div>

                {item.latestRemark && (
                  <p className={uiSurfaces.text}>
                    最新动态：{item.latestAcceptTime ? `${new Date(item.latestAcceptTime).toLocaleString('zh-CN')} · ` : ''}
                    {item.latestRemark}
                  </p>
                )}

                {item.syncFailReason && (
                  <p className={uiSurfaces.statusWarning}>
                    同步诊断：{item.syncFailReason}（失败 {item.syncFailCount} 次）
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
