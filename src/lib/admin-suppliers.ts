import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { brandDescriptions } from '@/data/brands';
import {
  brandMatchKey,
  formatBrandDiscountKey,
  loadCatalogBrandKeys,
  normalizeBrandToken,
} from '@/lib/discount-brand-catalog';
import {
  findParentBrandConflicts,
  findParentBrandsWithSubBrands,
  formatParentBrandConflictError,
} from '@/lib/discount-brand-cost';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { redactBrainV2 } from '@/lib/harness-tools/brain-v2-redaction';

export const SUPPLIER_READ_PERMISSIONS = ['purchases.read', 'pricing.read', 'finance.read', 'inquiries.read'] as const;
export const SUPPLIER_WRITE_PERMISSIONS = ['purchases.write', 'pricing.write'] as const;
export const SUPPLIER_TYPES = ['manufacturer', 'authorized_agent', 'distributor', 'platform'] as const;
export const SUPPLIER_STATUSES = ['active', 'inactive'] as const;
export const SUPPLY_SCOPES = ['full', 'partial'] as const;
export const PROCUREMENT_MODES = ['quote_outreach', 'protocol_stock_check', 'portal_self_service'] as const;
export type ProcurementMode = (typeof PROCUREMENT_MODES)[number];
export const COST_TAX_BASES = ['included', 'excluded'] as const;

export const PROCUREMENT_MODE_LABELS: Record<ProcurementMode, string> = {
  quote_outreach: '常规询价（QQ/邮件）',
  protocol_stock_check: '协议核货（仅问库存与交期）',
  portal_self_service: '官网账号直采（免询价）',
};

export const SUPPLIER_TYPE_LABELS: Record<string, string> = {
  manufacturer: '原厂',
  authorized_agent: '授权代理',
  distributor: '经销商',
  platform: '科研平台',
};

const SUB_BRAND_SEPARATOR = ' > ';

export function canReadSuppliers(permissions: readonly string[]): boolean {
  return SUPPLIER_READ_PERMISSIONS.some((key) => permissions.includes(key));
}

export function canWriteSuppliers(permissions: readonly string[]): boolean {
  return SUPPLIER_WRITE_PERMISSIONS.some((key) => permissions.includes(key));
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const SECRET_QUERY_PARAM_RE = /^(?:token|access_token|refresh_token|api[-_]?key|key|secret|password|pwd|pass|auth|cookie|session|sid|jwt|signature|sig)$/i;

function hasSecretUrlParam(parsed: URL): boolean {
  for (const [k] of parsed.searchParams.entries()) {
    if (SECRET_QUERY_PARAM_RE.test(k)) return true;
  }
  if (parsed.hash && /(?:^|[#&?])(?:token|access_token|refresh_token|api[-_]?key|secret|password|pwd|auth|cookie|session|jwt)=/i.test(parsed.hash)) {
    return true;
  }
  return false;
}

export function isSafePublicHttpsUrl(value: string): boolean {
  if (redactBrainV2(value) !== value) return false;
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:'
      && !parsed.username
      && !parsed.password
      && !hasSecretUrlParam(parsed)
      && host.includes('.')
      && !host.endsWith('.')
      && !/^\d+(?:\.\d+){3}$/.test(host)
      && !host.startsWith('[')
      && !host.includes(':')
      && !/^(?:localhost|0\.|127\.|10\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.0\.|192\.168\.|198\.1[89]\.|2(?:2[4-9]|[3-9]\d)\.)/i.test(host)
      && !/\.(?:local|internal|localhost|lan|intranet|home|arpa|onion)$/i.test(host)
    );
  } catch {
    return false;
  }
}

export function normalizeProcurementMode(raw: unknown): ProcurementMode {
  return typeof raw === 'string' && (PROCUREMENT_MODES as readonly string[]).includes(raw)
    ? (raw as ProcurementMode)
    : 'quote_outreach';
}

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || null : v === undefined ? undefined : v === null ? null : v),
    z.string().max(max).nullable().optional(),
  );

const optionalHttpUrl = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() || null : v === undefined ? undefined : v === null ? null : v),
  z.string().max(1000).refine(isSafeHttpUrl, '仅允许 http:// 或 https:// 链接').nullable().optional(),
);

const optionalHttpsPublicUrl = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() || null : v === undefined ? undefined : v === null ? null : v),
  z.string().max(1000).refine(isSafePublicHttpsUrl, '直采商城网址仅允许不含账号密码或敏感参数的公网 https:// 域名链接').nullable().optional(),
);

const optionalDate = z.preprocess(
  (v) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'INVALID_DATE' : v;
    if (typeof v === 'string') {
      const parsed = new Date(v);
      return Number.isNaN(parsed.getTime()) ? 'INVALID_DATE' : parsed;
    }
    return 'INVALID_DATE';
  },
  z.date().nullable().optional(),
);

export const supplierInputSchema = z.object({
  name: z.string().trim().min(1, '供应商名称不能为空').max(160),
  code: optionalText(64),
  supplierType: z.enum(SUPPLIER_TYPES).default('distributor'),
  status: z.enum(SUPPLIER_STATUSES).default('active'),
  region: optionalText(120),
  websiteUrl: optionalHttpUrl,
  paymentTerms: optionalText(200),
  notes: optionalText(2000),
});

const agreementBaseSchema = z.object({
  isPrimary: z.boolean().default(false),
  priorityOrder: z.number().int().min(1).max(99).default(1),
  status: z.enum(SUPPLIER_STATUSES).default('active'),
  supplyScope: z.enum(SUPPLY_SCOPES).default('full'),
  procurementMode: z.enum(PROCUREMENT_MODES).default('quote_outreach'),
  portalOrderUrl: optionalHttpsPublicUrl,
  scopeNote: optionalText(500),
  regularCostDiscountRate: z.preprocess(
    (v) => (v === '' ? null : v === undefined ? undefined : v === null ? null : Number(v)),
    z.number().gt(0, '日常成本折扣必须大于 0').lte(2, '日常成本折扣不能超过 2').nullable().optional(),
  ),
  costTaxBasis: z.enum(COST_TAX_BASES).optional(),
  costVatRate: z.preprocess(
    (v) => (v === '' ? null : v === undefined ? undefined : v === null ? null : Number(v)),
    z.number().min(0, '税率不能为负').max(1, '税率不能超过 1（如 0.13）').nullable().optional(),
  ),
  catalogVersion: optionalText(120),
  catalogUrl: optionalHttpUrl,
  validFrom: optionalDate,
  validUntil: optionalDate,
  leadTimeNote: optionalText(200),
  paymentTerms: optionalText(200),
  notes: optionalText(2000),
});

function refineAgreementTaxAndDates(
  data: z.infer<typeof agreementBaseSchema>,
  ctx: z.RefinementCtx,
) {
  if (data.costTaxBasis === 'excluded' && data.regularCostDiscountRate != null && data.costVatRate == null) {
    ctx.addIssue({ code: 'custom', path: ['costVatRate'], message: '未税成本折扣必须填写税率（如 0.13）' });
  }
  if (data.validFrom && data.validUntil && data.validUntil.getTime() < data.validFrom.getTime()) {
    ctx.addIssue({ code: 'custom', path: ['validUntil'], message: '失效日期不能早于生效日期' });
  }
}

export const agreementInputSchema = agreementBaseSchema.extend({
  brandKey: z.string().trim().min(1, '品牌或子品牌不能为空').max(200),
}).superRefine(refineAgreementTaxAndDates);

export const agreementBatchInputSchema = agreementBaseSchema.extend({
  brandKeys: z.array(z.string().trim().min(1, '品牌或子品牌不能为空').max(200))
    .min(1, '请至少选择一个品牌或子品牌')
    .max(200, '单次最多批量添加 200 个品牌或子品牌'),
}).superRefine(refineAgreementTaxAndDates);

export function extractParentBrandName(brandKey: string): string {
  const normalized = normalizeBrandToken(brandKey);
  const sepIdx = normalized.indexOf(SUB_BRAND_SEPARATOR);
  return sepIdx > 0 ? normalizeBrandToken(normalized.slice(0, sepIdx)) : normalized;
}

export function payloadContainsCostFields(raw: Record<string, unknown>): boolean {
  return (
    Object.prototype.hasOwnProperty.call(raw, 'regularCostDiscountRate')
    || Object.prototype.hasOwnProperty.call(raw, 'costTaxBasis')
    || Object.prototype.hasOwnProperty.call(raw, 'costVatRate')
  );
}

/**
 * 合并产品库现有品牌/子品牌 + Brand 表活跃品牌 + brands.ts 标准字典，
 * 支持新品牌入库前预建供应商档案，同时严格保留子品牌隔离信息。
 */
export async function loadAvailableSupplierBrandKeys(
  db: Pick<PrismaClient, 'product' | 'brand'>,
): Promise<{
  brandKeys: string[];
  parentBrands: Map<string, string[]>;
  brandIdByName: Map<string, string>;
}> {
  const [catalogKeys, dbBrands] = await Promise.all([
    loadCatalogBrandKeys(db),
    db.brand.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  const seen = new Set<string>();
  const brandKeys: string[] = [];
  const pushKey = (raw: string) => {
    const normalized = normalizeBrandToken(raw);
    if (!normalized) return;
    const mk = brandMatchKey(normalized);
    if (seen.has(mk)) return;
    seen.add(mk);
    brandKeys.push(normalized);
  };

  for (const key of catalogKeys) pushKey(key);
  const brandIdByName = new Map<string, string>();
  for (const brand of dbBrands) {
    brandIdByName.set(brandMatchKey(brand.name), brand.id);
    pushKey(brand.name);
  }
  for (const [brandName, info] of Object.entries(brandDescriptions)) {
    pushKey(brandName);
    for (const sub of info.subBrands ?? []) {
      const composite = formatBrandDiscountKey(brandName, sub.name);
      if (composite.includes(SUB_BRAND_SEPARATOR)) pushKey(composite);
    }
  }

  brandKeys.sort((a, b) => a.localeCompare(b, 'en'));
  const parentBrands = findParentBrandsWithSubBrands(brandKeys);
  return { brandKeys, parentBrands, brandIdByName };
}

export function assertValidAgreementBrandKey(
  rawBrandKey: string,
  availableBrandKeys: string[],
): { ok: true; brandKey: string } | { ok: false; error: string; code: string } {
  const normalized = normalizeBrandToken(rawBrandKey);
  if (!normalized) {
    return { ok: false, error: '品牌或子品牌不能为空', code: 'INVALID_BRAND_KEY' };
  }
  const conflicts = findParentBrandConflicts({ [normalized]: 1 }, availableBrandKeys);
  if (conflicts.length > 0) {
    return {
      ok: false,
      error: formatParentBrandConflictError(conflicts),
      code: 'SUB_BRAND_SEPARATE_REQUIRED',
    };
  }
  const hit = availableBrandKeys.find((key) => brandMatchKey(key) === brandMatchKey(normalized));
  return { ok: true, brandKey: hit ?? normalized };
}

export function redactAgreementCostFields<T extends {
  regularCostDiscountRate: number | null;
  costTaxBasis: string;
  costVatRate: number | null;
}>(agreement: T, canReadCost: boolean): Omit<T, 'regularCostDiscountRate' | 'costTaxBasis' | 'costVatRate'> & Partial<Pick<T, 'regularCostDiscountRate' | 'costTaxBasis' | 'costVatRate'>> {
  if (canReadCost) return agreement;
  const copy = { ...agreement } as Record<string, unknown>;
  delete copy.regularCostDiscountRate;
  delete copy.costTaxBasis;
  delete copy.costVatRate;
  return copy as Omit<T, 'regularCostDiscountRate' | 'costTaxBasis' | 'costVatRate'>;
}

export function isAgreementEffective(
  agreement: {
    status: string;
    validFrom: Date | null;
    validUntil: Date | null;
    supplier?: { status: string } | null;
  },
  now: Date = new Date(),
): boolean {
  if (agreement.status !== 'active') return false;
  if (agreement.supplier && agreement.supplier.status !== 'active') return false;
  if (agreement.validFrom && agreement.validFrom.getTime() > now.getTime()) return false;
  if (agreement.validUntil && agreement.validUntil.getTime() < now.getTime()) return false;
  return true;
}

export async function hasActiveCostBearingPrimaryAgreement(
  db: Pick<PrismaClient, 'supplierBrandAgreement'>,
  brandKey: string,
  excludeAgreementId?: string,
): Promise<boolean> {
  const hit = await db.supplierBrandAgreement.findFirst({
    where: {
      brandKey,
      isPrimary: true,
      status: 'active',
      regularCostDiscountRate: { not: null },
      supplier: { status: 'active' },
      ...(excludeAgreementId ? { id: { not: excludeAgreementId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(hit);
}

export async function supplierHasActiveCostBearingPrimaryAgreement(
  db: Pick<PrismaClient, 'supplierBrandAgreement'>,
  supplierId: string,
): Promise<boolean> {
  const hit = await db.supplierBrandAgreement.findFirst({
    where: {
      supplierId,
      isPrimary: true,
      status: 'active',
      regularCostDiscountRate: { not: null },
    },
    select: { id: true },
  });
  return Boolean(hit);
}

export async function clearOtherPrimaryAgreements(
  tx: Prisma.TransactionClient,
  brandKey: string,
  excludeAgreementId?: string,
): Promise<void> {
  await tx.supplierBrandAgreement.updateMany({
    where: {
      brandKey,
      isPrimary: true,
      status: 'active',
      ...(excludeAgreementId ? { id: { not: excludeAgreementId } } : {}),
    },
    data: { isPrimary: false },
  });
}

export function resolveParentBrandIdsForAgreements(
  brandKeys: readonly string[],
  brandIdByName: Map<string, string>,
): string[] {
  const ids = new Set<string>();
  for (const key of brandKeys) {
    const parent = extractParentBrandName(key);
    const id = brandIdByName.get(brandMatchKey(parent));
    if (id) ids.add(id);
  }
  return [...ids].sort();
}

export { canReadProductCostPrice };
