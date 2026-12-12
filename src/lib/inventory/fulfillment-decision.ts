export const stockModes = ['supplier_sync', 'hybrid', 'own_only'] as const;
export const supplierStatuses = ['in_stock', 'limited', 'out_of_stock', 'inquiry'] as const;

export type Pool = {
  stockMode: string;
  availableQuantity: number;
  supplierStatus: string;
  supplierQuantity: number | null;
  supplierLeadTime?: string | null;
};

type Lot = { status: string; expiryDate: Date | null; quantity: number; reservedQuantity: number };
export function eligible(batch: Pick<Lot, 'status' | 'expiryDate'>, now: Date) {
  return batch.status === 'active' && (!batch.expiryDate || batch.expiryDate >= now);
}

export function batchTotals(account: { reservedQuantity: number; batches: Lot[] }, now = new Date()) {
  let actualQuantity = 0;
  let reserved = account.reservedQuantity;
  for (const batch of account.batches) {
    if (eligible(batch, now)) actualQuantity += batch.quantity;
    else reserved -= batch.reservedQuantity;
  }
  return { actualQuantity, availableQuantity: Math.max(0, actualQuantity - Math.max(0, reserved)) };
}

export const poolSelect = {
  stockMode: true, availableQuantity: true, supplierStatus: true, supplierQuantity: true,
  supplierLeadTime: true, reservedQuantity: true,
  batches: { select: { status: true, expiryDate: true, quantity: true, reservedQuantity: true } },
} as const;
export const productPool = { where: { variantId: null }, select: poolSelect, take: 1 };
export const variantPool = { select: poolSelect, take: 1 };

export function effectivePool<T extends Pool & { reservedQuantity: number; batches: Lot[] }>(account: T, now = new Date()) {
  return account.batches?.length ? { ...account, ...batchTotals(account, now) } : account;
}

export function decideFulfillment(pool: Pool) {
  const own = pool.stockMode === 'supplier_sync' ? 0 : Math.max(0, pool.availableQuantity);
  const supplier = pool.stockMode !== 'own_only' && ['in_stock', 'limited'].includes(pool.supplierStatus)
    ? pool.supplierQuantity : 0;
  const capacity = supplier === null ? null : own + Math.max(0, supplier);
  return { own, capacity, inStock: capacity === null || capacity > 0 };
}

export function splitQuantity(pool: Pool, quantity: number) {
  const { own, capacity } = decideFulfillment(pool);
  if (capacity !== null && quantity > capacity) return null;
  const reserved = Math.min(own, quantity);
  return { reserved, supplierBackorderQty: quantity - reserved };
}

export function initialStock(stockQuantity: number) {
  const quantity = Math.max(0, stockQuantity);
  return {
    stockMode: stockQuantity < 0 ? 'supplier_sync' : 'own_only', supplierStatus: 'in_stock',
    actualQuantity: quantity, availableQuantity: quantity, supplierQuantity: null,
  };
}

// Keep only customer-facing fields. Never serialize raw accounts, locks or batches.
export function storefrontStock(account: Pool & { reservedQuantity: number; batches: Lot[] }) {
  const pool = effectivePool(account);
  const { own, inStock } = decideFulfillment(pool);
  return {
    inStock, stockQuantity: own, stockMode: pool.stockMode, availableQuantity: own,
    supplierStatus: pool.supplierStatus, supplierQuantity: pool.supplierQuantity,
    supplierLeadTime: pool.supplierLeadTime,
  };
}
