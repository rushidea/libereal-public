import { prisma } from '@/lib/prisma';
import { getSfConfig, hasSfCredentials, isSfExpressCarrier } from './config';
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
  CustomerLogisticsShipment,
  SfDisplayStage,
  SfExceptionCategory,
} from './types';

export type CustomerOrderLogisticsPayload = {
  orderId: string;
  trackingEnabled: boolean;
  degraded: boolean;
  cooledDown?: boolean;
  summary: {
    packageCount: number;
    sfPackageCount: number;
    aggregateStage: SfDisplayStage | null;
    hasException: boolean;
  };
  shipments: CustomerLogisticsShipment[];
};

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
      tracking: {
        include: {
          nodes: { orderBy: [{ acceptTime: 'desc' }, { id: 'desc' }] },
        },
      },
    },
  });

  return rows.map((row) => {
    const isSf = isSfExpressCarrier(row.carrier, row.trackingNumber);
    const trackingSummary = serializeCustomerTracking(row.tracking);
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
      isSfExpress: isSf,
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
  const sfShipments = shipments.filter((s) => s.tracking !== null);
  const aggregateStage = aggregateOrderLogisticsStage(
    sfShipments.map((s) => ({
      displayStage: s.tracking!.displayStage,
      isException: s.tracking!.isException,
    })),
  );
  return {
    packageCount: shipments.length,
    sfPackageCount: sfShipments.length,
    aggregateStage,
    hasException: sfShipments.some((s) => s.tracking!.isException),
  };
}

export async function getCustomerOrderLogistics(
  orderId: string,
  options: { syncIfStale?: boolean } = {},
): Promise<CustomerOrderLogisticsPayload> {
  const config = getSfConfig();
  const configuredReady = config.enabled && hasSfCredentials(config);
  let shipments = await loadCustomerShipments(orderId);
  let degraded = !config.enabled;

  if (options.syncIfStale && configuredReady) {
    const now = Date.now();
    const staleTrackingIds = shipments
      .filter((s) => s.tracking && !s.tracking.isFinalStatus)
      .filter((s) => !s.tracking!.lastSyncAt || now - new Date(s.tracking!.lastSyncAt).getTime() > 90 * 60 * 1000)
      .map((s) => s.tracking!.id);

    if (staleTrackingIds.length > 0) {
      const eligibleIds: string[] = [];
      for (const id of staleTrackingIds) {
        if (await tryAcquireCustomerRefreshCooldown(id)) {
          eligibleIds.push(id);
        }
      }
      if (eligibleIds.length > 0) {
        const res = await syncTrackingRecords(eligibleIds, { config });
        if (res.failed > 0 && res.updated === 0) {
          degraded = true;
        }
        shipments = await loadCustomerShipments(orderId);
      }
    }
  }

  return {
    orderId,
    trackingEnabled: config.enabled,
    degraded,
    summary: summarizeCustomerShipments(shipments),
    shipments,
  };
}

export async function refreshCustomerOrderLogistics(
  orderId: string,
  shipmentId?: string | null,
): Promise<CustomerOrderLogisticsPayload> {
  const config = getSfConfig();
  const initialShipments = await loadCustomerShipments(orderId);

  if (!config.enabled || !hasSfCredentials(config)) {
    return {
      orderId,
      trackingEnabled: config.enabled,
      degraded: true,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const targets = initialShipments.filter((s) => {
    if (!s.tracking || s.tracking.isFinalStatus) return false;
    if (shipmentId && s.id !== shipmentId) return false;
    return true;
  });

  if (targets.length === 0) {
    return {
      orderId,
      trackingEnabled: config.enabled,
      degraded: false,
      cooledDown: false,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const allowedIds: string[] = [];
  for (const target of targets) {
    if (await tryAcquireCustomerRefreshCooldown(target.tracking!.id)) {
      allowedIds.push(target.tracking!.id);
    }
  }

  if (allowedIds.length === 0) {
    return {
      orderId,
      trackingEnabled: config.enabled,
      degraded: false,
      cooledDown: true,
      summary: summarizeCustomerShipments(initialShipments),
      shipments: initialShipments,
    };
  }

  const syncRes = await syncTrackingRecords(allowedIds, { config });
  const refreshed = await loadCustomerShipments(orderId);
  return {
    orderId,
    trackingEnabled: config.enabled,
    degraded: syncRes.failed > 0 && syncRes.updated === 0,
    cooledDown: false,
    summary: summarizeCustomerShipments(refreshed),
    shipments: refreshed,
  };
}

export type SfExceptionListItem = {
  id: string;
  orderId: string;
  shipmentId: string | null;
  fulfillmentParcelId: string | null;
  direction: 'outbound' | 'inbound';
  waybillNo: string;
  packageLabel: string | null;
  checkPhoneLast4: string | null;
  displayStage: SfDisplayStage;
  category: SfExceptionCategory;
  latestRemark: string | null;
  latestAcceptAddress: string | null;
  latestAcceptTime: string | null;
  lastSyncAt: string | null;
  syncFailCount: number;
  syncFailReason: string | null;
  emptyReason: string | null;
  shippedAt: string | null;
};

export async function listSfExceptionTrackings(options: {
  category?: SfExceptionCategory | null;
  direction?: 'outbound' | 'inbound' | null;
  now?: Date;
} = {}): Promise<SfExceptionListItem[]> {
  const now = options.now ?? new Date();
  const rows = await prisma.shipmentTracking.findMany({
    where: {
      carrierCode: 'SF',
      isFinalStatus: false,
      ...(options.direction ? { direction: options.direction } : {}),
    },
    orderBy: [{ isException: 'desc' }, { updatedAt: 'desc' }],
    take: 200,
  });

  const items: SfExceptionListItem[] = [];
  for (const row of rows) {
    const category = computeStagnationCategory(row, now);
    if (!category) continue;
    if (options.category && category !== options.category) continue;
    items.push({
      id: row.id,
      orderId: row.orderId,
      shipmentId: row.shipmentId,
      fulfillmentParcelId: row.fulfillmentParcelId,
      direction: row.direction === 'inbound' ? 'inbound' : 'outbound',
      waybillNo: row.waybillNo,
      packageLabel: row.packageLabel,
      checkPhoneLast4: row.checkPhoneLast4,
      displayStage: row.displayStage as SfDisplayStage,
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

export async function getAdminTrackingViewById(trackingId: string): Promise<AdminTrackingDiagnosticView | null> {
  const row = await prisma.shipmentTracking.findUnique({
    where: { id: trackingId },
    include: { nodes: { orderBy: [{ acceptTime: 'desc' }, { id: 'desc' }] } },
  });
  return serializeAdminTracking(row);
}
