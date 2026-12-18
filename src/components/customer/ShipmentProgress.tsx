import Link from 'next/link';
import { StatusDot } from '@/components/ui/StatusDot';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { aggregateOrderLogisticsStage, SF_STAGE_LABELS } from '@/lib/sf-express/status-dictionary';
import type { CustomerTrackingSummary, SfDisplayStage } from '@/lib/sf-express/types';

export type CustomerShipmentProgress = {
  method?: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  deliveredAt?: string | null;
  fulfillmentParcel?: { status: string } | null;
  tracking?: CustomerTrackingSummary | null;
};

const STAGE_TONE: Record<SfDisplayStage, 'neutral' | 'success' | 'warning' | 'info' | 'error'> = {
  pending_pickup: 'neutral',
  collected: 'info',
  in_transit: 'info',
  delivering: 'info',
  signed: 'success',
  exception: 'error',
  voided: 'neutral',
};

export function summarizeOrderShipments(shipments: ReadonlyArray<CustomerShipmentProgress>) {
  if (!shipments.length) return null;
  const sfTrackings = shipments
    .map((s) => s.tracking)
    .filter((t): t is CustomerTrackingSummary => Boolean(t));

  if (sfTrackings.length > 0) {
    const stage = aggregateOrderLogisticsStage(
      sfTrackings.map((t) => ({ displayStage: t.displayStage, isException: t.isException })),
    );
    if (stage) {
      return {
        label: stage === 'exception' ? '异常/待处理' : SF_STAGE_LABELS[stage],
        tone: STAGE_TONE[stage],
        packageCount: shipments.length,
        hasException: sfTrackings.some((t) => t.isException),
      };
    }
  }

  const hasParcelException = shipments.some(
    (s) => s.fulfillmentParcel?.status === 'exception' || s.fulfillmentParcel?.status === 'shortfall',
  );
  if (hasParcelException) {
    return { label: '物流异常', tone: 'error' as const, packageCount: shipments.length, hasException: true };
  }
  const allDelivered = shipments.every(
    (s) => Boolean(s.deliveredAt) || s.fulfillmentParcel?.status === 'delivered',
  );
  if (allDelivered) {
    return { label: '已签收', tone: 'success' as const, packageCount: shipments.length, hasException: false };
  }
  const anyTransit = shipments.some((s) => s.fulfillmentParcel?.status === 'in_transit');
  return {
    label: anyTransit ? '运输中' : '已发货',
    tone: 'info' as const,
    packageCount: shipments.length,
    hasException: false,
  };
}

export function OrderListLogisticsBadge({
  orderId,
  shipments,
}: {
  orderId: string;
  shipments: ReadonlyArray<CustomerShipmentProgress>;
}) {
  const summary = summarizeOrderShipments(shipments);
  if (!summary) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusDot label={summary.label} tone={summary.tone} />
      {summary.packageCount > 1 && (
        <span className={`tabular-nums text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
          共 {summary.packageCount} 个包裹
        </span>
      )}
      <Link
        href={`/account/orders/${encodeURIComponent(orderId)}#logistics`}
        onClick={(e) => e.stopPropagation()}
        className={`inline-flex min-h-[44px] items-center text-[length:var(--type-meta)] font-medium underline underline-offset-2 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
      >
        查看物流
      </Link>
    </div>
  );
}

export default function ShipmentProgress({ shipment }: { shipment: CustomerShipmentProgress }) {
  const sfStage = shipment.tracking?.displayStage;
  if (sfStage) {
    if (sfStage === 'exception') {
      return <span className="text-[var(--brand-color-error-text)]"> · 异常/待处理</span>;
    }
    if (sfStage === 'signed') {
      const when = shipment.tracking?.latestAcceptTime
        ? `（${new Date(shipment.tracking.latestAcceptTime).toLocaleString('zh-CN')}）`
        : '';
      return <span> · 已签收{when}</span>;
    }
    return <span> · {SF_STAGE_LABELS[sfStage]}</span>;
  }

  const status = shipment.fulfillmentParcel?.status;
  if (status === 'exception') return <span className="text-amber-800"> · 物流异常，正在核对</span>;
  if (status === 'shortfall') return <span className="text-amber-800"> · 已核实有短少或退回</span>;
  if (shipment.deliveredAt) return <span> · 已签收（{new Date(shipment.deliveredAt).toLocaleString('zh-CN')}）</span>;
  if (status === 'partially_received') return <span> · 部分签收</span>;
  if (status === 'in_transit') return <span> · 运输中</span>;
  return null;
}
