import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { confirmedCustomerDelivery, syncCustomerParcelDelivery } from '@/lib/fulfillment-accounting';
import { dispatchHoldFacts } from '@/lib/fulfillment-holds';
import { parcelInclude, parcelKeys, parcelLineBalance, parcelProgress } from '@/lib/fulfillment-records';
import { prisma } from '@/lib/prisma';
import {
  getSfConfig,
  SF_ADMIN_REFRESH_COOLDOWN_MS,
  SF_CUSTOMER_REFRESH_COOLDOWN_MS,
  SF_LOG_RETENTION_DAYS,
  type SfConfig,
} from '@/lib/sf-express/config';
import { getCarrierAdapter, listRegisteredAdapters } from './adapters';
import { createSfCarrierAdapter } from './adapters/sf.adapter';
import {
  detectCarrierCode,
  normalizeCarrierCode,
  normalizePhoneLast4,
  normalizeWaybillNo,
} from './carrier-registry';
import { defaultClassifyRouteNode, resolveCarrierTrackingSummary } from './status-dictionary';
import type {
  AdapterBatchResult,
  AdminTrackingDiagnosticView,
  CarrierAdapter,
  CarrierCode,
  CustomerTrackingSummary,
  LogisticsDirection,
  LogisticsDisplayStage,
  LogisticsEmptyReason,
  TrackingNodeView,
  UnifiedRawRouteNode,
} from './types';

type DbClient = Prisma.TransactionClient | typeof prisma;

const POLL_INTERVAL_DELIVERING_MS = 20 * 60 * 1000;
const POLL_INTERVAL_EXCEPTION_MS = 30 * 60 * 1000;
const POLL_INTERVAL_DEFAULT_MS = 90 * 60 * 1000;
const BACKOFF_STEPS_MINUTES = [15, 30, 60, 180, 360];
const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export function computeTrackingNodeHash(
  waybillNo: string,
  node: Pick<UnifiedRawRouteNode, 'acceptTime' | 'opCode' | 'remark'>,
  carrierCode: CarrierCode | string = 'SF',
): string {
  const normalizedTime = new Date(node.acceptTime).toISOString();
  const base = `${waybillNo}|${normalizedTime}|${node.opCode?.trim() ?? ''}|${node.remark.trim()}`;
  // Preserve legacy SF hash format so existing SF route nodes remain idempotent.
  const payload = carrierCode === 'SF' ? base : `${carrierCode}|${base}`;
  return createHash('sha256').update(payload).digest('hex');
}

export function computeNextSyncAt(options: {
  displayStage: LogisticsDisplayStage;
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
  direction?: LogisticsDirection;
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
    direction: LogisticsDirection;
    carrierCode?: CarrierCode;
    explicitPhoneLast4?: string | null;
    shipmentContactPhone?: string | null;
  },
  sfConfig = getSfConfig(),
): Promise<string | null> {
  const explicit = normalizePhoneLast4(input.explicitPhoneLast4);
  if (explicit) return explicit;

  const envWarehouse = input.carrierCode === 'ZTO'
    ? normalizePhoneLast4(process.env.ZTO_WAREHOUSE_PHONE_LAST4) ?? sfConfig.warehousePhoneLast4
    : input.carrierCode === 'KYE'
      ? normalizePhoneLast4(process.env.KYE_WAREHOUSE_PHONE_LAST4) ?? sfConfig.warehousePhoneLast4
      : sfConfig.warehousePhoneLast4;
  const envDefaultSender = input.carrierCode === 'ZTO'
    ? normalizePhoneLast4(process.env.ZTO_DEFAULT_SENDER_PHONE_LAST4) ?? sfConfig.defaultSenderPhoneLast4
    : input.carrierCode === 'KYE'
      ? normalizePhoneLast4(process.env.KYE_DEFAULT_SENDER_PHONE_LAST4) ?? sfConfig.defaultSenderPhoneLast4
      : sfConfig.defaultSenderPhoneLast4;

  if (input.direction === 'inbound') {
    return envWarehouse ?? envDefaultSender;
  }

  const fromShipment = normalizePhoneLast4(input.shipmentContactPhone);
  if (fromShipment) return fromShipment;

  const addr = await db.orderAddressSnapshot.findUnique({
    where: { orderId: input.orderId },
    select: { phone: true },
  });
  const fromOrderAddress = normalizePhoneLast4(addr?.phone);
  if (fromOrderAddress) return fromOrderAddress;

  return envDefaultSender;
}

export type EnsureTrackingOptions = {
  sfConfig?: SfConfig;
  adapter?: CarrierAdapter;
};

/**
 * Ensures a ShipmentTracking record exists for any API-supported carrier shipment or parcel.
 */
export async function ensureShipmentTracking(
  db: DbClient,
  input: EnsureTrackingInput,
  options: EnsureTrackingOptions = {},
) {
  const waybillNo = normalizeWaybillNo(input.trackingNumber);
  if (!waybillNo) return null;

  const carrierCode = detectCarrierCode(input.carrier, waybillNo);
  const sfConfig = options.sfConfig ?? getSfConfig();
  const adapter =
    options.adapter ??
    (carrierCode === 'SF' && options.sfConfig
      ? createSfCarrierAdapter(options.sfConfig)
      : getCarrierAdapter(carrierCode));

  if (!adapter) {
    return null;
  }

  const direction: LogisticsDirection = input.direction ?? (input.shipmentId ? 'outbound' : 'inbound');
  const packageLabel = input.packageLabel?.trim().slice(0, 40) || null;
  const checkPhoneLast4 = adapter.requiresPhoneLast4
    ? await resolveDefaultPhoneLast4(
        db,
        {
          orderId: input.orderId,
          direction,
          carrierCode,
          explicitPhoneLast4: input.checkPhoneLast4,
          shipmentContactPhone: input.shipmentContactPhone,
        },
        sfConfig,
      )
    : normalizePhoneLast4(input.checkPhoneLast4);

  const existingByShipment = input.shipmentId
    ? await db.shipmentTracking.findUnique({ where: { shipmentId: input.shipmentId } })
    : null;
  const existingByParcel = input.fulfillmentParcelId
    ? await db.shipmentTracking.findUnique({ where: { fulfillmentParcelId: input.fulfillmentParcelId } })
    : null;

  const existing = existingByShipment ?? existingByParcel;
  const now = new Date();

  if (existing) {
    const waybillChanged = existing.waybillNo !== waybillNo || existing.carrierCode !== carrierCode;
    return db.shipmentTracking.update({
      where: { id: existing.id },
      data: {
        shipmentId: input.shipmentId ?? existing.shipmentId,
        fulfillmentParcelId: input.fulfillmentParcelId ?? existing.fulfillmentParcelId,
        direction,
        carrierCode,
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
      carrierCode,
      waybillNo,
      checkPhoneLast4,
      packageLabel,
      displayStage: 'pending_pickup',
      shippedAt: input.shippedAt ?? now,
      nextSyncAt: now,
    },
  });
}

const COLD_CHAIN_KEYWORD_RE = /-20℃|-20°C|-80℃|-80°C|干冰|蓝冰|冷链|2-8℃|2-8°C|低温/i;

function isSupersededParcelForDelivery(
  parcel: {
    status: string;
    lines: ReadonlyArray<{ quantity: number; resolutions: ReadonlyArray<{ quantity: number }> }>;
  } | null,
): boolean {
  if (!parcel) return false;
  if (parcel.status === 'cancelled') return true;
  if (parcel.lines.length === 0) return false;
  const netQty = parcel.lines.reduce(
    (sum, line) => sum + Math.max(0, line.quantity - line.resolutions.reduce((rSum, r) => rSum + r.quantity, 0)),
    0,
  );
  return netQty <= 0;
}

function isSupersededShipmentForDelivery(shipment: { status: string } | null): boolean {
  return shipment !== null && (shipment.status === 'cancelled' || shipment.status === 'voided');
}

async function claimEmailAndNotifyOnce(
  db: DbClient,
  params: {
    dedupeKey: string;
    emailPayload: {
      kind: 'quote';
      to: string;
      subject: string;
      headline: string;
      message: string;
      path: string;
      callout?: string;
    };
    notification: {
      email: string;
      title: string;
      content: string;
      linkUrl: string;
      metadata: Record<string, unknown>;
    };
  },
): Promise<void> {
  // Claim BackgroundTask.dedupeKey atomically FIRST so concurrent webhook/pull races
  // cannot create duplicate in-app Notification rows.
  const existingTask = await db.backgroundTask.findUnique({
    where: { dedupeKey: params.dedupeKey },
    select: { id: true },
  });
  if (existingTask) return;

  await db.backgroundTask.create({
    data: {
      type: 'email.send',
      payload: JSON.stringify(params.emailPayload),
      runAt: new Date(),
      priority: 5,
      maxAttempts: 3,
      dedupeKey: params.dedupeKey,
    },
  });

  const existingNotif = await db.notification.findFirst({
    where: {
      role: 'customer',
      type: 'shipping_notification',
      linkUrl: params.notification.linkUrl,
      metadata: { contains: params.dedupeKey },
    },
    select: { id: true },
  });
  if (!existingNotif) {
    await db.notification.create({
      data: {
        role: 'customer',
        email: params.notification.email,
        type: 'shipping_notification',
        title: params.notification.title,
        content: params.notification.content,
        linkUrl: params.notification.linkUrl,
        metadata: JSON.stringify({ ...params.notification.metadata, eventKey: params.dedupeKey }),
      },
    });
  }
}

async function notifyCustomerOnTrackingStageChange(
  db: DbClient,
  params: {
    trackingId: string;
    orderId: string;
    waybillNo: string;
    previousStage: string;
    nextStage: LogisticsDisplayStage;
  },
): Promise<void> {
  const { trackingId, orderId, waybillNo, previousStage, nextStage } = params;
  if (nextStage === 'delivering' && !['delivering', 'signed', 'delivered'].includes(previousStage)) {
    try {
      const order = await db.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          email: true,
          orderItems: { select: { name: true, metadata: true } },
        },
      });
      if (!order?.email) return;
      const isColdChain = order.orderItems.some((item) =>
        COLD_CHAIN_KEYWORD_RE.test([item.name, item.metadata].filter(Boolean).join(' ')),
      );
      const warning = isColdChain ? '低温/冷链试剂请当天当面签收，切勿放置门卫或快递柜。' : '';
      const normalizedWaybill = normalizeWaybillNo(waybillNo) ?? waybillNo;
      const message = `您的订单包裹（${normalizedWaybill}）今天正在派送中，请保持联系电话畅通。${warning}`;
      const deliveringKey = `customer-delivering:${trackingId}:${normalizedWaybill}`;
      await claimEmailAndNotifyOnce(db, {
        dedupeKey: deliveringKey,
        emailPayload: {
          kind: 'quote',
          to: order.email,
          subject: isColdChain ? 'LIBEREAL · 冷链包裹派送中提醒' : 'LIBEREAL · 包裹派送中提醒',
          headline: isColdChain ? '冷链包裹派送提醒' : '包裹派送提醒',
          message,
          path: `/account/orders/${orderId}`,
          ...(isColdChain ? { callout: warning } : {}),
        },
        notification: {
          email: order.email,
          title: isColdChain ? '冷链包裹派送中（请当面签收）' : '包裹派送中',
          content: message,
          linkUrl: `/account/orders/${orderId}`,
          metadata: { orderId, trackingId, waybillNo: normalizedWaybill, isColdChain },
        },
      });
    } catch {
      // Notification failure or concurrent dedupe race must not abort route node persistence.
    }
    return;
  }

  if (nextStage === 'signed' && !['signed', 'delivered'].includes(previousStage)) {
    try {
      const [order, outboundTrackings, untrackedShipments] = await Promise.all([
        db.order.findUnique({
          where: { id: orderId },
          select: {
            id: true,
            email: true,
            orderItems: { select: { id: true, quantity: true, shippedQty: true } },
          },
        }),
        db.shipmentTracking.findMany({
          where: { orderId, direction: 'outbound' },
          select: {
            id: true,
            displayStage: true,
            isFinalStatus: true,
            shipment: { select: { status: true } },
            fulfillmentParcel: {
              select: {
                status: true,
                lines: {
                  select: {
                    quantity: true,
                    resolutions: { select: { quantity: true } },
                  },
                },
              },
            },
          },
        }),
        db.shipment.findMany({
          where: { orderId, tracking: null },
          select: {
            id: true,
            status: true,
            fulfillmentParcel: {
              select: {
                status: true,
                lines: {
                  select: {
                    quantity: true,
                    resolutions: { select: { quantity: true } },
                  },
                },
              },
            },
          },
        }),
      ]);
      if (!order?.email || order.orderItems.length === 0) return;

      const activeOutboundTrackings = outboundTrackings.filter(
        (row) => !isSupersededParcelForDelivery(row.fulfillmentParcel) && !isSupersededShipmentForDelivery(row.shipment),
      );
      const activeUntrackedShipments = untrackedShipments.filter(
        (row) => !isSupersededParcelForDelivery(row.fulfillmentParcel) && !isSupersededShipmentForDelivery(row),
      );

      const allItemsShipped = order.orderItems.every((item) => item.shippedQty >= item.quantity);
      const allTrackingsSigned =
        activeOutboundTrackings.length > 0 &&
        activeOutboundTrackings.every((row) => row.displayStage === 'signed' && row.isFinalStatus);
      const allUntrackedDelivered = activeUntrackedShipments.every(
        (row) => row.status === 'delivered' || row.status === 'completed',
      );
      if (!allItemsShipped || !allTrackingsSigned || !allUntrackedDelivered) return;

      const allDeliveredKey = `customer-all-delivered:${orderId}`;
      const message = '您的订单全部包裹已签收，感谢您的信任与支持。如有任何问题，请随时联系客服。';
      await claimEmailAndNotifyOnce(db, {
        dedupeKey: allDeliveredKey,
        emailPayload: {
          kind: 'quote',
          to: order.email,
          subject: 'LIBEREAL · 订单已全部签收',
          headline: '订单已全部签收',
          message,
          path: `/account/orders/${orderId}`,
        },
        notification: {
          email: order.email,
          title: '订单已全部签收',
          content: message,
          linkUrl: `/account/orders/${orderId}`,
          metadata: { orderId, trackingId },
        },
      });
    } catch {
      // Notification failure or concurrent dedupe race must not abort route node persistence.
    }
  }
}

type SignedOutboundTrackingSignal = {
  id: string;
  orderId: string;
  shipmentId: string | null;
  fulfillmentParcelId: string | null;
  direction: string;
  carrierCode: string;
  waybillNo: string;
  displayStage: string;
  isFinalStatus: boolean;
  latestAcceptTime: Date | null;
  lastSyncAt?: Date | null;
  updatedAt?: Date;
};

function clampSignedAt(rawSignedAt: Date, minAt: Date, now: Date): Date {
  const hi = now.getTime();
  const lo = Math.min(minAt.getTime(), hi);
  return new Date(Math.min(Math.max(rawSignedAt.getTime(), lo), hi));
}

async function runSignedDeliveryReconciliationInTx(
  tx: Prisma.TransactionClient,
  tracking: SignedOutboundTrackingSignal,
  now: Date,
  signedNodeTime?: Date | null,
): Promise<boolean> {
  const rawSignedAt = signedNodeTime ?? tracking.latestAcceptTime ?? tracking.lastSyncAt ?? tracking.updatedAt ?? now;
  let parcelId = tracking.fulfillmentParcelId;
  if (!parcelId && tracking.shipmentId) {
    const linked = await tx.fulfillmentParcel.findFirst({
      where: { shipmentId: tracking.shipmentId },
      select: { id: true },
    });
    parcelId = linked?.id ?? null;
  }

  if (parcelId) {
    const parcel = await tx.fulfillmentParcel.findUnique({ where: { id: parcelId }, include: parcelInclude });
    if (!parcel || parcel.route === 'supplier_to_libereal' || ['cancelled', 'exception'].includes(parcel.status)) {
      return false;
    }
    if (dispatchHoldFacts(parcel.events).some(h => h.pending > 0)) {
      return false;
    }
    const shipment = parcel.shipmentId
      ? await tx.shipment.findUnique({
          where: { id: parcel.shipmentId },
          select: { id: true, status: true, shippedAt: true, deliveredAt: true },
        })
      : null;
    const minAt = shipment?.shippedAt && shipment.shippedAt > parcel.dispatchedAt ? shipment.shippedAt : parcel.dispatchedAt;
    const effectiveSignedAt = clampSignedAt(rawSignedAt, minAt, now);
    const pendingLines = parcel.lines
      .map(line => ({ line, pending: parcelLineBalance(line).pending }))
      .filter(entry => entry.pending > 0);
    let mutated = false;
    if (pendingLines.length > 0) {
      const keys = parcelKeys(
        'carrier_tracking_delivery',
        parcel.orderId,
        `tracking-signed:${tracking.id}`,
        { parcelId: parcel.id, trackingId: tracking.id },
        { parcelId: parcel.id, trackingId: tracking.id, waybillNo: tracking.waybillNo },
      );
      const existing = await tx.fulfillmentEvent.findFirst({
        where: { businessKey: keys.businessKey },
        select: { id: true },
      });
      if (!existing) {
        await tx.fulfillmentEvent.create({
          data: {
            ...keys,
            parcelId: parcel.id,
            kind: 'customer_delivery',
            source: 'carrier_tracking',
            status: 'applied',
            occurredAt: effectiveSignedAt,
            reference: `物流签收:${tracking.carrierCode}:${tracking.waybillNo}`,
            evidenceSha256: createHash('sha256')
              .update(`carrier-signed:${tracking.id}:${tracking.waybillNo}:${effectiveSignedAt.toISOString()}`)
              .digest('hex'),
            evidenceRow: 1,
            details: JSON.stringify({
              lines: pendingLines.map(({ line, pending }) => ({ parcelLineId: line.id, quantity: pending })),
              source: 'logistics_tracking',
              trackingId: tracking.id,
              carrierCode: tracking.carrierCode,
              waybillNo: tracking.waybillNo,
            }),
          },
        });
        for (const { line, pending } of pendingLines) {
          await tx.fulfillmentParcelLine.update({
            where: { id: line.id },
            data: { receivedQuantity: { increment: pending } },
          });
        }
        mutated = true;
      }
    }
    const reloaded = await tx.fulfillmentParcel.findUniqueOrThrow({ where: { id: parcel.id }, include: parcelInclude });
    const nextStatus = parcelProgress(reloaded);
    if (nextStatus !== reloaded.status) {
      await tx.fulfillmentParcel.update({ where: { id: parcel.id }, data: { status: nextStatus } });
      mutated = true;
    }
    await syncCustomerParcelDelivery(tx, reloaded, nextStatus);
    return mutated;
  }

  if (!tracking.shipmentId) return false;
  const shipment = await tx.shipment.findUnique({
    where: { id: tracking.shipmentId },
    select: { id: true, orderId: true, status: true, shippedAt: true, deliveredAt: true },
  });
  if (!shipment || !shipment.shippedAt) return false;

  let mutated = false;
  if (shipment.status === 'shipped' && !shipment.deliveredAt) {
    const effectiveDeliveredAt = clampSignedAt(rawSignedAt, shipment.shippedAt, now);
    const updatedShipment = await tx.shipment.updateMany({
      where: { id: shipment.id, status: 'shipped', deliveredAt: null },
      data: { status: 'delivered', deliveredAt: effectiveDeliveredAt },
    });
    if (updatedShipment.count > 0) mutated = true;
  }

  if (await confirmedCustomerDelivery(tx, shipment.orderId)) {
    const order = await tx.order.findUnique({ where: { id: shipment.orderId }, select: { status: true } });
    if (order?.status === 'shipped') {
      await tx.order.update({
        where: { id: shipment.orderId },
        data: {
          status: 'completed',
          statusHistory: {
            create: {
              fromStatus: 'shipped',
              toStatus: 'completed',
              reason: 'customer_delivery_confirmed',
            },
          },
          events: {
            create: {
              type: 'customer_delivery_confirmed',
              message: '物流签收已确认订单交付',
              metadata: JSON.stringify({
                shipmentId: shipment.id,
                trackingId: tracking.id,
                waybillNo: tracking.waybillNo,
              }),
            },
          },
        },
      });
      mutated = true;
    }
  }
  return mutated;
}

export async function reconcileSignedOutboundDelivery(
  db: DbClient,
  tracking: SignedOutboundTrackingSignal,
  now: Date,
  signedNodeTime?: Date | null,
): Promise<boolean> {
  if (tracking.direction !== 'outbound' || tracking.displayStage !== 'signed' || !tracking.isFinalStatus) {
    return false;
  }
  if ('$transaction' in db && typeof db.$transaction === 'function') {
    return db.$transaction(tx => runSignedDeliveryReconciliationInTx(tx, tracking, now, signedNodeTime));
  }
  return runSignedDeliveryReconciliationInTx(db, tracking, now, signedNodeTime);
}

export async function reconcileAlreadySignedOutboundShipments(
  db: DbClient,
  options: { orderId?: string; now?: Date; limit?: number } = {},
): Promise<{ checked: number; reconciled: number; failed: number }> {
  const now = options.now ?? new Date();
  const rows = await db.shipmentTracking.findMany({
    where: {
      direction: 'outbound',
      displayStage: 'signed',
      isFinalStatus: true,
      ...(options.orderId ? { orderId: options.orderId } : {}),
      OR: [
        { shipment: { status: 'shipped' } },
        { fulfillmentParcel: { status: { in: ['dispatched', 'in_transit', 'partially_received'] } } },
      ],
    },
    select: {
      id: true,
      orderId: true,
      shipmentId: true,
      fulfillmentParcelId: true,
      direction: true,
      carrierCode: true,
      waybillNo: true,
      displayStage: true,
      isFinalStatus: true,
      latestAcceptTime: true,
      lastSyncAt: true,
      updatedAt: true,
    },
    orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    take: options.limit ?? 100,
  });

  let reconciled = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const changed = await reconcileSignedOutboundDelivery(db, row, now);
      if (changed) reconciled += 1;
    } catch {
      failed += 1;
    }
  }
  return { checked: rows.length, reconciled, failed };
}

/**
 * Shared idempotent route-node ingestion used by pull sync and push webhooks.
 */
export async function applyCarrierRouteNodes(
  db: DbClient,
  trackingId: string,
  waybillNo: string,
  incomingNodes: ReadonlyArray<UnifiedRawRouteNode>,
  options: {
    source: 'pull' | 'push';
    now?: Date;
    apiReportedPermissionIssue?: boolean;
    adapter?: CarrierAdapter | null;
  },
) {
  const now = options.now ?? new Date();
  const tracking = await db.shipmentTracking.findUniqueOrThrow({
    where: { id: trackingId },
    include: { nodes: { orderBy: [{ acceptTime: 'asc' }, { id: 'asc' }] } },
  });
  const previousStage = tracking.displayStage;
  const direction = tracking.direction;

  const carrierCode = normalizeCarrierCode(tracking.carrierCode);
  const adapter = options.adapter ?? getCarrierAdapter(carrierCode);
  const existingHashes = new Set(tracking.nodes.map((n) => n.nodeHash));
  const toInsert: Prisma.ShipmentTrackingNodeCreateManyInput[] = [];

  for (const raw of incomingNodes) {
    const parsedDate = new Date(raw.acceptTime);
    if (Number.isNaN(parsedDate.getTime())) continue;
    const nodeHash = computeTrackingNodeHash(waybillNo, raw, carrierCode);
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

  const summary = resolveCarrierTrackingSummary(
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
      requiresPhoneLast4: adapter?.requiresPhoneLast4 ?? (carrierCode === 'SF'),
      apiReportedPermissionIssue: options.apiReportedPermissionIssue,
      classifyNode: adapter?.classifyNode.bind(adapter),
      carrierCode,
    },
  );

  const nextSyncAt = computeNextSyncAt({
    displayStage: summary.displayStage,
    isFinalStatus: summary.isFinalStatus,
    shippedAt: tracking.shippedAt ?? tracking.createdAt,
    syncFailCount: 0,
    now,
  });

  const updated = await db.shipmentTracking.update({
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

  if (direction === 'outbound' && summary.displayStage === 'signed' && summary.isFinalStatus) {
    const classify = adapter?.classifyNode.bind(adapter) ?? ((node: Parameters<typeof defaultClassifyRouteNode>[0]) => defaultClassifyRouteNode(node));
    let signedNodeTime: Date | null = null;
    for (let i = allNodes.length - 1; i >= 0; i -= 1) {
      const n = allNodes[i]!;
      const classified = classify({
        opCode: n.opCode,
        remark: n.remark,
        firstStatusCode: n.firstStatusCode,
        secondaryStatusCode: n.secondaryStatusCode,
        reasonCode: n.reasonCode,
      });
      if (classified.stage === 'signed' && classified.isFinalStatus) {
        signedNodeTime = n.acceptTime;
        break;
      }
    }
    try {
      await reconcileSignedOutboundDelivery(
        db,
        updated,
        now,
        signedNodeTime ?? summary.latestAcceptTime,
      );
    } catch {
      // Delivery reconciliation failure must not abort route node persistence.
    }
  }

  if (direction === 'outbound') {
    await notifyCustomerOnTrackingStageChange(db, {
      trackingId,
      orderId: tracking.orderId,
      waybillNo: updated.waybillNo,
      previousStage,
      nextStage: summary.displayStage,
    });
  }

  return updated;
}

type SyncTrackingRow = {
  id: string;
  carrierCode: string;
  waybillNo: string;
  checkPhoneLast4: string | null;
  displayStage: string;
  isFinalStatus: boolean;
  shippedAt: Date | null;
  createdAt: Date;
  syncFailCount: number;
};

async function recordTrackingSyncFailures(
  records: ReadonlyArray<SyncTrackingRow>,
  reason: string,
  now: Date,
): Promise<void> {
  const safeReason = reason.slice(0, 200);
  for (const rec of records) {
    const nextFail = rec.syncFailCount + 1;
    await prisma.shipmentTracking.update({
      where: { id: rec.id },
      data: {
        syncFailCount: nextFail,
        syncFailReason: safeReason,
        lastSyncAt: now,
        nextSyncAt: computeNextSyncAt({
          displayStage: rec.displayStage as LogisticsDisplayStage,
          isFinalStatus: rec.isFinalStatus,
          shippedAt: rec.shippedAt ?? rec.createdAt,
          syncFailCount: nextFail,
          now,
        }),
      },
    });
  }
}

async function syncCarrierChunk(
  records: ReadonlyArray<SyncTrackingRow>,
  adapter: CarrierAdapter,
  now: Date,
  fetchImpl?: typeof fetch,
): Promise<{ processed: number; updated: number; failed: number }> {
  // IMPORTANT: Perform all external HTTP requests outside Prisma transactions
  // so SQLite write locks are never held during network I/O.
  let batchResult: AdapterBatchResult;
  try {
    batchResult = await adapter.queryRoutes(
      records.map((r) => ({ waybillNo: r.waybillNo, checkPhoneLast4: r.checkPhoneLast4 })),
      { fetchImpl },
    );
  } catch (err) {
    const reason = err instanceof Error ? err.message : `${adapter.code} 请求失败`;
    await recordTrackingSyncFailures(records, reason, now);
    return { processed: records.length, updated: 0, failed: records.length };
  }

  if (batchResult.errorMessage && batchResult.routesByWaybill.size === 0 && !batchResult.permissionIssue) {
    const failReason = `${batchResult.apiResultCode ?? ''} ${batchResult.errorCode ?? ''} ${batchResult.errorMessage}`.trim();
    await recordTrackingSyncFailures(records, failReason, now);
    return { processed: records.length, updated: 0, failed: records.length };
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
        await applyCarrierRouteNodes(tx, rec.id, rec.waybillNo, nodes, {
          source: 'pull',
          now,
          apiReportedPermissionIssue: waybillPermissionIssue,
          adapter,
        });
      });
      updated++;
    } catch (err) {
      failed++;
      await recordTrackingSyncFailures(
        [rec],
        err instanceof Error ? err.message : '入库失败',
        now,
      );
    }
  }

  return { processed: records.length, updated, failed };
}

export type SyncTrackingOptions = {
  sfConfig?: SfConfig;
  adapters?: ReadonlyMap<CarrierCode, CarrierAdapter>;
  fetchImpl?: typeof fetch;
  now?: Date;
};

function resolveAdapterForCarrier(
  code: CarrierCode,
  options: SyncTrackingOptions,
): CarrierAdapter | null {
  const override = options.adapters?.get(code);
  if (override) return override;
  if (code === 'SF' && options.sfConfig) {
    return createSfCarrierAdapter(options.sfConfig);
  }
  return getCarrierAdapter(code);
}

export async function syncTrackingRecords(
  trackingIds: ReadonlyArray<string>,
  options: SyncTrackingOptions = {},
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

  const now = options.now ?? new Date();
  const records = await prisma.shipmentTracking.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      carrierCode: true,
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

  const groups = new Map<CarrierCode, SyncTrackingRow[]>();
  for (const record of records) {
    const code = normalizeCarrierCode(record.carrierCode);
    const list = groups.get(code) ?? [];
    list.push(record);
    groups.set(code, list);
  }

  let processed = 0;
  let updated = 0;
  let failed = 0;
  let anySkippedDisabled = false;

  for (const [carrierCode, groupRecords] of groups.entries()) {
    const adapter = resolveAdapterForCarrier(carrierCode, options);
    if (!adapter || !adapter.isEnabled() || !adapter.hasCredentials()) {
      anySkippedDisabled = true;
      continue;
    }

    const batchSize = Math.max(1, adapter.maxBatchSize);
    for (let i = 0; i < groupRecords.length; i += batchSize) {
      const chunk = groupRecords.slice(i, i + batchSize);
      const chunkRes = await syncCarrierChunk(chunk, adapter, now, options.fetchImpl);
      processed += chunkRes.processed;
      updated += chunkRes.updated;
      failed += chunkRes.failed;
    }
  }

  await reconcileAlreadySignedOutboundShipments(prisma, { now });

  return {
    processed,
    updated,
    failed,
    skippedDisabled: anySkippedDisabled && processed === 0,
  };
}

function getEnabledCarrierCodes(options: SyncTrackingOptions): CarrierCode[] {
  const candidates = new Map<CarrierCode, CarrierAdapter>();
  for (const adapter of listRegisteredAdapters()) {
    candidates.set(adapter.code, adapter);
  }
  if (options.sfConfig) {
    candidates.set('SF', createSfCarrierAdapter(options.sfConfig));
  }
  if (options.adapters) {
    for (const [code, adapter] of options.adapters.entries()) {
      candidates.set(code, adapter);
    }
  }

  const enabled: CarrierCode[] = [];
  for (const [code, adapter] of candidates.entries()) {
    if (adapter.isEnabled() && adapter.hasCredentials()) {
      enabled.push(code);
    }
  }
  return enabled;
}

export async function syncDueTrackings(
  limit = 100,
  options: SyncTrackingOptions = {},
) {
  const enabledCodes = getEnabledCarrierCodes(options);
  if (enabledCodes.length === 0) {
    return { ok: true, skipped: 'disabled' as const, processed: 0, updated: 0, failed: 0, purgedLogs: 0 };
  }

  const now = options.now ?? new Date();
  const dueRows = await prisma.shipmentTracking.findMany({
    where: {
      carrierCode: { in: enabledCodes },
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

  const syncRes = await syncTrackingRecords(
    dueRows.map((r) => r.id),
    { ...options, now },
  );

  await reconcileAlreadySignedOutboundShipments(prisma, { now });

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
  const key = `logistics:refresh:customer:${trackingId}`;
  const existing = await store.get(key);
  if (existing) return false;
  await store.set(key, String(Date.now()), SF_CUSTOMER_REFRESH_COOLDOWN_MS);
  return true;
}

export async function tryAcquireAdminRefreshCooldown(trackingId: string): Promise<boolean> {
  const store = getEphemeralStore();
  const key = `logistics:refresh:admin:${trackingId}`;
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
    displayStage: row.displayStage as LogisticsDisplayStage,
    isFinalStatus: row.isFinalStatus,
    isException: row.isException,
    latestRemark: row.latestRemark,
    latestAcceptAddress: row.latestAcceptAddress,
    latestAcceptTime: row.latestAcceptTime ? row.latestAcceptTime.toISOString() : null,
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    emptyReason: (row.emptyReason as LogisticsEmptyReason | null) ?? null,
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
): TrackingNodeView[] {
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
