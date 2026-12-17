'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Copy, RefreshCw, Search } from 'lucide-react';
import { workbenchControl, workbenchCompactControl } from '@/components/admin/workbench/workbench-styles';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type CarrierNotice = {
  id: string;
  carrier: string;
  trackingNumber: string;
  source: string;
  reference: string;
  occurredAt: string;
  description: string;
};

export type CarrierNoticeQueueProps = {
  embedded?: boolean;
  onSearchTracking?: (trackingNumber: string) => void;
  onCountLoaded?: (count: number) => void;
};

export default function CarrierNoticeQueue({
  embedded = false,
  onSearchTracking,
  onCountLoaded,
}: CarrierNoticeQueueProps) {
  const { show } = useToast();
  const [open, setOpen] = useState(embedded);
  const [rows, setRows] = useState<CarrierNotice[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(embedded);
  const [error, setError] = useState('');

  const load = useCallback(async (after?: string) => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        '/api/admin/fulfillment/notices' + (after ? '?after=' + encodeURIComponent(after) : ''),
        { cache: 'no-store' },
      );
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.notices)) {
        throw new Error(result.error || '待核通知暂时无法读取');
      }
      setRows((old) => (after ? [...old, ...result.notices] : result.notices));
      setLoadedOnce(true);
      setNext(result.next ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '待核通知暂时无法读取');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (loadedOnce) {
      onCountLoaded?.(rows.length);
    }
  }, [loadedOnce, onCountLoaded, rows.length]);

  useEffect(() => {
    if (!embedded) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch('/api/admin/fulfillment/notices', { cache: 'no-store' });
        const result = await response.json();
        if (cancelled) return;
        if (!response.ok || !Array.isArray(result.notices)) {
          throw new Error(result.error || '待核通知暂时无法读取');
        }
        setRows(result.notices);
        setLoadedOnce(true);
        setNext(result.next ?? null);
        setError('');
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : '待核通知暂时无法读取');
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [embedded]);

  function copyTracking(trackingNumber: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(trackingNumber).then(() => show('已复制运单号', 'success')).catch(() => {});
    }
  }

  const content = (
    <div className={`space-y-3 rounded-[var(--brand-border-radius-lg)] p-4 text-sm ${uiSurfaces.panel}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className={`h-4 w-4 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
          <p className={`text-[13px] ${uiSurfaces.textSecondary}`}>
            请按运单核对原订单，在对应包裹中办理通知归属。
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void load()}
          className={`inline-flex items-center gap-1.5 px-2.5 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
          刷新通知
        </button>
      </div>

      {busy && rows.length === 0 && (
        <p role="status" className={`py-4 text-center text-sm ${uiSurfaces.textSecondary}`}>正在读取…</p>
      )}

      {error && (
        <div role="alert" className={`flex flex-wrap items-center justify-between gap-2 ${uiSurfaces.statusError}`}>
          <span>{error}</span>
          <button type="button" className="font-medium underline" onClick={() => void load()}>重试</button>
        </div>
      )}

      {rows.length > 0 && (
        <>
          <div className="hidden overflow-x-auto rounded-[var(--brand-border-radius)] border border-[var(--border-subtle)] md:block">
            <table className="w-full text-left text-[13px] tabular-nums">
              <thead className={`border-b border-[var(--border-subtle)] ${uiSurfaces.toolbar} text-xs ${uiSurfaces.textSecondary}`}>
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">承运方与运单号</th>
                  <th scope="col" className="px-3 py-2 font-medium">回传时间</th>
                  <th scope="col" className="px-3 py-2 font-medium">内容摘要与凭据</th>
                  {onSearchTracking && <th scope="col" className="px-3 py-2 text-right font-medium">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[var(--surface-hover)]">
                    <td className="px-3 py-2.5 align-top">
                      <div className={`font-medium ${uiSurfaces.titleText}`}>{row.carrier}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-[var(--text-secondary)]">
                        <span>{row.trackingNumber}</span>
                        <button
                          type="button"
                          onClick={() => copyTracking(row.trackingNumber)}
                          aria-label={`复制运单号 ${row.trackingNumber}`}
                          className={`rounded p-0.5 hover:bg-[var(--surface-hover)] ${uiSurfaces.textSecondary}`}
                        >
                          <Copy className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2.5 align-top text-xs ${uiSurfaces.textSecondary}`}>
                      {new Date(row.occurredAt).toLocaleString('zh-CN')}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <div className={uiSurfaces.text}>{row.description}</div>
                      <div className={`mt-0.5 font-mono text-xs ${uiSurfaces.textSecondary}`}>{row.reference}</div>
                    </td>
                    {onSearchTracking && (
                      <td className="whitespace-nowrap px-3 py-2.5 text-right align-top">
                        <button
                          type="button"
                          onClick={() => onSearchTracking(row.trackingNumber)}
                          className={`inline-flex items-center gap-1 px-2.5 text-xs ${uiSurfaces.buttonPrimary} ${workbenchCompactControl}`}
                        >
                          <Search className="h-3.5 w-3.5" aria-hidden="true" />
                          按运单查订单
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-[var(--border-subtle)] md:hidden">
            {rows.map((row) => (
              <li key={row.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className={`font-medium ${uiSurfaces.titleText}`}>
                    {row.carrier} · <span className="font-mono text-xs">{row.trackingNumber}</span>
                  </span>
                  <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                    {new Date(row.occurredAt).toLocaleString('zh-CN')}
                  </span>
                </div>
                <p className={`text-xs ${uiSurfaces.text}`}>{row.description} · <span className="font-mono">{row.reference}</span></p>
                {onSearchTracking && (
                  <button
                    type="button"
                    onClick={() => onSearchTracking(row.trackingNumber)}
                    className={`inline-flex items-center gap-1 px-3 text-xs ${uiSurfaces.buttonPrimary} ${workbenchControl}`}
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    按运单查订单
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {!busy && !error && !rows.length && (
        <p className={`py-4 text-center text-sm ${uiSurfaces.textSecondary}`}>目前没有等待匹配的物流通知。</p>
      )}

      {next && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            className={`px-3 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`}
            onClick={() => void load(next)}
          >
            查看更多
          </button>
        </div>
      )}
    </div>
  );

  if (embedded) {
    return (
      <section aria-label="待核物流通知" className="space-y-2">
        {content}
      </section>
    );
  }

  return (
    <section aria-label="待核物流通知" className="space-y-2">
      <button
        type="button"
        aria-expanded={open}
        className={`text-sm font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
      >
        {open ? '收起待核物流通知' : '待核物流通知'}
      </button>
      {open && content}
    </section>
  );
}
