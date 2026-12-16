import { accountFor, allocateFreeBatches, changeBatchLock, checkQuantity, compareBatches, reconcileLegacyAccount, recomputeAccountFromBatches, record, syncProductMirror, type Tx } from './own-stock';
import { effectivePool, eligible, initialStock, splitQuantity, type Pool } from './fulfillment-decision';
import { variantIdFromItemMetadata } from '@/lib/variant-removal-guard';

/** 规格库存不足。HTTP 层翻译成 400 和中文提示，避免和商品级 409 混在一起。 */
export const VARIANT_STOCK_INSUFFICIENT = 'VARIANT_INSUFFICIENT_STOCK';
export const VARIANT_STOCK_INSUFFICIENT_MESSAGE = '所选规格库存不足';

export class VariantStockInsufficientError extends Error {
  readonly code = VARIANT_STOCK_INSUFFICIENT;

  constructor() {
    super(VARIANT_STOCK_INSUFFICIENT);
    this.name = 'VariantStockInsufficientError';
  }
}

export function isVariantStockInsufficientError(error: unknown): boolean {
  return error instanceof VariantStockInsufficientError
    || (error instanceof Error && error.message === VARIANT_STOCK_INSUFFICIENT);
}

type VariantStockLine = {
  productId?: string | null;
  quantity: number;
  variantId?: string | null;
  metadata?: string | null;
};

export function variantIdFromOrderLine(line: { variantId?: string | null; metadata?: string | null }): string | null {
  if (typeof line.variantId === 'string' && line.variantId.trim()) return line.variantId.trim();
  return variantIdFromItemMetadata(line.metadata);
}

async function findAccount(tx: Tx, productId: string, variantId: string | null) {
  return tx.inventoryAccount.findFirst({ where: { productId, variantId }, include: { batches: true } });
}

// Aggregate by resolved account, including different options sharing the product pool.
export async function assertVariantCheckoutStock(tx: Tx, lines: VariantStockLine[]) {
  const grouped = new Map<string, { pool: Pool;
    quantity: number; variant: boolean }>();
  for (const line of lines) {
    if (!line.productId) continue;
    checkQuantity(line.quantity, 1);
    const variantId = variantIdFromOrderLine(line);
    const account = (variantId && await findAccount(tx, line.productId, variantId)) || await findAccount(tx, line.productId, null);
    const key = account ? 'account:' + account.id : 'product:' + line.productId;
    const current = grouped.get(key);
    if (current) {
      current.quantity += line.quantity;
      current.variant ||= !!variantId;
      continue;
    }
    const product = account ? null : await tx.product.findUnique({ where: { id: line.productId }, select: { stockQuantity: true, inStock: true } });
    if (!account && !product) continue;
    grouped.set(key, { pool: account ? effectivePool(account) : initialStock(product!.stockQuantity, product!.inStock),
      quantity: line.quantity, variant: !!variantId });
  }
  for (const { pool, quantity, variant } of grouped.values()) {
    if (!splitQuantity(pool, quantity)) {
      if (variant) throw new VariantStockInsufficientError();
      throw new Error('INSUFFICIENT_STOCK');
    }
  }
}

// Recheck existing own holds before a payment or confirmation can rely on them.
// Only this order's unfulfilled units may move. The caller checks combined
// supplier demand for all lines before the transaction can commit.
async function revalidateOwnHolds(tx: Tx, orderId: string, accountId: string, now: Date) {
  const account = await reconcileLegacyAccount(tx, accountId, now);
  const insufficient = () => new Error('INSUFFICIENT_AVAILABLE_INVENTORY');
  const reservations = await tx.inventoryReservation.findMany({
    where: { inventoryAccountId: accountId, orderId, status: 'active' },
    include: { batchAllocations: true }, orderBy: { id: 'asc' },
  });
  if (!account.batches.length) {
    const totals = await tx.inventoryReservation.aggregate({
      where: { inventoryAccountId: accountId, status: 'active' },
      _sum: { quantity: true, fulfilledQuantity: true, supplierBackorderQty: true },
    });
    const { quantity, fulfilledQuantity, supplierBackorderQty } = totals._sum;
    const held = (quantity ?? 0) - (fulfilledQuantity ?? 0) - (supplierBackorderQty ?? 0);
    if (reservations.some(r => r.batchAllocations.length) || held !== account.reservedQuantity || held > account.actualQuantity) {
      throw insufficient();
    }
    return;
  }
  const lots = account.batches.filter(b => eligible(b, now)).sort(compareBatches);
  let moved = 0;
  for (const r of reservations) {
    let displaced = 0;
    for (const a of r.batchAllocations) {
      const b = account.batches.find(batch => batch.id === a.batchId);
      if (!b) throw insufficient();
      const held = a.quantity - a.fulfilledQuantity - a.releasedQuantity;
      const release = eligible(b, now) ? Math.min(held, Math.max(0, b.reservedQuantity - b.quantity)) : held;
      if (!release) continue;
      await changeBatchLock(tx, b, -release);
      const where = { id: a.id };
      if (release === a.quantity && a.fulfilledQuantity === 0 && a.releasedQuantity === 0) {
        await tx.inventoryReservationBatch.delete({ where });
      } else {
        await tx.inventoryReservationBatch.update({ where, data: { quantity: { decrement: release } } });
      }
      displaced += release;
    }
    if (!displaced) continue;
    moved += displaced;
    const uncovered = await allocateFreeBatches(tx, r.id, lots, displaced);
    if (uncovered) {
      if (account.stockMode === 'own_only') throw insufficient();
      await tx.inventoryReservation.update({
        where: { id: r.id }, data: { supplierBackorderQty: { increment: uncovered } },
      });
      await tx.inventoryAccount.update({
        where: { id: accountId }, data: { reservedQuantity: { decrement: uncovered } },
      });
    }
  }
  if (moved) {
    const after = await recomputeAccountFromBatches(tx, accountId, now, true);
    await record(tx, account, after, { type: 'reallocate', quantity: moved, orderId, reason: '重新分配失效批次预占' });
    await syncProductMirror(tx, after);
  }
}

// New manual orders may carry a retired reference. Only a genuine catalog
// miss can be exempted; a matching unlinked SKU requires explicit resolution.
async function hasCatalogMatch(tx: Tx, catalogNumber: string, brand: string | null) {
  const sku = catalogNumber.trim().toLowerCase();
  const maker = brand?.trim().toLowerCase() ?? '';
  const matches = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT p.id FROM Product p
    WHERE p.deletedAt IS NULL AND lower(trim(p.catalogNumber)) = ${sku}
      AND (${maker} = '' OR lower(trim(p.brand)) = ${maker})
    UNION ALL
    SELECT p.id FROM ProductVariant v JOIN Product p ON p.id = v.productId
    WHERE p.deletedAt IS NULL AND v.isActive = 1 AND lower(trim(v.catalogNumber)) = ${sku}
      AND (${maker} = '' OR lower(trim(p.brand)) = ${maker})
    LIMIT 1`;
  return matches.length > 0;
}

export async function reserveOrderInventory(
  tx: Tx, orderId: string, actorId?: string | null, reason = '订单确认预占库存', options?: { variantLinesOnly?: boolean; catalogLinesOnly?: boolean },
) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { orderItems: { orderBy: { position: 'asc' }, include: {
      inventoryReservation: true,
    } } },
  });
  if (!order) throw new Error('ORDER_NOT_FOUND');
  const now = new Date();
  // Own holds already reduce availableQuantity. Supplier holds are order-local
  // and must be counted even when a retry only needs to reserve the last line.
  const supplierDemand = new Map<string, number>();
  const activeAccounts = new Set<string>();
  for (const item of order.orderItems) {
    const held = item.inventoryReservation;
    if (held?.status !== 'active') continue;
    const heldRemaining = held.quantity - held.fulfilledQuantity - held.releasedQuantity;
    if (held.orderId !== orderId || heldRemaining < held.supplierBackorderQty) {
      throw new Error('INSUFFICIENT_AVAILABLE_INVENTORY');
    }
    if (heldRemaining > held.supplierBackorderQty) activeAccounts.add(held.inventoryAccountId);
  }
  for (const id of activeAccounts) await revalidateOwnHolds(tx, orderId, id, now);
  const supplierHolds = await tx.inventoryReservation.findMany({
    where: { orderId, status: 'active', supplierBackorderQty: { gt: 0 } },
    include: { account: { select: { stockMode: true, supplierStatus: true, supplierQuantity: true } } },
  });
  for (const held of supplierHolds) {
    const key = held.inventoryAccountId;
    const used = (supplierDemand.get(key) ?? 0) + held.supplierBackorderQty;
    if (!splitQuantity({ ...held.account, availableQuantity: 0 }, used)) {
      const item = order.orderItems.find(i => i.id === held.orderItemId);
      if (item && variantIdFromOrderLine(item)) throw new VariantStockInsufficientError();
      throw new Error('INSUFFICIENT_AVAILABLE_INVENTORY');
    }
    supplierDemand.set(key, used);
  }
  for (const item of order.orderItems) {
    if (item.inventoryExempt || item.inventoryReservation) continue;
    // A migrated line can already be partly shipped without a historical hold.
    const quantity = item.quantity - item.shippedQty;
    if (quantity === 0) continue;
    const variantId = variantIdFromOrderLine(item);
    if (options?.variantLinesOnly && !variantId) continue;
    // Persist the server's decision, never a flag from client-supplied metadata.
    if (!item.productId || !item.productId.trim() || (options?.catalogLinesOnly && !await tx.product.findFirst({
      where: { id: item.productId, deletedAt: null }, select: { id: true },
    }))) {
      if (variantId || (item.catalogNumber?.trim() && await hasCatalogMatch(tx, item.catalogNumber, item.brand))) {
        throw new Error('INVENTORY_CATALOG_UNRESOLVED');
      }
      await tx.orderItem.update({ where: { id: item.id }, data: { inventoryExempt: true } });
      continue;
    }
    checkQuantity(quantity, 1);
    const variant = variantId && await findAccount(tx, item.productId, variantId);
    const account = variant || await accountFor(tx, item.productId);
    const before = await recomputeAccountFromBatches(tx, account.id, now);
    const insufficient = () => variantId ? new VariantStockInsufficientError() : new Error('INSUFFICIENT_AVAILABLE_INVENTORY');
    const used = supplierDemand.get(before.id) ?? 0;
    const split = splitQuantity({
      ...before, supplierQuantity: before.supplierQuantity === null ? null : Math.max(0, before.supplierQuantity - used),
    }, quantity);
    if (!split) throw insufficient();
    const { reserved, supplierBackorderQty } = split;
    supplierDemand.set(before.id, used + supplierBackorderQty);
    const claimed = await tx.inventoryAccount.updateMany({
      where: { id: before.id, availableQuantity: { gte: reserved } },
      data: { reservedQuantity: { increment: reserved }, availableQuantity: { decrement: reserved } },
    });
    if (claimed.count !== 1) throw insufficient();
    const reservation = await tx.inventoryReservation.create({ data: {
      inventoryAccountId: before.id, orderId, orderItemId: item.id, quantity, supplierBackorderQty,
    } });
    const batches = await tx.inventoryBatch.findMany({ where: { inventoryAccountId: before.id } });
    const lots = batches.filter(b => eligible(b, now)).sort(compareBatches);
    if (batches.length && await allocateFreeBatches(tx, reservation.id, lots, reserved)) throw insufficient();
    const after = await tx.inventoryAccount.findUniqueOrThrow({ where: { id: before.id } });
    await record(tx, before, after, { type: 'reserve', quantity, reason, actorId, orderId, reservationId: reservation.id });
    await syncProductMirror(tx, after);
  }
}

export async function releaseOrderInventory(tx: Tx, orderId: string, actorId?: string | null, reason = '订单取消释放库存') {
  const accounts = await tx.inventoryReservation.findMany({
    where: { orderId, status: 'active' }, select: { inventoryAccountId: true }, distinct: ['inventoryAccountId'],
  });
  // Opening an unbatched balance also creates allocations. Read holds afterwards.
  for (const { inventoryAccountId } of accounts) await reconcileLegacyAccount(tx, inventoryAccountId);
  const reservations = await tx.inventoryReservation.findMany({
    where: { orderId, status: 'active' }, include: { batchAllocations: true },
  });
  for (const r of reservations) {
    const claimed = await tx.inventoryReservation.updateMany({
      where: { id: r.id, status: 'active', fulfilledQuantity: r.fulfilledQuantity, releasedQuantity: r.releasedQuantity },
      data: { status: 'released', supplierBackorderQty: 0 },
    });
    if (!claimed.count) continue;
    const remaining = r.quantity - r.fulfilledQuantity - r.releasedQuantity;
    const own = Math.max(0, remaining - r.supplierBackorderQty);
    const before = await tx.inventoryAccount.findUniqueOrThrow({ where: { id: r.inventoryAccountId } });
    for (const allocation of r.batchAllocations) {
      const quantity = allocation.quantity - allocation.fulfilledQuantity - allocation.releasedQuantity;
      if (!quantity) continue;
      const released = await tx.inventoryBatch.updateMany({
        where: { id: allocation.batchId, reservedQuantity: { gte: quantity } },
        data: { reservedQuantity: { decrement: quantity } },
      });
      if (!released.count) throw new Error('INVENTORY_RELEASE_CONFLICT');
    }
    const updated = await tx.inventoryAccount.updateMany({
      where: { id: before.id, reservedQuantity: { gte: own } },
      data: { reservedQuantity: { decrement: own }, availableQuantity: { increment: own } },
    });
    if (!updated.count) throw new Error('INVENTORY_RELEASE_CONFLICT');
    const after = await recomputeAccountFromBatches(tx, before.id, new Date(), true);
    await record(tx, before, after, { type: 'release', quantity: remaining, reason, actorId, orderId, reservationId: r.id });
    await syncProductMirror(tx, after);
  }
}

export type ShippingChoice = { batchId?: string | null; batchAllocations?: Array<{ batchId: string; quantity: number }>; reason?: string };
export type ShipmentAllocation = { batchId: string; batchNumber: string; quantity: number };

export async function shipOrderInventory(
  tx: Tx, orderId: string, orderItemId: string, quantity: number, actorId?: string | null, choice: ShippingChoice = {},
): Promise<ShipmentAllocation[]> {
  checkQuantity(quantity, 1);
  const item = await tx.orderItem.findUnique({ where: { id: orderItemId } });
  if (!item || item.orderId !== orderId) throw new Error('ORDER_ITEM_NOT_FOUND');
  const explicit = (choice.batchId !== undefined && choice.batchId !== null) || choice.batchAllocations !== undefined;
  const invalid = () => new Error('INVALID_BATCH_ALLOCATIONS');
  const existing = await tx.inventoryReservation.findUnique({ where: { orderItemId } });
  if (!existing && (item.inventoryExempt || !item.productId?.trim())) {
    if (!item.inventoryExempt && (item.catalogNumber?.trim() || variantIdFromOrderLine(item))) {
      throw new Error('INVENTORY_CATALOG_UNRESOLVED');
    }
    if (explicit) throw invalid();
    return [];
  }
  if (existing) await reconcileLegacyAccount(tx, existing.inventoryAccountId);
  else if (!choice.reason) await reserveOrderInventory(tx, orderId, actorId);
  const r = await tx.inventoryReservation.findUnique({ where: { orderItemId }, include: { batchAllocations: true } });
  if (!r || r.orderId !== orderId || r.status !== 'active') throw new Error('INVENTORY_RESERVATION_NOT_ACTIVE');
  const remaining = r.quantity - r.fulfilledQuantity - r.releasedQuantity;
  if (quantity > remaining) throw new Error('INVENTORY_RESERVATION_EXCEEDED');
  const own = Math.min(quantity, Math.max(0, remaining - r.supplierBackorderQty));
  const supplier = quantity - own;
  const now = new Date();
  const before = await recomputeAccountFromBatches(tx, r.inventoryAccountId, now);
  const batches = (await tx.inventoryBatch.findMany({ where: { inventoryAccountId: before.id } })).sort(compareBatches);
  const held = new Map(r.batchAllocations.map(a => [a.batchId, a.quantity - a.fulfilledQuantity - a.releasedQuantity]));
  const picking = new Map<string, number>();
  const insufficient = () => new Error('INSUFFICIENT_ACTUAL_INVENTORY');
  if (explicit) {
    if (choice.batchId !== undefined && choice.batchId !== null && choice.batchAllocations !== undefined) throw invalid();
    const parts = choice.batchId ? [{ batchId: choice.batchId, quantity }] : choice.batchAllocations;
    if (!Array.isArray(parts) || !parts.length) throw invalid();
    let total = 0;
    for (const part of parts) {
      if (!part || typeof part.batchId !== 'string' || picking.has(part.batchId) ||
        !Number.isInteger(part.quantity) || part.quantity <= 0) throw invalid();
      picking.set(part.batchId, part.quantity);
      total += part.quantity;
    }
    // A short list is permissible only for the supplier-direct remainder.
    if (total < own || total > quantity) throw invalid();
  } else if (batches.length) {
    let left = own;
    for (const b of batches) {
      if (!eligible(b, now)) continue;
      const take = Math.min(left, held.get(b.id) ?? 0);
      if (take > 0) picking.set(b.id, take);
      left -= take;
    }
    if (left) throw insufficient();
  }
  const released = new Map<string, number>();
  const trace: ShipmentAllocation[] = [];
  let displaced = own;
  for (const [id, take] of picking) {
    const b = batches.find(b => b.id === id);
    if (!b || !eligible(b, now)) throw insufficient();
    const used = Math.min(take, held.get(id) ?? 0);
    if (take > b.quantity - b.reservedQuantity + used) throw insufficient();
    released.set(id, used);
    displaced -= used;
    trace.push({ batchId: id, batchNumber: b.batchNumber, quantity: take });
  }
  // Explicit substitutions release this order's old holds, never another order's.
  for (const b of batches) {
    if (displaced <= 0) break;
    const used = released.get(b.id) ?? 0;
    const extra = Math.min(displaced, (held.get(b.id) ?? 0) - used);
    if (extra) released.set(b.id, used + extra);
    displaced -= extra;
  }
  if (batches.length && displaced) throw insufficient();
  const fulfilledQuantity = r.fulfilledQuantity + quantity;
  const claimed = await tx.inventoryReservation.updateMany({
    where: { id: r.id, status: 'active', fulfilledQuantity: r.fulfilledQuantity, releasedQuantity: r.releasedQuantity },
    data: { fulfilledQuantity, supplierBackorderQty: { decrement: supplier }, status: quantity === remaining ? 'fulfilled' : 'active' },
  });
  if (!claimed.count) throw new Error('INVENTORY_RESERVATION_EXCEEDED');
  for (const b of batches) {
    const take = picking.get(b.id) ?? 0;
    const release = released.get(b.id) ?? 0;
    if (!take && !release) continue;
    const result = await tx.inventoryBatch.updateMany({
      where: { id: b.id, quantity: b.quantity, reservedQuantity: b.reservedQuantity, status: b.status },
      data: { quantity: { decrement: take }, reservedQuantity: { decrement: release },
        status: b.quantity === take ? 'depleted' : b.status },
    });
    if (!result.count || b.reservedQuantity < release) throw insufficient();
    if (release) await tx.inventoryReservationBatch.update({
      where: { reservationId_batchId: { reservationId: r.id, batchId: b.id } },
      data: { fulfilledQuantity: { increment: release } },
    });
  }
  const updated = await tx.inventoryAccount.updateMany({
    where: { id: before.id, reservedQuantity: { gte: own }, ...(!batches.length ? { actualQuantity: { gte: own } } : {}) },
    data: { reservedQuantity: { decrement: own }, shippedQuantity: { increment: quantity },
      ...(!batches.length ? { actualQuantity: { decrement: own } } : {}) },
  });
  if (!updated.count) throw insufficient();
  const after = await recomputeAccountFromBatches(tx, before.id, now, true);
  await record(tx, before, after, { type: 'ship', quantity: -quantity, reason: choice.reason ?? '订单发货扣减库存',
    actorId, orderId, reservationId: r.id, batchId: trace.length === 1 ? trace[0].batchId : null });
  await syncProductMirror(tx, after);
  return trace;
}
