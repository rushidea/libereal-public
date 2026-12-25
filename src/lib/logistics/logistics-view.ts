import { prisma } from '@/lib/prisma';
import {
  getCarrierAdapter,
  listRegisteredAdapters,
  resolveCarrierTrackingMode,
} from './adapters';
import {
  buildManualQueryUrl,
  detectCarrierCode,
  getCarrierMetadata,
  normalizeCarrierCode,
} from './carrier-registry';
import { aggregateOrderLogisticsStage, computeStagnationCategory } from './status-dictionary';
import {
  serializeAdminTracking,
  serializeCustomerTracking,
  serializeTrackingNodes,
  syncTrackingRecords,
  tryAcquireCustomerRefreshCooldown,
} from './sync-service';
import type {
  AdminTrackingDiagnosticView,
  CarrierCode,
  CustomerLogisticsShipment,
  LogisticsDirection,
  LogisticsDisplayStage,
  LogisticsExceptionCategory,
  LogisticsExceptionListItem,
} from './types';

export type CustomerOrderLogisticsPayload = {
  orderId: string;
  trackingEnabled: boolean;
  degraded: boolean;
  cooledDown?: boolean;
  summary: {
    packageCount: number;
    sfPackageCount: number;
    trackedPackageCount: number;
    aggregateStage: LogisticsDisplayStage | null;
    hasException: boolean;
  };
  shipments: CustomerLogisticsShipment[];
};

function isAdapterReady(code: CarrierCode): boolean {
  const adapter = getCarrierAdapter(code);
  return Boolean(adapter && adapter.isEnabled() && adapter.hasCredentials());
}

function isShipmentTrackingEnabled(shipments: ReadonlyArray<CustomerLogisticsShipment>): boolean {
  const apiCodes = new Set(
    shipments
      .filter((s) => s.trackingMode === 'api' || s.tracking !== null)
      .map((s) => s.carrierCode),
  );
  if (apiCodes.size > 0) {
    return [...apiCodes].some((code) => {
      const adapter = getCarrierAdapter(code);
      return Boolean(adapter && adapter.isEnabled());
    });
  }
  return listRegisteredAdapters().some((adapter) => adapter.isEnabled());
}

async function loadCustomerShipments(orderId: string): Promise<CustomerLogisticsShipment[]> {
  const rows = await prisma.shipment.findMany({
    where: { orderId },
    orderBy: [{ shippedAt: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      method: true,
      status: true,
      carrier: true,
      trackingNumber: true,
      pickupPoint: true,
      contactName: true,
      contactPhone: true,
      shippedAt: true,
      deliveredAt: true,
      fulfillmentParcel: { select: { status: true } },
      items: {
        orderBy: { id: 'asc' },
        select: {
          orderItemId: true,
          quantity: true,
          orderItem: { select: { catalogNumber: true, name: true, metadata: true } },
        },
      },
      tracking: {
        include: {
          nodes: { orderBy: [{ acceptTime: 'desc' }, { id: 'desc' }] },
        },
      },
    },
  });

  return rows.map((row) => {
    const carrierCode = row.tracking
      ? normalizeCarrierCode(row.tracking.carrierCode)
      : detectCarrierCode(row.carrier, row.trackingNumber);
    const meta = getCarrierMetadata(carrierCode);
    const trackingMode = row.tracking ? 'api' : resolveCarrierTrackingMode(carrierCode);
    const trackingSummary = serializeCustomerTracking(row.tracking);
    const carrierLabel =
      carrierCode === 'OTHER' && row.carrier?.trim() ? row.carrier.trim() : meta.label;

    return {
      id: row.id,
      method: row.method,
      status: row.status,
      carrier: row.carrier,
      trackingNumber: row.trackingNumber,
      pickupPoint: row.pickupPoint,
      contactName: row.contactName,
      contactPhone: row.contactPhone,
      shippedAt: row.shippedAt ? row.shippedAt.toISOString() : null,
      deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
      fulfillmentParcelStatus: row.fulfillmentParcel?.status ?? null,
      isSfExpress: carrierCode === 'SF',
      carrierCode,
      carrierLabel,
      trackingMode,
      manualQueryUrl: buildManualQueryUrl(carrierCode, row.trackingNumber),
      items: row.items.map((item) => {
        let spec: string | null = null;
        if (item.orderItem.metadata) {
          try {
            const parsed = JSON.parse(item.orderItem.metadata) as Record<string, unknown>;
            if (typeof parsed.spec === 'string' && parsed.spec.trim()) spec = parsed.spec.trim();
          } catch {
            spec = null;
          }
        }
        return {
          orderItemId: item.orderItemId,
          catalogNumber: item.orderItem.catalogNumber ?? '',
          name: item.orderItem.name,
          spec,
          quantity: item.quantity,
        };
      }),
      tracking: trackingSummary && row.tracking
        ? {
            ...trackingSummary,
            nodes: serializeTrackingNodes(row.tracking.nodes),
          }
        : null,
    };
  });
}

function summarizeCustomerShipments(shipments: ReadonlyArray<CustomerLogisticsShipment>) {
  const trackedShipments = shipments.filter((s) => s.tracking !== null);
  const aggregateStage = aggregateOrderLogisticsStage(
    trackedShipments.map((s) => ({
      displayStage: s.tracking!.displayStage,
      isException: s.tracking!.isException,
    })),
  );
  return {
    packageCount: shipments.length,
    sfPackageCount: trackedShipments.filter((s) => s.carrierCode === 'SF').length,
    trackedPackageCount: trackedShipments.length,
    aggregateStage,
    hasException: trackedShipments.some((s) => s.tracking!.isException),
  };
}

export async function getCustomerOrderLogistics(
  orderId: string,
  options: { syncIfStale?: boolean } = {},
): Promise<CustomerOrderLogisticsPayload> {
  let shipments = await loadCustomerShipments(orderId);
  const trackingEnabled = isShipmentTrackingEnabled(shipments);
  let degraded = !trackingEnabled;

  if (options.syncIfStale) {
    const now = Date.now();
    const staleTargets = shipments
      .filter((s) => s.tracking && !s.tracking.isFinalStatus)
      .filter((s) => isAdapterReady(s.carrierCode))
      .filter((s) => !s.tracking!.lastSyncAt || now - new Date(s.tracking!.lastSyncAt).getTime() > 90 * 60 * 1000);

    if (staleTargets.length > 0) {
      const eligibleIds: string[] = [];
      for (const s of staleTargets) {
        if (await tryAcquireCustomerRefreshCooldown(s.tracking!.id)) {
          eligibleIds.push(s.tracking!.id);
        }
      }
      if (eligibleIds.length > 0) {
        const res = await syncTrackingRecords(eligibleIds);
        if (res.failed > 0 && res.updated === 0) {
          degraded = true;
        }
        shipments = await loadCustomerShipments(orderId);
      }
    }
  }

  return {
    orderId,
    trackingEnabled,
    degraded,
    summary: summarizeCustomerShipments(shipments),
    shipments,
  };
}

export async function refreshCustomerOrderLogistics(
  orderId: string,
  shipmentId?: string | null,
): Promise<CustomerOrderLogisticsPayload> {
  const initialShipments = await loadCustomerShipments(orderId);
  const trackingEnabled = isShipmentTrackingEnabled(initialShipments);

  const targets = initialShipments.filter((s) => {
    if (!s.tracking || s.tracking.isFinalStatus) return false;
    if (shipmentId && s.id !== shipmentId) return false;
    return true;
  });

  if (targets.length === 0) {
    return {
      orderId,
      trackingEnabled,
      degraded: !trackingEnabled,
      cooledDown: false,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const readyTargets = targets.filter((s) => isAdapterReady(s.carrierCode));
  if (readyTargets.length === 0) {
    return {
      orderId,
      trackingEnabled,
      degraded: true,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const allowedIds: string[] = [];
  for (const target of readyTargets) {
    if (await tryAcquireCustomerRefreshCooldown(target.tracking!.id)) {
      allowedIds.push(target.tracking!.id);
    }
  }

  if (allowedIds.length === 0) {
    return {
      orderId,
      trackingEnabled,
      degraded: false,
      cooledDown: true,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const syncRes = await syncTrackingRecords(allowedIds);
  const refreshed = await loadCustomerShipments(orderId);
  return {
    orderId,
    trackingEnabled,
    degraded: syncRes.skippedDisabled || (syncRes.failed > 0 && syncRes.updated === 0),
    cooledDown: false,
    summary: summarizeCustomerShipments(refreshed),
    shipments: refreshed,
  };
}

export async function listLogisticsExceptionTrackings(options: {
  category?: LogisticsExceptionCategory | null;
  direction?: LogisticsDirection | null;
  carrierCode?: CarrierCode | null;
  now?: Date;
} = {}): Promise<LogisticsExceptionListItem[]> {
  const now = options.now ?? new Date();
  const rows = await prisma.shipmentTracking.findMany({
    where: {
      isFinalStatus: false,
      ...(options.direction ? { direction: options.direction } : {}),
      ...(options.carrierCode ? { carrierCode: options.carrierCode } : {}),
    },
    orderBy: [{ isException: 'desc' }, { updatedAt: 'desc' }],
    take: 300,
  });

  const items: LogisticsExceptionListItem[] = [];
  for (const row of rows) {
    const category = computeStagnationCategory(row, now);
    if (!category) continue;
    if (options.category && category !== options.category) continue;
    const carrierCode = normalizeCarrierCode(row.carrierCode);
    const meta = getCarrierMetadata(carrierCode);
    items.push({
      id: row.id,
      orderId: row.orderId,
      shipmentId: row.shipmentId,
      fulfillmentParcelId: row.fulfillmentParcelId,
      direction: row.direction === 'inbound' ? 'inbound' : 'outbound',
      carrierCode,
      carrierLabel: meta.label,
      waybillNo: row.waybillNo,
      packageLabel: row.packageLabel,
      checkPhoneLast4: row.checkPhoneLast4,
      displayStage: row.displayStage as LogisticsDisplayStage,
      category,
      latestRemark: row.latestRemark,
      latestAcceptAddress: row.latestAcceptAddress,
      latestAcceptTime: row.latestAcceptTime ? row.latestAcceptTime.toISOString() : null,
      lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
      syncFailCount: row.syncFailCount,
      syncFailReason: row.syncFailReason,
      emptyReason: row.emptyReason,
      shippedAt: row.shippedAt ? row.shippedAt.toISOString() : null,
    });
  }

  return items;
}

export async function getLogisticsExceptionsPayload(options: {
  category?: LogisticsExceptionCategory | null;
  direction?: LogisticsDirection | null;
  carrierCode?: CarrierCode | null;
  now?: Date;
} = {}) {
  // Query base list for direction (all carriers & categories) so counts stay accurate
  const baseItems = await listLogisticsExceptionTrackings({
    direction: options.direction,
    now: options.now,
  });

  const carrierCounts: Record<string, number> = {};
  for (const item of baseItems) {
    carrierCounts[item.carrierCode] = (carrierCounts[item.carrierCode] ?? 0) + 1;
  }

  const carrierFiltered = options.carrierCode
    ? baseItems.filter((item) => item.carrierCode === options.carrierCode)
    : baseItems;

  const counts = {
    total: carrierFiltered.length,
    carrier_exception: carrierFiltered.filter((item) => item.category === 'carrier_exception').length,
    pickup_overdue_24h: carrierFiltered.filter((item) => item.category === 'pickup_overdue_24h').length,
    transit_stagnant_48h: carrierFiltered.filter((item) => item.category === 'transit_stagnant_48h').length,
    sync_failed: carrierFiltered.filter((item) => item.category === 'sync_failed').length,
  };

  const items = options.category
    ? carrierFiltered.filter((item) => item.category === options.category)
    : carrierFiltered;

  return { items, counts, carrierCounts };
}

export async function getAdminTrackingViewById(trackingId: string): Promise<AdminTrackingDiagnosticView | null> {
  const row = await prisma.shipmentTracking.findUnique({
    where: { id: trackingId },
    include: { nodes: { orderBy: [{ acceptTime: 'desc' }, { id: 'desc' }] } },
  });
  return serializeAdminTracking(row);
}
