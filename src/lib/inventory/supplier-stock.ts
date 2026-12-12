import type { PrismaClient } from '@prisma/client';
import { writeAuditLog } from '../audit';
import { stockModes, supplierStatuses } from './fulfillment-decision';
import { accountFor, checkQuantity, recomputeAccountFromBatches, syncProductMirror, type Tx } from './own-stock';

export type SupplierRecord = {
  brand: string; catalogNumber: string; supplierStatus: string;
  supplierQuantity?: number | null; supplierLeadTime?: string | null;
};
type Options = { source: string; actorId?: string | null; syncedAt?: Date; dryRun?: boolean };
type SupplierPatch = Partial<Omit<SupplierRecord, 'brand' | 'catalogNumber'>> & {
  stockMode?: string; supplierStatusLocked?: boolean;
};

function validatePatch(data: SupplierPatch) {
  if (data.stockMode !== undefined && !stockModes.some(m => m === data.stockMode)) throw new Error('INVALID_STOCK_MODE');
  if (data.supplierStatus !== undefined && !supplierStatuses.some(s => s === data.supplierStatus)) throw new Error('INVALID_SUPPLIER_STATUS');
  if (data.supplierStatusLocked !== undefined && typeof data.supplierStatusLocked !== 'boolean') throw new Error('INVALID_LOCK');
  if (data.supplierQuantity != null) checkQuantity(data.supplierQuantity);
  if (data.supplierLeadTime != null && (typeof data.supplierLeadTime !== 'string' || data.supplierLeadTime.length > 200)) {
    throw new Error('INVALID_LEAD_TIME');
  }
}

export async function editSupplierInventory(tx: Tx, productId: string, variantId: string | null, input: SupplierPatch, actorId: string) {
  const { stockMode, supplierStatus, supplierQuantity, supplierLeadTime, supplierStatusLocked } = input;
  const data = { stockMode, supplierStatus, supplierQuantity, supplierLeadTime, supplierStatusLocked };
  validatePatch(data);
  if (Object.values(data).every(v => v === undefined)) throw new Error('INVALID_SUPPLIER_EDIT');
  const before = await accountFor(tx, productId, variantId);
  await tx.inventoryAccount.update({ where: { id: before.id }, data });
  const after = await recomputeAccountFromBatches(tx, before.id);
  await syncProductMirror(tx, after);
  await writeAuditLog({ actorId, action: 'inventory.supplier.edit', resource: 'inventory', targetType: 'InventoryAccount',
    targetId: after.id, before, after }, tx);
  return after;
}

export async function syncSupplierInventory(db: PrismaClient | Tx, records: SupplierRecord[], options: Options) {
  const { source, actorId, syncedAt = new Date(), dryRun = false } = options;
  if (typeof source !== 'string' || !source.trim() || source.length > 150 || !Number.isFinite(syncedAt.getTime())) throw new Error('INVALID_SYNC_SOURCE');
  if (!Array.isArray(records) || !records.length || records.length > 10000) throw new Error('INVALID_SYNC_RECORDS');
  const seen = new Set<string>();
  for (const row of records) {
    if (!row || typeof row.brand !== 'string' || !row.brand.trim() || typeof row.catalogNumber !== 'string' ||
        !row.catalogNumber.trim() || !row.supplierStatus) throw new Error('INVALID_SYNC_RECORD');
    validatePatch(row);
    const key = JSON.stringify([row.brand.trim(), row.catalogNumber.trim()]);
    if (seen.has(key)) throw new Error('DUPLICATE_SYNC_RECORD');
    seen.add(key);
  }
  const run = async (tx: Tx) => {
    const result = { dryRun, matchedCount: 0, updatedCount: 0, lockedSkippedCount: 0, unmatchedCount: 0,
      rows: [] as Array<{ brand: string; catalogNumber: string; productId?: string; variantId?: string | null;
        status: 'unmatched' | 'locked' | 'preview' | 'updated'; changes?: SupplierPatch }> };
    for (const row of records) {
      const brand = row.brand.trim();
      const catalogNumber = row.catalogNumber.trim();
      const products = await tx.product.findMany({
        where: { brand, deletedAt: null, OR: [{ catalogNumber }, { variants: { some: { catalogNumber } } }] },
        select: { id: true, catalogNumber: true, variants: { where: { catalogNumber }, select: { id: true } } },
      });
      if (!products.length) {
        result.unmatchedCount++;
        result.rows.push({ brand, catalogNumber, status: 'unmatched' });
      }
      for (const product of products) {
        const ids: (string | null)[] = product.variants.map(v => v.id);
        if (product.catalogNumber === catalogNumber) ids.push(null);
        for (const variantId of ids) {
          const productId = product.id;
          const identity = { brand, catalogNumber, productId, variantId };
          result.matchedCount++;
          const existing = await tx.inventoryAccount.findFirst({ where: { productId, variantId } });
          if (existing?.supplierStatusLocked) {
            result.lockedSkippedCount++;
            result.rows.push({ ...identity, status: 'locked' });
            continue;
          }
          const changes = { supplierStatus: row.supplierStatus, supplierQuantity: row.supplierQuantity, supplierLeadTime: row.supplierLeadTime };
          if (dryRun) {
            result.rows.push({ ...identity, changes, status: 'preview' });
            continue;
          }
          const before = existing ?? await accountFor(tx, productId, variantId);
          const update = await tx.inventoryAccount.updateMany({ where: { id: before.id, supplierStatusLocked: false },
            data: { ...changes, supplierSyncedAt: syncedAt, supplierSyncSource: source.trim() } });
          if (!update.count) {
            result.lockedSkippedCount++;
            result.rows.push({ ...identity, status: 'locked' });
            continue;
          }
          const after = await recomputeAccountFromBatches(tx, before.id);
          await syncProductMirror(tx, after);
          await writeAuditLog({ actorId, action: 'inventory.supplier.sync', resource: 'inventory', targetType: 'InventoryAccount',
            targetId: after.id, before: existing, after, metadata: { source } }, tx);
          result.updatedCount++;
          result.rows.push({ ...identity, changes, status: 'updated' });
        }
      }
    }
    if (!dryRun) {
      const { matchedCount, updatedCount, lockedSkippedCount, unmatchedCount } = result;
      await writeAuditLog({ actorId, action: 'inventory.supplier.import', resource: 'inventory', targetType: 'InventoryAccount',
        metadata: { source, syncedAt, matchedCount, updatedCount, lockedSkippedCount, unmatchedCount } }, tx);
    }
    return result;
  };
  return '$transaction' in db ? db.$transaction(run, { timeout: 120000 }) : run(db);
}
