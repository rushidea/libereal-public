import { advanceSearchIndexVersion } from '../product-search-index-version';
import type { InventoryAccount as AccountState, InventoryBatch, Prisma } from '@prisma/client';
import { batchTotals, decideFulfillment, eligible, initialStock, initialVariantStock } from './fulfillment-decision';

export type Tx = Prisma.TransactionClient;

export function checkQuantity(value: number, min = 0) {
  if (!Number.isInteger(value) || value < min || value > 2147483647) throw new Error('INVALID_INVENTORY_QUANTITY');
}

type BatchDates = { id: string; expiryDate: Date | null; receivedAt: Date };

export function compareBatches(a: BatchDates, b: BatchDates) {
  if (!a.expiryDate && b.expiryDate) return 1;
  if (a.expiryDate && !b.expiryDate) return -1;
  return (a.expiryDate?.getTime() ?? 0) - (b.expiryDate?.getTime() ?? 0)
    || a.receivedAt.getTime() - b.receivedAt.getTime()
    || a.id.localeCompare(b.id);
}

export const supplierDefaultsSelect = {
  stockMode: true, supplierStatus: true, supplierQuantity: true, supplierLeadTime: true,
  supplierSyncedAt: true, supplierSyncSource: true, supplierStatusLocked: true,
} as const;

export async function accountFor(
  tx: Tx, productId: string, variantId: string | null = null,
  variantDefaults?: ReturnType<typeof initialVariantStock>,
) {
  const product = await tx.product.findFirst({ where: { id: productId, deletedAt: null }, select: { stockQuantity: true, inStock: true } });
  if (!product) throw new Error('INVENTORY_PRODUCT_NOT_FOUND');
  if (variantId !== null && !await tx.productVariant.findFirst({ where: { id: variantId, productId }, select: { id: true } })) {
    throw new Error('INVENTORY_VARIANT_NOT_FOUND');
  }
  const existing = await tx.inventoryAccount.findFirst({ where: { productId, variantId } });
  if (existing) return reconcileLegacyAccount(tx, existing.id);
  const initial = initialStock(product.stockQuantity, product.inStock);
  if (variantId) {
    // An independent SKU starts empty. The legacy balance belongs to the shared
    // product pool and must never be duplicated for each new package.
    if (!variantDefaults) {
      const parent = await tx.inventoryAccount.findFirst({
        where: { productId, variantId: null }, select: supplierDefaultsSelect,
      });
      variantDefaults = initialVariantStock(product.stockQuantity, product.inStock, parent);
    }
    Object.assign(initial, variantDefaults);
  }
  return tx.inventoryAccount.create({ data: { productId, variantId, ...initial } });
}

export async function syncProductMirror(tx: Tx, account: AccountState) {
  await advanceSearchIndexVersion(tx);
  if (account.variantId) return;
  const { own, inStock } = decideFulfillment(account);
  await tx.product.update({ where: { id: account.productId }, data: { stockQuantity: own, inStock } });
}

export async function record(
  tx: Tx,
  before: AccountState,
  after: AccountState,
  input: { type: string; quantity: number; reason: string; actorId?: string | null; orderId?: string | null; reservationId?: string | null; batchId?: string | null },
) {
  await tx.inventoryTransaction.create({ data: {
    inventoryAccountId: before.id,
    batchId: input.batchId || null,
    reservationId: input.reservationId || null,
    orderId: input.orderId || null,
    type: input.type,
    quantity: input.quantity,
    reason: input.reason,
    actorId: input.actorId || null,
    actualBefore: before.actualQuantity,
    actualAfter: after.actualQuantity,
    availableBefore: before.availableQuantity,
    availableAfter: after.availableQuantity,
    reservedBefore: before.reservedQuantity,
    reservedAfter: after.reservedQuantity,
    inboundBefore: before.inboundQuantity,
    inboundAfter: after.inboundQuantity,
    shippedBefore: before.shippedQuantity,
    shippedAfter: after.shippedQuantity,
  } });
}

export async function recomputeAccountFromBatches(tx: Tx, id: string, now = new Date(), skipLegacyReconcile = false) {
  const account = skipLegacyReconcile
    ? await tx.inventoryAccount.findUniqueOrThrow({ where: { id }, include: { batches: true } })
    : await reconcileLegacyAccount(tx, id, now);
  if (!account.batches.length) return account;
  const data = batchTotals(account, now);
  checkQuantity(data.actualQuantity);
  return tx.inventoryAccount.update({ where: { id }, data });
}

/** Preserve positive legacy account balances before batch-based mutations. */
export async function reconcileLegacyAccount(tx: Tx, id: string, now = new Date()) {
  const account = await tx.inventoryAccount.findUniqueOrThrow({ where: { id }, include: { batches: true } });
  if (!account.batches.length) return account;
  const batchQuantity = account.batches.reduce((sum, batch) => sum + batch.quantity, 0);
  const eligibleQuantity = account.batches.reduce((sum, batch) => sum + (eligible(batch, now) ? batch.quantity : 0), 0);
  const residual = account.actualQuantity - batchQuantity;
  // A post-reconciliation account can legitimately exclude quarantined or
  // expired physical units. Only fail when even the eligible ledger exceeds
  // the account total; otherwise leave excluded lots intact.
  if (residual < 0 && account.actualQuantity < eligibleQuantity) {
    throw new Error('INVENTORY_NEGATIVE_BATCH_RESIDUAL');
  }
  // A shortened lot is not evidence of an unbatched opening balance.
  if (residual > 0 && !account.batches.some(b => b.quantity < b.reservedQuantity)) {
    const batchNumber = `LEGACY-OPENING-${account.id}`;
    if (account.batches.some(batch => batch.batchNumber === batchNumber)) throw new Error('INVENTORY_OPENING_BATCH_CONFLICT');
    account.batches.push(await tx.inventoryBatch.create({
      data: { inventoryAccountId: id, batchNumber, quantity: residual, receiptType: 'surplus', status: 'active' },
    }));
  }
  // Physical and reservation deficits are independent, even when residual is zero.
  const reservations = await tx.inventoryReservation.findMany({
    where: { inventoryAccountId: id, status: 'active' }, include: { batchAllocations: true }, orderBy: { id: 'asc' },
  });
  const receipts = account.batches.length
    ? await tx.fulfillmentReceipt.findMany({
      where: { inventoryBatchId: { in: account.batches.map(b => b.id) } },
      select: { inventoryBatchId: true, quantity: true, forwardedQuantity: true, releasedQuantity: true },
    })
    : [];
  const linked = new Map<string, number>();
  const mismatch = () => new Error('INVENTORY_RESERVATION_MISMATCH');
  let total = 0;
  for (const r of receipts) {
    const held = r.quantity - r.forwardedQuantity - r.releasedQuantity;
    if (held < 0) throw mismatch();
    if (!held) continue;
    total += held;
    linked.set(r.inventoryBatchId, (linked.get(r.inventoryBatchId) ?? 0) + held);
  }
  const gaps = reservations.map(r => {
    let gap = r.quantity - r.fulfilledQuantity - r.releasedQuantity - r.supplierBackorderQty;
    total += gap;
    for (const a of r.batchAllocations) {
      const held = a.quantity - a.fulfilledQuantity - a.releasedQuantity;
      if (held < 0) throw mismatch();
      linked.set(a.batchId, (linked.get(a.batchId) ?? 0) + held);
      gap -= held;
    }
    if (gap < 0) throw mismatch();
    return { id: r.id, gap };
  });
  if (total !== account.reservedQuantity) throw mismatch();
  const unlinked = new Map<string, number>();
  for (const b of account.batches) {
    const held = linked.get(b.id) ?? 0;
    linked.delete(b.id);
    if (held > b.reservedQuantity) {
      if (held > b.quantity) throw mismatch();
      await changeBatchLock(tx, b, held - b.reservedQuantity);
    }
    unlinked.set(b.id, b.reservedQuantity - held);
  }
  if (linked.size) throw mismatch();
  const lots = account.batches.filter(b => eligible(b, now)).sort(compareBatches);
  for (const r of gaps) {
    if (!r.gap) continue;
    // Reattach existing counters before taking additional free capacity.
    for (const b of lots) {
      const unlocked = unlinked.get(b.id)!;
      const quantity = Math.min(r.gap, unlocked);
      if (!quantity) continue;
      await addAllocation(tx, r.id, b.id, quantity);
      unlinked.set(b.id, unlocked - quantity);
      r.gap -= quantity;
      if (!r.gap) break;
    }
    if (await allocateFreeBatches(tx, r.id, lots, r.gap)) throw mismatch();
  }
  if ([...unlinked.values()].some(Boolean)) throw mismatch();
  return account;
}

export async function changeBatchLock(tx: Tx, batch: InventoryBatch, delta: number) {
  const { id, status, quantity, reservedQuantity } = batch;
  const result = await tx.inventoryBatch.updateMany({
    where: { id, status, quantity, reservedQuantity },
    data: { reservedQuantity: { increment: delta } },
  });
  if (!result.count) throw new Error('INSUFFICIENT_AVAILABLE_INVENTORY');
  batch.reservedQuantity += delta;
}

async function addAllocation(tx: Tx, reservationId: string, batchId: string, quantity: number) {
  await tx.inventoryReservationBatch.upsert({
    where: { reservationId_batchId: { reservationId, batchId } },
    create: { reservationId, batchId, quantity }, update: { quantity: { increment: quantity } },
  });
}

/** Claim free units in the supplied eligible FEFO list, returning the uncovered remainder. */
export async function allocateFreeBatches(tx: Tx, reservationId: string, lots: InventoryBatch[], left: number) {
  for (const batch of lots) {
    if (!left) break;
    const quantity = Math.min(left, batch.quantity - batch.reservedQuantity);
    if (quantity <= 0) continue;
    await changeBatchLock(tx, batch, quantity);
    await addAllocation(tx, reservationId, batch.id, quantity);
    left -= quantity;
  }
  return left;
}

type Change = { productId: string; variantId?: string | null; actorId?: string | null; reason?: string };

export async function setActualInventory(tx: Tx, input: Change & { actualQuantity: number }) {
  checkQuantity(input.actualQuantity);
  const before = await accountFor(tx, input.productId, input.variantId);
  if (input.actualQuantity < before.reservedQuantity) throw new Error('INVENTORY_BELOW_RESERVED');
  if (await tx.inventoryBatch.count({ where: { inventoryAccountId: before.id } })) throw new Error('BATCH_ADJUSTMENT_REQUIRED');
  const after = await tx.inventoryAccount.update({ where: { id: before.id }, data: {
    actualQuantity: input.actualQuantity, availableQuantity: input.actualQuantity - before.reservedQuantity,
  } });
  await record(tx, before, after, { type: 'adjustment', quantity: input.actualQuantity - before.actualQuantity,
    reason: input.reason || '管理员库存盘点', actorId: input.actorId });
  await syncProductMirror(tx, after);
  return after;
}

export async function setInboundInventory(tx: Tx, input: Change & { quantity: number }) {
  checkQuantity(input.quantity);
  const account = await accountFor(tx, input.productId, input.variantId);
  const before = await recomputeAccountFromBatches(tx, account.id);
  const after = await tx.inventoryAccount.update({ where: { id: before.id }, data: { inboundQuantity: input.quantity } });
  await record(tx, before, after, { type: 'inbound_adjustment', quantity: input.quantity - before.inboundQuantity,
    reason: input.reason || '管理员调整采购在途', actorId: input.actorId });
  await syncProductMirror(tx, after);
  return after;
}

// Preserve the quantity and reservation lineage of a previously unbatched account.
async function openBalance(tx: Tx, before: AccountState) {
  if (!before.actualQuantity || await tx.inventoryBatch.count({ where: { inventoryAccountId: before.id } })) return;
  const batch = await tx.inventoryBatch.create({ data: {
    inventoryAccountId: before.id, batchNumber: 'LEGACY-OPENING-' + before.id, receiptType: 'surplus',
    quantity: before.actualQuantity, reservedQuantity: before.reservedQuantity,
  } });
  const reservations = await tx.inventoryReservation.findMany({ where: { inventoryAccountId: before.id, status: 'active' } });
  for (const r of reservations) {
    const quantity = r.quantity - r.fulfilledQuantity - r.releasedQuantity - r.supplierBackorderQty;
    if (quantity > 0) await tx.inventoryReservationBatch.create({ data: { reservationId: r.id, batchId: batch.id, quantity } });
  }
}

export type Receipt = Change & {
  batchNumber: string; quantity: number; expiryDate?: Date | null; allowQuarantinedExpired?: boolean;
  receiptType?: 'purchase' | 'return' | 'surplus'; supplierRef?: string | null;
};

export async function receiveInventoryBatch(
  tx: Tx,
  input: Receipt,
  procurement?: { orderId: string; inventoryAccountId?: string | null },
) {
  const { quantity, receiptType = 'purchase' } = input;
  const batchNumber = input.batchNumber?.trim();
  if (!batchNumber || !['purchase', 'return', 'surplus'].includes(receiptType)) throw new Error('INVALID_BATCH_RECEIPT');
  checkQuantity(quantity, 1);
  const now = new Date();
  let before: AccountState;
  if (procurement?.inventoryAccountId) {
    const located = await tx.inventoryAccount.findFirst({
      where: { id: procurement.inventoryAccountId, productId: input.productId, variantId: input.variantId ?? null },
    });
    if (!located) throw new Error('INVENTORY_PRODUCT_NOT_FOUND');
    before = await reconcileLegacyAccount(tx, located.id, now);
  } else {
    before = await accountFor(tx, input.productId, input.variantId);
  }
  await openBalance(tx, before);
  const key = { inventoryAccountId: before.id, batchNumber };
  const where = { inventoryAccountId_batchNumber: key };
  const existing = await tx.inventoryBatch.findUnique({ where });
  const expiryDate = input.expiryDate ?? existing?.expiryDate ?? null;
  if (expiryDate && !Number.isFinite(expiryDate.getTime())) throw new Error('INVALID_EXPIRY_DATE');
  const expired = expiryDate && expiryDate < now;
  if (expired && input.allowQuarantinedExpired !== true && !procurement) throw new Error('EXPIRED_BATCH');
  if (!procurement && existing?.quantity && existing.expiryDate && existing.expiryDate.getTime() !== expiryDate?.getTime()) {
    throw new Error('BATCH_EXPIRY_MISMATCH');
  }
  const status = expired || existing?.status === 'quarantined' ? 'quarantined' : 'active';
  const data = { quantity: (existing?.quantity ?? 0) + quantity, receiptType, supplierRef: input.supplierRef, status, expiryDate };
  checkQuantity(data.quantity);
  const batch = await tx.inventoryBatch.upsert({ where, create: { ...key, ...data }, update: data });
  if (!procurement && receiptType === 'purchase' && before.inboundQuantity) {
    await tx.inventoryAccount.update({ where: { id: before.id }, data: { inboundQuantity: Math.max(0, before.inboundQuantity - quantity) } });
  }
  const after = await recomputeAccountFromBatches(tx, before.id, now, true);
  await record(tx, before, after, {
    type: 'receipt', quantity, reason: procurement ? '批次入库' : (input.reason || '批次入库 · ' + receiptType),
    actorId: input.actorId, orderId: procurement?.orderId, batchId: batch.id,
  });
  await syncProductMirror(tx, after);
  return { account: after, batch };
}

export type Adjustment = {
  batchId: string; action: 'outbound' | 'loss' | 'stocktake' | 'quarantine' | 'expiry';
  quantity?: number; quarantined?: boolean; expiryDate?: Date | null; actorId?: string | null; reason?: string;
};

export async function adjustInventoryBatch(tx: Tx, input: Adjustment) {
  const now = new Date();
  const located = await tx.inventoryBatch.findFirst({ where: { id: input.batchId, account: { product: { deletedAt: null } } }, select: { account: { select: { id: true } } } });
  if (!located) throw new Error('BATCH_NOT_FOUND');
  await reconcileLegacyAccount(tx, located.account.id, now);
  const old = await tx.inventoryBatch.findUnique({ where: { id: input.batchId }, include: { account: true } });
  if (!old) throw new Error('BATCH_NOT_FOUND');
  let { quantity, expiryDate, status } = old;
  switch (input.action) {
    case 'outbound':
    case 'loss':
    case 'stocktake':
      checkQuantity(input.quantity!, input.action === 'stocktake' ? 0 : 1);
      quantity = input.action === 'stocktake' ? input.quantity! : quantity - input.quantity!;
      if (quantity < old.reservedQuantity) throw new Error('INVENTORY_BELOW_RESERVED');
      if (status === 'depleted' && quantity) status = 'active';
      break;
    case 'quarantine':
      if (typeof input.quarantined !== 'boolean') throw new Error('INVALID_BATCH_ADJUSTMENT');
      if (!input.quarantined && expiryDate && expiryDate < now) throw new Error('EXPIRED_BATCH');
      status = input.quarantined ? 'quarantined' : 'active';
      break;
    case 'expiry':
      if (input.expiryDate === undefined || (input.expiryDate && !Number.isFinite(input.expiryDate.getTime()))) throw new Error('INVALID_EXPIRY_DATE');
      expiryDate = input.expiryDate;
      break;
    default: throw new Error('INVALID_BATCH_ADJUSTMENT');
  }
  const batch = await tx.inventoryBatch.update({ where: { id: old.id }, data: { quantity, expiryDate, status: quantity ? status : 'depleted' } });
  const account = await recomputeAccountFromBatches(tx, old.account.id, now, true);
  await record(tx, old.account, account, { type: input.action, quantity: quantity - old.quantity,
    actorId: input.actorId, batchId: old.id, reason: input.reason || '批次调整 · ' + input.action });
  await syncProductMirror(tx, account);
  return { account, batch };
}
