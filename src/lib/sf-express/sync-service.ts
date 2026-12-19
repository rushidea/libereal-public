import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import {
  applyCarrierRouteNodes,
  computeNextSyncAt,
  computeTrackingNodeHash as computeUnifiedNodeHash,
  ensureShipmentTracking as ensureUnifiedShipmentTracking,
  resolveDefaultPhoneLast4,
  serializeAdminTracking,
  serializeCustomerTracking,
  serializeTrackingNodes,
  syncDueTrackings,
  syncTrackingRecords as syncUnifiedTrackingRecords,
  tryAcquireAdminRefreshCooldown,
  tryAcquireCustomerRefreshCooldown,
  type EnsureTrackingInput,
} from '@/lib/logistics/sync-service';
import type { SfConfig } from './config';
import type { SfRawRouteNode } from './types';

type DbClient = Prisma.TransactionClient | typeof prisma;

export {
  computeNextSyncAt,
  resolveDefaultPhoneLast4,
  serializeAdminTracking,
  serializeCustomerTracking,
  serializeTrackingNodes,
  tryAcquireAdminRefreshCooldown,
  tryAcquireCustomerRefreshCooldown,
  type EnsureTrackingInput,
};

export function computeTrackingNodeHash(
  waybillNo: string,
  node: Pick<SfRawRouteNode, 'acceptTime' | 'opCode' | 'remark'>,
): string {
  return computeUnifiedNodeHash(waybillNo, node, 'SF');
}

export async function ensureShipmentTracking(
  db: DbClient,
  input: EnsureTrackingInput,
  config?: SfConfig,
) {
  return ensureUnifiedShipmentTracking(db, input, config ? { sfConfig: config } : undefined);
}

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
  return applyCarrierRouteNodes(db, trackingId, waybillNo, incomingNodes, options);
}

export async function syncTrackingRecords(
  trackingIds: ReadonlyArray<string>,
  options: {
    config?: SfConfig;
    fetchImpl?: typeof fetch;
    now?: Date;
  } = {},
) {
  return syncUnifiedTrackingRecords(trackingIds, {
    sfConfig: options.config,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });
}

export async function syncDueSfTrackings(
  limit = 100,
  options: { config?: SfConfig; fetchImpl?: typeof fetch; now?: Date } = {},
) {
  return syncDueTrackings(limit, {
    sfConfig: options.config,
    fetchImpl: options.fetchImpl,
    now: options.now,
  });
}
