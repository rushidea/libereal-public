import { decideFulfillment, effectivePool, initialStock, poolSelect } from './fulfillment-decision';
import {
  checkQuantity, receiveInventoryBatch, reconcileLegacyAccount, recomputeAccountFromBatches,
  record, syncProductMirror, type Tx,
} from './own-stock';
import { variantIdFromOrderLine } from './orders';

/** Read the same pools and fallback stock as full-order reservation, without creating accounts. */
export async function previewOrderInventoryReservation(
  tx: Tx,
  items: Array<{ id: string; productId: string | null; metadata: string | null; quantity: number }>,
) {
  const buckets = new Map<string, { available: number; quantity: number }>();
  for (const item of items) {
    if (!item.productId) continue;
    const productId = item.productId;
    const reservation = await tx.inventoryReservation.findUnique({
      where: { orderItemId: item.id },
      select: { id: true },
    });
    if (reservation) continue;
    const variantId = variantIdFromOrderLine(item);
    const variant = variantId
      ? await tx.inventoryAccount.findFirst({ where: { productId, variantId }, select: { id: true, ...poolSelect } })
      : null;
    const account = variant
      ?? await tx.inventoryAccount.findFirst({ where: { productId, variantId: null }, select: { id: true, ...poolSelect } });
    const key = account?.id ?? `product:${productId}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      let available: number;
      if (account) {
        const { capacity } = decideFulfillment(effectivePool(account));
        available = capacity === null ? -1 : capacity;
      } else {
        const product = await tx.product.findUniqueOrThrow({
          where: { id: productId },
          select: { stockQuantity: true, inStock: true },
        });
        const { capacity } = decideFulfillment(initialStock(product.stockQuantity, product.inStock));
        available = capacity === null ? -1 : capacity;
      }
      bucket = { available, quantity: 0 };
      buckets.set(key, bucket);
    }
    bucket.quantity += item.quantity;
  }
  return [...buckets.values()];
}

// Release the customer's original warehouse or backorder hold when procurement fulfills those units directly.
export async function releaseProcurementInventoryHold(
  tx: Tx,
  orderId: string,
  orderItemId: string,
  quantity: number,
  actorId: string,
) {
  checkQuantity(quantity, 1);
  await tx.inventoryReservation.findFirst({
    where: { orderItemId },
    select: { inventoryAccountId: true },
  }).then((row) => (row ? reconcileLegacyAccount(tx, row.inventoryAccountId) : null));

  const row = await tx.inventoryReservation.findUnique({
    where: { orderItemId },
    include: { batchAllocations: { orderBy: { id: 'asc' } } },
  });
  if (!row || row.status !== 'active') return;
  if (row.orderId !== orderId) throw new Error('ORDER_ITEM_NOT_FOUND');
  const remaining = row.quantity - row.fulfilledQuantity - row.releasedQuantity;
  const releasing = Math.min(remaining, quantity);
  if (!releasing) return;

  const ownHeld = Math.max(0, remaining - row.supplierBackorderQty);
  const ownReleasing = Math.min(ownHeld, releasing);
  const supplierReleasing = releasing - ownReleasing;

  const claim = await tx.inventoryReservation.updateMany({
    where: {
      id: row.id,
      status: 'active',
      releasedQuantity: row.releasedQuantity,
      fulfilledQuantity: row.fulfilledQuantity,
      supplierBackorderQty: row.supplierBackorderQty,
    },
    data: {
      releasedQuantity: { increment: releasing },
      ...(supplierReleasing > 0 ? { supplierBackorderQty: { decrement: supplierReleasing } } : {}),
      status: releasing === remaining ? 'released' : 'active',
    },
  });
  if (claim.count !== 1) throw new Error('INVENTORY_RELEASE_CONFLICT');

  if (ownReleasing > 0) {
    let pending = ownReleasing;
    for (const allocation of row.batchAllocations) {
      const count = Math.min(pending, allocation.quantity - allocation.fulfilledQuantity - allocation.releasedQuantity);
      if (count <= 0) continue;
      const changed = await tx.inventoryBatch.updateMany({
        where: { id: allocation.batchId, reservedQuantity: { gte: count } },
        data: { reservedQuantity: { decrement: count } },
      });
      if (changed.count !== 1) throw new Error('INVENTORY_RELEASE_CONFLICT');
      await tx.inventoryReservationBatch.update({
        where: { id: allocation.id },
        data: { releasedQuantity: { increment: count } },
      });
      pending -= count;
      if (!pending) break;
    }
    const before = await tx.inventoryAccount.findUniqueOrThrow({ where: { id: row.inventoryAccountId } });
    const updated = await tx.inventoryAccount.updateMany({
      where: { id: before.id, reservedQuantity: { gte: ownReleasing } },
      data: {
        reservedQuantity: { decrement: ownReleasing },
        availableQuantity: { increment: ownReleasing },
      },
    });
    if (updated.count !== 1) throw new Error('INVENTORY_RELEASE_CONFLICT');
    const after = await recomputeAccountFromBatches(tx, before.id, new Date(), true);
    await record(tx, before, after, {
      type: 'release',
      quantity: ownReleasing,
      reason: '该行改由采购履约，释放原仓库预占',
      actorId,
      orderId,
      reservationId: row.id,
    });
    await syncProductMirror(tx, after);
  } else if (supplierReleasing > 0) {
    const account = await tx.inventoryAccount.findUniqueOrThrow({ where: { id: row.inventoryAccountId } });
    await record(tx, account, account, {
      type: 'release',
      quantity: supplierReleasing,
      reason: '该行改由采购履约，释放原仓库预占',
      actorId,
      orderId,
      reservationId: row.id,
    });
  }
}

export async function receiveProcurementBatch(tx: Tx, input: {
  orderId: string;
  orderItemId: string;
  productId: string;
  variantId: string | null;
  batchNumber: string;
  inventoryAccountId?: string | null;
  quantity: number;
  originalHoldAlreadyMoved: boolean;
  actorId: string;
}) {
  if (!input.originalHoldAlreadyMoved) {
    await releaseProcurementInventoryHold(tx, input.orderId, input.orderItemId, input.quantity, input.actorId);
  }
  const { account, batch } = await receiveInventoryBatch(tx, input, {
    orderId: input.orderId,
    inventoryAccountId: input.inventoryAccountId,
  });
  await tx.inventoryBatch.update({
    where: { id: batch.id },
    data: { reservedQuantity: { increment: input.quantity } },
  });
  await tx.inventoryAccount.update({
    where: { id: account.id },
    data: { reservedQuantity: { increment: input.quantity } },
  });
  const after = await recomputeAccountFromBatches(tx, account.id, new Date(), true);
  await record(tx, account, after, {
    type: 'reserve',
    quantity: input.quantity,
    reason: '采购实收批次留给原订单转发',
    orderId: input.orderId,
    batchId: batch.id,
    actorId: input.actorId,
  });
  await syncProductMirror(tx, after);
  return batch.id;
}

export async function shipProcurementBatch(
  tx: Tx,
  receiptId: string,
  orderId: string,
  quantity: number,
  actorId: string,
) {
  const receipt = await tx.fulfillmentReceipt.findUniqueOrThrow({
    where: { id: receiptId },
    include: { inventoryBatch: { include: { account: true } }, parcelLine: { include: { parcel: true } } },
  });
  if (
    receipt.parcelLine.parcel.orderId !== orderId
    || !Number.isSafeInteger(quantity)
    || quantity <= 0
    || quantity > receipt.quantity - receipt.forwardedQuantity - receipt.releasedQuantity
  ) {
    throw new Error('实际转发数量超过本订单该批次剩余实收');
  }
  const now = new Date();
  const before = await recomputeAccountFromBatches(tx, receipt.inventoryBatch.account.id, now);
  const used = await tx.fulfillmentReceipt.updateMany({
    where: {
      id: receipt.id,
      forwardedQuantity: receipt.forwardedQuantity,
      releasedQuantity: receipt.releasedQuantity,
    },
    data: { forwardedQuantity: { increment: quantity } },
  });
  const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: receipt.inventoryBatchId } });
  if (before.actualQuantity < quantity) throw new Error('INSUFFICIENT_ACTUAL_INVENTORY');
  const nextStatus = batch.quantity === quantity ? 'depleted' : batch.status;
  const claimed = await tx.inventoryBatch.updateMany({
    where: { id: batch.id, quantity: { gte: quantity }, reservedQuantity: { gte: quantity } },
    data: {
      quantity: { decrement: quantity },
      reservedQuantity: { decrement: quantity },
      status: nextStatus,
    },
  });
  const decreased = await tx.inventoryAccount.updateMany({
    where: { id: before.id, reservedQuantity: { gte: quantity } },
    data: {
      reservedQuantity: { decrement: quantity },
      shippedQuantity: { increment: quantity },
    },
  });
  if (used.count !== 1 || claimed.count !== 1 || decreased.count !== 1) {
    throw new Error('该采购收货批次的可转发数量已变化');
  }
  const after = await recomputeAccountFromBatches(tx, before.id, now, true);
  await record(tx, before, after, {
    type: 'ship',
    quantity: -quantity,
    reason: '按本订单采购实收批次转发',
    actorId,
    orderId,
    batchId: batch.id,
  });
  await syncProductMirror(tx, after);
}

export async function disposeProcurementBatch(tx: Tx, input: {
  receiptId: string;
  orderId: string;
  quantity: number;
  disposition: 'released_to_stock' | 'returned_to_supplier';
  actorId: string;
}) {
  const receipt = await tx.fulfillmentReceipt.findUniqueOrThrow({
    where: { id: input.receiptId },
    include: { inventoryBatch: { include: { account: true } }, parcelLine: { include: { parcel: true } } },
  });
  const { orderId, quantity, actorId } = input;
  if (
    receipt.parcelLine.parcel.orderId !== orderId
    || !Number.isSafeInteger(quantity)
    || quantity <= 0
    || quantity > receipt.quantity - receipt.forwardedQuantity - receipt.releasedQuantity
  ) {
    throw new Error('实收批次仅可处理本订单中尚未转发或处置的数量');
  }
  const returned = input.disposition === 'returned_to_supplier';
  const now = new Date();
  const before = await recomputeAccountFromBatches(tx, receipt.inventoryBatch.account.id, now);
  const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: receipt.inventoryBatchId } });
  if (returned && before.actualQuantity < quantity) throw new Error('INSUFFICIENT_ACTUAL_INVENTORY');
  const used = await tx.fulfillmentReceipt.updateMany({
    where: {
      id: receipt.id,
      forwardedQuantity: receipt.forwardedQuantity,
      releasedQuantity: receipt.releasedQuantity,
    },
    data: { releasedQuantity: { increment: quantity } },
  });
  const nextStatus = returned && batch.quantity === quantity ? 'depleted' : batch.status;
  const released = await tx.inventoryBatch.updateMany({
    where: {
      id: batch.id,
      ...(returned ? { quantity: { gte: quantity } } : {}),
      reservedQuantity: { gte: quantity },
    },
    data: {
      reservedQuantity: { decrement: quantity },
      ...(returned ? { quantity: { decrement: quantity }, status: nextStatus } : {}),
    },
  });
  const changed = await tx.inventoryAccount.updateMany({
    where: { id: before.id, reservedQuantity: { gte: quantity } },
    data: { reservedQuantity: { decrement: quantity } },
  });
  if (used.count !== 1 || released.count !== 1 || changed.count !== 1) {
    throw new Error('该采购收货批次的可转发数量已变化');
  }
  const after = await recomputeAccountFromBatches(tx, before.id, now, true);
  await record(tx, before, after, {
    type: returned ? 'supplier_return' : 'release',
    quantity: returned ? -quantity : quantity,
    reason: returned ? '按供方收货凭据退回采购实收商品' : '实物核对后解除本单采购批次预留',
    actorId,
    orderId,
    batchId: batch.id,
  });
  await syncProductMirror(tx, after);
}
