import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import {
  parsePromotionDefinition,
  promotionSkuKey,
  validatePromotionBindings,
  type PromotionDefinition,
  type PromotionSkuBinding,
} from '@/data/promotion-foundation';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { catalogReferenceCents } from '@/lib/promotion-catalog-pricing';
import { unifiedPromotionRuntimeEnabled } from '@/lib/unified-promotion-config';
import { isSafePublicHttpsDocumentUrl, isSafePublicHttpsImageUrl } from './brain-v2-catalog-helpers';
import { redactBrainV2 } from './brain-v2-redaction';
import { BrainV2Error } from './brain-v2-route';

type Db = Prisma.TransactionClient;

export const PERMANENT_ENTRY_EXPIRY = new Date('2999-12-31T00:00:00.000Z');
export const WECHAT_DRAFT_KEY_PREFIX = 'harness:wechat-draft:';
export const PUBLIC_KB_FAQ_KEY_PREFIX = 'harness:public-kb-faq:';

export const WECHAT_SLUG_RE = /^\d{3,6}-[a-z0-9][a-z0-9-]{0,78}[a-z0-9]$/;
export const PUBLIC_KB_FAQ_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WECHAT_COVER_FILE_RE = /^[a-z0-9._-]+\.(?:png|jpe?g|webp)$/i;
const WECHAT_LOCAL_COVER_PATH_RE = /^\/wechat\/[a-z0-9/_-]+\.(?:png|jpe?g|webp)$/i;
const PROMOTION_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
const PROMOTION_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const PUBLIC_KB_BANNED_TERMS_RE =
  /底价|成本价|拿货价|协议折扣|供方报价|供应商报价|进项票|毛利率|costPrice|supplierUnitPrice|bankAccount|统一社会信用代码|税号/i;
const CHINA_MOBILE_RE = /(?<!\d)(?:\+?86[- \t.]?)?1[3-9]\d(?:[- \t.]?\d{4}){2}(?!\d)/;
const USCC_CODE_RE = /(?<![A-Z0-9])[159Y][1239]\d{6}[0-9A-HJ-NPQRTUWXY]{10}(?![A-Z0-9])/i;
const CN_ID_CARD_RE = /(?<!\d)\d{17}[\dXx](?!\d)/;
const BANK_CARD_SEQ_RE = /(?<!\d)\d{16,19}(?!\d)/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const RAW_URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&*+,;=%]+/gi;
const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function isHighRiskCoupon(coupon: {
  type: string;
  requiresApproval: boolean;
  threshold: number;
  stackable: boolean;
}): boolean {
  return coupon.type === 'unrestricted' || coupon.requiresApproval || !(coupon.threshold > 0) || coupon.stackable;
}

function hasAtMostDecimals(value: number, maxDecimals: number): boolean {
  if (!Number.isFinite(value)) return false;
  const [coeff, expText] = value.toString().toLowerCase().split('e');
  const fractionLen = (coeff.split('.')[1] ?? '').length;
  const exp = Number(expText ?? 0);
  const effectiveScale = Math.max(0, fractionLen - exp);
  return effectiveScale <= maxDecimals;
}

function assertValidLegacyPromotionTypeAndValue(type: string, value: number): void {
  if (type === 'fixed_price') {
    if (!Number.isFinite(value) || value <= 0 || !hasAtMostDecimals(value, 2)) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_VALUE');
    }
    return;
  }
  if (type === 'amount_off') {
    if (!Number.isFinite(value) || value < 0 || !hasAtMostDecimals(value, 2)) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_VALUE');
    }
    return;
  }
  if (type === 'discount_rate') {
    if (!Number.isFinite(value) || value <= 0 || value > 1 || !hasAtMostDecimals(value, 4)) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_VALUE');
    }
    return;
  }
  throw new BrainV2Error(400, 'INVALID_PROMOTION_VALUE');
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validateWechatCoverPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500 || /["'\r\n\0]/.test(trimmed)) {
    throw new BrainV2Error(400, 'INVALID_WECHAT_COVER');
  }
  if (trimmed.includes('..')) {
    throw new BrainV2Error(400, 'INVALID_WECHAT_COVER');
  }
  if (WECHAT_COVER_FILE_RE.test(trimmed) || WECHAT_LOCAL_COVER_PATH_RE.test(trimmed)) {
    return trimmed;
  }
  if (isSafePublicHttpsImageUrl(trimmed)) {
    return trimmed;
  }
  throw new BrainV2Error(400, 'INVALID_WECHAT_COVER');
}

export function validateWechatArticleUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.length > 500 || /["'\r\n\0]/.test(trimmed)) {
    throw new BrainV2Error(400, 'INVALID_WECHAT_URL');
  }
  if (!isSafePublicHttpsDocumentUrl(trimmed)) {
    throw new BrainV2Error(400, 'INVALID_WECHAT_URL');
  }
  return trimmed;
}

export type WechatDraftRecord = {
  slug: string;
  title: string;
  summary: string;
  bodyMarkdown: string;
  cover: string;
  issue: string;
  scheduledDate: string | null;
  publishedDate: string | null;
  wechatUrl: string;
  wechatFirst: boolean;
  updatedBy: string;
  updatedAt: string;
};

export type PublicKbCustomFaqRecord = {
  id: string;
  category: string;
  question: string;
  answer: string;
  published: boolean;
  sortOrder: number;
  updatedBy: string;
  updatedAt: string;
};

export function brainV2PromotionVersion(promo: {
  id: string;
  code: string | null;
  name: string;
  type: string;
  value: number;
  status: string;
  startsAt: Date;
  endsAt: Date;
  priority: number;
  exclusive: boolean;
  ruleVersion: number;
  ruleDefinition: string | null;
  products?: Array<{ productId: string; variantId: string | null; groupKey: string }>;
  catalogSelections?: string | null;
}): string {
  return pricingContentHash({
    subject: 'promotion',
    id: promo.id,
    code: promo.code ?? null,
    name: promo.name,
    type: promo.type,
    value: promo.value,
    status: promo.status,
    startsAt: promo.startsAt.toISOString(),
    endsAt: promo.endsAt.toISOString(),
    priority: promo.priority,
    exclusive: promo.exclusive,
    ruleVersion: promo.ruleVersion,
    ruleDefinition: promo.ruleDefinition ?? null,
    products: (promo.products ?? [])
      .map(p => [p.productId, p.variantId ?? null, p.groupKey])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    catalogSelections: promo.catalogSelections ?? null,
  });
}

export function brainV2CouponVersion(coupon: {
  id: string;
  name: string;
  type: string;
  threshold: number;
  discount: number;
  stackable: boolean;
  requiresApproval: boolean;
  approvalStatus: string;
  maxUses: number;
  usedCount: number;
  scopeType: string;
  scopeTargets: string | null;
  validFrom: Date;
  validUntil: Date | null;
}): string {
  return pricingContentHash({
    subject: 'coupon',
    id: coupon.id,
    name: coupon.name,
    type: coupon.type,
    threshold: coupon.threshold,
    discount: coupon.discount,
    stackable: coupon.stackable,
    requiresApproval: coupon.requiresApproval,
    approvalStatus: coupon.approvalStatus,
    maxUses: coupon.maxUses,
    usedCount: coupon.usedCount,
    scopeType: coupon.scopeType,
    scopeTargets: coupon.scopeTargets ?? null,
    validFrom: coupon.validFrom.toISOString(),
    validUntil: coupon.validUntil?.toISOString() ?? null,
  });
}

export function brainV2CouponInstanceVersion(inst: {
  id: string;
  couponId: string;
  code: string;
  userId: string | null;
  status: string;
  issueApprovalStatus: string;
  expiresAt: Date | null;
}): string {
  return pricingContentHash({
    subject: 'coupon_instance',
    id: inst.id,
    couponId: inst.couponId,
    code: inst.code,
    userId: inst.userId ?? null,
    status: inst.status,
    issueApprovalStatus: inst.issueApprovalStatus,
    expiresAt: inst.expiresAt?.toISOString() ?? null,
  });
}

export function brainV2PointsRedemptionVersion(row: {
  id: string;
  userId: string;
  productId: string;
  productName: string;
  pointsCost: number;
  status: string;
  pointsReturned: boolean;
  trackingNumber: string | null;
  adminNote: string | null;
}): string {
  return pricingContentHash({
    subject: 'points_redemption',
    id: row.id,
    userId: row.userId,
    productId: row.productId,
    productName: row.productName,
    pointsCost: row.pointsCost,
    status: row.status,
    pointsReturned: row.pointsReturned,
    trackingNumber: row.trackingNumber ?? null,
    adminNote: row.adminNote ?? null,
  });
}

export function brainV2WechatDraftVersion(slug: string, record: WechatDraftRecord): string {
  return pricingContentHash({
    subject: 'wechat_draft',
    slug,
    title: record.title,
    summary: record.summary,
    bodyMarkdown: record.bodyMarkdown,
    cover: record.cover,
    issue: record.issue,
    scheduledDate: record.scheduledDate,
    publishedDate: record.publishedDate,
    wechatUrl: record.wechatUrl,
    wechatFirst: record.wechatFirst,
  });
}

export function brainV2PublicKbFaqVersion(entry: PublicKbCustomFaqRecord): string {
  return pricingContentHash({
    subject: 'public_kb_faq',
    id: entry.id,
    category: entry.category,
    question: entry.question,
    answer: entry.answer,
    published: entry.published,
    sortOrder: entry.sortOrder,
  });
}

export function brainV2OrderShippingVersion(order: {
  id: string;
  status: string;
  archivedAt: Date | null;
  addressSnapshot: {
    name: string;
    phone: string;
    address: string;
    institution: string | null;
  } | null;
}, dispatchedParcelIds: string[], shipmentIds: string[]): string {
  return pricingContentHash({
    subject: 'order_shipping',
    id: order.id,
    status: order.status,
    archivedAt: order.archivedAt?.toISOString() ?? null,
    addressSnapshot: order.addressSnapshot
      ? {
          name: order.addressSnapshot.name,
          phone: order.addressSnapshot.phone,
          address: order.addressSnapshot.address,
          institution: order.addressSnapshot.institution ?? null,
        }
      : null,
    dispatchedParcelIds: [...dispatchedParcelIds].sort(),
    shipmentIds: [...shipmentIds].sort(),
  });
}

function parseJsonObject<T>(raw: string): T | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}

export async function listWechatDraftRecords(db: Pick<Db, 'transientEntry'>): Promise<WechatDraftRecord[]> {
  const rows = await db.transientEntry.findMany({
    where: { key: { startsWith: WECHAT_DRAFT_KEY_PREFIX } },
    orderBy: { key: 'asc' },
    take: 500,
    select: { key: true, value: true, updatedAt: true },
  });
  const records: WechatDraftRecord[] = [];
  for (const row of rows) {
    const slug = row.key.slice(WECHAT_DRAFT_KEY_PREFIX.length);
    if (!WECHAT_SLUG_RE.test(slug)) continue;
    const obj = parseJsonObject<Partial<WechatDraftRecord>>(row.value);
    if (!obj || typeof obj.title !== 'string') continue;
    records.push({
      slug,
      title: obj.title,
      summary: typeof obj.summary === 'string' ? obj.summary : '',
      bodyMarkdown: typeof obj.bodyMarkdown === 'string' ? obj.bodyMarkdown : '',
      cover: typeof obj.cover === 'string' ? obj.cover : '',
      issue: typeof obj.issue === 'string' ? obj.issue : '',
      scheduledDate: typeof obj.scheduledDate === 'string' && isValidIsoCalendarDate(obj.scheduledDate) ? obj.scheduledDate : null,
      publishedDate: typeof obj.publishedDate === 'string' && isValidIsoCalendarDate(obj.publishedDate) ? obj.publishedDate : null,
      wechatUrl: typeof obj.wechatUrl === 'string' ? obj.wechatUrl : '',
      wechatFirst: typeof obj.wechatFirst === 'boolean' ? obj.wechatFirst : true,
      updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : '',
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : row.updatedAt.toISOString(),
    });
  }
  return records;
}

export async function getWechatDraftRecord(
  db: Pick<Db, 'transientEntry'>,
  slug: string,
): Promise<WechatDraftRecord | null> {
  if (!WECHAT_SLUG_RE.test(slug)) return null;
  const row = await db.transientEntry.findUnique({
    where: { key: `${WECHAT_DRAFT_KEY_PREFIX}${slug}` },
    select: { value: true, updatedAt: true },
  });
  if (!row) return null;
  const obj = parseJsonObject<Partial<WechatDraftRecord>>(row.value);
  if (!obj || typeof obj.title !== 'string') return null;
  return {
    slug,
    title: obj.title,
    summary: typeof obj.summary === 'string' ? obj.summary : '',
    bodyMarkdown: typeof obj.bodyMarkdown === 'string' ? obj.bodyMarkdown : '',
    cover: typeof obj.cover === 'string' ? obj.cover : '',
    issue: typeof obj.issue === 'string' ? obj.issue : '',
    scheduledDate: typeof obj.scheduledDate === 'string' && isValidIsoCalendarDate(obj.scheduledDate) ? obj.scheduledDate : null,
    publishedDate: typeof obj.publishedDate === 'string' && isValidIsoCalendarDate(obj.publishedDate) ? obj.publishedDate : null,
    wechatUrl: typeof obj.wechatUrl === 'string' ? obj.wechatUrl : '',
    wechatFirst: typeof obj.wechatFirst === 'boolean' ? obj.wechatFirst : true,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : row.updatedAt.toISOString(),
  };
}

export async function saveWechatDraftRecord(tx: Db, record: WechatDraftRecord): Promise<void> {
  await tx.transientEntry.upsert({
    where: { key: `${WECHAT_DRAFT_KEY_PREFIX}${record.slug}` },
    create: {
      key: `${WECHAT_DRAFT_KEY_PREFIX}${record.slug}`,
      value: JSON.stringify(record),
      expiresAt: PERMANENT_ENTRY_EXPIRY,
    },
    update: {
      value: JSON.stringify(record),
      expiresAt: PERMANENT_ENTRY_EXPIRY,
    },
  });
}

export function slugifyWechatSuffix(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/^-+|-+$/g, '');
  return cleaned.length >= 2 ? cleaned : 'draft';
}

export async function allocateNextWechatSlug(
  db: Pick<Db, 'transientEntry'>,
  existingRepoSlugs: string[],
  titleHint: string,
): Promise<string> {
  const drafts = await listWechatDraftRecords(db);
  let maxNum = 0;
  for (const slug of [...existingRepoSlugs, ...drafts.map(d => d.slug)]) {
    const match = /^(\d{3,})-/.exec(slug);
    if (match) {
      const n = Number(match[1]);
      if (Number.isSafeInteger(n) && n > maxNum) maxNum = n;
    }
  }
  const next = String(maxNum + 1).padStart(3, '0');
  return `${next}-${slugifyWechatSuffix(titleHint)}`;
}

export const BRAIN_V2_PLACEHOLDER_RE = /\[REDACTED\]|BV2ENTITY[0-9A-F]{12,24}|\[实体\d+\]|【实体\d+】/i;

export function assertPublicKbContentClean(fields: {
  category: string;
  question: string;
  answer: string;
}): void {
  const normalized = `${fields.category}\n${fields.question}\n${fields.answer}`
    .replace(INVISIBLE_CHARS_RE, '')
    .normalize('NFKC');
  if (
    PUBLIC_KB_BANNED_TERMS_RE.test(normalized)
    || BRAIN_V2_PLACEHOLDER_RE.test(normalized)
    || CHINA_MOBILE_RE.test(normalized)
    || USCC_CODE_RE.test(normalized)
    || CN_ID_CARD_RE.test(normalized)
    || BANK_CARD_SEQ_RE.test(normalized)
    || /\bhttp:\/\//i.test(normalized)
  ) {
    throw new BrainV2Error(400, 'PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
  }
  if (redactBrainV2(normalized) !== normalized) {
    throw new BrainV2Error(400, 'PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
  }
  for (const match of normalized.matchAll(EMAIL_RE)) {
    const domain = (match[1] ?? '').toLowerCase();
    if (domain !== 'libereal.cn' && !domain.endsWith('.libereal.cn')) {
      throw new BrainV2Error(400, 'PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
    }
  }
  for (const match of normalized.matchAll(RAW_URL_RE)) {
    const urlStr = match[0].replace(/[.,;:!?]+$/, '');
    if (!isSafePublicHttpsDocumentUrl(urlStr)) {
      throw new BrainV2Error(400, 'PUBLIC_KB_SENSITIVE_CONTENT_BLOCKED');
    }
  }
}

export async function listPublicKbCustomFaqs(
  db: Pick<Db, 'transientEntry'>,
  options?: { includeUnpublished?: boolean },
): Promise<PublicKbCustomFaqRecord[]> {
  const rows = await db.transientEntry.findMany({
    where: { key: { startsWith: PUBLIC_KB_FAQ_KEY_PREFIX } },
    orderBy: { key: 'asc' },
    take: 500,
    select: { key: true, value: true, updatedAt: true },
  });
  const list: PublicKbCustomFaqRecord[] = [];
  for (const row of rows) {
    const id = row.key.slice(PUBLIC_KB_FAQ_KEY_PREFIX.length);
    if (!PUBLIC_KB_FAQ_ID_RE.test(id)) continue;
    const obj = parseJsonObject<Partial<PublicKbCustomFaqRecord>>(row.value);
    if (!obj || typeof obj.category !== 'string' || typeof obj.question !== 'string' || typeof obj.answer !== 'string') {
      continue;
    }
    const published = obj.published !== false;
    if (!options?.includeUnpublished && !published) continue;
    list.push({
      id,
      category: obj.category,
      question: obj.question,
      answer: obj.answer,
      published,
      sortOrder: typeof obj.sortOrder === 'number' && Number.isSafeInteger(obj.sortOrder) ? obj.sortOrder : 100,
      updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : '',
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : row.updatedAt.toISOString(),
    });
  }
  return list.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
}

export async function getPublicKbCustomFaq(
  db: Pick<Db, 'transientEntry'>,
  id: string,
): Promise<PublicKbCustomFaqRecord | null> {
  if (!PUBLIC_KB_FAQ_ID_RE.test(id)) return null;
  const row = await db.transientEntry.findUnique({
    where: { key: `${PUBLIC_KB_FAQ_KEY_PREFIX}${id}` },
    select: { value: true, updatedAt: true },
  });
  if (!row) return null;
  const obj = parseJsonObject<Partial<PublicKbCustomFaqRecord>>(row.value);
  if (!obj || typeof obj.category !== 'string' || typeof obj.question !== 'string' || typeof obj.answer !== 'string') {
    return null;
  }
  return {
    id,
    category: obj.category,
    question: obj.question,
    answer: obj.answer,
    published: obj.published !== false,
    sortOrder: typeof obj.sortOrder === 'number' && Number.isSafeInteger(obj.sortOrder) ? obj.sortOrder : 100,
    updatedBy: typeof obj.updatedBy === 'string' ? obj.updatedBy : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : row.updatedAt.toISOString(),
  };
}

export async function savePublicKbCustomFaq(tx: Db, entry: PublicKbCustomFaqRecord): Promise<void> {
  await tx.transientEntry.upsert({
    where: { key: `${PUBLIC_KB_FAQ_KEY_PREFIX}${entry.id}` },
    create: {
      key: `${PUBLIC_KB_FAQ_KEY_PREFIX}${entry.id}`,
      value: JSON.stringify(entry),
      expiresAt: PERMANENT_ENTRY_EXPIRY,
    },
    update: {
      value: JSON.stringify(entry),
      expiresAt: PERMANENT_ENTRY_EXPIRY,
    },
  });
}

function normalizePromotionCode(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw new BrainV2Error(400, 'INVALID_PROMOTION_CODE');
  const normalized = raw.trim().toUpperCase();
  if (!normalized) return '';
  if (!PROMOTION_CODE_PATTERN.test(normalized)) throw new BrainV2Error(400, 'INVALID_PROMOTION_CODE');
  return normalized;
}

async function findPromotionCodeCollisionTx(tx: Db, code: string, excludeId?: string): Promise<string | null> {
  const rows = excludeId
    ? await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM Promotion WHERE UPPER(code) = ${code} AND id != ${excludeId} LIMIT 1`
    : await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM Promotion WHERE UPPER(code) = ${code} LIMIT 1`;
  return rows[0]?.id ?? null;
}

async function generatePromotionCodeTx(tx: Db, nowMs: number): Promise<string> {
  const d = new Date(nowMs);
  const ymd = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  for (let attempt = 0; attempt < 16; attempt++) {
    const bytes = randomBytes(4);
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += PROMOTION_CODE_CHARS[bytes[i] % PROMOTION_CODE_CHARS.length];
    }
    const candidate = `PROMO-${ymd}-${suffix}`;
    const exists = await findPromotionCodeCollisionTx(tx, candidate);
    if (!exists) return candidate;
  }
  return `PROMO-${ymd}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export type PromotionUpsertDraftInput = {
  promotionId?: string;
  code?: string | null;
  name?: string;
  type?: 'fixed_price' | 'discount_rate' | 'amount_off' | 'rule';
  value?: number;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
  exclusive?: boolean;
  ruleDefinition?: Record<string, unknown> | null;
  products?: PromotionSkuBinding[];
};

const promotionWithProductsInclude = {
  products: { orderBy: [{ productId: 'asc' }, { variantId: 'asc' }, { groupKey: 'asc' }] },
} satisfies Prisma.PromotionInclude;

async function assertValidPromotionBindingsTx(
  tx: Db,
  bindings: PromotionSkuBinding[],
  definition: PromotionDefinition | null,
): Promise<void> {
  if (definition) {
    try {
      validatePromotionBindings(definition, bindings);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'INVALID_PROMOTION_BINDING';
      throw new BrainV2Error(400, code);
    }
  }
  if (new Set(bindings.map(promotionSkuKey)).size !== bindings.length) {
    throw new BrainV2Error(400, 'DUPLICATE_PROMOTION_SKU');
  }
  if (!bindings.length) return;
  const productIds = [...new Set(bindings.map(b => b.productId))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, hazardous: true, deletedAt: true, originalPrice: true },
  });
  const productById = new Map(products.map(p => [p.id, p]));
  const variantIds = [...new Set(bindings.flatMap(b => b.variantId ? [b.variantId] : []))];
  const variants = variantIds.length
    ? await tx.productVariant.findMany({
        where: { id: { in: variantIds } },
        select: { id: true, productId: true, originalPrice: true },
      })
    : [];
  const variantById = new Map(variants.map(v => [v.id, v]));
  for (const binding of bindings) {
    const product = productById.get(binding.productId);
    if (!product || product.hazardous || product.deletedAt) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_PRODUCT');
    }
    if (binding.variantId) {
      const variant = variantById.get(binding.variantId);
      if (!variant || variant.productId !== binding.productId) {
        throw new BrainV2Error(400, 'INVALID_PROMOTION_VARIANT');
      }
    }
  }
}

async function assertNoActiveSkuOverlapTx(
  tx: Db,
  promotionId: string,
  startsAt: Date,
  endsAt: Date,
  bindings: PromotionSkuBinding[],
  isLegacyRule: boolean,
): Promise<void> {
  if (!bindings.length) throw new BrainV2Error(400, 'PROMOTION_PRODUCTS_REQUIRED');
  const productIds = [...new Set(bindings.map(b => b.productId))];
  const targetKeys = new Set(bindings.map(promotionSkuKey));
  const legacyAllVariantProducts = new Set(
    isLegacyRule ? bindings.filter(b => b.variantId === null).map(b => b.productId) : [],
  );
  // Compare startsAt/endsAt in TypeScript because PromotionRepository writes INTEGER ms while Prisma binds ISO TEXT.
  const others = await tx.promotion.findMany({
    where: {
      id: { not: promotionId },
      status: 'active',
      products: { some: { productId: { in: productIds } } },
    },
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      ruleDefinition: true,
      products: { select: { productId: true, variantId: true } },
    },
  });
  const startMs = startsAt.getTime();
  const endMs = endsAt.getTime();
  const targetProductIds = new Set(productIds);
  for (const other of others) {
    if (!(other.startsAt.getTime() < endMs && other.endsAt.getTime() > startMs)) continue;
    const otherIsLegacy = other.ruleDefinition === null;
    for (const p of other.products) {
      if (!targetProductIds.has(p.productId)) continue;
      if (
        targetKeys.has(promotionSkuKey({ productId: p.productId, variantId: p.variantId ?? null }))
        || legacyAllVariantProducts.has(p.productId)
        || (otherIsLegacy && p.variantId === null)
      ) {
        throw new BrainV2Error(409, 'PROMOTION_SKU_CONFLICT');
      }
    }
  }
}

async function freezeCatalogBindingsTx(
  tx: Db,
  bindings: PromotionSkuBinding[],
): Promise<Array<PromotionSkuBinding & { referenceCents: number }>> {
  const productIds = [...new Set(bindings.map(b => b.productId))];
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, originalPrice: true, hazardous: true, deletedAt: true },
  });
  const productById = new Map(products.map(p => [p.id, p]));
  const variantIds = [...new Set(bindings.flatMap(b => b.variantId ? [b.variantId] : []))];
  const variants = variantIds.length
    ? await tx.productVariant.findMany({
        where: { id: { in: variantIds } },
        select: { id: true, productId: true, originalPrice: true },
      })
    : [];
  const variantById = new Map(variants.map(v => [v.id, v]));
  const frozen: Array<PromotionSkuBinding & { referenceCents: number }> = [];
  for (const binding of bindings) {
    const product = productById.get(binding.productId);
    if (!product || product.hazardous || product.deletedAt) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_PRODUCT');
    }
    const variant = binding.variantId ? (variantById.get(binding.variantId) ?? null) : null;
    if (binding.variantId && (!variant || variant.productId !== binding.productId)) {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_VARIANT');
    }
    try {
      const referenceCents = catalogReferenceCents({
        productId: binding.productId,
        productOriginalPrice: product.originalPrice,
        variant: variant ? { id: variant.id, productId: variant.productId, originalPrice: variant.originalPrice } : null,
      });
      frozen.push({ ...binding, referenceCents });
    } catch (error) {
      const code = error instanceof Error ? error.message : 'PROMOTION_CATALOG_PRICE_REQUIRED';
      throw new BrainV2Error(400, code);
    }
  }
  return frozen;
}

export async function upsertPromotionDraftInTx(
  tx: Db,
  input: PromotionUpsertDraftInput,
  actorId: string,
  expectedVersion?: string,
) {
  const before = input.promotionId
    ? await tx.promotion.findUnique({
        where: { id: input.promotionId },
        include: promotionWithProductsInclude,
      })
    : null;
  if (input.promotionId && !before) throw new BrainV2Error(404, 'PROMOTION_NOT_FOUND');

  const beforeSelection = before && before.ruleDefinition?.includes('"catalog"')
    ? await tx.promotionCatalogSelection.findUnique({
        where: { promotionId: before.id },
        select: { selectorsJson: true, frozenJson: true },
      })
    : null;

  let beforeVersion: string | null = null;
  if (before) {
    beforeVersion = brainV2PromotionVersion({
      ...before,
      products: before.products.map(p => ({ productId: p.productId, variantId: p.variantId ?? null, groupKey: p.groupKey })),
      catalogSelections: beforeSelection?.selectorsJson ?? null,
    });
    if (!expectedVersion || beforeVersion !== expectedVersion) {
      throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
    }
    if (before.status === 'ended') throw new BrainV2Error(400, 'PROMOTION_ENDED');
    if (before.status === 'active') throw new BrainV2Error(400, 'PROMOTION_PAUSE_BEFORE_EDIT');
  } else if (expectedVersion !== undefined) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }

  const name = (input.name ?? before?.name ?? '').trim();
  const startsAt = new Date(input.startsAt ?? before?.startsAt.toISOString() ?? '');
  const endsAt = new Date(input.endsAt ?? before?.endsAt.toISOString() ?? '');
  if (!name || name.length > 200 || !Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime()) || startsAt >= endsAt) {
    throw new BrainV2Error(400, 'INVALID_PROMOTION_INPUT');
  }

  let definition: PromotionDefinition | null = null;
  const rawDefinition = input.ruleDefinition !== undefined
    ? input.ruleDefinition
    : before?.ruleDefinition
      ? parseJsonObject<Record<string, unknown>>(before.ruleDefinition)
      : null;
  if (rawDefinition !== null) {
    try {
      definition = parsePromotionDefinition(rawDefinition);
    } catch (error) {
      const code = error instanceof Error ? error.message : 'INVALID_PROMOTION_DEFINITION';
      throw new BrainV2Error(400, code);
    }
  }
  if (before?.ruleDefinition && !definition) {
    throw new BrainV2Error(400, 'INVALID_PROMOTION_DEFINITION');
  }

  const type = definition ? 'rule' : (input.type ?? before?.type ?? '');
  const value = definition ? 0 : (input.value ?? before?.value ?? NaN);
  const priority = input.priority ?? before?.priority ?? 0;
  const exclusive = input.exclusive ?? before?.exclusive ?? true;
  if (!definition) {
    assertValidLegacyPromotionTypeAndValue(type, value);
  }
  if (!Number.isSafeInteger(priority) || priority < -1000 || priority > 1000) {
    throw new BrainV2Error(400, 'INVALID_PROMOTION_PRIORITY');
  }

  const rawBindings: PromotionSkuBinding[] = input.products !== undefined
    ? input.products.map(b => ({
        productId: b.productId.trim(),
        variantId: b.variantId ? b.variantId.trim() : null,
        groupKey: definition ? b.groupKey.trim() : (b.groupKey.trim() || 'main'),
      }))
    : (before?.products ?? []).map(p => ({
        productId: p.productId,
        variantId: p.variantId ?? null,
        groupKey: p.groupKey,
      }));
  await assertValidPromotionBindingsTx(tx, rawBindings, definition);

  const parsedCode = normalizePromotionCode(input.code);
  let code: string | null;
  if (!before) {
    code = parsedCode ? parsedCode : await generatePromotionCodeTx(tx, Date.now());
  } else if (parsedCode === undefined) {
    code = before.code ?? null;
  } else if (parsedCode === '') {
    if (before.code) throw new BrainV2Error(400, 'INVALID_PROMOTION_CODE');
    code = null;
  } else {
    code = parsedCode;
  }
  if (code !== null) {
    const collision = await findPromotionCodeCollisionTx(tx, code, before?.id);
    if (collision) throw new BrainV2Error(409, 'PROMOTION_CODE_CONFLICT');
  }

  const definitionJson = definition ? JSON.stringify(definition) : null;
  if (before) {
    const sortBindings = (list: PromotionSkuBinding[]) => list
      .map(b => JSON.stringify([b.productId, b.variantId ?? null, b.groupKey]))
      .sort();
    const sameCore = before.code === code
      && before.name === name
      && before.type === type
      && before.value === value
      && before.startsAt.getTime() === startsAt.getTime()
      && before.endsAt.getTime() === endsAt.getTime()
      && before.priority === priority
      && before.exclusive === exclusive
      && (before.ruleDefinition ?? null) === definitionJson
      && JSON.stringify(sortBindings(before.products.map(p => ({ productId: p.productId, variantId: p.variantId ?? null, groupKey: p.groupKey }))))
        === JSON.stringify(sortBindings(rawBindings));
    if (sameCore) throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  }

  const status = before ? before.status : 'draft';
  const saved = before
    ? await tx.promotion.update({
        where: { id: before.id },
        data: {
          code,
          name,
          type,
          value,
          status,
          startsAt,
          endsAt,
          priority,
          exclusive,
          ruleDefinition: definitionJson,
          ruleVersion: { increment: 1 },
        },
        include: promotionWithProductsInclude,
      })
    : await tx.promotion.create({
        data: {
          id: randomUUID(),
          code,
          name,
          type,
          value,
          status: 'draft',
          startsAt,
          endsAt,
          priority,
          exclusive,
          createdBy: actorId,
          ruleDefinition: definitionJson,
          ruleVersion: 1,
        },
        include: promotionWithProductsInclude,
      });

  await tx.promotionProduct.deleteMany({ where: { promotionId: saved.id } });
  if (rawBindings.length) {
    await tx.promotionProduct.createMany({
      data: rawBindings.map(b => ({
        id: randomUUID(),
        promotionId: saved.id,
        productId: b.productId,
        variantId: b.variantId,
        groupKey: b.groupKey,
      })),
    });
  }

  let selectorsJson: string | null = null;
  if (definition?.priceBasis === 'catalog') {
    selectorsJson = JSON.stringify(rawBindings);
    await tx.promotionCatalogSelection.upsert({
      where: { promotionId: saved.id },
      create: { promotionId: saved.id, selectorsJson, frozenJson: null },
      update: { selectorsJson, frozenJson: null },
    });
  } else if (before?.ruleDefinition && beforeSelection) {
    await tx.promotionCatalogSelection.deleteMany({ where: { promotionId: saved.id } });
  }

  const afterVersion = brainV2PromotionVersion({
    ...saved,
    products: rawBindings,
    catalogSelections: selectorsJson,
  });

  return {
    created: !before,
    before: before ? { ...before, expectedVersion: beforeVersion } : null,
    after: { ...saved, products: rawBindings, expectedVersion: afterVersion },
    promotion: saved,
    bindings: rawBindings,
    newVersion: afterVersion,
  };
}

export async function setPromotionStatusInTx(
  tx: Db,
  promotionId: string,
  nextStatus: 'draft' | 'active' | 'paused' | 'ended',
  expectedVersion: string,
) {
  const before = await tx.promotion.findUnique({
    where: { id: promotionId },
    include: promotionWithProductsInclude,
  });
  if (!before) throw new BrainV2Error(404, 'PROMOTION_NOT_FOUND');

  const selection = before.ruleDefinition?.includes('"catalog"')
    ? await tx.promotionCatalogSelection.findUnique({
        where: { promotionId: before.id },
        select: { selectorsJson: true, frozenJson: true },
      })
    : null;
  const bindings: PromotionSkuBinding[] = before.products.map(p => ({
    productId: p.productId,
    variantId: p.variantId ?? null,
    groupKey: p.groupKey,
  }));
  const beforeVersion = brainV2PromotionVersion({
    ...before,
    products: bindings,
    catalogSelections: selection?.selectorsJson ?? null,
  });
  if (beforeVersion !== expectedVersion) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  if (before.status === 'ended') throw new BrainV2Error(400, 'PROMOTION_ENDED');
  if (before.status === nextStatus) throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');

  let definition: PromotionDefinition | null = null;
  if (before.ruleDefinition) {
    try {
      definition = parsePromotionDefinition(JSON.parse(before.ruleDefinition));
    } catch {
      throw new BrainV2Error(400, 'INVALID_PROMOTION_DEFINITION');
    }
  }

  let nextSelectorsJson = selection?.selectorsJson ?? null;
  if (nextStatus === 'active') {
    if (!definition) {
      assertValidLegacyPromotionTypeAndValue(before.type, before.value);
    }
    await assertValidPromotionBindingsTx(tx, bindings, definition);
    if (!bindings.length) throw new BrainV2Error(400, 'PROMOTION_PRODUCTS_REQUIRED');
    if (definition?.priceBasis === 'catalog') {
      if (!unifiedPromotionRuntimeEnabled()) {
        throw new BrainV2Error(503, 'PROMOTION_CATALOG_RUNTIME_NOT_READY');
      }
      if (selection?.selectorsJson) {
        const parsedSel = (() => {
          try { return JSON.parse(selection.selectorsJson) as unknown; } catch { return null; }
        })();
        if (Array.isArray(parsedSel) && parsedSel.some(s => s && typeof s === 'object' && 'allVariants' in s)) {
          throw new BrainV2Error(409, 'PROMOTION_SELECTION_REFRESH_REQUIRED');
        }
      }
      const frozen = await freezeCatalogBindingsTx(tx, bindings);
      nextSelectorsJson = JSON.stringify(bindings);
      await tx.promotionCatalogSelection.upsert({
        where: { promotionId: before.id },
        create: { promotionId: before.id, selectorsJson: nextSelectorsJson, frozenJson: JSON.stringify(frozen) },
        update: { selectorsJson: nextSelectorsJson, frozenJson: JSON.stringify(frozen) },
      });
    }
    await assertNoActiveSkuOverlapTx(tx, before.id, before.startsAt, before.endsAt, bindings, !definition);
  }

  const updated = await tx.promotion.update({
    where: { id: before.id },
    data: {
      status: nextStatus,
      ruleVersion: { increment: 1 },
    },
    include: promotionWithProductsInclude,
  });
  const afterVersion = brainV2PromotionVersion({
    ...updated,
    products: bindings,
    catalogSelections: nextSelectorsJson,
  });
  return {
    before: { id: before.id, status: before.status, ruleVersion: before.ruleVersion, expectedVersion: beforeVersion },
    after: { id: updated.id, status: updated.status, ruleVersion: updated.ruleVersion, expectedVersion: afterVersion },
    promotion: updated,
    touchedActive: before.status === 'active' || nextStatus === 'active',
    newVersion: afterVersion,
  };
}
