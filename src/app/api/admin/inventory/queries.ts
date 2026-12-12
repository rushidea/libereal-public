import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { compareBatches, effectivePool, eligible, initialStock } from '@/lib/inventory';

const product = { select: { id: true, catalogNumber: true, name: true, brand: true, category: true } };
const variant = { select: { id: true, catalogNumber: true, spec: true } };
const ninetyDays = 90 * 86400000;
function paging(params: URLSearchParams) {
  const number = (key: string, fallback: number) => {
    const value = Number(params.get(key));
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
  };
  const page = Math.min(10000000, number('page', 1));
  const pageSize = Math.min(100, number('pageSize', number('limit', 25)));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export async function transactions(params: URLSearchParams) {
  const { page, pageSize, skip } = paging(params);
  const where = {
    inventoryAccountId: params.get('accountId') || undefined, type: params.get('type') || undefined,
    orderId: params.get('orderId') || undefined, account: { product: { deletedAt: null } },
  };
  const [rows, total] = await prisma.$transaction([
    prisma.inventoryTransaction.findMany({ where, include: { batch: { select: { batchNumber: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: pageSize }),
    prisma.inventoryTransaction.count({ where }),
  ]);
  return { page, pageSize, total, transactions: rows.map(({ batch, ...row }) => ({ ...row, batchNumber: batch?.batchNumber ?? null })) };
}

export async function accountDetail(id: string, params: URLSearchParams) {
  const account = await prisma.inventoryAccount.findFirst({ where: { id, product: { deletedAt: null } }, include: { product, variant, batches: true } });
  if (!account) return null;
  const now = new Date();
  const history = await transactions(params);
  return { ...effectivePool(account, now), transactions: history.transactions, transactionTotal: history.total,
    batches: account.batches.sort(compareBatches).map(b => ({
      ...b, availableQuantity: eligible(b, now) ? b.quantity - b.reservedQuantity : 0,
      expiryStatus: !b.expiryDate ? 'undated' : b.expiryDate < now ? 'expired'
        : b.expiryDate.getTime() <= now.getTime() + ninetyDays ? 'expiring_soon' : 'valid',
    })) };
}

// Calculate alerts before LIMIT, including lots that expired since the last write.
export async function ownInventory(params: URLSearchParams) {
  const { page, pageSize, skip } = paging(params);
  const now = new Date();
  const search = params.get('search')?.trim().toLowerCase() || '';
  const alert = params.get('alert') || 'all';
  const alerts = {
    all: Prisma.sql`1`, expired: Prisma.sql`expired`, expiring_soon: Prisma.sql`soon`,
    low_stock: Prisma.sql`free <= 5`, reserved: Prisma.sql`reservedQuantity > 0`, inbound: Prisma.sql`inboundQuantity > 0`,
  };
  if (!Object.hasOwn(alerts, alert)) throw new Error('INVALID_ALERT');
  const filter = alerts[alert as keyof typeof alerts];
  const query = Prisma.sql`WITH lots AS (
    SELECT *, CASE WHEN typeof(expiryDate) IN ('integer','real') THEN expiryDate
      ELSE ROUND((julianday(expiryDate)-2440587.5)*86400000) END AS expires FROM InventoryBatch
  ), totals AS (
    SELECT a.id, a.updatedAt, a.inboundQuantity, a.reservedQuantity,
      MAX(CASE WHEN b.quantity>0 AND b.expires<${now.getTime()} THEN 1 ELSE 0 END) AS expired,
      MAX(CASE WHEN b.quantity>0 AND b.expires BETWEEN ${now.getTime()} AND ${now.getTime()+ninetyDays} THEN 1 ELSE 0 END) AS soon,
      CASE WHEN COUNT(b.id)=0 THEN a.availableQuantity ELSE MAX(0,
        SUM(CASE WHEN b.status='active' AND (b.expiryDate IS NULL OR b.expires>=${now.getTime()})
          THEN b.quantity ELSE b.reservedQuantity END) - a.reservedQuantity) END AS free
    FROM InventoryAccount a JOIN Product p ON p.id=a.productId
    LEFT JOIN ProductVariant v ON v.id=a.variantId LEFT JOIN lots b ON b.inventoryAccountId=a.id
    WHERE p.deletedAt IS NULL ${search ? Prisma.sql`AND (instr(lower(p.name),${search}) OR instr(lower(p.brand),${search})
      OR instr(lower(p.catalogNumber),${search}) OR instr(lower(v.catalogNumber),${search})
      OR EXISTS (SELECT 1 FROM InventoryBatch s WHERE s.inventoryAccountId=a.id AND instr(lower(s.batchNumber),${search})))` : Prisma.empty}
    GROUP BY a.id
  )`;
  return prisma.$transaction(async tx => {
    const [counts] = await tx.$queryRaw<Array<Record<string, bigint>>>`${query} SELECT COUNT(*) AS "all",
      COUNT(*) FILTER (WHERE expired) AS expired, COUNT(*) FILTER (WHERE soon) AS expiring_soon,
      COUNT(*) FILTER (WHERE free<=5) AS low_stock, COUNT(*) FILTER (WHERE reservedQuantity>0) AS reserved,
      COUNT(*) FILTER (WHERE inboundQuantity>0) AS inbound FROM totals`;
    const alertCounts = Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value)]));
    const ids = await tx.$queryRaw<{id:string}[]>`${query} SELECT id FROM totals WHERE ${filter} ORDER BY updatedAt DESC, id LIMIT ${pageSize} OFFSET ${skip}`;
    const rows = await tx.inventoryAccount.findMany({ where: { id: { in: ids.map(row => row.id) } },
      include: { product, variant, batches: { select: { status: true, expiryDate: true, quantity: true, reservedQuantity: true } } } });
    const accounts = ids.map(({ id }) => {
      const { batches, ...account } = effectivePool(rows.find(row => row.id === id)!, now);
      return { ...account, batchCount: batches.length };
    });
    return { page, pageSize, total: alertCounts[alert], alertCounts, accounts };
  });
}

export async function supplierInventory(params: URLSearchParams) {
  const { page, pageSize, skip } = paging(params);
  const brand = params.get('brand');
  const category = params.get('category');
  const status = params.get('supplierStatus') || params.get('status');
  const mode = params.get('stockMode');
  const locked = params.get('locked');
  const search = params.get('search')?.trim().toLowerCase();
  if (locked && !['true', 'false', '1', '0'].includes(locked)) throw new Error('INVALID_LOCK');
  const sku = Prisma.sql`WITH sku AS (
    SELECT id AS productId, NULL AS variantId, catalogNumber FROM Product
    UNION ALL SELECT productId, id, catalogNumber FROM ProductVariant
  )`;
  const query = Prisma.sql`FROM sku s JOIN Product p ON p.id=s.productId
    LEFT JOIN InventoryAccount a ON a.productId=s.productId AND a.variantId IS s.variantId
    WHERE p.deletedAt IS NULL
    ${brand ? Prisma.sql`AND p.brand=${brand}` : Prisma.empty}
    ${category ? Prisma.sql`AND p.category=${category}` : Prisma.empty}
    ${status ? Prisma.sql`AND COALESCE(a.supplierStatus,'in_stock')=${status}` : Prisma.empty}
    ${mode ? Prisma.sql`AND COALESCE(a.stockMode,CASE WHEN p.stockQuantity<0 THEN 'supplier_sync' ELSE 'own_only' END)=${mode}` : Prisma.empty}
    ${locked ? Prisma.sql`AND COALESCE(a.supplierStatusLocked,0)=${Number(locked === 'true' || locked === '1')}` : Prisma.empty}
    ${search ? Prisma.sql`AND (instr(lower(p.name),${search}) OR instr(lower(p.catalogNumber),${search}) OR instr(lower(s.catalogNumber),${search}))` : Prisma.empty}`;
  return prisma.$transaction(async tx => {
    const [count] = await tx.$queryRaw<{total:bigint}[]>`${sku} SELECT COUNT(*) AS total ${query}`;
    const rows = await tx.$queryRaw<Array<{productId:string; variantId:string|null; stockQuantity:number}>>`
      ${sku} SELECT s.productId,s.variantId,p.stockQuantity ${query} ORDER BY p.brand,p.id,s.variantId LIMIT ${pageSize} OFFSET ${skip}`;
    const products = await tx.product.findMany({ where: { id: { in: rows.map(r => r.productId) } }, select: product.select });
    const variants = await tx.productVariant.findMany({ where: { id: { in: rows.flatMap(r => r.variantId ? [r.variantId] : []) } }, select: variant.select });
    const accounts = await tx.inventoryAccount.findMany({ where: { OR: rows.map(({ productId, variantId }) => ({ productId, variantId })) } });
    return { page, pageSize, total: Number(count.total), accounts: rows.map(({ productId, variantId, stockQuantity }) => ({
      ...(accounts.find(a => a.productId === productId && a.variantId === variantId) ?? {
        id: null, productId, variantId, ...initialStock(stockQuantity), supplierLeadTime: null,
        supplierStatusLocked: false, supplierSyncedAt: null, supplierSyncSource: null,
      }),
      product: products.find(p => p.id === productId), variant: variants.find(v => v.id === variantId) ?? null,
    })) };
  });
}
