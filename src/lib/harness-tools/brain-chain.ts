import type { Prisma } from '@prisma/client';
import { afterSaleWorkspace, currentSaleAgreement, saleOperation, supplierProgress } from '@/lib/after-sale-workspace';
import { INQUIRY_FEEDBACK_TYPES } from '@/lib/inquiry-feedback';
import { effectiveInquiryStatus, presentedQuoteStatus } from '@/lib/quote-expiry';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { draftActionsForDomains, type BrainSubjectKind } from './brain-actions';
import { prisma } from '@/lib/prisma';
import { recordedSupplierOffers, supplierQuoteReviewView } from '@/lib/supplier-quote-review';
import { creditCheckStatuses, customerSaleStates, financeInvoiceStatuses, quoteStatuses, supplierEvidenceStatuses, supplierSaleStates,
  type BrainDomain, type BrainInquiryChain, type BrainOrderChain } from './brain-contract';
import { inquiryHeadVersion } from './brain-inquiry-head';
import { actionPreviews, allowedValue, brainId, inquiryStatus, orderStatus, versioned } from './brain-projection';
import { singleInquiryRow, singleOrderRow } from './brain-queue';
import { monitorCaseClassification } from './business-after-sale';
import { readMonitorFinanceSummary } from './business-finance';
import { readMonitorFulfillmentSummary } from './business-fulfillment';
import { readMonitorOrderSummary, readMonitorPricingSummary } from './business-order-pricing';
import { readMonitorPurchaseSummary } from './business-purchase';
import { HarnessServiceError, previewInquiryQuoteForHarness } from './inquiry-tools-service';

function notFound(): never {
  throw new HarnessServiceError(404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND', '未找到这张单据');
}
type Versions = Partial<Record<BrainDomain, string>>;

async function inquiryChain(db: Prisma.TransactionClient, inquiryId: string, now: Date, versions?: Versions): Promise<BrainInquiryChain> {
  const doc = await singleInquiryRow(db, inquiryId, now);
  if (!doc) return notFound();
  const linked = await db.order.findMany({ where: { inquiryId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
  const [groups, evidence, historic, quote] = await Promise.all([
    db.inquiryFeedback.groupBy({ by: ['handlingStatus', 'feedbackType'], where: { inquiryId }, _count: { _all: true } }),
    supplierQuoteReviewView(db, inquiryId), recordedSupplierOffers(db, inquiryId, now),
    readMonitorPricingSummary(db, inquiryId, versions && (value => { versions.pricing = value; }), versions ? linked.map(order => order.id) : []),
  ]);
  if (versions) {
    const preview = await previewInquiryQuoteForHarness(inquiryId, undefined, db);
    versions.inquiry = pricingContentHash([await inquiryHeadVersion(db, inquiryId), preview.inquiryVersion, preview.data.previewHash, evidence]);
  }
  const amounts = new Map<string, number>();
  const types = { price_negotiation: 0, terms_change: 0, consultation: 0, intent_confirm: 0, unknown: 0 };
  for (const group of groups) {
    amounts.set(group.handlingStatus, (amounts.get(group.handlingStatus) ?? 0) + group._count._all);
    types[allowedValue(INQUIRY_FEEDBACK_TYPES, group.feedbackType)] += group._count._all;
  }
  const { row } = doc;
  const recorded = new Map(historic.map(record => [record.reviewId, record]));
  const entries: BrainInquiryChain['supplierEvidence']['entries'] = [];
  const historicalEntry = (record: typeof historic[number]) => {
    const { currency, supplierUnitPrice, customerUnitPrice, taxBasis, validUntil } = record.reply;
    return { status: record.expired ? 'expired' as const : 'succeeded' as const, quantity: record.quantity,
      quote: { currency, supplierUnitPrice, customerUnitPrice, taxBasis, validUntil } };
  };
  for (const entry of evidence) {
    const stored = entry.reviewId ? recorded.get(entry.reviewId) : undefined;
    if (stored) recorded.delete(stored.reviewId);
    if (stored && (entry.status === 'succeeded' || entry.status === 'expired')) {
      entries.push(historicalEntry(stored));
    } else {
      const status = allowedValue(supplierEvidenceStatuses, entry.error || entry.status === 'succeeded' ? 'unavailable' : entry.status);
      entries.push({ status, quantity: entry.scope?.quantity ?? null, quote: null });
    }
  }
  for (const record of recorded.values()) entries.push(historicalEntry(record));
  const pricing = {
    currency: quote.currency === 'CNY' ? 'CNY' as const : null, itemCount: quote.itemCount, unresolvedPricing: quote.unresolvedPricing,
    activeQuoteVersion: quote.activeQuoteVersion, quoteStatus: quote.quoteStatus === null ? null : allowedValue(quoteStatuses, doc.latestQuote ? presentedQuoteStatus(doc.latestQuote, now) : quote.quoteStatus),
    subtotal: quote.currency === 'CNY' ? quote.subtotal : null,
  };
  const actionable: BrainDomain[] = doc.archived || row.stage === 'converted' || row.status === 'closed' || row.status === 'declined'
    ? [] : row.stage === 'pricing' ? ['inquiry', 'pricing'] : ['inquiry'];
  return versioned({ inquiryId: row.inquiryId, currentStage: row.stage, convertedOrderId: row.convertedOrderId,
    convertedOrderIds: linked.map(order => brainId(order.id)),
    inquiry: { status: row.status, itemCount: row.itemCount, createdAt: doc.createdAt, updatedAt: row.updatedAt, archived: doc.archived },
    feedback: { count: groups.reduce((n, group) => n + group._count._all, 0), pendingCount: amounts.get('pending') ?? 0,
      resolvedCount: amounts.get('resolved') ?? 0, ignoredCount: amounts.get('ignored') ?? 0, types },
    supplierEvidence: { count: entries.length, entries }, pricing, availableActions: actionPreviews(actionable) });
}

export function readBrainInquiryChain(inquiryId: string, now = new Date()) {
  return prisma.$transaction(db => inquiryChain(db, inquiryId, now), { timeout: 15_000 });
}

async function readCases(db: Prisma.TransactionClient, orderId: string, count: number, now: Date, versions?: Versions): Promise<BrainOrderChain['stages']['afterSale']> {
  if (!count) return { cases: [], count: 0, state: 'none' };
  const view = await afterSaleWorkspace(db, orderId);
  if (versions) {
    // SQLite monetary columns can be BigInt. The snapshot is hashed server-side only.
    versions.after_sale = pricingContentHash(JSON.stringify(view, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value));
  }
  const cases = view.cases.map(row => {
    const agreement = currentSaleAgreement(row);
    const remedy = agreement ? saleOperation(agreement).remedy : null;
    const supply = supplierProgress(row, view.deliveries, view.shortfalls.find(loss => loss.resolutionId === row.shortfallId));
    const { caseType, returnPackageReceived } = monitorCaseClassification(row, now.getTime(), remedy, true);
    return { caseId: brainId(row.id), caseStatus: allowedValue(customerSaleStates, row.customerState),
      supplierState: allowedValue(supplierSaleStates, supply.state), caseType, returnPackageReceived, quantity: row.quantity,
      revision: row.revision, reportedAt: row.reportedAt.toISOString() };
  });
  return { cases, count: cases.length, state: cases.length ? 'present' : 'none' };
}
async function orderChain(db: Prisma.TransactionClient, orderId: string, now: Date, versions?: Versions): Promise<BrainOrderChain> {
  const collect = (domain: BrainDomain) => versions && ((value: string) => { versions[domain] = value; });
  const row = await singleOrderRow(db, orderId, now);
  if (!row) return notFound();
  const [source, order, purchase, shipping, finance, afterSale] = await Promise.all([
    row.sourceInquiryId ? db.inquiry.findUniqueOrThrow({ where: { id: row.sourceInquiryId },
      select: { id: true, status: true, _count: { select: { inquiryItems: true } },
        quotes: { orderBy: { version: 'desc' }, take: 1, select: { status: true, validUntil: true } } } }) : null,
    readMonitorOrderSummary(db, orderId, collect('order')), readMonitorPurchaseSummary(db, orderId, collect('purchase')),
    readMonitorFulfillmentSummary(db, orderId, collect('fulfillment')), readMonitorFinanceSummary(db, orderId, now, collect('finance')),
    readCases(db, orderId, row.afterSaleCount, now, versions),
  ]);
  const stages: BrainOrderChain['stages'] = {
    order: { orderStatus: orderStatus(order.orderStatus), currency: 'CNY', totalAmount: order.totalAmount, itemCount: order.itemCount,
      creditCheckStatus: allowedValue(creditCheckStatuses, order.creditCheckStatus), readyForMerchantReview: order.readyForMerchantReview },
    purchase: { orderStatus: orderStatus(purchase.orderStatus), requirementCount: purchase.requirementCount,
      purchaseOrderCount: purchase.purchaseOrderCount, pendingApprovalCount: purchase.pendingApprovalCount, supplyExceptionCount: purchase.supplyExceptionCount },
    fulfillment: { orderStatus: orderStatus(shipping.orderStatus), packageCount: shipping.packageCount,
      directShipmentCount: shipping.directShipmentCount, warehouseReceiptCount: shipping.warehouseReceiptCount,
      signedDeliveryCount: shipping.signedDeliveryCount, carrierNoticeCount: shipping.carrierNoticeCount },
    finance: { currency: 'CNY', receivableTotal: finance.receivableTotal, allocatedAmount: finance.allocatedAmount,
      unallocatedAmount: finance.unallocatedAmount, invoiceStatus: allowedValue(financeInvoiceStatuses, finance.invoiceStatus),
      supplierPayablePending: finance.supplierPayablePending, pendingInvoiceFollowups: finance.pendingInvoiceFollowups },
    afterSale,
  };
  const domains = (['order', 'purchase', 'fulfillment', 'finance', 'after_sale'] as const)
    .filter(domain => row.stageSummary[domain === 'after_sale' ? 'afterSale' : domain].pending);
  return versioned({ orderId: row.orderId, sourceInquiryId: row.sourceInquiryId, currentStage: row.currentStage,
    sourceInquiry: source ? { inquiryId: brainId(source.id), status: inquiryStatus(effectiveInquiryStatus(source.status, source.quotes[0], now)), itemCount: source._count.inquiryItems } : null,
    stages, availableActions: actionPreviews(domains) });
}

export function readBrainOrderChain(orderId: string, now = new Date()) {
  return prisma.$transaction(db => orderChain(db, orderId, now), { timeout: 15_000 });
}

export async function brainDraftChainSnapshot(db: Prisma.TransactionClient, kind: BrainSubjectKind, id: string, now: Date) {
  const sources: Versions = {};
  const chain = kind === 'inquiry' ? await inquiryChain(db, id, now, sources) : await orderChain(db, id, now, sources);
  const availableActions = draftActionsForDomains(chain.availableActions.map(action => action.domain));
  const objectVersion = pricingContentHash({ contract: 2, chain: chain.objectVersion, availableActions, sources });
  return { ...chain, availableActions, objectVersion };
}

export function readBrainDraftChain(kind: BrainSubjectKind, id: string) {
  return prisma.$transaction(db => brainDraftChainSnapshot(db, kind, id, new Date()), { timeout: 15_000 });
}
