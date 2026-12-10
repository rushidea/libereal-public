import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { selectedSupplierQuoteReview, supplierQuoteReviewView } from '@/lib/supplier-quote-review';
import { findUntrustedAuthField, isMonitorId } from './auth';
import { brainDraftActions, type BrainDraftAction, type BrainDraftActionCode, type BrainSubjectKind } from './brain-actions';
import { brainDraftChainSnapshot } from './brain-chain';
import { brainDraftBlockers, brainDraftFactKeys, brainDraftSummaries } from './brain-draft-policy';
import { parseAfterSaleIntent, previewAfterSaleActionForHarness } from './business-after-sale';
import { parseFinanceIntent, previewFinanceActionForHarness } from './business-finance';
import { parseFulfillmentIntent, previewFulfillmentEvent } from './business-fulfillment';
import { previewMerchantApprovalForHarness, previewPricingImpactForHarness } from './business-order-pricing';
import { previewPurchasePreparationForHarness, previewSupplierPaymentForHarness, previewSupplyChangeForHarness } from './business-purchase';
import { invalidBusinessInput, strictFields } from './business-route';
import { HarnessServiceError, previewInquiryQuoteForHarness, type PreviewLineOverrideInput } from './inquiry-tools-service';
import { objectFields } from './monitor-workspace-authorization';

type Fields = Record<string, unknown>;
export type BrainDraftInput = { subjectKind: BrainSubjectKind; subjectId: string; action: BrainDraftAction; afterSaleCaseId?: string; params: Fields };
type SeenChain = Awaited<ReturnType<typeof brainDraftChainSnapshot>>;
type Metric = number | boolean | null;
type Outcome = { facts: Fields; codes: string[]; authority: unknown; effectiveParams?: Fields };

function requiredId(value: unknown) { return isMonitorId(value) ? value : invalidBusinessInput(); }
function positive(value: unknown): number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : invalidBusinessInput(); }
function absent(): never { throw new HarnessServiceError(404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND', '未找到这张单据'); }
function overrides(input: unknown): PreviewLineOverrideInput[] {
  if (!Array.isArray(input) || input.length > 100) invalidBusinessInput();
  const seen = new Set<string>();
  return input.map(row => {
    if (!objectFields(row, ['inquiryItemId'], ['quantity'])) invalidBusinessInput();
    const inquiryItemId = requiredId(row.inquiryItemId);
    if (seen.has(inquiryItemId)) invalidBusinessInput();
    seen.add(inquiryItemId);
    return { inquiryItemId, ...(row.quantity === undefined ? {} : { quantity: positive(row.quantity) }) };
  }).sort((a, b) => a.inquiryItemId.localeCompare(b.inquiryItemId));
}
function draftParams(code: BrainDraftActionCode, value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidBusinessInput();
  if (!Object.keys(value).length) return {};
  switch (code) {
    case 'prepare_quote_draft':
      return { lineOverrides: overrides(strictFields(value, ['lineOverrides']).lineOverrides) };
    case 'prepare_supplier_review': {
      if (!objectFields(value, ['inquiryItemId'], ['quantity'])) invalidBusinessInput();
      return { inquiryItemId: requiredId(value.inquiryItemId), ...(value.quantity === undefined ? {} : { quantity: positive(value.quantity) }) };
    }
    case 'preview_pricing_impact': {
      const { quoteItemId, newPrice } = strictFields(value, ['quoteItemId', 'newPrice']);
      if (typeof newPrice !== 'number' || !Number.isFinite(newPrice) || newPrice < 0 || newPrice > 1_000_000_000) invalidBusinessInput();
      return { quoteItemId: requiredId(quoteItemId), newPrice };
    }
    case 'prepare_supplier_payment': {
      const { purchaseOrderId, amountCents } = strictFields(value, ['purchaseOrderId', 'amountCents']);
      return { purchaseOrderId: requiredId(purchaseOrderId), amountCents: positive(amountCents) };
    }
    case 'prepare_supply_change': {
      const { purchaseOrderId, changeKind, affectedLines } = strictFields(value, ['purchaseOrderId', 'changeKind', 'affectedLines']);
      if (!['delay', 'unavailable', 'price', 'other'].some(kind => kind === changeKind)
        || !Array.isArray(affectedLines) || !affectedLines.length || affectedLines.length > 100) invalidBusinessInput();
      const lines = affectedLines.map(row => {
        const { orderItemId, quantity } = strictFields(row, ['orderItemId', 'quantity']);
        return { orderItemId: requiredId(orderItemId), quantity: positive(quantity) };
      });
      if (new Set(lines.map(line => line.orderItemId)).size !== lines.length) invalidBusinessInput();
      return { purchaseOrderId: requiredId(purchaseOrderId), changeKind, affectedLines: lines };
    }
    case 'prepare_fulfillment_event': return { intent: parseFulfillmentIntent(strictFields(value, ['intent']).intent) };
    case 'prepare_finance_action': return { intent: parseFinanceIntent(strictFields(value, ['intent']).intent) };
    case 'prepare_after_sale_action': return { intent: parseAfterSaleIntent(strictFields(value, ['intent']).intent) };
    default: return invalidBusinessInput();
  }
}
export function parseBrainDraftInput(raw: unknown): BrainDraftInput {
  if (!objectFields(raw, ['subjectKind', 'subjectId', 'domain', 'actionCode'], ['afterSaleCaseId', 'params'])
    || findUntrustedAuthField(raw)) invalidBusinessInput();
  const action = brainDraftActions.find(row => row.actionCode === raw.actionCode && row.domain === raw.domain);
  if (!action) invalidBusinessInput();
  const subjectKind = action.domain === 'inquiry' || action.domain === 'pricing' ? 'inquiry' : 'order';
  if (raw.subjectKind !== subjectKind || (action.domain === 'after_sale') !== Object.hasOwn(raw, 'afterSaleCaseId')) invalidBusinessInput();
  return { subjectKind, subjectId: requiredId(raw.subjectId), action,
    ...(action.domain === 'after_sale' && { afterSaleCaseId: requiredId(raw.afterSaleCaseId) }),
    params: draftParams(action.actionCode, raw.params === undefined ? {} : raw.params) };
}
function upstream(result: { objectVersion: string; data: { blockers: string[]; allowed: boolean } }, facts: Fields): Outcome {
  return { facts, codes: !result.data.allowed && !result.data.blockers.length ? ['RULE_BLOCKED'] : result.data.blockers,
    authority: [result.objectVersion, result.data] };
}
function missing(code: string, facts: Fields): Outcome { return { facts, codes: [code], authority: null }; }

async function supplierReview(db: Prisma.TransactionClient, input: BrainDraftInput): Promise<Outcome> {
  const { subjectId, params } = input;
  let selectedHash: string | null = null;
  let effectiveParams: Fields | undefined;
  let entries: Awaited<ReturnType<typeof supplierQuoteReviewView>>;
  if (typeof params.inquiryItemId === 'string') {
    // This is the same read-only preflight used by the website before it prepares a written-quote task.
    try {
      const selected = await selectedSupplierQuoteReview(db, subjectId, params.inquiryItemId, params.quantity as number | undefined);
      entries = [selected.entry];
      selectedHash = selected.scopeHash;
      effectiveParams = { inquiryItemId: params.inquiryItemId, quantity: selected.entry.scope.quantity };
    } catch (error) {
      const reason = error instanceof Error ? error.message : '';
      if (reason === 'SUPPLIER_QUOTE_ITEM_NOT_ACTIVE') absent();
      if (['SUPPLIER_QUOTE_INQUIRY_NOT_ACTIVE','SUPPLIER_QUOTE_QUANTITY_INVALID','SUPPLIER_QUOTE_PRODUCT_REVIEW_REQUIRED',
        'BRAND_NOT_ACTIVE','BRAND_CATALOG_PRICE_REQUIRED','SUPPLIER_QUOTE_NOT_REQUIRED'].includes(reason)) return missing('SUPPLIER_SCOPE_UNAVAILABLE', {});
      throw error;
    }
  } else {
    entries = await supplierQuoteReviewView(db, subjectId);
  }
  const ready = entries.filter(entry => ['not_prepared', 'source_changed', 'expired'].includes(entry.status ?? '') && entry.scope);
  const pendingCount = entries.filter(entry => entry.status === 'awaiting_human').length;
  const confirmedCount = entries.filter(entry => entry.status === 'succeeded').length;
  const codes = ready.length ? [] : [pendingCount ? 'SUPPLIER_ALREADY_PENDING' : confirmedCount ? 'SUPPLIER_ALREADY_CONFIRMED'
    : entries.length ? 'SUPPLIER_SCOPE_UNAVAILABLE' : 'SUPPLIER_ITEM_REQUIRED'];
  return { codes, facts: { lineCount: entries.length, reviewableCount: ready.length, pendingCount, confirmedCount,
    missingCount: entries.filter(entry => entry.error).length, quantity: effectiveParams?.quantity ?? ready.reduce((sum, entry) => sum + (entry.scope?.quantity ?? 0), 0) },
    authority: [selectedHash, entries], effectiveParams };
}

async function calculate(db: Prisma.TransactionClient, input: BrainDraftInput, chain: SeenChain): Promise<Outcome> {
  const { subjectId: id, params, action } = input;
  const context = { pilotOrderIds: input.subjectKind === 'order' ? [id] : [] };
  if ('inquiry' in chain) {
    if (action.actionCode === 'prepare_supplier_review') return supplierReview(db, input);
    if (action.actionCode === 'prepare_quote_draft') {
      const { data, inquiryVersion } = await previewInquiryQuoteForHarness(id, params as { lineOverrides?: PreviewLineOverrideInput[] }, db);
      return { codes: data.readyToDraft ? [] : ['QUOTE_NOT_READY'], authority: [inquiryVersion, data.previewHash],
        facts: { lineCount: data.lines.length, pricedLineCount: data.lines.filter(line => line.lineTotal !== null).length,
          missingCount: data.missingInfo.length, errorCount: data.lineReview.errors.length, warningCount: data.lineReview.warnings.length,
          pricedSubtotal: data.pricedSubtotal, quantity: data.lines.reduce((sum, line) => sum + line.quantity, 0) } };
    }
    const facts = { lineCount: chain.pricing.itemCount, activeQuoteVersion: chain.pricing.activeQuoteVersion, subtotal: chain.pricing.subtotal };
    if (!params.quoteItemId) return missing('PRICE_INPUT_REQUIRED', facts);
    const result = await previewPricingImpactForHarness(id, { pilotOrderIds: chain.convertedOrderIds }, params, null, db);
    const { newPrice, affectedQuoteCount, affectedPendingOrderCount, price } = result.data;
    return upstream(result, { ...facts, newPrice, affectedQuoteCount, affectedPendingOrderCount,
      currentPrice: price?.currentPrice, nextPrice: price?.nextPrice, floored: price?.floored });
  }

  const stages = chain.stages;
  switch (action.actionCode) {
    case 'prepare_merchant_approval': {
      const result = await previewMerchantApprovalForHarness(id, context, {}, null, db);
      return upstream(result, { totalAmount: result.data.total, itemCount: stages.order.itemCount, paid: result.data.paid,
        receivablePosted: result.data.receivablePosted, creditShortfall: result.data.credit.shortfall, readyForMerchantReview: result.data.allowed });
    }
    case 'prepare_purchase_order': {
      const result = await previewPurchasePreparationForHarness(id, context, {}, null, db);
      const lines = result.data.candidates;
      return upstream(result, { requirementCount: stages.purchase.requirementCount, purchaseOrderCount: stages.purchase.purchaseOrderCount,
        candidateCount: lines.length, quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
        missingTermCount: lines.reduce((sum, line) => sum + line.missingTerms.length, 0) });
    }
    case 'prepare_supplier_payment': {
      const facts = { purchaseOrderCount: stages.purchase.purchaseOrderCount };
      if (!params.purchaseOrderId) return missing('PAYMENT_INPUT_REQUIRED', facts);
      const result = await previewSupplierPaymentForHarness(id, context, params, null, db);
      const { amountCents, dueCents, paidCents } = result.data;
      return upstream(result, { ...facts, amountCents, dueCents, paidCents });
    }
    case 'prepare_supply_change': {
      const facts = { purchaseOrderCount: stages.purchase.purchaseOrderCount, supplyExceptionCount: stages.purchase.supplyExceptionCount };
      if (!params.purchaseOrderId) return missing('CHANGE_INPUT_REQUIRED', facts);
      const result = await previewSupplyChangeForHarness(id, context, params, null, db);
      const lines = result.data.affectedLines;
      return upstream(result, { ...facts, affectedLineCount: lines.length, quantity: lines.reduce((sum, line) => sum + line.quantity, 0) });
    }
    case 'prepare_fulfillment_event': {
      const facts = { packageCount: stages.fulfillment.packageCount, signedDeliveryCount: stages.fulfillment.signedDeliveryCount, physicalEvidenceRequired: true };
      if (!params.intent) return missing('FULFILLMENT_INPUT_REQUIRED', facts);
      const result = await previewFulfillmentEvent(id, context, params, null, db);
      const quantity = result.data.lines.reduce<number>((sum, line) => {
        const n = line && typeof line === 'object' && 'quantity' in line ? line.quantity : null;
        return sum + (typeof n === 'number' ? n : 0);
      }, 0);
      return upstream(result, { ...facts, lineCount: result.data.lines.length, quantity });
    }
    case 'prepare_finance_action': {
      const { receivableTotal, allocatedAmount, unallocatedAmount, supplierPayablePending } = stages.finance;
      const facts = { receivableTotal, allocatedAmount, unallocatedAmount, supplierPayablePending };
      if (!params.intent) return missing('FINANCE_INPUT_REQUIRED', facts);
      const result = await previewFinanceActionForHarness(id, context, params, null, db);
      const p = result.data.projection;
      return upstream(result, { ...facts, amountCents: 'amountCents' in result.data ? result.data.amountCents : null, postedCashCents: result.data.postedCashCents,
        issuableCents: p?.issuableCents, creditReleasePreviewCents: p?.creditReleasePreviewCents, receiptRemainingAfterCents: p?.receiptRemainingAfterCents,
        receivableRemainingAfterCents: p?.receivableRemainingAfterCents });
    }
    case 'prepare_after_sale_action': {
      const row = stages.afterSale.cases.find(item => item.caseId === input.afterSaleCaseId);
      if (!row) return absent();
      const facts = { quantity: row.quantity, revision: row.revision, returnPackageReceived: row.returnPackageReceived };
      if (!params.intent) return missing('AFTER_SALE_INPUT_REQUIRED', facts);
      const result = await previewAfterSaleActionForHarness(row.caseId, context, params, null, db);
      if (result.data.orderId !== id) return absent();
      const p = result.data.projection;
      return upstream(result, { ...facts, amountCents: 'amountCents' in result.data ? result.data.amountCents : null,
        approvalRemainingCents: p?.approvalRemainingCents, verifiedPaidCents: p?.verifiedPaidCents, refundedCents: p?.refundedCents });
    }
    default: return invalidBusinessInput();
  }
}

export async function previewBrainDraftInTransaction(db: Prisma.TransactionClient, input: BrainDraftInput) {
  const { subjectId, subjectKind, afterSaleCaseId, action } = input;
  if (afterSaleCaseId && !await db.afterSaleCase.findFirst({ where: { id: afterSaleCaseId, orderId: subjectId }, select: { id: true } })) return absent();
  const chain = await brainDraftChainSnapshot(db, subjectKind, subjectId, new Date());
  const { codes, facts: rawFacts, authority, effectiveParams } = await calculate(db, input, chain);
  if (!chain.availableActions.some(row => row.actionCode === action.actionCode)) codes.push('ACTION_NOT_CURRENT');
  const blockers = [...new Set(codes.map(code => Object.hasOwn(brainDraftBlockers, code) ? brainDraftBlockers[code] : brainDraftBlockers.RULE_BLOCKED))];
  const facts: Record<string, Metric> = {};
  for (const field of brainDraftFactKeys[action.actionCode]) {
    const value = rawFacts[field];
    facts[field] = typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value)) ? value : null;
  }
  const { objectVersion } = chain;
  const preview = { subjectKind, subjectId, ...(afterSaleCaseId && { afterSaleCaseId }), domain: action.domain, actionCode: action.actionCode,
    riskTier: action.riskTier, requiresYubikeyApproval: action.requiresYubikeyApproval, phase3WriteReady: action.phase3WriteReady,
    executableNow: action.executableNow, allowed: blockers.length === 0, blockers,
    objectVersion, previewSummary: brainDraftSummaries[action.actionCode], facts };
  const actionHash = pricingContentHash({ contract: 2, preview, params: effectiveParams ?? input.params, authority });
  const draftId = pricingContentHash([subjectKind, subjectId, action.domain, action.actionCode, objectVersion, actionHash]);
  return { ...preview, draftId, actionHash };
}

export async function previewBrainDraft(raw: unknown) {
  const input = parseBrainDraftInput(raw);
  return prisma.$transaction(db => previewBrainDraftInTransaction(db, input), { timeout: 15_000 });
}
