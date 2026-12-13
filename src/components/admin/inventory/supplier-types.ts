export const supplierStockModes = ['supplier_sync', 'hybrid', 'own_only'] as const;
export type SupplierStockMode = (typeof supplierStockModes)[number];

export const supplierStatuses = ['in_stock', 'limited', 'out_of_stock', 'inquiry'] as const;
export type SupplierStatus = (typeof supplierStatuses)[number];

export type SupplierProductReference = {
  id: string;
  catalogNumber: string;
  name?: string | null;
  brand?: string | null;
  category?: string | null;
  spec?: string | null;
  salesUnit?: string | null;
};

export type SupplierVariantReference = {
  id: string;
  catalogNumber: string;
  spec?: string | null;
  salesUnit?: string | null;
};

/** The JSON shape returned by GET /api/admin/inventory/supplier. */
export type SupplierInventoryRow = {
  id: string | null;
  /** ISO timestamp of the account snapshot, or null when the pool is not initialized. */
  updatedAt: string | null;
  productId: string;
  variantId: string | null;
  stockMode: string;
  supplierStatus: string;
  supplierQuantity: number | null;
  supplierLeadTime: string | null;
  supplierStatusLocked: boolean;
  supplierSyncedAt: string | null;
  supplierSyncSource: string | null;
  actualQuantity?: number;
  availableQuantity?: number;
  reservedQuantity?: number;
  inboundQuantity?: number;
  shippedQuantity?: number;
  product?: SupplierProductReference | null;
  variant?: SupplierVariantReference | null;
};

export type SupplierRecord = {
  brand: string;
  catalogNumber: string;
  supplierStatus: string;
  supplierQuantity?: number | null;
  supplierLeadTime?: string | null;
};

export type SupplierSyncRow = SupplierRecord & {
  productId?: string;
  variantId?: string | null;
  status: 'unmatched' | 'locked' | 'preview' | 'updated';
  operation?: 'create' | 'update';
  before?: {
    supplierStatus?: string | null;
    supplierQuantity?: number | null;
    supplierLeadTime?: string | null;
  } | null;
  changes?: {
    supplierStatus?: string;
    supplierQuantity?: number | null;
    supplierLeadTime?: string | null;
  };
};

export type SupplierSyncResult = {
  dryRun?: boolean;
  matchedCount: number;
  updatedCount: number;
  lockedSkippedCount: number;
  unmatchedCount: number;
  rows: SupplierSyncRow[];
};

export const supplierModeLabels: Record<string, string> = {
  supplier_sync: '厂家同步',
  hybrid: '双池库存',
  own_only: '自有现货',
};

export const supplierStatusLabels: Record<string, string> = {
  in_stock: '有货',
  limited: '库存有限',
  out_of_stock: '缺货',
  inquiry: '询价',
};

export const supplierSyncStatusLabels: Record<SupplierSyncRow['status'], string> = {
  unmatched: '未匹配',
  locked: '已锁定，跳过',
  preview: '待更新',
  updated: '已更新',
};

export function formatSupplierQuantity(value: number | null | undefined): string {
  return value == null ? '不限量' : value.toLocaleString('zh-CN');
}
export function formatSupplierDate(value: string | null | undefined): string {
  if (!value) return '尚未同步';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '时间未知';
  return new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

export function rowCatalogNumber(row: SupplierInventoryRow): string {
  return row.variant?.catalogNumber || row.product?.catalogNumber || row.productId;
}

export function rowSpec(row: SupplierInventoryRow): string {
  return row.variant?.spec || row.product?.spec || row.variant?.salesUnit || row.product?.salesUnit || '';
}
