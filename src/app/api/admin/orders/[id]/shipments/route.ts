import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { authorizeAdminOrderMutation, consumeAdminOrderStepUp, extractStepUpToken } from '@/lib/admin-order-step-up';
import { ensureLocalStockShipment } from '@/lib/fulfillment-legacy';
import { requireAdmin } from '@/lib/session';
import { assertShipmentTransition, fulfillmentStatus, validateShipmentItems } from '@/lib/order-domain';
import { shipOrderInventory, type ShippingChoice } from '@/lib/inventory';
import { isApiTrackingSupported } from '@/lib/logistics/adapters';
import { normalizePhoneLast4 } from '@/lib/logistics/carrier-registry';
import { ensureShipmentTracking } from '@/lib/logistics/sync-service';

const METHODS = ['logistics', 'self_pickup', 'dedicated_delivery'];
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

type ShipmentRequestBody = {
  method?: unknown;
  carrier?: unknown;
  trackingNumber?: unknown;
  pickupPoint?: unknown;
  contactName?: unknown;
  contactPhone?: unknown;
  note?: unknown;
  checkPhoneLast4?: unknown;
  packageLabel?: unknown;
  items?: unknown;
  idempotencyKey?: unknown;
  stepUpToken?: unknown;
};

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function requestFingerprint(body: ShipmentRequestBody): string {
  const items = Array.isArray(body.items) ? body.items.map((item) => {
    const line = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    const allocations = Array.isArray(line.batchAllocations)
      ? line.batchAllocations.map((allocation) => {
        const part = allocation && typeof allocation === 'object' ? allocation as Record<string, unknown> : {};
        return { batchId: textOrNull(part.batchId), quantity: part.quantity };
      }).sort((a, b) => `${a.batchId}:${a.quantity}`.localeCompare(`${b.batchId}:${b.quantity}`))
      : undefined;
    return {
      orderItemId: textOrNull(line.orderItemId),
      quantity: line.quantity,
      batchId: textOrNull(line.batchId),
      batchAllocations: allocations,
    };
  }).sort((a, b) => (a.orderItemId || '').localeCompare(b.orderItemId || '')) : [];
  const normalized = JSON.stringify({
    method: textOrNull(body.method),
    carrier: textOrNull(body.carrier),
    trackingNumber: textOrNull(body.trackingNumber),
    pickupPoint: textOrNull(body.pickupPoint),
    contactName: textOrNull(body.contactName),
    contactPhone: textOrNull(body.contactPhone),
    note: textOrNull(body.note),
    ...(textOrNull(body.checkPhoneLast4) ? { checkPhoneLast4: textOrNull(body.checkPhoneLast4) } : {}),
    ...(textOrNull(body.packageLabel) ? { packageLabel: textOrNull(body.packageLabel) } : {}),
    items,
  });
  return createHash('sha256').update(normalized).digest('hex');
}

function idempotencyKey(req: NextRequest, body: ShipmentRequestBody): string | null {
  return typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
    ? body.idempotencyKey.trim()
    : req.headers.get('Idempotency-Key')?.trim() || req.headers.get('idempotencyKey')?.trim() || null;
}

function isUniqueConflict(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && (error as { code?: unknown }).code === 'P2002');
}

async function replayCommittedShipment(orderId: string, key: string, fingerprint: string): Promise<NextResponse | null> {
  const existing = await prisma.shipment.findUnique({
    where: { orderId_idempotencyKey: { orderId, idempotencyKey: key } },
    include: { items: true, order: { select: { status: true } } },
  });
  if (!existing) return null;
  if (existing.idempotencyFingerprint !== fingerprint) {
    return NextResponse.json({ error: 'IDEMPOTENCY_KEY_CONFLICT', code: 'IDEMPOTENCY_KEY_CONFLICT' }, { status: 409 });
  }
  const { order, ...shipment } = existing;
  Reflect.deleteProperty(shipment, 'idempotencyKey');
  Reflect.deleteProperty(shipment, 'idempotencyFingerprint');
  return NextResponse.json({ shipment, orderStatus: order.status, replayed: true }, { status: 201 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let body: ShipmentRequestBody;
  let key: string | null = null;
  let fingerprint = '';
  try {
    const baseAdmin = await requireAdmin('orders.write', { skipStepUp: true });
    if (baseAdmin instanceof NextResponse) return baseAdmin;
    const { id } = await params;
    const parsed = await req.json().catch(() => null);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: '请求参数无效', code: 'INVALID_REQUEST' }, { status: 400 });
    }
    body = parsed as ShipmentRequestBody;
    const stepUpToken = extractStepUpToken(body) || req.headers.get('x-step-up-token')?.trim() || undefined;
    const admin = await authorizeAdminOrderMutation('orders.write', stepUpToken);
    if (admin instanceof NextResponse) return admin;
    key = idempotencyKey(req, body);
    if (key && !IDEMPOTENCY_KEY_PATTERN.test(key)) {
      return NextResponse.json({ error: '幂等键无效', code: 'INVALID_IDEMPOTENCY_KEY' }, { status: 400 });
    }
    if (key) {
      fingerprint = requestFingerprint(body);
      const replay = await replayCommittedShipment(id, key, fingerprint);
      if (replay) return replay;
    }

    if (typeof body.method !== 'string' || !METHODS.includes(body.method)) return NextResponse.json({ error: 'INVALID_SHIPMENT_METHOD' }, { status: 400 });
    const method = body.method;
    if (method === 'logistics' && (!textOrNull(body.carrier) || !textOrNull(body.trackingNumber))) {
      return NextResponse.json({ error: '物流公司和运单号不能为空' }, { status: 400 });
    }
    if (method === 'self_pickup' && !textOrNull(body.pickupPoint)) {
      return NextResponse.json({ error: '自提点不能为空' }, { status: 400 });
    }
    const rawCheckPhoneLast4 = textOrNull(body.checkPhoneLast4);
    if (rawCheckPhoneLast4 && !/^\d{4}$/.test(rawCheckPhoneLast4)) {
      return NextResponse.json({ error: '校验尾号须为 4 位数字', code: 'INVALID_CHECK_PHONE_LAST4' }, { status: 400 });
    }
    const rawPackageLabel = textOrNull(body.packageLabel)?.slice(0, 40) ?? null;

    const stepUpFailure = await consumeAdminOrderStepUp(admin, stepUpToken);
    if (stepUpFailure) return stepUpFailure;

    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: { orderItems: { orderBy: { position: 'asc' } } },
      });
      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (!['confirmed', 'partially_shipped'].includes(order.status)) throw new Error('ORDER_NOT_SHIPPABLE');

      const lines: (ShippingChoice & { orderItemId: string; quantity: number })[] = Array.isArray(body.items) ? body.items : [];
      if (lines.some(line => !line || typeof line.orderItemId !== 'string')) throw new Error('INVALID_BATCH_ALLOCATIONS');
      const shipmentItems = validateShipmentItems(order.orderItems, lines);
      await ensureLocalStockShipment(tx, id, shipmentItems);
      const nextItems = order.orderItems.map((item) => ({
        ...item,
        shippedQty: item.shippedQty + (shipmentItems.find((line) => line.orderItemId === item.id)?.quantity || 0),
      }));
      const nextStatus = fulfillmentStatus(nextItems);
      assertShipmentTransition(order.status, nextStatus);
      const shippedAt = new Date();

      const tracedItems = [];
      for (const item of shipmentItems) {
        const choices = lines.filter(line => line.orderItemId === item.orderItemId);
        if (choices.length > 1 && choices.some(line => line.batchId !== undefined || line.batchAllocations !== undefined)) {
          throw new Error('INVALID_BATCH_ALLOCATIONS');
        }
        const allocations = await shipOrderInventory(tx, id, item.orderItemId, item.quantity, admin.id, choices[0]);
        tracedItems.push({ ...item, batchId: allocations[0]?.batchId ?? null, batchNumber: allocations[0]?.batchNumber ?? null,
          batchAllocations: JSON.stringify(allocations) });
      }
      const shipment = await tx.shipment.create({ omit: { idempotencyKey: true, idempotencyFingerprint: true }, include: { items: true }, data: {
        orderId: id,
        method,
        status: 'shipped',
        carrier: textOrNull(body.carrier),
        trackingNumber: textOrNull(body.trackingNumber),
        pickupPoint: textOrNull(body.pickupPoint),
        contactName: textOrNull(body.contactName),
        contactPhone: textOrNull(body.contactPhone),
        note: textOrNull(body.note),
        shippedAt,
        createdBy: admin.id,
        idempotencyKey: key,
        idempotencyFingerprint: key ? fingerprint : null,
        items: { create: tracedItems },
      } });

      if (isApiTrackingSupported(shipment.carrier, shipment.trackingNumber)) {
        await ensureShipmentTracking(tx, {
          orderId: id,
          shipmentId: shipment.id,
          direction: 'outbound',
          carrier: shipment.carrier,
          trackingNumber: shipment.trackingNumber,
          checkPhoneLast4: normalizePhoneLast4(rawCheckPhoneLast4),
          shipmentContactPhone: shipment.contactPhone,
          packageLabel: rawPackageLabel,
          shippedAt,
        });
      }

      for (const item of shipmentItems) {
        await tx.orderItem.update({
          where: { id: item.orderItemId },
          data: { shippedQty: { increment: item.quantity }, status: nextItems.find((row) => row.id === item.orderItemId)?.shippedQty === order.orderItems.find((row) => row.id === item.orderItemId)?.quantity ? 'shipped' : 'partially_shipped' },
        });
      }
      await tx.order.update({ where: { id }, data: {
        status: nextStatus,
        ...(nextStatus !== order.status ? { statusHistory: { create: {
          fromStatus: order.status,
          toStatus: nextStatus,
          actorId: admin.id,
          actorEmail: admin.email,
          reason: 'shipment_created',
        } } } : {}),
        events: { create: {
          type: 'shipment_created',
          actorId: admin.id,
          actorEmail: admin.email,
          message: `发货单 ${shipment.id} 已创建`,
          metadata: JSON.stringify({ shipmentId: shipment.id, method: body.method, items: tracedItems }),
        } },
      } });
      return { shipment, orderEmail: order.email, status: nextStatus };
    });

    const shippingText = result.shipment.trackingNumber
      ? `订单 ${id} 已发货，${result.shipment.carrier || '物流'}，运单号：${result.shipment.trackingNumber}`
      : `订单 ${id} 已安排发货`;
    try {
      await prisma.notification.create({ data: {
        email: result.orderEmail,
        role: 'customer',
        type: 'shipping_notification',
        title: '发货通知',
        content: shippingText,
        linkUrl: `/account/orders/${id}`,
        metadata: JSON.stringify({ orderId: id, shipmentId: result.shipment.id }),
      } });
    } catch (notificationError) {
      console.error('[admin order shipment POST] notification failed after commit:', notificationError);
    }

    return NextResponse.json({ shipment: result.shipment, orderStatus: result.status }, { status: 201 });
  } catch (error) {
    if (key && (isUniqueConflict(error) || (error instanceof Error &&
        ['ORDER_NOT_SHIPPABLE', 'SHIPMENT_QUANTITY_EXCEEDED'].includes(error.message)))) {
      const { id } = await params;
      const replay = await replayCommittedShipment(id, key, fingerprint);
      if (replay) return replay;
      if (isUniqueConflict(error)) return NextResponse.json({ error: 'IDEMPOTENCY_KEY_CONFLICT', code: 'IDEMPOTENCY_KEY_CONFLICT' }, { status: 409 });
    }
    const message = error instanceof Error ? error.message : 'INTERNAL_ERROR';
    const errors: Record<string, string> = {
      PROCUREMENT_FULFILLMENT_REQUIRED: '该数量已关联采购，请在订单的履约物流中登记发货。',
      ORDER_NOT_FOUND: '订单不存在', ORDER_NOT_SHIPPABLE: '当前订单不能发货', INVALID_ORDER_TRANSITION: '订单状态已变化',
      INVENTORY_CATALOG_UNRESOLVED: '订单货号未能唯一匹配商品，请核对货号、品牌和规格。',
      INVENTORY_PRODUCT_NOT_FOUND: '订单商品不存在，请核对商品档案。',
      INVENTORY_RESERVATION_MISMATCH: '预占数量与批次不符，请核对库存',
      INVENTORY_RESERVATION_NOT_ACTIVE: '预占已失效', INVENTORY_RESERVATION_EXCEEDED: '发货数量超过剩余预占',
      INSUFFICIENT_ACTUAL_INVENTORY: '批次不可用或现货不足，请核对批号、效期与余量',
      INSUFFICIENT_AVAILABLE_INVENTORY: '可用库存不足', VARIANT_INSUFFICIENT_STOCK: '所选规格库存不足',
      SHIPMENT_ITEMS_REQUIRED: '请选择发货商品', INVALID_SHIPMENT_QUANTITY: '发货数量必须为正整数',
      ORDER_ITEM_NOT_FOUND: '订单中没有该商品', SHIPMENT_QUANTITY_EXCEEDED: '超过待发货数量',
      INVALID_BATCH_ALLOCATIONS: '批次分配无效，请核对批号和数量', INVALID_INVENTORY_QUANTITY: '库存数量无效',
      INVALID_IDEMPOTENCY_KEY: '幂等键无效', IDEMPOTENCY_KEY_CONFLICT: '幂等键已用于另一笔发货请求',
    };
    if (Object.hasOwn(errors, message)) {
      const status = message === 'ORDER_NOT_FOUND' ? 404 : ['SHIPMENT_ITEMS_REQUIRED', 'INVALID_SHIPMENT_QUANTITY',
        'ORDER_ITEM_NOT_FOUND', 'SHIPMENT_QUANTITY_EXCEEDED', 'INVALID_BATCH_ALLOCATIONS', 'INVALID_INVENTORY_QUANTITY'].includes(message) ? 400 : 409;
      return NextResponse.json({ error: errors[message], code: message }, { status });
    }
    console.error('[admin order shipment POST] error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
