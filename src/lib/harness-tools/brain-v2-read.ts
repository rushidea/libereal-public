import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { formatOrderPaymentMethod, isPostDeliveryPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';
import { isSafePublicHttpsUrl, loadAvailableSupplierBrandKeys, normalizeProcurementMode, type ProcurementMode } from '@/lib/admin-suppliers';
import { listLetterContacts, type LetterContact } from '@/lib/business-letter-contacts';
import { brandMatchKey, formatBrandDiscountKey } from '@/lib/discount-brand-catalog';
import { orderItemView } from '@/lib/commerce-records';
import { isAdminEmail } from '@/lib/auth-helpers';
import { userSearch } from '@/lib/admin-user-query';
import { creditLimitForAccount, evaluatePostDeliveryCredit, retentionProgress, spend24mByUser } from '@/lib/customer-credit';
import { TIERS } from '@/lib/discount';
import { type FinanceWorkspace, type InvoiceTrigger, financeQueueAttention, invoiceStatus } from '@/lib/finance-workspace';
import { hasEncryptedInvoiceFile } from '@/lib/invoice-storage';
import { ORDER_APPROVAL_INCLUDE, merchantOrderApprovalPreview } from '@/lib/order-approval';
import { jsonObject } from '@/lib/order-catalog-repricing';
import { requiresPaidAlipayRefund } from '@/lib/order-domain';
import { receivableOccupiesCredit } from '@/lib/order-finance-access';
import { isFullyPaidByBluePointsOrder, requiresOrderInvoice } from '@/lib/order-invoice';
import { alipayReceiptWhere, alipayReconciliationCount } from '@/lib/payment-concurrency';
import { resolveTaxInclusiveUnitCostCents } from '@/lib/points-tier-engine';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { prisma } from '@/lib/prisma';
import { purchaseWorkspace, previewPurchaseDraftRequirements } from '@/lib/purchase-orders';
import { loadPurchaseLines, loadPurchaseOrderSource } from '@/lib/purchase-source';
import { positiveCents } from '@/lib/purchase-terms';
import { effectiveInquiryStatus } from '@/lib/quote-expiry';
import { recordedSupplierOffers, supplierQuoteReviewView } from '@/lib/supplier-quote-review';
import { getFinanceSnapshotForBrainV2, readMonitorFinanceSummary } from './business-finance';
import { previewMerchantApprovalForHarness } from './business-order-pricing';
import { hashInventoryAccountSnapshot, hashProductSnapshot } from './brain-v2-catalog-helpers';
import { brainV2OrderShippingVersion } from './brain-v2-wave3-helpers';
import { previewInquiryQuoteForHarness } from './inquiry-tools-service';
import { brainV2BrandId, brainV2Id, brainV2PageNumber, brainV2Pagination, brainV2ProductId, brainV2QueryText, BrainV2Error } from './brain-v2-route';
import { brainV2Privacy } from './brain-v2-redaction';
import { computeInquiryWorkbenchProjection, computeOrderWorkbenchProjection } from './brain-v2-v4-contract';

const CUSTOMER_INVOICE_TRIGGER_WAITING_REASONS: Record<InvoiceTrigger, string> = {
  delivered: '等待客户签收后开票（物流签收后自动放行）',
  dispatched: '等待订单全部发货后开票',
  accepted: '等待确认接单后开票',
  paid: '等待客户付清货款后开票',
  manual: '等待经办人核验书面约定后开票',
};

export function computeCustomerInvoiceEligibility(financeView: FinanceWorkspace, asOfMs = Date.now()) {
  const eligibleExistingPlans = Number.isFinite(asOfMs)
    ? financeView.invoicePlans.filter(p =>
        p.side === 'customer'
        && !p.closed
        && p.readyAt !== null
        && Number.isFinite(Date.parse(p.readyAt))
        && Date.parse(p.readyAt) <= asOfMs
        && (p.issuableCents ?? 0) > 0)
    : [];
  const maxExistingPlanIssuableCents = eligibleExistingPlans.reduce((max, p) => Math.max(max, p.issuableCents ?? 0), 0);
  const newPlanScopeId = financeView.customerInvoiceScopes.length === 1 && financeView.principalCents === 0
    ? financeView.customerInvoiceScopes[0].id
    : null;
  const plannedUnscoped = financeView.invoicePlans
    .filter(p => p.side === 'customer' && p.invoiceScopeId === null)
    .reduce((sum, p) => sum + p.usedCents + p.scheduledRemainingCents, 0);
  const rawNewPlanRoomCents = newPlanScopeId !== null
    ? Math.max(0, financeView.customerInvoiceScopes[0]?.roomCents ?? 0)
    : Math.max(0, financeView.principalCents - plannedUnscoped);
  const defaultDeliveredAt = financeView.shipmentDates?.delivered ?? null;
  const defaultDeliveredReady = Boolean(
    defaultDeliveredAt
    && Number.isFinite(Date.parse(defaultDeliveredAt))
    && Date.parse(defaultDeliveredAt) <= asOfMs,
  );
  const newPlanRoomCents = newPlanScopeId !== null
    ? rawNewPlanRoomCents
    : (defaultDeliveredReady ? rawNewPlanRoomCents : 0);
  const remainingInvoiceableCents = Math.max(maxExistingPlanIssuableCents, newPlanRoomCents);
  return {
    eligibleExistingPlans,
    maxExistingPlanIssuableCents,
    newPlanScopeId,
    rawNewPlanRoomCents,
    defaultDeliveredAt,
    defaultDeliveredReady,
    newPlanRoomCents,
    remainingInvoiceableCents,
  };
}

export function describeCustomerInvoiceCondition(financeView: FinanceWorkspace, asOfMs = Date.now()) {
  const customerPlans = financeView.invoicePlans.filter(p => p.side === 'customer');
  const activePlans = customerPlans.filter(p => !p.closed && p.scheduledRemainingCents > 0);
  const customerInvoicedCents = customerPlans.reduce((sum, p) => sum + p.usedCents, 0);
  const eligibility = computeCustomerInvoiceEligibility(financeView, asOfMs);
  const shipmentDates = {
    dispatched: financeView.shipmentDates?.dispatched ?? null,
    delivered: financeView.shipmentDates?.delivered ?? null,
  };

  if (activePlans.length > 0) {
    const triggers = [...new Set(activePlans.map(p => p.trigger as InvoiceTrigger))];
    const effectiveTrigger: InvoiceTrigger = triggers[0] ?? 'delivered';
    const satisfied = eligibility.eligibleExistingPlans.length > 0;
    const readyAt = eligibility.eligibleExistingPlans[0]?.readyAt ?? activePlans.map(p => p.readyAt).find(Boolean) ?? null;
    return {
      source: 'plan' as const,
      effectiveTrigger,
      triggers,
      activePlanId: activePlans.length === 1 ? activePlans[0].id : null,
      activePlanCount: activePlans.length,
      satisfied,
      readyAt,
      waitingReason: satisfied ? null : CUSTOMER_INVOICE_TRIGGER_WAITING_REASONS[effectiveTrigger],
      shipmentDates,
    };
  }

  if (financeView.principalCents > 0 && customerInvoicedCents >= financeView.principalCents) {
    const lastPlan = customerPlans.at(-1);
    const effectiveTrigger: InvoiceTrigger = (lastPlan?.trigger as InvoiceTrigger) ?? 'delivered';
    return {
      source: (customerPlans.length > 0 ? 'plan' : 'default') as 'plan' | 'default',
      effectiveTrigger,
      triggers: [effectiveTrigger],
      activePlanId: null,
      activePlanCount: 0,
      satisfied: true,
      readyAt: lastPlan?.readyAt ?? eligibility.defaultDeliveredAt,
      waitingReason: null,
      shipmentDates,
    };
  }

  const satisfied = eligibility.newPlanScopeId !== null
    ? eligibility.rawNewPlanRoomCents > 0
    : eligibility.defaultDeliveredReady;
  return {
    source: 'default' as const,
    effectiveTrigger: 'delivered' as const,
    triggers: ['delivered'] as InvoiceTrigger[],
    activePlanId: null,
    activePlanCount: 0,
    satisfied,
    readyAt: eligibility.defaultDeliveredAt,
    waitingReason: satisfied ? null : '默认签收后开票，等待物流签收确认',
    shipmentDates,
  };
}

const NEGATIVE_CREDIT_TERMS_RE = /(?:(?:不|非|无|未|拒|拒绝|禁止|不可|不能|不予|不提供|不支持|不允许|不接受|不适用|暂停|取消|停止|终止)[\s0-9天日个月季度A-Za-z\u4e00-\u9fa5]{0,12}(?:月结|账期|挂账|货到付款|签收后付款))|(?:(?:月结|账期|挂账|货到付款|签收后付款)[\s0-9天日个月季度A-Za-z\u4e00-\u9fa5]{0,12}(?:(?:已|被|已被)?\s*(?:取消|暂停|停止|终止|关闭|失效|禁用|驳回|拒绝|不适用|不支持|不允许|不可用?)|(?:未|未获|未经|不|不予)\s*(?:批准|通过|允许|支持|同意)))|预付|款到发货|先款后货|现结|现款|全款发货|款清发货/u;
const POSITIVE_CREDIT_TERMS_RE = /月结|账期|挂账|货到付款|签收后付款/u;

export function isMonthlyCreditTermsText(value: string | null | undefined): boolean {
  const text = (value ?? '').trim().replace(/(?:无需|无须|不用|不需|免|非)\s*预付(?:款)?/gu, ' ').trim();
  if (!text || NEGATIVE_CREDIT_TERMS_RE.test(text)) return false;
  return POSITIVE_CREDIT_TERMS_RE.test(text);
}

type Db = Prisma.TransactionClient;
type Page = { page: number; limit: number };
const workflowLimit = 500;
const relatedLimit = 2_000;
const matchLimit = 100;
const searchVariantLimit = 10;
const recent = [{ createdAt: 'desc' }, { id: 'asc' }] as const;
const variantsByCatalogNumber = [{ catalogNumber: 'asc' }, { id: 'asc' }] as const;
const optionalSearch = { q: brainV2QueryText.optional() };

export const brainV2SearchQuery = z.strictObject({ ...brainV2Pagination, q: brainV2QueryText });
export const brainV2UsersQuery = z.strictObject({
  ...brainV2Pagination,
  q: z.string().trim().max(120).default(''),
  approvalStatus: z.enum(['all', 'pending', 'approved', 'rejected']).default('all'),
  registrationStage: z.enum(['all', 'email_verified', 'formal']).default('all'),
  frozen: z.enum(['all', 'true', 'false']).default('all'),
  deactivated: z.enum(['all', 'active', 'deactivated']).default('active'),
  overdue: z.enum(['all', 'true', 'false']).default('all'),
});
export const brainV2DetailQuery = z.strictObject(brainV2Pagination);
export const brainV2CatalogQuery = z.strictObject({
  ...brainV2Pagination, ...optionalSearch, brand: brainV2QueryText.optional(),
  brandId: brainV2BrandId.optional(), catalogNumber: brainV2QueryText.optional(), productId: brainV2ProductId.optional(),
  variantQ: brainV2QueryText.optional(), variantPage: brainV2PageNumber(1_000).optional(), variantLimit: brainV2PageNumber(100).optional(),
}).refine(input => Boolean(input.productId) || input.variantQ === undefined
  && input.variantPage === undefined && input.variantLimit === undefined);
export const brainV2SuppliersQuery = z.strictObject({
  ...brainV2Pagination, ...optionalSearch, brandId: brainV2BrandId.optional(),
  brand: brainV2QueryText.optional(), company: brainV2QueryText.optional(),
});

function take(page: Page) {
  return { take: page.limit + 1, skip: (page.page - 1) * page.limit };
}

function resultPage<T>(rows: T[], page: Page, offsetApplied = true) {
  const start = offsetApplied ? 0 : (page.page - 1) * page.limit;
  return { page: page.page, limit: page.limit, rows: rows.slice(start, start + page.limit), hasMore: rows.length > start + page.limit };
}

function bounded(counts: number[], maximum: number) {
  if (counts.some(count => count > maximum)) throw new BrainV2Error(422, 'BRAIN_V2_SOURCE_LIMIT');
}

function toPositiveCents(yuan: number | null | undefined): number | null {
  if (typeof yuan !== 'number' || !Number.isFinite(yuan) || yuan <= 0) return null;
  const cents = Math.round(yuan * 100);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

async function loadCatalogUnitCostMap(
  tx: Db,
  entries: ReadonlyArray<{ lineId: string; productId: string | null; variantId: string | null }>,
): Promise<Map<string, number | null>> {
  const productIds = [...new Set(entries.flatMap(entry => (entry.productId ? [entry.productId] : [])))];
  const variantIds = [...new Set(entries.flatMap(entry => (entry.variantId ? [entry.variantId] : [])))];
  const [products, variants] = await Promise.all([
    productIds.length
      ? tx.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, price: true, promotionalPrice: true, costPrice: true, costTaxBasis: true, costVatRate: true },
        })
      : Promise.resolve([]),
    variantIds.length
      ? tx.productVariant.findMany({
          where: { id: { in: variantIds } },
          select: { id: true, productId: true, price: true, promotionalPrice: true, costPrice: true, baseQuantity: true, costTaxBasis: true, costVatRate: true },
        })
      : Promise.resolve([]),
  ]);
  const byProduct = new Map(products.map(product => [product.id, product]));
  const byVariant = new Map(variants.map(variant => [variant.id, variant]));
  const out = new Map<string, number | null>();
  for (const entry of entries) {
    const product = entry.productId ? byProduct.get(entry.productId) : undefined;
    const rawVariant = entry.variantId ? byVariant.get(entry.variantId) : undefined;
    const variant = rawVariant && (!entry.productId || rawVariant.productId === entry.productId) ? rawVariant : undefined;
    const effectiveProductPrice = product?.promotionalPrice && product.promotionalPrice > 0 ? product.promotionalPrice : product?.price;
    const effectiveVariantPrice = variant?.promotionalPrice && variant.promotionalPrice > 0 ? variant.promotionalPrice : variant?.price;
    out.set(entry.lineId, resolveTaxInclusiveUnitCostCents({
      variantId: entry.variantId,
      productCostCents: toPositiveCents(product?.costPrice),
      variantCostCents: toPositiveCents(variant?.costPrice),
      productPriceCents: toPositiveCents(effectiveProductPrice),
      variantPriceCents: toPositiveCents(effectiveVariantPrice),
      variantBaseQuantity: variant?.baseQuantity ?? 1,
      allowSamePriceParentFallback: true,
      costTaxBasis: variant?.costTaxBasis ?? product?.costTaxBasis ?? null,
      costVatRate: variant?.costVatRate ?? product?.costVatRate ?? null,
    }));
  }
  return out;
}

const customerSelect = {
  id: true, name: true, email: true, phone: true, institution: true, department: true,
  institutionType: true, institutionName: true, institutionUnit: true, institutionFacility: true,
  school: true, college: true, major: true, piLab: true, affiliatedLab: true,
  advisorName: true, advisorPhone: true, tier: true, discountRate: true, brandDiscounts: true,
  researchGroupMembership: { select: { group: { select: { id: true, name: true, status: true } } } },
} satisfies Prisma.UserSelect;
const organizationSelect = { id: true, name: true, status: true } satisfies Prisma.OrganizationSelect;
const brandSelect = { id: true, name: true, isActive: true, defaultDiscountRate: true } satisfies Prisma.BrandSelect;
const productSelect = {
  id: true, catalogNumber: true, name: true, brand: true, subBrand: true, brandRecordId: true,
  category: true, subcategory: true, type: true, spec: true, salesUnit: true,
  isListed: true, imageUrl: true,
  target: true, host: true, cloneNumber: true, purity: true, concentration: true,
  storageTemp: true, storageBuffer: true, casNumber: true,
  specificity: true, productUsage: true, speciesReactivity: true, speciesPredicted: true,
  applications: true, reactivity: true, pmids: true, cofaUrl: true, sdsUrl: true,
  price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true,
  pricingMode: true, leadTime: true, inStock: true, stockQuantity: true, costPrice: true,
  costTaxBasis: true, costVatRate: true, updatedAt: true,
  description: true, brandRecord: { select: brandSelect },
} satisfies Prisma.ProductSelect;
const publicProductSelect = {
  id: true, catalogNumber: true, name: true, brand: true, category: true, spec: true, salesUnit: true,
  price: true, originalPrice: true, promotionalPrice: true, pricingMode: true,
} satisfies Prisma.ProductSelect;
const variantSelect = {
  id: true, catalogNumber: true, spec: true, salesUnit: true, packageType: true, isActive: true,
  baseQuantity: true, price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true,
  costPrice: true, costTaxBasis: true, costVatRate: true,
} satisfies Prisma.ProductVariantSelect;

function customerSearch(contains: string): Prisma.UserWhereInput {
  const match = { contains };
  return { OR: [
    { id: match }, { name: match }, { email: match }, { phone: match }, { institution: match }, { department: match },
    { institutionName: match }, { institutionUnit: match }, { institutionFacility: match }, { school: match },
    { college: match }, { piLab: match }, { affiliatedLab: match }, { advisorName: match },
    { researchGroupMembership: { group: { name: match } } },
  ] };
}

function productSearch(contains: string): Prisma.ProductWhereInput {
  const match = { contains };
  return { OR: [
    { id: match }, { name: match }, { brand: match }, { subBrand: match }, { catalogNumber: match },
    { brandRecord: { name: match } }, { variants: { some: { catalogNumber: match } } },
  ] };
}

export type BrainV2SupplyMeta = {
  supplierId: string | null;
  supplierStatus: 'active' | 'inactive' | 'unlinked';
  agreements: Array<{
    brandKey: string;
    isPrimary: boolean;
    priorityOrder: number;
    supplyScope: 'full' | 'partial';
    procurementMode: ProcurementMode;
    portalOrderUrl: string | null;
  }>;
};

type ContactWithSupplyMeta = ReturnType<typeof contactResult> & { supplyMeta?: BrainV2SupplyMeta };

export function brainV2ContactVersion(contact?: Pick<LetterContact, 'id' | 'revision'>) {
  return pricingContentHash({ subject: 'supplier_contact', id: contact?.id ?? null, revision: contact?.revision ?? 0 });
}

export function brainV2SupplierProfileVersion(
  supplier: {
    id: string; name: string; code: string | null; supplierType: string; status: string;
    region: string | null; websiteUrl: string | null; paymentTerms: string | null; notes: string | null; updatedAt: Date;
  } | null,
  agreements: ReadonlyArray<{
    id: string; brandKey: string; isPrimary: boolean; priorityOrder: number; status: string;
    supplyScope: string; procurementMode?: string; portalOrderUrl?: string | null; scopeNote: string | null; regularCostDiscountRate: number | null;
    costTaxBasis: string; costVatRate: number | null; catalogVersion: string | null; catalogUrl: string | null;
    validFrom: Date | null; validUntil: Date | null; leadTimeNote: string | null; paymentTerms: string | null;
    notes: string | null; updatedAt: Date;
  }> = [],
  contacts: ReadonlyArray<Pick<LetterContact, 'id' | 'revision'>> = [],
) {
  if (!supplier) return pricingContentHash({ subject: 'supplier_profile', id: null });
  return pricingContentHash({
    subject: 'supplier_profile',
    id: supplier.id,
    name: supplier.name,
    code: supplier.code,
    supplierType: supplier.supplierType,
    status: supplier.status,
    region: supplier.region,
    websiteUrl: supplier.websiteUrl,
    paymentTerms: supplier.paymentTerms,
    notes: supplier.notes,
    updatedAt: supplier.updatedAt.toISOString(),
    agreements: [...agreements]
      .sort((a, b) => a.brandKey.localeCompare(b.brandKey, 'en') || a.id.localeCompare(b.id))
      .map(a => ({
        id: a.id, brandKey: a.brandKey, isPrimary: a.isPrimary, priorityOrder: a.priorityOrder, status: a.status,
        supplyScope: a.supplyScope, procurementMode: normalizeProcurementMode(a.procurementMode), portalOrderUrl: a.portalOrderUrl ?? null,
        scopeNote: a.scopeNote, regularCostDiscountRate: a.regularCostDiscountRate,
        costTaxBasis: a.costTaxBasis, costVatRate: a.costVatRate, catalogVersion: a.catalogVersion, catalogUrl: a.catalogUrl,
        validFrom: a.validFrom?.toISOString() ?? null, validUntil: a.validUntil?.toISOString() ?? null,
        leadTimeNote: a.leadTimeNote, paymentTerms: a.paymentTerms, notes: a.notes, updatedAt: a.updatedAt.toISOString(),
      })),
    contacts: [...contacts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(c => ({ id: c.id, revision: c.revision })),
  });
}

export function brainV2OrderInvoiceVersion(order: {
  id: string; status: string; archivedAt: Date | null; paymentMethod: string | null;
  invoiceTitle: string | null; invoiceTaxId: string | null;
}) {
  return pricingContentHash({
    subject: 'order_invoice',
    id: order.id,
    status: order.status,
    archivedAt: order.archivedAt?.toISOString() ?? null,
    paymentMethod: order.paymentMethod,
    invoiceTitle: order.invoiceTitle,
    invoiceTaxId: order.invoiceTaxId,
  });
}

export function brainV2OrganizationVersion(org: {
  id: string; name: string; pendingName: string | null; status: string; ownerUserId: string; updatedAt: Date;
}) {
  return pricingContentHash({
    subject: 'organization',
    id: org.id,
    name: org.name,
    pendingName: org.pendingName,
    status: org.status,
    ownerUserId: org.ownerUserId,
    updatedAt: org.updatedAt.toISOString(),
  });
}

export function brainV2ResearchGroupVersion(
  group: { id: string; name: string; status: string; locked: boolean; updatedAt: Date } | null,
  fallbackId?: string,
) {
  if (!group) return pricingContentHash({ subject: 'research_group', id: fallbackId ?? null, status: 'discarded' });
  return pricingContentHash({
    subject: 'research_group',
    id: group.id,
    name: group.name,
    status: group.status,
    locked: group.locked,
    updatedAt: group.updatedAt.toISOString(),
  });
}

function contactResult(contact: LetterContact, supplyMeta?: BrainV2SupplyMeta) {
  return {
    ...contact,
    ...brainV2Privacy('business_sensitive', 'supplier_contact'),
    expectedVersion: brainV2ContactVersion(contact),
    ...(supplyMeta ? { supplyMeta } : {}),
  };
}

/**
 * 附加纯结构化 supplyMeta（严格不含 paymentTerms、cost、discountRate 或自由文本），
 * 避免误触发 Harness privacy-gateway 的 requiresOffline() 断网规则；
 * 且绝不改动 brainV2ContactVersion 哈希输入。
 */
function rankSupplyMeta(meta: BrainV2SupplyMeta | undefined, targetBrandKey?: string | null): [number, number] {
  if (!meta || meta.supplierStatus !== 'active') return [2, 999];
  const targetMatch = targetBrandKey ? brandMatchKey(targetBrandKey) : null;
  const matching = targetMatch
    ? meta.agreements.find(a => brandMatchKey(a.brandKey) === targetMatch)
    : meta.agreements.find(a => a.isPrimary);
  if (!matching) return [1, 999];
  return [matching.isPrimary ? 0 : 1, matching.priorityOrder];
}

function sortContactsForBrandKey(contacts: ContactWithSupplyMeta[], targetBrandKey?: string | null): ContactWithSupplyMeta[] {
  return [...contacts].sort((a, b) => {
    const sa = rankSupplyMeta(a.supplyMeta, targetBrandKey);
    const sb = rankSupplyMeta(b.supplyMeta, targetBrandKey);
    return sa[0] - sb[0] || sa[1] - sb[1];
  });
}

async function attachSupplyMetaAndSort(
  tx: Db,
  contacts: LetterContact[],
  targetBrandKey?: string | null,
): Promise<ContactWithSupplyMeta[]> {
  if (!contacts.length) return [];
  const supplierIds = [...new Set(contacts.map(c => c.supplierId).filter((id): id is string => Boolean(id)))];
  const suppliers = supplierIds.length
    ? await tx.supplier.findMany({
        where: { id: { in: supplierIds } },
        select: {
          id: true,
          status: true,
          brandAgreements: {
            where: { status: 'active' },
            select: { brandKey: true, isPrimary: true, priorityOrder: true, supplyScope: true, procurementMode: true, portalOrderUrl: true },
            orderBy: [{ isPrimary: 'desc' }, { priorityOrder: 'asc' }, { brandKey: 'asc' }],
          },
        },
      })
    : [];
  const bySupplier = new Map(suppliers.map(s => [s.id, s]));

  const enriched = contacts.map((contact) => {
    const supplier = contact.supplierId ? bySupplier.get(contact.supplierId) : undefined;
    const supplyMeta: BrainV2SupplyMeta = supplier
      ? {
          supplierId: supplier.id,
          supplierStatus: supplier.status === 'active' ? 'active' : 'inactive',
          agreements: supplier.brandAgreements.map(a => ({
            brandKey: a.brandKey,
            isPrimary: a.isPrimary,
            priorityOrder: a.priorityOrder,
            supplyScope: a.supplyScope === 'partial' ? 'partial' : 'full',
            procurementMode: normalizeProcurementMode(a.procurementMode),
            portalOrderUrl: a.portalOrderUrl && isSafePublicHttpsUrl(a.portalOrderUrl) ? a.portalOrderUrl : null,
          })),
        }
      : { supplierId: null, supplierStatus: 'unlinked', agreements: [] };
    return contactResult(contact, supplyMeta);
  });
  return sortContactsForBrandKey(enriched, targetBrandKey);
}

export function readBrainV2Search(input: z.infer<typeof brainV2SearchQuery>) {
  return prisma.$transaction(async tx => {
    const match = { contains: input.q };
    const user = customerSearch(input.q);
    const [inquiries, orders, products, suppliers] = await Promise.all([
      tx.inquiry.findMany({ ...take(input), orderBy: [...recent], where: { OR: [
        { id: match }, { name: match }, { email: match }, { phone: match }, { institution: match }, { department: match },
        { user }, { organization: { name: match } },
        { inquiryItems: { some: { OR: [{ catalogNumber: match }, { name: match }, { metadata: match }] } } },
      ] }, select: { id: true, name: true, email: true, phone: true, institution: true, department: true,
        status: true, ownerScope: true, subtotal: true, createdAt: true, archivedAt: true,
        organization: { select: organizationSelect }, user: { select: customerSelect },
      } }),
      tx.order.findMany({ ...take(input), orderBy: [...recent], where: { OR: [
        { id: match }, { inquiryId: match }, { email: match }, { customer: user }, { organization: { name: match } },
        { researchGroup: { name: match } }, { addressSnapshot: { OR: [{ name: match }, { institution: match }, { phone: match }] } },
        { orderItems: { some: { OR: [{ catalogNumber: match }, { name: match }, { brand: match }] } } },
        { purchaseOrders: { some: { id: match } } },
      ] }, select: { id: true, inquiryId: true, email: true, status: true, ownerScope: true, total: true, createdAt: true,
        archivedAt: true, addressSnapshot: true, organization: { select: organizationSelect },
        researchGroup: { select: { id: true, name: true } }, customer: { select: customerSelect },
      } }),
      tx.product.findMany({ ...take(input), where: { deletedAt: null, ...productSearch(input.q) },
        orderBy: [{ brand: 'asc' }, { catalogNumber: 'asc' }, { id: 'asc' }], select: {
          ...publicProductSelect,
          variants: { where: { catalogNumber: match }, take: searchVariantLimit + 1, orderBy: [...variantsByCatalogNumber],
            select: { id: true, catalogNumber: true, spec: true, price: true, salesUnit: true } },
        } }),
      listLetterContacts(input.q, { page: input.page, limit: input.limit }, tx),
    ]);
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing', 'supplier_contact', 'catalog'),
      inquiries: resultPage(inquiries.map(row => ({ ...row, ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution') })), input),
      orders: resultPage(orders.map(row => ({ ...row, ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution') })), input),
      products: resultPage(products.map(row => {
        const variantsHasMore = row.variants.length > searchVariantLimit;
        const variantQuery = new URLSearchParams({ productId: row.id, variantQ: input.q, variantPage: '2', variantLimit: String(searchVariantLimit) });
        return { ...row, ...brainV2Privacy('public', 'catalog'), variants: row.variants.slice(0, searchVariantLimit), variantsHasMore,
          variantsNextUrl: variantsHasMore ? '/api/internal/harness/v2/read/catalog?' + variantQuery.toString() : null };
      }), input),
      suppliers: { page: input.page, limit: input.limit, rows: suppliers.contacts.map((c) => contactResult(c)), hasMore: suppliers.hasMore },
    };
  });
}

async function brandsByFilter(tx: Db, filter: { brandId?: string; brand?: string }) {
  if (!filter.brand && !filter.brandId) return undefined;
  const rows = await tx.brand.findMany({
    where: { id: filter.brandId, name: filter.brand ? { contains: filter.brand } : undefined },
    select: { id: true }, take: matchLimit + 1, orderBy: { id: 'asc' },
  });
  bounded([rows.length], matchLimit);
  return rows.map(row => row.id);
}

export function readBrainV2Suppliers(input: z.infer<typeof brainV2SuppliersQuery>) {
  return prisma.$transaction(async tx => {
    const brandIds = await brandsByFilter(tx, input);
    const qTerm = input.q?.trim() ?? '';
    const companyTerm = input.company?.trim() ?? '';
    const brandTerm = input.brand?.trim() ?? '';
    let brandIdNames: string[] = [];
    if (input.brandId) {
      const targetBrand = await tx.brand.findUnique({ where: { id: input.brandId }, select: { name: true } });
      brandIdNames = targetBrand ? [targetBrand.name] : ['__no_such_brand__'];
    }
    const supplierAnd: Prisma.SupplierWhereInput[] = [];
    if (qTerm) {
      supplierAnd.push({
        OR: [
          { name: { contains: qTerm } },
          { code: { contains: qTerm } },
          { region: { contains: qTerm } },
        ],
      });
    }
    if (companyTerm) {
      supplierAnd.push({ name: { contains: companyTerm } });
    }
    if (brandTerm) {
      supplierAnd.push({ brandAgreements: { some: { brandKey: { contains: brandTerm } } } });
    }
    if (brandIdNames.length > 0) {
      supplierAnd.push({
        brandAgreements: {
          some: {
            OR: brandIdNames.flatMap(name => [
              { brandKey: name },
              { brandKey: { startsWith: `${name} > ` } },
            ]),
          },
        },
      });
    }
    const supplierWhere: Prisma.SupplierWhereInput = supplierAnd.length > 0 ? { AND: supplierAnd } : {};
    const [contactPage, supplierRows, brandCatalog] = await Promise.all([
      listLetterContacts(input.q, { page: input.page, limit: input.limit, brandIds, company: input.company }, tx),
      tx.supplier.findMany({
        where: supplierWhere,
        skip: (input.page - 1) * input.limit,
        take: input.limit + 1,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        include: { brandAgreements: { orderBy: [{ priorityOrder: 'asc' }, { brandKey: 'asc' }] } },
      }),
      loadAvailableSupplierBrandKeys(tx),
    ]);
    const hasMoreSuppliers = supplierRows.length > input.limit;
    const pagedSuppliers = supplierRows.slice(0, input.limit);
    const linkedContactsBySupplier = new Map<string, LetterContact[]>();
    if (pagedSuppliers.length > 0) {
      await Promise.all(pagedSuppliers.map(async s => {
        const res = await listLetterContacts('', { supplierId: s.id, limit: 50 }, tx);
        linkedContactsBySupplier.set(s.id, res.contacts);
      }));
    }
    const enriched = await attachSupplyMetaAndSort(tx, contactPage.contacts, input.brand ?? null);
    // Do NOT emit paymentTerms, regularCostDiscountRate, costTaxBasis, costVatRate, scopeNote, or notes
    // in Harness read responses: they are RBAC-gated and deterministically trip Privacy Gateway requiresOffline().
    const serializedSuppliers = pagedSuppliers.map(s => {
      const contacts = linkedContactsBySupplier.get(s.id) ?? [];
      return {
        id: s.id,
        name: s.name,
        code: s.code,
        supplierType: s.supplierType,
        status: s.status,
        region: s.region,
        websiteUrl: s.websiteUrl,
        createdAt: s.createdAt.toISOString(),
        updatedAt: s.updatedAt.toISOString(),
        agreements: s.brandAgreements.map(a => ({
          id: a.id,
          brandKey: a.brandKey,
          isPrimary: a.isPrimary,
          priorityOrder: a.priorityOrder,
          status: a.status,
          supplyScope: a.supplyScope,
          procurementMode: normalizeProcurementMode(a.procurementMode),
          portalOrderUrl: a.portalOrderUrl && isSafePublicHttpsUrl(a.portalOrderUrl) ? a.portalOrderUrl : null,
          catalogVersion: a.catalogVersion,
          catalogUrl: a.catalogUrl,
          validFrom: a.validFrom?.toISOString() ?? null,
          validUntil: a.validUntil?.toISOString() ?? null,
          leadTimeNote: a.leadTimeNote,
        })),
        contacts: contacts.map(c => contactResult(c)),
        expectedVersion: brainV2SupplierProfileVersion(s, s.brandAgreements, contacts),
      };
    });
    return {
      ...brainV2Privacy('business_sensitive', 'supplier_contact'),
      createExpectedVersion: brainV2ContactVersion(),
      createSupplierExpectedVersion: brainV2SupplierProfileVersion(null),
      availableBrandKeys: brandCatalog.brandKeys,
      contacts: { page: input.page, limit: input.limit, rows: enriched, hasMore: contactPage.hasMore },
      suppliers: { page: input.page, limit: input.limit, rows: serializedSuppliers, hasMore: hasMoreSuppliers },
    };
  });
}

type CatalogBrand = { id: string; name: string };
async function suppliersForBrands(tx: Db, brands: CatalogBrand[], brandKeyByBrandId?: Map<string, string>) {
  const byBrand = new Map<string, ContactWithSupplyMeta[]>();
  const rawByBrand = new Map<string, LetterContact[]>();
  if (!brands.length) return { byBrand, hasMore: false };
  const { contacts, hasMore } = await listLetterContacts('', { brandIds: brands.map(brand => brand.id), limit: matchLimit }, tx);
  for (const contact of contacts) {
    for (const id of contact.brandIds) {
      const current = rawByBrand.get(id) ?? [];
      current.push(contact);
      rawByBrand.set(id, current);
    }
  }
  await Promise.all(
    [...rawByBrand.entries()].map(async ([id, group]) => {
      byBrand.set(id, await attachSupplyMetaAndSort(tx, group, brandKeyByBrandId?.get(id) ?? null));
    }),
  );
  return { byBrand, hasMore };
}

async function skuInventory(tx: Db, productIds: string[], variantIds?: string[]) {
  if (!productIds.length) return new Map<string, number>();
  const rows = await tx.inventoryAccount.findMany({
    where: { productId: { in: productIds }, ...(variantIds && { OR: [{ variantId: null }, { variantId: { in: variantIds } }] }) },
    select: { productId: true, variantId: true, availableQuantity: true },
    take: relatedLimit + 1, orderBy: { id: 'desc' },
  });
  bounded([rows.length], relatedLimit);
  return new Map(rows.map(row => [row.productId + '/' + (row.variantId ?? ''), row.availableQuantity]));
}

function sellable(stock: Map<string, number>, productId: string, fallback: number | null, variantId?: string | null) {
  const availableQuantity = stock.get(productId + '/' + (variantId ?? '')) ?? stock.get(productId + '/') ?? fallback;
  return { availableQuantity, unlimited: availableQuantity !== null && availableQuantity < 0,
    inStock: availableQuantity === null ? null : availableQuantity !== 0 };
}

export function readBrainV2Catalog(input: z.infer<typeof brainV2CatalogQuery>) {
  return prisma.$transaction(async tx => {
    const rows = await tx.product.findMany({ ...take(input), where: {
      deletedAt: null, brandRecordId: input.brandId, id: input.productId,
      AND: [
        ...(input.q ? [productSearch(input.q)] : []),
        ...(input.brand ? [{ OR: [{ brand: { contains: input.brand } }, { brandRecord: { name: { contains: input.brand } } }] }] : []),
        ...(input.catalogNumber ? [{ OR: [{ catalogNumber: input.catalogNumber }, { variants: { some: { catalogNumber: input.catalogNumber } } }] }] : []),
      ],
    }, orderBy: [{ brand: 'asc' }, { catalogNumber: 'asc' }, { id: 'asc' }], select: productSelect });
    const page = resultPage(rows, input);
    const productIds = page.rows.map(row => row.id);
    const brandNames = [...new Set(page.rows.map(row => row.brandRecord?.name ?? row.brand))];
    const variantPage = input.productId ? { page: input.variantPage ?? 1, limit: input.variantLimit ?? 25 } : undefined;
    const [variants, allVariantsForVersion, images, attributes, inventoryAccounts, registeredBrands, historical] = await Promise.all([
      tx.productVariant.findMany({
        where: { productId: { in: productIds }, catalogNumber: input.variantQ ? { contains: input.variantQ } : undefined },
        select: { ...variantSelect, productId: true }, ...(variantPage ? take(variantPage) : { take: relatedLimit + 1 }),
        orderBy: [...variantsByCatalogNumber],
      }),
      tx.productVariant.findMany({
        where: { productId: { in: productIds } },
        select: {
          id: true, productId: true, catalogNumber: true, spec: true, isActive: true,
          price: true, originalPrice: true, promotionalPrice: true, minimumSalePrice: true,
          costPrice: true, costTaxBasis: true, costVatRate: true,
        },
        orderBy: { id: 'asc' },
        take: relatedLimit + 1,
      }),
      tx.productImage.findMany({
        where: { productId: { in: productIds } },
        select: { id: true, productId: true, url: true, application: true, applicationRaw: true, caption: true, kind: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        take: relatedLimit + 1,
      }),
      tx.productAttribute.findMany({
        where: { productId: { in: productIds } },
        select: { productId: true, key: true, label: true, value: true, normalizedValue: true, unit: true, source: true, sortOrder: true },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
        take: relatedLimit + 1,
      }),
      tx.inventoryAccount.findMany({
        where: { productId: { in: productIds } },
        select: {
          id: true, productId: true, variantId: true, stockMode: true,
          actualQuantity: true, availableQuantity: true, reservedQuantity: true, inboundQuantity: true, updatedAt: true,
          batches: {
            orderBy: [{ expiryDate: 'asc' }, { id: 'asc' }],
            take: 2_001,
            select: {
              id: true, batchNumber: true, status: true, receiptType: true,
              quantity: true, reservedQuantity: true, expiryDate: true, supplierRef: true, receivedAt: true, updatedAt: true,
            },
          },
        },
        take: relatedLimit + 1,
      }),
      tx.brand.findMany({ where: { name: { in: brandNames } }, select: brandSelect }),
      tx.$queryRaw<Array<{ brand: string }>>`
        SELECT DISTINCT n.value AS brand FROM json_each(${JSON.stringify(brandNames)}) n
        WHERE EXISTS (
          SELECT 1 FROM OrderItem oi
          LEFT JOIN Product p ON p.id = oi.productId LEFT JOIN Brand b ON b.id = p.brandRecordId
          WHERE lower(COALESCE(NULLIF(TRIM(oi.brand), ''), b.name, p.brand)) = lower(n.value)
            AND (EXISTS (SELECT 1 FROM PurchaseRequirement r JOIN PurchaseActivity a
              ON a.purchaseOrderId = r.purchaseOrderId AND a.orderId = r.orderId
              WHERE r.orderItemId = oi.id AND a.action = 'register_order')
              OR EXISTS (SELECT 1 FROM PurchaseReplacementLine r JOIN PurchaseActivity a
              ON a.purchaseOrderId = r.purchaseOrderId AND a.orderId = r.orderId
              WHERE r.orderItemId = oi.id AND a.action = 'register_order'))
        )`,
    ]);
    bounded([
      variants.length,
      allVariantsForVersion.length,
      images.length,
      attributes.length,
      inventoryAccounts.length,
      ...inventoryAccounts.map(a => a.batches.length),
    ], relatedLimit);
    const stock = await skuInventory(tx, productIds, variantPage ? variants.map(row => row.id) : undefined);
    const variantsByProduct = Map.groupBy(variants, row => row.productId);
    const versionVariantsByProduct = Map.groupBy(allVariantsForVersion, row => row.productId);
    const imagesByProduct = Map.groupBy(images, row => row.productId);
    const attributesByProduct = Map.groupBy(attributes, row => row.productId);
    const accountByKey = new Map(inventoryAccounts.map(account => [`${account.productId}/${account.variantId ?? ''}`, account]));
    const formatInventoryAccount = (
      inv: typeof inventoryAccounts[number] | null,
      expectedVer: string,
    ) => inv
      ? {
          id: inv.id,
          stockMode: inv.stockMode,
          actualQuantity: inv.actualQuantity,
          availableQuantity: inv.availableQuantity,
          reservedQuantity: inv.reservedQuantity,
          inboundQuantity: inv.inboundQuantity,
          expectedVersion: expectedVer,
          batchesHasMore: inv.batches.length > 100,
          batches: inv.batches.slice(0, 100).map(batch => ({
            id: batch.id,
            batchNumber: batch.batchNumber,
            status: batch.status,
            receiptType: batch.receiptType,
            quantity: batch.quantity,
            reservedQuantity: batch.reservedQuantity,
            expiryDate: batch.expiryDate?.toISOString() ?? null,
            supplierRef: batch.supplierRef,
            receivedAt: batch.receivedAt.toISOString(),
          })),
        }
      : null;
    const brands = new Map(registeredBrands.map(brand => [brand.name, brand]));
    const matched = await suppliersForBrands(tx, registeredBrands);
    const purchasedBrands = new Set(historical.map(row => row.brand));
    return {
      ...brainV2Privacy('business_sensitive', 'catalog', 'commercial_pricing', 'inventory', 'supplier_contact', 'procurement'),
      products: { ...page, rows: page.rows.map(row => {
        const brand = row.brandRecord ?? brands.get(row.brand) ?? null;
        const matches = variantsByProduct.get(row.id) ?? [];
        const pagedVariants = variantPage ? resultPage(matches, variantPage) : null;
        const productBrandKey = formatBrandDiscountKey(row.brand, row.subBrand);
        const productImages = imagesByProduct.get(row.id) ?? [];
        const productAttributes = attributesByProduct.get(row.id) ?? [];
        const versionVariants = versionVariantsByProduct.get(row.id) ?? [];
        const expectedVersion = hashProductSnapshot(row, versionVariants, productImages, productAttributes);
        const inv = accountByKey.get(`${row.id}/`) ?? null;
        const inventoryExpectedVersion = hashInventoryAccountSnapshot(row.id, null, inv, inv?.batches ?? []);
        const { costTaxBasis: _ctb, costVatRate: _cvr, updatedAt: _uAt, ...publicProductRow } = row;
        void _ctb; void _cvr; void _uAt;
        return {
          ...publicProductRow,
          brandRecord: brand,
          expectedVersion,
          inventoryExpectedVersion,
          images: productImages.map(img => ({
            id: img.id,
            url: img.url,
            application: img.application,
            applicationRaw: img.applicationRaw,
            caption: img.caption,
            kind: img.kind,
            sortOrder: img.sortOrder,
          })),
          attributes: productAttributes.map(attr => ({
            key: attr.key,
            label: attr.label,
            value: attr.value,
            normalizedValue: attr.normalizedValue,
            unit: attr.unit,
            source: attr.source,
          })),
          inventoryAccount: formatInventoryAccount(inv, inventoryExpectedVersion),
          stock: sellable(stock, row.id, row.stockQuantity),
          variants: (pagedVariants?.rows ?? matches).map(variant => {
            const vInv = accountByKey.get(`${row.id}/${variant.id}`) ?? null;
            const vInvVersion = hashInventoryAccountSnapshot(row.id, variant.id, vInv, vInv?.batches ?? []);
            const { costTaxBasis: _vctb, costVatRate: _vcvr, ...publicVariant } = variant;
            void _vctb; void _vcvr;
            return {
              ...publicVariant,
              stock: sellable(stock, row.id, row.stockQuantity, variant.id),
              inventoryExpectedVersion: vInvVersion,
              inventoryAccount: formatInventoryAccount(vInv, vInvVersion),
            };
          }),
          ...(pagedVariants && { variantsPage: pagedVariants.page, variantsLimit: pagedVariants.limit, variantsHasMore: pagedVariants.hasMore }),
          hasHistoricalPurchase: purchasedBrands.has(brand?.name ?? row.brand),
          matchedSuppliers: brand ? sortContactsForBrandKey(matched.byBrand.get(brand.id) ?? [], productBrandKey) : [],
          matchedSuppliersHasMore: matched.hasMore,
          availableActions: [
            { action: 'catalog.upsert_product_draft', enabled: true, expectedVersion },
            { action: 'catalog.publish_or_reprice_product', enabled: true, expectedVersion },
            { action: 'inventory.adjust_stock_batch', enabled: true, expectedVersion: inventoryExpectedVersion },
            { action: 'inventory.writeoff_stock_batch', enabled: true, expectedVersion: inventoryExpectedVersion },
          ],
        };
      }) },
    };
  });
}

export async function brainV2InquiryPreview(tx: Db, id: string) {
  const row = await tx.inquiry.findUnique({ where: { id }, select: {
    id: true, email: true, userId: true, name: true, phone: true, institution: true, department: true,
    address: true, organizationId: true, ownerScope: true,
  } });
  if (!row) throw new BrainV2Error(404, 'INQUIRY_NOT_FOUND');
  const counts = await Promise.all([
    tx.inquiryItem.count({ where: { inquiryId: id } }), tx.quote.count({ where: { inquiryId: id } }),
    tx.inquiryFeedback.count({ where: { inquiryId: id } }),
  ]);
  bounded(counts, workflowLimit);
  bounded([await tx.quoteItem.count({ where: { quote: { inquiryId: id } } })], relatedLimit);
  const preview = await previewInquiryQuoteForHarness(id, undefined, tx, { includePricingEvidence: true });
  const priceInputs = preview.pricingEvidence?.map(({ inquiryItemId, snapshot }) => ({
    inquiryItemId, inputs: snapshot?.discountInputsHash, steps: snapshot?.steps,
  }));
  const expectedVersion = pricingContentHash({ subject: 'inquiry_publish', row, version: preview.inquiryVersion,
    previewHash: preview.data.previewHash, priceInputs });
  return { row, preview, expectedVersion };
}

export function readBrainV2Inquiry(id: string, page: Page) {
  return prisma.$transaction(async tx => {
    const { preview, expectedVersion } = await brainV2InquiryPreview(tx, id);
    const now = new Date();
    const [inquiry, lines, quotes, quoteLines, feedback, supplierReview, writtenOffers, convertedOrder, pendingFeedbackCount, pendingPriceNegotiationCount, latestQuote] = await Promise.all([
      tx.inquiry.findUniqueOrThrow({ where: { id }, include: { user: { select: customerSelect }, organization: { select: organizationSelect } } }),
      tx.inquiryItem.findMany({ ...take(page), where: { inquiryId: id }, orderBy: { position: 'asc' } }),
      tx.quote.findMany({ ...take(page), where: { inquiryId: id }, orderBy: { version: 'desc' } }),
      tx.quoteItem.findMany({ ...take(page), where: { quote: { inquiryId: id } }, orderBy: [{ quote: { version: 'desc' } }, { position: 'asc' }] }),
      tx.inquiryFeedback.findMany({ ...take(page), where: { inquiryId: id }, orderBy: [...recent] }),
      supplierQuoteReviewView(tx, id),
      recordedSupplierOffers(tx, id, now),
      tx.order.findFirst({ where: { inquiryId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } }),
      tx.inquiryFeedback.count({ where: { inquiryId: id, handlingStatus: 'pending' } }),
      tx.inquiryFeedback.count({ where: { inquiryId: id, handlingStatus: 'pending', feedbackType: 'price_negotiation' } }),
      tx.quote.findFirst({ where: { inquiryId: id }, orderBy: { version: 'desc' }, select: { status: true, validUntil: true } }),
    ]);
    const catalogCosts = await loadCatalogUnitCostMap(
      tx,
      lines.map(line => {
        const rawVariant = jsonObject(line.metadata).variantId;
        return {
          lineId: line.id,
          productId: line.productId ?? null,
          variantId: typeof rawVariant === 'string' && rawVariant.trim() ? rawVariant.trim() : null,
        };
      }),
    );
    const pricing = new Map(preview.data.lines.map(line => [line.inquiryItemId, line]));
    const pricingBasis = new Map(preview.pricingEvidence?.map(line => [line.inquiryItemId, line.snapshot]));
    const inquiryAvailableActions = [
      { action: 'inquiry.publish_quote', enabled: preview.data.readyToDraft && !preview.data.lineReview.warnings.length, expectedVersion },
      { action: 'inquiry.record_supplier_quote', enabled: !inquiry.archivedAt && inquiry.status !== 'declined' && supplierReview.some(entry => !entry.error), expectedVersion },
    ];
    const effectiveStatus = effectiveInquiryStatus(inquiry.status, latestQuote, now);
    const workbenchProjection = computeInquiryWorkbenchProjection({
      inquiryId: id,
      status: effectiveStatus,
      archivedAt: inquiry.archivedAt,
      userId: inquiry.userId,
      convertedOrderId: convertedOrder?.id ?? null,
      pendingFeedbackCount,
      hasPendingPriceNegotiation: pendingPriceNegotiationCount > 0,
      unresolvedLineCount: preview.data.missingInfo.length,
      hasUnresolvedPricing: inquiry.hasUnresolvedPricing,
      pricedSubtotalYuan: preview.data.pricedSubtotal,
      availableActions: inquiryAvailableActions,
    });
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing', 'inquiry_feedback', 'supplier_quote'),
      inquiry, expectedVersion,
      lines: resultPage(lines.map(line => ({
        ...line,
        catalogUnitCostCents: catalogCosts.get(line.id) ?? null,
        currentPricing: pricing.get(line.id) ?? null,
        pricingBasis: pricingBasis.get(line.id) ?? null,
      })), page),
      quotes: resultPage(quotes, page), quoteLines: resultPage(quoteLines, page), customerFeedback: resultPage(feedback, page),
      supplierWrittenQuotes: resultPage(writtenOffers, page, false), supplierQuoteReview: resultPage(supplierReview, page, false),
      pricing: { subtotal: preview.data.pricedSubtotal, missingReasons: resultPage(preview.data.missingInfo, page, false),
        lineReview: { errors: resultPage(preview.data.lineReview.errors, page, false), warnings: resultPage(preview.data.lineReview.warnings, page, false) },
        catalogRepricingDraft: preview.data.catalogRepricingDraft },
      workbenchProjection,
      availableActions: inquiryAvailableActions,
    };
  }, { timeout: 15_000 });
}

export async function brainV2OrderBounds(tx: Db, id: string) {
  const counts = await Promise.all([
    tx.orderItem.count({ where: { orderId: id } }), tx.orderAdjustment.count({ where: { orderId: id } }),
    tx.paymentAttempt.count({ where: { orderId: id } }), tx.purchaseOrder.count({ where: { orderId: id } }),
    tx.purchaseActivity.count({ where: { orderId: id } }), tx.purchaseReplacementLine.count({ where: { orderId: id } }),
    tx.orderStatusHistory.count({ where: { orderId: id } }), tx.shipmentItem.count({ where: { shipment: { orderId: id } } }),
    tx.fulfillmentParcelLine.count({ where: { parcel: { orderId: id } } }),
    tx.fulfillmentReceipt.count({ where: { parcelLine: { parcel: { orderId: id } } } }),
    tx.creditTransaction.count({ where: { orderId: id } }), tx.financeInvoicePlan.count({ where: { orderId: id } }),
    tx.financeInvoiceAllocation.count({ where: { plan: { orderId: id } } }), tx.financeEvent.count({ where: { orderId: id } }),
    tx.afterSaleEvent.count({ where: { case: { orderId: id } } }), tx.customerCashPosting.count({ where: { orderId: id } }),
  ]);
  bounded(counts, workflowLimit);
}

export async function brainV2OrderAcceptance(tx: Db, id: string) {
  const context = await previewMerchantApprovalForHarness(id, { pilotOrderIds: [] }, {}, null, tx);
  const order = await tx.order.findUniqueOrThrow({ where: { id }, include: ORDER_APPROVAL_INCLUDE });
  const approval = await merchantOrderApprovalPreview(tx, order);
  let paymentEventId: string | null = null;
  const alipay = normalizeOrderPaymentMethod(order.paymentMethod) === 'alipay';
  if (alipay && approval?.action === 'accept_order') {
    const paid = order.paymentAttempts.filter(row => row.provider === 'alipay' && row.status === 'paid'
      && row.paidAt && order.paidAt && row.tradeNo && Math.round(row.amount * 100) === Math.round(order.total * 100));
    const events = await tx.orderEvent.findMany({ where: { orderId: id, type: 'payment_received' },
      take: workflowLimit + 1, select: { id: true, metadata: true }, orderBy: { id: 'asc' } });
    bounded([events.length], workflowLimit);
    if (paid.length === 1) {
      paymentEventId = events.find(event => {
        const metadata = jsonObject(event.metadata);
        return metadata.outTradeNo === paid[0].outTradeNo && metadata.tradeNo === paid[0].tradeNo;
      })?.id ?? null;
    }
  }
  const blockers = [...context.data.blockers];
  if (alipay && approval?.action === 'accept_order' && !paymentEventId) blockers.push('ALIPAY_PAYMENT_EVIDENCE_REQUIRED');
  return { expectedVersion: pricingContentHash({ context: context.objectVersion, paymentEventId }),
    allowed: blockers.length === 0 && approval?.action === 'accept_order',
    approvalVersion: approval?.version, blockers };
}

export async function brainV2PurchaseContext(tx: Db, id: string) {
  const order = await tx.order.findUnique({ where: { id }, select: { id: true, status: true, archivedAt: true, updatedAt: true } });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  const [workspace, orderLines] = await Promise.all([
    purchaseWorkspace(tx, id),
    tx.orderItem.findMany({ where: { orderId: id }, orderBy: { position: 'asc' }, include: {
      inventoryReservation: { select: { quantity: true, fulfilledQuantity: true, releasedQuantity: true, supplierBackorderQty: true,
        account: { select: { actualQuantity: true } },
        batchAllocations: { select: { quantity: true, fulfilledQuantity: true, releasedQuantity: true }, take: workflowLimit + 1 } } },
    } }),
  ]);
  bounded(orderLines.map(line => line.inventoryReservation?.batchAllocations.length ?? 0), workflowLimit);
  const orderLineEntries = orderLines.map(line => {
    const { inventoryReservation, ...item } = line;
    const view = orderItemView(item);
    return { inventoryReservation, item, view };
  });
  const [products, catalogCosts] = await Promise.all([
    tx.product.findMany({
      where: { id: { in: orderLines.flatMap(line => (line.productId ? [line.productId] : [])) } },
      select: { id: true, stockQuantity: true, brand: true, subBrand: true, brandRecordId: true },
    }),
    loadCatalogUnitCostMap(
      tx,
      orderLineEntries.map(({ item, view }) => ({
        lineId: item.id,
        productId: item.productId ?? null,
        variantId: view.variantId ?? null,
      })),
    ),
  ]);
  const byProduct = new Map(products.map(product => [product.id, product]));
  const stock = await skuInventory(tx, products.map(product => product.id));
  const requirements = new Map(workspace.lines.map(row => [row.orderItemId, row]));
  const demand = new Map(workspace.customerRemaining.map(row => [row.orderItemId, row.quantity]));
  const unprepared = new Map((await previewPurchaseDraftRequirements(tx, workspace)).map(row => [row.orderItemId, row]));
  const unpreparedSources = unprepared.size ? await loadPurchaseLines(tx, await loadPurchaseOrderSource(tx, id)) : [];
  const sources = new Map(unpreparedSources.map(source => [source.orderItemId, source]));
  const base = { order, startVersion: workspace.startReview.version,
    manualActivities: workspace.activities.filter(row => row.action === 'harness_manual_in_progress').map(row => row.id) };
  const lines = orderLineEntries.map(({ inventoryReservation, item, view }) => {
    const product = item.productId ? byProduct.get(item.productId) : null;
    const inventory = sellable(stock, item.productId ?? '', product?.stockQuantity ?? null, view.variantId);
    const remainingQuantity = demand.get(item.id) ?? 0;
    const activeQuantity = (reservation: { quantity: number; fulfilledQuantity: number; releasedQuantity: number }) =>
      Math.max(0, reservation.quantity - reservation.fulfilledQuantity - reservation.releasedQuantity);
    const heldQuantity = !inventoryReservation ? 0
      : inventoryReservation.account.actualQuantity < 0
        ? inventoryReservation.batchAllocations.reduce((sum, row) => sum + activeQuantity(row), 0)
        : Math.max(0, activeQuantity(inventoryReservation) - inventoryReservation.supplierBackorderQty);
    const physicallyAvailable = Math.max(0, inventory.availableQuantity ?? 0) + heldQuantity;
    const shortageQuantity = Math.max(0, remainingQuantity - physicallyAvailable);
    const requirement = requirements.get(item.id) ?? null;
    const purchase = workspace.orders.find(row => row.id === requirement?.purchaseOrderId);
    const supplierQuote = requirement?.source.written ?? sources.get(item.id)?.written ?? null;
    let purchaseUnitCostCents: number | null = null;
    let purchaseLinePayableCents: number | null = null;
    let purchaseCoveredQty: number | null = null;
    if (purchase && purchase.commitmentState !== 'supplier_cancelled') {
      const poLine = purchase.lines.find(row => row.orderItemId === item.id);
      if (poLine && (poLine.terms.currency ?? 'CNY') === 'CNY' && (poLine.terms.taxBasis ?? 'included') === 'included') {
        const qty = poLine.source.quantity;
        if (positiveCents(poLine.terms.linePayableCents) && qty > 0) {
          purchaseLinePayableCents = poLine.terms.linePayableCents;
          purchaseUnitCostCents = positiveCents(poLine.terms.unitPriceCents)
            ? poLine.terms.unitPriceCents
            : Math.round(poLine.terms.linePayableCents / qty);
          purchaseCoveredQty = qty;
        } else if (positiveCents(poLine.terms.unitPriceCents) && qty > 0) {
          purchaseUnitCostCents = poLine.terms.unitPriceCents;
          purchaseLinePayableCents = poLine.terms.unitPriceCents * qty;
          purchaseCoveredQty = qty;
        }
      }
    } else if (
      requirement
      && (requirement.terms.currency ?? 'CNY') === 'CNY'
      && requirement.terms.taxBasis === 'included'
      && positiveCents(requirement.terms.unitPriceCents)
    ) {
      const qty = requirement.source.quantity;
      purchaseUnitCostCents = requirement.terms.unitPriceCents;
      purchaseLinePayableCents = positiveCents(requirement.terms.linePayableCents)
        ? requirement.terms.linePayableCents
        : (qty > 0 ? requirement.terms.unitPriceCents * qty : null);
      purchaseCoveredQty = qty > 0 ? qty : null;
    }
    const canCreatePurchase = workspace.eligibility.eligible && !order.archivedAt
      && ['confirmed', 'partially_shipped'].includes(order.status) && shortageQuantity > 0
      && shortageQuantity === remainingQuantity && Boolean(requirement || unprepared.has(item.id))
      && !requirement?.purchaseOrderId && !purchase && supplierQuote?.taxBasis === 'included' && Date.parse(supplierQuote.validUntil) > Date.now();
    const canCreatePurchaseWithAdminApproval = workspace.eligibility.eligible && !order.archivedAt
      && ['confirmed', 'partially_shipped'].includes(order.status) && shortageQuantity > 0
      && shortageQuantity === remainingQuantity && Boolean(requirement || unprepared.has(item.id))
      && !requirement?.purchaseOrderId && !purchase;
    const expectedVersion = pricingContentHash({ subject: 'purchase_line', ...base, item, inventory,
      remainingQuantity, heldQuantity, requirement, supplierQuote, currentPurchase: purchase?.version ?? null });
    return {
      item: view,
      brandName: product?.brand ?? item.brand,
      brandKey: product ? formatBrandDiscountKey(product.brand, product.subBrand) : (item.brand ?? null),
      brandId: product?.brandRecordId ?? null,
      inventory,
      remainingQuantity,
      heldQuantity,
      shortageQuantity,
      requirement,
      supplierQuote,
      catalogUnitCostCents: catalogCosts.get(item.id) ?? null,
      purchaseUnitCostCents,
      purchaseLinePayableCents,
      purchaseCoveredQty,
      expectedVersion,
      canCreatePurchase,
      canCreatePurchaseWithAdminApproval,
    };
  });
  const expectedVersion = pricingContentHash({ subject: 'manual_purchase', ...base, lines: lines.map(line => line.expectedVersion),
    purchases: workspace.orders.map(row => row.version) });
  return { workspace, order, lines, expectedVersion };
}

export async function brainV2FulfillmentWarehouseVersion(tx: Db, orderId: string) {
  const [order, orderItems, parcels, receipts] = await Promise.all([
    tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { status: true, archivedAt: true } }),
    tx.orderItem.findMany({
      where: { orderId },
      orderBy: { position: 'asc' },
      select: {
        id: true, quantity: true, shippedQty: true,
        inventoryReservation: {
          select: {
            quantity: true, fulfilledQuantity: true, releasedQuantity: true, supplierBackorderQty: true,
            account: { select: { actualQuantity: true } },
          },
        },
      },
    }),
    tx.fulfillmentParcel.findMany({
      where: { orderId },
      orderBy: { id: 'asc' },
      select: {
        id: true, route: true, status: true, carrier: true, trackingNumber: true,
        lines: { orderBy: { id: 'asc' }, select: { id: true, orderItemId: true, quantity: true, receivedQuantity: true } },
      },
    }),
    tx.fulfillmentReceipt.findMany({
      where: { parcelLine: { parcel: { orderId } } },
      orderBy: { id: 'asc' },
      select: { id: true, quantity: true, forwardedQuantity: true, releasedQuantity: true },
    }),
  ]);
  return pricingContentHash({
    subject: 'fulfillment_warehouse',
    orderStatus: order.status,
    archivedAt: order.archivedAt?.toISOString() ?? null,
    orderItems,
    parcels,
    receipts,
  });
}

export async function brainV2AfterSaleVersion(tx: Db, caseId: string) {
  const row = await tx.afterSaleCase.findUnique({
    where: { id: caseId },
    select: {
      id: true, orderId: true, orderItemId: true, quantity: true,
      customerState: true, supplierState: true, ownerId: true, revision: true, shortfallId: true,
      events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } },
    },
  });
  if (!row) throw new BrainV2Error(404, 'AFTER_SALE_CASE_NOT_FOUND');
  return pricingContentHash({
    subject: 'after_sale_case',
    id: row.id,
    orderId: row.orderId,
    orderItemId: row.orderItemId,
    quantity: row.quantity,
    customerState: row.customerState,
    supplierState: row.supplierState,
    ownerId: row.ownerId,
    revision: row.revision,
    shortfallId: row.shortfallId,
    eventIds: row.events.map(e => e.id),
  });
}

export function readBrainV2Order(id: string, page: Page) {
  return prisma.$transaction(async tx => {
    const order = await tx.order.findUnique({ where: { id }, include: {
      customer: { select: customerSelect }, organization: { select: organizationSelect },
      researchGroup: { select: { id: true, name: true, status: true } }, addressSnapshot: true, receivable: true,
      inquiry: { select: { id: true, ownerScope: true, organizationId: true, name: true, institution: true, phone: true, address: true } },
    } });
    if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
    await brainV2OrderBounds(tx, id);
    let financeExpectedVersion = '';
    const [purchase, acceptance, credit, payments, pendingAlipayReviewCount, creditEntries, adjustments, statusHistory, shipments, allShipmentIdRows, parcels, parcelLines, receipts,
      allReceipts, allInboundLines, allParcelIds, orderTrackings, fulfillmentWarehouseVersion, afterSales, openAfterSaleCount, saleEvents, finance, financeSnapshot, financialEvents, cashPostings, invoicePlans, invoiceAllocations] = await Promise.all([
      brainV2PurchaseContext(tx, id),
      brainV2OrderAcceptance(tx, id),
      evaluatePostDeliveryCredit(tx, { userId: order.customerId, email: order.email, total: order.total, paymentMethod: order.paymentMethod }),
      tx.paymentAttempt.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.paymentAttempt.count({ where: { orderId: id, ...alipayReceiptWhere } }),
      tx.creditTransaction.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.orderAdjustment.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.orderStatusHistory.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.shipment.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent], include: { items: { orderBy: { id: 'asc' } } } }),
      tx.shipment.findMany({ where: { orderId: id }, select: { id: true, status: true } }),
      tx.fulfillmentParcel.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.fulfillmentParcelLine.findMany({ ...take(page), where: { parcel: { orderId: id } }, orderBy: [{ parcel: { createdAt: 'desc' } }, { id: 'asc' }] }),
      tx.fulfillmentReceipt.findMany({
        ...take(page),
        where: { parcelLine: { parcel: { orderId: id } } },
        orderBy: [{ event: { occurredAt: 'desc' } }, { id: 'asc' }],
        include: {
          parcelLine: { select: { purchaseOrderId: true, orderItemId: true, parcelId: true, productId: true, variantId: true, catalogNumber: true } },
          inventoryBatch: { select: { batchNumber: true, inventoryAccountId: true } },
          event: { select: { occurredAt: true } },
        },
      }),
      tx.fulfillmentReceipt.findMany({
        where: { parcelLine: { parcel: { orderId: id } } },
        select: { id: true, quantity: true, forwardedQuantity: true, releasedQuantity: true },
      }),
      tx.fulfillmentParcelLine.findMany({
        where: { parcel: { orderId: id, route: 'supplier_to_libereal', status: { not: 'exception' } } },
        select: { id: true, quantity: true, receivedQuantity: true },
      }),
      tx.fulfillmentParcel.findMany({
        where: { orderId: id },
        orderBy: { id: 'asc' },
        select: { id: true, route: true, status: true, shipmentId: true },
      }),
      tx.shipmentTracking.findMany({
        where: { orderId: id },
        include: { _count: { select: { nodes: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      brainV2FulfillmentWarehouseVersion(tx, id),
      tx.afterSaleCase.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent],
        include: { events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } } } }),
      tx.afterSaleCase.count({
        where: { orderId: id, NOT: { customerState: 'closed', supplierState: { in: ['resolved', 'no_claim'] } } },
      }),
      tx.afterSaleEvent.findMany({ ...take(page), where: { case: { orderId: id } }, orderBy: [...recent] }),
      readMonitorFinanceSummary(tx, id, new Date(), version => { financeExpectedVersion = version; }),
      getFinanceSnapshotForBrainV2(tx, id),
      tx.financeEvent.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.customerCashPosting.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.financeInvoicePlan.findMany({ ...take(page), where: { orderId: id }, orderBy: [...recent] }),
      tx.financeInvoiceAllocation.findMany({ ...take(page), where: { plan: { orderId: id } },
        orderBy: [{ invoice: { createdAt: 'desc' } }, { id: 'asc' }],
        include: { invoice: { include: { events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { action: true, detail: true } } } } } }),
    ]);
    const brandNames = [...new Set(purchase.lines.flatMap(line => line.brandName ? [line.brandName] : []))];
    const brands = await tx.brand.findMany({ where: { OR: [{ name: { in: brandNames } },
      { id: { in: purchase.lines.flatMap(line => line.brandId ? [line.brandId] : []) } }] }, select: brandSelect });
    const brandKeyById = new Map<string, string>();
    for (const line of purchase.lines) {
      if (line.brandId && line.brandKey) brandKeyById.set(line.brandId, line.brandKey);
    }
    const suppliers = await suppliersForBrands(tx, brands, brandKeyById);
    const { inquiry, ...base } = order;
    const recipient = order.addressSnapshot ?? (inquiry?.ownerScope === order.ownerScope &&
      inquiry.organizationId === order.organizationId ? inquiry : null);
    const receiptRows = receipts.map(row => ({
      id: row.id,
      parcelId: row.parcelLine.parcelId,
      parcelLineId: row.parcelLineId,
      eventId: row.eventId,
      purchaseOrderId: row.parcelLine.purchaseOrderId,
      orderItemId: row.parcelLine.orderItemId,
      productId: row.parcelLine.productId,
      variantId: row.parcelLine.variantId,
      catalogNumber: row.parcelLine.catalogNumber,
      inventoryBatchId: row.inventoryBatchId,
      inventoryAccountId: row.inventoryBatch.inventoryAccountId,
      batchNumber: row.inventoryBatch.batchNumber,
      quantity: row.quantity,
      forwardedQuantity: row.forwardedQuantity,
      releasedQuantity: row.releasedQuantity,
      availableQuantity: Math.max(0, row.quantity - row.forwardedQuantity - row.releasedQuantity),
      receivedAt: row.event.occurredAt.toISOString(),
    }));
    const afterSaleCaseRows = afterSales.map(({ events, ...row }) => ({
      ...row,
      expectedVersion: pricingContentHash({
        subject: 'after_sale_case',
        id: row.id,
        orderId: row.orderId,
        orderItemId: row.orderItemId,
        quantity: row.quantity,
        customerState: row.customerState,
        supplierState: row.supplierState,
        ownerId: row.ownerId,
        revision: row.revision,
        shortfallId: row.shortfallId,
        eventIds: events.map(e => e.id),
      }),
    }));
    const serializeParcelTracking = (t: (typeof orderTrackings)[number]) => ({
      trackingId: t.id,
      carrierCode: t.carrierCode,
      waybillNo: t.waybillNo,
      displayStage: t.displayStage,
      latestRemark: t.latestRemark,
      latestAcceptTime: t.latestAcceptTime ? t.latestAcceptTime.toISOString() : null,
      isFinalStatus: t.isFinalStatus,
      lastSyncAt: t.lastSyncAt ? t.lastSyncAt.toISOString() : null,
      syncFailCount: t.syncFailCount,
      nodeCount: t._count.nodes,
      hasRouteNodes: t._count.nodes > 0,
    });
    const trackingByParcelId = new Map<string, ReturnType<typeof serializeParcelTracking>>();
    const trackingByShipmentId = new Map<string, ReturnType<typeof serializeParcelTracking>>();
    for (const row of orderTrackings) {
      const summary = serializeParcelTracking(row);
      if (row.fulfillmentParcelId) trackingByParcelId.set(row.fulfillmentParcelId, summary);
      if (row.shipmentId) trackingByShipmentId.set(row.shipmentId, summary);
    }
    const shipmentStatusById = new Map(allShipmentIdRows.map(s => [s.id, s.status]));
    const shipmentsWithTracking = shipments.map(shipment => ({
      ...shipment,
      tracking: trackingByShipmentId.get(shipment.id) ?? null,
    }));
    const parcelsWithTracking = parcels.map(parcel => ({
      ...parcel,
      tracking: trackingByParcelId.get(parcel.id) ?? (parcel.shipmentId ? trackingByShipmentId.get(parcel.shipmentId) ?? null : null),
    }));
    const canUpdateParcelTracking = !order.archivedAt && allParcelIds.some(parcel => {
      if (['cancelled', 'delivered', 'completed'].includes(parcel.status)) return false;
      const tracking = trackingByParcelId.get(parcel.id) ?? (parcel.shipmentId ? trackingByShipmentId.get(parcel.shipmentId) : undefined);
      return !(tracking && (tracking.isFinalStatus || tracking.displayStage === 'signed'));
    });
    const canSyncTracking = !order.archivedAt && orderTrackings.some(row => {
      if (!row.isFinalStatus && row.displayStage !== 'signed') return true;
      if (row.direction === 'outbound' && row.displayStage === 'signed' && row.isFinalStatus && row.shipmentId) {
        if (shipmentStatusById.get(row.shipmentId) === 'shipped') return true;
      }
      return false;
    });
    const canInboundReceipt = !order.archivedAt && allInboundLines.some(line => line.receivedQuantity < line.quantity);
    const canWarehouseDispatch = !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status) && (
      allReceipts.some(row => row.quantity - row.forwardedQuantity - row.releasedQuantity > 0)
      || purchase.lines.some(line => line.heldQuantity > 0 && line.remainingQuantity > 0)
    );
    const financeView = financeSnapshot.view;
    const flatSupplierContacts = [...suppliers.byBrand.values()].flat();
    const serializedPurchaseOrders = purchase.workspace.orders.map(({ ledger, ...row }) => {
      const names = [...new Set(
        row.lines.map(l => (l.terms.writtenSupplier || l.terms.supplier || '').trim()).filter(Boolean),
      )];
      const supplierName = names.length === 1 ? names[0] : null;
      const matchingContacts = supplierName
        ? flatSupplierContacts.filter(c => c.companyName.trim() === supplierName)
        : [];
      const uniqueContacts = [...new Map(matchingContacts.map(c => [c.id, c])).values()];
      const matchedContact = uniqueContacts.length === 1 ? uniqueContacts[0] : null;
      const paymentTerms = row.lines.map(l => (l.terms.paymentTerms ?? '').trim()).find(Boolean) ?? null;
      const isMonthlyCredit = row.lines.length > 0 && row.lines.every(l => isMonthlyCreditTermsText(l.terms.paymentTerms));
      return {
        ...row,
        supplierId: matchedContact?.supplyMeta?.supplierId || matchedContact?.id || null,
        supplierContactId: matchedContact?.id ?? null,
        supplierName,
        paymentTerms,
        isMonthlyCredit,
        activityCount: ledger.length,
      };
    });
    const planViewById = new Map(financeView.invoicePlans.map(p => [p.id, p]));
    const serializedInvoicePlans = invoicePlans.map(plan => {
      const pv = planViewById.get(plan.id);
      return {
        ...plan,
        usedCents: pv?.usedCents ?? 0,
        scheduledRemainingCents: pv?.scheduledRemainingCents ?? 0,
        remainingCents: pv?.remainingCents ?? 0,
        issuableCents: pv?.issuableCents ?? null,
        readyAt: pv?.readyAt ?? null,
      };
    });
    const customerInvoiceIds = [...new Set(
      invoiceAllocations.filter(a => a.invoice.side === 'customer').map(a => a.invoice.id),
    )];
    const uploadedInvoiceLogs = customerInvoiceIds.length
      ? await tx.auditLog.findMany({
          where: {
            action: 'harness.brain.v2.invoice_uploaded',
            targetType: 'FinanceInvoice',
            targetId: { in: customerInvoiceIds },
          },
          select: { targetId: true },
        })
      : [];
    const uploadedInvoiceIds = new Set(uploadedInvoiceLogs.map(r => r.targetId));
    const serializedAllocations = invoiceAllocations.map(alloc => {
      const invStatus = invoiceStatus(alloc.invoice.events);
      const invSummary = {
        id: alloc.invoice.id,
        side: alloc.invoice.side,
        number: alloc.invoice.number,
        issuer: alloc.invoice.issuer,
        recipient: alloc.invoice.recipient,
        grossCents: alloc.invoice.grossCents,
        issuedAt: alloc.invoice.issuedAt,
        sha256: alloc.invoice.sha256,
        createdAt: alloc.invoice.createdAt,
      };
      return {
        ...alloc,
        side: alloc.invoice.side,
        status: invStatus,
        number: alloc.invoice.number,
        issuer: alloc.invoice.issuer,
        recipient: alloc.invoice.recipient,
        downloadable: alloc.invoice.side === 'customer' && invStatus === 'recorded'
          && uploadedInvoiceIds.has(alloc.invoice.id)
          && hasEncryptedInvoiceFile(alloc.invoice.sha256).exists,
        invoice: invSummary,
      };
    });
    const customerInvoicedCents = financeView.invoicePlans
      .filter(p => p.side === 'customer')
      .reduce((sum, p) => sum + p.usedCents, 0);
    const customerInvoiceEligibility = computeCustomerInvoiceEligibility(financeView);
    const customerRemainingInvoiceableCents = customerInvoiceEligibility.remainingInvoiceableCents;
    const customerInvoiceCondition = describeCustomerInvoiceCondition(financeView);
    const canSetCustomerInvoiceCondition = !order.archivedAt
      && !['cancelled', 'closed'].includes(order.status)
      && Boolean(financeView.acceptanceId)
      && customerInvoiceCondition.activePlanCount <= 1
      && (customerInvoiceCondition.activePlanCount === 1 || customerInvoiceEligibility.rawNewPlanRoomCents > 0);
    const financePurchases = financeView.purchases.map(po => ({
      id: po.id,
      status: po.agreedCents === null ? 'review' : po.pendingInvoiceCents === 0 && po.reconciled ? 'reconciled' : 'open',
      agreedCents: po.agreedCents,
      paidCents: po.paidCents,
      dueCents: po.dueCents,
      invoicedCents: po.invoicedCents,
      pendingInvoiceCents: po.pendingInvoiceCents,
      reconciled: po.reconciled,
    }));
    const hasCreatablePurchaseLine = purchase.workspace.eligibility.eligible
      && purchase.lines.some(line => line.canCreatePurchase);
    const hasTier3CreatablePurchaseLine = purchase.workspace.eligibility.eligible
      && !order.archivedAt
      && ['confirmed', 'partially_shipped'].includes(order.status)
      && purchase.lines.some(line => line.canCreatePurchaseWithAdminApproval);
    const invoiceExpectedVersion = brainV2OrderInvoiceVersion(order);
    const dispatchedCustomerParcelIds = allParcelIds
      .filter(p => p.route !== 'supplier_to_libereal' && p.status !== 'cancelled')
      .map(p => p.id);
    const allShipmentIds = allShipmentIdRows.map(s => s.id);
    const shippingExpectedVersion = brainV2OrderShippingVersion(order, dispatchedCustomerParcelIds, allShipmentIds);
    const orderInvoiceRequired = requiresOrderInvoice({
      paymentMethod: order.paymentMethod,
      fullyPaidByBluePoints: isFullyPaidByBluePointsOrder({
        cashWalletCentsUsed: order.cashWalletCentsUsed,
        totalYuan: order.total,
      }),
    });
    const orderAvailableActions = [
      { action: 'order.accept', enabled: acceptance.allowed, blockers: acceptance.blockers, expectedVersion: acceptance.expectedVersion },
      { action: 'purchase.create_order', enabled: hasCreatablePurchaseLine },
      { action: 'purchase.set_delivery_route', enabled: !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status)
        && purchase.lines.some(line => !line.requirement?.purchaseOrderId
          || purchase.workspace.orders.some(po => po.id === line.requirement?.purchaseOrderId && po.status === 'draft')),
      expectedVersion: purchase.expectedVersion },
      { action: 'purchase.approve', riskTier: 3, enabled: !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status)
        && (purchase.workspace.orders.some(po => po.status === 'draft' && !po.orderedBefore && po.paidCents === 0)
          || hasCreatablePurchaseLine
          || hasTier3CreatablePurchaseLine),
      expectedVersion: purchase.expectedVersion },
      { action: 'purchase.confirm_and_pay', riskTier: 3, enabled: !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status)
        && (purchase.workspace.orders.some(po => po.status === 'draft' && !po.orderedBefore && po.paidCents === 0)
          || hasCreatablePurchaseLine
          || hasTier3CreatablePurchaseLine),
      expectedVersion: purchase.expectedVersion },
      { action: 'purchase.record_payment', riskTier: 3, enabled: !order.archivedAt && !['cancelled', 'closed'].includes(order.status)
        && purchase.workspace.orders.some(po => ['approved', 'ordered'].includes(po.status) && (po.dueCents ?? 0) > 0),
      expectedVersion: purchase.expectedVersion },
      { action: 'purchase.record_offline_or_manual', enabled: purchase.workspace.eligibility.eligible && !order.archivedAt
        && ['confirmed', 'partially_shipped'].includes(order.status), expectedVersion: purchase.expectedVersion },
      {
        action: 'purchase.register_order',
        enabled: !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status)
          && purchase.workspace.orders.some(po => po.status === 'approved' && !po.orderedBefore
            && po.commitmentState === 'ordinary' && !po.paymentExceptions.some(ex => !ex.postingId)),
        expectedVersion: purchase.expectedVersion,
      },
      {
        action: 'fulfillment.record_dispatch',
        enabled: !order.archivedAt && ['confirmed', 'partially_shipped'].includes(order.status)
          && purchase.workspace.orders.some(po => Boolean(po.orderReceipt?.occurredAt) && po.commitmentState !== 'supplier_cancelled'
            && po.remaining.some(line => line.quantity > 0)),
        expectedVersion: pricingContentHash({
          subject: 'fulfillment_dispatch',
          orderStatus: order.status,
          purchaseVersions: purchase.workspace.orders.map(po => [po.id, po.version]),
          parcelIds: allParcelIds.map(parcel => parcel.id),
        }),
      },
      {
        action: 'fulfillment.confirm_inbound_receipt',
        enabled: canInboundReceipt,
        expectedVersion: fulfillmentWarehouseVersion,
      },
      {
        action: 'fulfillment.dispatch_from_warehouse',
        enabled: canWarehouseDispatch,
        expectedVersion: fulfillmentWarehouseVersion,
      },
      {
        action: 'fulfillment.update_parcel_tracking',
        enabled: canUpdateParcelTracking,
        expectedVersion: fulfillmentWarehouseVersion,
      },
      {
        action: 'fulfillment.sync_tracking',
        enabled: canSyncTracking,
        expectedVersion: fulfillmentWarehouseVersion,
      },
      {
        action: 'finance.record_cash_posting',
        riskTier: 3,
        enabled: !order.archivedAt && !['cancelled', 'closed'].includes(order.status)
          && (financeView.postingOutstandingCents ?? 0) > 0 && !financeView.authorityConflict && !financeView.nativePaymentId,
        expectedVersion: financeExpectedVersion,
      },
      {
        action: 'finance.record_supplier_invoice',
        enabled: !order.archivedAt && financeView.purchases.some(po => (po.pendingInvoiceCents ?? 0) > 0),
        expectedVersion: financeExpectedVersion,
      },
      {
        action: 'finance.set_customer_invoice_condition',
        enabled: canSetCustomerInvoiceCondition,
        expectedVersion: financeExpectedVersion,
      },
      {
        action: 'finance.record_customer_invoice',
        riskTier: 3,
        enabled: !order.archivedAt && !['cancelled', 'closed'].includes(order.status)
          && customerRemainingInvoiceableCents > 0,
        expectedVersion: financeExpectedVersion,
      },
      {
        action: 'order.adjust_amount',
        riskTier: 3,
        enabled: !order.archivedAt && order.status === 'pending',
        expectedVersion: acceptance.expectedVersion,
      },
      {
        action: 'order.cancel_or_close',
        riskTier: 3,
        enabled: !order.archivedAt
          && ['unpaid', 'pending', 'confirmed'].includes(order.status)
          && !requiresPaidAlipayRefund('cancelled', order.paymentMethod, order.paidAt)
          && !order.paidAt
          && pendingAlipayReviewCount === 0
          && openAfterSaleCount === 0
          && financeView.settlementCents === 0
          && customerInvoicedCents === 0
          && !allShipmentIdRows.some(s => s.status !== 'cancelled')
          && !allParcelIds.some(p => p.status !== 'cancelled')
          && !purchase.workspace.orders.some(po => po.commitmentState !== 'supplier_cancelled' && (Boolean(po.orderedBefore) || Boolean(po.approvedHash) || po.paidCents > 0)),
        expectedVersion: acceptance.expectedVersion,
      },
      {
        action: 'order.update_invoice_profile',
        enabled: !order.archivedAt
          && !['completed', 'cancelled', 'closed'].includes(order.status)
          && orderInvoiceRequired,
        expectedVersion: invoiceExpectedVersion,
      },
      {
        action: 'order.update_shipping_info',
        enabled: !order.archivedAt
          && !['partially_shipped', 'shipped', 'completed', 'cancelled', 'closed'].includes(order.status)
          && dispatchedCustomerParcelIds.length === 0
          && allShipmentIds.length === 0,
        expectedVersion: shippingExpectedVersion,
      },
      {
        action: 'order.archive_settled',
        enabled: !order.archivedAt
          && ['completed', 'cancelled', 'closed'].includes(order.status)
          && !receivableOccupiesCredit(order.receivable?.status),
        expectedVersion: acceptance.expectedVersion,
      },
      {
        action: 'after_sale.create_case',
        enabled: !order.archivedAt && purchase.lines.length > 0,
        expectedVersion: acceptance.expectedVersion,
      },
    ];
    const [
      activeReservationCount,
      alipayReconciliationPendingCount,
      financeAttentionMap,
      allCustomerInvoiceAllocations,
    ] = await Promise.all([
      tx.inventoryReservation.count({ where: { orderId: id, status: 'active' } }),
      tx.paymentAttempt.count({ where: { orderId: id, ...alipayReconciliationCount.select.paymentAttempts.where } }),
      financeQueueAttention(tx, new Date(), [id]),
      tx.financeInvoiceAllocation.findMany({
        where: { plan: { orderId: id, side: 'customer' } },
        select: {
          invoice: {
            select: {
              id: true,
              sha256: true,
              events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { action: true, detail: true } },
            },
          },
        },
      }),
    ]);
    const allCustomerInvoiceIds = [...new Set([
      ...customerInvoiceIds,
      ...allCustomerInvoiceAllocations.map(a => a.invoice.id),
    ])];
    const allUploadedCustomerLogs = allCustomerInvoiceIds.length > customerInvoiceIds.length
      ? await tx.auditLog.findMany({
          where: {
            action: 'harness.brain.v2.invoice_uploaded',
            targetType: 'FinanceInvoice',
            targetId: { in: allCustomerInvoiceIds },
          },
          select: { targetId: true },
        })
      : uploadedInvoiceLogs;
    const allUploadedCustomerInvoiceIds = new Set(allUploadedCustomerLogs.map(r => r.targetId));
    const invoicePortalMounted = allCustomerInvoiceAllocations.some(a =>
      invoiceStatus(a.invoice.events) === 'recorded'
      && allUploadedCustomerInvoiceIds.has(a.invoice.id)
      && hasEncryptedInvoiceFile(a.invoice.sha256).exists,
    );
    const shortageLineCount = purchase.lines.filter(line => line.shortageQuantity > 0 && !line.requirement?.purchaseOrderId).length;
    const openPurchaseOrderCount = purchase.workspace.orders.filter(po => ['draft', 'approved', 'on_hold'].includes(po.status)).length;
    const eligibleForFulfillment = ['confirmed', 'partially_shipped'].includes(order.status);
    const orderedPurchaseOrderCount = eligibleForFulfillment
      ? purchase.workspace.orders.filter(po => po.status === 'ordered').length
      : 0;
    const openFulfillmentCount = allParcelIds.filter(p => ['dispatched', 'in_transit', 'partially_received', 'exception'].includes(p.status)).length
      + orderedPurchaseOrderCount
      + (eligibleForFulfillment ? activeReservationCount : 0)
      + (canInboundReceipt ? 1 : 0)
      + (canWarehouseDispatch ? 1 : 0);
    const openSupplierInvoiceCount = financeView.purchases.filter(po => (po.pendingInvoiceCents ?? 0) > 0).length;
    const hasOpenFinanceWork = financeAttentionMap.has(id)
      || order.receivable?.status === 'open'
      || order.receivable?.status === 'overdue'
      || alipayReconciliationPendingCount > 0;
    const workbenchProjection = computeOrderWorkbenchProjection({
      orderId: id,
      status: order.status,
      archivedAt: order.archivedAt,
      customerId: order.customerId,
      isPostDelivery: isPostDeliveryPaymentMethod(order.paymentMethod),
      totalYuan: order.total,
      subtotalYuan: order.subtotal,
      principalCents: financeView.principalCents,
      cashPostedCents: financeView.settlementCents,
      postingOutstandingCents: financeView.postingOutstandingCents ?? financeView.receivable?.outstandingCents ?? null,
      customerInvoicedCents,
      customerRemainingInvoiceableCents,
      invoiceRequired: orderInvoiceRequired,
      invoiceConditionSatisfied: customerInvoiceCondition.satisfied,
      invoicePortalMounted,
      shortageLineCount,
      openPurchaseOrderCount,
      openFulfillmentCount,
      openSupplierInvoiceCount,
      openAfterSaleCount,
      hasOpenFinanceWork,
      availableActions: orderAvailableActions,
    });
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing', 'inventory',
        'order_payment', 'procurement', 'supplier_contact', 'supplier_quote', 'fulfillment', 'finance', 'after_sales'),
      order: base, recipient, expectedVersion: acceptance.expectedVersion,
      invoiceExpectedVersion,
      shippingExpectedVersion,
      fulfillmentWarehouseVersion,
      financeExpectedVersion,
      lines: resultPage(purchase.lines, page, false),
      payment: {
        method: order.paymentMethod,
        methodLabel: order.paymentMethod ? formatOrderPaymentMethod(order.paymentMethod) : null,
        isPostDelivery: isPostDeliveryPaymentMethod(order.paymentMethod),
        paidAt: order.paidAt,
        attempts: resultPage(payments, page),
        credit,
        creditTransactions: resultPage(creditEntries, page),
      },
      adjustments: resultPage(adjustments, page), statusHistory: resultPage(statusHistory, page),
      procurement: {
        eligibility: purchase.workspace.eligibility, continuation: purchase.workspace.continuation,
        requirements: resultPage(purchase.workspace.lines, page, false),
        purchaseOrders: resultPage(serializedPurchaseOrders, page, false),
        activities: resultPage([...purchase.workspace.activities].reverse(), page, false),
        matchedSuppliers: brands.map(brand => ({ brand, contacts: suppliers.byBrand.get(brand.id) ?? [] })),
        matchedSuppliersHasMore: suppliers.hasMore,
      },
      fulfillment: {
        shipments: resultPage(shipmentsWithTracking, page),
        parcels: resultPage(parcelsWithTracking, page),
        parcelLines: resultPage(parcelLines, page),
        receipts: resultPage(receiptRows, page),
      },
      finance: {
        ...finance,
        principalCents: financeView.principalCents,
        postingOutstandingCents: financeView.postingOutstandingCents,
        customerInvoicedCents,
        customerRemainingInvoiceableCents,
        customerInvoiceCondition,
        purchases: financePurchases,
        events: resultPage(financialEvents, page),
        cashPostings: resultPage(cashPostings, page),
        invoicePlans: resultPage(serializedInvoicePlans, page),
        invoiceAllocations: resultPage(serializedAllocations, page),
      },
      afterSales: { cases: resultPage(afterSaleCaseRows, page), events: resultPage(saleEvents, page) },
      workbenchProjection,
      availableActions: orderAvailableActions,
    };
  }, { timeout: 15_000 });
}

const brainUserCreditSelect = {
  id: true, baseLimit: true, overrideLimit: true, temporaryLimit: true, temporaryUntil: true,
  usedAmount: true, status: true, statusSource: true, paymentTermDays: true,
  manuallyUnlockedAt: true, updatedAt: true,
} as const;

export const brainV2UserSelect = {
  id: true, name: true, email: true, role: true, phone: true, identity: true,
  institution: true, department: true, institutionType: true, institutionName: true,
  institutionUnit: true, institutionFacility: true, school: true, college: true,
  major: true, building: true, piLab: true, affiliatedLab: true,
  advisorName: true, advisorPhone: true,
  approvalStatus: true, isNewUser: true, isFrozen: true, isBlacklisted: true,
  registrationStage: true, profileCompletedAt: true,
  deactivatedAt: true, deactivatedReason: true,
  tier: true, tierBelowSince: true, tierEvaluatedAt: true,
  discountRate: true, brandDiscounts: true,
  points: true, rebatePoints: true, pendingRebatePoints: true, cashWalletCents: true,
  sourceTemplateId: true, createdAt: true, updatedAt: true,
  creditAccount: { select: brainUserCreditSelect },
  ownedOrganizations: { where: { status: 'active' }, select: organizationSelect, orderBy: { id: 'asc' } },
  organizationMemberships: {
    where: { status: 'active' }, orderBy: { organizationId: 'asc' },
    select: { organization: { select: organizationSelect } },
  },
  researchGroupMembership: { select: { group: { select: { id: true, name: true } } } },
} satisfies Prisma.UserSelect;

type BrainUserRow = Prisma.UserGetPayload<{ select: typeof brainV2UserSelect }>;

export function brainV2UserVersion(user: Pick<
  BrainUserRow,
  'id' | 'role' | 'email' | 'approvalStatus' | 'registrationStage' | 'isFrozen' | 'isBlacklisted' | 'deactivatedAt' | 'updatedAt'
    | 'name' | 'phone' | 'identity' | 'institution' | 'department' | 'institutionType' | 'institutionName'
    | 'institutionUnit' | 'institutionFacility' | 'piLab' | 'affiliatedLab' | 'advisorName' | 'advisorPhone'
    | 'tier' | 'discountRate' | 'brandDiscounts' | 'sourceTemplateId'
>) {
  return pricingContentHash({
    subject: 'user',
    id: user.id,
    role: user.role,
    email: user.email,
    approvalStatus: user.approvalStatus,
    registrationStage: user.registrationStage,
    isFrozen: user.isFrozen,
    isBlacklisted: user.isBlacklisted,
    deactivatedAt: user.deactivatedAt?.toISOString() ?? null,
    updatedAt: user.updatedAt.toISOString(),
    name: user.name,
    phone: user.phone,
    identity: user.identity,
    institution: user.institution,
    department: user.department,
    institutionType: user.institutionType,
    institutionName: user.institutionName,
    institutionUnit: user.institutionUnit,
    institutionFacility: user.institutionFacility,
    piLab: user.piLab,
    affiliatedLab: user.affiliatedLab,
    advisorName: user.advisorName,
    advisorPhone: user.advisorPhone,
    tier: user.tier,
    discountRate: user.discountRate,
    brandDiscounts: user.brandDiscounts,
    sourceTemplateId: user.sourceTemplateId,
  });
}

export function brainV2UserCreditVersion(user: Pick<BrainUserRow, 'id' | 'tier' | 'creditAccount'>) {
  return pricingContentHash({
    subject: 'user_credit',
    id: user.id,
    tier: user.tier,
    creditAccount: user.creditAccount
      ? {
          id: user.creditAccount.id,
          status: user.creditAccount.status,
          statusSource: user.creditAccount.statusSource,
          baseLimit: user.creditAccount.baseLimit,
          overrideLimit: user.creditAccount.overrideLimit,
          temporaryLimit: user.creditAccount.temporaryLimit,
          temporaryUntil: user.creditAccount.temporaryUntil?.toISOString() ?? null,
          paymentTermDays: user.creditAccount.paymentTermDays,
          usedAmount: user.creditAccount.usedAmount,
          manuallyUnlockedAt: user.creditAccount.manuallyUnlockedAt?.toISOString() ?? null,
          updatedAt: user.creditAccount.updatedAt.toISOString(),
        }
      : null,
  });
}

function userReviewState(user: Pick<
  BrainUserRow,
  'role' | 'email' | 'approvalStatus' | 'registrationStage' | 'isFrozen' | 'isBlacklisted' | 'deactivatedAt'
>, expectedVersion: string, creditExpectedVersion: string) {
  const isEditableCustomer = user.role === 'customer' && !isAdminEmail(user.email);
  const blockers: string[] = [];
  if (!isEditableCustomer) blockers.push('ADMIN_USER_FORBIDDEN');
  if (user.deactivatedAt) blockers.push('USER_DEACTIVATED');
  if (user.registrationStage === 'email_verified') blockers.push('PROFILE_INCOMPLETE_APPROVAL_BLOCKED');

  const canApprove = isEditableCustomer && !user.deactivatedAt && user.registrationStage !== 'email_verified' && user.approvalStatus !== 'approved';
  const canReject = isEditableCustomer && !user.deactivatedAt && user.approvalStatus !== 'rejected';
  const canFreeze = isEditableCustomer && !user.deactivatedAt;

  return {
    reviewSummary: {
      isEditableCustomer,
      canApprove,
      canReject,
      canFreeze,
      blockers,
    },
    availableActions: [
      { action: 'user.approve', enabled: canApprove, expectedVersion, blockers: user.registrationStage === 'email_verified' ? ['PROFILE_INCOMPLETE_APPROVAL_BLOCKED'] : blockers },
      { action: 'user.reject', enabled: canReject, expectedVersion, blockers: isEditableCustomer && !user.deactivatedAt ? [] : blockers },
      { action: 'user.set_freeze', enabled: canFreeze, expectedVersion, targetFrozen: !user.isFrozen, blockers: isEditableCustomer && !user.deactivatedAt ? [] : blockers },
      { action: 'user.update_profile', enabled: isEditableCustomer && !user.deactivatedAt, expectedVersion, blockers: isEditableCustomer && !user.deactivatedAt ? [] : blockers },
      { action: 'user.update_pricing_and_tier', riskTier: 3, enabled: isEditableCustomer && !user.deactivatedAt, expectedVersion, blockers: isEditableCustomer && !user.deactivatedAt ? [] : blockers },
      { action: 'user.update_credit_account', riskTier: 3, enabled: isEditableCustomer && !user.deactivatedAt, expectedVersion: creditExpectedVersion, blockers: isEditableCustomer && !user.deactivatedAt ? [] : blockers },
    ],
  };
}

async function enrichBrainUsers(tx: Db, rows: BrainUserRow[], now: Date) {
  if (!rows.length) return [];
  const ids = rows.map(row => row.id);
  const overdueWhere = { OR: [{ status: 'overdue' }, { status: 'open', dueAt: { lt: now } }] };
  const [spend24m, overdueGroups, orgRequests, redemptions] = await Promise.all([
    spend24mByUser(tx, ids, now),
    tx.accountReceivable.groupBy({
      by: ['userId'],
      where: { userId: { in: ids }, ...overdueWhere },
      _sum: { amount: true },
      _count: { _all: true },
    }),
    tx.organizationApprovalRequest.groupBy({
      by: ['requesterUserId'],
      where: { requesterUserId: { in: ids }, status: 'pending' },
      _count: { _all: true },
    }),
    tx.pointsRedemption.groupBy({
      by: ['userId'],
      where: { userId: { in: ids }, status: 'pending' },
      _count: { _all: true },
    }),
  ]);
  const overdueMap = new Map(overdueGroups.map(row => [row.userId, { count: row._count._all, amount: row._sum.amount ?? 0 }]));
  const orgReqMap = new Map(orgRequests.map(row => [row.requesterUserId, row._count._all]));
  const redemptionMap = new Map(redemptions.map(row => [row.userId, row._count._all]));

  const availableTiers = TIERS.map(t => t.name);
  return rows.map(({ creditAccount, ownedOrganizations, organizationMemberships, researchGroupMembership, ...row }) => {
    const expectedVersion = brainV2UserVersion(row);
    const creditExpectedVersion = brainV2UserCreditVersion({ id: row.id, tier: row.tier, creditAccount });
    const { reviewSummary, availableActions } = userReviewState(row, expectedVersion, creditExpectedVersion);
    const limit = creditAccount ? creditLimitForAccount(creditAccount, now) : null;
    const overdue = overdueMap.get(row.id) ?? { count: 0, amount: 0 };
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing'),
      ...row,
      deactivated: row.deactivatedAt !== null,
      expectedVersion,
      creditExpectedVersion,
      availableTiers,
      spend24m: spend24m.get(row.id) ?? 0,
      ...retentionProgress(row.tierBelowSince, row.tierEvaluatedAt ?? now),
      organization: ownedOrganizations[0] ?? organizationMemberships[0]?.organization ?? null,
      isOrganizationLeader: ownedOrganizations.length > 0,
      researchGroup: researchGroupMembership?.group ?? null,
      overdueReceivableCount: overdue.count,
      overdueReceivableAmount: overdue.amount,
      pendingOrgApprovalCount: orgReqMap.get(row.id) ?? 0,
      pendingRedemptionCount: redemptionMap.get(row.id) ?? 0,
      creditAccount: creditAccount && limit !== null ? {
        ...creditAccount,
        limit,
        effectiveLimit: limit,
        availableAmount: limit - creditAccount.usedAmount,
        overdueBalance: overdue.amount,
      } : null,
      reviewSummary,
      availableActions,
    };
  });
}

export function readBrainV2Users(input: z.infer<typeof brainV2UsersQuery>) {
  return prisma.$transaction(async tx => {
    const now = new Date();
    const overdueWhere = { OR: [{ status: 'overdue' }, { status: 'open', dueAt: { lt: now } }] };
    const and: Prisma.UserWhereInput[] = [{ role: 'customer' }];
    if (input.q) {
      and.push({
        OR: [
          userSearch(input.q),
          { organizationMemberships: { some: { status: 'active', organization: { name: { contains: input.q } } } } },
          { ownedOrganizations: { some: { status: 'active', name: { contains: input.q } } } },
        ],
      });
    }
    if (input.approvalStatus !== 'all') and.push({ approvalStatus: input.approvalStatus });
    if (input.registrationStage !== 'all') and.push({ registrationStage: input.registrationStage });
    if (input.frozen === 'true' || input.frozen === 'false') and.push({ isFrozen: input.frozen === 'true' });
    if (input.deactivated === 'active') and.push({ deactivatedAt: null });
    else if (input.deactivated === 'deactivated') and.push({ deactivatedAt: { not: null } });
    if (input.overdue === 'true') and.push({ receivables: { some: overdueWhere } });
    else if (input.overdue === 'false') and.push({ receivables: { none: overdueWhere } });

    const where: Prisma.UserWhereInput = { AND: and };
    const [rows, total, pendingFormal, pendingProfile, frozen, overdueCredit, activeTotal] = await Promise.all([
      tx.user.findMany({ ...take(input), where, select: brainV2UserSelect, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      tx.user.count({ where }),
      tx.user.count({ where: { role: 'customer', deactivatedAt: null, approvalStatus: 'pending', registrationStage: 'formal' } }),
      tx.user.count({ where: { role: 'customer', deactivatedAt: null, approvalStatus: 'pending', registrationStage: 'email_verified' } }),
      tx.user.count({ where: { role: 'customer', deactivatedAt: null, isFrozen: true } }),
      tx.user.count({ where: { role: 'customer', deactivatedAt: null, receivables: { some: overdueWhere } } }),
      tx.user.count({ where: { role: 'customer', deactivatedAt: null } }),
    ]);
    const page = resultPage(rows, input);
    const enriched = await enrichBrainUsers(tx, page.rows, now);
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing'),
      availableTiers: TIERS.map(t => t.name),
      summary: { pendingFormal, pendingProfile, frozen, overdueCredit, activeTotal },
      users: { page: page.page, limit: page.limit, total, rows: enriched, hasMore: page.hasMore },
    };
  }, { timeout: 15_000 });
}

export function readBrainV2UserDetail(id: string, page: Page) {
  return prisma.$transaction(async tx => {
    const row = await tx.user.findUnique({ where: { id }, select: brainV2UserSelect });
    if (!row) throw new BrainV2Error(404, 'USER_NOT_FOUND');
    if (row.role !== 'customer' || isAdminEmail(row.email)) throw new BrainV2Error(403, 'ADMIN_USER_FORBIDDEN');
    const now = new Date();
    const [[user], inquiryCount, orderCount, inquiries, orders, receivables, redemptions, auditLogs] = await Promise.all([
      enrichBrainUsers(tx, [row], now),
      tx.inquiry.count({ where: { userId: id } }),
      tx.order.count({ where: { customerId: id } }),
      tx.inquiry.findMany({ ...take(page), where: { userId: id }, orderBy: [...recent], select: { id: true, status: true, createdAt: true } }),
      tx.order.findMany({ ...take(page), where: { customerId: id }, orderBy: [...recent], select: { id: true, status: true, total: true, invoiceTitle: true, invoiceTaxId: true, createdAt: true, paidAt: true } }),
      tx.accountReceivable.findMany({
        ...take(page),
        where: { userId: id, status: { in: ['open', 'overdue'] } },
        orderBy: { dueAt: 'asc' },
        select: { id: true, orderId: true, amount: true, status: true, dueAt: true },
      }),
      tx.pointsRedemption.findMany({
        ...take(page),
        where: { userId: id },
        orderBy: [...recent],
        select: { id: true, productName: true, pointsCost: true, status: true, createdAt: true },
      }),
      tx.auditLog.findMany({
        ...take(page),
        where: row.creditAccount
          ? { OR: [{ targetType: 'User', targetId: id }, { targetType: 'CreditAccount', targetId: row.creditAccount.id }] }
          : { targetType: 'User', targetId: id },
        orderBy: [...recent],
        select: { id: true, actorId: true, action: true, resource: true, createdAt: true },
      }),
    ]);
    return {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'customer_institution', 'commercial_pricing'),
      user,
      expectedVersion: user.expectedVersion,
      creditExpectedVersion: user.creditExpectedVersion,
      availableTiers: user.availableTiers,
      availableActions: user.availableActions,
      counts: { inquiries: inquiryCount, orders: orderCount },
      inquiries: resultPage(inquiries, page),
      orders: resultPage(orders, page),
      receivables: resultPage(receivables, page),
      redemptions: resultPage(redemptions, page),
      auditLogs: resultPage(auditLogs, page),
    };
  }, { timeout: 15_000 });
}
