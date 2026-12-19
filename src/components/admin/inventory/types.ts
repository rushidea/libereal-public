export type InventoryProduct = {
  id: string;
  catalogNumber: string;
  name: string;
  brand: string;
  category: string | null;
  spec?: string | null;
  salesUnit?: string | null;
};

export type InventoryVariant = {
  id: string;
  catalogNumber: string;
  spec: string;
  salesUnit?: string | null;
};

export const stockModeLabels = {
  own_only: '自有现货',
  hybrid: '双池库存',
  supplier_sync: '厂家同步',
} as const;

export type StockMode = keyof typeof stockModeLabels;

export const ownAlertLabels = {
  all: '全部现货账户',
  expiring_soon: '近效期',
  expired: '已过期',
  low_stock: '低库存',
  reserved: '已锁定',
  inbound: '在途待入库',
} as const;

export type OwnAlert = keyof typeof ownAlertLabels;
export type OwnAlertCounts = Record<OwnAlert, number>;

export type OwnStockAccount = {
  id: string;
  product: InventoryProduct;
  variant: InventoryVariant | null;
  stockMode: StockMode;
  actualQuantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  inboundQuantity: number;
  batchCount: number;
  alerts: Record<'expiring_soon' | 'expired' | 'low_stock' | 'quarantined', boolean>;
};

export type OwnStockList = {
  accounts: OwnStockAccount[];
  alertCounts: OwnAlertCounts;
  page: number;
  pageSize: number;
  total: number;
};
