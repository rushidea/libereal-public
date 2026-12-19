import { prisma } from '@/lib/prisma';
import { getCarrierAdapter, isApiTrackingSupported } from './adapters';
import { normalizeCarrierCode } from './carrier-registry';
import { getAdminTrackingViewById } from './logistics-view';
import {
  ensureShipmentTracking,
  syncTrackingRecords,
  tryAcquireAdminRefreshCooldown,
} from './sync-service';

export class AdminTrackingInputError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
    public readonly code: string = 'INVALID_TRACKING_INPUT',
  ) {
    super(message);
    this.name = 'AdminTrackingInputError';
  }
}

export function parseAdminTrackingPatchBody(raw: unknown): {
  hasCheckPhoneLast4: boolean;
  checkPhoneLast4: string | null;
  hasPackageLabel: boolean;
  packageLabel: string | null;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AdminTrackingInputError('请求参数无效');
  }
  const body = raw as Record<string, unknown>;
  const hasCheckPhoneLast4 = Object.hasOwn(body, 'checkPhoneLast4');
  const hasPackageLabel = Object.hasOwn(body, 'packageLabel');

  let checkPhoneLast4: string | null = null;
  if (hasCheckPhoneLast4) {
    if (body.checkPhoneLast4 !== null && body.checkPhoneLast4 !== undefined && body.checkPhoneLast4 !== '') {
      if (typeof body.checkPhoneLast4 !== 'string' || !/^\d{4}$/.test(body.checkPhoneLast4.trim())) {
        throw new AdminTrackingInputError('校验尾号须为 4 位数字', 400, 'INVALID_CHECK_PHONE_LAST4');
      }
      checkPhoneLast4 = body.checkPhoneLast4.trim();
    }
  }

  let packageLabel: string | null = null;
  if (hasPackageLabel) {
    if (typeof body.packageLabel === 'string' && body.packageLabel.trim()) {
      packageLabel = body.packageLabel.trim().slice(0, 40);
    }
  }

  return { hasCheckPhoneLast4, checkPhoneLast4, hasPackageLabel, packageLabel };
}

async function resolveShipmentTrackingTarget(orderId: string, shipmentId: string) {
  const shipment = await prisma.shipment.findFirst({
    where: { id: shipmentId, orderId },
    include: { fulfillmentParcel: { select: { id: true } }, tracking: true },
  });
  if (!shipment) {
    throw new AdminTrackingInputError('未找到该发货单', 404, 'SHIPMENT_NOT_FOUND');
  }
  if (!shipment.tracking && !isApiTrackingSupported(shipment.carrier, shipment.trackingNumber)) {
    throw new AdminTrackingInputError('该承运商暂未开通直连轨迹追踪', 400, 'CARRIER_TRACKING_UNSUPPORTED');
  }

  let tracking = shipment.tracking;
  if (!tracking) {
    tracking = await ensureShipmentTracking(prisma, {
      orderId,
      shipmentId: shipment.id,
      fulfillmentParcelId: shipment.fulfillmentParcel?.id ?? null,
      direction: 'outbound',
      carrier: shipment.carrier,
      trackingNumber: shipment.trackingNumber,
      shipmentContactPhone: shipment.contactPhone,
      shippedAt: shipment.shippedAt,
    });
  }
  if (!tracking) {
    throw new AdminTrackingInputError('运单号为空或承运商未开通直连，无法初始化追踪', 400, 'MISSING_WAYBILL');
  }
  return tracking;
}

async function resolveParcelTrackingTarget(parcelId: string) {
  const parcel = await prisma.fulfillmentParcel.findUnique({
    where: { id: parcelId },
    include: {
      shipment: { select: { id: true, contactPhone: true } },
      tracking: true,
    },
  });
  if (!parcel) {
    throw new AdminTrackingInputError('未找到该履约包裹', 404, 'PARCEL_NOT_FOUND');
  }
  if (!parcel.tracking && !isApiTrackingSupported(parcel.carrier, parcel.trackingNumber)) {
    throw new AdminTrackingInputError('该承运商暂未开通直连轨迹追踪', 400, 'CARRIER_TRACKING_UNSUPPORTED');
  }

  let tracking = parcel.tracking;
  if (!tracking) {
    tracking = await ensureShipmentTracking(prisma, {
      orderId: parcel.orderId,
      shipmentId: parcel.shipmentId,
      fulfillmentParcelId: parcel.id,
      direction: parcel.route === 'supplier_to_libereal' ? 'inbound' : 'outbound',
      carrier: parcel.carrier,
      trackingNumber: parcel.trackingNumber,
      shipmentContactPhone: parcel.shipment?.contactPhone ?? null,
      shippedAt: parcel.dispatchedAt,
    });
  }
  if (!tracking) {
    throw new AdminTrackingInputError('运单号为空或承运商未开通直连，无法初始化追踪', 400, 'MISSING_WAYBILL');
  }
  return tracking;
}

async function updateTargetTrackingMetadata(trackingId: string, patchRaw: unknown) {
  const patch = parseAdminTrackingPatchBody(patchRaw);
  if (patch.hasCheckPhoneLast4 || patch.hasPackageLabel) {
    const existing = await prisma.shipmentTracking.findUniqueOrThrow({ where: { id: trackingId } });
    await prisma.shipmentTracking.update({
      where: { id: trackingId },
      data: {
        ...(patch.hasCheckPhoneLast4 ? {
          checkPhoneLast4: patch.checkPhoneLast4,
          nextSyncAt: existing.isFinalStatus ? null : new Date(),
        } : {}),
        ...(patch.hasPackageLabel ? { packageLabel: patch.packageLabel } : {}),
      },
    });
  }
  return getAdminTrackingViewById(trackingId);
}

async function refreshTargetTracking(trackingId: string, carrierCodeRaw: string) {
  const carrierCode = normalizeCarrierCode(carrierCodeRaw);
  const adapter = getCarrierAdapter(carrierCode);
  if (!adapter || !adapter.isEnabled() || !adapter.hasCredentials()) {
    return {
      cooledDown: false,
      degraded: true,
      tracking: await getAdminTrackingViewById(trackingId),
    };
  }

  const allowed = await tryAcquireAdminRefreshCooldown(trackingId);
  if (!allowed) {
    return {
      cooledDown: true,
      degraded: false,
      tracking: await getAdminTrackingViewById(trackingId),
    };
  }

  const syncRes = await syncTrackingRecords([trackingId]);
  return {
    cooledDown: false,
    degraded: syncRes.skippedDisabled || (syncRes.failed > 0 && syncRes.updated === 0),
    tracking: await getAdminTrackingViewById(trackingId),
  };
}

export async function adminPatchShipmentTracking(orderId: string, shipmentId: string, body: unknown) {
  const tracking = await resolveShipmentTrackingTarget(orderId, shipmentId);
  return updateTargetTrackingMetadata(tracking.id, body);
}

export async function adminRefreshShipmentTracking(orderId: string, shipmentId: string) {
  const tracking = await resolveShipmentTrackingTarget(orderId, shipmentId);
  return refreshTargetTracking(tracking.id, tracking.carrierCode);
}

export async function adminPatchParcelTracking(parcelId: string, body: unknown) {
  const tracking = await resolveParcelTrackingTarget(parcelId);
  return updateTargetTrackingMetadata(tracking.id, body);
}

export async function adminRefreshParcelTracking(parcelId: string) {
  const tracking = await resolveParcelTrackingTarget(parcelId);
  return refreshTargetTracking(tracking.id, tracking.carrierCode);
}
