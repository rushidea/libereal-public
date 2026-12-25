'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { StatusDot } from '@/components/ui/StatusDot';
import { formatDate } from '@/components/ui/formatDate';
import {
  buildManualQueryUrl,
  detectCarrierCode,
  getCarrierMetadata,
  getCarrierTrackingMode,
} from '@/lib/logistics/carrier-registry';
import type { CustomerOrderLogisticsPayload } from '@/lib/logistics/logistics-view';
import { LOGISTICS_STAGE_LABELS } from '@/lib/logistics/status-dictionary';
import type {
  CustomerLogisticsShipment,
  CustomerLogisticsShipmentItem,
  CustomerTrackingSummary,
  LogisticsDisplayStage,
} from '@/lib/logistics/types';
import { uiSurfaces } from '@/lib/ui-surfaces';
import ShipmentProgress from './ShipmentProgress';

export type InitialShipmentInput = {
  id: string;
  method: string;
  status: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  pickupPoint?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  shippedAt?: string | null;
  deliveredAt?: string | null;
  fulfillmentParcel?: { status: string } | null;
  items?: CustomerLogisticsShipmentItem[];
  tracking?: CustomerTrackingSummary | null;
};

const SHIPPING_LABELS: Record<string, string> = {
  logistics: '物流',
  self_pickup: '自提',
  dedicated_delivery: '专送',
};

const PROGRESS_STEPS: Array<{ key: LogisticsDisplayStage; label: string }> = [
  { key: 'collected', label: '已揽收' },
  { key: 'in_transit', label: '运输中' },
  { key: 'delivering', label: '派送中' },
  { key: 'signed', label: '已签收' },
];

function stepIndexForStage(stage: LogisticsDisplayStage): number {
  if (stage === 'collected') return 0;
  if (stage === 'in_transit') return 1;
  if (stage === 'delivering') return 2;
  if (stage === 'signed') return 3;
  return -1;
}

function stageTone(stage: LogisticsDisplayStage): 'neutral' | 'success' | 'warning' | 'error' | 'info' {
  if (stage === 'signed') return 'success';
  if (stage === 'exception') return 'error';
  if (stage === 'pending_pickup' || stage === 'voided') return 'neutral';
  return 'info';
}

function normalizeInitialShipments(initial?: ReadonlyArray<InitialShipmentInput>): CustomerLogisticsShipment[] {
  if (!initial?.length) return [];
  return initial.map((s) => {
    const carrierCode = s.tracking
      ? detectCarrierCode(s.tracking.carrierCode, s.tracking.waybillNo)
      : detectCarrierCode(s.carrier, s.trackingNumber);
    const meta = getCarrierMetadata(carrierCode);
    const trackingMode = s.tracking ? 'api' : getCarrierTrackingMode(carrierCode);
    const carrierLabel =
      carrierCode === 'OTHER' && s.carrier?.trim() ? s.carrier.trim() : meta.label;
    return {
      id: s.id,
      method: s.method,
      status: s.status,
      carrier: s.carrier ?? null,
      trackingNumber: s.trackingNumber ?? null,
      pickupPoint: s.pickupPoint ?? null,
      contactName: s.contactName ?? null,
      contactPhone: s.contactPhone ?? null,
      shippedAt: s.shippedAt ?? null,
      deliveredAt: s.deliveredAt ?? null,
      fulfillmentParcelStatus: s.fulfillmentParcel?.status ?? null,
      isSfExpress: carrierCode === 'SF',
      carrierCode,
      carrierLabel,
      trackingMode,
      manualQueryUrl: buildManualQueryUrl(carrierCode, s.trackingNumber),
      ...(s.items?.length ? { items: s.items } : {}),
      tracking: s.tracking ? { ...s.tracking, nodes: [] } : null,
    };
  });
}

function enrichShipmentDefaults(s: CustomerLogisticsShipment): CustomerLogisticsShipment {
  if (s.carrierCode && s.carrierLabel && s.trackingMode) {
    return s;
  }
  const carrierCode = s.tracking
    ? detectCarrierCode(s.tracking.carrierCode, s.tracking.waybillNo)
    : detectCarrierCode(s.carrier, s.trackingNumber);
  const meta = getCarrierMetadata(carrierCode);
  return {
    ...s,
    carrierCode,
    carrierLabel: s.carrierLabel || (carrierCode === 'OTHER' && s.carrier?.trim() ? s.carrier.trim() : meta.label),
    trackingMode: s.trackingMode || (s.tracking ? 'api' : getCarrierTrackingMode(carrierCode)),
    manualQueryUrl: s.manualQueryUrl ?? buildManualQueryUrl(carrierCode, s.trackingNumber),
  };
}

export default function OrderLogisticsCard({
  orderId,
  initialShipments,
}: {
  orderId: string;
  initialShipments?: ReadonlyArray<InitialShipmentInput>;
}) {
  const hasApiTrackingCandidate = initialShipments?.some(
    (s) => Boolean(s.tracking) || getCarrierTrackingMode(detectCarrierCode(s.carrier, s.trackingNumber)) === 'api',
  ) ?? true;
  const [shipments, setShipments] = useState<CustomerLogisticsShipment[]>(() =>
    normalizeInitialShipments(initialShipments),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!initialShipments?.length && hasApiTrackingCandidate);
  const [refreshing, setRefreshing] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedWaybill, setCopiedWaybill] = useState<string | null>(null);
  const [expandedAll, setExpandedAll] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!hasApiTrackingCandidate) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/logistics`, {
          cache: 'no-store',
        });
        if (cancelled || !response.ok) return;
        const data = (await response.json()) as CustomerOrderLogisticsPayload;
        if (!cancelled && Array.isArray(data.shipments)) {
          setShipments(data.shipments.map(enrichShipmentDefaults));
          setDegraded(Boolean(data.degraded));
        }
      } catch {
        // Keep hydrated initial shipments on transient error.
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hasApiTrackingCandidate, orderId]);

  const activeShipment = shipments.find((s) => s.id === selectedId) ?? shipments[0] ?? null;

  async function handleRefresh(shipmentId: string) {
    if (refreshing) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/logistics/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shipmentId }),
      });
      const data = (await response.json()) as CustomerOrderLogisticsPayload;
      if (response.ok && Array.isArray(data.shipments)) {
        setShipments(data.shipments.map(enrichShipmentDefaults));
        setDegraded(Boolean(data.degraded));
        if (data.cooledDown) {
          setNotice('刚刚已更新过，当前为最新同步结果。');
        } else if (data.degraded) {
          setNotice('物流同步服务繁忙，当前展示最近一次同步记录。');
        }
      }
    } catch {
      setNotice('物流同步服务繁忙，当前展示最近一次同步记录。');
    } finally {
      setRefreshing(false);
    }
  }

  function handleCopy(waybill: string) {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(waybill).then(() => {
        setCopiedWaybill(waybill);
        setTimeout(() => setCopiedWaybill((prev) => (prev === waybill ? null : prev)), 2000);
      }).catch(() => {});
    }
  }

  if (loading && shipments.length === 0) {
    return (
      <div id="logistics" className="border-t border-[var(--brand-color-border)] pt-4">
        <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>正在加载物流信息…</p>
      </div>
    );
  }

  if (shipments.length === 0) {
    return (
      <div id="logistics" className="border-t border-[var(--brand-color-border)] pt-4 space-y-2">
        <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>发货与物流</p>
        <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>暂未发货</p>
      </div>
    );
  }

  const anyApiTracked = shipments.some((s) => s.tracking !== null || s.trackingMode === 'api');
  if (!anyApiTracked) {
    return (
      <section id="logistics" aria-label="发货记录" className="border-t border-[var(--brand-color-border)] pt-4 space-y-3">
        <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>发货记录</p>
        {shipments.map((shipment) => (
          <div key={shipment.id} className="flex items-start gap-3 text-[length:var(--type-body)]">
            <Truck className={`w-4 h-4 mt-0.5 shrink-0 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className={`font-medium ${uiSurfaces.titleText}`}>
                {SHIPPING_LABELS[shipment.method] || shipment.method}
              </p>
              {shipment.trackingNumber && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`tabular-nums ${uiSurfaces.textSecondary}`}>
                    {shipment.carrier || shipment.carrierLabel || '物流'} · {shipment.trackingNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(shipment.trackingNumber!)}
                    aria-label={`复制运单号 ${shipment.trackingNumber}`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--brand-border-radius)] px-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                  >
                    {copiedWaybill === shipment.trackingNumber ? (
                      <Check className="h-3.5 w-3.5 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  {shipment.manualQueryUrl && (
                    <a
                      href={shipment.manualQueryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-[var(--brand-border-radius)] px-2.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                    >
                      官网查件
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  )}
                </div>
              )}
              <ShipmentProgress
                shipment={{
                  deliveredAt: shipment.deliveredAt,
                  fulfillmentParcel: shipment.fulfillmentParcelStatus
                    ? { status: shipment.fulfillmentParcelStatus }
                    : null,
                }}
              />
              {shipment.pickupPoint && <p className={uiSurfaces.textSecondary}>{shipment.pickupPoint}</p>}
              {shipment.contactName && (
                <p className={uiSurfaces.textSecondary}>
                  {shipment.contactName} {shipment.contactPhone || ''}
                </p>
              )}
              {shipment.items && shipment.items.length > 0 && (
                <div className="mt-1.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-2 text-[length:var(--type-meta)]">
                  <p className={`mb-1 font-medium ${uiSurfaces.textSecondary}`}>包裹内商品清单</p>
                  <ul className="space-y-0.5 tabular-nums">
                    {shipment.items.map((item) => (
                      <li key={item.orderItemId} className={`flex flex-wrap items-baseline justify-between gap-2 ${uiSurfaces.text}`}>
                        <span className="min-w-0">
                          {item.catalogNumber && <span className="mr-1.5 font-mono font-medium">{item.catalogNumber}</span>}
                          <span>{item.name}</span>
                          {item.spec && <span className={`ml-1.5 ${uiSurfaces.textSecondary}`}>{item.spec}</span>}
                        </span>
                        <span className="shrink-0 font-medium">× {item.quantity}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}
      </section>
    );
  }

  const tracking = activeShipment?.tracking ?? null;
  const nodes = tracking?.nodes ?? [];
  const isExpanded = activeShipment ? Boolean(expandedAll[activeShipment.id]) : false;
  const visibleNodes = isExpanded ? nodes : nodes.slice(0, 3);
  const currentStep = tracking ? stepIndexForStage(tracking.displayStage) : -1;
  const activeCarrierLabel = activeShipment
    ? (activeShipment.carrierLabel || activeShipment.carrier || SHIPPING_LABELS[activeShipment.method] || activeShipment.method)
    : '';
  const isManualLinkOnly = Boolean(activeShipment && !tracking && activeShipment.trackingMode === 'manual_link');

  return (
    <section id="logistics" aria-label="发货与物流" className="border-t border-[var(--brand-color-border)] pt-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Truck className={`h-4 w-4 ${uiSurfaces.textInteractive}`} aria-hidden="true" />
          <h2 className={`text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>发货与物流</h2>
        </div>
      </div>

      {shipments.length > 1 && (
        <div role="tablist" aria-label="包裹切换" className="flex flex-wrap gap-2">
          {shipments.map((shipment, index) => {
            const selected = shipment.id === activeShipment?.id;
            const label = shipment.tracking?.packageLabel
              ? `包裹 ${index + 1} · ${shipment.tracking.packageLabel}`
              : `包裹 ${index + 1}`;
            return (
              <button
                key={shipment.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setSelectedId(shipment.id);
                  setNotice(null);
                }}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  selected
                    ? 'border border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                    : `border border-[var(--brand-color-border)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
                }`}
              >
                <span>{label}</span>
                {shipment.tracking?.isException && (
                  <AlertTriangle className="h-3.5 w-3.5 text-[var(--brand-color-error-text)]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}

      {activeShipment && (
        <div className={`space-y-4 rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] p-4 ${uiSurfaces.panel}`}>
          {/* Package header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center rounded-[var(--brand-border-radius)] px-2 py-0.5 text-[length:var(--type-meta)] font-medium ${uiSurfaces.badgeInfo}`}>
                  {activeCarrierLabel}
                </span>
                {activeShipment.trackingNumber && (
                  <span className={`font-mono text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                    {activeShipment.trackingNumber}
                  </span>
                )}
                {activeShipment.trackingNumber && (
                  <button
                    type="button"
                    onClick={() => handleCopy(activeShipment.trackingNumber!)}
                    aria-label={`复制运单号 ${activeShipment.trackingNumber}`}
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--brand-border-radius)] px-2 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                  >
                    {copiedWaybill === activeShipment.trackingNumber ? (
                      <Check className="h-3.5 w-3.5 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
              {tracking?.packageLabel && (
                <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  包裹备注：{tracking.packageLabel}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {tracking ? (
                <StatusDot
                  label={tracking.displayStage === 'exception' ? '异常/待处理' : LOGISTICS_STAGE_LABELS[tracking.displayStage]}
                  tone={stageTone(tracking.displayStage)}
                />
              ) : (
                <span className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                  <ShipmentProgress shipment={{
                    deliveredAt: activeShipment.deliveredAt,
                    fulfillmentParcel: activeShipment.fulfillmentParcelStatus
                      ? { status: activeShipment.fulfillmentParcelStatus }
                      : null,
                  }} />
                </span>
              )}

              {tracking && (
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void handleRefresh(activeShipment.id)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[length:var(--type-meta)] font-medium disabled:opacity-50 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {refreshing ? '同步中…' : '刷新物流'}
                </button>
              )}

              {isManualLinkOnly && activeShipment.manualQueryUrl && (
                <a
                  href={activeShipment.manualQueryUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--brand-border-radius)] px-3 text-[length:var(--type-meta)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  官网查件
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {activeShipment.items && activeShipment.items.length > 0 && (
            <div className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 text-[length:var(--type-meta)]">
              <p className={`mb-1.5 font-medium ${uiSurfaces.textSecondary}`}>包裹内商品清单</p>
              <ul className="space-y-1 tabular-nums">
                {activeShipment.items.map((item) => (
                  <li key={item.orderItemId} className={`flex flex-wrap items-baseline justify-between gap-2 ${uiSurfaces.text}`}>
                    <span className="min-w-0">
                      {item.catalogNumber && <span className="mr-1.5 font-mono font-medium">{item.catalogNumber}</span>}
                      <span>{item.name}</span>
                      {item.spec && <span className={`ml-1.5 ${uiSurfaces.textSecondary}`}>{item.spec}</span>}
                    </span>
                    <span className="shrink-0 font-medium">× {item.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tracking?.lastSyncAt && (
            <p className={`text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
              最近同步：<RelativeTime value={tracking.lastSyncAt} />
            </p>
          )}

          {notice && (
            <div role="status" className={`rounded-[var(--brand-border-radius)] px-3 py-2 text-[length:var(--type-meta)] ${uiSurfaces.statusInfo}`}>
              {notice}
            </div>
          )}

          {degraded && tracking && !notice && (
            <div role="status" className={`rounded-[var(--brand-border-radius)] px-3 py-2 text-[length:var(--type-meta)] ${uiSurfaces.statusWarning}`}>
              物流同步服务繁忙，当前展示最近一次同步记录。
            </div>
          )}

          {/* 4-stage progress bar or exception notice */}
          {tracking && (
            tracking.displayStage === 'exception' ? (
              <div role="alert" className={`rounded-[var(--brand-border-radius)] px-3.5 py-3 text-[length:var(--type-meta)] ${uiSurfaces.statusError}`}>
                <p className="font-medium">包裹轨迹出现异常或滞留，客服将尽快协助核实处理。</p>
                <p className="mt-1">
                  如需加急协助，请联系客服：
                  <a href="mailto:support@libereal.cn" className="ml-1 underline underline-offset-2">
                    support@libereal.cn
                  </a>
                </p>
              </div>
            ) : tracking.displayStage === 'voided' ? (
              <div className={`rounded-[var(--brand-border-radius)] px-3.5 py-2.5 text-[length:var(--type-meta)] ${uiSurfaces.status}`}>
                该运单已取消或退回处理，如有疑问请联系客服 support@libereal.cn。
              </div>
            ) : (
              <ol aria-label="物流进度" className="grid grid-cols-4 gap-2 pt-1">
                {PROGRESS_STEPS.map((step, index) => {
                  const reached = currentStep >= index;
                  const active = currentStep === index;
                  return (
                    <li key={step.key} className="space-y-1.5">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          reached
                            ? 'bg-[var(--brand-color-primary)]'
                            : 'bg-[var(--brand-color-border)]'
                        }`}
                      />
                      <p
                        className={`text-center text-[length:var(--type-meta)] ${
                          active
                            ? `font-medium ${uiSurfaces.textInteractive}`
                            : reached
                              ? uiSurfaces.text
                              : uiSurfaces.textSecondary
                        }`}
                      >
                        {step.label}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )
          )}

          {/* Route timeline or manual-link guidance */}
          {tracking ? (
            nodes.length > 0 ? (
              <div className="space-y-3 border-t border-[var(--brand-color-border)] pt-3">
                <ol className="space-y-3">
                  {visibleNodes.map((node, index) => (
                    <li key={node.id} className="relative flex gap-3 pl-4">
                      <span
                        aria-hidden="true"
                        className={`absolute left-0 top-1.5 h-2.5 w-2.5 rounded-full ${
                          index === 0
                            ? 'bg-[var(--brand-color-primary)]'
                            : 'bg-[var(--brand-color-border)]'
                        }`}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className={`flex flex-wrap items-center gap-2 text-[length:var(--type-meta)] tabular-nums ${uiSurfaces.textSecondary}`}>
                          <span>{formatDate(node.acceptTime)}</span>
                          {node.acceptAddress && <span>· {node.acceptAddress}</span>}
                        </div>
                        <p className={`text-[length:var(--type-body)] ${index === 0 ? `font-medium ${uiSurfaces.titleText}` : uiSurfaces.text}`}>
                          {node.remark}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>

                {nodes.length > 3 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAll((prev) => ({
                        ...prev,
                        [activeShipment.id]: !isExpanded,
                      }))
                    }
                    className={`inline-flex min-h-[44px] items-center gap-1 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                  >
                    {isExpanded ? (
                      <>
                        收起部分轨迹 <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        展开全部轨迹 <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : (
              <div className={`rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] px-3.5 py-3 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
                {tracking.emptyReason === 'expired_over_90d'
                  ? `${activeCarrierLabel}接口仅支持查询 3 个月内轨迹；如需核验历史签收信息，请联系客服 support@libereal.cn。`
                  : tracking.emptyReason === 'phone_mismatch_or_no_permission'
                    ? '暂未匹配到运单校验手机号或尚无查询权限，请联系客服 support@libereal.cn 协助核对。'
                    : `已出单，等待${activeCarrierLabel}揽收同步，请稍后再查。`}
              </div>
            )
          ) : (
            <div className={`space-y-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
              {isManualLinkOnly && (
                <p>当前承运商暂未开通自动轨迹同步，可复制运单号前往官网查询最新进度。</p>
              )}
              {activeShipment.pickupPoint && <p>自提点：{activeShipment.pickupPoint}</p>}
              {activeShipment.contactName && (
                <p>联系人：{activeShipment.contactName} {activeShipment.contactPhone || ''}</p>
              )}
              {activeShipment.shippedAt && (
                <p className="tabular-nums">发出时间：{formatDate(activeShipment.shippedAt)}</p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
