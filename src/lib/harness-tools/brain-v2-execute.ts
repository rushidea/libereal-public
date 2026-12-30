import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { isAdminEmail } from '@/lib/auth-helpers';
import { isPostDeliveryPaymentMethod } from '@/data/payment-methods';
import { recordWithdrawalsAwaitingAlipayReview } from '@/lib/admin-order-withdrawal';
import { recordManualTier, templateChanges } from '@/lib/admin-user-mutations';
import { afterSaleIssues } from '@/lib/after-sale-options';
import { buildLegacyInstitution, buildLegacySchoolFields } from '@/data/institution-profile';
import {
  assertValidAgreementBrandKey,
  clearOtherPrimaryAgreements,
  COST_TAX_BASES,
  hasActiveCostBearingPrimaryAgreement,
  isSafeHttpUrl,
  isSafePublicHttpsUrl,
  loadAvailableSupplierBrandKeys,
  PROCUREMENT_MODES,
  resolveParentBrandIdsForAgreements,
  SUPPLIER_STATUSES,
  SUPPLIER_TYPES,
  supplierHasActiveCostBearingPrimaryAgreement,
  SUPPLY_SCOPES,
} from '@/lib/admin-suppliers';
import { afterSaleAction } from '@/lib/after-sale-actions';
import { refundTerms } from '@/lib/after-sale-refunds';
import { afterSaleCaseInclude } from '@/lib/after-sale-workspace';
import { getAdminPermissions } from '@/lib/admin-user-permissions';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { writeAuditLog } from '@/lib/audit';
import { enqueueBackgroundTask } from '@/lib/background-tasks';
import { CatalogError, isCatalogConflict } from '@/app/api/admin/products/catalog-input';
import { createCatalogProduct, updateCatalogProduct } from '@/app/api/admin/products/catalog-mutations';
import { LetterError } from '@/lib/business-letter-render';
import { previewLetterContact, readContact, saveLetterContact } from '@/lib/business-letter-contacts';
import { bankTraceKey } from '@/lib/bank-document';
import { reviewCommerceLinesWithCatalog } from '@/lib/commerce-line-catalog';
import { restoreRedeemedOrderCoupons } from '@/lib/coupon-service';
import {
  ensureCreditAccount,
  parseTemporaryUntilInput,
  releaseOrderReceivableOnCancellation,
} from '@/lib/customer-credit';
import { TIERS } from '@/lib/discount';
import { applyFinanceAction, canMatchSupplierFinance, previewFinanceAction, type FinanceInput } from '@/lib/finance-actions';
import { financeIdentity, financeWorkspace, invoiceTriggers } from '@/lib/finance-workspace';
import { invoicePlanStartsAt } from '@/lib/finance-invoice-timeline';
import { SITE_LEGAL_NAME } from '@/lib/seo/site-identity';
import { previewParcelEvent, recordParcelEvent } from '@/lib/fulfillment-events';
import { ensureLocalStockShipment, requirePhysicalStatus } from '@/lib/fulfillment-legacy';
import { dispatchParcel, previewDispatchParcel, updateParcelTracking } from '@/lib/fulfillment-parcels';
import { parcelInclude } from '@/lib/fulfillment-records';
import { receiptInventoryOptions, selectReceiptInventory } from '@/lib/fulfillment-stock';
import { normalizeAdminIdentity } from '@/lib/identity-options';
import { currentCatalogRepricingDraft, InquiryQuotePublishRejected, persistInquiryQuotePublication } from '@/lib/inquiry-quote-publish';
import { adjustInventoryBatch, receiveInventoryBatch, releaseOrderInventory, shipOrderInventory } from '@/lib/inventory';
import { isApiTrackingSupported } from '@/lib/logistics/adapters';
import { normalizePhoneLast4 } from '@/lib/logistics/carrier-registry';
import { ensureShipmentTracking, reconcileAlreadySignedOutboundShipments, syncTrackingRecords } from '@/lib/logistics/sync-service';
import { acceptMerchantOrder } from '@/lib/merchant-order-acceptance';
import { applyOrderAmountAdjustment } from '@/lib/order-amount-adjustment';
import { orderApprovalConflict } from '@/lib/order-approval';
import { closeOrderRepricing, jsonObject } from '@/lib/order-catalog-repricing';
import { assertOrderTransition, fulfillmentStatus, isInactiveOrderStatus, requiresPaidAlipayRefund, validateShipmentItems } from '@/lib/order-domain';
import { orderStatusRequiresFinanceWrite, receivableOccupiesCredit } from '@/lib/order-finance-access';
import { alipayReceiptWhere } from '@/lib/payment-concurrency';
import { POINTS_REFUND_FAILED, refundOrderPointsProportionally, requirePointsRefund } from '@/lib/points-checkout-service';
import { reverseAllOrderDualWalletLinesOnCancel } from '@/lib/points-dual-wallet-service';
import {
  isFullyPaidByBluePointsOrder,
  requiresOrderInvoice,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';
import { OrganizationRbacError, organizationRbacErrorStatus, reviewOrganizationCreation } from '@/lib/organization-service';
import { assertBrandDiscountPricesCurrent, CustomerUnavailableProductError, discountPricingFailure, verifyAndPriceItems } from '@/lib/pricing';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { brandDiscountImpactProducts, findPricingQuoteImpact } from '@/lib/pricing-adjustment-impact';
import { prisma } from '@/lib/prisma';
import { ensureProductTaxonomy, recordProductPriceChanges } from '@/lib/product-catalog-records';
import { MAX_PRODUCT_IMAGE_CAPTION_LENGTH, MAX_PRODUCT_IMAGES } from '@/lib/product-application-images';
import { PRODUCT_ATTRIBUTE_FACET_REGISTRY, splitApplicationValues, type ProductAttributeFacetKey } from '@/lib/product-facet-profiles';
import { invalidateProductFilters } from '@/lib/product-filter-cache';
import { advanceSearchIndexVersion } from '@/lib/product-search-index-version';
import { addPurchaseActivity, purchaseObject, type PurchaseActor, type PurchaseAuthorization } from '@/lib/purchase-activity';
import { applyPurchaseAction, prepareOrderPurchases, previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import { normalizePurchaseTerms, PurchaseError } from '@/lib/purchase-terms';
import { mergeQuoteConstraintMetadata, packageConstraintFromVariant, readExplicitQuantityConstraint } from '@/lib/quote-acceptance';
import { repriceQuotesAfterCatalogChange } from '@/lib/quote-catalog-repricing';
import { normalizeChinaMobilePhone } from '@/lib/sms-verification';
import {
  continueOriginalQuoteForSupplierReview,
  prepareSupplierQuoteReview,
  recordSupplierQuoteReply,
} from '@/lib/supplier-quote-review';
import { sha256Hex, yubikeyAssertionSchema, type YubikeyAssertion } from './auth';
import {
  approvedBrainV2Credential,
  consumeBrainV2Approval,
  issueBrainV2Approval,
  type ResolvedApprovalAuthority,
} from './brain-approval';
import { dayMilliseconds } from './brain-board-contract';
import { getFinanceSnapshotForBrainV2 } from './business-finance';
import {
  brainV2AfterSaleVersion,
  brainV2ContactVersion,
  brainV2FulfillmentWarehouseVersion,
  brainV2InquiryPreview,
  brainV2OrderAcceptance,
  brainV2OrderBounds,
  brainV2OrderInvoiceVersion,
  brainV2OrganizationVersion,
  brainV2PurchaseContext,
  brainV2ResearchGroupVersion,
  brainV2SupplierProfileVersion,
  brainV2UserCreditVersion,
  brainV2UserSelect,
  brainV2UserVersion,
  computeCustomerInvoiceEligibility,
  isMonthlyCreditTermsText,
} from './brain-v2-read';
import {
  brainV2BrandPricingVersion,
  brainV2InventoryVersion,
  brainV2ProductVersion,
  normalizeAndSyncHarnessAttributes,
  normalizeHarnessImages,
  validateCanonicalCatalogTaxonomy,
  validateCanonicalSubBrand,
  validateExternalDocumentUrl,
  validateExternalImageUrl,
} from './brain-v2-catalog-helpers';
import {
  allocateNextWechatSlug,
  assertPublicKbContentClean,
  BRAIN_V2_PLACEHOLDER_RE,
  brainV2CouponInstanceVersion,
  brainV2CouponVersion,
  brainV2OrderShippingVersion,
  brainV2PointsRedemptionVersion,
  brainV2PublicKbFaqVersion,
  brainV2WechatDraftVersion,
  getPublicKbCustomFaq,
  getWechatDraftRecord,
  isHighRiskCoupon,
  isValidIsoCalendarDate,
  PUBLIC_KB_FAQ_ID_RE,
  savePublicKbCustomFaq,
  saveWechatDraftRecord,
  setPromotionStatusInTx,
  upsertPromotionDraftInTx,
  validateWechatArticleUrl,
  validateWechatCoverPath,
  WECHAT_SLUG_RE,
} from './brain-v2-wave3-helpers';
import { brainV2Privacy, redactBrainV2 } from './brain-v2-redaction';
import { BrainV2Error, brainV2BrandId, brainV2Id, brainV2Parse, brainV2ProductId, brainV2VariantId, brainV2Version, type BrainV2Identity } from './brain-v2-route';

type Db = Prisma.TransactionClient;
const note = z.string().trim().min(1).max(2_000);
const channel = z.enum(['email', 'wechat', 'phone', 'offline', 'website', 'other']);
const manualChannel = z.enum(['wechat', 'phone', 'offline', 'manual']);
const deliveryRouteEnum = z.enum(['supplier_to_libereal', 'supplier_to_customer']);
const positiveMoneyCents = z.number().int().positive().max(1_000_000_000);
const positiveQuantity = z.number().int().positive().max(1_000_000);

const common = {
  idempotencyKey: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
  expectedVersion: brainV2Version,
  reason: note.optional(),
};

const purchaseTerms = z.strictObject({
  payee: note, paymentTerms: note, freightTerms: note, settlementReference: note, coordinationReference: note,
  settlementSha256: brainV2Version,
  identityReference: note.optional(), identitySha256: brainV2Version.optional(),
  leadTimeAssessment: z.enum(['within_agreement', 'exception_required']),
  deliveryRoute: deliveryRouteEnum.optional(),
});

const tier3PurchaseTerms = z.strictObject({
  ...purchaseTerms.shape,
  writtenSupplier: note.optional(),
  unitPriceCents: positiveMoneyCents.optional(),
  currency: z.literal('CNY').optional(),
  taxBasis: z.literal('included').optional(),
  leadTime: note.optional(),
  validUntil: z.string().trim().min(1).max(64).optional(),
  supplierConditions: note.optional(),
  sourceReference: note.optional(),
  sourceSha256: brainV2Version.optional(),
  sourceDocumentKind: z.enum(['single_item', 'multiple_items']).optional(),
  sourceDocumentRow: z.number().int().positive().max(10_000).optional(),
});

const purchaseLineOverrideSchema = z.strictObject({
  orderItemId: brainV2Id,
  deliveryRoute: deliveryRouteEnum.optional(),
  supplierContactId: brainV2Id.optional(),
  supplierExpectedVersion: brainV2Version.optional(),
  channel: channel.optional(),
  terms: tier3PurchaseTerms.optional(),
});

const purchasePaymentSchema = z.strictObject({
  amountCents: positiveMoneyCents,
  payee: note,
  bankTrace: note,
  occurredAt: z.string().trim().min(1).max(64),
  reference: note,
  referenceSha256: brainV2Version,
  conditionReference: note.optional(),
  accountTail4: z.string().regex(/^\d{4}$/).optional(),
});

const contactText = (limit: number) => z.string().trim().max(limit).default('');
const internalSourceRefRe = /^(?:owner_chat|doc_intake|qq_group|email|manual_entry):[A-Za-z0-9._:-]{1,120}$/;
function isPublicHttpsSourceRef(reference: string) {
  try {
    const url = new URL(reference);
    return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.')
      && !/^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname)
      && !/\.(?:local|internal|localhost)$/i.test(url.hostname) && redactBrainV2(reference) === reference;
  } catch {
    return false;
  }
}
const contactInput = z.strictObject({
  companyName: z.string().trim().min(1).max(160),
  contactName: z.string().trim().min(1).max(80),
  salutation: contactText(100), email: contactText(254), phone: contactText(80), qq: contactText(80),
  notes: contactText(2_000), enabled: z.boolean(), brandIds: z.array(brainV2BrandId).max(50),
  sourceReference: note.refine(isPublicHttpsSourceRef),
});

function isSafePublicHttpUrl(raw: string) {
  if (!isSafeHttpUrl(raw)) return false;
  try {
    const url = new URL(raw);
    return !url.username && !url.password && url.hostname.includes('.')
      && !/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname)
      && !/\.(?:local|internal|localhost)$/i.test(url.hostname)
      && !/^\[?(?:fe80|fc|fd|::1)/i.test(url.hostname)
      && redactBrainV2(raw) === raw;
  } catch {
    return false;
  }
}
const safeOptionalUrl = z.string().trim().max(1000).refine(v => !v || isSafePublicHttpUrl(v), 'Invalid URL').nullable().optional();
const safeOptionalHttpsPublicUrl = z.string().trim().max(1000)
  .refine(v => !v || (isSafePublicHttpsUrl(v) && redactBrainV2(v) === v), 'Invalid URL')
  .nullable()
  .optional();
const supplierProfileInput = z.strictObject({
  name: z.string().trim().min(1).max(160),
  code: z.string().trim().max(64).nullable().optional(),
  supplierType: z.enum(SUPPLIER_TYPES).optional(),
  status: z.enum(SUPPLIER_STATUSES).optional(),
  region: z.string().trim().max(120).nullable().optional(),
  websiteUrl: safeOptionalUrl,
  paymentTerms: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});

const supplierAgreementInput = z.strictObject({
  brandKey: z.string().trim().min(1).max(200),
  isPrimary: z.boolean().optional(),
  priorityOrder: z.number().int().min(1).max(99).optional(),
  status: z.enum(SUPPLIER_STATUSES).optional(),
  supplyScope: z.enum(SUPPLY_SCOPES).optional(),
  procurementMode: z.enum(PROCUREMENT_MODES).optional(),
  portalOrderUrl: safeOptionalHttpsPublicUrl,
  scopeNote: z.string().trim().max(500).nullable().optional(),
  regularCostDiscountRate: z.number().gt(0).lte(2).nullable().optional(),
  costTaxBasis: z.enum(COST_TAX_BASES).optional(),
  costVatRate: z.number().min(0).max(1).nullable().optional(),
  catalogVersion: z.string().trim().max(120).nullable().optional(),
  catalogUrl: safeOptionalUrl,
  validFrom: z.string().trim().max(64).nullable().optional(),
  validUntil: z.string().trim().max(64).nullable().optional(),
  leadTimeNote: z.string().trim().max(200).nullable().optional(),
  paymentTerms: z.string().trim().max(200).nullable().optional(),
  notes: z.string().trim().max(2_000).nullable().optional(),
});

const supplierProfileContactInput = z.strictObject({
  contactId: brainV2Id.optional(),
  contactName: z.string().trim().min(1).max(80),
  salutation: contactText(100),
  email: contactText(254),
  phone: contactText(80),
  qq: contactText(80),
  notes: contactText(2_000),
  enabled: z.boolean().default(true),
  sourceReference: note.refine(ref =>
    (internalSourceRefRe.test(ref) && redactBrainV2(ref) === ref) || isPublicHttpsSourceRef(ref)),
}).refine(v => Boolean(v.email || v.phone || v.qq), { message: 'Contact requires email, phone, or qq' });

const userProfilePatchSchema = z.strictObject({
  name: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  identity: z.string().trim().max(80).nullable().optional(),
  institutionType: z.string().trim().max(60).nullable().optional(),
  institutionName: z.string().trim().max(160).nullable().optional(),
  institutionUnit: z.string().trim().max(160).nullable().optional(),
  department: z.string().trim().max(160).nullable().optional(),
  institutionFacility: z.string().trim().max(160).nullable().optional(),
  piLab: z.string().trim().max(160).nullable().optional(),
  affiliatedLab: z.string().trim().max(160).nullable().optional(),
  advisorName: z.string().trim().max(120).nullable().optional(),
  advisorPhone: z.string().trim().max(40).nullable().optional(),
}).refine(obj => Object.values(obj).some(v => v !== undefined), { message: 'At least one profile field required' });

const currencyUnitPrice = z.number().finite().positive().max(1_000_000_000)
  .refine(v => Math.abs(Math.round(v * 100) - v * 100) <= 0.000001, 'Max 2 decimals');

const inquirySupplierQuoteReplySchema = z.strictObject({
  supplier: note,
  channel: note,
  reference: note,
  supplierUnitPrice: currencyUnitPrice,
  customerUnitPrice: currencyUnitPrice.optional(),
  currency: z.literal('CNY'),
  taxBasis: z.enum(['included', 'excluded']),
  leadTime: note,
  validUntil: z.string().trim().min(1).max(64).refine(v => Number.isFinite(Date.parse(v)), 'Invalid validUntil'),
  conditions: note,
  customerConditions: note,
});

const l2Schemas = [
  z.strictObject({ ...common, action: z.literal('inquiry.publish_quote'), inquiryId: brainV2Id }),
  z.strictObject({ ...common, action: z.literal('order.accept'), orderId: brainV2Id }),
  z.strictObject({ ...common, action: z.literal('purchase.create_order'), orderId: brainV2Id, orderItemId: brainV2Id,
    supplierContactId: brainV2Id, supplierExpectedVersion: brainV2Version, channel, terms: purchaseTerms }),
  z.strictObject({ ...common, action: z.literal('purchase.set_delivery_route'), orderId: brainV2Id, orderItemId: brainV2Id,
    deliveryRoute: deliveryRouteEnum }),
  z.strictObject({ ...common, action: z.literal('purchase.register_order'), orderId: brainV2Id, purchaseOrderId: brainV2Id,
    reference: note, referenceSha256: brainV2Version,
    occurredAt: z.string().trim().min(1).max(64) }),
  z.strictObject({ ...common, action: z.literal('fulfillment.record_dispatch'), orderId: brainV2Id,
    route: z.enum(['supplier_to_libereal', 'supplier_to_customer']),
    lines: z.array(z.strictObject({
      purchaseOrderId: brainV2Id,
      orderItemId: brainV2Id,
      quantity: positiveQuantity,
    })).min(1).max(50),
    carrier: z.string().trim().min(1).max(80),
    trackingNumber: z.string().trim().min(1).max(120),
    checkPhoneLast4: z.string().regex(/^\d{4}$/).optional(),
    packageLabel: z.string().trim().min(1).max(40).optional(),
    occurredAt: z.string().trim().min(1).max(64),
    reference: note,
    sha256: brainV2Version,
    documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('fulfillment.confirm_inbound_receipt'), orderId: brainV2Id, parcelId: brainV2Id,
    lines: z.array(z.strictObject({
      parcelLineId: brainV2Id,
      quantity: positiveQuantity,
      batchNumber: z.string().trim().min(1).max(80),
      productId: brainV2ProductId.optional(),
      variantId: brainV2VariantId.optional(),
      inventoryAccountId: brainV2Id.optional(),
      identityReference: note.optional(),
      identitySha256: brainV2Version.optional(),
      identityDocumentRow: z.number().int().positive().optional(),
    })).min(1).max(50),
    occurredAt: z.string().trim().min(1).max(64),
    reference: note,
    sha256: brainV2Version,
    documentRow: z.number().int().positive().optional(),
    description: note.optional() }),
  z.strictObject({ ...common, action: z.literal('fulfillment.dispatch_from_warehouse'), orderId: brainV2Id,
    forwardedLines: z.array(z.strictObject({
      purchaseOrderId: brainV2Id,
      orderItemId: brainV2Id,
      sourceReceiptId: brainV2Id,
      quantity: positiveQuantity,
    })).max(50).optional(),
    stockLines: z.array(z.strictObject({
      orderItemId: brainV2Id,
      quantity: positiveQuantity,
      batchId: brainV2Id.optional(),
    })).max(50).optional(),
    carrier: z.string().trim().min(1).max(80),
    trackingNumber: z.string().trim().min(1).max(120),
    checkPhoneLast4: z.string().regex(/^\d{4}$/).optional(),
    packageLabel: z.string().trim().min(1).max(40).optional(),
    occurredAt: z.string().trim().min(1).max(64),
    reference: note,
    sha256: brainV2Version,
    documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('fulfillment.update_parcel_tracking'), orderId: brainV2Id,
    parcelId: brainV2Id,
    carrier: z.string().trim().min(1).max(80),
    trackingNumber: z.string().trim().min(1).max(120),
    checkPhoneLast4: z.string().regex(/^\d{4}$/).optional(),
    reference: note,
    sha256: brainV2Version,
    occurredAt: z.string().trim().min(1).max(64) }),
  z.strictObject({ ...common, action: z.literal('fulfillment.sync_tracking'), orderId: brainV2Id,
    parcelId: brainV2Id.optional(),
    trackingId: brainV2Id.optional() }),
  z.strictObject({ ...common, action: z.literal('finance.record_supplier_invoice'), orderId: brainV2Id, purchaseOrderId: brainV2Id,
    number: z.string().trim().min(1).max(80),
    issuer: note,
    recipient: note,
    grossCents: positiveMoneyCents,
    amountCents: positiveMoneyCents,
    issuedAt: z.string().trim().min(1).max(64),
    reference: note,
    sha256: brainV2Version,
    description: note.optional() }),
  z.strictObject({ ...common, action: z.literal('finance.set_customer_invoice_condition'), orderId: brainV2Id,
    trigger: z.enum(invoiceTriggers),
    confirmManualNow: z.boolean().optional(),
    effectiveAt: z.string().trim().min(1).max(64).optional(),
    issuer: note.optional(),
    recipient: note.optional(),
    description: note.optional() }),
  z.strictObject({ ...common, action: z.literal('supplier.upsert_contact'), contactId: brainV2Id.optional(), contact: contactInput }),
  z.strictObject({ ...common, action: z.literal('supplier.upsert_profile'), supplierId: brainV2Id.optional(),
    supplier: supplierProfileInput,
    agreements: z.array(supplierAgreementInput).max(20).optional(),
    contact: supplierProfileContactInput.optional() }),
  z.strictObject({ ...common, action: z.literal('order.update_invoice_profile'), orderId: brainV2Id,
    invoiceTitle: z.string().trim().max(120).nullable(),
    invoiceTaxId: z.string().trim().max(32).nullable() }),
  z.strictObject({ ...common, action: z.literal('user.update_profile'), userId: brainV2Id, profile: userProfilePatchSchema }),
  z.strictObject({ ...common, action: z.literal('organization.review'), organizationId: brainV2Id,
    decision: z.enum(['approve', 'reject']), note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('research_group.review'), researchGroupId: brainV2Id,
    decision: z.enum(['approve', 'reject']), note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('inquiry.record_supplier_quote'), inquiryId: brainV2Id,
    inquiryItemId: brainV2Id,
    quantity: positiveQuantity.optional(),
    reviewId: brainV2Id.optional(),
    requestHash: brainV2Version.optional(),
    renewalReason: z.string().trim().min(1).max(500).optional(),
    reply: inquirySupplierQuoteReplySchema }),
  z.strictObject({ ...common, action: z.literal('purchase.record_offline_or_manual'), orderId: brainV2Id,
    orderItemId: brainV2Id.optional(), purchaseOrderId: brainV2Id.optional(), channel: manualChannel,
    reference: note, details: note }),
  z.strictObject({ ...common, action: z.literal('user.approve'), userId: brainV2Id, note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('user.reject'), userId: brainV2Id, note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('user.set_freeze'), userId: brainV2Id, frozen: z.boolean(), note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('after_sale.claim_case'), caseId: brainV2Id, orderId: brainV2Id.optional(),
    note: note.optional(), reference: note.optional(), sha256: brainV2Version.optional(),
    occurredAt: z.string().trim().min(1).max(64).optional(), documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('after_sale.record_technical_review'), caseId: brainV2Id, orderId: brainV2Id.optional(),
    authority: z.enum(['supplier', 'brand']), party: note, contact: note, note,
    reference: note, sha256: brainV2Version, occurredAt: z.string().trim().min(1).max(64),
    documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('after_sale.approve_reship_or_exchange'), caseId: brainV2Id, orderId: brainV2Id.optional(),
    remedy: z.enum(['exchange', 'resend']),
    parcelLineId: brainV2Id.optional(),
    quantity: positiveQuantity.optional(),
    supplier: note.optional(),
    returnRequirement: z.enum(['required', 'waived']).optional(),
    freeOfCharge: z.boolean().optional(),
    approvalId: brainV2Id.optional(),
    customerDecision: note.optional(),
    customerDecisionReference: note.optional(),
    customerDecisionSha256: brainV2Version.optional(),
    customerDecisionOccurredAt: z.string().trim().min(1).max(64).optional(),
    note, reference: note, sha256: brainV2Version, occurredAt: z.string().trim().min(1).max(64),
    documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('after_sale.close_case'), caseId: brainV2Id, orderId: brainV2Id.optional(),
    note, reference: note.optional(), sha256: brainV2Version.optional(),
    occurredAt: z.string().trim().min(1).max(64).optional(), documentRow: z.number().int().positive().optional() }),
  z.strictObject({
    idempotencyKey: common.idempotencyKey,
    expectedVersion: brainV2Version.optional(),
    reason: note.optional(),
    action: z.literal('catalog.upsert_product_draft'),
    productId: brainV2ProductId.optional(),
    brand: z.string().trim().min(1).max(160).optional(),
    subBrand: z.string().trim().max(160).nullable().optional(),
    catalogNumber: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(240).optional(),
    category: z.string().trim().min(1).max(80).optional(),
    subcategory: z.string().trim().min(1).max(80).optional(),
    type: z.string().trim().max(80).nullable().optional(),
    spec: z.string().trim().max(160).nullable().optional(),
    salesUnit: z.string().trim().max(60).nullable().optional(),
    target: z.string().trim().max(160).nullable().optional(),
    host: z.string().trim().max(120).nullable().optional(),
    cloneNumber: z.string().trim().max(120).nullable().optional(),
    purity: z.string().trim().max(120).nullable().optional(),
    concentration: z.string().trim().max(120).nullable().optional(),
    storageTemp: z.string().trim().max(120).nullable().optional(),
    storageBuffer: z.string().trim().max(300).nullable().optional(),
    casNumber: z.string().trim().max(80).nullable().optional(),
    leadTime: z.string().trim().max(120).nullable().optional(),
    description: z.string().trim().max(4_000).nullable().optional(),
    specificity: z.string().trim().max(2_000).nullable().optional(),
    productUsage: z.string().trim().max(2_000).nullable().optional(),
    speciesReactivity: z.string().trim().max(500).nullable().optional(),
    speciesPredicted: z.string().trim().max(500).nullable().optional(),
    applications: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    reactivity: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
    pmids: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
    cofaUrl: z.string().trim().max(1_000).nullable().optional(),
    sdsUrl: z.string().trim().max(1_000).nullable().optional(),
    imageUrl: z.string().trim().max(1_000).nullable().optional(),
    images: z.array(z.strictObject({
      url: z.string().trim().min(1).max(1_000),
      application: z.string().trim().max(80).nullable().optional(),
      applicationRaw: z.string().trim().max(100).nullable().optional(),
      caption: z.string().trim().max(MAX_PRODUCT_IMAGE_CAPTION_LENGTH).nullable().optional(),
      kind: z.enum(['validation', 'packshot', 'gallery']).optional(),
      sortOrder: z.number().int().min(0).max(500).optional(),
    })).max(MAX_PRODUCT_IMAGES).optional(),
    attributes: z.array(z.strictObject({
      key: z.enum(Object.keys(PRODUCT_ATTRIBUTE_FACET_REGISTRY) as [ProductAttributeFacetKey, ...ProductAttributeFacetKey[]]),
      value: z.string().trim().min(1).max(160),
      unit: z.string().trim().max(40).nullable().optional(),
    })).max(60).optional(),
    variants: z.array(z.strictObject({
      id: brainV2VariantId.optional(),
      catalogNumber: z.string().trim().min(1).max(120),
      spec: z.string().trim().min(1).max(160),
      packageType: z.enum(['box', 'case', 'tier']).nullable().optional(),
      salesUnit: z.string().trim().max(60).nullable().optional(),
      baseQuantity: z.number().int().min(1).max(1_000_000).optional(),
      shippingWeightKg: z.number().min(0).max(10_000).nullable().optional(),
      isActive: z.boolean().optional(),
    })).max(100).optional(),
  }),
  z.strictObject({
    ...common,
    action: z.literal('inventory.adjust_stock_batch'),
    productId: brainV2ProductId,
    variantId: brainV2VariantId.nullable().optional(),
    op: z.enum(['receive', 'quarantine', 'expiry', 'stocktake_gain']),
    batchId: brainV2Id.optional(),
    batchNumber: z.string().trim().min(1).max(80).optional(),
    quantity: positiveQuantity.optional(),
    receiptType: z.enum(['purchase', 'return', 'surplus']).optional(),
    expiryDate: z.string().trim().min(1).max(64).nullable().optional(),
    allowQuarantinedExpired: z.boolean().optional(),
    supplierRef: z.string().trim().max(160).nullable().optional(),
    quarantined: z.boolean().optional(),
    targetQuantity: z.number().int().min(0).max(1_000_000).optional(),
  }),
  z.strictObject({
    idempotencyKey: common.idempotencyKey,
    expectedVersion: brainV2Version.optional(),
    reason: note.optional(),
    action: z.literal('marketing.upsert_promotion_draft'),
    promotionId: brainV2Id.optional(),
    code: z.string().trim().max(40).nullable().optional(),
    name: z.string().trim().min(1).max(200).optional(),
    type: z.enum(['fixed_price', 'discount_rate', 'amount_off', 'rule']).optional(),
    value: z.number().finite().min(0).max(1_000_000_000).optional(),
    startsAt: z.string().trim().min(1).max(64).refine(v => Number.isFinite(Date.parse(v)), 'Invalid startsAt').optional(),
    endsAt: z.string().trim().min(1).max(64).refine(v => Number.isFinite(Date.parse(v)), 'Invalid endsAt').optional(),
    priority: z.number().int().min(-1000).max(1000).optional(),
    exclusive: z.boolean().optional(),
    ruleDefinition: z.record(z.string(), z.unknown()).nullable().optional(),
    products: z.array(z.strictObject({
      productId: brainV2ProductId,
      variantId: brainV2VariantId.nullable().default(null),
      groupKey: z.string().trim().min(1).max(64).default('main'),
    })).max(200).optional(),
  }),
  z.strictObject({
    ...common,
    action: z.literal('marketing.set_promotion_status'),
    promotionId: brainV2Id,
    status: z.enum(['draft', 'active', 'paused', 'ended']),
  }),
  z.strictObject({
    ...common,
    action: z.literal('marketing.review_standard_coupon'),
    targetKind: z.enum(['template', 'instance']),
    couponId: brainV2Id,
    instanceId: brainV2Id.optional(),
    decision: z.enum(['approve', 'reject']),
  }),
  z.strictObject({
    ...common,
    action: z.literal('marketing.fulfill_points_redemption'),
    redemptionId: brainV2Id,
    status: z.enum(['processing', 'shipped', 'completed', 'cancelled']).optional(),
    trackingNumber: z.string().trim().max(120).nullable().optional(),
    adminNote: z.string().trim().max(500).nullable().optional(),
  }),
  z.strictObject({
    idempotencyKey: common.idempotencyKey,
    expectedVersion: brainV2Version.optional(),
    reason: note.optional(),
    action: z.literal('marketing.upsert_wechat_article_draft'),
    slug: z.string().trim().regex(WECHAT_SLUG_RE).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    summary: z.string().trim().max(500).optional(),
    bodyMarkdown: z.string().max(20_000).optional(),
    cover: z.string().trim().max(500).optional(),
    issue: z.string().trim().max(40).optional(),
    scheduledDate: z.string().trim().max(10).nullable().optional(),
    publishedDate: z.string().trim().max(10).nullable().optional(),
    wechatUrl: z.string().trim().max(500).optional(),
    wechatFirst: z.boolean().optional(),
  }),
  z.strictObject({
    ...common,
    action: z.literal('order.update_shipping_info'),
    orderId: brainV2Id,
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().min(1).max(40),
    address: z.string().trim().min(1).max(400),
    institution: z.string().trim().max(160).nullable().optional(),
  }),
  z.strictObject({
    ...common,
    action: z.literal('order.archive_settled'),
    orderId: brainV2Id,
  }),
  z.strictObject({
    ...common,
    action: z.literal('after_sale.create_case'),
    orderId: brainV2Id,
    orderItemId: brainV2Id,
    quantity: positiveQuantity,
    issue: z.enum(Object.keys(afterSaleIssues) as [keyof typeof afterSaleIssues, ...(keyof typeof afterSaleIssues)[]]),
    channel: z.enum(['email', 'koncket', 'handoff', 'fulfillment']),
    note,
    relatedCents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    shortfallId: brainV2Id.nullable().optional(),
    originalParcelLineId: brainV2Id.nullable().optional(),
    reference: note.optional(),
    sha256: brainV2Version.optional(),
    occurredAt: z.string().trim().min(1).max(64).optional(),
    documentRow: z.number().int().positive().optional(),
  }),
  z.strictObject({
    idempotencyKey: common.idempotencyKey,
    expectedVersion: brainV2Version.optional(),
    reason: note.optional(),
    action: z.literal('support.upsert_public_kb_faq'),
    faqId: z.string().trim().regex(PUBLIC_KB_FAQ_ID_RE),
    category: z.string().trim().min(1).max(60),
    question: z.string().trim().min(1).max(240),
    answer: z.string().trim().min(1).max(800),
    published: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(9_999).optional(),
  }),
] as const;

const tier3CashPostingSchema = z.strictObject({ ...common, action: z.literal('finance.record_cash_posting'), orderId: brainV2Id,
  amountCents: positiveMoneyCents,
  payerName: note,
  accountTail4: z.string().regex(/^\d{4}$/).optional(),
  bankTrace: note,
  occurredAt: z.string().trim().min(1).max(64),
  reference: note,
  sha256: brainV2Version,
  description: note.optional() });

const tier3PurchaseApproveSchema = z.strictObject({ ...common, action: z.literal('purchase.approve'), orderId: brainV2Id,
  purchaseOrderId: brainV2Id.optional(),
  lines: z.array(purchaseLineOverrideSchema).min(1).max(50).optional() });

const tier3PurchaseConfirmAndPaySchema = z.strictObject({ ...common, action: z.literal('purchase.confirm_and_pay'), orderId: brainV2Id,
  purchaseOrderId: brainV2Id.optional(),
  lines: z.array(purchaseLineOverrideSchema).min(1).max(50).optional(),
  payment: purchasePaymentSchema });

const tier3PurchaseRecordPaymentSchema = z.strictObject({ ...common, action: z.literal('purchase.record_payment'), orderId: brainV2Id,
  purchaseOrderId: brainV2Id,
  payment: purchasePaymentSchema });

const tier3CustomerInvoiceSchema = z.strictObject({ ...common, action: z.literal('finance.record_customer_invoice'), orderId: brainV2Id,
  number: z.string().trim().min(1).max(80),
  issuer: note,
  recipient: note,
  grossCents: positiveMoneyCents,
  amountCents: positiveMoneyCents,
  issuedAt: z.string().trim().min(1).max(64),
  reference: note,
  sha256: brainV2Version,
  description: note.optional() });

const tier3AfterSaleApproveRefundSchema = z.strictObject({ ...common, action: z.literal('after_sale.approve_refund'), caseId: brainV2Id, orderId: brainV2Id.optional(),
  amountCents: positiveMoneyCents.optional(),
  recipient: note.optional(),
  destination: note.optional(),
  method: z.enum(['bank', 'alipay', 'other']).optional(),
  customerDecision: note.optional(),
  historyReview: note.optional(),
  note,
  reference: note,
  sha256: brainV2Version,
  occurredAt: z.string().trim().min(1).max(64),
  documentRow: z.number().int().positive().optional() });

const tier3OrderAdjustAmountSchema = z.strictObject({ ...common, action: z.literal('order.adjust_amount'), orderId: brainV2Id,
  op: z.enum(['create', 'delete']).default('create'),
  type: z.enum(['discount', 'shipping', 'tax', 'platform_fee', 'transfer_fee', 'manual']).optional(),
  label: z.string().trim().min(1).max(120).optional(),
  amountCents: z.number().int().refine(v => v !== 0 && Math.abs(v) <= 1_000_000_000).optional(),
  adjustmentId: brainV2Id.optional() });

const maxTwoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) <= 0.000001;
const nonnegativePrice = z.number().finite().min(0).max(1_000_000_000).refine(maxTwoDecimals);
const positivePrice = z.number().finite().positive().max(1_000_000_000).refine(maxTwoDecimals);
const tier3CatalogPublishOrRepriceSchema = z.strictObject({
  ...common,
  action: z.literal('catalog.publish_or_reprice_product'),
  productId: brainV2ProductId,
  isListed: z.boolean().optional(),
  pricingMode: z.enum(['fixed', 'inquiry']).optional(),
  price: nonnegativePrice.optional(),
  originalPrice: nonnegativePrice.nullable().optional(),
  promotionalPrice: positivePrice.nullable().optional(),
  minimumSalePrice: nonnegativePrice.nullable().optional(),
  costPrice: nonnegativePrice.nullable().optional(),
  costTaxBasis: z.enum(['included', 'excluded']).nullable().optional(),
  costVatRate: z.number().finite().min(0).max(1).nullable().optional(),
  variants: z.array(z.strictObject({
    variantId: brainV2VariantId,
    isActive: z.boolean().optional(),
    price: nonnegativePrice.optional(),
    originalPrice: nonnegativePrice.nullable().optional(),
    promotionalPrice: positivePrice.nullable().optional(),
    minimumSalePrice: nonnegativePrice.nullable().optional(),
    costPrice: nonnegativePrice.nullable().optional(),
    costTaxBasis: z.enum(['included', 'excluded']).nullable().optional(),
    costVatRate: z.number().finite().min(0).max(1).nullable().optional(),
  })).max(100).optional(),
});

const tier3InventoryWriteoffSchema = z.strictObject({
  ...common,
  action: z.literal('inventory.writeoff_stock_batch'),
  productId: brainV2ProductId,
  variantId: brainV2VariantId.nullable().optional(),
  batchId: brainV2Id,
  op: z.enum(['outbound', 'loss', 'stocktake_loss']),
  quantity: positiveQuantity.optional(),
  targetQuantity: z.number().int().min(0).max(1_000_000).optional(),
  reason: note,
});

const tier3BrandDiscountSchema = z.strictObject({
  ...common,
  action: z.literal('pricing.apply_brand_discount'),
  brandId: brainV2BrandId,
  defaultDiscountRate: z.number().finite().gt(0).lte(1),
  supplierQuoteRequiredAbove: z.number().finite().gt(0).lte(1_000_000_000).refine(maxTwoDecimals).nullable().optional(),
  reason: note,
});

const tier3ApproveCouponSchema = z.strictObject({
  ...common,
  action: z.literal('marketing.approve_coupon'),
  targetKind: z.enum(['template', 'instance']),
  couponId: brainV2Id,
  instanceId: brainV2Id.optional(),
  decision: z.enum(['approve', 'reject']),
  reason: note,
});

const tier3OrderCancelOrCloseSchema = z.strictObject({
  ...common,
  action: z.literal('order.cancel_or_close'),
  orderId: brainV2Id,
  status: z.enum(['cancelled', 'closed']),
  reason: note,
});

const tier3UserUpdatePricingAndTierSchema = z.strictObject({
  ...common,
  action: z.literal('user.update_pricing_and_tier'),
  userId: brainV2Id,
  tier: z.string().trim().min(1).max(64).optional(),
  discountRate: z.number().finite().min(0).max(2).nullable().optional(),
  brandDiscounts: z.record(z.string().trim().min(1).max(120), z.number().finite().min(0).max(2)).nullable().optional(),
  sourceTemplateId: brainV2Id.nullable().optional(),
  reason: note,
});

const tier3UserUpdateCreditAccountSchema = z.strictObject({
  ...common,
  action: z.literal('user.update_credit_account'),
  userId: brainV2Id,
  overrideLimit: z.number().finite().min(0).max(100_000_000).refine(maxTwoDecimals).nullable().optional(),
  temporaryLimit: z.number().finite().min(0).max(100_000_000).refine(maxTwoDecimals).optional(),
  temporaryUntil: z.string().trim().max(64).nullable().optional(),
  paymentTermDays: z.number().int().min(1).max(365).optional(),
  status: z.enum(['active', 'paused', 'credit_limited', 'overdue_hold']).optional(),
  reason: note,
});

const tier3BaseSchemas = [
  tier3CashPostingSchema,
  tier3PurchaseApproveSchema,
  tier3PurchaseConfirmAndPaySchema,
  tier3PurchaseRecordPaymentSchema,
  tier3CustomerInvoiceSchema,
  tier3AfterSaleApproveRefundSchema,
  tier3OrderAdjustAmountSchema,
  tier3CatalogPublishOrRepriceSchema,
  tier3InventoryWriteoffSchema,
  tier3BrandDiscountSchema,
  tier3ApproveCouponSchema,
  tier3OrderCancelOrCloseSchema,
  tier3UserUpdatePricingAndTierSchema,
  tier3UserUpdateCreditAccountSchema,
] as const;

const tier3ChallengeSchema = z.discriminatedUnion('action', tier3BaseSchemas);
const tier3ExecuteSchemas = [
  tier3CashPostingSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3PurchaseApproveSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3PurchaseConfirmAndPaySchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3PurchaseRecordPaymentSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3CustomerInvoiceSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3AfterSaleApproveRefundSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3OrderAdjustAmountSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3CatalogPublishOrRepriceSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3InventoryWriteoffSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3BrandDiscountSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3ApproveCouponSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3OrderCancelOrCloseSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3UserUpdatePricingAndTierSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
  tier3UserUpdateCreditAccountSchema.extend({ yubikeyAssertion: yubikeyAssertionSchema }),
] as const;

const inputSchema = z.discriminatedUnion('action', [
  ...l2Schemas,
  ...tier3ExecuteSchemas,
]);

type Input = z.infer<typeof inputSchema>;
type Tier3ChallengeInput = z.infer<typeof tier3ChallengeSchema>;
type Tier3Action = Tier3ChallengeInput['action'];
type AnyActionInput = Input | Tier3ChallengeInput;

const TIER3_ACTIONS = new Set<string>(tier3BaseSchemas.map(s => s.shape.action.value));

const permissions = {
  'inquiry.publish_quote': ['inquiries.write'],
  'order.accept': ['orders.read', 'orders.write'],
  'purchase.create_order': ['purchases.read', 'purchases.write'],
  'purchase.set_delivery_route': ['purchases.read', 'purchases.write'],
  'purchase.register_order': ['purchases.read', 'purchases.write'],
  'purchase.record_offline_or_manual': ['purchases.read', 'purchases.write'],
  'purchase.approve': ['purchases.read', 'purchases.write', 'purchases.approve'],
  'purchase.confirm_and_pay': ['purchases.read', 'purchases.write', 'purchases.approve', 'purchases.pay'],
  'purchase.record_payment': ['purchases.read', 'purchases.pay'],
  'fulfillment.record_dispatch': ['orders.read', 'orders.write'],
  'fulfillment.confirm_inbound_receipt': ['orders.read', 'orders.write'],
  'fulfillment.dispatch_from_warehouse': ['orders.read', 'orders.write'],
  'fulfillment.update_parcel_tracking': ['orders.read', 'orders.write'],
  'fulfillment.sync_tracking': ['orders.read', 'orders.write'],
  'finance.record_cash_posting': ['finance.read', 'finance.write'],
  'finance.record_supplier_invoice': ['finance.read', 'finance.write'],
  'finance.set_customer_invoice_condition': ['finance.read', 'finance.write'],
  'finance.record_customer_invoice': ['finance.read', 'finance.write'],
  'supplier.upsert_contact': ['inquiries.write'],
  'supplier.upsert_profile': ['admin.access'],
  'order.update_invoice_profile': ['orders.read', 'orders.write'],
  'user.update_profile': ['customers.write'],
  'organization.review': ['organizations.write'],
  'research_group.review': ['points.write'],
  'inquiry.record_supplier_quote': ['inquiries.write'],
  'user.approve': ['customers.write'],
  'user.reject': ['customers.write'],
  'user.set_freeze': ['customers.write'],
  'after_sale.claim_case': ['orders.read', 'orders.write'],
  'after_sale.record_technical_review': ['orders.read', 'orders.write'],
  'after_sale.approve_reship_or_exchange': ['purchases.read'],
  'after_sale.approve_refund': ['finance.read', 'finance.write'],
  'after_sale.close_case': ['orders.read', 'orders.write'],
  'order.adjust_amount': ['admin.access'],
  'catalog.upsert_product_draft': ['products.write'],
  'catalog.publish_or_reprice_product': ['products.write', 'pricing.write'],
  'inventory.adjust_stock_batch': ['inventory.write'],
  'inventory.writeoff_stock_batch': ['inventory.write'],
  'pricing.apply_brand_discount': ['pricing.write'],
  'marketing.upsert_promotion_draft': ['pricing.write'],
  'marketing.set_promotion_status': ['pricing.write'],
  'marketing.review_standard_coupon': ['pricing.write'],
  'marketing.approve_coupon': ['pricing.write'],
  'marketing.fulfill_points_redemption': ['points.write'],
  'marketing.upsert_wechat_article_draft': ['content.write'],
  'order.update_shipping_info': ['orders.read', 'orders.write'],
  'order.archive_settled': ['orders.read', 'orders.write'],
  'after_sale.create_case': ['orders.read', 'orders.write'],
  'support.upsert_public_kb_faq': ['content.write'],
  'order.cancel_or_close': ['orders.read', 'orders.write'],
  'user.update_pricing_and_tier': ['pricing.write'],
  'user.update_credit_account': ['finance.write'],
} as const satisfies Record<Input['action'], readonly AdminPermissionKey[]>;

const transaction = { isolationLevel: 'Serializable', timeout: 15_000, maxWait: 5_000 } as const;

const purchaseEvidenceReceipt = z.strictObject({
  declarationSource: z.literal('harness_machine'),
  humanReview: z.literal('pending'),
  machineDeclaredFields: z.array(purchaseTerms.keyof()),
  serverVerified: z.strictObject({
    writtenQuoteSha256: brainV2Version,
    shortageQuantity: z.number().int().positive(),
    supplierContactVersion: brainV2Version,
    computedLinePayableCents: z.number().int().positive(),
  }),
});

const receiptData = z.strictObject({
  action: z.enum([
    'inquiry.publish_quote', 'order.accept',
    'purchase.create_order', 'purchase.set_delivery_route', 'purchase.register_order',
    'purchase.record_offline_or_manual', 'purchase.approve', 'purchase.confirm_and_pay', 'purchase.record_payment',
    'fulfillment.record_dispatch', 'fulfillment.confirm_inbound_receipt', 'fulfillment.dispatch_from_warehouse',
    'fulfillment.update_parcel_tracking', 'fulfillment.sync_tracking',
    'finance.record_cash_posting', 'finance.record_supplier_invoice', 'finance.set_customer_invoice_condition', 'finance.record_customer_invoice',
    'supplier.upsert_contact', 'supplier.upsert_profile',
    'order.update_invoice_profile', 'user.update_profile',
    'organization.review', 'research_group.review', 'inquiry.record_supplier_quote',
    'user.approve', 'user.reject', 'user.set_freeze',
    'after_sale.claim_case', 'after_sale.record_technical_review', 'after_sale.approve_reship_or_exchange',
    'after_sale.approve_refund', 'after_sale.close_case', 'order.adjust_amount',
    'catalog.upsert_product_draft', 'catalog.publish_or_reprice_product',
    'inventory.adjust_stock_batch', 'inventory.writeoff_stock_batch',
    'pricing.apply_brand_discount',
    'marketing.upsert_promotion_draft', 'marketing.set_promotion_status',
    'marketing.review_standard_coupon', 'marketing.approve_coupon',
    'marketing.fulfill_points_redemption', 'marketing.upsert_wechat_article_draft',
    'order.update_shipping_info', 'order.archive_settled',
    'after_sale.create_case', 'support.upsert_public_kb_faq',
    'order.cancel_or_close', 'user.update_pricing_and_tier', 'user.update_credit_account',
  ]),
  subjectId: z.union([brainV2Id, brainV2BrandId, brainV2ProductId]),
  status: z.enum([
    'sent', 'confirmed', 'draft', 'ordered', 'dispatched', 'received',
    'saved', 'in_progress', 'approved', 'paid', 'posted', 'recorded',
    'claimed', 'closed', 'adjusted', 'rejected', 'frozen', 'active',
    'updated', 'synced', 'created', 'published', 'unlisted', 'repriced',
    'quarantined', 'written_off',
    'paused', 'ended', 'processing', 'shipped', 'completed', 'cancelled',
    'archived', 'opened',
  ]),
  newVersion: brainV2Version,
  quoteId: brainV2Id.optional(), quoteVersion: z.number().int().positive().optional(),
  orderId: brainV2Id.optional(), purchaseOrderId: brainV2Id.optional(), orderItemId: brainV2Id.optional(),
  parcelId: brainV2Id.optional(), shipmentId: brainV2Id.optional(),
  trackingId: brainV2Id.optional(),
  oldTrackingNumber: z.string().max(120).optional(),
  trackingNumber: z.string().max(120).optional(),
  syncSummary: z.strictObject({
    processed: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    skippedDisabled: z.boolean(),
  }).optional(),
  trackings: z.array(z.strictObject({
    trackingId: brainV2Id,
    carrierCode: z.string().max(40),
    waybillNo: z.string().max(120),
    displayStage: z.string().max(40),
    latestRemark: z.string().max(500).nullable(),
    latestAcceptTime: z.string().max(64).nullable(),
    isFinalStatus: z.boolean(),
    lastSyncAt: z.string().max(64).nullable(),
    syncFailCount: z.number().int().nonnegative(),
  })).optional(),
  forwardedShipmentId: brainV2Id.optional(), stockShipmentId: brainV2Id.optional(),
  activityId: brainV2Id.optional(), contactId: brainV2Id.optional(),
  supplierId: brainV2Id.optional(), agreementIds: z.array(brainV2Id).optional(),
  userId: brainV2Id.optional(),
  creditAccountId: brainV2Id.optional(),
  tier: z.string().max(64).optional(),
  organizationId: brainV2Id.optional(), organizationStatus: z.string().optional(),
  researchGroupId: brainV2Id.optional(),
  productId: brainV2ProductId.optional(),
  brandId: brainV2BrandId.optional(),
  inventoryAccountId: brainV2Id.optional(),
  batchId: brainV2Id.optional(),
  repricedQuoteCount: z.number().int().nonnegative().optional(),
  promotionId: brainV2Id.optional(),
  couponId: brainV2Id.optional(),
  couponInstanceId: brainV2Id.optional(),
  redemptionId: brainV2Id.optional(),
  slug: z.string().max(120).optional(),
  faqId: z.string().max(80).optional(),
  linkedUndispatchedPurchaseOrderIds: z.array(brainV2Id).optional(),
  inquiryId: brainV2Id.optional(), inquiryItemId: brainV2Id.optional(),
  reviewId: brainV2Id.optional(), replyHash: brainV2Version.optional(), readyToPublish: z.boolean().optional(),
  postingId: brainV2Id.optional(), invoiceId: brainV2Id.optional(), planId: brainV2Id.optional(),
  trigger: z.enum(invoiceTriggers).optional(), caseId: brainV2Id.optional(),
  adjustmentId: brainV2Id.optional(),
  deliveryRoute: deliveryRouteEnum.optional(),
  reconciled: z.boolean().optional(),
  releasedCents: z.number().int().nonnegative().optional(),
  remainingCents: z.number().int().nonnegative().optional(),
  paidCents: z.number().int().nonnegative().optional(),
  totalCents: z.number().int().nonnegative().optional(),
  amountCents: z.number().int().positive().optional(),
  customerState: z.string().optional(),
  supplierState: z.string().optional(),
  approvalStatus: z.enum(['pending', 'approved', 'rejected']).optional(), isFrozen: z.boolean().optional(),
  purchaseEvidence: purchaseEvidenceReceipt.optional(),
});

type Receipt = z.infer<typeof receiptData>;
type Effect = { result: Receipt; before: unknown; after: unknown };

function validateActionCrossFields(parsed: AnyActionInput) {
  if (parsed.action === 'fulfillment.dispatch_from_warehouse') {
    if ((parsed.forwardedLines?.length ?? 0) === 0 && (parsed.stockLines?.length ?? 0) === 0) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'order.adjust_amount') {
    if (parsed.op === 'create') {
      if (!parsed.type || !parsed.label || parsed.amountCents === undefined || parsed.adjustmentId !== undefined) {
        throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      }
    } else if (!parsed.adjustmentId || parsed.type !== undefined || parsed.label !== undefined || parsed.amountCents !== undefined) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'catalog.upsert_product_draft') {
    if (parsed.productId) {
      if (!parsed.expectedVersion) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      if (parsed.variants?.some(v => !v.id)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (!parsed.brand || !parsed.catalogNumber || !parsed.name || !parsed.category || !parsed.subcategory) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'catalog.publish_or_reprice_product') {
    const hasTopLevelChange = parsed.isListed !== undefined
      || parsed.pricingMode !== undefined
      || parsed.price !== undefined
      || parsed.originalPrice !== undefined
      || parsed.promotionalPrice !== undefined
      || parsed.minimumSalePrice !== undefined
      || parsed.costPrice !== undefined
      || parsed.costTaxBasis !== undefined
      || parsed.costVatRate !== undefined;
    if (!hasTopLevelChange && !(parsed.variants?.length)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'inventory.adjust_stock_batch') {
    if (parsed.op === 'receive') {
      if (!parsed.batchNumber || !parsed.quantity) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      if (parsed.expiryDate && !Number.isFinite(Date.parse(parsed.expiryDate))) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (parsed.op === 'quarantine') {
      if (!parsed.batchId || typeof parsed.quarantined !== 'boolean') throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (parsed.op === 'expiry') {
      if (!parsed.batchId || parsed.expiryDate === undefined) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      if (parsed.expiryDate && !Number.isFinite(Date.parse(parsed.expiryDate))) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (parsed.op === 'stocktake_gain') {
      if (!parsed.batchId || parsed.targetQuantity === undefined) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'inventory.writeoff_stock_batch') {
    if (parsed.op === 'stocktake_loss') {
      if (parsed.targetQuantity === undefined || parsed.quantity !== undefined) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (parsed.quantity === undefined || parsed.targetQuantity !== undefined) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'marketing.upsert_promotion_draft') {
    if (parsed.promotionId) {
      if (!parsed.expectedVersion) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (!parsed.name || !parsed.startsAt || !parsed.endsAt) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    } else if (!parsed.ruleDefinition && (parsed.type === undefined || parsed.value === undefined)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'marketing.review_standard_coupon' || parsed.action === 'marketing.approve_coupon') {
    if (parsed.targetKind === 'instance' && !parsed.instanceId) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (parsed.targetKind === 'template' && parsed.instanceId !== undefined) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'marketing.fulfill_points_redemption') {
    if (parsed.status === undefined && parsed.trackingNumber === undefined && parsed.adminNote === undefined) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'marketing.upsert_wechat_article_draft') {
    if (!parsed.slug && !parsed.title) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (parsed.scheduledDate && !isValidIsoCalendarDate(parsed.scheduledDate)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (parsed.publishedDate && !isValidIsoCalendarDate(parsed.publishedDate)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'user.update_pricing_and_tier') {
    if (
      parsed.tier === undefined
      && parsed.discountRate === undefined
      && parsed.brandDiscounts === undefined
      && parsed.sourceTemplateId === undefined
    ) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (
      parsed.sourceTemplateId !== undefined
      && parsed.sourceTemplateId !== null
      && (parsed.discountRate !== undefined || parsed.brandDiscounts !== undefined)
    ) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (parsed.brandDiscounts && Object.keys(parsed.brandDiscounts).length > 200) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
  }
  if (parsed.action === 'user.update_credit_account') {
    if (
      parsed.overrideLimit === undefined
      && parsed.temporaryLimit === undefined
      && parsed.temporaryUntil === undefined
      && parsed.paymentTermDays === undefined
      && parsed.status === undefined
    ) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (parsed.temporaryUntil !== undefined) {
      const parsedUntil = parseTemporaryUntilInput(parsed.temporaryUntil);
      if (!parsedUntil.ok) {
        throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      }
      if ((parsed.temporaryLimit ?? 0) > 0 && parsedUntil.value === null) {
        throw new BrainV2Error(400, 'TEMPORARY_UNTIL_REQUIRED');
      }
    }
  }
}

function parseInput(raw: unknown) {
  const action = z.looseObject({ action: z.string().min(1).max(160) }).safeParse(raw);
  if (!action.success) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  const actionName = action.data.action;
  if (!Object.hasOwn(permissions, actionName)) throw new BrainV2Error(403, 'TIER3_YUBIKEY_REQUIRED');
  if (TIER3_ACTIONS.has(actionName)) {
    const assertion = (raw as Record<string, unknown>).yubikeyAssertion;
    if (assertion === undefined || assertion === null || assertion === '') {
      throw new BrainV2Error(403, 'TIER3_YUBIKEY_REQUIRED');
    }
  }
  const parsed = brainV2Parse(inputSchema, raw);
  validateActionCrossFields(parsed);
  return parsed;
}

function parseTier3ChallengeInput(raw: unknown): Tier3ChallengeInput {
  const action = z.looseObject({ action: z.string().min(1).max(160) }).safeParse(raw);
  if (!action.success) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  if (!TIER3_ACTIONS.has(action.data.action)) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }
  const parsed = brainV2Parse(tier3ChallengeSchema, raw);
  validateActionCrossFields(parsed);
  return parsed;
}

function authorization(input: AnyActionInput, identity: BrainV2Identity) {
  identity.assertCurrent();
  const policy = identity.client.brainV2;
  if (!policy || !identity.client.scopes.includes('harness.brain.v2.execute')) throw new BrainV2Error(403, 'BRAIN_V2_FORBIDDEN');
  let allowed: boolean | undefined;
  switch (input.action) {
    case 'inquiry.publish_quote':
    case 'inquiry.record_supplier_quote':
      allowed = Boolean(policy.inquiryExecute || policy.inquiryIds?.includes(input.inquiryId));
      break;
    case 'order.accept':
    case 'order.update_invoice_profile':
      allowed = Boolean(policy.orderExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'order.adjust_amount':
      allowed = Boolean(policy.orderExecute || policy.financeExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'purchase.create_order':
    case 'purchase.set_delivery_route':
    case 'purchase.register_order':
    case 'purchase.record_offline_or_manual':
    case 'purchase.approve':
    case 'purchase.confirm_and_pay':
    case 'purchase.record_payment':
      allowed = Boolean(policy.purchaseExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'fulfillment.record_dispatch':
    case 'fulfillment.confirm_inbound_receipt':
    case 'fulfillment.dispatch_from_warehouse':
    case 'fulfillment.update_parcel_tracking':
    case 'fulfillment.sync_tracking':
      allowed = Boolean(policy.fulfillmentExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'finance.record_cash_posting':
    case 'finance.record_supplier_invoice':
    case 'finance.set_customer_invoice_condition':
    case 'finance.record_customer_invoice':
      allowed = Boolean(policy.financeExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'after_sale.claim_case':
    case 'after_sale.record_technical_review':
    case 'after_sale.approve_reship_or_exchange':
    case 'after_sale.approve_refund':
    case 'after_sale.close_case':
      allowed = Boolean(policy.afterSaleExecute || policy.afterSaleCaseIds?.includes(input.caseId));
      break;
    case 'user.approve':
    case 'user.reject':
    case 'user.set_freeze':
    case 'user.update_profile':
      allowed = policy.userIds?.includes(input.userId)
        || (input.action === 'user.set_freeze' ? Boolean(policy.userFreeze) : Boolean(policy.userReview));
      break;
    case 'organization.review':
      allowed = Boolean(policy.organizationReview);
      break;
    case 'research_group.review':
      allowed = Boolean(policy.researchGroupReview);
      break;
    case 'supplier.upsert_contact':
      allowed = input.contactId
        ? Boolean(policy.supplierExecute || policy.supplierContactIds?.includes(input.contactId))
        : Boolean(policy.supplierExecute || policy.supplierCreate);
      break;
    case 'supplier.upsert_profile':
      allowed = input.supplierId
        ? Boolean(policy.supplierExecute)
        : Boolean(policy.supplierExecute || policy.supplierCreate);
      break;
    case 'catalog.upsert_product_draft':
    case 'catalog.publish_or_reprice_product':
      allowed = Boolean(policy.catalogExecute);
      break;
    case 'inventory.adjust_stock_batch':
    case 'inventory.writeoff_stock_batch':
      allowed = Boolean(policy.inventoryExecute);
      break;
    case 'pricing.apply_brand_discount':
      allowed = Boolean(policy.pricingExecute);
      break;
    case 'marketing.upsert_promotion_draft':
    case 'marketing.set_promotion_status':
    case 'marketing.review_standard_coupon':
    case 'marketing.approve_coupon':
    case 'marketing.fulfill_points_redemption':
    case 'marketing.upsert_wechat_article_draft':
      allowed = Boolean(policy.marketingExecute);
      break;
    case 'order.update_shipping_info':
    case 'order.archive_settled':
      allowed = Boolean(policy.orderExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'after_sale.create_case':
      allowed = Boolean(policy.afterSaleExecute || policy.orderExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'support.upsert_public_kb_faq':
      allowed = Boolean(policy.contentExecute);
      break;
    case 'order.cancel_or_close':
      allowed = Boolean(policy.orderExecute || policy.financeExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'user.update_pricing_and_tier':
      allowed = Boolean(policy.pricingExecute || policy.userIds?.includes(input.userId));
      break;
    case 'user.update_credit_account':
      allowed = Boolean(policy.financeExecute || policy.userIds?.includes(input.userId));
      break;
  }
  if (!allowed) throw new BrainV2Error(403, 'BRAIN_V2_TARGET_FORBIDDEN');
  return policy.actorId;
}

function extraRequiredPermissions(input: AnyActionInput, current: readonly AdminPermissionKey[]): boolean {
  if (input.action === 'after_sale.record_technical_review' && input.authority === 'supplier') {
    return current.includes('purchases.write');
  }
  if (input.action === 'after_sale.approve_reship_or_exchange') {
    if (input.remedy === 'exchange' && !current.includes('purchases.approve')) return false;
    if (input.remedy === 'resend' && !current.includes('purchases.write')) return false;
    if (input.customerDecision !== undefined && !current.includes('orders.write')) return false;
  }
  if (input.action === 'order.adjust_amount') {
    return current.includes('orders.write') || current.includes('finance.write');
  }
  if (input.action === 'supplier.upsert_profile') {
    return current.includes('purchases.write') || current.includes('pricing.write');
  }
  if (input.action === 'catalog.publish_or_reprice_product') {
    const touchesCost = input.costPrice !== undefined
      || input.costTaxBasis !== undefined
      || input.costVatRate !== undefined
      || Boolean(input.variants?.some(v =>
        v.costPrice !== undefined || v.costTaxBasis !== undefined || v.costVatRate !== undefined));
    if (touchesCost && !current.includes('pricing.read')) return false;
  }
  return true;
}

export async function verifyBrainV2ActorPermissions(
  tx: Db,
  actorId: string,
  requiredPermissions: readonly AdminPermissionKey[],
) {
  const actor = await tx.user.findUnique({ where: { id: actorId },
    select: { id: true, email: true, role: true, isFrozen: true, isBlacklisted: true, approvalStatus: true } });
  if (!actor || actor.isFrozen || actor.isBlacklisted || actor.approvalStatus !== 'approved' || actor.role !== 'admin') {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  const current = await getAdminPermissions(actor, tx);
  if (!current.includes('admin.access') || requiredPermissions.some(key => !current.includes(key))) {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  return { id: actor.id, email: actor.email, permissions: current };
}

async function serviceActor(tx: Db, input: AnyActionInput, identity: BrainV2Identity) {
  const actorId = authorization(input, identity);
  const actor = await verifyBrainV2ActorPermissions(tx, actorId, permissions[input.action]);
  if (!extraRequiredPermissions(input, actor.permissions)) {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  return { id: actor.id, email: actor.email };
}

function version(actual: string, expected: string) {
  if (actual !== expected) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
}

function buildAdminAuthorization(
  permission: AdminPermissionKey,
  actorId: string,
  clientId: string,
  yubikeyAuthenticatorId?: string,
): PurchaseAuthorization & { actorId: string } {
  return {
    action: 'admin_sensitive',
    permission,
    actorId,
    sessionFingerprint: pricingContentHash({
      protocol: 'brain_v2_tier3',
      actorId,
      clientId,
      yubikeyAuthenticatorId: yubikeyAuthenticatorId ?? null,
    }),
    verifiedAt: new Date().toISOString(),
  };
}

const TIER3_ACTION_LABELS: Record<Tier3Action, string> = {
  'finance.record_cash_posting': '核验银行来款并核销应收',
  'purchase.approve': '审批采购单',
  'purchase.confirm_and_pay': '确认采购并登记付款',
  'purchase.record_payment': '登记采购付款',
  'finance.record_customer_invoice': '开具并登记客户发票',
  'after_sale.approve_refund': '批准售后退款',
  'order.adjust_amount': '调整订单金额',
  'catalog.publish_or_reprice_product': '商品上架/下架或调价',
  'inventory.writeoff_stock_batch': '自有库存出库/报损/盘亏核销',
  'pricing.apply_brand_discount': '调整品牌默认折扣与询价阈值',
  'marketing.approve_coupon': '优惠券二次授权审批',
  'order.cancel_or_close': '取消或关闭订单',
  'user.update_pricing_and_tier': '调整客户等级与专属折扣',
  'user.update_credit_account': '调整客户账期授信额度',
};

async function buildTier3HumanSummary(
  tx: Db,
  input: Tier3ChallengeInput,
  binding: string,
) {
  const actionLabel = TIER3_ACTION_LABELS[input.action];
  const base = {
    action: input.action,
    actionLabel,
    headline: `签批后执行：${actionLabel}`,
    actionHashShort: binding.slice(0, 12),
    ...(input.reason ? { reason: input.reason } : {}),
  };
  if (input.action === 'finance.record_cash_posting') {
    return {
      ...base,
      orderId: input.orderId,
      amountCents: input.amountCents,
      partyName: input.payerName,
    };
  }
  if (input.action === 'purchase.confirm_and_pay' || input.action === 'purchase.record_payment') {
    return {
      ...base,
      orderId: input.orderId,
      ...(input.purchaseOrderId ? { purchaseOrderId: input.purchaseOrderId } : {}),
      amountCents: input.payment.amountCents,
      partyName: input.payment.payee,
    };
  }
  if (input.action === 'purchase.approve') {
    const workspace = await purchaseWorkspace(tx, input.orderId).catch(() => null);
    const drafts = workspace?.orders.filter(o => o.status === 'draft' && !o.orderedBefore && o.paidCents === 0) ?? [];
    let po = input.purchaseOrderId
      ? workspace?.orders.find(o => o.id === input.purchaseOrderId)
      : drafts.length === 1 && !input.lines?.some(l => l.supplierContactId && l.terms)
        ? drafts[0]
        : undefined;
    if (!input.purchaseOrderId && !po && input.lines?.length && !input.lines.some(l => l.supplierContactId && l.terms)) {
      const lineIds = new Set(input.lines.map(l => l.orderItemId));
      const matched = drafts.filter(candidate => candidate.lines.some(l => lineIds.has(l.orderItemId)));
      if (matched.length === 1) po = matched[0];
    }
    const partyName = po
      ? (po.lines[0]?.terms.writtenSupplier || po.lines[0]?.terms.supplier)
      : input.lines?.[0]?.terms?.payee;
    let amountCents: number | undefined = po ? po.totalCents : undefined;
    if (!po && input.lines?.length && input.lines.every(l => typeof l.terms?.unitPriceCents === 'number' && l.terms.unitPriceCents > 0)) {
      const purchaseCtx = await brainV2PurchaseContext(tx, input.orderId).catch(() => null);
      if (purchaseCtx) {
        let total = 0;
        let allResolved = true;
        for (const l of input.lines) {
          const lineCtx = purchaseCtx.lines.find(c => c.item.id === l.orderItemId);
          const qty = lineCtx
            ? (lineCtx.shortageQuantity > 0 ? lineCtx.shortageQuantity : Number(lineCtx.item.quantity ?? 0))
            : 0;
          if (!qty || !l.terms?.unitPriceCents) {
            allResolved = false;
            break;
          }
          total += l.terms.unitPriceCents * qty;
        }
        if (allResolved && Number.isSafeInteger(total) && total > 0) amountCents = total;
      }
    }
    return {
      ...base,
      orderId: input.orderId,
      ...(po?.id || input.purchaseOrderId ? { purchaseOrderId: po?.id ?? input.purchaseOrderId } : {}),
      ...(amountCents !== undefined ? { amountCents } : {}),
      ...(partyName ? { partyName } : {}),
    };
  }
  if (input.action === 'finance.record_customer_invoice') {
    return {
      ...base,
      orderId: input.orderId,
      amountCents: input.amountCents,
      partyName: input.recipient,
    };
  }
  if (input.action === 'after_sale.approve_refund') {
    const row = await tx.afterSaleCase.findUnique({ where: { id: input.caseId }, include: afterSaleCaseInclude });
    let agreementAmount = input.amountCents;
    let partyName = input.recipient;
    if (row && ['awaiting_refund', 'refund_prepared'].includes(row.customerState)) {
      try {
        const terms = refundTerms(row);
        agreementAmount = agreementAmount ?? terms.amountCents;
        partyName = partyName ?? terms.recipient;
      } catch { /* fallback to input */ }
    }
    return {
      ...base,
      caseId: input.caseId,
      ...(row?.orderId || input.orderId ? { orderId: row?.orderId ?? input.orderId } : {}),
      ...(agreementAmount !== undefined ? { amountCents: agreementAmount } : {}),
      ...(partyName ? { partyName } : {}),
    };
  }
  if (input.action === 'catalog.publish_or_reprice_product') {
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      select: { id: true, brand: true, catalogNumber: true, name: true, isListed: true, price: true, pricingMode: true },
    });
    const parts: string[] = [];
    if (product) parts.push(`${product.brand} ${product.catalogNumber}（${product.name}）`);
    if (input.isListed !== undefined) parts.push(input.isListed ? '设为上架' : '设为下架');
    if (input.pricingMode !== undefined) parts.push(`计价模式→${input.pricingMode === 'fixed' ? '固定价' : '询价'}`);
    if (input.price !== undefined) parts.push(`目录价→¥${input.price.toFixed(2)}`);
    if (input.originalPrice !== undefined) {
      parts.push(input.originalPrice === null ? '清除原价' : `原价→¥${input.originalPrice.toFixed(2)}`);
    }
    if (input.promotionalPrice !== undefined) {
      parts.push(input.promotionalPrice === null ? '清除促销价' : `促销价→¥${input.promotionalPrice.toFixed(2)}`);
    }
    if (input.minimumSalePrice !== undefined) {
      parts.push(input.minimumSalePrice === null ? '清除最低保护价' : `最低保护价→¥${input.minimumSalePrice.toFixed(2)}`);
    }
    if (input.variants?.length) parts.push(`规格调整 ${input.variants.length} 项`);
    const touchesCost = input.costPrice !== undefined || input.costTaxBasis !== undefined || input.costVatRate !== undefined
      || Boolean(input.variants?.some(v => v.costPrice !== undefined || v.costTaxBasis !== undefined || v.costVatRate !== undefined));
    if (touchesCost) parts.push('含内部成本调整');
    return {
      ...base,
      headline: parts.length ? `签批后执行：${parts.join(' · ')}` : base.headline,
      partyName: product ? `${product.brand} ${product.catalogNumber}` : input.productId,
    };
  }
  if (input.action === 'inventory.writeoff_stock_batch') {
    const [product, batch] = await Promise.all([
      tx.product.findUnique({ where: { id: input.productId }, select: { brand: true, catalogNumber: true, name: true } }),
      tx.inventoryBatch.findFirst({
        where: { id: input.batchId, account: { productId: input.productId, variantId: input.variantId ?? null } },
        select: { batchNumber: true, quantity: true },
      }),
    ]);
    const opLabel = input.op === 'outbound' ? '出库' : input.op === 'loss' ? '报损' : '盘亏';
    const delta = input.op === 'stocktake_loss' && batch && input.targetQuantity !== undefined
      ? Math.max(0, batch.quantity - input.targetQuantity)
      : (input.quantity ?? 0);
    return {
      ...base,
      headline: `签批后执行：${opLabel} ${delta} 件（批次 ${batch?.batchNumber ?? input.batchId}）`,
      partyName: product ? `${product.brand} ${product.catalogNumber}` : input.productId,
    };
  }
  if (input.action === 'pricing.apply_brand_discount') {
    const brand = await tx.brand.findUnique({
      where: { id: input.brandId },
      select: { id: true, name: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true },
    });
    const products = brand ? await brandDiscountImpactProducts(brand.id, brand.name, tx) : [];
    const impact = products.length ? await findPricingQuoteImpact(products, tx) : { quoteIds: [], pendingOrderIds: [] };
    const beforeRate = brand?.defaultDiscountRate != null ? `${(brand.defaultDiscountRate * 100).toFixed(1)}%` : '未设';
    const afterRate = `${(input.defaultDiscountRate * 100).toFixed(1)}%`;
    const quoteLimitPart = input.supplierQuoteRequiredAbove !== undefined
      ? ` · 书面询价阈值→${input.supplierQuoteRequiredAbove === null ? '无' : `¥${input.supplierQuoteRequiredAbove}`}`
      : '';
    return {
      ...base,
      headline: `签批后执行：${brand?.name ?? input.brandId} 默认折扣 ${beforeRate} → ${afterRate}${quoteLimitPart}（影响 ${products.length} 个商品 / ${impact.quoteIds.length} 份报价 / ${impact.pendingOrderIds.length} 笔待审订单）`,
      partyName: brand?.name ?? input.brandId,
    };
  }
  if (input.action === 'marketing.approve_coupon') {
    const coupon = await tx.coupon.findUnique({
      where: { id: input.couponId },
      select: { id: true, name: true, type: true, threshold: true, discount: true, maxUses: true },
    });
    const inst = input.targetKind === 'instance' && input.instanceId
      ? await tx.couponInstance.findFirst({
          where: { id: input.instanceId, couponId: input.couponId },
          select: { id: true, code: true, status: true },
        })
      : null;
    const decisionLabel = input.decision === 'approve' ? '授权生效' : '驳回';
    const typeLabel = coupon?.type === 'unrestricted' ? '无门槛券' : '满减券';
    const valueText = coupon
      ? `${typeLabel} 减 ¥${coupon.discount.toFixed(2)}${coupon.threshold > 0 ? `（满 ¥${coupon.threshold.toFixed(2)}）` : ''}`
      : input.couponId;
    const maxText = coupon && coupon.maxUses > 0 ? ` · 上限 ${coupon.maxUses} 张` : '';
    const targetText = input.targetKind === 'instance'
      ? `券实例 ${inst?.code ?? input.instanceId}`
      : `券模板「${coupon?.name ?? input.couponId}」`;
    return {
      ...base,
      headline: `签批后执行：${decisionLabel}${targetText} · ${valueText}${maxText}`,
      partyName: coupon?.name ?? input.couponId,
      ...(coupon ? { amountCents: Math.round(coupon.discount * 100) } : {}),
    };
  }
  if (input.action === 'order.cancel_or_close') {
    const label = input.status === 'closed' ? '关闭订单' : '取消订单';
    return {
      ...base,
      headline: `签批后执行：${label} ${input.orderId}`,
      orderId: input.orderId,
    };
  }
  if (input.action === 'user.update_pricing_and_tier') {
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: { name: true, email: true, tier: true } });
    const parts: string[] = [];
    if (input.tier !== undefined) parts.push(`等级→${input.tier}`);
    if (input.discountRate !== undefined) parts.push(input.discountRate === null ? '清除整单折扣' : `整单折扣→${input.discountRate}`);
    if (input.brandDiscounts !== undefined) parts.push(input.brandDiscounts === null ? '清除品牌折扣' : `品牌折扣 ${Object.keys(input.brandDiscounts).length} 项`);
    if (input.sourceTemplateId !== undefined) parts.push(input.sourceTemplateId === null ? '解绑折扣模板' : `套用模板 ${input.sourceTemplateId}`);
    return {
      ...base,
      headline: `签批后执行：${u?.name || u?.email || input.userId} ${parts.join(' · ') || '定价更新'}`,
      partyName: u?.name || u?.email || input.userId,
    };
  }
  if (input.action === 'user.update_credit_account') {
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: { name: true, email: true } });
    const parts: string[] = [];
    if (input.overrideLimit !== undefined) parts.push(input.overrideLimit === null ? '永久额度→按等级默认' : `永久额度→¥${input.overrideLimit.toFixed(2)}`);
    if (input.temporaryLimit !== undefined) parts.push(`临时额度→¥${input.temporaryLimit.toFixed(2)}`);
    if (input.paymentTermDays !== undefined) parts.push(`账期→${input.paymentTermDays}天`);
    if (input.status !== undefined) parts.push(`状态→${input.status}`);
    return {
      ...base,
      headline: `签批后执行：${u?.name || u?.email || input.userId} ${parts.join(' · ') || '授信调整'}`,
      partyName: u?.name || u?.email || input.userId,
    };
  }
  const adjustOp = 'op' in input ? input.op : 'create';
  const adjustHeadline = adjustOp === 'delete'
    ? '签批后执行：撤销订单调价'
    : typeof input.amountCents === 'number'
      ? `签批后执行：${input.amountCents < 0 ? '订单减免' : '订单加收'} ¥${(Math.abs(input.amountCents) / 100).toFixed(2)}${input.label ? `（${input.label}）` : ''}`
      : base.headline;
  return {
    ...base,
    headline: adjustHeadline,
    orderId: input.orderId,
    ...(input.amountCents !== undefined ? { amountCents: Math.abs(input.amountCents) } : {}),
  };
}

export async function requestBrainV2Approval(raw: unknown, identity: BrainV2Identity) {
  const input = parseTier3ChallengeInput(raw);
  const actorId = authorization(input, identity);
  const binding = pricingContentHash({
    protocol: 'brain_v2_tier3',
    actorId,
    clientId: identity.client.clientId,
    region: identity.region,
    input,
  });
  return prisma.$transaction(async tx => {
    await serviceActor(tx, input, identity);
    const credential = await approvedBrainV2Credential(tx, identity);
    const challenge = await issueBrainV2Approval(tx, binding, identity, credential);
    const humanSummary = await buildTier3HumanSummary(tx, input, binding);
    identity.assertCurrent();
    return { ...challenge, humanSummary };
  }, transaction);
}

async function publishQuote(tx: Db, input: Extract<Input, { action: 'inquiry.publish_quote' }>, actor: PurchaseActor, identity: BrainV2Identity): Promise<Effect> {
  const { row, preview, expectedVersion } = await brainV2InquiryPreview(tx, input.inquiryId);
  version(expectedVersion, input.expectedVersion);
  if (!preview.data.readyToDraft || preview.data.lineReview.warnings.length) {
    throw new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  }

  const [items, draft] = await Promise.all([
    tx.inquiryItem.findMany({ where: { inquiryId: row.id }, orderBy: { position: 'asc' } }),
    currentCatalogRepricingDraft(tx, row.id),
  ]);
  const byId = new Map(items.map(item => [item.id, item]));
  const pendingDraft = draft?.items.filter(line => !jsonObject(line.metadata).repricingOrderId && line.quantity > line.orderedQty && line.available);
  const publishLines = pendingDraft?.map(line => ({ ...line, source: line.inquiryItemId ? byId.get(line.inquiryItemId) : null }))
    ?? items.map(line => ({ ...line, source: line }));
  if (!publishLines.length || publishLines.some(line => !line.source)) throw new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  const sentAt = new Date();
  const context = {
    db: tx, inquiryId: row.id, userId: row.userId, customerEmail: row.email, now: sentAt,
    allowQuoteRequired: true, allowManualAdjustment: false, allowClientFallback: false, strictQuantity: true,
    requireDiscountPriority: Boolean(draft),
  };
  const { verifiedItems } = await verifyAndPriceItems(publishLines.map(line => {
    const metadata = jsonObject(line.metadata);
    return { inquiryItemId: line.source?.id, productId: line.productId, catalogNumber: line.catalogNumber,
      variantId: typeof metadata.variantId === 'string' ? metadata.variantId : null,
      brand: typeof metadata.brand === 'string' ? metadata.brand : null,
      name: line.name, price: line.unitPrice ?? 0, quantity: line.quantity };
  }), context);
  await assertBrandDiscountPricesCurrent(tx, verifiedItems, context);
  if (verifiedItems.some(line => line.source !== 'db' || line.quoteRequired || !line.productId)) {
    throw new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  }
  const review = await reviewCommerceLinesWithCatalog(verifiedItems.map((line, index) => ({
    index, productId: line.productId, variantId: line.variantId, name: line.name, catalogNumber: line.catalogNumber,
    spec: line.spec, unitPrice: line.unitPrice, quantity: line.quantity,
  })), tx);
  if (review.errors.length || review.warnings.length) throw new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  const variants = await tx.productVariant.findMany({ where: { id: { in: verifiedItems.flatMap(item => item.variantId ? [item.variantId] : []) } },
    select: { id: true, packageType: true, baseQuantity: true } });
  const packaging = new Map(variants.map(variant => [variant.id, variant]));
  const lines = verifiedItems.map((priced, position) => {
    const line = publishLines[position];
    const metadata = jsonObject(line.metadata);
    const originalConstraint = readExplicitQuantityConstraint(metadata);
    const variantConstraint = packageConstraintFromVariant(priced.variantId ? packaging.get(priced.variantId) : null);
    const evidence = jsonObject(priced.pricingSnapshot);
    return { inquiryItemId: line.source?.id, position, productId: priced.productId, catalogNumber: priced.catalogNumber,
      name: priced.name, unitPrice: priced.unitPrice, quantity: priced.quantity, lineTotal: priced.lineTotal,
      leadTime: evidence.discountPolicy === 'supplier_written_reply' ? priced.leadTime : line.leadTime ?? priced.leadTime,
      available: line.available !== false && priced.available !== false,
      notes: typeof evidence.customerSupplyConditions === 'string' ? evidence.customerSupplyConditions : pendingDraft?.[position]?.notes ?? null,
      metadata: mergeQuoteConstraintMetadata(line.metadata, {
        minQuantity: originalConstraint.minQuantity ?? variantConstraint.minQuantity,
        quantityStep: originalConstraint.quantityStep ?? variantConstraint.quantityStep,
      }, priced.quantity),
      pricingSnapshot: priced.pricingSnapshot };
  });
  if (pendingDraft?.some((line, index) => {
    const current = lines[index];
    const prior = jsonObject(line.pricingSnapshot).discountInputsHash;
    return !prior || prior !== jsonObject(current.pricingSnapshot).discountInputsHash || line.unitPrice !== current.unitPrice
      || line.quantity !== current.quantity || line.productId !== current.productId
      || line.leadTime !== (current.leadTime ?? null) || line.notes !== current.notes;
  })) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  if (!draft && lines.some((line, index) => {
    const prior = preview.data.lines[index];
    return prior.productId !== line.productId || prior.quantity !== line.quantity || prior.unitPrice !== line.unitPrice;
  })) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  const supplierExpiry = lines.flatMap(line => {
    const validUntil = jsonObject(line.pricingSnapshot).supplierQuoteValidUntil;
    return typeof validUntil === 'string' && Number.isFinite(Date.parse(validUntil)) ? [Date.parse(validUntil)] : [];
  });
  const validUntil = new Date(Math.min(sentAt.getTime() + 30 * dayMilliseconds, ...supplierExpiry));
  if (validUntil <= sentAt) throw new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  identity.assertCurrent();
  const quote = await persistInquiryQuotePublication(tx, { inquiryId: row.id, customerEmail: row.email, actor, lines, sentAt, validUntil,
    expectedDraft: preview.data.catalogRepricingDraft ? { id: preview.data.catalogRepricingDraft.id, hash: preview.data.catalogRepricingDraft.contentHash } : undefined,
    notifyByEmail: false });
  const refreshed = await brainV2InquiryPreview(tx, row.id);
  return { result: { action: input.action, subjectId: row.id, status: 'sent', newVersion: refreshed.expectedVersion,
    quoteId: quote.id, quoteVersion: quote.version },
  before: { expectedVersion, publishDecision: preview.data.publishDecision },
  after: { quoteId: quote.id, quoteVersion: quote.version, subtotal: quote.subtotal, validUntil, emailQueued: false } };
}

async function acceptOrder(tx: Db, input: Extract<Input, { action: 'order.accept' }>, actor: PurchaseActor, identity: BrainV2Identity): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const current = await brainV2OrderAcceptance(tx, input.orderId);
  version(current.expectedVersion, input.expectedVersion);
  if (!current.allowed || !current.approvalVersion) throw new BrainV2Error(409, 'BRAIN_V2_ORDER_ACCEPTANCE_BLOCKED');
  identity.assertCurrent();
  const accepted = await acceptMerchantOrder(tx, { orderId: input.orderId, approvalVersion: current.approvalVersion, actor, reason: input.reason ?? null });
  if (accepted.inquiryId) {
    const inquiry = await tx.inquiry.findUnique({ where: { id: accepted.inquiryId }, select: { userId: true } });
    if (inquiry?.userId) await tx.user.updateMany({ where: { id: inquiry.userId }, data: { isNewUser: false } });
  }
  const refreshed = await brainV2OrderAcceptance(tx, input.orderId);
  return { result: { action: input.action, subjectId: input.orderId, orderId: input.orderId, status: 'confirmed',
    newVersion: refreshed.expectedVersion },
  before: { status: accepted.status, expectedVersion: current.expectedVersion },
  after: { status: 'confirmed', paymentMethod: accepted.paymentMethod, total: accepted.total } };
}

async function upsertContact(tx: Db, input: Extract<Input, { action: 'supplier.upsert_contact' }>, actor: PurchaseActor, identity: BrainV2Identity): Promise<Effect> {
  const prior = input.contactId ? await readContact(tx, input.contactId) : undefined;
  version(brainV2ContactVersion(prior), input.expectedVersion);
  const fields = { ...input.contact, ...(prior && { id: prior.id, revision: prior.revision }) };
  const preview = await previewLetterContact(fields, tx);
  identity.assertCurrent();
  const contact = await saveLetterContact({ ...fields, confirm: true, previewHash: preview.previewHash }, actor, tx);
  return { result: { action: input.action, subjectId: contact.id, contactId: contact.id, status: 'saved',
    newVersion: brainV2ContactVersion(contact) }, before: prior ?? null, after: contact };
}

function parseOptionalAgreementDate(raw: string | null | undefined): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  return parsed;
}

async function upsertSupplierProfile(
  tx: Db,
  input: Extract<Input, { action: 'supplier.upsert_profile' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const actorUser = await tx.user.findUniqueOrThrow({
    where: { id: actor.id },
    select: { id: true, email: true, role: true },
  });
  const actorPerms = await getAdminPermissions(actorUser, tx);
  const hasPricingWrite = actorPerms.includes('pricing.write');
  const agreementsInput = input.agreements ?? [];

  for (const ag of agreementsInput) {
    const hasCost = ag.regularCostDiscountRate !== undefined || ag.costTaxBasis !== undefined || ag.costVatRate !== undefined;
    if (hasCost && !hasPricingWrite) throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
    if (ag.costTaxBasis === 'excluded' && ag.regularCostDiscountRate != null && ag.costVatRate == null) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    const vf = parseOptionalAgreementDate(ag.validFrom);
    const vu = parseOptionalAgreementDate(ag.validUntil);
    if (vf && vu && vu.getTime() < vf.getTime()) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }

  const priorSupplier = input.supplierId
    ? await tx.supplier.findUnique({
        where: { id: input.supplierId },
        include: { brandAgreements: { orderBy: [{ priorityOrder: 'asc' }, { brandKey: 'asc' }] } },
      })
    : null;
  if (input.supplierId && !priorSupplier) throw new BrainV2Error(404, 'SUPPLIER_NOT_FOUND');

  const priorContacts = priorSupplier
    ? await tx.$queryRaw<Array<{ id: string; revision: number }>>`SELECT id, revision FROM BusinessLetterContact WHERE supplierId=${priorSupplier.id}`
    : [];
  version(
    brainV2SupplierProfileVersion(priorSupplier, priorSupplier?.brandAgreements ?? [], priorContacts),
    input.expectedVersion,
  );

  const normalizedName = input.supplier.name.trim();
  const normalizedCode = input.supplier.code === undefined ? undefined : (input.supplier.code?.trim() || null);
  const duplicateName = await tx.supplier.findFirst({
    where: { name: normalizedName, ...(priorSupplier ? { id: { not: priorSupplier.id } } : {}) },
    select: { id: true },
  });
  if (duplicateName) throw new BrainV2Error(409, 'BRAIN_V2_SUPPLIER_CONFLICT');
  if (normalizedCode) {
    const duplicateCode = await tx.supplier.findFirst({
      where: { code: normalizedCode, ...(priorSupplier ? { id: { not: priorSupplier.id } } : {}) },
      select: { id: true },
    });
    if (duplicateCode) throw new BrainV2Error(409, 'BRAIN_V2_SUPPLIER_CONFLICT');
  }

  if (priorSupplier && input.supplier.status !== undefined && input.supplier.status !== priorSupplier.status) {
    if (await supplierHasActiveCostBearingPrimaryAgreement(tx, priorSupplier.id) && !hasPricingWrite) {
      throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
    }
  }

  const { brandKeys: availableBrandKeys, brandIdByName } = await loadAvailableSupplierBrandKeys(tx);
  const resolvedAgreements = agreementsInput.map(ag => {
    const check = assertValidAgreementBrandKey(ag.brandKey, availableBrandKeys);
    if (!check.ok) throw new BrainV2Error(409, check.code);
    return { ag, brandKey: check.brandKey };
  });
  const seenKeys = new Set<string>();
  for (const { brandKey } of resolvedAgreements) {
    if (seenKeys.has(brandKey)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    seenKeys.add(brandKey);
  }

  const mergedAgreements = resolvedAgreements.map(({ ag, brandKey }) => {
    const existingAg = priorSupplier?.brandAgreements.find(a => a.brandKey === brandKey);
    const nextIsPrimary = ag.isPrimary ?? existingAg?.isPrimary ?? false;
    const nextStatus = ag.status ?? existingAg?.status ?? 'active';
    const nextPriority = nextIsPrimary ? 1 : (ag.priorityOrder ?? existingAg?.priorityOrder ?? 1);
    const vf = parseOptionalAgreementDate(ag.validFrom);
    const vu = parseOptionalAgreementDate(ag.validUntil);
    const effectiveValidFrom = vf !== undefined ? vf : (existingAg?.validFrom ?? null);
    const effectiveValidUntil = vu !== undefined ? vu : (existingAg?.validUntil ?? null);
    const effectiveCostRate = ag.regularCostDiscountRate !== undefined ? ag.regularCostDiscountRate : (existingAg?.regularCostDiscountRate ?? null);
    const effectiveTaxBasis = ag.costTaxBasis ?? (existingAg?.costTaxBasis as 'included' | 'excluded' | undefined) ?? 'included';
    const effectiveVatRate = effectiveTaxBasis === 'included'
      ? null
      : (ag.costVatRate !== undefined ? ag.costVatRate : (existingAg?.costVatRate ?? null));

    if (effectiveTaxBasis === 'excluded' && effectiveCostRate != null && effectiveVatRate == null) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (effectiveValidFrom && effectiveValidUntil && effectiveValidUntil.getTime() < effectiveValidFrom.getTime()) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }

    return {
      ag,
      brandKey,
      existingAg,
      nextIsPrimary,
      nextStatus,
      nextPriority,
      vf,
      vu,
      effectiveValidFrom,
      effectiveValidUntil,
      effectiveTaxBasis,
      effectiveVatRate,
    };
  });

  for (const item of mergedAgreements) {
    const { brandKey, existingAg, nextIsPrimary, nextStatus, effectiveValidFrom, effectiveValidUntil } = item;
    if (nextIsPrimary && nextStatus === 'active') {
      if (await hasActiveCostBearingPrimaryAgreement(tx, brandKey, existingAg?.id) && !hasPricingWrite) {
        throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
      }
    }
    if (existingAg && existingAg.regularCostDiscountRate != null) {
      const effectiveChanged = nextIsPrimary !== existingAg.isPrimary
        || nextStatus !== existingAg.status
        || (effectiveValidFrom?.getTime() ?? null) !== (existingAg.validFrom?.getTime() ?? null)
        || (effectiveValidUntil?.getTime() ?? null) !== (existingAg.validUntil?.getTime() ?? null);
      if (effectiveChanged && !hasPricingWrite) {
        throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
      }
    }
  }

  const cleanNullable = (v: string | null | undefined) => (v === undefined ? undefined : (v?.trim() || null));
  const supplierData = {
    name: normalizedName,
    ...(normalizedCode !== undefined ? { code: normalizedCode } : {}),
    ...(input.supplier.supplierType !== undefined ? { supplierType: input.supplier.supplierType } : {}),
    ...(input.supplier.status !== undefined ? { status: input.supplier.status } : {}),
    ...(input.supplier.region !== undefined ? { region: cleanNullable(input.supplier.region) } : {}),
    ...(input.supplier.websiteUrl !== undefined ? { websiteUrl: cleanNullable(input.supplier.websiteUrl) } : {}),
    ...(input.supplier.paymentTerms !== undefined ? { paymentTerms: cleanNullable(input.supplier.paymentTerms) } : {}),
    ...(input.supplier.notes !== undefined ? { notes: cleanNullable(input.supplier.notes) } : {}),
  };

  identity.assertCurrent();
  const savedSupplier = priorSupplier
    ? await tx.supplier.update({ where: { id: priorSupplier.id }, data: supplierData })
    : await tx.supplier.create({
        data: {
          ...supplierData,
          supplierType: input.supplier.supplierType ?? 'distributor',
          status: input.supplier.status ?? 'active',
        },
      });

  const savedAgreementIds: string[] = [];
  for (const item of mergedAgreements) {
    const { ag, brandKey, existingAg, nextIsPrimary, nextStatus, nextPriority, vf, vu, effectiveTaxBasis, effectiveVatRate } = item;
    if (nextIsPrimary && nextStatus === 'active') {
      await clearOtherPrimaryAgreements(tx, brandKey, existingAg?.id);
    }
    const patch = {
      isPrimary: nextIsPrimary,
      priorityOrder: nextPriority,
      status: nextStatus,
      ...(ag.supplyScope !== undefined ? { supplyScope: ag.supplyScope } : {}),
      ...(ag.procurementMode !== undefined ? { procurementMode: ag.procurementMode } : {}),
      ...(ag.portalOrderUrl !== undefined ? { portalOrderUrl: cleanNullable(ag.portalOrderUrl) } : {}),
      ...(ag.scopeNote !== undefined ? { scopeNote: cleanNullable(ag.scopeNote) } : {}),
      ...(ag.regularCostDiscountRate !== undefined ? { regularCostDiscountRate: ag.regularCostDiscountRate } : {}),
      ...(ag.costTaxBasis !== undefined ? { costTaxBasis: effectiveTaxBasis, costVatRate: effectiveVatRate } : {}),
      ...(ag.costTaxBasis === undefined && ag.costVatRate !== undefined ? { costVatRate: effectiveVatRate } : {}),
      ...(ag.catalogVersion !== undefined ? { catalogVersion: cleanNullable(ag.catalogVersion) } : {}),
      ...(ag.catalogUrl !== undefined ? { catalogUrl: cleanNullable(ag.catalogUrl) } : {}),
      ...(vf !== undefined ? { validFrom: vf } : {}),
      ...(vu !== undefined ? { validUntil: vu } : {}),
      ...(ag.leadTimeNote !== undefined ? { leadTimeNote: cleanNullable(ag.leadTimeNote) } : {}),
      ...(ag.paymentTerms !== undefined ? { paymentTerms: cleanNullable(ag.paymentTerms) } : {}),
      ...(ag.notes !== undefined ? { notes: cleanNullable(ag.notes) } : {}),
    };
    const upsertedAg = existingAg
      ? await tx.supplierBrandAgreement.update({ where: { id: existingAg.id }, data: patch })
      : await tx.supplierBrandAgreement.create({
          data: {
            supplierId: savedSupplier.id,
            brandKey,
            ...patch,
            supplyScope: ag.supplyScope ?? 'full',
            procurementMode: ag.procurementMode ?? 'quote_outreach',
            portalOrderUrl: cleanNullable(ag.portalOrderUrl) ?? null,
            costTaxBasis: effectiveTaxBasis,
            costVatRate: effectiveVatRate,
          },
        });
    savedAgreementIds.push(upsertedAg.id);
  }

  const freshAgreements = await tx.supplierBrandAgreement.findMany({
    where: { supplierId: savedSupplier.id },
    orderBy: [{ priorityOrder: 'asc' }, { brandKey: 'asc' }],
  });

  let savedContactId: string | undefined;
  if (input.contact) {
    const existingContact = input.contact.contactId ? await readContact(tx, input.contact.contactId) : undefined;
    if (existingContact && existingContact.supplierId && existingContact.supplierId !== savedSupplier.id) {
      throw new BrainV2Error(409, 'BRAIN_V2_SUPPLIER_CONFLICT');
    }
    const activeBrandKeys = freshAgreements.filter(a => a.status === 'active').map(a => a.brandKey);
    const derivedBrandIds = resolveParentBrandIdsForAgreements(activeBrandKeys, brandIdByName);
    const mergedBrandIds = [...new Set([...(existingContact?.brandIds ?? []), ...derivedBrandIds])].sort();
    const fields = {
      ...(existingContact ? { id: existingContact.id, revision: existingContact.revision } : {}),
      supplierId: savedSupplier.id,
      companyName: savedSupplier.name,
      contactName: input.contact.contactName,
      salutation: input.contact.salutation,
      email: input.contact.email,
      phone: input.contact.phone,
      qq: input.contact.qq,
      notes: input.contact.notes,
      enabled: input.contact.enabled,
      brandIds: mergedBrandIds,
      sourceReference: input.contact.sourceReference,
    };
    const preview = await previewLetterContact(fields, tx);
    identity.assertCurrent();
    const savedContact = await saveLetterContact({ ...fields, confirm: true, previewHash: preview.previewHash }, actor, tx);
    savedContactId = savedContact.id;
  }

  const freshContacts = await tx.$queryRaw<Array<{ id: string; revision: number }>>`SELECT id, revision FROM BusinessLetterContact WHERE supplierId=${savedSupplier.id}`;
  return {
    result: {
      action: input.action,
      subjectId: savedSupplier.id,
      supplierId: savedSupplier.id,
      ...(savedContactId ? { contactId: savedContactId } : {}),
      agreementIds: savedAgreementIds,
      status: 'saved',
      newVersion: brainV2SupplierProfileVersion(savedSupplier, freshAgreements, freshContacts),
    },
    before: priorSupplier ?? null,
    after: { supplier: savedSupplier, agreements: freshAgreements, contactId: savedContactId ?? null },
  };
}

async function updateOrderInvoiceProfile(
  tx: Db,
  input: Extract<Input, { action: 'order.update_invoice_profile' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const order = await tx.order.findUnique({
    where: { id: input.orderId },
    select: {
      id: true, status: true, archivedAt: true, paymentMethod: true,
      invoiceTitle: true, invoiceTaxId: true, cashWalletCentsUsed: true, total: true,
    },
  });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt || ['completed', 'cancelled', 'closed'].includes(order.status)) {
    throw new BrainV2Error(409, 'BRAIN_V2_ORDER_INVOICE_LOCKED');
  }
  const fullyPaidByBluePoints = isFullyPaidByBluePointsOrder({
    cashWalletCentsUsed: order.cashWalletCentsUsed,
    totalYuan: order.total,
  });
  if (!requiresOrderInvoice({ paymentMethod: order.paymentMethod, fullyPaidByBluePoints })) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }
  version(brainV2OrderInvoiceVersion(order), input.expectedVersion);

  const check = validateCorporateInvoiceInput({
    paymentMethod: order.paymentMethod,
    invoiceTitle: input.invoiceTitle,
    invoiceTaxId: input.invoiceTaxId,
    required: false,
    strictGb32100: true,
    fullyPaidByBluePoints,
  });
  if (!check.ok) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');

  identity.assertCurrent();
  const updated = await tx.order.update({
    where: { id: order.id },
    data: {
      invoiceTitle: check.invoiceTitle,
      invoiceTaxId: check.invoiceTaxId,
      events: {
        create: [{
          type: 'invoice_info_updated',
          actorId: actor.id,
          actorEmail: actor.email,
          message: 'AI 大脑更新了对公转账开票信息',
          metadata: JSON.stringify({
            source: 'harness_v2',
            invoiceTitle: check.invoiceTitle,
            invoiceTaxId: check.invoiceTaxId,
          }),
        }],
      },
    },
    select: {
      id: true, status: true, archivedAt: true, paymentMethod: true,
      invoiceTitle: true, invoiceTaxId: true,
    },
  });
  return {
    result: {
      action: input.action,
      subjectId: updated.id,
      orderId: updated.id,
      status: 'saved',
      newVersion: brainV2OrderInvoiceVersion(updated),
    },
    before: order,
    after: updated,
  };
}

async function updateCustomerProfile(
  tx: Db,
  input: Extract<Input, { action: 'user.update_profile' }>,
  identity: BrainV2Identity,
): Promise<Effect> {
  const current = await tx.user.findUnique({ where: { id: input.userId }, select: brainV2UserSelect });
  if (!current) throw new BrainV2Error(404, 'USER_NOT_FOUND');
  if (current.role !== 'customer' || isAdminEmail(current.email)) throw new BrainV2Error(403, 'ADMIN_USER_FORBIDDEN');
  if (current.deactivatedAt) throw new BrainV2Error(409, 'USER_DEACTIVATED');
  version(brainV2UserVersion(current), input.expectedVersion);

  const patch = input.profile;
  const data: Prisma.UserUpdateInput = {};
  const cleanStr = (v: string | null) => (v === null ? null : (v.trim() || null));

  if (patch.name !== undefined) data.name = cleanStr(patch.name);
  if (patch.phone !== undefined) {
    if (patch.phone === null || !patch.phone.trim()) {
      data.phone = null;
    } else {
      const normalized = normalizeChinaMobilePhone(patch.phone);
      if (!normalized) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      data.phone = normalized;
    }
  }
  if (patch.identity !== undefined) {
    const idCheck = normalizeAdminIdentity(patch.identity, current.identity);
    if (!idCheck.ok) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    data.identity = idCheck.identity;
  }
  if (patch.advisorName !== undefined) data.advisorName = cleanStr(patch.advisorName);
  if (patch.advisorPhone !== undefined) {
    if (patch.advisorPhone === null || !patch.advisorPhone.trim()) {
      data.advisorPhone = null;
    } else {
      const normalized = normalizeChinaMobilePhone(patch.advisorPhone);
      if (!normalized) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      data.advisorPhone = normalized;
    }
  }

  const touchesInstitution = patch.institutionType !== undefined
    || patch.institutionName !== undefined
    || patch.institutionUnit !== undefined
    || patch.department !== undefined
    || patch.institutionFacility !== undefined
    || patch.piLab !== undefined
    || patch.affiliatedLab !== undefined;

  if (touchesInstitution) {
    const nextInst = {
      institutionType: (patch.institutionType !== undefined ? cleanStr(patch.institutionType) : current.institutionType) ?? '',
      institutionName: (patch.institutionName !== undefined ? cleanStr(patch.institutionName) : (current.institutionName ?? current.school ?? current.institution)) ?? '',
      institutionUnit: (patch.institutionUnit !== undefined ? cleanStr(patch.institutionUnit) : (current.institutionUnit ?? current.college)) ?? '',
      department: (patch.department !== undefined ? cleanStr(patch.department) : (current.department ?? current.major)) ?? '',
      institutionFacility: (patch.institutionFacility !== undefined ? cleanStr(patch.institutionFacility) : (current.institutionFacility ?? current.building)) ?? '',
      piLab: (patch.piLab !== undefined ? cleanStr(patch.piLab) : current.piLab) ?? '',
      affiliatedLab: (patch.affiliatedLab !== undefined ? cleanStr(patch.affiliatedLab) : current.affiliatedLab) ?? '',
    };
    const legacySchool = buildLegacySchoolFields(nextInst);
    data.institutionType = nextInst.institutionType || null;
    data.institutionName = nextInst.institutionName || null;
    data.institutionUnit = nextInst.institutionUnit || null;
    data.department = nextInst.department || null;
    data.institutionFacility = nextInst.institutionFacility || null;
    data.piLab = nextInst.piLab || null;
    data.affiliatedLab = nextInst.affiliatedLab || null;
    data.institution = buildLegacyInstitution(nextInst) || null;
    data.school = legacySchool.school;
    data.college = legacySchool.college;
    data.major = legacySchool.major;
    data.building = legacySchool.building;
  }

  identity.assertCurrent();
  const updated = await tx.user.update({ where: { id: current.id }, data, select: brainV2UserSelect });
  return {
    result: {
      action: input.action,
      subjectId: updated.id,
      userId: updated.id,
      status: 'saved',
      newVersion: brainV2UserVersion(updated),
    },
    before: current,
    after: updated,
  };
}

async function reviewOrganizationAction(
  tx: Db,
  input: Extract<Input, { action: 'organization.review' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const before = await tx.organization.findUnique({
    where: { id: input.organizationId },
    select: { id: true, name: true, pendingName: true, status: true, ownerUserId: true, updatedAt: true },
  });
  if (!before) throw new BrainV2Error(404, 'ORGANIZATION_NOT_FOUND');
  version(brainV2OrganizationVersion(before), input.expectedVersion);

  identity.assertCurrent();
  await reviewOrganizationCreation(actor.id, input.organizationId, input.decision, tx);
  const updated = await tx.organization.findUniqueOrThrow({
    where: { id: input.organizationId },
    select: { id: true, name: true, pendingName: true, status: true, ownerUserId: true, updatedAt: true },
  });
  return {
    result: {
      action: input.action,
      subjectId: updated.id,
      organizationId: updated.id,
      organizationStatus: updated.status,
      status: input.decision === 'approve' ? 'approved' : 'rejected',
      newVersion: brainV2OrganizationVersion(updated),
    },
    before,
    after: { ...updated, ...(input.note ? { note: input.note } : {}) },
  };
}

async function reviewResearchGroupAction(
  tx: Db,
  input: Extract<Input, { action: 'research_group.review' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const before = await tx.researchGroup.findUnique({
    where: { id: input.researchGroupId },
    include: { members: { select: { id: true, userId: true, role: true } } },
  });
  if (!before) throw new BrainV2Error(404, 'RESEARCH_GROUP_NOT_FOUND');
  version(brainV2ResearchGroupVersion(before), input.expectedVersion);
  if (before.status !== 'pending') throw new BrainV2Error(409, 'BRAIN_V2_GROUP_ALREADY_REVIEWED');

  identity.assertCurrent();
  if (input.decision === 'approve') {
    const now = new Date();
    const res = await tx.researchGroup.updateMany({
      where: { id: before.id, status: 'pending' },
      data: {
        status: 'active',
        locked: true,
        lockedAt: now,
        reviewedAt: now,
        reviewedByEmail: actor.email || 'admin',
      },
    });
    if (res.count !== 1) throw new BrainV2Error(409, 'BRAIN_V2_GROUP_ALREADY_REVIEWED');
    const updated = await tx.researchGroup.findUniqueOrThrow({ where: { id: before.id } });
    return {
      result: {
        action: input.action,
        subjectId: updated.id,
        researchGroupId: updated.id,
        status: 'approved',
        newVersion: brainV2ResearchGroupVersion(updated),
      },
      before,
      after: { ...updated, ...(input.note ? { note: input.note } : {}) },
    };
  }

  if (before.points !== 0 || before.cashWalletCents !== 0 || before.rebatePoints !== 0) {
    throw new BrainV2Error(409, 'BRAIN_V2_GROUP_NONZERO_BALANCE');
  }
  const deleted = await tx.researchGroup.deleteMany({ where: { id: before.id, status: 'pending' } });
  if (deleted.count !== 1) throw new BrainV2Error(409, 'BRAIN_V2_GROUP_ALREADY_REVIEWED');
  return {
    result: {
      action: input.action,
      subjectId: before.id,
      researchGroupId: before.id,
      status: 'rejected',
      newVersion: brainV2ResearchGroupVersion(null, before.id),
    },
    before,
    after: { id: before.id, status: 'discarded', ...(input.note ? { note: input.note } : {}) },
  };
}

async function recordInquirySupplierQuoteAction(
  tx: Db,
  input: Extract<Input, { action: 'inquiry.record_supplier_quote' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const initial = await brainV2InquiryPreview(tx, input.inquiryId);
  version(initial.expectedVersion, input.expectedVersion);

  const prepared = await prepareSupplierQuoteReview(tx, {
    inquiryId: input.inquiryId,
    inquiryItemId: input.inquiryItemId,
    quantity: input.quantity,
    actor,
    ...(input.renewalReason ? { renewalReason: input.renewalReason } : {}),
  });
  if (input.reviewId && input.reviewId !== prepared.reviewId) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  if (input.requestHash && input.requestHash !== prepared.requestHash) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }

  const expectedCustomerPrice = prepared.scope.customerPricing.finalPrice;
  if (input.reply.customerUnitPrice !== undefined && input.reply.customerUnitPrice !== expectedCustomerPrice) {
    throw new BrainV2Error(409, 'BRAIN_V2_PRICING_CHANGED');
  }

  identity.assertCurrent();
  const recorded = await recordSupplierQuoteReply(tx, {
    inquiryId: input.inquiryId,
    reviewId: prepared.reviewId,
    requestHash: prepared.requestHash,
    reply: {
      ...input.reply,
      customerUnitPrice: expectedCustomerPrice,
    },
    actor,
  });
  const continuation = await continueOriginalQuoteForSupplierReview(tx, input.inquiryId, recorded.reviewId, actor);
  const checkedTask = await tx.backgroundTask.findUniqueOrThrow({ where: { id: recorded.reviewId } });
  await tx.backgroundTask.update({
    where: { id: recorded.reviewId },
    data: { result: JSON.stringify({ ...jsonObject(checkedTask.result), continuation }) },
  });

  const refreshed = await brainV2InquiryPreview(tx, input.inquiryId);
  return {
    result: {
      action: input.action,
      subjectId: input.inquiryId,
      inquiryId: input.inquiryId,
      inquiryItemId: recorded.inquiryItemId,
      reviewId: recorded.reviewId,
      replyHash: recorded.replyHash,
      readyToPublish: refreshed.preview.data.readyToDraft && !refreshed.preview.data.lineReview.warnings.length,
      status: 'saved',
      newVersion: refreshed.expectedVersion,
    },
    before: { expectedVersion: initial.expectedVersion, reviewId: prepared.reviewId },
    after: {
      reviewId: recorded.reviewId,
      replyHash: recorded.replyHash,
      supplierUnitPrice: input.reply.supplierUnitPrice,
      customerUnitPrice: expectedCustomerPrice,
      taxBasis: input.reply.taxBasis,
      leadTime: input.reply.leadTime,
      continuation,
    },
  };
}

async function buildMachineVerifiedTerms(
  tx: Db,
  line: Awaited<ReturnType<typeof brainV2PurchaseContext>>['lines'][number],
  supplierContactId: string,
  channelValue: z.infer<typeof channel>,
  rawTerms: z.infer<typeof tier3PurchaseTerms>,
) {
  const contact = await readContact(tx, supplierContactId);
  const brand = line.brandId ?? (line.brandName ? (await tx.brand.findUnique({ where: { name: line.brandName },
    select: { id: true } }))?.id : null);
  if (!contact.enabled || !brand || !contact.brandIds.includes(brand)
    || (channelValue === 'email' && !contact.email) || (channelValue === 'phone' && !contact.phone)) {
    throw new BrainV2Error(409, 'BRAIN_V2_SUPPLIER_NOT_MATCHED');
  }

  if (line.supplierQuote) {
    if (!line.canCreatePurchase) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
    const written = line.supplierQuote;
    if (written.taxBasis !== 'included') throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_TAX_REVIEW_REQUIRED');
    const linePayableCents = written.unitPriceCents * line.shortageQuantity;
    if (!Number.isSafeInteger(linePayableCents)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_PURCHASE_TERMS');
    const terms = normalizePurchaseTerms({
      ...rawTerms,
      supplier: contact.companyName,
      linePayableCents,
      deliveryRoute: rawTerms.deliveryRoute ?? 'supplier_to_libereal',
      sourceDocumentKind: 'single_item',
      sourceDocumentRow: undefined,
      writtenSupplier: written.supplier,
      unitPriceCents: written.unitPriceCents,
      currency: written.currency,
      taxBasis: written.taxBasis,
      leadTime: written.leadTime,
      validUntil: written.validUntil,
      supplierConditions: written.conditions,
      sourceReference: written.reference,
      sourceSha256: written.replyHash,
    });
    return { contact, written, linePayableCents, terms };
  }

  if (!line.canCreatePurchaseWithAdminApproval) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  if (rawTerms.taxBasis && rawTerms.taxBasis !== 'included') {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_TAX_REVIEW_REQUIRED');
  }
  if (
    !rawTerms.writtenSupplier
    || !rawTerms.unitPriceCents
    || rawTerms.currency !== 'CNY'
    || rawTerms.taxBasis !== 'included'
    || !rawTerms.leadTime
    || !rawTerms.validUntil
    || !rawTerms.supplierConditions
    || !rawTerms.sourceReference
    || !rawTerms.sourceSha256
  ) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_QUOTE_REQUIRED');
  }
  if (rawTerms.sourceDocumentKind === 'multiple_items' && !rawTerms.sourceDocumentRow) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_PURCHASE_TERMS');
  }
  const linePayableCents = rawTerms.unitPriceCents * line.shortageQuantity;
  if (!Number.isSafeInteger(linePayableCents)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_PURCHASE_TERMS');
  const sourceDocumentKind = rawTerms.sourceDocumentKind ?? 'single_item';
  const terms = normalizePurchaseTerms({
    ...rawTerms,
    supplier: contact.companyName,
    linePayableCents,
    deliveryRoute: rawTerms.deliveryRoute ?? 'supplier_to_libereal',
    sourceDocumentKind,
    ...(sourceDocumentKind === 'multiple_items' ? { sourceDocumentRow: rawTerms.sourceDocumentRow } : { sourceDocumentRow: undefined }),
    writtenSupplier: rawTerms.writtenSupplier,
    unitPriceCents: rawTerms.unitPriceCents,
    currency: 'CNY',
    taxBasis: 'included',
    leadTime: rawTerms.leadTime,
    validUntil: rawTerms.validUntil,
    supplierConditions: rawTerms.supplierConditions,
    sourceReference: rawTerms.sourceReference,
    sourceSha256: rawTerms.sourceSha256,
  });
  if (!terms.validUntil || Date.parse(terms.validUntil) <= Date.now()) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_QUOTE_CHANGED');
  }
  return { contact, written: null, linePayableCents, terms };
}

async function createPurchase(tx: Db, input: Extract<Input, { action: 'purchase.create_order' }>, actor: PurchaseActor,
  identity: BrainV2Identity, requestKey: string): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const context = await brainV2PurchaseContext(tx, input.orderId);
  const line = context.lines.find(row => row.item.id === input.orderItemId);
  if (!line) throw new BrainV2Error(404, 'BRAIN_V2_ORDER_LINE_NOT_FOUND');
  version(line.expectedVersion, input.expectedVersion);
  if (!line.supplierQuote) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_QUOTE_REQUIRED');
  if (!line.canCreatePurchase) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  const contact = await readContact(tx, input.supplierContactId);
  version(brainV2ContactVersion(contact), input.supplierExpectedVersion);
  const brand = line.brandId ?? (line.brandName ? (await tx.brand.findUnique({ where: { name: line.brandName },
    select: { id: true } }))?.id : null);
  if (!contact.enabled || !brand || !contact.brandIds.includes(brand)
    || (input.channel === 'email' && !contact.email) || (input.channel === 'phone' && !contact.phone)) {
    throw new BrainV2Error(409, 'BRAIN_V2_SUPPLIER_NOT_MATCHED');
  }
  identity.assertCurrent();
  const workspace = line.requirement ? context.workspace : await prepareOrderPurchases(tx, input.orderId, actor);
  const requirement = workspace.lines.find(candidate => candidate.orderItemId === input.orderItemId);
  if (!requirement || requirement.source.quantity !== line.shortageQuantity || requirement.purchaseOrderId) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }
  const written = requirement.source.written;
  if (!written || written.replyHash !== line.supplierQuote.replyHash || Date.parse(written.validUntil) <= Date.now()) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_QUOTE_CHANGED');
  }
  if (written.taxBasis !== 'included') throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_TAX_REVIEW_REQUIRED');
  const linePayableCents = written.unitPriceCents * requirement.source.quantity;
  if (!Number.isSafeInteger(linePayableCents)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_PURCHASE_TERMS');
  const terms = normalizePurchaseTerms({ ...input.terms, supplier: contact.companyName, linePayableCents,
    deliveryRoute: input.terms.deliveryRoute ?? 'supplier_to_libereal',
    sourceDocumentKind: 'single_item', writtenSupplier: written.supplier, unitPriceCents: written.unitPriceCents,
    currency: written.currency, taxBasis: written.taxBasis, leadTime: written.leadTime, validUntil: written.validUntil,
    supplierConditions: written.conditions, sourceReference: written.reference, sourceSha256: written.replyHash });
  const machineDraft = { clientId: identity.client.clientId, supplierQuoteHash: written.replyHash, quantity: requirement.source.quantity };
  const evidence = {
    declarationSource: 'harness_machine', humanReview: 'pending',
    machineDeclaredFields: purchaseTerms.keyof().options.filter(key => input.terms[key] !== undefined),
    serverVerified: { writtenQuoteSha256: written.replyHash, shortageQuantity: line.shortageQuantity,
      supplierContactVersion: brainV2ContactVersion(contact), computedLinePayableCents: linePayableCents },
  } satisfies z.infer<typeof purchaseEvidenceReceipt>;
  const saved = await savePurchaseLine(tx, { orderId: input.orderId, orderItemId: input.orderItemId,
    revision: requirement.revision, terms, machineDraft }, actor);
  const bound = saved.lines.find(candidate => candidate.orderItemId === input.orderItemId);
  const purchase = saved.orders.find(candidate => candidate.id === bound?.purchaseOrderId);
  if (!bound || bound.terms.verification || !purchase || purchase.status !== 'draft') {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_EVIDENCE_REQUIRED');
  }
  const activityId = await addPurchaseActivity(tx, { orderId: input.orderId, orderItemId: input.orderItemId,
    purchaseOrderId: purchase.id, actor, action: 'harness_purchase_draft_created', requestKey,
    detail: { channel: input.channel, supplierContactId: contact.id, supplierContactRevision: contact.revision,
      supplier: contact.companyName, sourceReference: terms.sourceReference, sourceSha256: terms.sourceSha256,
      requestedSupplierContact: { contactName: contact.contactName, email: contact.email, phone: contact.phone, qq: contact.qq },
      status: 'draft', purchaseEvidence: evidence } });
  const updated = await brainV2PurchaseContext(tx, input.orderId);
  const refreshed = updated.lines.find(candidate => candidate.item.id === input.orderItemId);
  if (!refreshed) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  return { result: { action: input.action, subjectId: input.orderId, orderId: input.orderId, orderItemId: input.orderItemId,
    purchaseOrderId: purchase.id, activityId, status: 'draft', newVersion: refreshed.expectedVersion, purchaseEvidence: evidence },
  before: { expectedVersion: line.expectedVersion, requirement: line.requirement },
  after: { purchaseOrderId: purchase.id, purchaseRevision: purchase.revision, lineRevision: bound.revision, terms: bound.terms,
    channel: input.channel, supplierContactId: contact.id, supplierContactRevision: contact.revision, activityId, purchaseEvidence: evidence } };
}

async function setPurchaseDeliveryRoute(
  tx: Db,
  input: Extract<Input, { action: 'purchase.set_delivery_route' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const context = await brainV2PurchaseContext(tx, input.orderId);
  const line = context.lines.find(row => row.item.id === input.orderItemId);
  if (!line) throw new BrainV2Error(404, 'BRAIN_V2_ORDER_LINE_NOT_FOUND');
  const po = line.requirement?.purchaseOrderId
    ? context.workspace.orders.find(row => row.id === line.requirement?.purchaseOrderId)
    : undefined;
  if (input.expectedVersion !== line.expectedVersion && input.expectedVersion !== context.expectedVersion && (!po || input.expectedVersion !== po.version)) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  if (po && (po.status !== 'draft' || po.orderedBefore || po.paidCents > 0)) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }
  if (!context.workspace.eligibility.eligible) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  const workspace = line.requirement ? context.workspace : await prepareOrderPurchases(tx, input.orderId, actor);
  const requirement = workspace.lines.find(candidate => candidate.orderItemId === input.orderItemId);
  if (!requirement) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');

  const updatedTerms = normalizePurchaseTerms({ ...requirement.terms, deliveryRoute: input.deliveryRoute });
  const priorDeliveryRoute = requirement.terms.deliveryRoute ?? null;
  identity.assertCurrent();
  const saved = requirement.terms.verification
    ? await savePurchaseLine(tx, {
        orderId: input.orderId, orderItemId: input.orderItemId, revision: requirement.revision,
        terms: updatedTerms, checkedEvidence: true,
      }, actor)
    : requirement.purchaseOrderId && requirement.source.written
      ? await savePurchaseLine(tx, {
          orderId: input.orderId, orderItemId: input.orderItemId, revision: requirement.revision,
          terms: updatedTerms,
          machineDraft: {
            clientId: identity.client.clientId,
            supplierQuoteHash: requirement.source.written.replyHash,
            quantity: requirement.source.quantity,
          },
        }, actor)
      : await savePurchaseLine(tx, {
          orderId: input.orderId, orderItemId: input.orderItemId, revision: requirement.revision,
          terms: updatedTerms, checkedEvidence: false,
        }, actor);

  const bound = saved.lines.find(candidate => candidate.orderItemId === input.orderItemId);
  const refreshed = await brainV2PurchaseContext(tx, input.orderId);
  const refreshedLine = refreshed.lines.find(candidate => candidate.item.id === input.orderItemId);
  if (!refreshedLine) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      orderItemId: input.orderItemId,
      ...(bound?.purchaseOrderId ? { purchaseOrderId: bound.purchaseOrderId } : {}),
      deliveryRoute: input.deliveryRoute,
      status: 'saved',
      newVersion: refreshedLine.expectedVersion,
    },
    before: { orderItemId: input.orderItemId, purchaseOrderId: requirement.purchaseOrderId, deliveryRoute: priorDeliveryRoute },
    after: { orderItemId: input.orderItemId, purchaseOrderId: bound?.purchaseOrderId ?? null, deliveryRoute: input.deliveryRoute },
  };
}

async function prepareAndApproveDraftPo(
  tx: Db,
  input: {
    orderId: string;
    expectedVersion: string;
    purchaseOrderId?: string;
    lines?: z.infer<typeof purchaseLineOverrideSchema>[];
  },
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
) {
  await brainV2OrderBounds(tx, input.orderId);
  const context = await brainV2PurchaseContext(tx, input.orderId);
  if (!context.workspace.eligibility.eligible || context.order.archivedAt || !['confirmed', 'partially_shipped'].includes(context.order.status)) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }
  const drafts = context.workspace.orders.filter(row => row.status === 'draft' && !row.orderedBefore && row.paidCents === 0);
  let targetPo = input.purchaseOrderId
    ? context.workspace.orders.find(row => row.id === input.purchaseOrderId)
    : drafts.length === 1 && !input.lines?.some(l => l.supplierContactId && l.terms)
      ? drafts[0]
      : undefined;

  if (input.purchaseOrderId && !targetPo) {
    throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
  }
  if (!input.purchaseOrderId && !targetPo && input.lines?.length && !input.lines.some(l => l.supplierContactId && l.terms)) {
    const lineIds = new Set(input.lines.map(l => l.orderItemId));
    const matched = drafts.filter(po => po.lines.some(l => lineIds.has(l.orderItemId)));
    if (matched.length === 1) targetPo = matched[0];
    else if (matched.length > 1) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }

  if (targetPo) {
    if (input.expectedVersion !== targetPo.version && input.expectedVersion !== context.expectedVersion) {
      throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
    }
    if (targetPo.status !== 'draft' || targetPo.orderedBefore || targetPo.paidCents > 0) {
      throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    }
    if (input.lines?.some(override => !targetPo!.lines.some(line => line.orderItemId === override.orderItemId))) {
      throw new BrainV2Error(404, 'BRAIN_V2_ORDER_LINE_NOT_FOUND');
    }
    for (const poLine of targetPo.lines) {
      const override = input.lines?.find(l => l.orderItemId === poLine.orderItemId);
      if (override || poLine.missing.length > 0 || !poLine.terms.verification) {
        const latestWorkspace = await purchaseWorkspace(tx, input.orderId);
        const reqLine = latestWorkspace.lines.find(l => l.orderItemId === poLine.orderItemId);
        if (!reqLine) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
        const merged = normalizePurchaseTerms({
          ...reqLine.terms,
          ...(override?.terms ? {
            ...override.terms,
            supplier: reqLine.terms.supplier,
            writtenSupplier: reqLine.terms.writtenSupplier,
            unitPriceCents: reqLine.terms.unitPriceCents,
            linePayableCents: reqLine.terms.linePayableCents,
            currency: reqLine.terms.currency,
            taxBasis: reqLine.terms.taxBasis,
            leadTime: reqLine.terms.leadTime,
            validUntil: reqLine.terms.validUntil,
            supplierConditions: reqLine.terms.supplierConditions,
            sourceReference: reqLine.terms.sourceReference,
            sourceSha256: reqLine.terms.sourceSha256,
          } : {}),
          deliveryRoute: override?.deliveryRoute ?? reqLine.terms.deliveryRoute ?? 'supplier_to_libereal',
        });
        await savePurchaseLine(tx, {
          orderId: input.orderId, orderItemId: poLine.orderItemId, revision: reqLine.revision,
          terms: merged, checkedEvidence: true,
        }, actor);
      }
    }
  } else {
    version(context.expectedVersion, input.expectedVersion);
    if (!input.lines?.length) throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
    const attachedPoIds = new Set<string>();
    for (const override of input.lines) {
      if (!override.supplierContactId || !override.terms) {
        throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_EVIDENCE_REQUIRED');
      }
      const lineCtx = context.lines.find(l => l.item.id === override.orderItemId);
      if (!lineCtx) throw new BrainV2Error(404, 'BRAIN_V2_ORDER_LINE_NOT_FOUND');
      const { contact, terms } = await buildMachineVerifiedTerms(
        tx, lineCtx, override.supplierContactId, override.channel ?? 'email',
        { ...override.terms, ...(override.deliveryRoute ? { deliveryRoute: override.deliveryRoute } : {}) },
      );
      if (override.supplierExpectedVersion) {
        version(brainV2ContactVersion(contact), override.supplierExpectedVersion);
      }
      let workspace = await purchaseWorkspace(tx, input.orderId);
      if (!workspace.lines.some(l => l.orderItemId === override.orderItemId)) {
        workspace = await prepareOrderPurchases(tx, input.orderId, actor);
      }
      const reqLine = workspace.lines.find(l => l.orderItemId === override.orderItemId);
      if (!reqLine || reqLine.purchaseOrderId) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
      const saved = await savePurchaseLine(tx, {
        orderId: input.orderId, orderItemId: override.orderItemId, revision: reqLine.revision,
        terms, checkedEvidence: true,
      }, actor);
      const bound = saved.lines.find(l => l.orderItemId === override.orderItemId);
      if (!bound?.purchaseOrderId) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_EVIDENCE_REQUIRED');
      attachedPoIds.add(bound.purchaseOrderId);
    }
    if (attachedPoIds.size !== 1) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    const poId = [...attachedPoIds][0];
    const afterAttach = await purchaseWorkspace(tx, input.orderId);
    targetPo = afterAttach.orders.find(o => o.id === poId);
    if (!targetPo) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }

  const latestBeforeApprove = await purchaseWorkspace(tx, input.orderId);
  const poToApprove = latestBeforeApprove.orders.find(o => o.id === targetPo!.id);
  if (!poToApprove || poToApprove.status !== 'draft') throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');

  identity.assertCurrent();
  const approveInput = {
    orderId: input.orderId,
    purchaseOrderId: poToApprove.id,
    action: 'approve' as const,
    version: poToApprove.version,
    requestId: `${requestKey}:approve`,
  };
  const approvePreview = await previewPurchaseAction(tx, approveInput, actor);
  const approveAuth = buildAdminAuthorization('purchases.approve', actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  const afterApprove = await applyPurchaseAction(tx, { ...approveInput, actionHash: approvePreview.actionHash }, actor, approveAuth);
  const approvedPo = afterApprove.orders.find(o => o.id === poToApprove.id)!;
  const approvalActivity = approvedPo.ledger.findLast(row => row.action === 'approve');
  if (!approvalActivity) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  return { poBefore: poToApprove, approvedPo, approvalId: approvalActivity.id };
}

async function approvePurchaseOrder(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'purchase.approve' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
): Promise<Effect> {
  const { poBefore, approvedPo } = await prepareAndApproveDraftPo(
    tx, input, actor, identity, requestKey, yubikeyAuthenticatorId,
  );
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      purchaseOrderId: approvedPo.id,
      status: 'approved',
      totalCents: approvedPo.totalCents,
      paidCents: approvedPo.paidCents,
      newVersion: approvedPo.version,
    },
    before: { purchaseOrderId: poBefore.id, status: poBefore.status, version: poBefore.version },
    after: { purchaseOrderId: approvedPo.id, status: approvedPo.status, version: approvedPo.version, totalCents: approvedPo.totalCents },
  };
}

async function confirmAndPayPurchaseOrder(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'purchase.confirm_and_pay' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
): Promise<Effect> {
  const { poBefore, approvedPo, approvalId } = await prepareAndApproveDraftPo(
    tx, input, actor, identity, requestKey, yubikeyAuthenticatorId,
  );
  identity.assertCurrent();
  const payInput = {
    orderId: input.orderId,
    purchaseOrderId: approvedPo.id,
    action: 'record_payment' as const,
    version: approvedPo.version,
    requestId: `${requestKey}:payment`,
    amountCents: input.payment.amountCents,
    payee: input.payment.payee,
    bankTrace: input.payment.bankTrace,
    occurredAt: input.payment.occurredAt,
    reference: input.payment.reference,
    referenceSha256: input.payment.referenceSha256,
    conditionReference: input.payment.conditionReference ?? '经办人YubiKey签批核实采购条款与预付条件',
  };
  const internalOptions = { coApprovedInSameTx: { approvalId } };
  const payPreview = await previewPurchaseAction(tx, payInput, actor, internalOptions);
  const payAuth = buildAdminAuthorization('purchases.pay', actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  const afterPay = await applyPurchaseAction(
    tx, { ...payInput, actionHash: payPreview.actionHash }, actor, payAuth, internalOptions,
  );
  const finalPo = afterPay.orders.find(o => o.id === approvedPo.id)!;
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      purchaseOrderId: finalPo.id,
      status: 'approved',
      paidCents: finalPo.paidCents,
      totalCents: finalPo.totalCents,
      newVersion: finalPo.version,
    },
    before: { purchaseOrderId: poBefore.id, status: poBefore.status, paidCents: poBefore.paidCents, version: poBefore.version },
    after: {
      purchaseOrderId: finalPo.id, status: finalPo.status, paidCents: finalPo.paidCents,
      totalCents: finalPo.totalCents, version: finalPo.version,
      ...(input.payment.accountTail4 ? { accountTail4: input.payment.accountTail4 } : {}),
    },
  };
}

async function recordStandalonePurchasePayment(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'purchase.record_payment' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const context = await brainV2PurchaseContext(tx, input.orderId);
  const po = context.workspace.orders.find(row => row.id === input.purchaseOrderId);
  if (!po) throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
  if (input.expectedVersion !== po.version && input.expectedVersion !== context.expectedVersion) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  identity.assertCurrent();
  const payInput = {
    orderId: input.orderId,
    purchaseOrderId: po.id,
    action: 'record_payment' as const,
    version: po.version,
    requestId: requestKey,
    amountCents: input.payment.amountCents,
    payee: input.payment.payee,
    bankTrace: input.payment.bankTrace,
    occurredAt: input.payment.occurredAt,
    reference: input.payment.reference,
    referenceSha256: input.payment.referenceSha256,
    conditionReference: input.payment.conditionReference ?? '经办人YubiKey签批登记采购付款',
  };
  const payPreview = await previewPurchaseAction(tx, payInput, actor);
  const payAuth = buildAdminAuthorization('purchases.pay', actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  const afterPay = await applyPurchaseAction(tx, { ...payInput, actionHash: payPreview.actionHash }, actor, payAuth);
  const finalPo = afterPay.orders.find(row => row.id === po.id)!;
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      purchaseOrderId: finalPo.id,
      status: 'paid',
      paidCents: finalPo.paidCents,
      totalCents: finalPo.totalCents,
      newVersion: finalPo.version,
    },
    before: { purchaseOrderId: po.id, status: po.status, paidCents: po.paidCents, version: po.version },
    after: { purchaseOrderId: finalPo.id, status: finalPo.status, paidCents: finalPo.paidCents, totalCents: finalPo.totalCents, version: finalPo.version },
  };
}

async function registerPurchaseOrder(
  tx: Db,
  input: Extract<Input, { action: 'purchase.register_order' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const { workspace, expectedVersion } = await brainV2PurchaseContext(tx, input.orderId);
  const po = workspace.orders.find(row => row.id === input.purchaseOrderId);
  if (!po) throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
  if (input.expectedVersion !== expectedVersion && input.expectedVersion !== po.version) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  if (po.status !== 'approved' || po.orderedBefore || po.commitmentState !== 'ordinary') {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_NOT_APPROVED');
  }
  if (po.paymentExceptions.some(ex => !ex.postingId)) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_PAYMENT_EXCEPTION');
  }
  const fullyPaid = po.totalCents > 0 && po.paidCents >= po.totalCents;
  const creditReleased = po.lines.length > 0 && po.lines.every(line => isMonthlyCreditTermsText(line.terms.paymentTerms));
  if (!fullyPaid && !creditReleased) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_PAYMENT_REQUIRED');
  }
  identity.assertCurrent();
  const actionInput = {
    orderId: input.orderId,
    purchaseOrderId: input.purchaseOrderId,
    action: 'register_order' as const,
    version: po.version,
    requestId: requestKey,
    occurredAt: input.occurredAt,
    reference: input.reference,
    referenceSha256: input.referenceSha256,
  };
  const preview = await previewPurchaseAction(tx, actionInput, actor);
  await applyPurchaseAction(tx, { ...actionInput, actionHash: preview.actionHash }, actor);
  const refreshed = await brainV2PurchaseContext(tx, input.orderId);
  const updatedPo = refreshed.workspace.orders.find(row => row.id === input.purchaseOrderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      purchaseOrderId: input.purchaseOrderId,
      status: 'ordered',
      newVersion: updatedPo?.version ?? refreshed.expectedVersion,
    },
    before: { purchaseOrderId: po.id, status: po.status, version: po.version, paidCents: po.paidCents, totalCents: po.totalCents },
    after: { purchaseOrderId: po.id, status: updatedPo?.status ?? 'ordered', version: updatedPo?.version ?? refreshed.expectedVersion, reference: input.reference },
  };
}

async function recordFulfillmentDispatch(
  tx: Db,
  input: Extract<Input, { action: 'fulfillment.record_dispatch' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const [order, workspace, parcels] = await Promise.all([
    tx.order.findUnique({ where: { id: input.orderId }, select: { id: true, status: true, archivedAt: true } }),
    purchaseWorkspace(tx, input.orderId),
    tx.fulfillmentParcel.findMany({ where: { orderId: input.orderId }, orderBy: { id: 'asc' }, select: { id: true } }),
  ]);
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt || !['confirmed', 'partially_shipped'].includes(order.status)) {
    throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED');
  }
  const currentVersion = pricingContentHash({
    subject: 'fulfillment_dispatch',
    orderStatus: order.status,
    purchaseVersions: workspace.orders.map(po => [po.id, po.version]),
    parcelIds: parcels.map(parcel => parcel.id),
  });
  version(currentVersion, input.expectedVersion);
  for (const requested of input.lines) {
    const po = workspace.orders.find(row => row.id === requested.purchaseOrderId);
    const poLine = po?.lines.find(line => line.orderItemId === requested.orderItemId);
    if (!po || !poLine) throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
    const lineRoute = poLine.terms.deliveryRoute ?? 'supplier_to_libereal';
    if (lineRoute !== input.route) {
      throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ROUTE_MISMATCH');
    }
  }
  identity.assertCurrent();
  const dispatchPayload = {
    requestId: requestKey,
    route: input.route,
    lines: input.lines.map(line => ({
      purchaseOrderId: line.purchaseOrderId,
      orderItemId: line.orderItemId,
      quantity: line.quantity,
    })),
    carrier: input.carrier,
    trackingNumber: input.trackingNumber,
    ...(input.checkPhoneLast4 ? { checkPhoneLast4: input.checkPhoneLast4 } : {}),
    ...(input.packageLabel ? { packageLabel: input.packageLabel } : {}),
    occurredAt: input.occurredAt,
    reference: input.reference,
    sha256: input.sha256,
    documentRow: input.documentRow ?? 1,
  };
  const preview = await previewDispatchParcel(tx, input.orderId, dispatchPayload, actor);
  const parcel = await dispatchParcel(tx, input.orderId, dispatchPayload, actor, preview.actionHash);
  const [refreshedOrder, refreshedWorkspace, refreshedParcels] = await Promise.all([
    tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { status: true } }),
    purchaseWorkspace(tx, input.orderId),
    tx.fulfillmentParcel.findMany({
      where: { orderId: input.orderId },
      orderBy: { id: 'asc' },
      select: { id: true },
    }),
  ]);
  const newVersion = pricingContentHash({
    subject: 'fulfillment_dispatch',
    orderStatus: refreshedOrder.status,
    purchaseVersions: refreshedWorkspace.orders.map(po => [po.id, po.version]),
    parcelIds: refreshedParcels.map(row => row.id),
  });
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      status: 'dispatched',
      parcelId: parcel.id,
      ...(parcel.shipmentId ? { shipmentId: parcel.shipmentId } : {}),
      newVersion,
    },
    before: { expectedVersion: currentVersion, orderStatus: order.status, parcelCount: parcels.length },
    after: { parcelId: parcel.id, shipmentId: parcel.shipmentId, route: input.route, carrier: input.carrier, trackingNumber: input.trackingNumber, orderStatus: refreshedOrder.status },
  };
}

async function confirmInboundReceipt(
  tx: Db,
  input: Extract<Input, { action: 'fulfillment.confirm_inbound_receipt' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { id: true, status: true, archivedAt: true } });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt) throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED');

  const currentVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  version(currentVersion, input.expectedVersion);

  const parcel = await tx.fulfillmentParcel.findFirst({
    where: { id: input.parcelId, orderId: input.orderId },
    include: parcelInclude,
  });
  if (!parcel) throw new BrainV2Error(404, 'BRAIN_V2_PARCEL_NOT_FOUND');
  if (parcel.route !== 'supplier_to_libereal' || parcel.status === 'exception') {
    throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ROUTE_MISMATCH');
  }

  const purchasing = await purchaseWorkspace(tx, input.orderId);
  const resolvedLines = [];
  for (const row of input.lines) {
    const parcelLine = parcel.lines.find(line => line.id === row.parcelLineId);
    if (!parcelLine) throw new BrainV2Error(404, 'BRAIN_V2_PARCEL_LINE_NOT_FOUND');
    const purchase = purchasing.orders.find(po => po.id === parcelLine.purchaseOrderId);
    const source = purchase?.lines.find(item => item.orderItemId === parcelLine.orderItemId)?.source;
    if (!purchase || !source) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    const options = await receiptInventoryOptions(tx, source, purchase.version);
    const knownAccounts = new Set(parcelLine.receipts.map(r => r.inventoryBatch.inventoryAccountId));
    const previousAccountId = knownAccounts.size === 1 ? knownAccounts.values().next().value : undefined;
    const selected = selectReceiptInventory(options, {
      productId: row.productId ?? null,
      variantId: row.variantId ?? null,
      inventoryAccountId: row.inventoryAccountId ?? null,
      identityReference: row.identityReference,
      identitySha256: row.identitySha256,
      identityDocumentRow: row.identityDocumentRow,
    }, previousAccountId);
    resolvedLines.push({
      parcelLineId: row.parcelLineId,
      quantity: row.quantity,
      batchNumber: row.batchNumber,
      productId: selected.productId,
      ...(selected.variantId ? { variantId: selected.variantId } : {}),
      ...(selected.inventoryAccountId ? { inventoryAccountId: selected.inventoryAccountId } : {}),
      ...(row.identityReference ? { identityReference: row.identityReference } : {}),
      ...(row.identitySha256 ? { identitySha256: row.identitySha256 } : {}),
      ...(row.identityDocumentRow !== undefined ? { identityDocumentRow: row.identityDocumentRow } : {}),
    });
  }

  identity.assertCurrent();
  const eventPayload = {
    requestId: requestKey,
    kind: 'warehouse_receipt' as const,
    lines: resolvedLines,
    occurredAt: input.occurredAt,
    reference: input.reference,
    sha256: input.sha256,
    documentRow: input.documentRow ?? 1,
    description: input.description ?? '仓库核对并确认采购入库签收',
  };
  const preview = await previewParcelEvent(tx, input.orderId, input.parcelId, eventPayload, actor);
  const updatedParcel = await recordParcelEvent(tx, input.orderId, input.parcelId, eventPayload, actor, preview.actionHash);
  const newVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      parcelId: updatedParcel.id,
      status: 'received',
      newVersion,
    },
    before: { expectedVersion: currentVersion, parcelId: parcel.id, parcelStatus: parcel.status },
    after: { parcelId: updatedParcel.id, parcelStatus: updatedParcel.status, lines: resolvedLines.map(l => ({ parcelLineId: l.parcelLineId, quantity: l.quantity, batchNumber: l.batchNumber })) },
  };
}

async function dispatchFromWarehouse(
  tx: Db,
  input: Extract<Input, { action: 'fulfillment.dispatch_from_warehouse' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const order = await tx.order.findUnique({
    where: { id: input.orderId },
    select: { id: true, status: true, archivedAt: true, email: true },
  });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt || !['confirmed', 'partially_shipped'].includes(order.status)) {
    throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED');
  }
  const currentVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  version(currentVersion, input.expectedVersion);

  const occurred = new Date(input.occurredAt);
  if (!Number.isFinite(occurred.getTime()) || occurred.getTime() > Date.now()) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }

  identity.assertCurrent();
  let forwardedParcelId: string | undefined;
  let forwardedShipmentId: string | undefined;
  let stockShipmentId: string | undefined;

  if (input.forwardedLines?.length) {
    const dispatchPayload = {
      requestId: `${requestKey}:forward`,
      route: 'libereal_to_customer' as const,
      lines: input.forwardedLines.map(line => ({
        purchaseOrderId: line.purchaseOrderId,
        orderItemId: line.orderItemId,
        sourceReceiptId: line.sourceReceiptId,
        quantity: line.quantity,
      })),
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      ...(input.checkPhoneLast4 ? { checkPhoneLast4: input.checkPhoneLast4 } : {}),
      ...(input.packageLabel ? { packageLabel: input.packageLabel } : {}),
      occurredAt: input.occurredAt,
      reference: input.reference,
      sha256: input.sha256,
      documentRow: input.documentRow ?? 1,
    };
    const preview = await previewDispatchParcel(tx, input.orderId, dispatchPayload, actor);
    const parcel = await dispatchParcel(tx, input.orderId, dispatchPayload, actor, preview.actionHash);
    forwardedParcelId = parcel.id;
    forwardedShipmentId = parcel.shipmentId ?? undefined;
  }

  if (input.stockLines?.length) {
    const normalizedRequestedStock = [...input.stockLines]
      .map(l => ({ orderItemId: l.orderItemId, quantity: l.quantity, batchId: l.batchId ?? null }))
      .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId));

    const existingStockEvents = await tx.orderEvent.findMany({
      where: { orderId: input.orderId, type: 'shipment_created' },
      select: { id: true, metadata: true },
    });
    const matchedStockEvent = existingStockEvents.find(ev => {
      const meta = jsonObject(ev.metadata);
      return meta.route === 'warehouse_stock' && meta.sha256 === input.sha256;
    });
    if (matchedStockEvent) {
      const meta = jsonObject(matchedStockEvent.metadata);
      const prevItems = Array.isArray(meta.items)
        ? meta.items
            .map(row => {
              const r = row as Record<string, unknown>;
              return {
                orderItemId: String(r?.orderItemId ?? ''),
                quantity: Number(r?.quantity ?? 0),
                batchId: typeof r?.batchId === 'string' && r.batchId ? r.batchId : null,
              };
            })
            .sort((a, b) => a.orderItemId.localeCompare(b.orderItemId))
        : [];
      const prevShipment = typeof meta.shipmentId === 'string'
        ? await tx.shipment.findUnique({ where: { id: meta.shipmentId }, select: { id: true, carrier: true, trackingNumber: true } })
        : null;
      const sameEvidence = prevShipment
        && prevShipment.carrier === input.carrier
        && prevShipment.trackingNumber === input.trackingNumber
        && JSON.stringify(prevItems) === JSON.stringify(normalizedRequestedStock);
      if (!sameEvidence) {
        throw new BrainV2Error(409, 'BRAIN_V2_DUPLICATE_DISPATCH_EVIDENCE');
      }
      stockShipmentId = prevShipment.id;
    } else {
      const [context, currentOrder] = await Promise.all([
        brainV2PurchaseContext(tx, input.orderId),
        tx.order.findUniqueOrThrow({
          where: { id: input.orderId },
          include: { orderItems: { orderBy: { position: 'asc' } } },
        }),
      ]);
      const requestedByItem = new Map<string, { quantity: number; batchId?: string }>();
      for (const row of input.stockLines) {
        if (requestedByItem.has(row.orderItemId)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
        requestedByItem.set(row.orderItemId, { quantity: row.quantity, batchId: row.batchId });
        const ctxLine = context.lines.find(l => l.item.id === row.orderItemId);
        if (!ctxLine) throw new BrainV2Error(404, 'BRAIN_V2_ORDER_LINE_NOT_FOUND');
        if (ctxLine.heldQuantity < row.quantity || ctxLine.remainingQuantity < row.quantity) {
          throw new BrainV2Error(409, 'BRAIN_V2_INSUFFICIENT_HELD_STOCK');
        }
      }

      const shipmentLines = validateShipmentItems(
        currentOrder.orderItems,
        input.stockLines.map(l => ({ orderItemId: l.orderItemId, quantity: l.quantity })),
      );
      await ensureLocalStockShipment(tx, input.orderId, shipmentLines);

      const shipmentItemsCreate: Array<{ orderItemId: string; quantity: number; batchId?: string; batchNumber?: string; batchAllocations?: string }> = [];
      for (const line of shipmentLines) {
        const requested = requestedByItem.get(line.orderItemId)!;
        const allocations = await shipOrderInventory(
          tx, input.orderId, line.orderItemId, line.quantity, actor.id,
          requested.batchId ? { batchId: requested.batchId, reason: '库内现货出库' } : { reason: '库内现货出库' },
        );
        shipmentItemsCreate.push({
          orderItemId: line.orderItemId,
          quantity: line.quantity,
          ...(allocations.length === 1 ? { batchId: allocations[0].batchId, batchNumber: allocations[0].batchNumber } : {}),
          ...(allocations.length ? { batchAllocations: JSON.stringify(allocations) } : {}),
        });
        const item = currentOrder.orderItems.find(x => x.id === line.orderItemId)!;
        const shippedQty = item.shippedQty + line.quantity;
        const updated = await tx.orderItem.updateMany({
          where: { id: item.id, orderId: input.orderId, shippedQty: item.shippedQty },
          data: { shippedQty, status: shippedQty === item.quantity ? 'shipped' : 'partially_shipped' },
        });
        if (updated.count !== 1) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
      }

      const stockShipment = await tx.shipment.create({
        data: {
          orderId: input.orderId,
          status: 'shipped',
          method: 'logistics',
          carrier: input.carrier,
          trackingNumber: input.trackingNumber,
          shippedAt: occurred,
          createdBy: actor.id,
          items: { create: shipmentItemsCreate },
        },
      });
      stockShipmentId = stockShipment.id;

      const newItems = await tx.orderItem.findMany({ where: { orderId: input.orderId }, select: { quantity: true, shippedQty: true } });
      const nextOrderStatus = fulfillmentStatus(newItems);
      await tx.order.update({
        where: { id: input.orderId },
        data: {
          status: nextOrderStatus,
          ...(nextOrderStatus !== currentOrder.status ? {
            statusHistory: {
              create: {
                fromStatus: currentOrder.status,
                toStatus: nextOrderStatus,
                actorId: actor.id,
                actorEmail: actor.email,
                reason: 'shipment_created',
              },
            },
          } : {}),
          events: {
            create: {
              type: 'shipment_created',
              actorId: actor.id,
              actorEmail: actor.email,
              message: '库内现货已发出',
              metadata: JSON.stringify({
                shipmentId: stockShipment.id,
                route: 'warehouse_stock',
                reference: input.reference,
                sha256: input.sha256,
                items: normalizedRequestedStock,
              }),
            },
          },
        },
      });
      if (!forwardedShipmentId) {
        await tx.notification.create({
          data: {
            role: 'customer',
            email: order.email,
            type: 'shipping_notification',
            title: '订单已发货',
            content: [input.carrier, input.trackingNumber].join(' · '),
            linkUrl: '/account/orders/' + input.orderId,
            metadata: JSON.stringify({ orderId: input.orderId, shipmentId: stockShipment.id }),
          },
        });
      }
      if (isApiTrackingSupported(input.carrier, input.trackingNumber)) {
        await ensureShipmentTracking(tx, {
          orderId: input.orderId,
          shipmentId: stockShipment.id,
          direction: 'outbound',
          carrier: input.carrier,
          trackingNumber: input.trackingNumber,
          checkPhoneLast4: normalizePhoneLast4(input.checkPhoneLast4 ?? null),
          packageLabel: input.packageLabel ?? null,
          shippedAt: occurred,
        });
      }
    }
  }

  const shipmentId = forwardedShipmentId ?? stockShipmentId;
  const newVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      ...(forwardedParcelId ? { parcelId: forwardedParcelId } : {}),
      ...(shipmentId ? { shipmentId } : {}),
      ...(forwardedShipmentId ? { forwardedShipmentId } : {}),
      ...(stockShipmentId ? { stockShipmentId } : {}),
      status: 'dispatched',
      newVersion,
    },
    before: { expectedVersion: currentVersion, orderStatus: order.status },
    after: {
      parcelId: forwardedParcelId ?? null,
      shipmentId: shipmentId ?? null,
      forwardedShipmentId: forwardedShipmentId ?? null,
      stockShipmentId: stockShipmentId ?? null,
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
    },
  };
}

async function runFinanceStep(
  tx: Db,
  input: FinanceInput,
  actor: PurchaseActor,
  auth: PurchaseAuthorization,
) {
  const preview = await previewFinanceAction(tx, input, actor);
  return applyFinanceAction(tx, input, actor, preview.actionHash, auth);
}

async function recordCashPosting(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'finance.record_cash_posting' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const initial = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  version(initial.objectVersion, input.expectedVersion);

  const auth = buildAdminAuthorization('finance.write', actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  const normalizedTrace = bankTraceKey(input.bankTrace);
  const existingBank = initial.view.banks.find(b =>
    b.sha256 === input.sha256
    && b.bankTrace === normalizedTrace
    && b.payer === input.payerName
    && b.occurredAt === input.occurredAt
    && b.availableCents >= input.amountCents,
  );
  const priorCashIds = new Set(initial.view.cash.map(c => c.id));

  let currentView = initial.view;
  let bankReceiptId = existingBank?.id;
  if (!bankReceiptId) {
    identity.assertCurrent();
    await runFinanceStep(tx, {
      orderId: input.orderId,
      action: 'verify_bank_receipt',
      requestId: `${requestKey}:verify_bank`,
      version: currentView.version,
      data: {
        payer: input.payerName,
        receivingAccount: input.accountTail4 ? `尾号 ${input.accountTail4}` : 'Libereal 对公收款账户',
        bankTrace: input.bankTrace,
        documentKind: 'single_receipt',
        statementRow: 1,
        occurredAt: input.occurredAt,
        receiptTotalCents: input.amountCents,
        reference: input.reference,
        sha256: input.sha256,
        description: input.description ?? 'Harness Tier-3 客户来款银行回单核验',
      },
    }, actor, auth);
    currentView = await financeWorkspace(tx, input.orderId);
    const verified = currentView.banks.find(b => b.sha256 === input.sha256 && b.bankTrace === normalizedTrace);
    if (!verified) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    bankReceiptId = verified.id;
  }

  identity.assertCurrent();
  const allocRequestId = `${requestKey}:record_receipt`;
  const allocEventId = await runFinanceStep(tx, {
    orderId: input.orderId,
    action: 'record_customer_receipt',
    requestId: allocRequestId,
    version: currentView.version,
    data: {
      bankReceiptId,
      receiptKind: 'bank_receipt',
      amountCents: input.amountCents,
      allocationReference: `${input.reference}:${input.orderId}`,
      reference: input.reference,
      sha256: input.sha256,
      description: input.description ?? 'Harness Tier-3 客户来款入账核销',
    },
  }, actor, auth);

  const allocEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: allocEventId }, select: { detail: true } });
  const allocSnapshot = jsonObject(allocEvent.detail);
  const allocOp = purchaseObject(allocSnapshot.operation);
  const afterSnapshot = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  const createdCashIds = afterSnapshot.view.cash.filter(c => !priorCashIds.has(c.id)).map(c => c.id);
  const latestPosting = createdCashIds.length
    ? await tx.customerCashPosting.findFirst({
        where: { orderId: input.orderId, id: { in: createdCashIds } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
    : await tx.customerCashPosting.findFirst({
        where: { orderId: input.orderId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      });
  if (!latestPosting) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');

  const releasedCents = Number(latestPosting.releasedCents);
  const remainingCents = Math.max(0, afterSnapshot.view.postingOutstandingCents ?? 0);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      status: 'posted',
      postingId: latestPosting.id,
      releasedCents,
      remainingCents,
      newVersion: afterSnapshot.objectVersion,
    },
    before: { expectedVersion: initial.objectVersion, cashCents: initial.view.cashCents, postingOutstandingCents: initial.view.postingOutstandingCents },
    after: {
      postingId: latestPosting.id,
      bankReceiptId,
      amountCents: input.amountCents,
      releasedCents,
      remainingCents,
      receiptReferenceKey: allocOp.receiptReferenceKey ?? null,
    },
  };
}

async function recordSupplierInvoice(
  tx: Db,
  input: Extract<Input, { action: 'finance.record_supplier_invoice' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const initial = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  version(initial.objectVersion, input.expectedVersion);

  let currentView = initial.view;
  const po = currentView.purchases.find(row => row.id === input.purchaseOrderId);
  if (!po) throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');

  const auth = buildAdminAuthorization('finance.write', actor.id, identity.client.clientId);
  let plan = currentView.invoicePlans.find(p =>
    p.side === 'supplier'
    && p.purchaseOrderId === input.purchaseOrderId
    && !p.closed
    && (p.issuableCents ?? 0) >= input.amountCents
    && financeIdentity(p.issuer) === financeIdentity(input.issuer)
    && financeIdentity(p.recipient) === financeIdentity(input.recipient),
  );

  if (!plan) {
    if (!po.supplier || po.agreedCents === null) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    const plannedBefore = currentView.invoicePlans
      .filter(p => p.side === 'supplier' && p.purchaseOrderId === po.id)
      .reduce((sum, p) => sum + p.usedCents + p.scheduledRemainingCents, 0);
    const remainingPlanRoom = po.agreedCents - plannedBefore;
    if (remainingPlanRoom < input.amountCents) {
      throw new BrainV2Error(409, 'BRAIN_V2_INVOICE_AMOUNT_EXCEEDS_AGREED');
    }
    const issuedAtMs = Date.parse(input.issuedAt);
    const trigger = po.orderedAt && Number.isFinite(issuedAtMs) && issuedAtMs >= Date.parse(po.orderedAt)
      ? 'accepted'
      : po.paidInFullAt && Number.isFinite(issuedAtMs) && issuedAtMs >= Date.parse(po.paidInFullAt)
        ? 'paid'
        : po.orderedAt ? 'accepted' : 'paid';

    identity.assertCurrent();
    const planEventId = await runFinanceStep(tx, {
      orderId: input.orderId,
      action: 'create_plan',
      requestId: `${requestKey}:create_plan`,
      version: currentView.version,
      data: {
        side: 'supplier',
        purchaseOrderId: po.id,
        issuer: input.issuer,
        recipient: input.recipient,
        trigger,
        grossCents: remainingPlanRoom,
        reference: input.reference,
        sha256: input.sha256,
        description: input.description ?? '自动登记供应商进项发票计划',
      },
    }, actor, auth);
    const planEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: planEventId }, select: { planId: true } });
    currentView = await financeWorkspace(tx, input.orderId);
    plan = currentView.invoicePlans.find(p => p.id === planEvent.planId);
    if (!plan) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }

  identity.assertCurrent();
  const invoiceEventId = await runFinanceStep(tx, {
    orderId: input.orderId,
    action: 'record_invoice',
    requestId: `${requestKey}:record_invoice`,
    version: currentView.version,
    data: {
      planId: plan.id,
      number: input.number,
      issuer: input.issuer,
      recipient: input.recipient,
      grossCents: input.grossCents,
      amountCents: input.amountCents,
      issuedAt: input.issuedAt,
      reference: input.reference,
      sha256: input.sha256,
      description: input.description ?? '登记供应商进项发票',
    },
  }, actor, auth);
  const invoiceEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: invoiceEventId }, select: { invoiceId: true } });
  const invoiceId = invoiceEvent.invoiceId!;

  const [afterInvoice, afterPurchaseWorkspace, poParcelLines] = await Promise.all([
    financeWorkspace(tx, input.orderId),
    purchaseWorkspace(tx, input.orderId),
    tx.fulfillmentParcelLine.findMany({
      where: {
        purchaseOrderId: input.purchaseOrderId,
        parcel: { orderId: input.orderId, status: { not: 'exception' } },
      },
      select: {
        quantity: true,
        receivedQuantity: true,
        parcel: { select: { route: true } },
      },
    }),
  ]);
  const updatedPo = afterInvoice.purchases.find(row => row.id === input.purchaseOrderId);
  const workspacePo = afterPurchaseWorkspace.orders.find(row => row.id === input.purchaseOrderId);
  const allOrderedDispatched = Boolean(
    workspacePo
    && !workspacePo.incidentSources.some(s => s.source?.kind === 'unshipped')
    && poParcelLines.length > 0
    && poParcelLines.every(pl => pl.parcel.route !== 'supplier_to_libereal' || pl.receivedQuantity >= pl.quantity),
  );
  const threeWayFullyReady = Boolean(
    updatedPo
    && canMatchSupplierFinance(updatedPo)
    && updatedPo.agreedCents !== null
    && updatedPo.agreedCents > 0
    && updatedPo.invoicedCents === updatedPo.agreedCents
    && updatedPo.paidCents === updatedPo.agreedCents
    && updatedPo.disputedPaidCents === 0
    && workspacePo
    && workspacePo.commitmentState === 'ordinary'
    && !workspacePo.openIncidentId
    && workspacePo.paymentExceptions.length === 0
    && allOrderedDispatched,
  );
  let reconciled = Boolean(updatedPo?.reconciled);
  if (updatedPo && threeWayFullyReady && !updatedPo.reconciled) {
    identity.assertCurrent();
    await runFinanceStep(tx, {
      orderId: input.orderId,
      action: 'reconcile_supplier',
      requestId: `${requestKey}:reconcile`,
      version: afterInvoice.version,
      data: {
        purchaseOrderId: updatedPo.id,
        outcome: 'matched',
        reference: input.reference,
        sha256: input.sha256,
        description: '自动完成采购、付款与进项发票三单核对匹配',
      },
    }, actor, auth);
    reconciled = true;
  }

  const afterSnapshot = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      purchaseOrderId: input.purchaseOrderId,
      invoiceId,
      status: 'recorded',
      reconciled,
      newVersion: afterSnapshot.objectVersion,
    },
    before: { expectedVersion: initial.objectVersion, invoicedCents: po.invoicedCents, reconciled: po.reconciled },
    after: { invoiceId, number: input.number, amountCents: input.amountCents, reconciled },
  };
}

async function setCustomerInvoiceCondition(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'finance.set_customer_invoice_condition' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const initial = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  version(initial.objectVersion, input.expectedVersion);

  let currentView = initial.view;
  if (currentView.archived || ['cancelled', 'closed'].includes(currentView.status)) {
    throw new BrainV2Error(409, 'BRAIN_V2_ORDER_LOCKED');
  }
  if (!currentView.acceptanceId) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }

  const orderRow = await tx.order.findUniqueOrThrow({
    where: { id: input.orderId },
    select: { invoiceTitle: true },
  });
  const activePlans = currentView.invoicePlans.filter(
    p => p.side === 'customer' && !p.closed && p.scheduledRemainingCents > 0,
  );
  if (activePlans.length > 1) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }

  const auth = buildAdminAuthorization('finance.write', actor.id, identity.client.clientId);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const refBase = `HARNESS-INVOICE-CONDITION:${input.orderId}:${input.trigger}`;
  const shaBase = sha256Hex(`set-invoice-condition:${input.orderId}:${input.idempotencyKey}:${input.trigger}`);
  const previousTrigger = activePlans[0]?.trigger ?? 'delivered';
  let targetPlanId: string;

  if (activePlans.length === 0) {
    const eligibility = computeCustomerInvoiceEligibility(currentView, nowMs);
    if (eligibility.rawNewPlanRoomCents <= 0) {
      throw new BrainV2Error(409, 'BRAIN_V2_INVOICE_AMOUNT_EXCEEDS_ORDER');
    }
    const issuer = input.issuer?.trim() || SITE_LEGAL_NAME;
    const recipient = input.recipient?.trim() || orderRow.invoiceTitle?.trim() || '';
    if (!recipient) {
      throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    }
    identity.assertCurrent();
    const planEventId = await runFinanceStep(tx, {
      orderId: input.orderId,
      action: 'create_plan',
      requestId: `${requestKey}:create_plan`,
      version: currentView.version,
      data: {
        side: 'customer',
        issuer,
        recipient,
        trigger: input.trigger,
        grossCents: eligibility.rawNewPlanRoomCents,
        ...(eligibility.newPlanScopeId ? { invoiceScopeId: eligibility.newPlanScopeId } : {}),
        reference: refBase,
        sha256: shaBase,
        description: input.description ?? input.reason ?? `同步设置客户开票条件：${input.trigger}`,
      },
    }, actor, auth);
    const planEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: planEventId }, select: { planId: true } });
    if (!planEvent.planId) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
    targetPlanId = planEvent.planId;
    currentView = await financeWorkspace(tx, input.orderId);

    if (input.trigger === 'manual' && input.confirmManualNow) {
      const requestedMs = input.effectiveAt && Number.isFinite(Date.parse(input.effectiveAt))
        ? Date.parse(input.effectiveAt)
        : nowMs;
      const confirmAt = new Date(Math.min(nowMs, requestedMs)).toISOString();
      identity.assertCurrent();
      await runFinanceStep(tx, {
        orderId: input.orderId,
        action: 'confirm_condition',
        requestId: `${requestKey}:confirm_condition`,
        version: currentView.version,
        data: {
          planId: targetPlanId,
          occurredAt: confirmAt,
          reference: refBase,
          sha256: sha256Hex(`${shaBase}:confirm`),
          description: input.description ?? input.reason ?? '经办人核验放行客户开票',
        },
      }, actor, auth);
    }
  } else {
    const existing = activePlans[0]!;
    if (existing.trigger === input.trigger) {
      targetPlanId = existing.id;
      if (input.trigger === 'manual' && input.confirmManualNow && !existing.manualAt) {
        const minStartMs = (() => {
          const s = invoicePlanStartsAt(existing);
          return s && Number.isFinite(Date.parse(s)) ? Date.parse(s) : 0;
        })();
        const requestedMs = input.effectiveAt && Number.isFinite(Date.parse(input.effectiveAt))
          ? Date.parse(input.effectiveAt)
          : nowMs;
        const confirmMs = Math.min(nowMs, Math.max(Math.min(nowMs, minStartMs), requestedMs));
        identity.assertCurrent();
        await runFinanceStep(tx, {
          orderId: input.orderId,
          action: 'confirm_condition',
          requestId: `${requestKey}:confirm_condition`,
          version: currentView.version,
          data: {
            planId: existing.id,
            occurredAt: new Date(confirmMs).toISOString(),
            reference: refBase,
            sha256: sha256Hex(`${shaBase}:confirm`),
            description: input.description ?? input.reason ?? '经办人核验放行客户开票',
          },
        }, actor, auth);
      }
    } else {
      const minStartMs = (() => {
        const s = invoicePlanStartsAt(existing);
        return s && Number.isFinite(Date.parse(s)) ? Date.parse(s) : 0;
      })();
      const latestAllocMs = existing.allocations
        .filter(a => a.status !== 'voided')
        .reduce((m, a) => Math.max(m, Date.parse(a.issuedAt) || 0), 0);
      const acceptedMs = currentView.acceptedAt ? Date.parse(currentView.acceptedAt) || 0 : 0;
      const requestedMs = input.effectiveAt && Number.isFinite(Date.parse(input.effectiveAt))
        ? Date.parse(input.effectiveAt)
        : null;
      const baseFloorMs = Math.min(nowMs, Math.max(minStartMs, latestAllocMs > 0 ? latestAllocMs + 1_000 : 0));
      const defaultFloorMs = Math.min(nowMs, Math.max(baseFloorMs, acceptedMs));
      const floorMs = input.trigger === 'manual' && requestedMs !== null ? baseFloorMs : defaultFloorMs;
      const effectiveMs = Math.min(nowMs, Math.max(floorMs, requestedMs ?? floorMs));
      const effectiveAt = new Date(effectiveMs).toISOString();
      const retroactiveReference = effectiveMs < nowMs
        ? (input.reason?.trim() || input.description?.trim() || `经办人同步调整开票条件：${input.trigger}`)
        : undefined;

      identity.assertCurrent();
      const amendEventId = await runFinanceStep(tx, {
        orderId: input.orderId,
        action: 'amend_plan',
        requestId: `${requestKey}:amend_plan`,
        version: currentView.version,
        data: {
          planId: existing.id,
          amountCents: existing.scheduledRemainingCents,
          trigger: input.trigger,
          occurredAt: nowIso,
          effectiveAt,
          ...(retroactiveReference ? { retroactiveReference } : {}),
          reference: refBase,
          sha256: shaBase,
          description: input.description ?? input.reason ?? `同步变更客户开票条件：${input.trigger}`,
        },
      }, actor, auth);
      const amendEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: amendEventId }, select: { detail: true } });
      const amendDetail = jsonObject(amendEvent.detail);
      currentView = await financeWorkspace(tx, input.orderId);
      const replacementId = typeof amendDetail.replacementPlanId === 'string'
        ? amendDetail.replacementPlanId
        : currentView.invoicePlans.find(p => p.amendedFromPlanId === existing.id && !p.closed)?.id;
      if (!replacementId) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
      targetPlanId = replacementId;

      if (input.trigger === 'manual' && input.confirmManualNow) {
        const confirmMs = Math.min(nowMs, Math.max(effectiveMs, requestedMs ?? effectiveMs));
        identity.assertCurrent();
        await runFinanceStep(tx, {
          orderId: input.orderId,
          action: 'confirm_condition',
          requestId: `${requestKey}:confirm_condition`,
          version: currentView.version,
          data: {
            planId: targetPlanId,
            occurredAt: new Date(confirmMs).toISOString(),
            reference: refBase,
            sha256: sha256Hex(`${shaBase}:confirm`),
            description: input.description ?? input.reason ?? '经办人核验放行客户开票',
          },
        }, actor, auth);
      }
    }
  }

  const afterSnapshot = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      planId: targetPlanId,
      trigger: input.trigger,
      status: 'updated',
      newVersion: afterSnapshot.objectVersion,
    },
    before: { expectedVersion: initial.objectVersion, trigger: previousTrigger },
    after: { planId: targetPlanId, trigger: input.trigger },
  };
}

async function recordCustomerInvoice(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'finance.record_customer_invoice' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const initial = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  version(initial.objectVersion, input.expectedVersion);

  let currentView = initial.view;
  const auth = buildAdminAuthorization('finance.write', actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  const issuedAtMs = Date.parse(input.issuedAt);
  const eligibility = computeCustomerInvoiceEligibility(currentView, issuedAtMs);

  let plan = eligibility.eligibleExistingPlans.find(p =>
    (p.issuableCents ?? 0) >= input.amountCents
    && financeIdentity(p.issuer) === financeIdentity(input.issuer)
    && financeIdentity(p.recipient) === financeIdentity(input.recipient),
  );

  if (!plan) {
    const scopeId = eligibility.newPlanScopeId;
    if (eligibility.newPlanRoomCents < input.amountCents) {
      throw new BrainV2Error(409, 'BRAIN_V2_INVOICE_AMOUNT_EXCEEDS_ORDER');
    }
    const trigger = scopeId !== null
      ? (currentView.acceptedAt && Number.isFinite(issuedAtMs) && issuedAtMs >= Date.parse(currentView.acceptedAt)
          ? 'accepted'
          : 'paid')
      : 'delivered';

    identity.assertCurrent();
    const planEventId = await runFinanceStep(tx, {
      orderId: input.orderId,
      action: 'create_plan',
      requestId: `${requestKey}:create_plan`,
      version: currentView.version,
      data: {
        side: 'customer',
        issuer: input.issuer,
        recipient: input.recipient,
        trigger,
        grossCents: input.amountCents,
        ...(scopeId ? { invoiceScopeId: scopeId } : {}),
        reference: input.reference,
        sha256: input.sha256,
        description: input.description ?? 'Harness Tier-3 客户销项开票安排',
      },
    }, actor, auth);
    const planEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: planEventId }, select: { planId: true } });
    currentView = await financeWorkspace(tx, input.orderId);
    plan = currentView.invoicePlans.find(p => p.id === planEvent.planId);
    if (!plan) throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }

  identity.assertCurrent();
  const invoiceEventId = await runFinanceStep(tx, {
    orderId: input.orderId,
    action: 'record_invoice',
    requestId: `${requestKey}:record_invoice`,
    version: currentView.version,
    data: {
      planId: plan.id,
      number: input.number,
      issuer: input.issuer,
      recipient: input.recipient,
      grossCents: input.grossCents,
      amountCents: input.amountCents,
      issuedAt: input.issuedAt,
      reference: input.reference,
      sha256: input.sha256,
      description: input.description ?? 'Harness Tier-3 登记客户销项发票',
    },
  }, actor, auth);
  const invoiceEvent = await tx.financeEvent.findUniqueOrThrow({ where: { id: invoiceEventId }, select: { invoiceId: true } });
  const invoiceId = invoiceEvent.invoiceId!;

  const afterSnapshot = await getFinanceSnapshotForBrainV2(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      invoiceId,
      status: 'recorded',
      newVersion: afterSnapshot.objectVersion,
    },
    before: { expectedVersion: initial.objectVersion },
    after: { invoiceId, number: input.number, amountCents: input.amountCents, recipient: input.recipient },
  };
}

async function recordManualPurchase(tx: Db, input: Extract<Input, { action: 'purchase.record_offline_or_manual' }>, actor: PurchaseActor,
  identity: BrainV2Identity, requestKey: string): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const { order, workspace, lines, expectedVersion } = await brainV2PurchaseContext(tx, input.orderId);
  version(expectedVersion, input.expectedVersion);
  if (order.archivedAt || !['confirmed', 'partially_shipped'].includes(order.status) || !workspace.eligibility.eligible) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }
  const line = input.orderItemId ? lines.find(candidate => candidate.item.id === input.orderItemId) : null;
  const purchase = input.purchaseOrderId ? workspace.orders.find(candidate => candidate.id === input.purchaseOrderId) : null;
  if (input.orderItemId && !line || input.purchaseOrderId && !purchase
    || line && purchase && !purchase.lines.some(candidate => candidate.orderItemId === line.item.id)) {
    throw new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
  }
  if (line ? !line.remainingQuantity : !lines.some(candidate => candidate.remainingQuantity)) {
    throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_LINE_BLOCKED');
  }
  identity.assertCurrent();
  const referenceKey = pricingContentHash({ purpose: 'harness_v2_manual_purchase', orderId: input.orderId,
    orderItemId: input.orderItemId, purchaseOrderId: input.purchaseOrderId, channel: input.channel, reference: input.reference });
  const detail = { status: 'in_progress', channel: input.channel, reference: input.reference, details: input.details };
  const activityId = await addPurchaseActivity(tx, { orderId: input.orderId, orderItemId: input.orderItemId,
    purchaseOrderId: input.purchaseOrderId, actor, action: 'harness_manual_in_progress', requestKey, referenceKey, detail });
  const refreshed = await brainV2PurchaseContext(tx, input.orderId);
  return { result: { action: input.action, subjectId: input.orderId, orderId: input.orderId, orderItemId: input.orderItemId,
    purchaseOrderId: input.purchaseOrderId, activityId, status: 'in_progress', newVersion: refreshed.expectedVersion },
  before: { expectedVersion, orderStatus: order.status }, after: { ...detail, activityId } };
}

type AfterSaleActionInput = Extract<AnyActionInput, {
  action: 'after_sale.claim_case' | 'after_sale.record_technical_review' | 'after_sale.approve_reship_or_exchange'
    | 'after_sale.approve_refund' | 'after_sale.close_case';
}>;

async function runAfterSaleStep(
  tx: Db,
  saleInput: {
    orderId: string;
    caseId: string;
    action: 'claim' | 'technical' | 'agreement' | 'approve_exchange' | 'attribute_resend' | 'prepare_refund' | 'approve_refund' | 'close';
    requestId: string;
    data: Record<string, unknown>;
  },
  actor: PurchaseActor,
  permission: AdminPermissionKey,
  identity: BrainV2Identity,
  yubikeyAuthenticatorId?: string,
) {
  const preview = await afterSaleAction(tx, saleInput, actor);
  const auth = buildAdminAuthorization(permission, actor.id, identity.client.clientId, yubikeyAuthenticatorId);
  return afterSaleAction(tx, saleInput, actor, { hash: preview.actionHash, authorization: auth });
}

async function executeAfterSaleAction(
  tx: Db,
  input: AfterSaleActionInput,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
  yubikeyAuthenticatorId?: string,
): Promise<Effect> {
  const saleCase = await tx.afterSaleCase.findUnique({
    where: { id: input.caseId },
    select: { id: true, orderId: true, orderItemId: true, quantity: true, customerState: true, supplierState: true },
  });
  if (!saleCase) throw new BrainV2Error(404, 'AFTER_SALE_CASE_NOT_FOUND');
  if (input.orderId && input.orderId !== saleCase.orderId) throw new BrainV2Error(404, 'AFTER_SALE_CASE_NOT_FOUND');

  await brainV2OrderBounds(tx, saleCase.orderId);
  const currentVersion = await brainV2AfterSaleVersion(tx, saleCase.id);
  version(currentVersion, input.expectedVersion);

  const defaultOccurredAt = new Date().toISOString();
  const defaultRef = input.reason ?? 'HARNESS-V2-AFTER-SALE';
  const defaultSha256 = pricingContentHash({ action: input.action, caseId: input.caseId, requestKey });

  identity.assertCurrent();
  let status: Receipt['status'];
  let amountCents: number | undefined;

  switch (input.action) {
    case 'after_sale.claim_case': {
      await runAfterSaleStep(tx, {
        orderId: saleCase.orderId,
        caseId: saleCase.id,
        action: 'claim',
        requestId: requestKey,
        data: {
          note: input.note ?? input.reason ?? '经办人接手售后案件',
          reference: input.reference ?? defaultRef,
          sha256: input.sha256 ?? defaultSha256,
          occurredAt: input.occurredAt ?? defaultOccurredAt,
          documentRow: input.documentRow ?? 1,
        },
      }, actor, 'orders.write', identity);
      status = 'claimed';
      break;
    }
    case 'after_sale.record_technical_review': {
      const permission = input.authority === 'supplier' ? 'purchases.write' : 'orders.write';
      await runAfterSaleStep(tx, {
        orderId: saleCase.orderId,
        caseId: saleCase.id,
        action: 'technical',
        requestId: requestKey,
        data: {
          authority: input.authority,
          party: input.party,
          contact: input.contact,
          note: input.note,
          reference: input.reference,
          sha256: input.sha256,
          occurredAt: input.occurredAt,
          documentRow: input.documentRow ?? 1,
        },
      }, actor, permission, identity);
      status = 'recorded';
      break;
    }
    case 'after_sale.approve_reship_or_exchange': {
      let currentState = saleCase.customerState;
      if (input.customerDecision !== undefined && currentState !== 'awaiting_fulfillment') {
        await runAfterSaleStep(tx, {
          orderId: saleCase.orderId,
          caseId: saleCase.id,
          action: 'agreement',
          requestId: `${requestKey}:agreement`,
          data: {
            remedy: input.remedy,
            customerDecision: input.customerDecision,
            ...(input.parcelLineId ? { originalParcelLineId: input.parcelLineId } : {}),
            ...(input.returnRequirement ? { returnRequirement: input.returnRequirement } : {}),
            ...(input.approvalId ? { resendApprovalId: input.approvalId } : {}),
            reference: input.customerDecisionReference ?? input.reference,
            sha256: input.customerDecisionSha256 ?? input.sha256,
            occurredAt: input.customerDecisionOccurredAt ?? input.occurredAt,
            documentRow: input.documentRow ?? 1,
          },
        }, actor, 'orders.write', identity);
        currentState = 'awaiting_fulfillment';
      }
      if (input.remedy === 'exchange') {
        await runAfterSaleStep(tx, {
          orderId: saleCase.orderId,
          caseId: saleCase.id,
          action: 'approve_exchange',
          requestId: `${requestKey}:exchange`,
          data: {
            ...(input.parcelLineId ? { parcelLineId: input.parcelLineId } : {}),
            ...(input.quantity !== undefined ? { quantity: input.quantity } : {}),
            ...(input.supplier ? { supplier: input.supplier } : {}),
            ...(input.returnRequirement ? { returnRequirement: input.returnRequirement } : {}),
            freeOfCharge: input.freeOfCharge ?? true,
            note: input.note,
            reference: input.reference,
            sha256: input.sha256,
            occurredAt: input.occurredAt,
            documentRow: input.documentRow ?? 1,
          },
        }, actor, 'purchases.approve', identity);
      } else {
        await runAfterSaleStep(tx, {
          orderId: saleCase.orderId,
          caseId: saleCase.id,
          action: 'attribute_resend',
          requestId: `${requestKey}:resend`,
          data: {
            parcelLineId: input.parcelLineId,
            approvalId: input.approvalId,
            quantity: input.quantity ?? saleCase.quantity,
            note: input.note,
            reference: input.reference,
            sha256: input.sha256,
            occurredAt: input.occurredAt,
            documentRow: input.documentRow ?? 1,
          },
        }, actor, 'purchases.write', identity);
      }
      status = 'approved';
      break;
    }
    case 'after_sale.approve_refund': {
      let state = saleCase.customerState;
      if (state === 'awaiting_refund' || state === 'refund_prepared') {
        const fullCase = await tx.afterSaleCase.findUniqueOrThrow({ where: { id: saleCase.id }, include: afterSaleCaseInclude });
        const existingTerms = refundTerms(fullCase);
        if (
          (input.amountCents !== undefined && input.amountCents !== existingTerms.amountCents)
          || (input.recipient !== undefined && input.recipient !== existingTerms.recipient)
          || (input.destination !== undefined && input.destination !== existingTerms.destination)
          || (input.method !== undefined && input.method !== existingTerms.method)
        ) {
          throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
        }
      } else {
        if (input.amountCents === undefined) {
          throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
        }
        await verifyBrainV2ActorPermissions(tx, actor.id, ['orders.write']);
        const addr = await tx.orderAddressSnapshot.findUnique({
          where: { orderId: saleCase.orderId },
          select: { name: true, institution: true },
        });
        await runAfterSaleStep(tx, {
          orderId: saleCase.orderId,
          caseId: saleCase.id,
          action: 'agreement',
          requestId: `${requestKey}:agreement`,
          data: {
            remedy: 'refund',
            amountCents: input.amountCents,
            recipient: input.recipient ?? addr?.institution ?? addr?.name ?? '原付款客户',
            destination: input.destination ?? '原付款银行账户',
            method: input.method ?? 'bank',
            customerDecision: input.customerDecision ?? input.note,
            note: input.note,
            reference: input.reference,
            sha256: input.sha256,
            occurredAt: input.occurredAt,
            documentRow: input.documentRow ?? 1,
          },
        }, actor, 'orders.write', identity, yubikeyAuthenticatorId);
        state = 'awaiting_refund';
      }
      if (state === 'awaiting_refund') {
        await runAfterSaleStep(tx, {
          orderId: saleCase.orderId,
          caseId: saleCase.id,
          action: 'prepare_refund',
          requestId: `${requestKey}:prepare`,
          data: {
            historyReview: input.historyReview ?? '已核对既有付款、积分及售后退款范围',
            note: input.note,
            reference: input.reference,
            sha256: input.sha256,
            occurredAt: input.occurredAt,
            documentRow: input.documentRow ?? 1,
          },
        }, actor, 'finance.write', identity, yubikeyAuthenticatorId);
        state = 'refund_prepared';
      }
      const approved = await runAfterSaleStep(tx, {
        orderId: saleCase.orderId,
        caseId: saleCase.id,
        action: 'approve_refund',
        requestId: `${requestKey}:approve`,
        data: {
          note: input.note,
          reference: input.reference,
          sha256: input.sha256,
          occurredAt: input.occurredAt,
          documentRow: input.documentRow ?? 1,
        },
      }, actor, 'finance.write', identity, yubikeyAuthenticatorId);
      const approvedOp = purchaseObject(purchaseObject(approved.snapshot).operation);
      const approvedCents = Number(approvedOp.amountCents);
      if (input.amountCents !== undefined && Number.isSafeInteger(approvedCents) && input.amountCents !== approvedCents) {
        throw new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
      }
      if (Number.isSafeInteger(approvedCents) && approvedCents > 0) amountCents = approvedCents;
      status = 'approved';
      break;
    }
    case 'after_sale.close_case': {
      await runAfterSaleStep(tx, {
        orderId: saleCase.orderId,
        caseId: saleCase.id,
        action: 'close',
        requestId: requestKey,
        data: {
          note: input.note,
          reference: input.reference ?? defaultRef,
          sha256: input.sha256 ?? defaultSha256,
          occurredAt: input.occurredAt ?? defaultOccurredAt,
          documentRow: input.documentRow ?? 1,
        },
      }, actor, 'orders.write', identity);
      status = 'closed';
      break;
    }
  }

  const updatedCase = await tx.afterSaleCase.findUniqueOrThrow({
    where: { id: saleCase.id },
    select: { customerState: true, supplierState: true },
  });
  const newVersion = await brainV2AfterSaleVersion(tx, saleCase.id);
  return {
    result: {
      action: input.action,
      subjectId: saleCase.id,
      caseId: saleCase.id,
      orderId: saleCase.orderId,
      status,
      customerState: updatedCase.customerState,
      supplierState: updatedCase.supplierState,
      ...(amountCents !== undefined ? { amountCents } : {}),
      newVersion,
    },
    before: { caseId: saleCase.id, customerState: saleCase.customerState, supplierState: saleCase.supplierState, expectedVersion: currentVersion },
    after: { caseId: saleCase.id, customerState: updatedCase.customerState, supplierState: updatedCase.supplierState, ...(amountCents !== undefined ? { amountCents } : {}) },
  };
}

async function adjustOrderAmount(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'order.adjust_amount' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { id: true, total: true, status: true, archivedAt: true } });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt || order.status !== 'pending') throw new BrainV2Error(409, 'BRAIN_V2_ORDER_LOCKED');

  const current = await brainV2OrderAcceptance(tx, input.orderId);
  version(current.expectedVersion, input.expectedVersion);

  identity.assertCurrent();
  const adjusted = await applyOrderAmountAdjustment(tx, {
    orderId: input.orderId,
    actor,
    change: input.op === 'delete'
      ? { op: 'delete', adjustmentId: input.adjustmentId! }
      : {
          op: 'create',
          type: input.type!,
          label: input.label!,
          amount: input.amountCents! / 100,
          reason: input.reason ?? null,
        },
  });

  const refreshed = await brainV2OrderAcceptance(tx, input.orderId);
  const adjustmentId = adjusted.adjustmentId ?? input.adjustmentId;
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      ...(adjustmentId ? { adjustmentId } : {}),
      status: 'adjusted',
      totalCents: Math.round(adjusted.total * 100),
      newVersion: refreshed.expectedVersion,
    },
    before: { expectedVersion: current.expectedVersion, total: order.total, status: order.status },
    after: { adjustmentId: adjustmentId ?? null, total: adjusted.total, op: input.op },
  };
}

type UserActionInput = Extract<Input, { action: 'user.approve' | 'user.reject' | 'user.set_freeze' }>;

async function mutateCustomerAccount(tx: Db, input: UserActionInput, identity: BrainV2Identity): Promise<Effect> {
  const current = await tx.user.findUnique({ where: { id: input.userId }, select: brainV2UserSelect });
  if (!current) throw new BrainV2Error(404, 'USER_NOT_FOUND');
  if (current.role !== 'customer' || isAdminEmail(current.email)) throw new BrainV2Error(403, 'ADMIN_USER_FORBIDDEN');
  if (current.deactivatedAt) throw new BrainV2Error(409, 'USER_DEACTIVATED');
  version(brainV2UserVersion(current), input.expectedVersion);

  const data: Prisma.UserUpdateInput = {};
  let status: Receipt['status'];
  let message = '';
  if (input.action === 'user.approve') {
    if (current.registrationStage === 'email_verified') throw new BrainV2Error(409, 'PROFILE_INCOMPLETE_APPROVAL_BLOCKED');
    if (current.approvalStatus === 'approved') throw new BrainV2Error(409, 'USER_ALREADY_APPROVED');
    data.approvalStatus = 'approved';
    data.isNewUser = false;
    status = 'approved';
    message = '账号审核已通过，可以正常使用账户功能。';
  } else if (input.action === 'user.reject') {
    if (current.approvalStatus === 'rejected') throw new BrainV2Error(409, 'USER_ALREADY_REJECTED');
    data.approvalStatus = 'rejected';
    data.isNewUser = false;
    status = 'rejected';
    message = '账号审核未通过，请联系客服了解详情。';
  } else {
    data.isFrozen = input.frozen;
    status = input.frozen ? 'frozen' : 'active';
    message = input.frozen
      ? '账户已冻结：仍可登录，但无法看到折扣价格，也无法提交订单或询价。'
      : '账户冻结已解除，折扣价格与下单询价功能已恢复。';
  }

  const updated = await tx.user.update({ where: { id: input.userId }, data, select: brainV2UserSelect });
  identity.assertCurrent();
  await tx.notification.create({
    data: {
      userId: current.id,
      email: current.email,
      role: 'customer',
      type: 'account_status_changed',
      title: '账户状态更新',
      content: message,
      linkUrl: '/account',
      metadata: JSON.stringify({ userId: current.id, action: input.action, note: input.note ?? null }),
    },
  });
  return {
    result: {
      action: input.action,
      subjectId: updated.id,
      userId: updated.id,
      status,
      approvalStatus: updated.approvalStatus as 'pending' | 'approved' | 'rejected',
      isFrozen: updated.isFrozen,
      newVersion: brainV2UserVersion(updated),
    },
    before: current,
    after: updated,
  };
}

const auditAction = 'harness.brain.v2.executed';
const auditResource = 'harness_brain_v2';

function receipt(result: Receipt, audit: { id: string; createdAt: Date }, idempotentReplay: boolean, riskTier: 2 | 3) {
  return { ...brainV2Privacy('business_sensitive'), riskTier, ...result, receiptId: audit.id,
    auditLogId: audit.id, executedAt: audit.createdAt.toISOString(), idempotentReplay };
}

async function replay(
  tx: Db,
  auditId: string,
  binding: string,
  riskTier: 2 | 3,
  approvalCheck?: { authority: ResolvedApprovalAuthority; assertion?: YubikeyAssertion },
) {
  const prior = await tx.auditLog.findUnique({ where: { id: auditId },
    select: { id: true, createdAt: true, action: true, resource: true, metadata: true } });
  if (!prior) return null;
  const metadata = jsonObject(prior.metadata);
  const parsed = receiptData.safeParse(metadata.result);
  if (prior.action !== auditAction || prior.resource !== auditResource || metadata.binding !== binding
    || metadata.riskTier !== riskTier || !parsed.success) {
    throw new BrainV2Error(409, 'BRAIN_V2_IDEMPOTENCY_CONFLICT');
  }
  if (approvalCheck) {
    const matched = approvalCheck.assertion
      ? approvalCheck.authority.credentials.find(c => c.credentialId === approvalCheck.assertion!.credentialId)
      : undefined;
    if (!matched || metadata.yubikeyAuthenticatorId !== matched.row.id) {
      throw new BrainV2Error(403, 'BRAIN_V2_YUBIKEY_FORBIDDEN');
    }
  }
  return receipt(parsed.data, prior, true, riskTier);
}

function domainError(error: unknown) {
  if (error instanceof BrainV2Error) return error;
  if (error instanceof CatalogError) return new BrainV2Error(error.status, error.status === 404 ? 'PRODUCT_NOT_FOUND' : error.status === 409 ? 'PRODUCT_CATALOG_CONFLICT' : 'INVALID_BRAIN_V2_REQUEST');
  if (isCatalogConflict(error)) return new BrainV2Error(409, 'PRODUCT_CATALOG_CONFLICT');
  if (error instanceof OrganizationRbacError) return new BrainV2Error(organizationRbacErrorStatus(error), error.code);
  if (error instanceof InquiryQuotePublishRejected) return new BrainV2Error(error.status, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  if (error instanceof LetterError) return new BrainV2Error(error.status, error.status === 404 ? 'SUPPLIER_CONTACT_NOT_FOUND' : 'BRAIN_V2_CONTACT_REVIEW_REQUIRED');
  if (error instanceof PurchaseError) {
    if (error.status === 404) return new BrainV2Error(404, 'BRAIN_V2_PURCHASE_TARGET_NOT_FOUND');
    if (error.status === 400) return new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    return new BrainV2Error(409, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  }
  if (discountPricingFailure(error)) return new BrainV2Error(409, 'BRAIN_V2_PRICING_CHANGED');
  if (orderApprovalConflict(error) || (error as { code?: string } | null)?.code === 'P2025') {
    return new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  if (error instanceof CustomerUnavailableProductError) {
    return new BrainV2Error(409, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  }
  if (error instanceof Error) {
    if (error.message === 'BATCH_NOT_FOUND' || error.message === 'INVENTORY_PRODUCT_NOT_FOUND' || error.message === 'INVENTORY_VARIANT_NOT_FOUND') {
      return new BrainV2Error(404, error.message);
    }
    if (['INVALID_BATCH_RECEIPT', 'INVALID_BATCH_ADJUSTMENT', 'INVALID_EXPIRY_DATE', 'INVALID_INVENTORY_QUANTITY'].includes(error.message)) {
      return new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (['INVENTORY_BELOW_RESERVED', 'EXPIRED_BATCH', 'BATCH_EXPIRY_MISMATCH', 'INVENTORY_OPENING_BATCH_CONFLICT', 'INVENTORY_NEGATIVE_BATCH_RESIDUAL', 'INVENTORY_RESERVATION_MISMATCH'].includes(error.message)) {
      return new BrainV2Error(409, error.message);
    }
    if (error.message.startsWith('SUPPLIER_QUOTE_') || [
      'BRAND_CATALOG_PRICE_REQUIRED', 'BRAND_NOT_ACTIVE',
      'CATALOG_REPRICING_REQUIRES_REVIEW', 'CATALOG_REPRICING_ORDER_LINK_REQUIRED',
    ].includes(error.message)) {
      return new BrainV2Error(409, error.message);
    }
    if (error.message === 'ORDER_NOT_FOUND' || error.message === 'ADJUSTMENT_NOT_FOUND') {
      return new BrainV2Error(404, error.message);
    }
    if (['INVALID_ORDER_AMOUNT', 'INVALID_SHIPMENT_QUANTITY', 'SHIPMENT_ITEMS_REQUIRED', 'INVALID_BATCH_ALLOCATIONS'].includes(error.message)) {
      return new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    if (['QUOTE_REPRICE_REQUIRED', 'INSUFFICIENT_AVAILABLE_INVENTORY',
      'CREDIT_LIMIT_EXCEEDED', 'CREDIT_ACCOUNT_SUSPENDED', 'CREDIT_ACCOUNT_NOT_FOUND', 'CREDIT_RESERVATION_REVIEW_REQUIRED',
      'CREDIT_USER_NOT_FOUND'].includes(error.message)) return new BrainV2Error(409, 'BRAIN_V2_ORDER_ACCEPTANCE_BLOCKED');
    if (['ORDER_AMOUNT_LOCKED', 'DUAL_WALLET_REDEEM_CAP_EXCEEDED', 'DUAL_WALLET_RECALC_CONFLICT',
      'RECEIVABLE_NOT_FOUND', 'PROCUREMENT_FULFILLMENT_REQUIRED', 'INVENTORY_RESERVATION_NOT_ACTIVE',
      'INVENTORY_RESERVATION_EXCEEDED', 'INSUFFICIENT_ACTUAL_INVENTORY', 'INVENTORY_CATALOG_UNRESOLVED',
      'SHIPMENT_QUANTITY_EXCEEDED', 'ORDER_ITEM_NOT_FOUND', 'INSUFFICIENT_STOCK', 'VARIANT_INSUFFICIENT_STOCK',
      'INVALID_ORDER_TRANSITION', 'ORDER_CANCELLATION_CONFLICT', 'PAID_ORDER_REFUND_REQUIRED', 'POINTS_REFUND_FAILED',
      'ALIPAY_REVIEW_PENDING', 'ORDER_HAS_ACTIVE_PURCHASE_OR_FULFILLMENT', 'ORDER_HAS_FINANCE_RECORDS',
      'ORDER_MISSING_GROUP_FOR_RETURN', 'REBATE_CLAWBACK_CONCURRENCY_CONFLICT',
    ].includes(error.message)) {
      return new BrainV2Error(409, error.message);
    }
  }
  return error;
}

async function updateParcelTrackingAction(
  tx: Db,
  input: Extract<Input, { action: 'fulfillment.update_parcel_tracking' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { id: true, archivedAt: true } });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt) throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED');

  const currentVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  version(currentVersion, input.expectedVersion);

  const existingParcel = await tx.fulfillmentParcel.findFirst({
    where: { id: input.parcelId, orderId: input.orderId },
    select: { id: true, carrier: true, trackingNumber: true },
  });
  if (!existingParcel) throw new BrainV2Error(404, 'BRAIN_V2_PARCEL_NOT_FOUND');
  const oldTrackingNumber = existingParcel.trackingNumber ?? '';

  identity.assertCurrent();
  const updated = await updateParcelTracking(
    tx,
    input.orderId,
    {
      parcelId: input.parcelId,
      carrier: input.carrier,
      trackingNumber: input.trackingNumber,
      ...(input.checkPhoneLast4 ? { checkPhoneLast4: input.checkPhoneLast4 } : {}),
      reference: input.reference,
      sha256: input.sha256,
      occurredAt: input.occurredAt,
      requestId: requestKey,
    },
    actor,
  );
  const newVersion = await brainV2FulfillmentWarehouseVersion(tx, input.orderId);
  return {
    result: {
      action: input.action,
      subjectId: input.orderId,
      orderId: input.orderId,
      parcelId: updated.id,
      oldTrackingNumber,
      trackingNumber: updated.trackingNumber ?? input.trackingNumber,
      status: 'updated',
      newVersion,
    },
    before: {
      parcelId: input.parcelId,
      carrier: existingParcel.carrier,
      trackingNumber: oldTrackingNumber,
      expectedVersion: currentVersion,
    },
    after: {
      parcelId: updated.id,
      carrier: updated.carrier,
      trackingNumber: updated.trackingNumber,
    },
  };
}

function serializeSyncTrackingSummary(row: {
  id: string;
  carrierCode: string;
  waybillNo: string;
  displayStage: string;
  latestRemark: string | null;
  latestAcceptTime: Date | null;
  isFinalStatus: boolean;
  lastSyncAt: Date | null;
  syncFailCount: number;
}) {
  return {
    trackingId: row.id,
    carrierCode: row.carrierCode,
    waybillNo: row.waybillNo,
    displayStage: row.displayStage,
    latestRemark: row.latestRemark ? row.latestRemark.slice(0, 500) : null,
    latestAcceptTime: row.latestAcceptTime ? row.latestAcceptTime.toISOString() : null,
    isFinalStatus: row.isFinalStatus,
    lastSyncAt: row.lastSyncAt ? row.lastSyncAt.toISOString() : null,
    syncFailCount: row.syncFailCount,
  };
}

async function executeSyncTrackingAction(
  cleanActionInput: Extract<Input, { action: 'fulfillment.sync_tracking' }>,
  identity: BrainV2Identity,
  auditId: string,
  binding: string,
) {
  const prep = await prisma.$transaction(async tx => {
    await serviceActor(tx, cleanActionInput, identity);
    const prior = await replay(tx, auditId, binding, 2);
    if (prior) return { prior } as const;

    await brainV2OrderBounds(tx, cleanActionInput.orderId);
    const order = await tx.order.findUnique({ where: { id: cleanActionInput.orderId }, select: { id: true, archivedAt: true } });
    if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
    if (order.archivedAt) throw new BrainV2Error(409, 'BRAIN_V2_FULFILLMENT_ORDER_BLOCKED');
    const currentVersion = await brainV2FulfillmentWarehouseVersion(tx, cleanActionInput.orderId);
    version(currentVersion, cleanActionInput.expectedVersion);

    let parcel: { id: string; shipmentId: string | null } | null = null;
    if (cleanActionInput.parcelId) {
      parcel = await tx.fulfillmentParcel.findFirst({
        where: { id: cleanActionInput.parcelId, orderId: cleanActionInput.orderId },
        select: { id: true, shipmentId: true },
      });
      if (!parcel) throw new BrainV2Error(404, 'BRAIN_V2_PARCEL_NOT_FOUND');
    }
    if (cleanActionInput.trackingId) {
      const target = await tx.shipmentTracking.findFirst({
        where: { id: cleanActionInput.trackingId, orderId: cleanActionInput.orderId },
        select: { id: true },
      });
      if (!target) throw new BrainV2Error(404, 'BRAIN_V2_PARCEL_NOT_FOUND');
    }

    const andConditions: Prisma.ShipmentTrackingWhereInput[] = [{ orderId: cleanActionInput.orderId }];
    if (parcel) {
      andConditions.push({
        OR: [
          { fulfillmentParcelId: parcel.id },
          ...(parcel.shipmentId ? [{ shipmentId: parcel.shipmentId }] : []),
        ],
      });
    }
    if (cleanActionInput.trackingId) {
      andConditions.push({ id: cleanActionInput.trackingId });
    }
    const targetFilter: Prisma.ShipmentTrackingWhereInput = { AND: andConditions };

    const eligible = await tx.shipmentTracking.findMany({
      where: {
        AND: [
          ...andConditions,
          { isFinalStatus: false },
          { displayStage: { not: 'signed' } },
        ],
      },
      select: {
        id: true,
        carrierCode: true,
        waybillNo: true,
        displayStage: true,
        latestRemark: true,
        latestAcceptTime: true,
        isFinalStatus: true,
        lastSyncAt: true,
        syncFailCount: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return {
      prior: null,
      currentVersion,
      targetFilter,
      trackingIds: eligible.map(row => row.id),
      beforeTrackings: eligible.map(serializeSyncTrackingSummary),
    } as const;
  }, transaction);

  if (prep.prior) return prep.prior;

  // IMPORTANT: Perform outbound carrier HTTP calls outside any Serializable DB transaction.
  identity.assertCurrent();
  const syncSummary = await syncTrackingRecords(prep.trackingIds);
  await reconcileAlreadySignedOutboundShipments(prisma, { orderId: cleanActionInput.orderId });

  const persistReceipt = () => prisma.$transaction(async tx => {
    const actor = await serviceActor(tx, cleanActionInput, identity);
    const prior = await replay(tx, auditId, binding, 2);
    if (prior) return prior;

    const freshTrackings = await tx.shipmentTracking.findMany({
      where: prep.targetFilter,
      select: {
        id: true,
        carrierCode: true,
        waybillNo: true,
        displayStage: true,
        latestRemark: true,
        latestAcceptTime: true,
        isFinalStatus: true,
        lastSyncAt: true,
        syncFailCount: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const newVersion = await brainV2FulfillmentWarehouseVersion(tx, cleanActionInput.orderId);
    const serializedTrackings = freshTrackings.map(serializeSyncTrackingSummary);
    const result: Receipt = {
      action: cleanActionInput.action,
      subjectId: cleanActionInput.orderId,
      orderId: cleanActionInput.orderId,
      ...(cleanActionInput.parcelId ? { parcelId: cleanActionInput.parcelId } : {}),
      ...(cleanActionInput.trackingId ? { trackingId: cleanActionInput.trackingId } : {}),
      status: 'synced',
      newVersion,
      syncSummary,
      trackings: serializedTrackings,
    };

    identity.assertCurrent();
    const secrets = [identity.client.tokenSha256, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET];
    const audit = await writeAuditLog({
      id: auditId,
      actorId: actor.id,
      actorEmail: actor.email,
      action: auditAction,
      resource: auditResource,
      targetType: 'Order',
      targetId: cleanActionInput.orderId,
      before: redactBrainV2({ expectedVersion: prep.currentVersion, trackings: prep.beforeTrackings }, secrets),
      after: redactBrainV2({ syncSummary, trackings: serializedTrackings }, secrets),
      reason: typeof cleanActionInput.reason === 'string' ? String(redactBrainV2(cleanActionInput.reason, secrets)) : null,
      metadata: {
        actorType: 'harness_machine',
        machineIdentityId: identity.client.clientId,
        region: identity.region,
        riskTier: 2,
        binding,
        requestedVersion: cleanActionInput.expectedVersion,
        result,
      },
    }, tx);
    identity.assertCurrent();
    return receipt(result, audit, false, 2);
  }, transaction);

  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      return await persistReceipt();
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if ((code === 'P2034' || code === 'P2028') && attempt < maxAttempts) {
        continue;
      }
      throw error;
    }
  }
}

async function upsertProductDraftAction(
  tx: Db,
  input: Extract<Input, { action: 'catalog.upsert_product_draft' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const reason = input.reason ?? 'AI Harness 商品建档/资料补全';
  const normalizedImages = input.images !== undefined ? normalizeHarnessImages(input.images) : undefined;
  const normalizedApplications = input.applications !== undefined ? splitApplicationValues(input.applications) : undefined;
  const validatedImageUrl = input.imageUrl === undefined
    ? undefined
    : (input.imageUrl === null || input.imageUrl === '' ? null : validateExternalImageUrl(input.imageUrl));
  const validatedCofaUrl = input.cofaUrl === undefined
    ? undefined
    : (input.cofaUrl === null || input.cofaUrl === '' ? null : validateExternalDocumentUrl(input.cofaUrl));
  const validatedSdsUrl = input.sdsUrl === undefined
    ? undefined
    : (input.sdsUrl === null || input.sdsUrl === '' ? null : validateExternalDocumentUrl(input.sdsUrl));

  identity.assertCurrent();
  if (!input.productId) {
    const taxonomy = validateCanonicalCatalogTaxonomy({
      category: input.category,
      subcategory: input.subcategory,
      type: input.type,
    });
    const subBrand = validateCanonicalSubBrand(input.brand!, input.subBrand);
    const created = await createCatalogProduct(tx, {
      brand: input.brand!,
      subBrand,
      catalogNumber: input.catalogNumber!,
      name: input.name!,
      category: taxonomy.category,
      subcategory: taxonomy.subcategory,
      type: taxonomy.type,
      isListed: false,
      pricingMode: 'inquiry',
      price: 0,
      ...(input.spec !== undefined ? { spec: input.spec } : {}),
      ...(input.salesUnit !== undefined ? { salesUnit: input.salesUnit } : {}),
      ...(input.target !== undefined ? { target: input.target } : {}),
      ...(input.host !== undefined ? { host: input.host } : {}),
      ...(input.cloneNumber !== undefined ? { cloneNumber: input.cloneNumber } : {}),
      ...(input.purity !== undefined ? { purity: input.purity } : {}),
      ...(input.concentration !== undefined ? { concentration: input.concentration } : {}),
      ...(input.storageTemp !== undefined ? { storageTemp: input.storageTemp } : {}),
      ...(input.storageBuffer !== undefined ? { storageBuffer: input.storageBuffer } : {}),
      ...(input.casNumber !== undefined ? { casNumber: input.casNumber } : {}),
      ...(input.leadTime !== undefined ? { leadTime: input.leadTime } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.specificity !== undefined ? { specificity: input.specificity } : {}),
      ...(input.productUsage !== undefined ? { productUsage: input.productUsage } : {}),
      ...(input.speciesReactivity !== undefined ? { speciesReactivity: input.speciesReactivity } : {}),
      ...(input.speciesPredicted !== undefined ? { speciesPredicted: input.speciesPredicted } : {}),
      ...(normalizedApplications !== undefined ? { applications: normalizedApplications } : {}),
      ...(input.reactivity !== undefined ? { reactivity: input.reactivity } : {}),
      ...(input.pmids !== undefined ? { pmids: input.pmids } : {}),
      ...(validatedCofaUrl !== undefined ? { cofaUrl: validatedCofaUrl } : {}),
      ...(validatedSdsUrl !== undefined ? { sdsUrl: validatedSdsUrl } : {}),
      imageUrl: validatedImageUrl !== undefined ? validatedImageUrl : (normalizedImages?.[0]?.url ?? null),
      ...(normalizedImages !== undefined ? { images: normalizedImages } : {}),
      ...(input.variants !== undefined
        ? { variants: input.variants.map(({ id: _unused, ...v }) => { void _unused; return { ...v, price: 0 }; }) }
        : {}),
    }, actor, reason);
    if (input.attributes !== undefined) {
      await normalizeAndSyncHarnessAttributes(tx, created.id, input.attributes);
    }
    await advanceSearchIndexVersion(tx);
    const newVersion = await brainV2ProductVersion(tx, created.id);
    return {
      before: null,
      after: { productId: created.id, brand: created.brand, catalogNumber: created.catalogNumber, category: created.category, subcategory: created.subcategory, isListed: false },
      result: {
        action: input.action,
        subjectId: created.id,
        productId: created.id,
        status: 'created',
        newVersion,
      },
    };
  }

  const existing = await tx.product.findUnique({ where: { id: input.productId }, include: { variants: true } });
  if (!existing || existing.deletedAt) throw new BrainV2Error(404, 'PRODUCT_NOT_FOUND');
  const currentVersion = await brainV2ProductVersion(tx, existing.id);
  version(currentVersion, input.expectedVersion!);

  const mergedBrand = input.brand ?? existing.brand;
  const mergedSubBrand = input.subBrand !== undefined ? input.subBrand : existing.subBrand;
  const subBrand = (input.brand !== undefined || input.subBrand !== undefined)
    ? validateCanonicalSubBrand(mergedBrand, mergedSubBrand)
    : existing.subBrand;
  const taxonomyTouched = input.category !== undefined || input.subcategory !== undefined || input.type !== undefined;
  const taxonomy = taxonomyTouched
    ? validateCanonicalCatalogTaxonomy({
        category: input.category ?? existing.category,
        subcategory: input.subcategory ?? existing.subcategory,
        type: input.type !== undefined ? input.type : existing.type,
      })
    : undefined;

  if (input.variants !== undefined) {
    const existingVariantIds = new Set(existing.variants.map(v => v.id));
    const seenVariantIds = new Set<string>();
    for (const v of input.variants) {
      if (!v.id || seenVariantIds.has(v.id)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
      if (!existingVariantIds.has(v.id)) throw new BrainV2Error(404, 'PRODUCT_VARIANT_NOT_FOUND');
      seenVariantIds.add(v.id);
    }
  }

  const updateRes = await updateCatalogProduct(tx, {
    id: existing.id,
    ...(input.brand !== undefined ? { brand: input.brand } : {}),
    ...(input.brand !== undefined || input.subBrand !== undefined ? { subBrand } : {}),
    ...(input.catalogNumber !== undefined ? { catalogNumber: input.catalogNumber } : {}),
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(taxonomy ? { category: taxonomy.category, subcategory: taxonomy.subcategory, type: taxonomy.type } : {}),
    ...(input.spec !== undefined ? { spec: input.spec } : {}),
    ...(input.salesUnit !== undefined ? { salesUnit: input.salesUnit } : {}),
    ...(input.target !== undefined ? { target: input.target } : {}),
    ...(input.host !== undefined ? { host: input.host } : {}),
    ...(input.cloneNumber !== undefined ? { cloneNumber: input.cloneNumber } : {}),
    ...(input.purity !== undefined ? { purity: input.purity } : {}),
    ...(input.concentration !== undefined ? { concentration: input.concentration } : {}),
    ...(input.storageTemp !== undefined ? { storageTemp: input.storageTemp } : {}),
    ...(input.storageBuffer !== undefined ? { storageBuffer: input.storageBuffer } : {}),
    ...(input.casNumber !== undefined ? { casNumber: input.casNumber } : {}),
    ...(input.leadTime !== undefined ? { leadTime: input.leadTime } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.specificity !== undefined ? { specificity: input.specificity } : {}),
    ...(input.productUsage !== undefined ? { productUsage: input.productUsage } : {}),
    ...(input.speciesReactivity !== undefined ? { speciesReactivity: input.speciesReactivity } : {}),
    ...(input.speciesPredicted !== undefined ? { speciesPredicted: input.speciesPredicted } : {}),
    ...(normalizedApplications !== undefined ? { applications: normalizedApplications } : {}),
    ...(input.reactivity !== undefined ? { reactivity: input.reactivity } : {}),
    ...(input.pmids !== undefined ? { pmids: input.pmids } : {}),
    ...(validatedCofaUrl !== undefined ? { cofaUrl: validatedCofaUrl } : {}),
    ...(validatedSdsUrl !== undefined ? { sdsUrl: validatedSdsUrl } : {}),
    ...(validatedImageUrl !== undefined ? { imageUrl: validatedImageUrl } : {}),
    ...(normalizedImages !== undefined ? { images: normalizedImages } : {}),
    ...(input.variants !== undefined ? { variants: input.variants, removedVariantIds: [] } : {}),
    reason,
  }, undefined, actor, { mayReadCost: false, mayWritePrices: false });

  if ('requiresPricing' in updateRes && updateRes.requiresPricing) {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  const attrSync = input.attributes !== undefined
    ? await normalizeAndSyncHarnessAttributes(tx, existing.id, input.attributes)
    : { rows: [], changed: false };
  if (updateRes.changed === false && !attrSync.changed) {
    throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
  }
  if (updateRes.changed === false && attrSync.changed) {
    await tx.product.update({ where: { id: existing.id }, data: { updatedAt: new Date() } });
    await advanceSearchIndexVersion(tx);
  }
  const newVersion = await brainV2ProductVersion(tx, existing.id);
  return {
    before: { productId: existing.id, brand: existing.brand, catalogNumber: existing.catalogNumber, category: existing.category, subcategory: existing.subcategory, subBrand: existing.subBrand },
    after: { productId: existing.id, brand: mergedBrand, category: taxonomy?.category ?? existing.category, subcategory: taxonomy?.subcategory ?? existing.subcategory, subBrand },
    result: {
      action: input.action,
      subjectId: existing.id,
      productId: existing.id,
      status: 'updated',
      newVersion,
    },
  };
}

async function publishOrRepriceProductAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'catalog.publish_or_reprice_product' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  binding: string,
): Promise<Effect> {
  const existing = await tx.product.findUnique({ where: { id: input.productId }, include: { variants: true } });
  if (!existing || existing.deletedAt) throw new BrainV2Error(404, 'PRODUCT_NOT_FOUND');
  const currentVersion = await brainV2ProductVersion(tx, existing.id);
  version(currentVersion, input.expectedVersion);

  const nextIsListed = input.isListed ?? existing.isListed;
  const nextPricingMode = input.pricingMode ?? existing.pricingMode;
  const nextPrice = input.price ?? existing.price;
  const nextOriginal = input.originalPrice === undefined ? existing.originalPrice : input.originalPrice;
  const nextPromo = input.promotionalPrice === undefined ? existing.promotionalPrice : input.promotionalPrice;
  const nextMinSale = input.minimumSalePrice === undefined ? existing.minimumSalePrice : input.minimumSalePrice;
  const nextCost = input.costPrice === undefined ? existing.costPrice : input.costPrice;
  const nextCostTaxBasis = input.costTaxBasis === undefined ? existing.costTaxBasis : input.costTaxBasis;
  const nextCostVatRate = input.costVatRate === undefined ? existing.costVatRate : input.costVatRate;
  if (nextCostTaxBasis === 'excluded' && nextCost != null && nextCost > 0 && nextCostVatRate == null) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }

  const variantById = new Map(existing.variants.map(v => [v.id, v]));
  const seenPatchVariantIds = new Set<string>();
  const variantUpdates: Array<{
    prev: typeof existing.variants[number];
    data: Prisma.ProductVariantUpdateInput;
    nextSnapshot: { price: number | null; originalPrice: number | null; promotionalPrice: number | null; costPrice: number | null; minimumSalePrice: number | null };
    publicPriceChanged: boolean;
    costChanged: boolean;
  }> = [];
  const patchedVariantState = new Map<string, { price: number; promotionalPrice: number | null; minimumSalePrice: number | null; isActive: boolean }>();
  for (const patch of input.variants ?? []) {
    if (seenPatchVariantIds.has(patch.variantId)) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    seenPatchVariantIds.add(patch.variantId);
    const prev = variantById.get(patch.variantId);
    if (!prev) throw new BrainV2Error(404, 'PRODUCT_VARIANT_NOT_FOUND');
    const vPrice = patch.price ?? prev.price;
    const vOriginal = patch.originalPrice === undefined ? prev.originalPrice : patch.originalPrice;
    const vPromo = patch.promotionalPrice === undefined ? prev.promotionalPrice : patch.promotionalPrice;
    const vMin = patch.minimumSalePrice === undefined ? prev.minimumSalePrice : patch.minimumSalePrice;
    const vCost = patch.costPrice === undefined ? prev.costPrice : patch.costPrice;
    const vCostTaxBasis = patch.costTaxBasis === undefined ? prev.costTaxBasis : patch.costTaxBasis;
    const vCostVatRate = patch.costVatRate === undefined ? prev.costVatRate : patch.costVatRate;
    const vActive = patch.isActive ?? prev.isActive;
    if (vCostTaxBasis === 'excluded' && vCost != null && vCost > 0 && vCostVatRate == null) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    patchedVariantState.set(prev.id, { price: vPrice, promotionalPrice: vPromo, minimumSalePrice: vMin, isActive: vActive });
    const publicPriceChanged = vPrice !== prev.price || vOriginal !== prev.originalPrice || vPromo !== prev.promotionalPrice
      || vMin !== prev.minimumSalePrice;
    const costChanged = vCost !== prev.costPrice || vCostTaxBasis !== prev.costTaxBasis || vCostVatRate !== prev.costVatRate;
    if (publicPriceChanged || costChanged || vActive !== prev.isActive) {
      variantUpdates.push({
        prev,
        data: {
          price: vPrice,
          originalPrice: vOriginal,
          promotionalPrice: vPromo,
          minimumSalePrice: vMin,
          costPrice: vCost,
          costTaxBasis: vCostTaxBasis,
          costVatRate: vCostVatRate,
          isActive: vActive,
        },
        nextSnapshot: { price: vPrice, originalPrice: vOriginal, promotionalPrice: vPromo, costPrice: vCost, minimumSalePrice: vMin },
        publicPriceChanged,
        costChanged,
      });
    }
  }

  if (nextPricingMode === 'fixed') {
    if (nextMinSale !== null) {
      if ((nextPrice > 0 && nextPrice + 1e-9 < nextMinSale) || (nextPromo !== null && nextPromo + 1e-9 < nextMinSale)) {
        throw new BrainV2Error(409, 'PRICE_BELOW_MINIMUM_SALE_PRICE');
      }
    }
    for (const v of existing.variants) {
      const eff = patchedVariantState.get(v.id) ?? {
        price: v.price,
        promotionalPrice: v.promotionalPrice,
        minimumSalePrice: v.minimumSalePrice,
        isActive: v.isActive,
      };
      if (!eff.isActive || eff.minimumSalePrice === null) continue;
      if ((eff.price > 0 && eff.price + 1e-9 < eff.minimumSalePrice)
        || (eff.promotionalPrice !== null && eff.promotionalPrice + 1e-9 < eff.minimumSalePrice)) {
        throw new BrainV2Error(409, 'PRICE_BELOW_MINIMUM_SALE_PRICE');
      }
    }
  }

  let validatedTaxonomy: { category: string; subcategory: string; type: string | null } | undefined;
  let validatedSubBrand: string | null | undefined;
  if (nextIsListed) {
    validatedTaxonomy = validateCanonicalCatalogTaxonomy({
      category: existing.category,
      subcategory: existing.subcategory,
      type: existing.type,
    });
    validatedSubBrand = validateCanonicalSubBrand(existing.brand, existing.subBrand);
    if (nextPricingMode === 'fixed') {
      const hasPositiveActiveVariant = existing.variants.some(v => {
        const eff = patchedVariantState.get(v.id) ?? { price: v.price, isActive: v.isActive };
        return eff.isActive && eff.price > 0;
      });
      if (nextPrice <= 0 && !hasPositiveActiveVariant) {
        throw new BrainV2Error(409, 'PRODUCT_PRICE_REQUIRED_FOR_LISTING');
      }
    }
  }

  const productPublicPriceChanged = nextPrice !== existing.price
    || nextOriginal !== existing.originalPrice
    || nextPromo !== existing.promotionalPrice
    || nextMinSale !== existing.minimumSalePrice
    || nextPricingMode !== existing.pricingMode;
  const productCostChanged = nextCost !== existing.costPrice
    || nextCostTaxBasis !== existing.costTaxBasis
    || nextCostVatRate !== existing.costVatRate;
  const listingChanged = nextIsListed !== existing.isListed;
  if (!productPublicPriceChanged && !productCostChanged && !listingChanged && variantUpdates.length === 0) {
    throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
  }

  identity.assertCurrent();
  const profile = await ensureProductTaxonomy(tx, {
    brand: existing.brand,
    category: validatedTaxonomy?.category ?? existing.category,
    subcategory: validatedTaxonomy?.subcategory ?? existing.subcategory,
  });
  const updatedProduct = await tx.product.update({
    where: { id: existing.id },
    data: {
      isListed: nextIsListed,
      pricingMode: nextPricingMode,
      price: nextPrice,
      originalPrice: nextOriginal,
      promotionalPrice: nextPromo,
      minimumSalePrice: nextMinSale,
      costPrice: nextCost,
      costTaxBasis: nextCostTaxBasis,
      costVatRate: nextCostVatRate,
      ...(validatedTaxonomy ? { category: validatedTaxonomy.category, subcategory: validatedTaxonomy.subcategory, type: validatedTaxonomy.type } : {}),
      ...(validatedSubBrand !== undefined ? { subBrand: validatedSubBrand } : {}),
      brandRecordId: profile.brandId,
      categoryRecordId: profile.categoryId,
      subcategoryRecordId: profile.subcategoryId,
      updatedAt: new Date(),
    },
  });
  if (productPublicPriceChanged || productCostChanged) {
    await recordProductPriceChanges(tx, existing.id, existing, updatedProduct, actor.id);
  }
  const repricingChanges: Array<{ productId: string; variantId?: string | null; catalogNumber: string; brand: string }> = [];
  if (productPublicPriceChanged) {
    repricingChanges.push({ productId: existing.id, variantId: null, catalogNumber: existing.catalogNumber, brand: existing.brand });
  }
  for (const vu of variantUpdates) {
    await tx.productVariant.update({ where: { id: vu.prev.id }, data: vu.data });
    if (vu.publicPriceChanged || vu.costChanged) {
      await recordProductPriceChanges(tx, existing.id, vu.prev, vu.nextSnapshot, actor.id, vu.prev.id);
    }
    if (vu.publicPriceChanged) {
      repricingChanges.push({ productId: existing.id, variantId: vu.prev.id, catalogNumber: vu.prev.catalogNumber, brand: existing.brand });
    }
  }
  let repricedQuoteCount = 0;
  if (repricingChanges.length > 0) {
    const impact = await findPricingQuoteImpact(repricingChanges, tx);
    if (impact.quoteIds.length > 0) {
      const repriced = await repriceQuotesAfterCatalogChange(tx, {
        impact,
        changes: repricingChanges,
        approvalHash: binding,
        operationKey: binding,
        actor,
      });
      repricedQuoteCount = repriced.length;
    }
  }
  await advanceSearchIndexVersion(tx);
  const newVersion = await brainV2ProductVersion(tx, existing.id);
  const status = input.isListed === true ? 'published' : input.isListed === false ? 'unlisted' : 'repriced';
  return {
    before: {
      productId: existing.id,
      isListed: existing.isListed,
      pricingMode: existing.pricingMode,
      price: existing.price,
      originalPrice: existing.originalPrice,
      promotionalPrice: existing.promotionalPrice,
      minimumSalePrice: existing.minimumSalePrice,
    },
    after: {
      productId: existing.id,
      isListed: updatedProduct.isListed,
      pricingMode: updatedProduct.pricingMode,
      price: updatedProduct.price,
      originalPrice: updatedProduct.originalPrice,
      promotionalPrice: updatedProduct.promotionalPrice,
      minimumSalePrice: updatedProduct.minimumSalePrice,
      costPriceChanged: nextCost !== existing.costPrice || nextCostTaxBasis !== existing.costTaxBasis || nextCostVatRate !== existing.costVatRate,
      repricedQuoteCount,
    },
    result: {
      action: input.action,
      subjectId: existing.id,
      productId: existing.id,
      status,
      newVersion,
      repricedQuoteCount,
    },
  };
}

async function adjustStockBatchAction(
  tx: Db,
  input: Extract<Input, { action: 'inventory.adjust_stock_batch' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const variantId = input.variantId ?? null;
  const product = await tx.product.findUnique({ where: { id: input.productId }, select: { id: true, deletedAt: true, brand: true, catalogNumber: true } });
  if (!product || product.deletedAt) throw new BrainV2Error(404, 'PRODUCT_NOT_FOUND');
  if (variantId) {
    const variant = await tx.productVariant.findFirst({ where: { id: variantId, productId: product.id }, select: { id: true } });
    if (!variant) throw new BrainV2Error(404, 'PRODUCT_VARIANT_NOT_FOUND');
  }
  const currentVersion = await brainV2InventoryVersion(tx, product.id, variantId);
  version(currentVersion, input.expectedVersion);
  identity.assertCurrent();

  let account: { id: string };
  let batch: { id: string; batchNumber: string; quantity: number; status: string; expiryDate: Date | null };
  let before: unknown = null;

  if (input.op === 'receive') {
    const expiryDate = input.expiryDate ? new Date(input.expiryDate) : null;
    const received = await receiveInventoryBatch(tx, {
      productId: product.id,
      variantId,
      batchNumber: input.batchNumber!,
      quantity: input.quantity!,
      receiptType: input.receiptType ?? 'purchase',
      expiryDate,
      allowQuarantinedExpired: input.allowQuarantinedExpired,
      supplierRef: input.supplierRef ?? null,
      actorId: actor.id,
      reason: input.reason ?? 'AI Harness 批次入库',
    });
    account = received.account;
    batch = received.batch;
  } else {
    const existingBatch = await tx.inventoryBatch.findFirst({
      where: { id: input.batchId!, account: { productId: product.id, variantId } },
      select: { id: true, batchNumber: true, quantity: true, status: true, expiryDate: true },
    });
    if (!existingBatch) throw new BrainV2Error(404, 'BATCH_NOT_FOUND');
    before = existingBatch;
    if (input.op === 'stocktake_gain') {
      if (input.targetQuantity! < existingBatch.quantity) {
        throw new BrainV2Error(409, 'INVENTORY_SHRINKAGE_REQUIRES_TIER3');
      }
      if (input.targetQuantity! === existingBatch.quantity) {
        throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
      }
      const adjusted = await adjustInventoryBatch(tx, {
        batchId: existingBatch.id,
        action: 'stocktake',
        quantity: input.targetQuantity!,
        actorId: actor.id,
        reason: input.reason ?? 'AI Harness 盘盈调整',
      });
      account = adjusted.account;
      batch = adjusted.batch;
    } else if (input.op === 'quarantine') {
      if (existingBatch.status === 'depleted' || existingBatch.quantity === 0) {
        throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
      }
      if ((existingBatch.status === 'quarantined') === input.quarantined!) {
        throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
      }
      const adjusted = await adjustInventoryBatch(tx, {
        batchId: existingBatch.id,
        action: 'quarantine',
        quarantined: input.quarantined!,
        actorId: actor.id,
        reason: input.reason ?? (input.quarantined ? 'AI Harness 隔离批次' : 'AI Harness 解除隔离'),
      });
      account = adjusted.account;
      batch = adjusted.batch;
    } else {
      const nextExpiry = input.expiryDate ? new Date(input.expiryDate) : null;
      if ((existingBatch.expiryDate?.getTime() ?? null) === (nextExpiry?.getTime() ?? null)) {
        throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
      }
      const adjusted = await adjustInventoryBatch(tx, {
        batchId: existingBatch.id,
        action: 'expiry',
        expiryDate: nextExpiry,
        actorId: actor.id,
        reason: input.reason ?? 'AI Harness 更新效期',
      });
      account = adjusted.account;
      batch = adjusted.batch;
    }
  }

  await writeAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: `inventory.harness_batch_${input.op}`,
    resource: 'inventory',
    targetType: 'InventoryBatch',
    targetId: batch.id,
    before,
    after: { batchNumber: batch.batchNumber, quantity: batch.quantity, status: batch.status, expiryDate: batch.expiryDate?.toISOString() ?? null },
    reason: input.reason ?? null,
  }, tx);
  const newVersion = await brainV2InventoryVersion(tx, product.id, variantId);
  return {
    before,
    after: { batchId: batch.id, batchNumber: batch.batchNumber, quantity: batch.quantity, status: batch.status },
    result: {
      action: input.action,
      subjectId: batch.id,
      productId: product.id,
      inventoryAccountId: account.id,
      batchId: batch.id,
      status: input.op === 'receive'
        ? 'received'
        : input.op === 'quarantine'
          ? (batch.status === 'quarantined' ? 'quarantined' : 'active')
          : 'adjusted',
      newVersion,
    },
  };
}

async function writeoffStockBatchAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'inventory.writeoff_stock_batch' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
): Promise<Effect> {
  const variantId = input.variantId ?? null;
  const product = await tx.product.findUnique({ where: { id: input.productId }, select: { id: true, deletedAt: true } });
  if (!product || product.deletedAt) throw new BrainV2Error(404, 'PRODUCT_NOT_FOUND');
  if (variantId) {
    const variant = await tx.productVariant.findFirst({ where: { id: variantId, productId: product.id }, select: { id: true } });
    if (!variant) throw new BrainV2Error(404, 'PRODUCT_VARIANT_NOT_FOUND');
  }
  const currentVersion = await brainV2InventoryVersion(tx, product.id, variantId);
  version(currentVersion, input.expectedVersion);

  const existingBatch = await tx.inventoryBatch.findFirst({
    where: { id: input.batchId, account: { productId: product.id, variantId } },
    select: { id: true, batchNumber: true, quantity: true, status: true },
  });
  if (!existingBatch) throw new BrainV2Error(404, 'BATCH_NOT_FOUND');
  if (input.op === 'stocktake_loss' && input.targetQuantity! >= existingBatch.quantity) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }
  identity.assertCurrent();
  const adjusted = await adjustInventoryBatch(tx, {
    batchId: existingBatch.id,
    action: input.op === 'stocktake_loss' ? 'stocktake' : input.op,
    quantity: input.op === 'stocktake_loss' ? input.targetQuantity! : input.quantity!,
    actorId: actor.id,
    reason: input.reason,
  });
  await writeAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: `inventory.harness_batch_${input.op}`,
    resource: 'inventory',
    targetType: 'InventoryBatch',
    targetId: adjusted.batch.id,
    before: existingBatch,
    after: { batchNumber: adjusted.batch.batchNumber, quantity: adjusted.batch.quantity, status: adjusted.batch.status },
    reason: input.reason,
  }, tx);
  const newVersion = await brainV2InventoryVersion(tx, product.id, variantId);
  return {
    before: existingBatch,
    after: { batchId: adjusted.batch.id, batchNumber: adjusted.batch.batchNumber, quantity: adjusted.batch.quantity, status: adjusted.batch.status },
    result: {
      action: input.action,
      subjectId: adjusted.batch.id,
      productId: product.id,
      inventoryAccountId: adjusted.account.id,
      batchId: adjusted.batch.id,
      status: 'written_off',
      newVersion,
    },
  };
}

async function applyBrandDiscountAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'pricing.apply_brand_discount' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  binding: string,
): Promise<Effect> {
  const brand = await tx.brand.findUnique({
    where: { id: input.brandId },
    select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true, updatedAt: true },
  });
  if (!brand || !brand.isActive) throw new BrainV2Error(404, 'BRAND_NOT_FOUND');
  const currentVersion = brainV2BrandPricingVersion(brand);
  version(currentVersion, input.expectedVersion);

  const beforeQuoteLimit = brand.supplierQuoteRequiredAbove ?? null;
  const nextQuoteLimit = input.supplierQuoteRequiredAbove === undefined ? beforeQuoteLimit : input.supplierQuoteRequiredAbove;
  if (brand.defaultDiscountRate === input.defaultDiscountRate && beforeQuoteLimit === nextQuoteLimit) {
    throw new BrainV2Error(409, 'NO_EFFECTIVE_CHANGE');
  }

  identity.assertCurrent();
  const products = await brandDiscountImpactProducts(brand.id, brand.name, tx);
  const impact = products.length ? await findPricingQuoteImpact(products, tx) : { quoteIds: [], pendingOrderIds: [], contents: [] };
  const updated = await tx.brand.update({
    where: { id: brand.id },
    data: {
      defaultDiscountRate: input.defaultDiscountRate,
      supplierQuoteRequiredAbove: nextQuoteLimit,
    },
    select: { id: true, name: true, isActive: true, defaultDiscountRate: true, supplierQuoteRequiredAbove: true, updatedAt: true },
  });
  let repricedQuoteCount = 0;
  if (impact.quoteIds.length > 0) {
    const repriced = await repriceQuotesAfterCatalogChange(tx, {
      impact,
      changes: products,
      approvalHash: binding,
      operationKey: binding,
      actor,
    });
    repricedQuoteCount = repriced.length;
  }
  await writeAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'pricing.brand_default_discount',
    resource: 'pricing',
    targetType: 'Brand',
    targetId: brand.id,
    before: { defaultDiscountRate: brand.defaultDiscountRate, supplierQuoteRequiredAbove: beforeQuoteLimit },
    after: { defaultDiscountRate: updated.defaultDiscountRate, supplierQuoteRequiredAbove: nextQuoteLimit },
    reason: input.reason,
    metadata: {
      affectedProductCount: products.length,
      quoteCount: impact.quoteIds.length,
      pendingOrderCount: impact.pendingOrderIds.length,
      repricedQuoteCount,
    },
  }, tx);
  return {
    before: { brandId: brand.id, brandName: brand.name, defaultDiscountRate: brand.defaultDiscountRate, supplierQuoteRequiredAbove: beforeQuoteLimit },
    after: { brandId: brand.id, brandName: brand.name, defaultDiscountRate: updated.defaultDiscountRate, supplierQuoteRequiredAbove: nextQuoteLimit, repricedQuoteCount },
    result: {
      action: input.action,
      subjectId: brand.id,
      brandId: brand.id,
      status: 'updated',
      newVersion: brainV2BrandPricingVersion(updated),
      repricedQuoteCount,
    },
  };
}

async function upsertPromotionDraftAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'marketing.upsert_promotion_draft' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  const outcome = await upsertPromotionDraftInTx(tx, {
    promotionId: input.promotionId,
    code: input.code,
    name: input.name,
    type: input.type,
    value: input.value,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    priority: input.priority,
    exclusive: input.exclusive,
    ruleDefinition: input.ruleDefinition,
    products: input.products,
  }, actor.id, input.expectedVersion);
  return {
    before: outcome.before,
    after: outcome.after,
    result: {
      action: input.action,
      subjectId: outcome.promotion.id,
      promotionId: outcome.promotion.id,
      status: outcome.created ? 'created' : 'updated',
      newVersion: outcome.newVersion,
    },
  };
}

async function setPromotionStatusAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'marketing.set_promotion_status' }>,
): Promise<Effect> {
  const outcome = await setPromotionStatusInTx(tx, input.promotionId, input.status, input.expectedVersion);
  if (outcome.touchedActive) {
    await advanceSearchIndexVersion(tx);
  }
  const statusMap = {
    draft: 'draft',
    active: 'active',
    paused: 'paused',
    ended: 'ended',
  } as const;
  return {
    before: outcome.before,
    after: outcome.after,
    result: {
      action: input.action,
      subjectId: outcome.promotion.id,
      promotionId: outcome.promotion.id,
      status: statusMap[input.status],
      newVersion: outcome.newVersion,
    },
  };
}

async function executeCouponDecision(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'marketing.review_standard_coupon' | 'marketing.approve_coupon' }>,
  actor: PurchaseActor,
  options: { requireStandard: boolean },
): Promise<Effect> {
  const coupon = await tx.coupon.findUnique({
    where: { id: input.couponId },
    select: {
      id: true, name: true, type: true, threshold: true, discount: true, stackable: true,
      requiresApproval: true, approvalStatus: true, maxUses: true, usedCount: true,
      scopeType: true, scopeTargets: true, validFrom: true, validUntil: true,
    },
  });
  if (!coupon) throw new BrainV2Error(404, 'COUPON_NOT_FOUND');
  if (options.requireStandard && isHighRiskCoupon(coupon)) {
    throw new BrainV2Error(403, 'UNRESTRICTED_COUPON_REQUIRES_TIER3');
  }
  const now = new Date();
  if (input.targetKind === 'instance') {
    const inst = await tx.couponInstance.findFirst({
      where: { id: input.instanceId!, couponId: coupon.id },
      select: {
        id: true, couponId: true, code: true, userId: true, status: true, issueApprovalStatus: true, expiresAt: true,
      },
    });
    if (!inst) throw new BrainV2Error(404, 'COUPON_INSTANCE_NOT_FOUND');
    const currentVersion = brainV2CouponInstanceVersion(inst);
    version(currentVersion, input.expectedVersion);
    if (input.decision === 'approve') {
      if (inst.issueApprovalStatus === 'approved' || inst.status !== 'pending') {
        throw new BrainV2Error(409, 'COUPON_INSTANCE_NOT_PENDING');
      }
    } else if (inst.status === 'used') {
      throw new BrainV2Error(409, 'COUPON_ALREADY_USED');
    } else if (inst.issueApprovalStatus === 'rejected' && inst.status === 'revoked') {
      throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
    }
    const updated = await tx.couponInstance.update({
      where: { id: inst.id },
      data: {
        issueApprovalStatus: input.decision === 'approve' ? 'approved' : 'rejected',
        status: input.decision === 'approve' ? 'active' : 'revoked',
        ...(input.decision === 'approve' ? { approvedBy: actor.id, approvedAt: now } : {}),
      },
      select: {
        id: true, couponId: true, code: true, userId: true, status: true, issueApprovalStatus: true, expiresAt: true,
      },
    });
    return {
      before: { ...inst, expectedVersion: currentVersion },
      after: { ...updated, expectedVersion: brainV2CouponInstanceVersion(updated) },
      result: {
        action: input.action,
        subjectId: inst.id,
        couponId: coupon.id,
        couponInstanceId: inst.id,
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        approvalStatus: input.decision === 'approve' ? 'approved' : 'rejected',
        newVersion: brainV2CouponInstanceVersion(updated),
      },
    };
  }

  const currentVersion = brainV2CouponVersion(coupon);
  version(currentVersion, input.expectedVersion);
  const nextApproval = input.decision === 'approve' ? 'approved' : 'rejected';
  if (coupon.approvalStatus === nextApproval) {
    throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  }
  const updated = await tx.coupon.update({
    where: { id: coupon.id },
    data: {
      approvalStatus: nextApproval,
      approvedBy: actor.id,
      approvedAt: now,
    },
    select: {
      id: true, name: true, type: true, threshold: true, discount: true, stackable: true,
      requiresApproval: true, approvalStatus: true, maxUses: true, usedCount: true,
      scopeType: true, scopeTargets: true, validFrom: true, validUntil: true,
    },
  });
  return {
    before: { ...coupon, expectedVersion: currentVersion },
    after: { ...updated, expectedVersion: brainV2CouponVersion(updated) },
    result: {
      action: input.action,
      subjectId: coupon.id,
      couponId: coupon.id,
      status: nextApproval,
      approvalStatus: nextApproval,
      newVersion: brainV2CouponVersion(updated),
    },
  };
}

async function fulfillPointsRedemptionAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'marketing.fulfill_points_redemption' }>,
): Promise<Effect> {
  const existing = await tx.pointsRedemption.findUnique({
    where: { id: input.redemptionId },
    include: { user: { select: { email: true } } },
  });
  if (!existing) throw new BrainV2Error(404, 'POINTS_REDEMPTION_NOT_FOUND');
  const currentVersion = brainV2PointsRedemptionVersion(existing);
  version(currentVersion, input.expectedVersion);
  if (existing.pointsReturned || existing.status === 'cancelled' || existing.status === 'completed') {
    throw new BrainV2Error(409, 'POINTS_REDEMPTION_LOCKED');
  }
  const nextStatus = input.status ?? existing.status;
  const nextTracking = input.trackingNumber !== undefined ? (input.trackingNumber || null) : existing.trackingNumber;
  const nextNote = input.adminNote !== undefined ? (input.adminNote || null) : existing.adminNote;
  if (
    nextStatus === existing.status
    && nextTracking === existing.trackingNumber
    && nextNote === existing.adminNote
  ) {
    throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  }
  const returningPoints = nextStatus === 'cancelled' && !existing.pointsReturned;
  const updated = await tx.pointsRedemption.updateMany({
    where: { id: existing.id, status: existing.status, pointsReturned: existing.pointsReturned },
    data: {
      ...(input.status !== undefined ? { status: nextStatus } : {}),
      ...(input.trackingNumber !== undefined ? { trackingNumber: nextTracking } : {}),
      ...(input.adminNote !== undefined ? { adminNote: nextNote } : {}),
      ...(returningPoints ? { pointsReturned: true } : {}),
    },
  });
  if (updated.count !== 1) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  if (returningPoints) {
    if (existing.pointsCost > 0) {
      await tx.user.update({
        where: { id: existing.userId },
        data: { rebatePoints: { increment: existing.pointsCost } },
      });
      await tx.pointsLog.create({
        data: {
          userId: existing.userId,
          delta: existing.pointsCost,
          type: 'redemption_refund',
          walletType: 'rebate_points',
          expiresAt: null,
          reason: `取消兑换退回绿色积分：${existing.productName}`,
          relatedId: existing.id,
        },
      });
    }
    await tx.pointsProduct.updateMany({
      where: { id: existing.productId, stock: { gte: 0 } },
      data: { stock: { increment: 1 } },
    });
    if (existing.user?.email) {
      await tx.notification.create({
        data: {
          email: existing.user.email,
          role: 'user',
          type: 'points_redemption_refund',
          title: '兑换已取消',
          content: `兑换「${existing.productName}」已取消，${existing.pointsCost} 绿色积分已退回。`,
          linkUrl: '/account/points',
        },
      });
    }
  }
  const refreshed = await tx.pointsRedemption.findUniqueOrThrow({ where: { id: existing.id } });
  const newVersion = brainV2PointsRedemptionVersion(refreshed);
  const receiptStatus = (['processing', 'shipped', 'completed', 'cancelled'] as const)
    .find(s => s === refreshed.status) ?? 'updated';
  return {
    before: { status: existing.status, trackingNumber: existing.trackingNumber, adminNote: existing.adminNote, pointsReturned: existing.pointsReturned, expectedVersion: currentVersion },
    after: { status: refreshed.status, trackingNumber: refreshed.trackingNumber, adminNote: refreshed.adminNote, pointsReturned: refreshed.pointsReturned, expectedVersion: newVersion },
    result: {
      action: input.action,
      subjectId: refreshed.id,
      redemptionId: refreshed.id,
      status: receiptStatus,
      newVersion,
    },
  };
}

function listRepoWechatSlugs(): string[] {
  try {
    return readdirSync(join(process.cwd(), 'content', 'wechat'))
      .filter(f => /^\d{3,}-[a-z0-9-]+\.md$/.test(f))
      .map(f => f.slice(0, -3));
  } catch {
    return [];
  }
}

async function upsertWechatArticleDraftAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'marketing.upsert_wechat_article_draft' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  const existing = input.slug ? await getWechatDraftRecord(tx, input.slug) : null;
  const repoSlugs = listRepoWechatSlugs();
  if (existing) {
    const currentVersion = brainV2WechatDraftVersion(existing.slug, existing);
    if (!input.expectedVersion || input.expectedVersion !== currentVersion) {
      throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
    }
  } else {
    if (input.expectedVersion !== undefined) {
      throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
    }
    if (input.slug && repoSlugs.includes(input.slug)) {
      throw new BrainV2Error(409, 'WECHAT_REPO_SLUG_CONFLICT');
    }
  }
  const slug = input.slug ?? await allocateNextWechatSlug(tx, repoSlugs, input.title ?? 'draft');
  const title = (input.title ?? existing?.title ?? '').trim();
  if (!title) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  const cover = input.cover !== undefined
    ? (input.cover ? validateWechatCoverPath(input.cover) : '')
    : (existing?.cover ?? '');
  const wechatUrl = input.wechatUrl !== undefined
    ? validateWechatArticleUrl(input.wechatUrl)
    : (existing?.wechatUrl ?? '');
  const nextRecord = {
    slug,
    title,
    summary: input.summary !== undefined ? input.summary : (existing?.summary ?? ''),
    bodyMarkdown: input.bodyMarkdown !== undefined ? input.bodyMarkdown : (existing?.bodyMarkdown ?? ''),
    cover,
    issue: input.issue !== undefined ? input.issue : (existing?.issue ?? ''),
    scheduledDate: input.scheduledDate !== undefined ? (input.scheduledDate || null) : (existing?.scheduledDate ?? null),
    publishedDate: input.publishedDate !== undefined ? (input.publishedDate || null) : (existing?.publishedDate ?? null),
    wechatUrl,
    wechatFirst: input.wechatFirst !== undefined ? input.wechatFirst : (existing?.wechatFirst ?? true),
    updatedBy: actor.id,
    updatedAt: new Date().toISOString(),
  };
  if (existing) {
    const beforeVer = brainV2WechatDraftVersion(existing.slug, existing);
    const afterVer = brainV2WechatDraftVersion(nextRecord.slug, nextRecord);
    if (beforeVer === afterVer) throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  }
  await saveWechatDraftRecord(tx, nextRecord);
  const newVersion = brainV2WechatDraftVersion(slug, nextRecord);
  return {
    before: existing ? { ...existing, expectedVersion: brainV2WechatDraftVersion(existing.slug, existing) } : null,
    after: { ...nextRecord, expectedVersion: newVersion },
    result: {
      action: input.action,
      subjectId: slug,
      slug,
      status: existing ? 'updated' : 'created',
      newVersion,
    },
  };
}

async function updateOrderShippingInfoAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'order.update_shipping_info' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const [order, allParcels, allShipments, activePos] = await Promise.all([
    tx.order.findUnique({
      where: { id: input.orderId },
      select: { id: true, status: true, archivedAt: true, addressSnapshot: true },
    }),
    tx.fulfillmentParcel.findMany({
      where: { orderId: input.orderId },
      select: { id: true, route: true, status: true, lines: { select: { purchaseOrderId: true } } },
    }),
    tx.shipment.findMany({
      where: { orderId: input.orderId },
      select: { id: true },
    }),
    tx.purchaseOrder.findMany({
      where: { orderId: input.orderId, status: { notIn: ['cancelled', 'closed'] } },
      select: { id: true },
      orderBy: { id: 'asc' },
    }),
  ]);
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  const dispatchedCustomerParcelIds = allParcels
    .filter(p => p.route !== 'supplier_to_libereal' && p.status !== 'cancelled')
    .map(p => p.id);
  const shipmentIds = allShipments.map(s => s.id);
  const currentVersion = brainV2OrderShippingVersion(order, dispatchedCustomerParcelIds, shipmentIds);
  version(currentVersion, input.expectedVersion);
  if (order.archivedAt || ['completed', 'cancelled', 'closed'].includes(order.status)) {
    throw new BrainV2Error(409, 'ORDER_ADDRESS_LOCKED');
  }
  if (['partially_shipped', 'shipped'].includes(order.status) || dispatchedCustomerParcelIds.length > 0 || shipmentIds.length > 0) {
    throw new BrainV2Error(409, 'ORDER_ALREADY_DISPATCHED');
  }
  if ([input.name, input.phone, input.address, input.institution ?? ''].some(v => BRAIN_V2_PLACEHOLDER_RE.test(v))) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }
  const nextInst = input.institution === undefined ? (order.addressSnapshot?.institution ?? null) : (input.institution || null);
  if (
    order.addressSnapshot
    && order.addressSnapshot.name === input.name
    && order.addressSnapshot.phone === input.phone
    && order.addressSnapshot.address === input.address
    && (order.addressSnapshot.institution ?? null) === nextInst
  ) {
    throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  }
  const snapshot = await tx.orderAddressSnapshot.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, name: input.name, phone: input.phone, address: input.address, institution: nextInst },
    update: { name: input.name, phone: input.phone, address: input.address, institution: nextInst },
  });
  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      type: 'address_updated',
      actorId: actor.id,
      actorEmail: actor.email,
      message: '收货地址已通过管理助手更新',
    },
  });
  const dispatchedPoIds = new Set<string>();
  for (const parcel of allParcels) {
    if (parcel.status === 'cancelled') continue;
    for (const line of parcel.lines) {
      if (line.purchaseOrderId) dispatchedPoIds.add(line.purchaseOrderId);
    }
  }
  const linkedUndispatchedPurchaseOrderIds = activePos
    .map(po => po.id)
    .filter(poId => !dispatchedPoIds.has(poId));
  const newVersion = brainV2OrderShippingVersion({ ...order, addressSnapshot: snapshot }, dispatchedCustomerParcelIds, shipmentIds);
  return {
    before: { addressSnapshot: order.addressSnapshot, expectedVersion: currentVersion },
    after: { addressSnapshot: snapshot, linkedUndispatchedPurchaseOrderIds, expectedVersion: newVersion },
    result: {
      action: input.action,
      subjectId: order.id,
      orderId: order.id,
      status: 'updated',
      linkedUndispatchedPurchaseOrderIds,
      newVersion,
    },
  };
}

async function archiveSettledOrderAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'order.archive_settled' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const current = await brainV2OrderAcceptance(tx, input.orderId);
  version(current.expectedVersion, input.expectedVersion);
  const order = await tx.order.findUnique({
    where: { id: input.orderId },
    select: { id: true, status: true, archivedAt: true, receivable: { select: { status: true } } },
  });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt) throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
  const alipayBlocked = await recordWithdrawalsAwaitingAlipayReview(tx, [order.id], actor, 'archived');
  if (alipayBlocked) throw new BrainV2Error(409, 'ALIPAY_REVIEW_PENDING');
  if (!['completed', 'cancelled', 'closed'].includes(order.status) || receivableOccupiesCredit(order.receivable?.status)) {
    throw new BrainV2Error(409, 'ORDER_ARCHIVE_BLOCKED');
  }
  const now = new Date();
  await tx.order.update({
    where: { id: order.id },
    data: { archivedAt: now, autoCloseAt: null },
  });
  await tx.orderEvent.create({
    data: {
      orderId: order.id,
      type: 'archived',
      actorId: actor.id,
      actorEmail: actor.email,
      message: '已结订单已归档',
    },
  });
  const refreshed = await brainV2OrderAcceptance(tx, order.id);
  return {
    before: { status: order.status, archivedAt: null, expectedVersion: current.expectedVersion },
    after: { status: order.status, archivedAt: now.toISOString(), expectedVersion: refreshed.expectedVersion },
    result: {
      action: input.action,
      subjectId: order.id,
      orderId: order.id,
      status: 'archived',
      newVersion: refreshed.expectedVersion,
    },
  };
}

async function createAfterSaleCaseAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'after_sale.create_case' }>,
  actor: PurchaseActor,
  identity: BrainV2Identity,
  requestKey: string,
): Promise<Effect> {
  await brainV2OrderBounds(tx, input.orderId);
  const current = await brainV2OrderAcceptance(tx, input.orderId);
  version(current.expectedVersion, input.expectedVersion);
  const order = await tx.order.findUnique({ where: { id: input.orderId }, select: { id: true, archivedAt: true } });
  if (!order) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (order.archivedAt) throw new BrainV2Error(409, 'ORDER_ARCHIVED');

  const data: Record<string, unknown> = {
    orderItemId: input.orderItemId,
    quantity: input.quantity,
    issue: input.issue,
    channel: input.channel,
    note: input.note,
    reference: input.reference ?? input.reason ?? 'HARNESS-V2-AFTER-SALE-OPEN',
    sha256: input.sha256 ?? pricingContentHash({ action: input.action, orderId: input.orderId, requestKey }),
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    documentRow: input.documentRow ?? 1,
    ...(input.relatedCents !== undefined ? { relatedCents: input.relatedCents } : {}),
    ...(input.shortfallId ? { shortfallId: input.shortfallId } : {}),
    ...(input.originalParcelLineId ? { originalParcelLineId: input.originalParcelLineId } : {}),
  };
  const openInput = { orderId: input.orderId, caseId: '', action: 'open' as const, requestId: requestKey, data };
  const preview = await afterSaleAction(tx, openInput, actor);
  const auth = buildAdminAuthorization('orders.write', actor.id, identity.client.clientId);
  const created = await afterSaleAction(tx, openInput, actor, { hash: preview.actionHash, authorization: auth });
  if (!created.caseId) throw new BrainV2Error(500, 'AFTER_SALE_CREATE_FAILED');
  const newVersion = await brainV2AfterSaleVersion(tx, created.caseId);
  return {
    before: { orderId: input.orderId, expectedVersion: current.expectedVersion },
    after: { caseId: created.caseId, orderId: input.orderId, orderItemId: input.orderItemId, quantity: input.quantity, issue: input.issue },
    result: {
      action: input.action,
      subjectId: created.caseId,
      caseId: created.caseId,
      orderId: input.orderId,
      status: 'opened',
      customerState: 'reported',
      supplierState: 'unreviewed',
      newVersion,
    },
  };
}

async function upsertPublicKbFaqAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'support.upsert_public_kb_faq' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  assertPublicKbContentClean({ category: input.category, question: input.question, answer: input.answer });
  const existing = await getPublicKbCustomFaq(tx, input.faqId);
  if (existing) {
    const currentVersion = brainV2PublicKbFaqVersion(existing);
    if (!input.expectedVersion || input.expectedVersion !== currentVersion) {
      throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
    }
  } else if (input.expectedVersion !== undefined) {
    throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  const nextEntry = {
    id: input.faqId,
    category: input.category,
    question: input.question,
    answer: input.answer,
    published: input.published !== undefined ? input.published : (existing?.published ?? true),
    sortOrder: input.sortOrder !== undefined ? input.sortOrder : (existing?.sortOrder ?? 100),
    updatedBy: actor.id,
    updatedAt: new Date().toISOString(),
  };
  if (existing) {
    if (brainV2PublicKbFaqVersion(existing) === brainV2PublicKbFaqVersion(nextEntry)) {
      throw new BrainV2Error(400, 'NO_EFFECTIVE_CHANGE');
    }
  }
  await savePublicKbCustomFaq(tx, nextEntry);
  const newVersion = brainV2PublicKbFaqVersion(nextEntry);
  return {
    before: existing ? { ...existing, expectedVersion: brainV2PublicKbFaqVersion(existing) } : null,
    after: { ...nextEntry, expectedVersion: newVersion },
    result: {
      action: input.action,
      subjectId: input.faqId,
      faqId: input.faqId,
      status: existing ? 'updated' : 'created',
      newVersion,
    },
  };
}

async function cancelOrCloseOrderAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'order.cancel_or_close' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  const id = input.orderId;
  await brainV2OrderBounds(tx, id);
  const current = await brainV2OrderAcceptance(tx, id);
  version(current.expectedVersion, input.expectedVersion);
  const existing = await tx.order.findUnique({
    where: { id },
    select: {
      id: true,
      customerId: true,
      email: true,
      status: true,
      archivedAt: true,
      paymentMethod: true,
      paidAt: true,
      total: true,
      pointsDiscount: true,
      rebatePointsPolicyVersion: true,
      rebatePointsEarned: true,
      receivable: { select: { status: true } },
    },
  });
  if (!existing) throw new BrainV2Error(404, 'ORDER_NOT_FOUND');
  if (existing.archivedAt) throw new BrainV2Error(409, 'ORDER_CANCELLATION_CONFLICT');

  const hasOpenReceivable = isPostDeliveryPaymentMethod(existing.paymentMethod)
    && receivableOccupiesCredit(existing.receivable?.status);
  if (orderStatusRequiresFinanceWrite({
    currentStatus: existing.status,
    nextStatus: input.status,
    paymentMethod: existing.paymentMethod,
    hasOpenReceivable,
  })) {
    const actorUser = await tx.user.findUnique({
      where: { id: actor.id },
      select: { id: true, email: true, role: true },
    });
    const actorPerms = actorUser ? await getAdminPermissions(actorUser, tx) : [];
    if (!actorPerms.includes('finance.write')) throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }

  if (requiresPaidAlipayRefund(input.status, existing.paymentMethod, existing.paidAt) || existing.paidAt) {
    throw new BrainV2Error(409, 'PAID_ORDER_REFUND_REQUIRED');
  }
  assertOrderTransition(existing.status, input.status);
  if (isInactiveOrderStatus(existing.status)) {
    throw new BrainV2Error(409, 'ORDER_CANCELLATION_CONFLICT');
  }

  const [activeShipments, activeParcels, openAfterSales, workspace, financeSnapshot] = await Promise.all([
    tx.shipment.count({ where: { orderId: id, status: { not: 'cancelled' } } }),
    tx.fulfillmentParcel.count({ where: { orderId: id, status: { not: 'cancelled' } } }),
    tx.afterSaleCase.count({
      where: { orderId: id, NOT: { customerState: 'closed', supplierState: { in: ['resolved', 'no_claim'] } } },
    }),
    purchaseWorkspace(tx, id),
    getFinanceSnapshotForBrainV2(tx, id),
  ]);
  const hasActivePo = workspace.orders.some(
    po => po.commitmentState !== 'supplier_cancelled' && (Boolean(po.orderedBefore) || Boolean(po.approvedHash) || po.paidCents > 0),
  );
  if (activeShipments > 0 || activeParcels > 0 || openAfterSales > 0 || hasActivePo) {
    throw new BrainV2Error(409, 'ORDER_HAS_ACTIVE_PURCHASE_OR_FULFILLMENT');
  }
  const customerInvoicedCents = financeSnapshot.view.invoicePlans
    .filter(p => p.side === 'customer')
    .reduce((sum, p) => sum + p.usedCents, 0);
  if (financeSnapshot.view.settlementCents > 0 || customerInvoicedCents > 0) {
    throw new BrainV2Error(409, 'ORDER_HAS_FINANCE_RECORDS');
  }

  const pendingAlipayReview = await tx.paymentAttempt.findFirst({
    where: { orderId: id, ...alipayReceiptWhere },
    select: { id: true },
  });
  if (pendingAlipayReview) {
    throw new BrainV2Error(409, 'ALIPAY_REVIEW_PENDING');
  }
  await requirePhysicalStatus(tx, id, existing.status, input.status);

  const inactive = await tx.order.updateMany({
    where: {
      id,
      status: existing.status,
      paidAt: null,
      NOT: { paymentAttempts: { some: alipayReceiptWhere } },
    },
    data: { status: input.status, autoCloseAt: null },
  });
  if (inactive.count !== 1) throw new BrainV2Error(409, 'ORDER_CANCELLATION_CONFLICT');

  await tx.order.update({
    where: { id },
    data: {
      statusHistory: {
        create: {
          fromStatus: existing.status,
          toStatus: input.status,
          actorId: actor.id,
          actorEmail: actor.email,
          reason: input.reason,
        },
      },
      events: {
        create: {
          type: 'status_changed',
          actorId: actor.id,
          actorEmail: actor.email,
          message: `${existing.status} -> ${input.status}`,
          metadata: JSON.stringify({ fromStatus: existing.status, toStatus: input.status, reason: input.reason }),
        },
      },
    },
  });

  await closeOrderRepricing(tx, id, { id: actor.id, email: actor.email });
  if (isPostDeliveryPaymentMethod(existing.paymentMethod)) {
    try {
      await releaseOrderReceivableOnCancellation(tx, id, actor.id);
    } catch (err) {
      if (err instanceof Error && (err.message === 'CREDIT_RESERVATION_REVIEW_REQUIRED' || err.message === 'CREDIT_ACCOUNT_NOT_FOUND')) {
        throw new BrainV2Error(409, err.message);
      }
      throw err;
    }
  }
  await releaseOrderInventory(tx, id, actor.id);
  await restoreRedeemedOrderCoupons(tx, id);
  const cancelReason = input.status === 'closed' ? '管理员关闭订单退回积分' : '管理员取消订单退回积分';
  const dualRev = await reverseAllOrderDualWalletLinesOnCancel(tx, {
    orderId: id,
    actorUserId: actor.id,
    reason: cancelReason,
  });
  if (!dualRev.ok) {
    throw new Error(POINTS_REFUND_FAILED, { cause: dualRev.error });
  }
  if (!dualRev.handled) {
    const originalPaidYuan = Math.round((existing.total + existing.pointsDiscount) * 100) / 100;
    requirePointsRefund(await refundOrderPointsProportionally(tx, {
      orderId: id,
      refundYuan: originalPaidYuan,
      originalPaidYuan,
      actorUserId: actor.id,
      reason: cancelReason,
    }));
  }

  const refreshed = await brainV2OrderAcceptance(tx, id);
  return {
    before: { status: existing.status },
    after: { status: input.status },
    result: {
      action: input.action,
      subjectId: id,
      orderId: id,
      status: input.status,
      newVersion: refreshed.expectedVersion,
    },
  };
}

async function updateUserPricingAndTierAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'user.update_pricing_and_tier' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  const current = await tx.user.findUnique({ where: { id: input.userId }, select: brainV2UserSelect });
  if (!current) throw new BrainV2Error(404, 'USER_NOT_FOUND');
  if (current.role !== 'customer' || isAdminEmail(current.email)) throw new BrainV2Error(403, 'ADMIN_USER_FORBIDDEN');
  if (current.deactivatedAt) throw new BrainV2Error(409, 'USER_DEACTIVATED');
  version(brainV2UserVersion(current), input.expectedVersion);

  const now = new Date();
  const updateData: Prisma.UserUpdateInput = {};
  const tierChanging = input.tier !== undefined && input.tier !== current.tier;
  if (input.tier !== undefined) {
    if (tierChanging && !TIERS.some(t => t.name === input.tier)) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    updateData.tier = input.tier;
    if (tierChanging) updateData.tierBelowSince = null;
  }
  if (input.sourceTemplateId !== undefined) {
    const changes = await templateChanges(tx, input.sourceTemplateId);
    if (!changes) throw new BrainV2Error(404, 'DISCOUNT_TEMPLATE_NOT_FOUND');
    if (input.sourceTemplateId !== null || current.sourceTemplateId) {
      Object.assign(updateData, changes);
    } else {
      updateData.sourceTemplateId = null;
    }
  }
  if (input.discountRate !== undefined) {
    updateData.discountRate = input.discountRate;
    if (input.sourceTemplateId === undefined) updateData.sourceTemplateId = null;
  }
  if (input.brandDiscounts !== undefined) {
    const normalized = input.brandDiscounts === null || Object.keys(input.brandDiscounts).length === 0
      ? null
      : JSON.stringify(input.brandDiscounts);
    updateData.brandDiscounts = normalized;
    if (input.sourceTemplateId === undefined) updateData.sourceTemplateId = null;
  }

  const updated = await tx.user.update({ where: { id: current.id }, data: updateData, select: brainV2UserSelect });
  if (tierChanging && input.tier !== undefined) {
    await recordManualTier(tx, [current], input.tier, actor.id, now);
  }
  return {
    before: {
      tier: current.tier,
      discountRate: current.discountRate,
      brandDiscounts: current.brandDiscounts,
      sourceTemplateId: current.sourceTemplateId,
    },
    after: {
      tier: updated.tier,
      discountRate: updated.discountRate,
      brandDiscounts: updated.brandDiscounts,
      sourceTemplateId: updated.sourceTemplateId,
    },
    result: {
      action: input.action,
      subjectId: current.id,
      userId: current.id,
      tier: updated.tier,
      status: 'saved',
      newVersion: brainV2UserVersion(updated),
    },
  };
}

async function updateUserCreditAccountAction(
  tx: Db,
  input: Extract<AnyActionInput, { action: 'user.update_credit_account' }>,
  actor: PurchaseActor,
): Promise<Effect> {
  const current = await tx.user.findUnique({ where: { id: input.userId }, select: brainV2UserSelect });
  if (!current) throw new BrainV2Error(404, 'USER_NOT_FOUND');
  if (current.role !== 'customer' || isAdminEmail(current.email)) throw new BrainV2Error(403, 'ADMIN_USER_FORBIDDEN');
  if (current.deactivatedAt) throw new BrainV2Error(409, 'USER_DEACTIVATED');
  version(brainV2UserCreditVersion(current), input.expectedVersion);

  const parsedTemporaryUntil = input.temporaryUntil === undefined
    ? null
    : parseTemporaryUntilInput(input.temporaryUntil);
  if (parsedTemporaryUntil && !parsedTemporaryUntil.ok) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }

  const previous = await ensureCreditAccount(tx, current.id, current.tier);
  const nextTemporaryLimit = input.temporaryLimit !== undefined ? input.temporaryLimit : previous.temporaryLimit;
  const nextTemporaryUntil = nextTemporaryLimit === 0
    ? null
    : (parsedTemporaryUntil ? parsedTemporaryUntil.value : previous.temporaryUntil);
  if (nextTemporaryLimit > 0 && !nextTemporaryUntil) {
    throw new BrainV2Error(400, 'TEMPORARY_UNTIL_REQUIRED');
  }

  const updated = await tx.creditAccount.update({
    where: { userId: current.id },
    data: {
      ...(input.overrideLimit !== undefined ? { overrideLimit: input.overrideLimit } : {}),
      ...(input.temporaryLimit !== undefined ? { temporaryLimit: input.temporaryLimit } : {}),
      ...(parsedTemporaryUntil || nextTemporaryLimit === 0 ? { temporaryUntil: nextTemporaryUntil } : {}),
      ...(input.paymentTermDays !== undefined ? { paymentTermDays: input.paymentTermDays } : {}),
      ...(input.status !== undefined && input.status !== previous.status ? {
        status: input.status,
        statusSource: input.status === 'active' ? 'system' : 'manual',
        ...(input.status === 'active' ? { manuallyUnlockedAt: new Date() } : {}),
      } : {}),
    },
  });
  await tx.creditTransaction.create({
    data: {
      userId: current.id,
      type: 'admin_adjust',
      amount: 0,
      balanceAfter: updated.usedAmount,
      reason: input.reason,
      actorId: actor.id,
    },
  });
  const newVersion = brainV2UserCreditVersion({ ...current, creditAccount: updated });
  return {
    before: previous,
    after: updated,
    result: {
      action: input.action,
      subjectId: current.id,
      userId: current.id,
      creditAccountId: updated.id,
      status: 'saved',
      newVersion,
    },
  };
}

export async function executeBrainV2(raw: unknown, identity: BrainV2Identity) {
  const parsed = parseInput(raw);
  const isTier3 = TIER3_ACTIONS.has(parsed.action);
  const riskTier: 2 | 3 = isTier3 ? 3 : 2;

  let cleanActionInput: AnyActionInput;
  let assertion: z.infer<typeof yubikeyAssertionSchema> | undefined;
  if ('yubikeyAssertion' in parsed) {
    const { yubikeyAssertion, ...rest } = parsed;
    assertion = yubikeyAssertion;
    cleanActionInput = rest as Tier3ChallengeInput;
  } else {
    cleanActionInput = parsed;
  }

  const actorId = authorization(cleanActionInput, identity);
  const auditId = 'hbrain_v2_' + sha256Hex(JSON.stringify([identity.client.clientId, cleanActionInput.idempotencyKey]));
  const binding = isTier3
    ? pricingContentHash({
        protocol: 'brain_v2_tier3',
        actorId,
        clientId: identity.client.clientId,
        region: identity.region,
        input: cleanActionInput,
      })
    : pricingContentHash({
        actorId,
        clientId: identity.client.clientId,
        region: identity.region,
        input: cleanActionInput,
      });

  try {
    if (cleanActionInput.action === 'fulfillment.sync_tracking') {
      return await executeSyncTrackingAction(cleanActionInput, identity, auditId, binding);
    }
    const outcome = await prisma.$transaction(async tx => {
      const actor = await serviceActor(tx, cleanActionInput, identity);
      const authority = isTier3 ? await approvedBrainV2Credential(tx, identity) : null;
      if (authority && assertion && !authority.credentials.some(c => c.credentialId === assertion.credentialId)) {
        throw new BrainV2Error(403, 'BRAIN_V2_YUBIKEY_INVALID');
      }
      const prior = await replay(tx, auditId, binding, riskTier, authority ? { authority, assertion } : undefined);
      if (prior) return prior;

      let yubikeyAuthenticatorId: string | undefined;
      if (isTier3) {
        if (!assertion || !authority) throw new BrainV2Error(403, 'TIER3_YUBIKEY_REQUIRED');
        const consumed = await consumeBrainV2Approval(tx, binding, assertion, identity, authority);
        yubikeyAuthenticatorId = consumed.yubikeyAuthenticatorId;
      }

      let effect: Effect;
      switch (cleanActionInput.action) {
        case 'inquiry.publish_quote': effect = await publishQuote(tx, cleanActionInput, actor, identity); break;
        case 'inquiry.record_supplier_quote': effect = await recordInquirySupplierQuoteAction(tx, cleanActionInput, actor, identity); break;
        case 'order.accept': effect = await acceptOrder(tx, cleanActionInput, actor, identity); break;
        case 'order.update_invoice_profile': effect = await updateOrderInvoiceProfile(tx, cleanActionInput, actor, identity); break;
        case 'supplier.upsert_contact': effect = await upsertContact(tx, cleanActionInput, actor, identity); break;
        case 'supplier.upsert_profile': effect = await upsertSupplierProfile(tx, cleanActionInput, actor, identity); break;
        case 'organization.review': effect = await reviewOrganizationAction(tx, cleanActionInput, actor, identity); break;
        case 'research_group.review': effect = await reviewResearchGroupAction(tx, cleanActionInput, actor, identity); break;
        case 'purchase.create_order': effect = await createPurchase(tx, cleanActionInput, actor, identity, auditId); break;
        case 'purchase.set_delivery_route': effect = await setPurchaseDeliveryRoute(tx, cleanActionInput, actor, identity); break;
        case 'purchase.approve': effect = await approvePurchaseOrder(tx, cleanActionInput, actor, identity, auditId, yubikeyAuthenticatorId!); break;
        case 'purchase.confirm_and_pay': effect = await confirmAndPayPurchaseOrder(tx, cleanActionInput, actor, identity, auditId, yubikeyAuthenticatorId!); break;
        case 'purchase.record_payment': effect = await recordStandalonePurchasePayment(tx, cleanActionInput, actor, identity, auditId, yubikeyAuthenticatorId!); break;
        case 'purchase.register_order': effect = await registerPurchaseOrder(tx, cleanActionInput, actor, identity, auditId); break;
        case 'fulfillment.record_dispatch': effect = await recordFulfillmentDispatch(tx, cleanActionInput, actor, identity, auditId); break;
        case 'fulfillment.confirm_inbound_receipt': effect = await confirmInboundReceipt(tx, cleanActionInput, actor, identity, auditId); break;
        case 'fulfillment.dispatch_from_warehouse': effect = await dispatchFromWarehouse(tx, cleanActionInput, actor, identity, auditId); break;
        case 'fulfillment.update_parcel_tracking': effect = await updateParcelTrackingAction(tx, cleanActionInput, actor, identity, auditId); break;
        case 'finance.record_cash_posting': effect = await recordCashPosting(tx, cleanActionInput, actor, identity, auditId, yubikeyAuthenticatorId!); break;
        case 'finance.record_supplier_invoice': effect = await recordSupplierInvoice(tx, cleanActionInput, actor, identity, auditId); break;
        case 'finance.set_customer_invoice_condition': effect = await setCustomerInvoiceCondition(tx, cleanActionInput, actor, identity, auditId); break;
        case 'finance.record_customer_invoice': effect = await recordCustomerInvoice(tx, cleanActionInput, actor, identity, auditId, yubikeyAuthenticatorId!); break;
        case 'purchase.record_offline_or_manual': effect = await recordManualPurchase(tx, cleanActionInput, actor, identity, auditId); break;
        case 'user.approve':
        case 'user.reject':
        case 'user.set_freeze':
          effect = await mutateCustomerAccount(tx, cleanActionInput, identity);
          break;
        case 'user.update_profile':
          effect = await updateCustomerProfile(tx, cleanActionInput, identity);
          break;
        case 'after_sale.claim_case':
        case 'after_sale.record_technical_review':
        case 'after_sale.approve_reship_or_exchange':
        case 'after_sale.approve_refund':
        case 'after_sale.close_case':
          effect = await executeAfterSaleAction(tx, cleanActionInput as AfterSaleActionInput, actor, identity, auditId, yubikeyAuthenticatorId);
          break;
        case 'order.adjust_amount':
          effect = await adjustOrderAmount(tx, cleanActionInput, actor, identity);
          break;
        case 'catalog.upsert_product_draft':
          effect = await upsertProductDraftAction(tx, cleanActionInput, actor, identity);
          break;
        case 'catalog.publish_or_reprice_product':
          effect = await publishOrRepriceProductAction(tx, cleanActionInput, actor, identity, binding);
          break;
        case 'inventory.adjust_stock_batch':
          effect = await adjustStockBatchAction(tx, cleanActionInput, actor, identity);
          break;
        case 'inventory.writeoff_stock_batch':
          effect = await writeoffStockBatchAction(tx, cleanActionInput, actor, identity);
          break;
        case 'pricing.apply_brand_discount':
          effect = await applyBrandDiscountAction(tx, cleanActionInput, actor, identity, binding);
          break;
        case 'marketing.upsert_promotion_draft':
          effect = await upsertPromotionDraftAction(tx, cleanActionInput, actor);
          break;
        case 'marketing.set_promotion_status':
          effect = await setPromotionStatusAction(tx, cleanActionInput);
          break;
        case 'marketing.review_standard_coupon':
          effect = await executeCouponDecision(tx, cleanActionInput, actor, { requireStandard: true });
          break;
        case 'marketing.approve_coupon':
          effect = await executeCouponDecision(tx, cleanActionInput, actor, { requireStandard: false });
          break;
        case 'marketing.fulfill_points_redemption':
          effect = await fulfillPointsRedemptionAction(tx, cleanActionInput);
          break;
        case 'marketing.upsert_wechat_article_draft':
          effect = await upsertWechatArticleDraftAction(tx, cleanActionInput, actor);
          break;
        case 'order.update_shipping_info':
          effect = await updateOrderShippingInfoAction(tx, cleanActionInput, actor);
          break;
        case 'order.archive_settled':
          effect = await archiveSettledOrderAction(tx, cleanActionInput, actor);
          break;
        case 'after_sale.create_case':
          effect = await createAfterSaleCaseAction(tx, cleanActionInput, actor, identity, auditId);
          break;
        case 'support.upsert_public_kb_faq':
          effect = await upsertPublicKbFaqAction(tx, cleanActionInput, actor);
          break;
        case 'order.cancel_or_close':
          effect = await cancelOrCloseOrderAction(tx, cleanActionInput, actor);
          break;
        case 'user.update_pricing_and_tier':
          effect = await updateUserPricingAndTierAction(tx, cleanActionInput, actor);
          break;
        case 'user.update_credit_account':
          effect = await updateUserCreditAccountAction(tx, cleanActionInput, actor);
          break;
      }
      identity.assertCurrent();
      const secrets = [identity.client.tokenSha256, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET];
      const targetType = cleanActionInput.action === 'supplier.upsert_profile' ? 'Supplier'
        : cleanActionInput.action === 'organization.review' ? 'Organization'
        : cleanActionInput.action === 'research_group.review' ? 'ResearchGroup'
        : cleanActionInput.action === 'catalog.upsert_product_draft' || cleanActionInput.action === 'catalog.publish_or_reprice_product' ? 'Product'
        : cleanActionInput.action === 'inventory.adjust_stock_batch' || cleanActionInput.action === 'inventory.writeoff_stock_batch' ? 'InventoryBatch'
        : cleanActionInput.action === 'pricing.apply_brand_discount' ? 'Brand'
        : cleanActionInput.action === 'marketing.upsert_promotion_draft' || cleanActionInput.action === 'marketing.set_promotion_status' ? 'Promotion'
        : cleanActionInput.action === 'marketing.review_standard_coupon' || cleanActionInput.action === 'marketing.approve_coupon'
          ? (cleanActionInput.targetKind === 'instance' ? 'CouponInstance' : 'Coupon')
        : cleanActionInput.action === 'marketing.fulfill_points_redemption' ? 'PointsRedemption'
        : cleanActionInput.action === 'marketing.upsert_wechat_article_draft' ? 'WechatArticle'
        : cleanActionInput.action === 'support.upsert_public_kb_faq' ? 'PublicKbFaq'
        : cleanActionInput.action === 'after_sale.create_case' ? 'AfterSaleCase'
        : cleanActionInput.action === 'user.update_credit_account' ? 'CreditAccount'
        : cleanActionInput.action === 'user.update_pricing_and_tier' ? 'User'
        : cleanActionInput.action === 'order.cancel_or_close' ? 'Order'
        : 'inquiryId' in cleanActionInput ? 'Inquiry'
        : 'caseId' in cleanActionInput ? 'AfterSaleCase'
        : 'orderId' in cleanActionInput ? 'Order'
        : 'userId' in cleanActionInput ? 'User'
        : 'BusinessLetterContact';
      const audit = await writeAuditLog({ id: auditId, actorId: actor.id, actorEmail: actor.email, action: auditAction, resource: auditResource,
        targetType,
        targetId: cleanActionInput.action === 'user.update_credit_account'
          ? (effect.result.creditAccountId ?? effect.result.subjectId)
          : effect.result.subjectId,
        before: redactBrainV2(effect.before, secrets), after: redactBrainV2(effect.after, secrets),
        reason: typeof cleanActionInput.reason === 'string' ? String(redactBrainV2(cleanActionInput.reason, secrets)) : null,
        metadata: {
          actorType: 'harness_machine',
          machineIdentityId: identity.client.clientId,
          region: identity.region,
          riskTier,
          ...(yubikeyAuthenticatorId ? { yubikeyAuthenticatorId } : {}),
          binding,
          ...(cleanActionInput.expectedVersion ? { requestedVersion: cleanActionInput.expectedVersion } : {}),
          result: effect.result,
        },
      }, tx);
      identity.assertCurrent();
      return receipt(effect.result, audit, false, riskTier);
    }, transaction);
    if (!outcome.idempotentReplay && (
      cleanActionInput.action === 'catalog.upsert_product_draft'
      || cleanActionInput.action === 'catalog.publish_or_reprice_product'
      || cleanActionInput.action === 'inventory.adjust_stock_batch'
      || cleanActionInput.action === 'inventory.writeoff_stock_batch'
      || cleanActionInput.action === 'pricing.apply_brand_discount'
      || cleanActionInput.action === 'marketing.set_promotion_status'
    )) {
      try {
        invalidateProductFilters();
      } catch {
        // Non-fatal outside a Next.js request store (e.g. direct route invocation in tests).
      }
      try {
        await enqueueBackgroundTask('search.index_update', { source: cleanActionInput.action }, {
          priority: -5,
          dedupeKey: `search-index-update:${Math.floor(Date.now() / 60000)}`,
        });
      } catch {
        // Non-fatal post-commit search index refresh enqueue.
      }
    }
    return outcome;
  } catch (error) {
    if (!['P1008', 'P2002', 'P2028', 'P2034'].includes((error as { code?: string } | null)?.code ?? '')) {
      throw domainError(error);
    }
    const prior = await prisma.$transaction(async tx => {
      await serviceActor(tx, cleanActionInput, identity);
      const authority = isTier3 ? await approvedBrainV2Credential(tx, identity) : null;
      if (authority && assertion && !authority.credentials.some(c => c.credentialId === assertion.credentialId)) {
        throw new BrainV2Error(403, 'BRAIN_V2_YUBIKEY_INVALID');
      }
      return replay(tx, auditId, binding, riskTier, authority ? { authority, assertion } : undefined);
    }, transaction);
    if (prior) return prior;
    if (isCatalogConflict(error)) throw domainError(error);
    throw new BrainV2Error(409, 'BRAIN_V2_WRITE_CONFLICT');
  }
}
