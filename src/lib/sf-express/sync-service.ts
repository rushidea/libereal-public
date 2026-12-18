import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { prisma } from '@/lib/prisma';
import { querySfRoutes, type SfBatchQueryResult } from './client';
import {
  getSfConfig,
  hasSfCredentials,
  isSfExpressCarrier,
  normalizePhoneLast4,
  normalizeWaybillNo,
  SF_ADMIN_REFRESH_COOLDOWN_MS,
  SF_CUSTOMER_REFRESH_COOLDOWN_MS,
  SF_LOG_RETENTION_DAYS,
  type SfConfig,
} from './config';
import { resolveTrackingSummary } from './status-dictionary';
import type {
  AdminTrackingDiagnosticView,
  CustomerTrackingSummary,
  SfDirection,
  SfDisplayStage,
  SfEmptyReason,
  SfRawRouteNode,
  SfTrackingNodeView,
} from './types';

type DbClient = Prisma.TransactionClient | typeof prisma;

const POLL_INTERVAL_DELIVERING_MS = 20 * 60 * 1000;
const POLL_INTERVAL_EXCEPTION_MS = 30 * 60 * 1000;
const POLL_INTERVAL_DEFAULT_MS = 90 * 60 * 1000;
const BACKOFF_STEPS_MINUTES = [15, 30, 60, 180, 360];
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export function computeTrackingNodeHash(
  waybillNo: string,
  node: Pick<SfRawRouteNode, 'acceptTime' | 'opCode' | 'remark'>,
): string {
  const normalizedTime = new Date(node.acceptTime).toISOString();
  const payload = `${waybillNo}|${normalizedTime}|${node.opCode?.trim() ?? ''}|${node.remark.trim()}`;
  return createHash('sha256').update(payload).digest('hex');
}

export function computeNextSyncAt(options: {
  displayStage: SfDisplayStage;
  isFinalStatus: boolean;
  shippedAt: Date | null;
  syncFailCount: number;
  now?: Date;
}): Date | null {
  const now = options.now ?? new Date();
  if (options.isFinalStatus) return null;
  if (options.shippedAt && now.getTime() - options.shippedAt.getTime() > NINETY_DAYS_MS) {
    return null;
  }
  if (options.syncFailCount > 0) {
    const idx = Math.min(options.syncFailCount - 1, BACKOFF_STEPS_MINUTES.length - 1);
    return new Date(now.getTime() + BACKOFF_STEPS_MINUTES[idx]! * 60 * 1000);
  }
  if (options.displayStage === 'delivering') {
    return new Date(now.getTime() + POLL_INTERVAL_DELIVERING_MS);
  }
  if (options.displayStage === 'exception') {
    return new Date(now.getTime() + POLL_INTERVAL_EXCEPTION_MS);
  }
  return new Date(now.getTime() + POLL_INTERVAL_DEFAULT_MS);
}

export type EnsureTrackingInput = {
  orderId: string;
  shipmentId?: string | null;
  fulfillmentParcelId?: string | null;
  direction?: SfDirection;
  carrier?: string | null;
  trackingNumber?: string | null;
  checkPhoneLast4?: string | null;
  shipmentContactPhone?: string | null;
  packageLabel?: string | null;
  shippedAt?: Date | null;
};

export async function resolveDefaultPhoneLast4(
  db: DbClient,
  input: {
    orderId: string;
    direction: SfDirection;
    explicitPhoneLast4?: string | null;
    shipmentContactPhone?: string | null;
  },
  config = getSfConfig(),
): Promise<string | null> {
  const explicit = normalizePhoneLast4(input.explicitPhoneLast4);
  if (explicit) return explicit;

  if (input.direction === 'inbound') {
    return config.warehousePhoneLast4 ?? config.defaultSenderPhoneLast4;
  }

  const fromShipment = normalizePhoneLast4(input.shipmentContactPhone);
  if (fromShipment) return fromShipment;

  const addr = await db.orderAddressSnapshot.findUnique({
    where: { orderId: input.orderId },
    select: { phone: true },
  });
  const fromOrderAddress = normalizePhoneLast4(addr?.phone);
  if (fromOrderAddress) return fromOrderAddress;

  return config.defaultSenderPhoneLast4;
}

/**
 * Ensures a ShipmentTracking record exists for an SF Express shipment or fulfillment parcel.
 * If both shipmentId and fulfillmentParcelId are provided (e.g., customer-bound FulfillmentParcel),
 * links both to a single ShipmentTracking row without creating duplicates.
 */
export async function ensureShipmentTracking(
  db: DbClient,
  input: EnsureTrackingInput,
  config = getSfConfig(),
) {
  const waybillNo = normalizeWaybillNo(input.trackingNumber);
  if (!waybillNo || !isSfExpressCarrier(input.carrier, waybillNo)) {
    return null;
  }

  const direction: SfDirection = input.direction ?? (input.shipmentId ? 'outbound' : 'inbound');
  const packageLabel = input.packageLabel?.trim().slice(0, 40) || null;
  const checkPhoneLast4 = await resolveDefaultPhoneLast4(db, {
    orderId: input.orderId,
    direction,
    explicitPhoneLast4: input.checkPhoneLast4,
    shipmentContactPhone: input.shipmentContactPhone,
  }, config);

  const existingByShipment = input.shipmentId
    ? await db.shipmentTracking.findUnique({ where: { shipmentId: input.shipmentId } })
    : null;
  const existingByParcel = input.fulfillmentParcelId
    ? await db.shipmentTracking.findUnique({ where: { fulfillmentParcelId: input.fulfillmentParcelId } })
    : null;

  const existing = existingByShipment ?? existingByParcel;
  const now = new Date();

  if (existing) {
    const waybillChanged = existing.waybillNo !== waybillNo;
    return db.shipmentTracking.update({
      where: { id: existing.id },
      data: {
        shipmentId: input.shipmentId ?? existing.shipmentId,
        fulfillmentParcelId: input.fulfillmentParcelId ?? existing.fulfillmentParcelId,
        direction,
        waybillNo,
        checkPhoneLast4: checkPhoneLast4 ?? existing.checkPhoneLast4,
        packageLabel: packageLabel ?? existing.packageLabel,
        shippedAt: input.shippedAt ?? existing.shippedAt,
        ...(waybillChanged
          ? {
              displayStage: 'pending_pickup',
              isFinalStatus: false,
              isException: false,
              exceptionReasonCode: null,
              emptyReason: null,
              nextSyncAt: now,
            }
          : {}),
      },
    });
  }

  return db.shipmentTracking.create({
    data: {
      orderId: input.orderId,
      shipmentId: input.shipmentId ?? null,
      fulfillmentParcelId: input.fulfillmentParcelId ?? null,
      direction,
      carrierCode: 'SF',
      waybillNo,
      checkPhoneLast4,
      packageLabel,
      displayStage: 'pending_pickup',
      shippedAt: input.shippedAt ?? now,
      nextSyncAt: now,
    },
  });
}

/**
 * Shared idempotent route-node ingestion used by both Phase 1 pull sync
 * and future Phase 2 RoutePushService callbacks.
 */
export async function applySfRouteNodes(
  db: DbClient,
  trackingId: string,
  waybillNo: string,
  incomingNodes: ReadonlyArray<SfRawRouteNode>,
  options: {
    source: 'pull' | 'push';
    now?: Date;
    apiReportedPermissionIssue?: boolean;
  },
) {
  const now = options.now ?? new Date();
  const tracking = await db.shipmentTracking.findUniqueOrThrow({
    where: { id: trackingId },
    include: { nodes: { orderBy: [{ acceptTime: 'asc' }, { id: 'asc' }] } },
  });

  const existingHashes = new Set(tracking.nodes.map((n) => n.nodeHash));
  const toInsert: Prisma.ShipmentTrackingNodeCreateManyInput[] = [];

  for (const raw of incomingNodes) {
    const parsedDate = new Date(raw.acceptTime);
    if (Number.isNaN(parsedDate.getTime())) continue;
    const nodeHash = computeTrackingNodeHash(waybillNo, raw);
    if (existingHashes.has(nodeHash)) continue;
    existingHashes.add(nodeHash);
    toInsert.push({
      trackingId,
      waybillNo,
      acceptTime: parsedDate,
      acceptAddress: raw.acceptAddress?.trim() || null,
      opCode: raw.opCode?.trim() || null,
      remark: raw.remark.trim(),
      firstStatusCode: raw.firstStatusCode?.trim() || null,
      secondaryStatusCode: raw.secondaryStatusCode?.trim() || null,
      reasonCode: raw.reasonCode?.trim() || null,
      nodeHash,
      source: options.source,
    });
  }

  if (toInsert.length > 0) {
    await db.shipmentTrackingNode.createMany({ data: toInsert });
  }

  const allNodes = await db.shipmentTrackingNode.findMany({
    where: { trackingId },
    orderBy: [{ acceptTime: 'asc' }, { id: 'asc' }],
  });

  const summary = resolveTrackingSummary(
    allNodes.map((n) => ({
      acceptTime: n.acceptTime.toISOString(),
      acceptAddress: n.acceptAddress,
      opCode: n.opCode,
      remark: n.remark,
      firstStatusCode: n.firstStatusCode,
      secondaryStatusCode: n.secondaryStatusCode,
      reasonCode: n.reasonCode,
    })),
    {
      shippedAt: tracking.shippedAt ?? tracking.createdAt,
      now,
      hasPhoneLast4: Boolean(tracking.checkPhoneLast4),
      apiReportedPermissionIssue: options.apiReportedPermissionIssue,
    },
  );

  const nextSyncAt = computeNextSyncAt({
    displayStage: summary.displayStage,
    isFinalStatus: summary.isFinalStatus,
    shippedAt: tracking.shippedAt ?? tracking.createdAt,
    syncFailCount: 0,
    now,
  });

  return db.shipmentTracking.update({
    where: { id: trackingId },
    data: {
      displayStage: summary.displayStage,
      isFinalStatus: summary.isFinalStatus,
      isException: summary.isException,
      firstStatusCode: summary.firstStatusCode,
      secondaryStatusCode: summary.secondaryStatusCode,
      latestOpCode: summary.latestOpCode,
      latestRemark: summary.latestRemark,
      latestAcceptAddress: summary.latestAcceptAddress,
      latestAcceptTime: summary.latestAcceptTime,
      exceptionReasonCode: summary.exceptionReasonCode,
      emptyReason: summary.emptyReason,
      lastSyncAt: now,
      nextSyncAt,
      syncFailCount: 0,
      syncFailReason: null,
    },
    include: {
      nodes: { orderBy: [{ acceptTime: 'desc' }, { id: 'desc' }] },
    },
  });
}

export async function syncTrackingRecords(
  trackingIds: ReadonlyArray<string>,
  options: {
    config?: SfConfig;
    fetchImpl?: typeof fetch;
    now?: Date;
  } = {},
): Promise<{
  processed: number;
  updated: number;
  failed: number;
  skippedDisabled: boolean;
}> {
  const uniqueIds = [...new Set(trackingIds)].filter(Boolean);
  if (uniqueIds.length === 0) {
    return { processed: 0, updated: 0, failed: 0, skippedDisabled: false };
  }

  const config = options.config ?? getSfConfig();
  if (!config.enabled || !hasSfCredentials(config)) {
    return { processed: 0, updated: 0, failed: 0, skippedDisabled: true };
  }

  const now = options.now ?? new Date();
  const records = await prisma.shipmentTracking.findMany({
    where: { id: { in: uniqueIds }, carrierCode: 'SF' },
    select: {
      id: true,
      waybillNo: true,
      checkPhoneLast4: true,
      displayStage: true,
      isFinalStatus: true,
      shippedAt: true,
      createdAt: true,
      syncFailCount: true,
    },
  });

  if (records.length === 0) {
    return { processed: 0, updated: 0, failed: 0, skippedDisabled: false };
  }

  // IMPORTANT: Perform all external HTTP requests outside Prisma transactions
  // so SQLite write locks are never held during network I/O.
  let batchResult: SfBatchQueryResult;
  try {
    batchResult = await querySfRoutes(
      records.map((r) => ({ waybillNo: r.waybillNo, checkPhoneLast4: r.checkPhoneLast4 })),
      { config, fetchImpl: options.fetchImpl },
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : '顺丰请求失败';
    for (const rec of records) {
      const nextFail = rec.syncFailCount + 1;
      await prisma.shipmentTracking.update({
        where: { id: rec.id },
        data: {
          syncFailCount: nextFail,
          syncFailReason: reason.slice(0, 200),
          lastSyncAt: now,
          nextSyncAt: computeNextSyncAt({
            displayStage: rec.displayStage as SfDisplayStage,
            isFinalStatus: rec.isFinalStatus,
            shippedAt: rec.shippedAt ?? rec.createdAt,
            syncFailCount: nextFail,
            now,
          }),
        },
      });
    }
    return { processed: records.length, updated: 0, failed: records.length, skippedDisabled: false };
  }

  if (batchResult.errorMessage && batchResult.routesByWaybill.size === 0 && !batchResult.permissionIssue) {
    const failReason = `${batchResult.apiResultCode ?? ''} ${batchResult.errorCode ?? ''} ${batchResult.errorMessage}`.trim().slice(0, 200);
    for (const rec of records) {
      const nextFail = rec.syncFailCount + 1;
      await prisma.shipmentTracking.update({
        where: { id: rec.id },
        data: {
          syncFailCount: nextFail,
          syncFailReason: failReason,
          lastSyncAt: now,
          nextSyncAt: computeNextSyncAt({
            displayStage: rec.displayStage as SfDisplayStage,
            isFinalStatus: rec.isFinalStatus,
            shippedAt: rec.shippedAt ?? rec.createdAt,
            syncFailCount: nextFail,
            now,
          }),
        },
      });
    }
    return { processed: records.length, updated: 0, failed: records.length, skippedDisabled: false };
  }

  let updated = 0;
  let failed = 0;

  for (const rec of records) {
    try {
      const nodes = batchResult.routesByWaybill.get(rec.waybillNo) ?? [];
      const emptyDetail = batchResult.emptyReasonByWaybill.get(rec.waybillNo);
      const waybillPermissionIssue = batchResult.permissionIssue || Boolean(
        emptyDetail && /尾号|手机|权限|校验/.test(emptyDetail.reasonRemark.join(' ')),
      );
      await prisma.$transaction(async (tx) => {
        await applySfRouteNodes(tx, rec.id, rec.waybillNo, nodes, {
          source: 'pull',
          now,
          apiReportedPermissionIssue: waybillPermissionIssue,
        });
      });
      updated++;
    } catch (err) {
      failed++;
      const nextFail = rec.syncFailCount + 1;
      await prisma.shipmentTracking.update({
        where: { id: rec.id },
        data: {
          syncFailCount: nextFail,
          syncFailReason: (err instanceof Error ? err.message : '入库失败').slice(0, 200),
          lastSyncAt: now,
          nextSyncAt: computeNextSyncAt({
            displayStage: rec.displayStage as SfDisplayStage,
            isFinalStatus: rec.isFinalStatus,
            shippedAt: rec.shippedAt ?? rec.createdAt,
            syncFailCount: nextFail,
            now,
          }),
        },
      });
    }
  }

  return { processed: records.length, updated, failed, skippedDisabled: false };
}

export async function syncDueSfTrackings(
  limit = 100,
  options: { config?: SfConfig; fetchImpl?: typeof fetch; now?: Date } = {},
) {
  const config = options.config ?? getSfConfig();
  if (!config.enabled) {
    return { ok: true, skipped: 'disabled' as const, processed: 0, updated: 0, failed: 0, purgedLogs: 0 };
  }

  const now = options.now ?? new Date();
  const dueRows = await prisma.shipmentTracking.findMany({
    where: {
      carrierCode: 'SF',
      isFinalStatus: false,
      OR: [
        { nextSyncAt: { lte: now } },
        { AND: [{ nextSyncAt: null }, { lastSyncAt: null }] },
      ],
    },
    orderBy: [{ nextSyncAt: 'asc' }, { createdAt: 'asc' }],
    take: limit,
    select: { id: true },
  });

  const syncRes = await syncTrackingRecords(dueRows.map((r) => r.id), {
    config,
    fetchImpl: options.fetchImpl,
    now,
  });

  const cutoff = new Date(now.getTime() - SF_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const purged = await prisma.sfApiLog.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });

  return {
    ok: true,
    processed: syncRes.processed,
    updated: syncRes.updated,
    failed: syncRes.failed,
    purgedLogs: purged.count,
  };
}

export async function tryAcquireCustomerRefreshCooldown(trackingId: string): Promise<boolean> {
  const store = getEphemeralStore();
  const key = `sf:refresh:customer:${trackingId}`;
  const existing = await store.get(key);
  if (existing) return false;
  await store.set(key, String(Date.now()), SF_CUSTOMER_REFRESH_COOLDOWN_MS);
  return true;
}

export async function tryAcquireAdminRefreshCooldown(trackingId: string): Promise<boolean> {
  const store = getEphemeralStore();
  const key = `sf:refresh:admin:${trackingId}`;
  const existing = await store.get(key);
  if (existing) return false;
  await store.set(key, String(Date.now()), SF_ADMIN_REFRESH_COOLDOWN_MS);
  return true;
}

export function serializeCustomerTracking(
  row: {
    id: string;
    carrierCode: string;
    waybillNo: string;
    packageLabel: string | null;
    displayStage: string;
    isFinalStatus: boolean;
    isException: boolean;
    latestRemark: string | null;
    latestAcceptAddress: string | null;
    latestAcceptTime: Date | null;
    lastSyncAt: Date | null;
    emptyReason: string | null;
  } | null,
): CustomerTrackingSummary | null {
  if (!row) return null;
  return {
    id: row.id,
    carrierCode: row.carrierCode,
    waybillNo: row.waybillNo,
    packageLabel: row.packageLabel,
    displayStage: row.displayStage as SfDisplayStage,
    isFinalStatus: row.isFinalStatus,
    isException: row.isException,
    latestRemark: row.latestRemark,
    latestAcceptAddress: row.latestAcceptAddress,
    latestAcceptTime: row.latestAcceptTime ? row.latestAcceptTime.toISOString() : null,
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    emptyReason: (row.emptyReason as SfEmptyReason | null) ?? null,
  };
}

export function serializeTrackingNodes(
  nodes: ReadonlyArray<{
    id: string;
    waybillNo: string;
    acceptTime: Date;
    acceptAddress: string | null;
    opCode: string | null;
    remark: string;
    firstStatusCode: string | null;
    secondaryStatusCode: string | null;
    reasonCode: string | null;
    source: string;
  }>,
): SfTrackingNodeView[] {
  return nodes.map((n) => ({
    id: n.id,
    waybillNo: n.waybillNo,
    acceptTime: n.acceptTime.toISOString(),
    acceptAddress: n.acceptAddress,
    opCode: n.opCode,
    remark: n.remark,
    firstStatusCode: n.firstStatusCode,
    secondaryStatusCode: n.secondaryStatusCode,
    reasonCode: n.reasonCode,
    source: n.source,
  }));
}

export function serializeAdminTracking(
  row: {
    id: string;
    orderId: string;
    shipmentId: string | null;
    fulfillmentParcelId: string | null;
    direction: string;
    carrierCode: string;
    waybillNo: string;
    checkPhoneLast4: string | null;
    packageLabel: string | null;
    firstStatusCode: string | null;
    secondaryStatusCode: string | null;
    latestOpCode: string | null;
    latestRemark: string | null;
    latestAcceptAddress: string | null;
    latestAcceptTime: Date | null;
    displayStage: string;
    isFinalStatus: boolean;
    isException: boolean;
    exceptionReasonCode: string | null;
    emptyReason: string | null;
    lastSyncAt: Date | null;
    nextSyncAt: Date | null;
    syncFailCount: number;
    syncFailReason: string | null;
    shippedAt: Date | null;
    nodes?: ReadonlyArray<{
      id: string;
      waybillNo: string;
      acceptTime: Date;
      acceptAddress: string | null;
      opCode: string | null;
      remark: string;
      firstStatusCode: string | null;
      secondaryStatusCode: string | null;
      reasonCode: string | null;
      source: string;
    }>;
  } | null,
): AdminTrackingDiagnosticView | null {
  if (!row) return null;
  const base = serializeCustomerTracking(row)!;
  return {
    ...base,
    direction: row.direction === 'inbound' ? 'inbound' : 'outbound',
    orderId: row.orderId,
    shipmentId: row.shipmentId,
    fulfillmentParcelId: row.fulfillmentParcelId,
    checkPhoneLast4: row.checkPhoneLast4,
    firstStatusCode: row.firstStatusCode,
    secondaryStatusCode: row.secondaryStatusCode,
    latestOpCode: row.latestOpCode,
    exceptionReasonCode: row.exceptionReasonCode,
    nextSyncAt: row.nextSyncAt ? row.nextSyncAt.toISOString() : null,
    syncFailCount: row.syncFailCount,
    syncFailReason: row.syncFailReason,
    shippedAt: row.shippedAt ? row.shippedAt.toISOString() : null,
    nodes: serializeTrackingNodes(row.nodes ?? []),
  };
}
