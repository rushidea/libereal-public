import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { isAdminEmail } from '@/lib/auth-helpers';
import { getAdminPermissions } from '@/lib/admin-user-permissions';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import { writeAuditLog } from '@/lib/audit';
import { LetterError } from '@/lib/business-letter-render';
import { previewLetterContact, readContact, saveLetterContact } from '@/lib/business-letter-contacts';
import { reviewCommerceLinesWithCatalog } from '@/lib/commerce-line-catalog';
import { currentCatalogRepricingDraft, InquiryQuotePublishRejected, persistInquiryQuotePublication } from '@/lib/inquiry-quote-publish';
import { acceptMerchantOrder } from '@/lib/merchant-order-acceptance';
import { orderApprovalConflict } from '@/lib/order-approval';
import { jsonObject } from '@/lib/order-catalog-repricing';
import { assertBrandDiscountPricesCurrent, discountPricingFailure, verifyAndPriceItems } from '@/lib/pricing';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import { prisma } from '@/lib/prisma';
import { addPurchaseActivity, type PurchaseActor } from '@/lib/purchase-activity';
import { dispatchParcel, previewDispatchParcel } from '@/lib/fulfillment-parcels';
import { applyPurchaseAction, prepareOrderPurchases, previewPurchaseAction, purchaseWorkspace, savePurchaseLine } from '@/lib/purchase-orders';
import { normalizePurchaseTerms, PurchaseError } from '@/lib/purchase-terms';
import { mergeQuoteConstraintMetadata, packageConstraintFromVariant, readExplicitQuantityConstraint } from '@/lib/quote-acceptance';
import { dayMilliseconds } from './brain-board-contract';
import { redactBrainV2, brainV2Privacy } from './brain-v2-redaction';
import {
  brainV2ContactVersion,
  brainV2InquiryPreview,
  brainV2OrderAcceptance,
  brainV2OrderBounds,
  brainV2PurchaseContext,
  brainV2UserSelect,
  brainV2UserVersion,
} from './brain-v2-read';
import { BrainV2Error, brainV2BrandId, brainV2Id, brainV2Parse, brainV2Version, type BrainV2Identity } from './brain-v2-route';
import { sha256Hex } from './auth';

type Db = Prisma.TransactionClient;
const note = z.string().trim().min(1).max(2_000);
const channel = z.enum(['email', 'wechat', 'phone', 'offline', 'website', 'other']);
const manualChannel = z.enum(['wechat', 'phone', 'offline', 'manual']);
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
});

const contactText = (limit: number) => z.string().trim().max(limit).default('');
const contactInput = z.strictObject({
  companyName: z.string().trim().min(1).max(160),
  contactName: z.string().trim().min(1).max(80),
  salutation: contactText(100), email: contactText(254), phone: contactText(80), qq: contactText(80),
  notes: contactText(2_000), enabled: z.boolean(), brandIds: z.array(brainV2BrandId).max(50),
  sourceReference: note.refine(reference => {
    try {
      const url = new URL(reference);
      return url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.')
        && !/^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(url.hostname)
        && !/\.(?:local|internal|localhost)$/i.test(url.hostname) && redactBrainV2(reference) === reference;
    } catch {
      return false;
    }
  }),
});

const inputSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...common, action: z.literal('inquiry.publish_quote'), inquiryId: brainV2Id }),
  z.strictObject({ ...common, action: z.literal('order.accept'), orderId: brainV2Id }),
  z.strictObject({ ...common, action: z.literal('purchase.create_order'), orderId: brainV2Id, orderItemId: brainV2Id,
    supplierContactId: brainV2Id, supplierExpectedVersion: brainV2Version, channel, terms: purchaseTerms }),
  z.strictObject({ ...common, action: z.literal('purchase.register_order'), orderId: brainV2Id, purchaseOrderId: brainV2Id,
    reference: note, referenceSha256: brainV2Version,
    occurredAt: z.string().trim().min(1).max(64) }),
  z.strictObject({ ...common, action: z.literal('fulfillment.record_dispatch'), orderId: brainV2Id,
    route: z.enum(['supplier_to_libereal', 'supplier_to_customer']),
    lines: z.array(z.strictObject({
      purchaseOrderId: brainV2Id,
      orderItemId: brainV2Id,
      quantity: z.number().int().positive().max(1_000_000),
    })).min(1).max(50),
    carrier: z.string().trim().min(1).max(80),
    trackingNumber: z.string().trim().min(1).max(120),
    checkPhoneLast4: z.string().regex(/^\d{4}$/).optional(),
    packageLabel: z.string().trim().min(1).max(40).optional(),
    occurredAt: z.string().trim().min(1).max(64),
    reference: note,
    sha256: brainV2Version,
    documentRow: z.number().int().positive().optional() }),
  z.strictObject({ ...common, action: z.literal('supplier.upsert_contact'), contactId: brainV2Id.optional(), contact: contactInput }),
  z.strictObject({ ...common, action: z.literal('purchase.record_offline_or_manual'), orderId: brainV2Id,
    orderItemId: brainV2Id.optional(), purchaseOrderId: brainV2Id.optional(), channel: manualChannel,
    reference: note, details: note }),
  z.strictObject({ ...common, action: z.literal('user.approve'), userId: brainV2Id, note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('user.reject'), userId: brainV2Id, note: note.optional() }),
  z.strictObject({ ...common, action: z.literal('user.set_freeze'), userId: brainV2Id, frozen: z.boolean(), note: note.optional() }),
]);

type Input = z.infer<typeof inputSchema>;
const permissions = {
  'inquiry.publish_quote': ['inquiries.write'],
  'order.accept': ['orders.read', 'orders.write'],
  'purchase.create_order': ['purchases.read', 'purchases.write'],
  'purchase.register_order': ['purchases.read', 'purchases.write'],
  'fulfillment.record_dispatch': ['orders.read', 'orders.write'],
  'supplier.upsert_contact': ['inquiries.write'],
  'purchase.record_offline_or_manual': ['purchases.read', 'purchases.write'],
  'user.approve': ['customers.write'],
  'user.reject': ['customers.write'],
  'user.set_freeze': ['customers.write'],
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
    'inquiry.publish_quote', 'order.accept', 'purchase.create_order', 'purchase.register_order',
    'fulfillment.record_dispatch', 'supplier.upsert_contact', 'purchase.record_offline_or_manual',
    'user.approve', 'user.reject', 'user.set_freeze',
  ]),
  subjectId: brainV2Id,
  status: z.enum(['sent', 'confirmed', 'draft', 'ordered', 'dispatched', 'saved', 'in_progress', 'approved', 'rejected', 'frozen', 'active']),
  newVersion: brainV2Version,
  quoteId: brainV2Id.optional(), quoteVersion: z.number().int().positive().optional(),
  orderId: brainV2Id.optional(), purchaseOrderId: brainV2Id.optional(), orderItemId: brainV2Id.optional(),
  parcelId: brainV2Id.optional(), shipmentId: brainV2Id.optional(),
  activityId: brainV2Id.optional(), contactId: brainV2Id.optional(), userId: brainV2Id.optional(),
  approvalStatus: z.enum(['pending', 'approved', 'rejected']).optional(), isFrozen: z.boolean().optional(),
  purchaseEvidence: purchaseEvidenceReceipt.optional(),
});

type Receipt = z.infer<typeof receiptData>;
type Effect = { result: Receipt; before: unknown; after: unknown };

function parseInput(raw: unknown) {
  const action = z.looseObject({ action: z.string().min(1).max(160) }).safeParse(raw);
  if (!action.success) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  if (!Object.hasOwn(permissions, action.data.action)) throw new BrainV2Error(403, 'TIER3_YUBIKEY_REQUIRED');
  return brainV2Parse(inputSchema, raw);
}

function authorization(input: Input, identity: BrainV2Identity) {
  identity.assertCurrent();
  const policy = identity.client.brainV2;
  if (!policy || !identity.client.scopes.includes('harness.brain.v2.execute')) throw new BrainV2Error(403, 'BRAIN_V2_FORBIDDEN');
  let allowed: boolean | undefined;
  switch (input.action) {
    case 'inquiry.publish_quote':
      allowed = Boolean(policy.inquiryExecute || policy.inquiryIds?.includes(input.inquiryId));
      break;
    case 'order.accept':
      allowed = Boolean(policy.orderExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'purchase.create_order':
    case 'purchase.register_order':
    case 'purchase.record_offline_or_manual':
      allowed = Boolean(policy.purchaseExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'fulfillment.record_dispatch':
      allowed = Boolean(policy.fulfillmentExecute || policy.orderIds?.includes(input.orderId));
      break;
    case 'user.approve':
    case 'user.reject':
    case 'user.set_freeze':
      allowed = policy.userIds?.includes(input.userId)
        || (input.action === 'user.set_freeze' ? Boolean(policy.userFreeze) : Boolean(policy.userReview));
      break;
    case 'supplier.upsert_contact':
      allowed = input.contactId ? policy.supplierContactIds?.includes(input.contactId) : policy.supplierCreate;
      break;
  }
  if (!allowed) throw new BrainV2Error(403, 'BRAIN_V2_TARGET_FORBIDDEN');
  return policy.actorId;
}

async function serviceActor(tx: Db, input: Input, identity: BrainV2Identity) {
  const actorId = authorization(input, identity);
  const actor = await tx.user.findUnique({ where: { id: actorId },
    select: { id: true, email: true, role: true, isFrozen: true, isBlacklisted: true, approvalStatus: true } });
  if (!actor || actor.isFrozen || actor.isBlacklisted || actor.approvalStatus !== 'approved' || actor.role !== 'admin') {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  const current = await getAdminPermissions(actor, tx);
  if (!current.includes('admin.access') || permissions[input.action].some(key => !current.includes(key))) {
    throw new BrainV2Error(403, 'BRAIN_V2_ACTOR_FORBIDDEN');
  }
  return { id: actor.id, email: actor.email };
}

function version(actual: string, expected: string) {
  if (actual !== expected) throw new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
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
    deliveryRoute: 'supplier_to_libereal',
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

const MONTHLY_CREDIT_TERMS_RE = /月结|账期|货到付款|签收后付款/;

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
  const creditReleased = po.lines.length > 0 && po.lines.every(line => MONTHLY_CREDIT_TERMS_RE.test(line.terms.paymentTerms ?? ''));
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
    tx.fulfillmentParcel.findMany({ where: { orderId: input.orderId }, select: { id: true } }),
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
  const refreshedOrder = await tx.order.findUniqueOrThrow({ where: { id: input.orderId }, select: { status: true } });
  const refreshedParcels = await tx.fulfillmentParcel.findMany({ where: { orderId: input.orderId }, select: { id: true } });
  const newVersion = pricingContentHash({
    subject: 'fulfillment_dispatch',
    orderStatus: refreshedOrder.status,
    purchaseVersions: workspace.orders.map(po => [po.id, po.version]),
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

function receipt(result: Receipt, audit: { id: string; createdAt: Date }, idempotentReplay: boolean) {
  return { ...brainV2Privacy('business_sensitive'), riskTier: 2, ...result, receiptId: audit.id,
    auditLogId: audit.id, executedAt: audit.createdAt.toISOString(), idempotentReplay };
}

async function replay(tx: Db, auditId: string, binding: string) {
  const prior = await tx.auditLog.findUnique({ where: { id: auditId },
    select: { id: true, createdAt: true, action: true, resource: true, metadata: true } });
  if (!prior) return null;
  const metadata = jsonObject(prior.metadata);
  const parsed = receiptData.safeParse(metadata.result);
  if (prior.action !== auditAction || prior.resource !== auditResource || metadata.binding !== binding || !parsed.success) {
    throw new BrainV2Error(409, 'BRAIN_V2_IDEMPOTENCY_CONFLICT');
  }
  return receipt(parsed.data, prior, true);
}

function domainError(error: unknown) {
  if (error instanceof InquiryQuotePublishRejected) return new BrainV2Error(error.status, 'BRAIN_V2_QUOTE_REVIEW_REQUIRED');
  if (error instanceof LetterError) return new BrainV2Error(error.status, error.status === 404 ? 'SUPPLIER_CONTACT_NOT_FOUND' : 'BRAIN_V2_CONTACT_REVIEW_REQUIRED');
  if (error instanceof PurchaseError) return new BrainV2Error(error.status, 'BRAIN_V2_PURCHASE_REVIEW_REQUIRED');
  if (discountPricingFailure(error)) return new BrainV2Error(409, 'BRAIN_V2_PRICING_CHANGED');
  if (orderApprovalConflict(error) || (error as { code?: string } | null)?.code === 'P2025') {
    return new BrainV2Error(409, 'BRAIN_V2_VERSION_CONFLICT');
  }
  if (error instanceof Error && ['QUOTE_REPRICE_REQUIRED', 'INSUFFICIENT_AVAILABLE_INVENTORY',
    'CREDIT_LIMIT_EXCEEDED', 'CREDIT_ACCOUNT_SUSPENDED', 'CREDIT_ACCOUNT_NOT_FOUND', 'CREDIT_RESERVATION_REVIEW_REQUIRED',
    'CREDIT_USER_NOT_FOUND'].includes(error.message)) return new BrainV2Error(409, 'BRAIN_V2_ORDER_ACCEPTANCE_BLOCKED');
  return error;
}

export async function executeBrainV2(raw: unknown, identity: BrainV2Identity) {
  const input = parseInput(raw);
  const actorId = authorization(input, identity);
  const auditId = 'hbrain_v2_' + sha256Hex(JSON.stringify([identity.client.clientId, input.idempotencyKey]));
  const binding = pricingContentHash({ actorId, clientId: identity.client.clientId, region: identity.region, input });
  try {
    return await prisma.$transaction(async tx => {
      const actor = await serviceActor(tx, input, identity);
      const prior = await replay(tx, auditId, binding);
      if (prior) return prior;

      let effect: Effect;
      switch (input.action) {
        case 'inquiry.publish_quote': effect = await publishQuote(tx, input, actor, identity); break;
        case 'order.accept': effect = await acceptOrder(tx, input, actor, identity); break;
        case 'supplier.upsert_contact': effect = await upsertContact(tx, input, actor, identity); break;
        case 'purchase.create_order': effect = await createPurchase(tx, input, actor, identity, auditId); break;
        case 'purchase.register_order': effect = await registerPurchaseOrder(tx, input, actor, identity, auditId); break;
        case 'fulfillment.record_dispatch': effect = await recordFulfillmentDispatch(tx, input, actor, identity, auditId); break;
        case 'purchase.record_offline_or_manual': effect = await recordManualPurchase(tx, input, actor, identity, auditId); break;
        case 'user.approve':
        case 'user.reject':
        case 'user.set_freeze':
          effect = await mutateCustomerAccount(tx, input, identity);
          break;
      }
      identity.assertCurrent();
      const secrets = [identity.client.tokenSha256, process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET];
      const audit = await writeAuditLog({ id: auditId, actorId: actor.id, actorEmail: actor.email, action: auditAction, resource: auditResource,
        targetType: 'inquiryId' in input ? 'Inquiry' : 'orderId' in input ? 'Order' : 'userId' in input ? 'User' : 'BusinessLetterContact',
        targetId: effect.result.subjectId,
        before: redactBrainV2(effect.before, secrets), after: redactBrainV2(effect.after, secrets),
        reason: typeof input.reason === 'string' ? String(redactBrainV2(input.reason, secrets)) : null,
        metadata: { actorType: 'harness_machine', machineIdentityId: identity.client.clientId, region: identity.region, riskTier: 2,
          binding, requestedVersion: input.expectedVersion, result: effect.result },
      }, tx);
      identity.assertCurrent();
      return receipt(effect.result, audit, false);
    }, transaction);
  } catch (error) {
    if (!['P1008', 'P2002', 'P2028', 'P2034'].includes((error as { code?: string } | null)?.code ?? '')) {
      throw domainError(error);
    }
    const prior = await prisma.$transaction(async tx => {
      await serviceActor(tx, input, identity);
      return replay(tx, auditId, binding);
    }, transaction);
    if (prior) return prior;
    throw new BrainV2Error(409, 'BRAIN_V2_WRITE_CONFLICT');
  }
}
