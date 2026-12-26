import { randomUUID } from 'node:crypto';
import { purchaseContinuationStatus, requestPurchaseContinuation } from '@/lib/purchase-continuation-state';
import type { Prisma } from '@prisma/client';
import { addPurchaseActivity, findPurchaseActivityByRequest, purchaseObject, purchaseOperation, readPurchaseActivities, type PurchaseActor, type PurchaseActivity, type PurchaseAuthorization } from '@/lib/purchase-activity';
import {
  approvalAt, changesOriginalPurchase, contractContent, dispositionSummary, isPurchaseApproval, legacyApproval, legacyApprovalReview, legacyArchiveEvidence, purchaseSnapshot as snapshot, remainingApproval,
  type PurchaseLineSource as LineSource, type PurchaseStatus as Status, type RemainingScope,
} from '@/lib/purchase-contract';
import { previewShipmentAttribution, purchaseFulfillmentReview, type ShipmentAttributionInput } from '@/lib/purchase-fulfillment';
import { agreedDocumentTerms, assertSupplierDocumentScopes, missingDocumentScopes, restoreDocumentScopes } from '@/lib/purchase-document-scope';
import { decisionDocumentRow, decisionMaterialTerms, decisionTermsChanged, previewDecisionDocuments, type CustomerDecisionDocument, type DecisionDocumentInput, type DecisionEffect } from '@/lib/purchase-decision-documents';
import { pricingContentHash } from '@/lib/pricing-adjustment-approval';
import {
  DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS,
  formatChildDocumentId,
  nextOrderScopedSequence,
} from '@/data/document-number';
import { loadPurchaseOrderSource, loadPurchaseLines, type PurchaseSource, type SourceOrder } from '@/lib/purchase-source';
import { assertNewSupplierPaymentRoutingEvidence, assertUnusedSupplierPayment, readSupplierPaymentIssues, purchasePaymentRecords, supplierPaymentCorrections, supplierPaymentEvidence,
  supplierPaymentExceptions, type PaymentEvidence, type PaymentIssueOutcome } from '@/lib/purchase-payments';
import { creditExceptionMatches, paymentPlanAt, paymentPlanContent, paymentPlanFromReview, purchaseCreditVersion, purchaseStartReview, type PaymentPlan } from '@/lib/purchase-start';
import { purchaseCreditAt } from '@/lib/purchase-credit-history';
import { availableIncidentSources, clarifiedIncidentScope, incidentQuantities, incidentLink, resolveIncidentScope, supplyIncidentHistory, supplyIncidents,
  type IncidentLocation, type IncidentReviewResult, type SupplyIncident } from '@/lib/purchase-incidents';
import { incidentLineTotals, incidentQuantityKey, type IncidentCandidate, type IncidentQuantity } from '@/lib/purchase-incident-scope';
import { assertShortfallAssignmentMerge, planShortfallFollowup, recordShortfallFollowup, shortfallPart } from '@/lib/purchase-shortfall-followup';
import { unlinkedDispatchShortfallsAt, type ContractDispatchSource, type ShortfallDecision } from '@/lib/purchase-shortfalls';
import {
  attestPurchaseTerms, documentSha256, initialPurchaseTerms, missingPurchaseTerms, missingWrittenTerms, normalizePurchaseTerms, positiveCents, PurchaseError,
  purchaseTimestamp, requireNewDocumentsForChangedTerms, requiredText, type PurchaseTerms,
} from '@/lib/purchase-terms';

type Db = Prisma.TransactionClient;
type RequirementRow = {
  orderItemId: string; ownerId: string; source: string; terms: string; revision: number; purchaseOrderId: string | null;
  replacementId: string | null; fromPurchaseOrderId: string | null; authorizationId: string | null;
};
type OrderRow = { id: string; status: Status; revision: number; approvedHash: string | null };
type LineEdit = { orderItemId: string; terms: PurchaseTerms };
type ReplacementInput = { name?: unknown; brand?: unknown; catalogNumber?: unknown; spec?: unknown; unit?: unknown; terms?: unknown };
type DispositionInput = DecisionDocumentInput & { orderItemId: string; quantity: number; outcome: 'cancel' | 'replace'; replacement?: ReplacementInput;
  forwardingLossId?: string; shortfallId?: string; shortfallDecision?: ShortfallDecision; revisesResendApprovalId?: string;
};
export type PurchaseActionInput = {
  orderId: string; purchaseOrderId: string;
  action: 'approve' | 'approve_lead_time' | 'register_order' | 'record_payment' | 'report_change' | 'review_change_scope' | 'resolve_change'
    | 'review_legacy_approval' | 'approve_remaining' | 'record_late_order_exception' | 'resolve_order_exception' | 'reapprove_purchase'
    | 'review_payment_time' | 'record_payment_exception' | 'review_payment_exception' | 'approve_payment_attribution' | 'correct_payment_attribution';
  version: string; requestId: string; actionHash?: string; reference?: string; amountCents?: number; conditionReference?: string;
  occurredAt?: string; referenceSha256?: string; description?: string;
  sourcePaymentId?: string; bankTrace?: string; payee?: string;
  paymentDocumentKind?: string; paymentStatementRow?: number;
  paymentIssueId?: string; paymentIssueOutcome?: PaymentIssueOutcome; paymentIssueTargetPurchaseOrderId?: string;
  changeKind?: 'delay' | 'price' | 'unavailable' | 'other';
  outcome?: 'original_terms' | 'revised_terms' | 'declined' | 'replacement' | 'shortfall';
  supplierReference?: string; supplierSha256?: string; customerReference?: string; customerSha256?: string;
  revisedTerms?: LineEdit[]; retainedDraftTerms?: Array<LineEdit & DecisionDocumentInput & { customerDecision?: CustomerDecisionDocument }>; dispositions?: DispositionInput[]; refundFollowup?: string;
  decisionDocumentLines?: Array<DecisionDocumentInput & { orderItemId: string }>;
  incidentId?: string;
  reviewResult?: IncidentReviewResult;
  relatedIncidentId?: string;
  affectedLines?: IncidentQuantity[];
  coordinationLines?: IncidentQuantity[];
  confirmsFullIncidentScope?: boolean;
  responsibility?: string;
  shortfallHandoffKey?: string;
  paymentReference?: string; paymentSha256?: string; leadTimeReference?: string; leadTimeSha256?: string;
  remainingLines?: Array<{ orderItemId: string; payableCents: number }>;
  appliedPaidCents?: number;
  documentScopes?: unknown;
  exceptionOutcome?: 'supplier_cancelled' | 'supplier_resolution_pending' | 'liability_review';
  exceptionId?: string;
  exceptionResolution?: 'supplier_cancelled' | 'payable_verified';
};

const group = (terms: PurchaseTerms) => pricingContentHash({
  supplier: terms.supplier, payee: terms.payee, currency: terms.currency, paymentTerms: terms.paymentTerms,
});
const now = () => new Date().toISOString();

function conflict(): never {
  throw new PurchaseError('采购单或依据已有变化，请刷新并核对当前版本');
}

function rowView(row: RequirementRow) {
  const source: LineSource = JSON.parse(row.source);
  const terms: PurchaseTerms = JSON.parse(row.terms);
  return { ...row, source, terms, revision: Number(row.revision), missing: missingPurchaseTerms(terms, source) };
}

type Line = ReturnType<typeof rowView>;

function contractLines(current: Line[], purchaseOrderId: string, fact: PurchaseActivity | undefined) {
  const recorded = snapshot(fact)?.lines;
  if (!Array.isArray(recorded) || !recorded.length) return current;
  return recorded.map(line => {
    const saved = current.find(row => row.orderItemId === line.orderItemId);
    return {
      ...line, purchaseOrderId, ownerId: saved?.ownerId ?? fact!.actorId,
      replacementId: saved?.replacementId ?? null, fromPurchaseOrderId: saved?.fromPurchaseOrderId ?? null, authorizationId:saved?.authorizationId ?? null,
      missing: missingPurchaseTerms(line.terms, line.source),
    };
  });
}

function supplierCommitmentReview(ledger: PurchaseActivity[]) {
  const exceptions = ledger.flatMap(row => {
    if (row.action !== 'record_late_order_exception') return [];
    const operation = purchaseOperation(row.detail);
    if (operation.category !== 'credit') return [];
    const decision = ledger.find(event => event.action === 'resolve_order_exception' && purchaseOperation(event.detail).exceptionId === row.id);
    const outcome = decision && purchaseOperation(decision.detail).resolution;
    const resolution = outcome === 'supplier_cancelled' || outcome === 'payable_verified' ? outcome : null;
    return [{ id: row.id, actorId: row.actorId, occurredAt: String(operation.occurredAt), reference: String(operation.reference),
      outcome: String(operation.exceptionOutcome), resolution,
      resolutionId: resolution ? decision?.id ?? null : null, resolutionActorId: resolution ? decision?.actorId ?? null : null }];
  });
  const state = exceptions.some(row => row.resolution === 'supplier_cancelled') ? 'supplier_cancelled'
    : exceptions.some(row => !row.resolution) ? 'pending' : exceptions.length ? 'payable_verified' : 'ordinary';
  return { exceptions, state, payable: state === 'payable_verified' ? exceptions[0] : undefined };
}

function remainingDemand(order: SourceOrder) {
  return new Map(order.orderItems.map(line => [line.id, Math.max(0, line.quantity - line.shippedQty)]));
}

function canPrepareOrder(order: SourceOrder) {
  return !order.archivedAt && (order.status === 'confirmed' || order.status === 'partially_shipped');
}

function outstandingSource(source: PurchaseSource, quantity: number): LineSource {
  return source.quantity === quantity ? source : { ...source, quantity, customerLineVersion: pricingContentHash(source) };
}

function orderCancellation(order: SourceOrder) {
  if (order.status !== 'cancelled' && order.status !== 'closed') return null;
  const entry = order.statusHistory.filter(row => row.toStatus === order.status && row.fromStatus && row.fromStatus !== row.toStatus)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  return entry ? { id: entry.id, occurredAt: entry.createdAt.toISOString(), actorId: entry.actorId, status: entry.toStatus } : null;
}

type StartReview = Awaited<ReturnType<typeof purchaseStartReview>>['review'];

function fundingVersion(review: StartReview, plan: PaymentPlan | null, historicalFormat = false) {
  return pricingContentHash({ orderTerms: review.termsVersion, acceptance: review.acceptance,
    plan: historicalFormat ? plan : paymentPlanContent(plan) });
}

function approvalMatchesFunding(approval: PurchaseActivity, review: StartReview, activities: PurchaseActivity[], plan: PaymentPlan | null = review.plan) {
  if (typeof approval.detail.fundingTermsVersion === 'string') return approval.detail.fundingTermsVersion === fundingVersion(review, plan);
  if (approval.detail.customerPlanVersion === fundingVersion(review, plan, true)) return true;
  const original = snapshot(approval)?.eligibility as { basis?: { planEvidenceId?: string | null } } | undefined;
  const reviewId = original?.basis?.planEvidenceId;
  if (reviewId === undefined) return false;
  const row = activities.find(row => row.id === reviewId && row.action === 'review_customer_terms');
  if (reviewId && !row) return false;
  const previousPlan = paymentPlanFromReview(review.orderTerms, review.termsVersion, row);
  return approval.detail.customerPlanVersion === fundingVersion(review, previousPlan, true)
    && fundingVersion(review, previousPlan) === fundingVersion(review, plan);
}

function fundingUnchangedSince(approval: PurchaseActivity, review: StartReview, activities: PurchaseActivity[], plan: PaymentPlan | null, through: number) {
  const position = activities.findIndex(row => row.id === approval.id);
  if (position < 0) return false;
  const authorized = fundingVersion(review, plan);
  return activities.slice(position + 1).every(row => row.action !== 'review_customer_terms' || Date.parse(row.createdAt) > through
    || fundingVersion(review, paymentPlanFromReview(review.orderTerms, review.termsVersion, row)) === authorized);
}

function preparedLines(rows: RequirementRow[], activities: PurchaseActivity[]) {
  const withdrawnReplacements = new Set(activities.flatMap(row => {
    if (row.action !== 'resolve_change') return [];
    const withdrawn = purchaseOperation(row.detail).withdrawnDraftLines;
    return Array.isArray(withdrawn) ? withdrawn.flatMap(line => typeof line?.replacementId === 'string' ? [line.replacementId] : []) : [];
  }));
  return rows.filter(row=>!row.replacementId || !withdrawnReplacements.has(row.replacementId))
    .map(rowView).sort((a, b) => a.source.position - b.source.position);
}

function contractPosition(orderId: string, header: { id: string }, rowsByPosition: Line[], activities: PurchaseActivity[],
  paymentIssues: Awaited<ReturnType<typeof readSupplierPaymentIssues>>, paymentCorrections: Awaited<ReturnType<typeof supplierPaymentCorrections>>) {
  const ledger = activities.filter(row => row.purchaseOrderId === header.id);
  const commitment = supplierCommitmentReview(ledger);
  const committed = ledger.find(row => row.action === 'register_order' || row.action === 'record_payment' || row.action === 'correct_payment_attribution'
    || commitment.exceptions.some(exception => exception.id === row.id));
  const normalRegistration = ledger.find(row => row.action === 'register_order');
  const registration = normalRegistration ?? ledger.find(row => row.id === commitment.payable?.id);
  const registered = snapshot(registration);
  const execution = registered?.operation?.execution;
  const lines = contractLines(rowsByPosition.filter(line => line.purchaseOrderId === header.id), header.id, committed);
  const totalCents = lines.reduce((sum, line) => sum + (line.terms.linePayableCents ?? 0), 0);
  if (!Number.isSafeInteger(totalCents)) throw new PurchaseError('采购合计超过可精确表示的金额');
  const payments = purchasePaymentRecords(ledger, header.id, paymentCorrections);
  const corrections = paymentCorrections.filter(row => row.targetPurchaseOrderId === header.id || row.operation.source.purchaseOrderId === header.id);
  const paymentExceptions = supplierPaymentExceptions(header.id, paymentIssues);
  const disputedPayments = new Set(paymentExceptions.filter(issue => issue.purchaseOrderId === header.id && !issue.postingId)
    .map(issue => issue.original.sourcePaymentId));
  const disputedPaidCents = payments.filter(row => disputedPayments.has(row.id)).reduce((sum, row) => sum + row.amountCents, 0);
  const paidCents = payments.reduce((sum, row) => sum + row.amountCents, 0);
  if (!Number.isSafeInteger(paidCents)) throw new PurchaseError('历史已付款超过可精确表示的金额');
  const contentHash = pricingContentHash(contractContent(orderId, header.id, totalCents, lines));
  const disposed = dispositionSummary(ledger);
  const remaining = lines.flatMap(line => {
    const quantity = line.source.quantity - (disposed.quantities.get(line.orderItemId) ?? 0);
    return quantity > 0 ? [{ orderItemId: line.orderItemId, quantity }] : [];
  });
  const supplierCancelled = commitment.state === 'supplier_cancelled';
  const hasGoodsPayable = commitment.state === 'ordinary' || commitment.state === 'payable_verified';
  const remainingDecision = supplierCancelled ? undefined : remainingApproval(ledger, disposed.ids, payments);
  const reviewedScope = snapshot(remainingDecision)?.operation.scope;
  const contractDueCents = !hasGoodsPayable ? null : disposed.ids.length ? (reviewedScope
    ? Math.max(0, reviewedScope.totalCents - reviewedScope.appliedPaidCents - (paidCents - snapshot(remainingDecision)!.paidCents)) : null)
    : Math.max(0, totalCents - paidCents);
  return { ledger, commitment, normalRegistration, registration, registered, execution, lines, totalCents, payments, corrections, paymentExceptions, disputedPaidCents, paidCents, contentHash, disposed, remaining, supplierCancelled, hasGoodsPayable, reviewedScope, contractDueCents };
}

export async function pendingSupplierPayments(tx: Db, orderIds: string[], activities: ReadonlyMap<string, PurchaseActivity[]>) {
  const where = { orderId: { in: orderIds } };
  const [ordinary, replacements, headers, issues, corrections] = await Promise.all([
    tx.purchaseRequirement.findMany({ where }), tx.purchaseReplacementLine.findMany({ where }),
    tx.purchaseOrder.findMany({ where, select: { id: true, orderId: true } }),
    readSupplierPaymentIssues(tx, orderIds), supplierPaymentCorrections(tx, orderIds),
  ]);
  const inputs = Map.groupBy([
    ...ordinary.map(row => ({ ...row, replacementId: null, fromPurchaseOrderId: null, authorizationId: null })),
    ...replacements.map(row => ({ ...row, replacementId: row.id })),
  ], row => row.orderId);
  const byOrder = new Map<string, number>();
  for (const [orderId, purchases] of Map.groupBy(headers, row => row.orderId)) {
    const ledger = activities.get(orderId) ?? [];
    const lines = preparedLines(inputs.get(orderId) ?? [], ledger);
    for (const header of purchases) {
      const po = contractPosition(orderId, header, lines, ledger, issues, corrections);
      if ((po.registration || po.paidCents > 0 || po.paymentExceptions.length) && !po.disputedPaidCents
        && po.contractDueCents !== null && po.contractDueCents > 0) byOrder.set(orderId, (byOrder.get(orderId) ?? 0) + 1);
    }
  }
  return byOrder;
}

export async function purchaseWorkspace(tx: Db, orderId: string) {
  const order = await loadPurchaseOrderSource(tx, orderId);
  const activities = await readPurchaseActivities(tx, orderId);
  const [paymentIssues, paymentCorrections] = await Promise.all([
    readSupplierPaymentIssues(tx, orderId), supplierPaymentCorrections(tx, orderId),
  ]);
  const { eligibility, review: startReview } = await purchaseStartReview(tx, order, activities);
  const demand = remainingDemand(order);
  const cancellation = orderCancellation(order);
  const rows = await tx.$queryRaw<RequirementRow[]>`
    SELECT orderItemId,ownerId,source,terms,revision,purchaseOrderId,NULL AS replacementId,NULL AS fromPurchaseOrderId,NULL AS authorizationId
    FROM PurchaseRequirement WHERE orderId=${orderId}
    UNION ALL
    SELECT orderItemId,ownerId,source,terms,revision,purchaseOrderId,id AS replacementId,fromPurchaseOrderId,authorizationId
    FROM PurchaseReplacementLine WHERE orderId=${orderId} ORDER BY orderItemId`;
  const paymentCasePurchases = JSON.stringify(paymentIssues.flatMap(issue => [
    issue.purchaseOrderId, ...issue.reviewHistory.flatMap(review => review.operation.target ? [review.operation.target.purchaseOrderId] : []),
  ]));
  const headers = await tx.$queryRaw<OrderRow[]>`SELECT id,status,revision,approvedHash FROM PurchaseOrder
    WHERE orderId=${orderId} AND (status <> 'superseded' OR id IN (SELECT value FROM json_each(${paymentCasePurchases})) OR EXISTS(
      SELECT 1 FROM PurchaseActivity a WHERE a.purchaseOrderId=PurchaseOrder.id
        AND (a.action IN ('register_order','record_payment','record_late_order_exception','record_payment_exception','correct_payment_attribution')
          OR json_type(a.detail,'$.snapshot.operation.withdrawnDraftLines')='array'
          OR json_array_length(a.detail,'$.draftTransfers')>0))) ORDER BY createdAt,id`;
  const rowsByPosition = preparedLines(rows, activities);
  const orders = headers.map(header => {
    const { ledger, commitment, normalRegistration, registration, registered, execution, lines, totalCents, payments, corrections, paymentExceptions,
      disputedPaidCents, paidCents, contentHash, disposed, remaining, supplierCancelled, hasGoodsPayable, reviewedScope, contractDueCents }
      = contractPosition(orderId, header, rowsByPosition, activities, paymentIssues, paymentCorrections);
    const legacy = legacyApproval(ledger);
    const legacyReview = legacy && legacyApprovalReview(ledger, legacy.id);
    const latestApproval = ledger.findLast(isPurchaseApproval);
    const fundingApproval = latestApproval?.id === legacy?.id ? legacyReview : latestApproval;
    const checkedTerms = snapshot(fundingApproval)?.operation.checkedTerms;
    const supply = lines.map(line => {
      const terms = checkedTerms?.find(checked => checked.orderItemId === line.orderItemId)?.terms ?? line.terms;
      return { source: line.source, terms: agreedDocumentTerms({ source: line.source, terms }, ledger) };
    });
    const incidentHistory = supplyIncidentHistory(ledger);
    const incidents = incidentHistory.filter(row=>row.status==='open');
    const incident = incidents.length === 1 ? incidents[0] : null;
    const openIncidentId = incident?.id ?? null;
    const needsRemainingReview = !supplierCancelled && disposed.ids.length > 0 && !reviewedScope && remaining.length > 0;
    const payableReviews = ledger.filter(row=>row.action==='approve_remaining');
    const payableReviewWindows = ledger.flatMap(row=>{
      if (!disposed.ids.includes(row.id)) return [];
      const approval = payableReviews.find(review=>snapshot(review)?.operation.scope?.dispositionIds.includes(row.id));
      return (snapshot(row)?.operation.dispositions ?? []).filter(changesOriginalPurchase)
        .map(line=>({orderItemId:line.orderItemId,changedAt:row.createdAt,reviewedAt:approval?.createdAt ?? null}));
    });
    const needsLegacyReview = Boolean(legacy && !legacyReview && header.approvedHash === contentHash);
    const canApproveRemaining = hasGoodsPayable && needsRemainingReview && !incidents.length && !needsLegacyReview && !disputedPaidCents
      && (header.status === 'on_hold' || (header.status === 'ordered' && Boolean(registration))
        || header.status === 'approved' && corrections.length > 0)
      && (Boolean(registration) || eligibility.eligible);
    const canRegisterOrder = commitment.state === 'ordinary' && !registration && !needsLegacyReview && Boolean(latestApproval)
      && (startReview.active || Boolean(cancellation)) && (header.status === 'approved' || header.status === 'on_hold');
    const revision = Number(header.revision);
    return { ...header, revision, totalCents, contentHash, lines, ledger, paidCents, contractDueCents,
      dueCents: disputedPaidCents ? null : contractDueCents, disputedPaidCents, remaining, payments, paymentCorrections: corrections,
      paymentExceptions,
      remainingScope: hasGoodsPayable ? reviewedScope ?? null : null, needsRemainingReview, payableReviewWindows, canApproveRemaining, needsLegacyReview,
      needsFundingReapproval: commitment.state === 'ordinary' && !registration && header.status === 'approved'
        && eligibility.eligible && Boolean(fundingApproval && latestApproval
        && (!approvalMatchesFunding(fundingApproval, startReview, activities)
          || !fundingUnchangedSince(latestApproval, startReview, activities, startReview.plan, Date.now()))),
      canRegisterOrder,
      canRecordCommitmentException: Boolean(latestApproval && (!registration || cancellation) && (cancellation || commitment.state === 'ordinary')),
      commitmentState: commitment.state, commitmentExceptions: commitment.exceptions,
      documentReviewLines: missingDocumentScopes(supply),
      version: pricingContentHash({ contentHash, status: header.status, revision }),
      orderedBefore: Boolean(registration),
      leadTimeApproved: ledger.some(row => row.action === 'approve_lead_time'
        && row.detail.contentHash === contentHash
        && approvalMatchesFunding(row, startReview, activities)),
      openIncidentId, incident, incidents, incidentHistory,
      orderReceipt: registration ? {
        occurredAt: registered?.operation?.occurredAt ?? null, registeredAt: registration.createdAt,
        reference: registered?.operation?.reference ?? null,
        exception: !normalRegistration,
        lines: execution?.lines.map(line => ({ orderItemId: line.orderItemId, name: line.source.name, unit: line.source.unit,
          quantity: line.quantity, payableCents: line.payableCents })) ?? registered?.lines?.map(line => ({
          orderItemId: line.orderItemId, name: line.source.name, unit: line.source.unit, quantity: line.source.quantity,
          payableCents: line.terms.linePayableCents,
        })) ?? [],
      } : null,
    };
  });
  const lines = rowsByPosition.filter(line => !line.replacementId)
    .map(line => ({ ...line, availableQuantity: demand.get(line.orderItemId) ?? 0 }));
  const canPrepare = eligibility.eligible && canPrepareOrder(order)
    && [...demand].some(([id, quantity]) => quantity > 0 && !rowsByPosition.some(line => line.orderItemId === id));
  const fulfillment = await purchaseFulfillmentReview(tx, order, activities, orders);
  const customerRemaining = [...demand].map(([orderItemId,quantity]) => ({orderItemId,quantity}));
  const ordersWithSources = orders.map(po => {
    const sources: IncidentCandidate[] = fulfillment.incidentSources.filter(row=>row.purchaseOrderId===po.id);
    for (const line of po.remaining) {
      const ordered = po.orderReceipt ? po.orderReceipt.lines.find(row=>row.orderItemId===line.orderItemId)?.quantity ?? 0 : line.quantity;
      const sent = fulfillment.supplierDispatched.filter(row=>row.purchaseOrderId===po.id && row.orderItemId===line.orderItemId)
        .reduce((sum,row)=>sum+row.quantity,0);
      const quantity = Math.min(ordered,line.quantity)-sent;
      if (quantity > 0) sources.push({...line,quantity,source:{kind:'unshipped'},reference:po.orderReceipt?.reference ?? ''});
    }
    return {...po,incidentSources:sources};
  });
  const continuation = await purchaseContinuationStatus(tx, orderId);
  return { orderId, orderStatus: order.status, cancellation, canPrepare, eligibility, startReview, lines, orders:ordersWithSources, activities, fulfillment, customerRemaining, continuation };
}

export async function previewPurchaseShipment(tx: Db, input: ShipmentAttributionInput, actor: PurchaseActor) {
  const view = await purchaseWorkspace(tx, input.orderId);
  return previewShipmentAttribution(input.orderId, view.fulfillment, input, actor);
}

export async function applyPurchaseShipment(tx: Db, input: ShipmentAttributionInput, actor: PurchaseActor, authorization?: PurchaseAuthorization) {
  const requestKey = pricingContentHash({ orderId: input.orderId, requestId: input.requestId, purpose: 'purchase_shipment_attribution' });
  const intent = pricingContentHash({ actorId: actor.id, input: { ...input, actionHash: undefined } });
  const prior = await findPurchaseActivityByRequest(tx, requestKey);
  if (prior) {
    if (!input.actionHash || prior.actionHash !== input.actionHash || prior.intent !== intent) conflict();
    return purchaseWorkspace(tx, input.orderId);
  }
  const { snapshot, actionHash } = await previewPurchaseShipment(tx, input, actor);
  if (input.actionHash !== actionHash) conflict();
  await addPurchaseActivity(tx, { orderId: input.orderId, orderItemId: snapshot.operation.target.orderItemId, actor,
    action: 'attribute_purchase_shipment', requestKey, referenceKey: snapshot.referenceKey, detail: { intent, actionHash, authorization, snapshot } });
  return purchaseWorkspace(tx, input.orderId);
}

type PurchaseStart = Awaited<ReturnType<typeof purchaseStartReview>>;

async function eligiblePurchaseLineSources(tx: Db, order: SourceOrder, eligible: boolean) {
  if (!eligible || !canPrepareOrder(order)) return [];
  const demand = remainingDemand(order);
  return (await loadPurchaseLines(tx, order)).flatMap(original => {
    const quantity = demand.get(original.orderItemId) ?? 0;
    return quantity ? [outstandingSource(original, quantity)] : [];
  });
}

export async function previewPurchaseDraftRequirements(tx: Db, view: Workspace) {
  if (!view.canPrepare) return [];
  const order = await loadPurchaseOrderSource(tx, view.orderId);
  const prepared = new Set(view.lines.map(line => line.orderItemId));
  return (await eligiblePurchaseLineSources(tx, order, view.eligibility.eligible))
    .filter(source => !prepared.has(source.orderItemId))
    .map(source => ({
      orderItemId: source.orderItemId, quantity: source.quantity,
      missingTerms: missingPurchaseTerms(initialPurchaseTerms(source), source),
    }));
}

async function prepareEligibleLines(tx: Db, order: SourceOrder, start: PurchaseStart, actor: PurchaseActor,
  ownerId: string, taskId?: string) {
  for (const source of await eligiblePurchaseLineSources(tx, order, start.eligibility.eligible)) {
    const stamp = now();
    const count = await tx.$executeRaw`INSERT INTO PurchaseRequirement
      (orderItemId,orderId,ownerId,source,terms,revision,createdAt,updatedAt)
      VALUES (${source.orderItemId},${order.id},${ownerId},${JSON.stringify(source)},${JSON.stringify(initialPurchaseTerms(source))},1,${stamp},${stamp})
      ON CONFLICT(orderItemId) DO NOTHING`;
    if (count === 1) await addPurchaseActivity(tx, { orderId: order.id, orderItemId: source.orderItemId, actor, action: 'prepare',
      detail: { eligibility: start.eligibility, source, ...(taskId ? { continuationTaskId: taskId, ownerId } : {}) } });
  }
}

export async function prepareOrderPurchases(tx: Db, orderId: string, actor: PurchaseActor, retryFailed = false) {
  const order = await loadPurchaseOrderSource(tx, orderId);
  const start = await purchaseStartReview(tx, order, await readPurchaseActivities(tx, orderId));
  if (canPrepareOrder(order)) {
    await requestPurchaseContinuation(tx, orderId, start.review.version, retryFailed);
    await prepareEligibleLines(tx, order, start, actor, actor.id);
  }
  return purchaseWorkspace(tx, orderId);
}

export async function continuePurchasePreparation(tx: Db, orderId: string, taskId: string) {
  const order = await loadPurchaseOrderSource(tx, orderId);
  const activities = await readPurchaseActivities(tx, orderId);
  const start = await purchaseStartReview(tx, order, activities);
  const acceptance = start.review.acceptance;
  // A reviewed archive names the historical accepting party separately from the responsible platform reviewer.
  const ownerId = acceptance && (order.statusHistory.find(row => row.id === acceptance.id)?.actorId
    ?? activities.find(row => row.id === acceptance.id && row.action === 'verify_acceptance')?.actorId) || null;
  const hasDemand = canPrepareOrder(order) && order.orderItems.some(line => line.quantity > line.shippedQty);
  const reason = hasDemand ? start.eligibility.reason ?? (!ownerId ? '请核对原接单经办人' : null) : null;
  if (hasDemand && !reason && ownerId) {
    await prepareEligibleLines(tx, order, start, { id: 'system:purchase-preparation', email: '' }, ownerId, taskId);
  }
  const requirements = await tx.purchaseRequirement.findMany({ where: { orderId }, select: { orderItemId: true }, orderBy: { orderItemId: 'asc' } });
  return { orderId, version: start.review.version, acceptanceId: acceptance?.id ?? null, ownerId, reason,
    outcome: reason ? 'waiting' : hasDemand ? 'prepared' : 'no_open_demand',
    orderItemIds: requirements.map(row => row.orderItemId) };
}

async function touchDraft(tx: Db, orderId: string, id: string) {
  await tx.$executeRaw`UPDATE PurchaseOrder SET revision=revision+1,updatedAt=${now()},
    status=CASE WHEN EXISTS(SELECT 1 FROM PurchaseRequirement WHERE purchaseOrderId=${id}) THEN 'draft' ELSE 'superseded' END
    WHERE id=${id} AND orderId=${orderId} AND status='draft'`;
}

async function createDraft(tx: Db, orderId: string, groupKey: string) {
  const existing = await tx.$queryRaw<{ id: string; committed: number }[]>`
    SELECT p.id,EXISTS(SELECT 1 FROM PurchaseActivity a WHERE a.purchaseOrderId=p.id
      AND a.action IN ('register_order','record_payment','correct_payment_attribution')) AS committed FROM PurchaseOrder p
    WHERE p.orderId=${orderId} AND p.groupKey=${groupKey} AND p.status='draft'`;
  if (existing[0]) return existing[0];
  const stamp = now();
  for (let attempt = 0; attempt < DOCUMENT_NUMBER_ALLOCATION_ATTEMPTS; attempt += 1) {
    const orderRows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM PurchaseOrder WHERE orderId=${orderId}`;
    const seq = nextOrderScopedSequence(orderRows.map((item) => item.id), 'PO');
    const poId = formatChildDocumentId('PO', orderId, seq);
    await tx.$executeRaw`INSERT INTO PurchaseOrder (id,orderId,groupKey,status,revision,createdAt,updatedAt)
      VALUES (${poId},${orderId},${groupKey},'draft',1,${stamp},${stamp}) ON CONFLICT DO NOTHING`;
    const [row] = await tx.$queryRaw<{ id: string; committed: number }[]>`
      SELECT p.id,EXISTS(SELECT 1 FROM PurchaseActivity a WHERE a.purchaseOrderId=p.id
        AND a.action IN ('register_order','record_payment','correct_payment_attribution')) AS committed FROM PurchaseOrder p
      WHERE p.orderId=${orderId} AND p.groupKey=${groupKey} AND p.status='draft'`;
    if (row) return row;
  }
  conflict();
}

async function findOpenDraft(tx: Db, orderId: string, terms: PurchaseTerms) {
  const key = group(terms);
  const first = await createDraft(tx, orderId, key);
  if (!first.committed) return first.id;
  const next = await createDraft(tx, orderId, pricingContentHash({ key, separateFrom: first.id }));
  if (next.committed) conflict();
  return next.id;
}

type SavePurchaseLineInput = { orderId: string; orderItemId: string; revision: number; terms: PurchaseTerms } & (
  | { checkedEvidence?: boolean; machineDraft?: never }
  | { checkedEvidence?: never; machineDraft: { clientId: string; supplierQuoteHash: string; quantity: number } }
);

export async function savePurchaseLine(tx: Db, input: SavePurchaseLineInput, actor: PurchaseActor) {
  const view = await purchaseWorkspace(tx, input.orderId);
  if (!view.eligibility.eligible) throw new PurchaseError(view.eligibility.reason ?? '请核实采购启动条件');
  const line = view.lines.find(row => row.orderItemId === input.orderItemId);
  const current = view.orders.find(order => order.id === line?.purchaseOrderId);
  if (!line || line.revision !== input.revision || (current && (current.status !== 'draft' || current.orderedBefore || current.paidCents > 0))) conflict();
  const original = await loadPurchaseOrderSource(tx, input.orderId);
  const fresh = (await loadPurchaseLines(tx, original)).find(row => row.orderItemId === line.orderItemId);
  const quantity = remainingDemand(original).get(line.orderItemId);
  if (!fresh || !quantity) conflict();
  const source = outstandingSource(fresh, quantity);
  const supplied = normalizePurchaseTerms(input.terms);
  const machineDraft = input.machineDraft;
  if (machineDraft && ((line.purchaseOrderId && (!current || current.status !== 'draft' || current.orderedBefore || current.paidCents > 0))
    || !source.written || machineDraft.quantity !== source.quantity
    || source.written.replyHash !== machineDraft.supplierQuoteHash || supplied.sourceSha256 !== source.written.replyHash
    || supplied.sourceReference !== source.written.reference || source.written.taxBasis !== 'included'
    || supplied.unitPriceCents !== source.written.unitPriceCents || supplied.linePayableCents !== source.written.unitPriceCents * source.quantity
    || missingWrittenTerms(supplied, source).length)) {
    throw new PurchaseError('机器采购草稿须使用覆盖本行数量的已核验供货书证');
  }
  requireNewDocumentsForChangedTerms(line.terms, supplied, line.source.quantity !== source.quantity);
  for (const row of view.activities) {
    if (row.action !== 'save_line' || row.orderItemId !== line.orderItemId) continue;
    const previous = row.detail.terms as PurchaseTerms | undefined;
    if (previous?.verification) requireNewDocumentsForChangedTerms(previous, supplied, true);
  }
  const same = pricingContentHash({ terms: supplied, source }) === pricingContentHash({ terms: normalizePurchaseTerms(line.terms), source: line.source });
  if (same && !machineDraft && (!input.checkedEvidence || !line.missing.length)) return view;
  const terms = machineDraft ? supplied : attestPurchaseTerms(supplied, source, actor, input.checkedEvidence === true);
  const missing = missingPurchaseTerms(terms, source);
  const canAttach = !missing.length || Boolean(machineDraft);
  if (canAttach) await assertSupplierDocumentScopes(tx, [{ source, terms }]);
  const target = canAttach ? (
    line.purchaseOrderId && current && current.status === 'draft' && !current.orderedBefore && current.paidCents === 0 && group(supplied) === group(line.terms)
      ? line.purchaseOrderId
      : await findOpenDraft(tx, input.orderId, terms)
  ) : null;
  const changed = await tx.$executeRaw`UPDATE PurchaseRequirement SET source=${JSON.stringify(source)},terms=${JSON.stringify(terms)},
    purchaseOrderId=${target},ownerId=${actor.id},revision=revision+1,updatedAt=${now()}
    WHERE orderItemId=${line.orderItemId} AND orderId=${input.orderId} AND revision=${line.revision}`;
  if (changed !== 1) conflict();
  for (const id of new Set([line.purchaseOrderId, target])) if (id) await touchDraft(tx, input.orderId, id);
  await addPurchaseActivity(tx, { orderId: input.orderId, purchaseOrderId: target, orderItemId: line.orderItemId, actor, action: 'save_line',
    detail: { previous: line.terms, terms, fromPurchase: line.purchaseOrderId, missing,
      ...(machineDraft && { machineDraft: { ...machineDraft, humanReview: 'pending' } }) } });
  return purchaseWorkspace(tx, input.orderId);
}

type Workspace = Awaited<ReturnType<typeof purchaseWorkspace>>;
type PO = Workspace['orders'][number];

type Disposition = {
  orderItemId: string; quantity: number; outcome: 'cancel' | 'replace' | 'resend';
  replacement: { terms: PurchaseTerms; source: LineSource } | null;
  shortfallId?: string; shortfallDecision?: ShortfallDecision;
  revisesResendApprovalId?: string;
  priorResend?: { authorized: number; dispatched: number; redirected: number; available: number };
  supplierDocumentRow?: number;
  customerDocumentRow?: number;
  contractSource?: ContractDispatchSource;
};

function draftEdits(po: PO, values: LineEdit[] | undefined) {
  if (!Array.isArray(values) || !values.length || new Set(values.map(edit=>edit?.orderItemId)).size!==values.length
    || values.some(edit=>!po.lines.some(line=>line.orderItemId===edit?.orderItemId))) conflict();
  return values.map(edit=>({orderItemId:edit.orderItemId,terms:normalizePurchaseTerms(edit.terms)}));
}

function draftQuote(line: Line, quantity: number, terms: PurchaseTerms) {
  const source = {...line.source,quantity};
  requireNewDocumentsForChangedTerms(line.terms,terms,quantity!==line.source.quantity);
  if (missingWrittenTerms(terms,source).length) throw new PurchaseError('请按实际份额填写有效的逐份报价、收款及付款书证');
  return {source,terms};
}

function splitDraftAllocations(po: PO, affected: IncidentQuantity[], edits: LineEdit[] | undefined, input: PurchaseActionInput) {
  const partial = affected.filter(row=>row.quantity<po.lines.find(line=>line.orderItemId===row.orderItemId)!.source.quantity);
  const retained = input.retainedDraftTerms;
  if (retained !== undefined && (!Array.isArray(retained) || retained.length!==partial.length || new Set(retained.map(row=>row?.orderItemId)).size!==retained.length
    || retained.some(row=>!partial.some(line=>line.orderItemId===row?.orderItemId)))) {
    throw new PurchaseError('请逐行填写实际留存份额的报价');
  }
  if (!partial.length) return undefined;
  if (retained?.length!==partial.length) throw new PurchaseError('只调整部分数量时，须填写留存份额的独立书面报价和金额');
  return partial.map(row=>{
    const prior = po.lines.find(line=>line.orderItemId===row.orderItemId)!;
    if (!prior.replacementId || !prior.authorizationId || !prior.fromPurchaseOrderId) {
      throw new PurchaseError('拆分份额须对应尚未承诺、带原授权的替代采购行');
    }
    const retainedEntry = retained.find(line=>line.orderItemId===row.orderItemId)!;
    const keep = normalizePurchaseTerms(retainedEntry.terms);
    const customerDecision = retainedEntry.customerDecision===undefined ? undefined : {
      reference:requiredText(retainedEntry.customerDecision?.reference,'客户同意留存份额的书证出处'),
      sha256:documentSha256(retainedEntry.customerDecision?.sha256,'客户同意留存份额的书证摘要'),
    };
    if (group(keep)!==group(prior.terms)) throw new PurchaseError('留存份额应使用原供货及付款组的书面新报价');
    const change = edits?.find(line=>line.orderItemId===row.orderItemId);
    return {orderItemId:row.orderItemId,replacementId:prior.replacementId,authorizationId:prior.authorizationId,
      fromPurchaseOrderId:prior.fromPurchaseOrderId,revision:prior.revision,originalQuantity:prior.source.quantity,
      originalQuotedCents:prior.terms.linePayableCents,quantity:row.quantity,
      retained:draftQuote(prior,prior.source.quantity-row.quantity,keep),customerDecision,
      moved:change ? draftQuote(prior,row.quantity,change.terms) : undefined};
  });
}

function ensureDraftSharesAreSeparate(
  po: PO, incidentId: string, actual: IncidentQuantity[], removed: IncidentQuantity[], ownOutstanding: IncidentQuantity[],
) {
  if (!removed.length) return;
  const other = po.incidents.filter(row=>row.id!==incidentId);
  const message = '所选草稿份额另有待核事项，请先确认实际影响范围和留存数量';
  if (other.some(row=>!row.outstanding)) throw new PurchaseError(message);
  for (const movement of incidentLineTotals(removed)) {
    const lineId = movement.orderItemId;
    const stillDisputed = other.flatMap(row=>row.outstanding ?? []).filter(row=>row.orderItemId===lineId);
    if (stillDisputed.length && (stillDisputed.some(row=>row.source?.kind!=='unshipped')
      || actual.some(row=>row.orderItemId===lineId && row.source?.kind!=='unshipped'))) throw new PurchaseError(message);
    const reserved = [...stillDisputed,...ownOutstanding.filter(row=>row.orderItemId===lineId)].reduce((total,row)=>total+row.quantity,0);
    const available = po.remaining.find(row=>row.orderItemId===lineId)?.quantity ?? 0;
    if (movement.quantity+reserved>available) throw new PurchaseError(message);
  }
}

function supplyFacts(view: Workspace, purchaseOrderId: string, quantities: IncidentQuantity[]) {
  const sum = (rows: Array<{ purchaseOrderId: string; orderItemId: string; quantity: number }>, orderItemId: string) =>
    rows.filter(row => row.purchaseOrderId === purchaseOrderId && row.orderItemId === orderItemId).reduce((total,row) => total+row.quantity,0);
  return quantities.map(({orderItemId}) => {
    const received = sum(view.fulfillment.customerReceived,orderItemId);
    return { orderItemId,customerReceived:received,customerTransit:Math.max(0,sum(view.fulfillment.delivered,orderItemId)-received),
      supplierReceived:sum(view.fulfillment.supplierReceived,orderItemId),
      warehouseReceived:sum(view.fulfillment.warehouseReceived,orderItemId),
      warehouseTransit:sum(view.fulfillment.warehouseTransit,orderItemId),
      customerUnshipped: view.customerRemaining.find(row => row.orderItemId === orderItemId)?.quantity ?? 0,
      shortfalls: view.fulfillment.shortfalls.filter(row => row.purchaseOrderId === purchaseOrderId && row.orderItemId === orderItemId)
        .map(({resolutionId,reference,quantity}) => ({resolutionId,reference,quantity})),
    };
  });
}

function verifiedLotLocations(po: PO, before: IncidentQuantity[], after: IncidentQuantity[]): IncidentLocation[] {
  return before.flatMap(row=>{
    if (row.source?.kind!=='parcel') return [];
    const origin=row.source.id;
    const lots=after.flatMap(item=>{
      const key=incidentQuantityKey(item);
      if (item.orderItemId!==row.orderItemId || item.source?.kind!=='receipt'
        || !po.incidentSources.some(candidate=>incidentQuantityKey(candidate)===key && candidate.parcelLineId===origin)) return [];
      const quantity=item.quantity-(before.find(part=>incidentQuantityKey(part)===key)?.quantity ?? 0);
      return quantity>0 ? [{...item,quantity}] : [];
    });
    if (!lots.length) return [];
    const assigned=lots.reduce((total,item)=>total+item.quantity,0);
    const stillUnidentified=after.find(item=>incidentQuantityKey(item)===incidentQuantityKey(row))?.quantity ?? 0;
    if (assigned+stillUnidentified!==row.quantity) throw new PurchaseError('实收批次归属与原包裹行待核数量不一致');
    return lots.map(to=>({from:{...row,quantity:to.quantity},to}));
  });
}

function selectedSupplyIncident(po: PO, incidentId: string | undefined): SupplyIncident {
  const match = incidentId === undefined ? po.incident : po.incidents.find(row=>row.id===incidentId);
  if (!match || po.status !== 'on_hold') throw new PurchaseError('请选择本单仍待办理的具体供货事项，或刷新后再核对');
  return match;
}

function readIncidentScope(
  view: Workspace, po: PO, input: IncidentQuantity[], kind: string, exceptId?: string, requireSource = false, historical = false,
) {
  const supplierDelay = kind === 'delay' || kind === 'unavailable';
  if (requireSource || (Array.isArray(input) && input.some(row=>row?.source !== undefined))) {
    const candidates = availableIncidentSources(po.incidentSources,po.incidents,exceptId)
      .filter(row=>requireSource || !supplierDelay || row.source.kind !== 'receipt');
    return incidentQuantities(input,candidates,'实际受影响的货物来源与数量');
  }
  const facts = supplyFacts(view,po.id,po.remaining);
  const available = po.remaining.map((row,index)=>({...row,
    quantity: Math.max(0,row.quantity-(supplierDelay && !historical ? facts[index].supplierReceived : 0))}));
  return incidentQuantities(input,available,'本次供货事项影响数量');
}

function dispositionIncidentPart(line: Disposition): IncidentQuantity {
  const {orderItemId,quantity} = line;
  const source = line.revisesResendApprovalId ? {kind:'resend' as const,id:line.revisesResendApprovalId}
    : line.shortfallId ? {kind:'shortfall' as const,id:line.shortfallId} : {kind:'unshipped' as const};
  return {orderItemId,quantity,source};
}

function regroupDraftLines(po: PO, edits: LineEdit[]) {
  const originalGroup = group(po.lines[0].terms);
  const resultingGroups = po.lines.map(line=>group(edits.find(edit=>edit.orderItemId===line.orderItemId)?.terms ?? line.terms));
  const oneGroup = new Set(resultingGroups).size === 1;
  const retainedGroup = oneGroup ? resultingGroups[0] : originalGroup;
  const moves = po.lines.flatMap((line,index)=>resultingGroups[index]===retainedGroup ? [] : [{
    orderItemId:line.orderItemId, groupKey:resultingGroups[index],
  }]);
  return {retainedGroup,moves};
}

function attributedQuantity(view: Workspace, purchaseOrderId: string, orderItemId: string) {
  return view.fulfillment.delivered.reduce((sum, row) => sum + (row.purchaseOrderId === purchaseOrderId && row.orderItemId === orderItemId ? row.quantity : 0), 0);
}

function supplierDispatchQuantity(view: Workspace, purchaseOrderId: string, orderItemId: string) {
  return view.fulfillment.supplierDispatched.reduce((sum, row) =>
    sum + (row.purchaseOrderId === purchaseOrderId && row.orderItemId === orderItemId ? row.quantity : 0), 0);
}

function pendingReplacementQuantity(view: Workspace, purchase: PO, orderItemId: string) {
  if (purchase.status === 'superseded' || purchase.commitmentState === 'supplier_cancelled'
    || !purchase.lines.some(line => line.orderItemId === orderItemId && line.fromPurchaseOrderId)) return 0;
  const quantity = purchase.remaining.find(line => line.orderItemId === orderItemId)?.quantity ?? 0;
  const separate = view.fulfillment.shortfalls.filter(row => row.purchaseOrderId === purchase.id && row.orderItemId === orderItemId)
    .reduce((sum, row) => sum + row.independentlyReplaced, 0);
  return Math.max(0, quantity - attributedQuantity(view, purchase.id, orderItemId) - separate);
}

function activeReplacementQuantity(view: Workspace, orderItemId: string) {
  return view.orders.reduce((sum, purchase) => sum + pendingReplacementQuantity(view, purchase, orderItemId), 0);
}

function committedDispositions(
  view: Workspace, po: PO, input: PurchaseActionInput, customerLines: PurchaseSource[], remainingQuantities: ReadonlyMap<string, number>,
): Disposition[] {
  const entries = input.dispositions;
  if (!Array.isArray(entries) || !entries.length || entries.some(entry => !entry || typeof entry.orderItemId !== 'string')) {
    throw new PurchaseError('须逐行填写替代或取消数量', 400);
  }
  const grouped = new Map<string, typeof entries>();
  for (const entry of entries) grouped.set(entry.orderItemId,[...(grouped.get(entry.orderItemId)??[]),entry]);
  for (const rows of grouped.values()) {
    if (rows.length>1 && (rows.some(row=>row.shortfallDecision!=='free_resend'||!row.shortfallId)
      || new Set(rows.map(row=>row.shortfallId)).size!==rows.length)) throw new PurchaseError('同一商品的免费补件须对应各自已核实的短失，其他改约仍须逐行办理');
  }
  const prior = dispositionSummary(po.ledger).quantities;
  const dispositions = entries.map((entry): Disposition => {
    const { orderItemId, quantity, outcome, replacement, forwardingLossId } = entry;
    const revisesResendApprovalId = entry.revisesResendApprovalId === undefined ? undefined
      : requiredText(entry.revisesResendApprovalId, '原免费重发批准');
    const documentRows = { supplierDocumentRow: decisionDocumentRow(entry.supplierDocumentRow),
      customerDocumentRow: decisionDocumentRow(entry.customerDocumentRow) };
    let revisedApproval: Pick<Disposition,'revisesResendApprovalId' | 'priorResend'> = {};
    let contractSource: ContractDispatchSource | undefined;
    const shortfallId = entry.shortfallId ?? forwardingLossId;
    const shortfallDecision = entry.shortfallDecision ?? (forwardingLossId ? 'new_purchase' : undefined);
    const line = po.lines.find(row => row.orderItemId === orderItemId);
    const original = customerLines.find(row => row.orderItemId === orderItemId);
    if (!line || !original || !positiveCents(quantity)) throw new PurchaseError('须核对本单采购行和实际处理数量');
    if (input.outcome === 'shortfall' || shortfallId || shortfallDecision || revisesResendApprovalId) {
      if (!po.orderedBefore || po.commitmentState === 'supplier_cancelled'
        || (input.outcome !== 'shortfall' && !(forwardingLossId && shortfallDecision === 'new_purchase'))
        || !shortfallId || !shortfallDecision || !['free_resend','change_contract','new_purchase'].includes(shortfallDecision)) {
        throw new PurchaseError('请逐行选择已核实短失及双方书面处理决定');
      }
      const loss = view.fulfillment.shortfalls.find(row => row.resolutionId === shortfallId && row.purchaseOrderId === po.id && row.orderItemId === orderItemId);
      if (!loss || (forwardingLossId && loss.route !== 'libereal_to_customer')) {
        throw new PurchaseError('短失处理须对应本行尚未使用的实际物流书证数量');
      }
      if (revisesResendApprovalId) {
        const resend = view.fulfillment.freeResends.find(row => row.approvalId === revisesResendApprovalId && row.purchaseOrderId === po.id
          && row.orderItemId === orderItemId && row.shortfallId === shortfallId);
        if (!resend || quantity > resend.available || shortfallDecision === 'free_resend') {
          throw new PurchaseError('改办数量须对应本行原免费重发批准中尚未发货或改办的部分');
        }
        revisedApproval = { revisesResendApprovalId,
          priorResend: { authorized: resend.quantity, dispatched: resend.dispatched, redirected: resend.redirected, available: resend.available } };
      } else if (quantity > loss.available) {
        throw new PurchaseError('短失处理须对应本行尚未使用的实际物流书证数量');
      }
      if (shortfallDecision === 'free_resend') return { orderItemId, quantity, outcome: 'resend', replacement: null, shortfallId, shortfallDecision, ...documentRows };
      if (shortfallDecision === 'change_contract') {
        if (!loss.contractSource || quantity + (prior.get(orderItemId) ?? 0) > line.source.quantity) {
          throw new PurchaseError('原合同变动须对应其中尚可核准的商品份额');
        }
        contractSource = loss.contractSource;
      }
      if (shortfallDecision === 'new_purchase' && outcome !== 'replace') throw new PurchaseError('保留原应付时须独立填报另购商品和条款');
    } else if (quantity + (prior.get(orderItemId) ?? 0) + supplierDispatchQuantity(view, po.id, orderItemId) > line.source.quantity) {
      throw new PurchaseError('替代或取消的累计数量不得超过原采购行尚未发出的数量，有短失或退回须先据实核对');
    }
    const archivedOrigin = { ...documentRows, ...revisedApproval, ...(contractSource ? { contractSource } : {}) };
    if (outcome === 'cancel') return { orderItemId, quantity, outcome, replacement: null, shortfallId, shortfallDecision, ...archivedOrigin };
    const active = activeReplacementQuantity(view, orderItemId);
    const retained = active - Math.min(quantity, pendingReplacementQuantity(view, po, orderItemId));
    if (retained + quantity > (remainingQuantities.get(orderItemId) ?? 0)) {
      throw new PurchaseError('累计有效替代采购不得超过客户订单行未发货数量');
    }
    if (outcome !== 'replace' || !replacement || (input.outcome !== 'replacement' && input.outcome !== 'shortfall')) {
      throw new PurchaseError('请核对每行的替代或取消结果', 400);
    }
    const source: LineSource = {
      ...original, productId: null, variantId: null, written: null, quantity, customerLineVersion: pricingContentHash(original),
      name: requiredText(replacement.name, '替代商品名称'), brand: requiredText(replacement.brand, '替代商品品牌'),
      catalogNumber: requiredText(replacement.catalogNumber, '替代商品货号'), spec: requiredText(replacement.spec, '替代商品规格'),
      unit: requiredText(replacement.unit, '替代商品计量单位'),
    };
    const terms = normalizePurchaseTerms(replacement.terms);
    requireNewDocumentsForChangedTerms(line.terms, terms, line.source.quantity !== quantity);
    if (missingWrittenTerms(terms, source).length) throw new PurchaseError('替代行须具备当前有效的供货、收款和付款书证');
    return { orderItemId, quantity, outcome, replacement: { terms, source }, shortfallId, shortfallDecision, ...archivedOrigin };
  });
  if (input.outcome === 'replacement' && !dispositions.some(line => line.outcome === 'replace')) {
    throw new PurchaseError('请填写至少一条待独立批准的替代采购行', 400);
  }
  return dispositions;
}

function checkedApproval(view: Workspace, po: PO, approval: PurchaseActivity | undefined, plan = view.startReview.plan, through = Date.now()) {
  if (!approval || po.approvedHash !== po.contentHash) conflict();
  const continuous = fundingUnchangedSince(approval, view.startReview, view.activities, plan, through);
  if (continuous && approval.detail.contentHash === po.contentHash && approvalMatchesFunding(approval, view.startReview, view.activities, plan)) {
    return { approval, archived: undefined };
  }
  const legacy = legacyApproval(po.ledger);
  const archived = legacy?.id === approval.id ? legacyApprovalReview(po.ledger, approval.id) : undefined;
  if (continuous && archived && archived.detail.contentHash === po.contentHash && approvalMatchesFunding(archived, view.startReview, view.activities, plan)) return { approval, archived };
  if (legacy?.id === approval.id && !archived) throw new PurchaseError('旧采购批准须先具名核对原授权、供货及付款书证');
  throw new PurchaseError('业务条件与该版采购批准不一致，请重新核对并批准');
}

function assertApprovedTerms(po: PO, approval: ReturnType<typeof checkedApproval>, at: number) {
  const approvedScope = snapshot(approval.approval)?.operation.scope;
  const lines = approvedScope ? po.lines.filter(line => approvedScope.lines.some(item => item.orderItemId === line.orderItemId)) : po.lines;
  const previous = snapshot(approval.archived)?.operation.checkedTerms;
  const current = previous ?? snapshot(approval.approval)?.operation.checkedTerms;
  if (!lines.length || lines.some(line => {
    if (!current) return missingPurchaseTerms(line.terms, line.source, at).length > 0;
    const term = current.find(entry => entry.orderItemId === line.orderItemId)?.terms;
    return !term || missingWrittenTerms(term, line.source, at).length > 0;
  })) throw new PurchaseError('实际订购或预付款须对应有效期间内、已经核对的供货书证与批准');
  return {
    approvalId: approval.approval.id, approvedAt: approval.approval.createdAt, archiveReviewId: approval.archived?.id ?? null,
    totalCents: approvedScope?.totalCents ?? po.totalCents,
    lines: lines.map(line => {
      const scoped = approvedScope?.lines.find(item => item.orderItemId === line.orderItemId);
      return { orderItemId: line.orderItemId, source: line.source, terms: current?.find(row => row.orderItemId === line.orderItemId)?.terms ?? line.terms,
        quantity: scoped?.quantity ?? line.source.quantity, payableCents: scoped?.payableCents ?? line.terms.linePayableCents! };
    }),
  };
}

function reviewLegacyApproval(view: Workspace, po: PO, input: PurchaseActionInput) {
  const approval = legacyApproval(po.ledger);
  if (!approval || !po.needsLegacyReview || !view.startReview.acceptance
    || (!view.startReview.active && !view.cancellation)) conflict();
  const evidence = legacyArchiveEvidence(view.orderId, po.id, po.contentHash, approval, po.ledger);
  const at = Date.parse(approval.createdAt);
  if (view.cancellation && Date.parse(view.cancellation.occurredAt) <= at) conflict();
  const originalBasis = evidence.approval.recorded.eligibility as { eligible?: boolean; basis?: { acceptanceId?: string } } | undefined;
  if (originalBasis?.eligible !== true || originalBasis.basis?.acceptanceId !== view.startReview.acceptance.id) {
    throw new PurchaseError('旧批准与已经核实的原客户订单接单依据不一致');
  }
  const edits = input.revisedTerms;
  if (!Array.isArray(edits) || edits.length !== po.lines.length || new Set(edits.map(edit => edit?.orderItemId)).size !== edits.length) conflict();
  const checkedTerms = po.lines.map(line => {
    const raw = edits.find(edit => edit?.orderItemId === line.orderItemId)?.terms;
    const terms = normalizePurchaseTerms(raw);
    const approved = normalizePurchaseTerms(line.terms);
    if ((Object.keys(approved) as Array<keyof PurchaseTerms>).some(key => approved[key] !== terms[key])) {
      throw new PurchaseError('历史复核只补核书证，不改变原授权的供货、结算及金额条款');
    }
    if (missingWrittenTerms(terms, line.source, at).length) throw new PurchaseError('须补齐原批准时有效的供货和结算书证');
    return { orderItemId: line.orderItemId, terms };
  });
  const extendedLeadTime = checkedTerms.some(line => line.terms.leadTimeAssessment === 'exception_required');
  const fundingPlan = paymentPlanAt(view.startReview.orderTerms, view.activities, view.startReview.termsVersion, at);
  return { action: 'review_legacy_approval' as const, legacyApprovalId: approval.id, evidence, checkedTerms, fundingPlan,
    reference: requiredText(input.reference, '原采购授权的档案出处'), referenceSha256: documentSha256(input.referenceSha256, '原采购授权书证摘要'),
    ...(po.paidCents > 0 ? { paymentReference: requiredText(input.paymentReference, '已付款凭证的档案出处'),
      paymentSha256: documentSha256(input.paymentSha256, '已付款凭证摘要') } : {}),
    ...(extendedLeadTime ? { leadTimeReference: requiredText(input.leadTimeReference, '原超长交期的独立批准依据'),
      leadTimeSha256: documentSha256(input.leadTimeSha256, '原超长交期批准书证摘要') } : {}),
    description: requiredText(input.description, '核对原授权、付款及本次接续结果') };
}

function approveRemaining(po: PO, input: PurchaseActionInput) {
  if (!po.canApproveRemaining) conflict();
  const legacy = legacyApproval(po.ledger);
  const archived = legacy && legacyApprovalReview(po.ledger, legacy.id);
  const checkedTerms = snapshot(archived)?.operation.checkedTerms;
  const amounts = input.remainingLines;
  if (!Array.isArray(amounts) || amounts.length !== po.remaining.length || new Set(amounts.map(line => line?.orderItemId)).size !== amounts.length) {
    throw new PurchaseError('须按原单逐行核准所有尚未取消或替代的商品及应付金额', 400);
  }
  const lines = po.remaining.map(line => {
    const original = po.lines.find(item => item.orderItemId === line.orderItemId)!;
    const payableCents = amounts.find(item => item?.orderItemId === line.orderItemId)?.payableCents;
    if (typeof payableCents !== 'number' || !Number.isSafeInteger(payableCents) || payableCents < 0 || payableCents > (original.terms.linePayableCents ?? 0)) {
      throw new PurchaseError('剩余行应付须按书证核实，且不得超过原合同的行应付金额');
    }
    if (!po.orderedBefore) {
      const terms = checkedTerms?.find(row => row.orderItemId === line.orderItemId)?.terms;
      const missing = terms ? missingWrittenTerms(terms, original.source) : missingPurchaseTerms(original.terms, original.source);
      if (missing.length) throw new PurchaseError('剩余订购须使用仍有效的原供货和付款条件');
    }
    return { ...line, payableCents };
  });
  const totalCents = lines.reduce((sum, line) => sum + line.payableCents, 0);
  const appliedPaidCents = input.appliedPaidCents ?? (po.paidCents === 0 ? 0 : NaN);
  if (!Number.isSafeInteger(appliedPaidCents) || appliedPaidCents < 0 || appliedPaidCents > Math.min(totalCents, po.paidCents)) {
    throw new PurchaseError('已付款中抵扣剩余应付的金额须单独核实，且不得超过实际已付和本次核准合计');
  }
  const payments = po.payments.map(({ id, amountCents }) => ({ id, amountCents }));
  const scope: RemainingScope = { lines, totalCents, appliedPaidCents, dispositionIds: dispositionSummary(po.ledger).ids, payments };
  return { action: 'approve_remaining' as const, scope, checkedTerms, archiveReviewId: archived?.id ?? null,
    reference: requiredText(input.reference, '供方确认剩余行金额及付款归属的书面依据'),
    referenceSha256: documentSha256(input.referenceSha256, '剩余应付确认书证摘要'),
    description: requiredText(input.description, '逐行应付和原付款归属核对结果') };
}

function registrationDetails(view: Workspace, po: PO, input: PurchaseActionInput) {
  if (po.orderedBefore) throw new PurchaseError('原采购单已登记过供应商订购结果');
  if (po.commitmentState !== 'ordinary') throw new PurchaseError('本单已有实际承诺异常，请沿用原异常记录跟进');
  if (!['approved', 'on_hold'].includes(po.status)) conflict();
  const occurredAt = purchaseTimestamp(input.occurredAt, '供应商实际确认订购时间');
  const at = Date.parse(occurredAt);
  if (at > Date.now()) throw new PurchaseError('实际订购时间不能晚于登记时间');
  if (view.cancellation) {
    if (at >= Date.parse(view.cancellation.occurredAt)) throw new PurchaseError('客户取消后发生的订购须走异常处理并记录结果');
  } else if (!view.startReview.active) {
    throw new PurchaseError('原客户订单状态或取消时间无法核实');
  }
  const approval = approvalAt(po.ledger, at);
  if (!approval) throw new PurchaseError('实际订购须发生在对应采购批准后且供应条件未暂停的期间');
  const review = view.startReview;
  const fundingPlan = paymentPlanAt(review.orderTerms, view.activities, review.termsVersion, at);
  if (!review.acceptance || !fundingPlan) throw new PurchaseError('无法核实实际订购时的客户接单与付款条件');
  const execution = assertApprovedTerms(po, checkedApproval(view, po, approval, fundingPlan, at), at);
  const timelyReceipts = review.payment.receipts.filter(row => row.counted && typeof row.occurredAt === 'string' && Date.parse(row.occurredAt) <= at);
  const nativePaid = review.payment.nativePaidAt && Date.parse(review.payment.nativePaidAt) <= at;
  const receivedAt = nativePaid ? review.principal : timelyReceipts.reduce((sum, row) => sum + row.amountCents, 0);
  if (receivedAt < fundingPlan.requiredPrepayCents) throw new PurchaseError('须核实实际订购前本单已经满足的到账条件');
  return { action: 'register_order' as const, occurredAt, execution, fundingPlan, receivedAt, receiptIds: timelyReceipts.map(row => row.id), priorCancellation: view.cancellation,
    reference: requiredText(input.reference, '供应商确认订购的单据编号'), referenceSha256: documentSha256(input.referenceSha256, '实际订购凭据摘要') };
}

async function previewCommitment(tx: Db, original: SourceOrder, view: Workspace, po: PO, input: PurchaseActionInput, actor: PurchaseActor) {
  if (po.version !== input.version) conflict();
  const exceptional = input.action === 'record_late_order_exception';
  const occurredAt = purchaseTimestamp(input.occurredAt, '供应商实际接受订购时间');
  const at = Date.parse(occurredAt);
  if (at > Date.now()) throw new PurchaseError('实际订购时间不能晚于登记时间');
  const cancellation = view.cancellation && at >= Date.parse(view.cancellation.occurredAt) ? view.cancellation : null;
  if (exceptional && cancellation) {
    if (!po.ledger.some(isPurchaseApproval)) conflict();
    return commitmentException(input, actor, occurredAt, { category: 'cancellation', cancellation });
  }
  const order = registrationDetails(view, po, input);
  const approval = po.ledger.find(row => row.id === order.execution.approvalId)!;
  const basis = purchaseObject(snapshot(approval)?.eligibility).basis;
  const credit = await purchaseCreditAt(tx, original, basis, Date.parse(approval.createdAt), at, Math.max(0, view.startReview.principal - order.receivedAt));
  const review = view.startReview;
  const version = credit.credit && purchaseCreditVersion(view.orderId, review.termsVersion, review.acceptance, order.fundingPlan,
    { receiptIds: order.receiptIds, receivedCents: order.receivedAt }, credit.credit);
  const exception = view.activities.findLast(row => row.action === 'approve_credit_exception' && Date.parse(row.createdAt) < at);
  const exceptionId = credit.status === 'over_limit' && creditExceptionMatches(exception, version) ? exception?.id ?? null : null;
  const applicable = { ...credit, exceptionId };
  const allowed = credit.status === 'not_required' || credit.status === 'within_limit' || Boolean(exceptionId);
  if (exceptional) {
    if (allowed) throw new PurchaseError('实际承诺时的授信依据已核实，请补录正式订购');
    return { ...commitmentException(input, actor, occurredAt, { category: 'credit', cancellation: null }), execution: order.execution, credit: applicable };
  }
  if (!allowed) {
    const issue = credit.status === 'over_limit' ? '实际承诺时超过授信额度，且无当时适用的逐单批准'
      : credit.status === 'restricted' ? '实际承诺时授信处于限制状态' : '实际承诺时的授信依据或先后无法确认';
    throw new PurchaseError(`${issue}，请登记实际承诺异常`);
  }
  return { ...order, credit: applicable };
}

function commitmentException<Category extends 'credit' | 'cancellation'>(input: PurchaseActionInput, actor: PurchaseActor, occurredAt: string,
  classification: { category: Category; cancellation: Workspace['cancellation'] }) {
  const exceptionOutcome = input.exceptionOutcome;
  if (exceptionOutcome !== 'supplier_cancelled' && exceptionOutcome !== 'supplier_resolution_pending' && exceptionOutcome !== 'liability_review') {
    throw new PurchaseError('请选择供方取消、继续协调或责任待核的处理结果', 400);
  }
  return { action: 'record_late_order_exception' as const, occurredAt, ...classification, responsibleActor: actor.id, exceptionOutcome,
    reference: requiredText(input.reference, '实际订购及处理结果的书面出处'), referenceSha256: documentSha256(input.referenceSha256, '订购异常书证摘要'),
    description: requiredText(input.description, '异常处理结果和后续责任') };
}

function reapprovePurchase(view: Workspace, po: PO, input: PurchaseActionInput) {
  if (!po.needsFundingReapproval || po.needsLegacyReview || po.orderedBefore || po.incidents.length || !view.eligibility.eligible
    || po.approvedHash !== po.contentHash) conflict();
  const approval = approvalAt(po.ledger, Date.now());
  if (!approval) conflict();
  const legacy = legacyApproval(po.ledger);
  const archived = legacy?.id === approval.id ? legacyApprovalReview(po.ledger, approval.id) : undefined;
  const verified = assertApprovedTerms(po, { approval, archived }, Date.now());
  const supply = verified.lines.map(line => ({ ...line, terms: agreedDocumentTerms(line, po.ledger) }));
  const lines = restoreDocumentScopes(supply, input.documentScopes);
  const checkedTerms = lines.map(line => ({ orderItemId: line.orderItemId, terms: line.terms }));
  const documentScopes = lines.filter(line => po.documentReviewLines.some(row => row.orderItemId === line.orderItemId))
    .map(line => ({ orderItemId: line.orderItemId, source: line.source, terms: line.terms }));
  return { action: 'reapprove_purchase' as const, originalApprovalId: approval.id, execution: { ...verified, lines }, documentScopes,
    scope: po.remainingScope ?? undefined, checkedTerms, fundingPlan: view.startReview.plan,
    payments: po.payments.map(row => ({
      id: row.id, amountCents: row.amountCents, reference: row.reference, recordedAt: row.recordedAt,
    })),
    reference: requiredText(input.reference, '客户付款条件变动的档案出处'), referenceSha256: documentSha256(input.referenceSha256, '新批准依据摘要'),
    description: requiredText(input.description, '本次重新批准的后续动作与旧款归属') };
}

function pendingPaymentIssue(po: PO, input: PurchaseActionInput, forAttributionReview = false) {
  if (input.paymentIssueId === undefined) return undefined;
  const issue = po.paymentExceptions.find(row => row.id === input.paymentIssueId && (row.pending || forAttributionReview && row.canReviewAttribution));
  if (!issue) throw new PurchaseError('该笔原付款已处理，或尚未核实归属本采购单');
  return issue;
}

function supplierPaymentHolds(view: Workspace, po: PO, at: number) {
  const dispatches = view.fulfillment.dispatchHolds.filter(row => row.purchaseOrderId === po.id && row.isPending
    && (!row.startedAt || Date.parse(row.startedAt) <= at)
    && row.quantity > row.decisions.filter(decision => decision.recordedAt.getTime() <= at)
      .reduce((sum, decision) => sum + decision.quantity, 0));
  const shortfalls = unlinkedDispatchShortfallsAt(view.fulfillment.reviewedDispatchShortfalls.filter(row => row.purchaseOrderId === po.id), po.ledger, at);
  const incidents = supplyIncidents(po.ledger.filter(row => Date.parse(row.createdAt) <= at));
  return { dispatches: dispatches.map(row => row.parcelLineId), shortfalls: shortfalls.map(row => row.key), incidents: incidents.map(row => row.id) };
}

function paymentHeld(holds: ReturnType<typeof supplierPaymentHolds>) {
  return Boolean(holds.dispatches.length || holds.shortfalls.length || holds.incidents.length);
}

function assertSupplierPaymentPreparation(view: Workspace, po: PO, amountCents: number | undefined, at: number) {
  if (po.paymentExceptions.some(row => row.pending)) throw new PurchaseError('本采购单另有实际付款待核对，请先处理原付款差异');
  const holds = supplierPaymentHolds(view, po, at);
  const ongoing = paymentHeld(holds);
  if (po.approvedHash !== po.contentHash || !['approved', 'ordered', ...(ongoing ? ['on_hold'] : [])].includes(po.status)) conflict();
  if (po.needsLegacyReview) throw new PurchaseError('请先核对原批准、供货和已付款书证');
  if (!positiveCents(amountCents) || po.dueCents === null || amountCents > Math.min(po.dueCents, po.totalCents - po.paidCents)) {
    throw new PurchaseError('付款金额须大于零且不得超过本采购单未付合计');
  }
  const approval = po.ledger.findLast(isPurchaseApproval);
  if (!po.orderedBefore && !ongoing) {
    if (!view.eligibility.eligible) throw new PurchaseError('订购前付款须先重新核对本单启动条件和供应商报价');
    assertApprovedTerms(po, checkedApproval(view, po, approval), at);
  }
  return { approval, amountCents };
}

function assertFreshPurchaseSource(
  view: Workspace, po: PO, scoped: IncidentQuantity[] | undefined,
  currentLines: Awaited<ReturnType<typeof loadPurchaseLines>>, remaining: Map<string, number>, validateDemand: boolean,
) {
  for (const line of po.lines) {
    const effective = scoped?.find(row => row.orderItemId === line.orderItemId);
    if (scoped && !effective) continue;
    const fresh = currentLines.find(row => row.orderItemId === line.orderItemId);
    const expectedVersion = line.source.customerLineVersion ?? pricingContentHash(line.source);
    if (!fresh || pricingContentHash(fresh) !== expectedVersion) conflict();
    const replacementQuantity = activeReplacementQuantity(view, line.orderItemId);
    const pending = line.fromPurchaseOrderId ? replacementQuantity : (effective?.quantity ?? line.source.quantity) + replacementQuantity;
    if (validateDemand && pending > (remaining.get(line.orderItemId) ?? 0)) {
      throw new PurchaseError('采购数量超过本客户订单行未发货数量');
    }
  }
}

export async function readSupplierPaymentPreparationSource(tx: Db, view: Workspace) {
  if (!view.orders.some(po => !po.orderedBefore && po.status === 'approved')) return null;
  const order = await loadPurchaseOrderSource(tx, view.orderId);
  return { lines: await loadPurchaseLines(tx, order), remaining: remainingDemand(order) };
}

export function previewSupplierPaymentPreparation(
  view: Workspace, po: PO, amountCents: number,
  source: Awaited<ReturnType<typeof readSupplierPaymentPreparationSource>>,
) {
  const at = Date.now();
  const holds = supplierPaymentHolds(view, po, at);
  const blockers = [];
  try {
    const { approval } = assertSupplierPaymentPreparation(view, po, amountCents, at);
    if (paymentHeld(holds)) blockers.push('SUPPLIER_PAYMENT_ON_HOLD');
    else if (!approval || supplierPaymentApprovalAt(view, po, at)?.approval.id !== approval.id) {
      blockers.push('SUPPLIER_PAYMENT_APPROVAL_REQUIRED');
    } else if (!po.orderedBefore) {
      if (!source) conflict();
      assertFreshPurchaseSource(view, po, po.remainingScope?.lines, source.lines, source.remaining, true);
    }
  } catch (error) {
    if (!(error instanceof PurchaseError)) throw error;
    blockers.push(po.dueCents !== null && amountCents > Math.min(po.dueCents, po.totalCents - po.paidCents)
      ? 'AMOUNT_EXCEEDS_PURCHASE_BALANCE' : 'SUPPLIER_PAYMENT_PRECONDITIONS_UNMET');
  }
  return { blockers, dueCents: po.dueCents };
}

export function previewSupplyChangeScope(view: Workspace, po: PO, kind: NonNullable<PurchaseActionInput['changeKind']>, affectedLines: IncidentQuantity[]) {
  if (!po.lines.length) return null;
  return readIncidentScope(view, po, affectedLines, kind);
}

function supplierPaymentApprovalAt(view: Workspace, po: PO, at: number) {
  if (paymentHeld(supplierPaymentHolds(view, po, at))) return null;
  const approval = approvalAt(po.ledger, at);
  const original = snapshot(approval);
  if (!approval || !original || original.orderId !== view.orderId || original.purchaseOrderId !== po.id
    || !Array.isArray(original.lines)
    || pricingContentHash(contractContent(view.orderId, po.id, original.totalCents, original.lines)) !== po.contentHash) return null;
  const exception = po.commitmentExceptions.find(row => Date.parse(row.occurredAt) <= at);
  const resolved = po.ledger.find(row => row.id === exception?.resolutionId);
  if (exception && (exception.resolution !== 'payable_verified' || !resolved || Date.parse(resolved.createdAt) > at)) return null;
  if (!po.orderReceipt?.occurredAt || Date.parse(po.orderReceipt.occurredAt) > at) {
    if (view.cancellation && Date.parse(view.cancellation.occurredAt) <= at) return null;
    const review = view.startReview;
    const plan = paymentPlanAt(review.orderTerms, view.activities, review.termsVersion, at);
    try {
      assertApprovedTerms(po, checkedApproval(view, po, approval, plan, at), at);
    } catch (error) {
      if (error instanceof PurchaseError) return null;
      throw error;
    }
  }
  return { approval, original, exceptionResolutionId: resolved?.id ?? null };
}

function assertPreviouslyUnbooked(po: PO, amountCents: number, evidence: PaymentEvidence) {
  if (po.payments.some(record => record.canReviewTime && record.amountCents === amountCents && record.payee === evidence.payee
    && Date.parse(record.recordedAt) >= Date.parse(evidence.occurredAt))) {
    throw new PurchaseError('本单有可能对应的已记旧付款，请先关联原记录或核实为不同银行流水');
  }
}

type PendingSupplierPayment = NonNullable<ReturnType<typeof pendingPaymentIssue>>;

function supplierAttributionBasis(view: Workspace, po: PO, issue: PendingSupplierPayment) {
  const { amountCents, paymentEvidence } = issue.original;
  const holdsAtPayment = supplierPaymentHolds(view, po, Date.parse(paymentEvidence.occurredAt));
  const current = supplierPaymentApprovalAt(view, po, Date.now());
  if (!(paymentHeld(holdsAtPayment) || issue.noEffectiveApprovalId) || !current || po.contractDueCents === null || po.needsRemainingReview
    || !current.original.lines.every(row => row.terms.payee === paymentEvidence.payee)) {
    throw new PurchaseError('须先核清该笔暂停、真实处理结果及本单仍有效的付款条件');
  }
  const relatedResolutions = po.ledger.filter(row => ['resolve_change', 'review_change_scope', 'approve_remaining', 'resolve_order_exception'].includes(row.action))
    .map(row => row.id);
  const dispatchReviews = view.fulfillment.dispatchHolds.filter(row => row.purchaseOrderId === po.id && holdsAtPayment.dispatches.includes(row.parcelLineId))
    .flatMap(row => row.decisions.map(decision => decision.reviewEventId));
  const existing = po.payments.find(row => row.id === issue.original.sourcePaymentId
    || row.canReviewTime && row.amountCents === amountCents && row.payee === paymentEvidence.payee
    && Date.parse(row.recordedAt) >= Date.parse(paymentEvidence.occurredAt));
  if (!existing && (po.dueCents === null || amountCents > Math.min(po.dueCents, po.totalCents - po.paidCents))) {
    throw new PurchaseError('原款超过现核准的可归属应付金额');
  }
  return { issueId: issue.id, purchaseOrderId: po.id, amountCents, paymentEvidence, holdsAtPayment, relatedResolutions, dispatchReviews,
    ...(issue.noEffectiveApprovalId ? { noEffectiveApprovalId: issue.noEffectiveApprovalId } : {}),
    currentApprovalId: current.approval.id, contentHash: po.contentHash, dueCents: po.contractDueCents, alreadyBookedId: existing?.id ?? null };
}

function reviewedSupplierAttribution(view: Workspace, po: PO, issue: PendingSupplierPayment, actor: PurchaseActor) {
  const approval = po.ledger.find(row => row.id === issue.attributionApprovalId);
  if (!approval || approval.actorId === actor.id) return null;
  const detail = purchaseOperation(approval.detail);
  const basis = supplierAttributionBasis(view, po, issue);
  if (detail.basisHash !== pricingContentHash(basis)) throw new PurchaseError('暂停处理结果或可归属余额已变化，请重新批准该笔归属');
  return { approval, basis };
}

function bookedAttributionApproval(po: PO, payment: PO['payments'][number]) {
  const posting = po.ledger.find(row => row.id === payment.id && (row.action === 'record_payment' || row.action === 'correct_payment_attribution'));
  if (!posting) return null;
  const proof = payment.reviewId && payment.reviewId !== posting.id
    ? po.ledger.find(row => row.id === payment.reviewId && row.action === 'review_payment_time') : posting;
  if (!proof) return null;
  const book = purchaseOperation(proof.detail);
  const association = proof.action === 'review_payment_time';
  if (association) {
    const original = purchaseObject(book.original);
    const authorization = purchaseObject(proof.detail.authorization);
    if (book.sourcePaymentId !== posting.id || original.id !== posting.id || original.amountCents !== payment.amountCents
      || original.payee !== payment.payee || Date.parse(proof.createdAt) < Date.parse(posting.createdAt)
      || authorization.permission !== 'purchases.pay' || authorization.action !== 'admin_sensitive') return null;
  }
  if (!payment.paymentEvidence || pricingContentHash(book.paymentEvidence) !== pricingContentHash(payment.paymentEvidence)) return null;
  const approval = po.ledger.find(row => row.id === book.attributionApprovalId && row.action === 'approve_payment_attribution');
  if (!approval || approval.actorId === proof.actorId || Date.parse(approval.createdAt) > Date.parse(proof.createdAt)
    || purchaseObject(approval.detail.authorization).permission !== 'purchases.approve') return null;
  const approvalOperation = purchaseOperation(approval.detail);
  const basis = purchaseObject(approvalOperation.basis);
  if (basis.purchaseOrderId !== po.id || basis.issueId !== book.paymentIssueId || basis.amountCents !== payment.amountCents
    || association && basis.alreadyBookedId !== posting.id
    || pricingContentHash(basis.paymentEvidence) !== pricingContentHash(book.paymentEvidence)
    || approvalOperation.basisHash !== pricingContentHash(basis)) return null;
  return { approvalId: approval.id, proofId: proof.id };
}

function originalSupplierPayment(view: Workspace, po: PO, issue: PendingSupplierPayment, input: PurchaseActionInput, actor: PurchaseActor) {
  const { amountCents, paymentEvidence } = issue.original;
  if (input.amountCents !== undefined && input.amountCents !== amountCents) throw new PurchaseError('须核对同一笔原银行转账的实际金额');
  assertPreviouslyUnbooked(po, amountCents, paymentEvidence);
  const at = Date.parse(paymentEvidence.occurredAt);
  const historical = supplierPaymentApprovalAt(view, po, at);
  const reviewed = !historical && reviewedSupplierAttribution(view, po, issue, actor);
  const payees = new Set(historical?.original.lines.map(row => row.terms.payee));
  if (!reviewed && (!historical || payees.size !== 1 || !payees.has(paymentEvidence.payee))) {
    throw new PurchaseError('原付款时点、批准版本或凭证收款方还不能归入本采购单，请保留待办');
  }
  const scope = historical?.original.operation.scope;
  if (scope && !Array.isArray(scope.payments)) throw new PurchaseError('原批准扣款范围尚不足以核对实际付款，请保留待办');
  const paymentsForScope = scope && new Set(scope.payments.map(row => row.id));
  const sinceScope = paymentsForScope && po.payments.filter(row => !paymentsForScope.has(row.id))
    .reduce((sum, row) => sum + row.amountCents, 0);
  const originalDue = reviewed ? reviewed.basis.dueCents
    : scope && sinceScope !== undefined ? scope.totalCents - scope.appliedPaidCents - sinceScope : po.totalCents - po.paidCents;
  if (!positiveCents(amountCents) || amountCents > Math.min(originalDue, po.totalCents - po.paidCents)) {
    throw new PurchaseError('原付款金额超过该版批准及原合同未付范围，请核对原分配');
  }
  const remainingReview = remainingApproval(po.ledger, dispositionSummary(po.ledger).ids, po.payments);
  return { action: 'record_payment' as const, reference: paymentEvidence.reference, amountCents, paymentEvidence,
    conditionReference: requiredText(input.conditionReference, reviewed ? '现批准所据的付款归属条件' : '付款当日已满足书面条件的档案出处或条款'),
    approvalId: historical?.approval.id ?? null, exceptionResolutionId: historical?.exceptionResolutionId ?? null, authorizedDueCents: originalDue,
    attributionApprovalId: reviewed ? reviewed.approval.id : null, currentApprovalId: reviewed ? reviewed.basis.currentApprovalId : null,
    paymentIssueId: issue.id, transferReviewId: issue.incoming ? issue.review?.id ?? null : null,
    reviewedFrom: issue.purchaseOrderId, needsRemainingRecheck: Boolean(remainingReview && Date.parse(remainingReview.createdAt) > at) };
}

async function reviewSupplierPaymentIssue(tx: Db, view: Workspace, po: PO, input: PurchaseActionInput, actor: PurchaseActor) {
  if (po.version !== input.version) conflict();
  const outcome = input.paymentIssueOutcome;
  const issue = po.paymentExceptions.find(row => row.id === input.paymentIssueId && row.canRoute);
  const routes = outcome === 'outside_purchase' || outcome === 'assign_purchase';
  if (!issue || !routes && outcome !== 'awaiting_disposition' && outcome !== 'no_effective_approval' && outcome !== 'confirmed_current') conflict();
  if (!issue.pending && !routes && outcome !== 'awaiting_disposition') {
    throw new PurchaseError('这笔转账仍待确认归属，请按实际书证补充进展或指定目标');
  }
  const referenceSha256 = documentSha256(input.referenceSha256, '付款差异处理结果书证摘要');
  if (outcome !== 'confirmed_current' && issue.reviewHistory.some(row => row.operation.referenceSha256 === referenceSha256)) {
    throw new PurchaseError('这份处理结果已登记');
  }
  if (outcome !== 'awaiting_disposition' && outcome !== 'confirmed_current' && issue.original.paymentEvidence.sha256 === referenceSha256) {
    throw new PurchaseError('须提供原银行凭证之外的实际处理结果依据');
  }
  if (routes) await assertNewSupplierPaymentRoutingEvidence(tx, issue.original.paymentEvidence.traceKey, referenceSha256);
  if (outcome === 'no_effective_approval' && supplierPaymentApprovalAt(view, po, Date.parse(issue.original.paymentEvidence.occurredAt))) {
    throw new PurchaseError('付款当日已有有效采购批准，请核对原款与本单的归属和付款条件');
  }
  const targetId = input.paymentIssueTargetPurchaseOrderId === undefined ? null
    : requiredText(input.paymentIssueTargetPurchaseOrderId, '已核实的目标采购单编号');
  let target: { orderId: string; purchaseOrderId: string } | null = null;
  if (outcome === 'assign_purchase' && !targetId) throw new PurchaseError('请选择书证核实的原款归属', 400);
  if (targetId) {
    if (!routes || outcome === 'outside_purchase' && targetId === po.id
      || targetId === issue.activePurchaseOrderId
      || !issue.incoming && issue.original.sourcePaymentId && !po.payments.some(row => row.id === issue.original.sourcePaymentId)) {
      throw new PurchaseError('仅尚未更正且有书证归属其他采购单的原转账可转交');
    }
    const destination = await tx.purchaseOrder.findUnique({ where: { id: targetId }, select: { id: true, orderId: true } });
    if (!destination) throw new PurchaseError('找不到待交接的目标采购单');
    target = { orderId: destination.orderId, purchaseOrderId: destination.id };
  }
  const existing = outcome === 'confirmed_current' ? po.payments.find(row => row.id === issue.original.sourcePaymentId
    && row.amountCents === issue.original.amountCents && row.payee === issue.original.paymentEvidence.payee) : null;
  let confirmation;
  if (outcome === 'confirmed_current') {
    if (!existing?.paymentEvidence || pricingContentHash({ ...existing.paymentEvidence, reference: undefined })
      !== pricingContentHash({ ...issue.original.paymentEvidence, reference: undefined })) {
      throw new PurchaseError('须核对本单仍有效的同一笔银行实付；未绑定原凭证的付款请先补核原记录');
    }
    const alreadyApproved = bookedAttributionApproval(po, existing);
    const historical = alreadyApproved ? null : supplierPaymentApprovalAt(view, po, Date.parse(existing.paymentEvidence.occurredAt));
    const reviewed = !alreadyApproved && !historical && reviewedSupplierAttribution(view, po, issue, actor);
    if (!alreadyApproved && !historical && !reviewed) throw new PurchaseError('付款当日的原批准或暂停处理授权待核对');
    confirmation = { sourcePaymentId: existing.id, approvalId: historical?.approval.id ?? null,
      attributionApprovalId: alreadyApproved?.approvalId ?? (reviewed ? reviewed.approval.id : null),
      attributionProofId: alreadyApproved?.proofId ?? null };
  }
  return { action: 'review_payment_exception' as const, paymentIssueId: issue.id, outcome, original: issue.original,
    ...confirmation,
    originPurchaseOrderId: issue.purchaseOrderId, previousTarget: issue.review?.operation.target ?? null, previousReviewId: issue.review?.id ?? null,
    responsibleActorId: actor.id, target, reference: requiredText(input.reference, '书面处理结果档案出处'), referenceSha256,
    description: requiredText(input.description, '已核实的处理结果与原款去向') };
}

async function correctSupplierPaymentAttribution(tx: Db, view: Workspace, po: PO, input: PurchaseActionInput, actor: PurchaseActor) {
  if (po.version !== input.version) conflict();
  const issue = pendingPaymentIssue(po, input);
  if (!issue?.incoming || !issue.original.sourcePaymentId) throw new PurchaseError('须选择已有等额实付且书面转交本单的待核付款');
  const sourceOrder = await tx.purchaseOrder.findUnique({ where: { id: issue.purchaseOrderId }, select: { orderId: true } });
  if (!sourceOrder) conflict();
  const original = (await purchaseWorkspace(tx, sourceOrder.orderId)).orders.find(row => row.id === issue.purchaseOrderId);
  const source = original?.payments.find(row => row.id === issue.original.sourcePaymentId);
  if (!original || !source || source.amountCents !== issue.original.amountCents || source.payee !== issue.original.paymentEvidence.payee) {
    throw new PurchaseError('原单有效的已记实付、原额或收款方已变化，请核对原记录');
  }
  const recordedApprovalId = snapshot(original.ledger.find(row => row.id === source.id))?.operation.approvalId ?? null;
  const approvalAtPaymentId = approvalAt(original.ledger, Date.parse(issue.original.paymentEvidence.occurredAt))?.id ?? null;
  const posting = originalSupplierPayment(view, po, issue, input, actor);
  return { ...posting, action: 'correct_payment_attribution' as const,
    previousPaymentIssueId: issue.original.previousPaymentIssueId,
    source: { orderId: sourceOrder.orderId, purchaseOrderId: original.id, revision: original.revision,
      version: original.version, paymentId: source.id, amountCents: source.amountCents, paidCents: original.paidCents,
      dueCents: original.dueCents, recordedApprovalId, approvalAtPaymentId, payee: source.payee, reference: source.reference },
    reference: requiredText(input.reference, '原记款和目标采购归属更正的档案出处'),
    referenceSha256: documentSha256(input.referenceSha256, '双方原账归属更正书证摘要'),
    description: requiredText(input.description, '已核实的原错归属、等额更正理由和结果') };
}

export type PurchaseInternalOptions = { coApprovedInSameTx?: { approvalId: string } };

function actionDetails(
  view: Workspace, po: PO, input: PurchaseActionInput, customerLines: PurchaseSource[],
  remainingQuantities: ReadonlyMap<string, number>, actor: PurchaseActor,
  internalOptions?: PurchaseInternalOptions,
) {
  if (po.version !== input.version) conflict();
  const action = input.action;
  if (action === 'review_legacy_approval') return reviewLegacyApproval(view, po, input);
  if (action === 'reapprove_purchase') return reapprovePurchase(view, po, input);
  if (action === 'approve_remaining') return approveRemaining(po, input);
  if (action === 'resolve_order_exception') {
    const exception = po.commitmentExceptions.find(row => row.id === input.exceptionId && !row.resolution);
    const resolution = input.exceptionResolution;
    if (!exception || (resolution !== 'supplier_cancelled' && resolution !== 'payable_verified')) conflict();
    if (exception.outcome === 'supplier_cancelled' && resolution === 'payable_verified') {
      throw new PurchaseError('此前已登记供方取消，须按书面取消结果核对费用或退款');
    }
    const prior = po.ledger.find(row => row.id === exception.id)!;
    const description = requiredText(input.description, '核对结果及已付款的后续安排');
    return { action, exceptionId: exception.id, resolution, responsibleActor: actor.id, actualCommitment: purchaseOperation(prior.detail),
      remainingReviewPending: resolution === 'payable_verified' && po.needsRemainingReview,
      reference: requiredText(input.reference, '供方书面处理结果及原合同应付核对依据'),
      referenceSha256: documentSha256(input.referenceSha256, '异常处理结果书证摘要'),
      description,
      refund: resolution === 'supplier_cancelled' && po.paidCents > 0 ? {
        status: 'pending_review' as const, paidCents: po.paidCents, responsibleActor: actor.id, followup: description,
      } : null };
  }
  if (action === 'approve' || action === 'approve_lead_time') {
    if (po.status !== 'draft' || po.orderedBefore || po.paidCents || !po.lines.length || !view.eligibility.eligible
      || po.lines.some(line => line.missing.length)) {
      throw new PurchaseError('原订单的采购启动条件、供方材料或报价有效期需重新核对');
    }
    const needsLeadApproval = po.lines.some(line => line.terms.leadTimeAssessment === 'exception_required');
    if (action === 'approve_lead_time') {
      if (!needsLeadApproval || po.leadTimeApproved) throw new PurchaseError('本版没有待单独批准的超长订货周期例外');
      return { action, reference: requiredText(input.reference, '超长订货周期的书面批准依据'),
        referenceSha256: documentSha256(input.referenceSha256, '超长期书证摘要'), description: requiredText(input.description, '逐单例外批准结论') };
    }
    if (needsLeadApproval && !po.leadTimeApproved) throw new PurchaseError('本单订货周期超出客户约定，请先单独批准例外');
    return { action };
  }
  if (action === 'review_payment_time') {
    const payment = po.payments.find(row => row.id === input.sourcePaymentId && row.canReviewTime);
    const issue = pendingPaymentIssue(po, input);
    if (!payment || (issue?.original.amountCents ?? input.amountCents) !== payment.amountCents
      || issue?.original.sourcePaymentId && issue.original.sourcePaymentId !== payment.id) {
      throw new PurchaseError('须核对原付款记录及银行凭证的原额');
    }
    const paymentEvidence = issue?.original.paymentEvidence ?? supplierPaymentEvidence(input, payment.payee);
    if (paymentEvidence.payee !== payment.payee) throw new PurchaseError('银行原件收款方与已记付款对象不符');
    if (Date.parse(paymentEvidence.occurredAt) > Date.parse(payment.recordedAt)) throw new PurchaseError('原实际付款时间不能晚于原付款登记');
    const recorded = po.ledger.find(row => row.id === payment.id);
    const originalApprovalId = snapshot(recorded)?.operation.approvalId ?? approvalAt(po.ledger, Date.parse(payment.recordedAt))?.id;
    const at = Date.parse(paymentEvidence.occurredAt);
    const historicalApproval = supplierPaymentApprovalAt(view, po, at)?.approval;
    const reviewed = !historicalApproval && issue && reviewedSupplierAttribution(view, po, issue, actor);
    if (!reviewed && (!historicalApproval || historicalApproval.id !== originalApprovalId)) {
      throw new PurchaseError('实际付款与原批准时点无法相符，请登记待核对付款凭证');
    }
    const association = issue && { reference: requiredText(input.reference, '原付款与银行原件相符的档案出处'),
      sha256: documentSha256(input.referenceSha256, '原付款归属书证摘要'), transferReviewId: issue.incoming ? issue.review?.id : undefined };
    return { action, sourcePaymentId: payment.id, original: payment, paymentEvidence, paymentIssueId: issue?.id,
      originalApprovalId, historicalApprovalId: historicalApproval?.id ?? null, attributionApprovalId: reviewed ? reviewed.approval.id : null, association,
      description: requiredText(input.description, '原凭证与历史付款的核对结论') };
  }
  if (action === 'approve_payment_attribution') {
    const issue = pendingPaymentIssue(po, input, true);
    if (!issue || issue.ownerId === actor.id || issue.currentOwnerId === actor.id) throw new PurchaseError('须由另一位有采购批准权限的人员核对原转账');
    const basis = supplierAttributionBasis(view, po, issue);
    return { action, paymentIssueId: issue.id, basis, basisHash: pricingContentHash(basis),
      reference: requiredText(input.reference, '暂停处理及原合同的书证出处'),
      referenceSha256: documentSha256(input.referenceSha256, '处理结果书证摘要'),
      description: requiredText(input.description, '现批准的准确归属及原待办处理结果') };
  }
  if (action === 'record_payment_exception') {
    const original = input.sourcePaymentId ? po.payments.find(row => row.id === input.sourcePaymentId) : undefined;
    if (input.sourcePaymentId && (!original || input.amountCents !== undefined && original.amountCents !== input.amountCents)) {
      throw new PurchaseError('原付款编号或原额不同，请核对');
    }
    const amountCents = input.amountCents ?? original?.amountCents;
    if (!positiveCents(amountCents)) throw new PurchaseError('请填写实际银行凭证上的付款金额', 400);
    const hasNewEvidence = [input.reference, input.referenceSha256, input.bankTrace, input.payee, input.occurredAt,
      input.paymentDocumentKind, input.paymentStatementRow].some(value => value !== undefined);
    const paymentEvidence = !hasNewEvidence && original?.paymentEvidence
      ? original.paymentEvidence : supplierPaymentEvidence(input, original?.payee ?? input.payee);
    if (original?.paymentEvidence && pricingContentHash({ ...original.paymentEvidence, reference: undefined })
      !== pricingContentHash({ ...paymentEvidence, reference: undefined })) {
      throw new PurchaseError('所选已记付款的原流水、日期、原件行或收款方不同，请核对原记录');
    }
    const previousIssue = original?.paymentEvidence && po.paymentExceptions.findLast(row => row.postedToPurchaseOrderId === po.id
      && row.appliedPaymentId === original.id
      && row.original.amountCents === original.amountCents);
    if (original && Date.parse(paymentEvidence.occurredAt) > Date.parse(original.recordedAt)) {
      throw new PurchaseError('原实际付款时间不能晚于原付款登记');
    }
    return { action, amountCents, paymentEvidence, sourcePaymentId: original?.id,
      previousPaymentIssueId: previousIssue ? previousIssue.id : undefined, responsibleActorId: actor.id,
      approvalAtPaymentId: approvalAt(po.ledger, Date.parse(paymentEvidence.occurredAt))?.id ?? null,
      description: requiredText(input.description, '已核实的付款事实及待处理原因') };
  }
  if (action === 'record_payment') {
    const issue = pendingPaymentIssue(po, input);
    if (issue?.original.sourcePaymentId) throw new PurchaseError('原付款已记账，请在原付款上补核银行凭证与实际日期');
    if (issue) return originalSupplierPayment(view, po, issue, input, actor);
    const { approval, amountCents } = assertSupplierPaymentPreparation(view, po, input.amountCents, Date.now());
    const paymentEvidence = supplierPaymentEvidence(input, po.lines[0]?.terms.payee);
    const at = Date.parse(paymentEvidence.occurredAt);
    const paidDuringHold = supplierPaymentHolds(view, po, at);
    if (paidDuringHold.shortfalls.length) throw new PurchaseError('本单已核实的误发短失仍待采购接续，请核对原记录并登记付款待办');
    if (paidDuringHold.dispatches.length) throw new PurchaseError('实际发运偏差仍待客户书面处理，请登记付款待办');
    const coApproved = Boolean(
      internalOptions?.coApprovedInSameTx?.approvalId
      && approval?.id
      && internalOptions.coApprovedInSameTx.approvalId === approval.id,
    );
    let historical: ReturnType<typeof supplierPaymentApprovalAt>;
    if (coApproved) {
      const acceptedAt = view.startReview.acceptance?.at ? Date.parse(view.startReview.acceptance.at) : NaN;
      if (!Number.isFinite(acceptedAt) || acceptedAt > at) {
        throw new PurchaseError('银行实际付款时间早于客户订单接单时间，请核对原银行回单');
      }
      if (view.cancellation) {
        throw new PurchaseError('客户订单已取消，不能同事务合并核准并登记付款');
      }
      if (paymentHeld(paidDuringHold)) {
        throw new PurchaseError('银行实际付款时点存在供货异常或履约拦截，请先核清后再登记');
      }
      if (po.lines.some(line => missingWrittenTerms(line.terms, line.source, at).length > 0)) {
        throw new PurchaseError('银行实际付款时点对应的供应商书面报价尚未齐备或已过期');
      }
      historical = supplierPaymentApprovalAt(view, po, Date.now());
    } else {
      historical = supplierPaymentApprovalAt(view, po, at);
    }
    if (!historical || historical.approval.id !== approval?.id) {
      throw new PurchaseError('付款发生时没有本次适用的有效批准，请登记待核对付款凭证');
    }
    assertPreviouslyUnbooked(po, amountCents, paymentEvidence);
    return { action, reference: paymentEvidence.reference, amountCents, paymentEvidence,
      conditionReference: requiredText(input.conditionReference, '本次付款条件已满足的依据'),
      approvalId: historical.approval.id, exceptionResolutionId: historical.exceptionResolutionId,
      authorizedDueCents: po.dueCents };
  }
  if (action === 'report_change') {
    if (input.shortfallHandoffKey !== undefined) {
      const review=view.fulfillment.unlinkedDispatchShortfalls.find(row=>row.key===input.shortfallHandoffKey && row.purchaseOrderId===po.id);
      if (!review || input.affectedLines!==undefined) throw new PurchaseError('请选择本采购单仍未接续的已核实短失');
      const reviewed=view.fulfillment.dispatchHolds.flatMap(row=>row.parcelLineId===review.parcelLineId ? row.decisions : [])
        .filter(row=>row.outcome==='shortfall' && row.resolutionId===review.resolutionId).reduce((sum,row)=>sum+row.quantity,0);
      const {key,reviewEventId,reference:reviewReference,sha256:reviewSha256,...target}=review;
      const purchaseFollowup=planShortfallFollowup(po,target,Math.max(0,reviewed-target.quantity));
      return { action,changeKind:'other' as const,previousStatus:po.status,
        reference:requiredText(input.reference,'短失接续的档案出处'),
        description:requiredText(input.description,'已核实的接续经过和结果'),
        responsibility:requiredText(input.responsibility,'采购后续责任人'),
        affectedLines:[shortfallPart(target)], supplyFacts:supplyFacts(view,po.id,[shortfallPart(target)]),
        shortfallRecovery:{key,reviewEventId,reviewReference,reviewSha256,purchaseFollowup},
      };
    }
    if (!po.lines.length || !['unavailable', 'delay', 'price', 'other'].includes(input.changeKind ?? '')) conflict();
    const reference = requiredText(input.reference, '供货变化的来源');
    const affectedLines = input.affectedLines === undefined ? undefined : readIncidentScope(view,po,input.affectedLines,input.changeKind!);
    return { action, changeKind: input.changeKind, previousStatus: po.status, reference, affectedLines,
      supplyFacts: affectedLines ? supplyFacts(view,po.id,incidentLineTotals(affectedLines)) : undefined,
      responsibility: input.responsibility ? requiredText(input.responsibility,'需要核对的供方或环节') : undefined,
      description: requiredText(input.description, '缺货、延期、涨价或其他变化的具体情况') };
  }
  if (action === 'review_change_scope') {
    const incident = selectedSupplyIncident(po,input.incidentId);
    const reviewResult = input.reviewResult ?? 'scope_confirmed';
    if (reviewResult !== 'scope_confirmed' && reviewResult !== 'duplicate' && reviewResult !== 'no_impact') {
      throw new PurchaseError('请填写核对通知的实际结果',400);
    }
    const review = {action,incidentId:incident.id,reportVersion:incident.reportVersion,reviewResult,
      reference:requiredText(input.reference,'核对范围所用的实际依据'),
      referenceSha256:input.referenceSha256 ? documentSha256(input.referenceSha256,'核对依据摘要') : undefined,
      description:requiredText(input.description,'已核对的事实和仍待协调事项'),
      responsibility:input.responsibility ? requiredText(input.responsibility,'需要核对的供方或环节') : incident.responsibility ?? undefined};
    if (reviewResult !== 'scope_confirmed') {
      if (input.affectedLines !== undefined && (!Array.isArray(input.affectedLines) || input.affectedLines.length)) {
        throw new PurchaseError('记录零新增影响时，请保留独立受影响的货物在原待办中');
      }
      if (reviewResult === 'no_impact' && input.relatedIncidentId) throw new PurchaseError('请选择无新增影响或关联原事项中的一种结果');
      const canonical = reviewResult === 'duplicate' ? incidentLink(incident,po.incidentHistory,input.relatedIncidentId) : undefined;
      if (canonical) assertShortfallAssignmentMerge(po.ledger,incident,canonical,
        view.fulfillment.shortfalls.filter(loss=>loss.purchaseOrderId===po.id));
      return {...review,relatedIncidentId:canonical?.id,relatedIncident:canonical,
        previousOutstanding:incident.outstanding,outstanding:[],scope:incident.scope,incrementalQuantity:0,supplyFacts:[]};
    }
    if (input.relatedIncidentId) throw new PurchaseError('补充范围时请保留本事项，关联原事项请使用同一事项结果');
    const outstanding = input.affectedLines === undefined ? incident.outstanding
      : readIncidentScope(view,po,input.affectedLines,incident.changeKind,incident.id,true);
    if (!outstanding?.length) throw new PurchaseError('请对照原凭据，填写本次仍受影响的实际货物来源和数量');
    const lotLocations=verifiedLotLocations(po,incident.outstanding ?? [],outstanding);
    if (lotLocations.length && !review.referenceSha256) throw new PurchaseError('核实原包裹所对应的批次须保留仓单或同等书证摘要');
    return {...review,scope:clarifiedIncidentScope(incident,outstanding),outstanding,previousOutstanding:incident.outstanding,
      lotLocations:lotLocations.length ? lotLocations : undefined,supplyFacts:supplyFacts(view,po.id,incidentLineTotals(outstanding))};
  }
  if (action === 'resolve_change') {
    const incident = selectedSupplyIncident(po,input.incidentId);
    const previousStatus = incident.previousStatus;
    if (!input.outcome || !['original_terms', 'revised_terms', 'declined', 'replacement', 'shortfall'].includes(input.outcome)) conflict();
    const committed = po.orderedBefore || po.paidCents > 0 || po.commitmentExceptions.length > 0;
    if (input.outcome === 'replacement' && !committed) throw new PurchaseError('尚未订购或付款的采购单应按修订条款重新批准');
    if (input.outcome === 'shortfall' && !po.orderedBefore) throw new PurchaseError('短失办理须对应原实际订购');
    if (input.outcome === 'original_terms' && po.commitmentState === 'supplier_cancelled') {
      throw new PurchaseError('供方已整笔取消。尚需订购的商品须另建采购并独立批准');
    }
    const changesContinuation = input.outcome === 'original_terms' || input.outcome === 'declined';
    const needsWrittenDecision = committed || (changesContinuation
      && (Boolean(po.approvedHash) || Boolean(input.supplierSha256 || input.customerSha256)));
    const draftWithdrawal = !committed && input.outcome === 'declined';
    const customerDecision = needsWrittenDecision || (draftWithdrawal && po.lines.some(row=>row.replacementId));
    const writtenEvidence = {
      supplierSha256: needsWrittenDecision && (committed || po.approvedHash || input.supplierSha256)
        ? documentSha256(input.supplierSha256, '供方书面回复摘要') : undefined,
      customerSha256: customerDecision ? documentSha256(input.customerSha256, '客户书面回复摘要') : undefined,
    };
    const dispositions = committed && (input.outcome === 'declined' || input.outcome === 'replacement' || input.outcome === 'shortfall')
      ? committedDispositions(view, po, input, customerLines, remainingQuantities) : undefined;
    if (dispositions?.some(line => line.replacement) && !view.eligibility.eligible) {
      throw new PurchaseError('另建替代采购前须先核实客户订单仍符合采购启动条件');
    }
    if (input.outcome === 'revised_terms' && committed) throw new PurchaseError('已有订购或付款，请选择取消受影响数量或另建替代采购');
    const edits = input.outcome === 'revised_terms' ? draftEdits(po,input.revisedTerms) : undefined;
    const changedTerms = edits?.filter(edit => pricingContentHash(normalizePurchaseTerms(po.lines.find(row=>row.orderItemId===edit.orderItemId)!.terms))
      !== pricingContentHash(edit.terms));
    const completeLegacyWithdrawal = draftWithdrawal && po.lines.length===1 && !incident.scope && input.affectedLines === undefined
      && input.coordinationLines === undefined && input.confirmsFullIncidentScope !== true;
    const changedScope = changedTerms?.length ? (input.coordinationLines ?? incident.outstanding ?? po.remaining)
      .filter(row=>changedTerms.some(edit=>edit.orderItemId===row.orderItemId))
      : completeLegacyWithdrawal ? po.remaining : undefined;
    const documented = dispositions?.map(dispositionIncidentPart)
      ?? changedScope?.map(row=>({...row,source:{kind:'unshipped' as const}}));
    const affectedLines = input.affectedLines === undefined ? undefined
      : readIncidentScope(view,po,input.affectedLines,incident.changeKind,incident.id,false,true);
    const incidentProgress = resolveIncidentScope(incident,{...input,affectedLines},po.remaining,documented);
    const handled = incidentLineTotals(incidentProgress.handled);
    if (edits && (handled.some(row=>!edits.some(edit=>edit.orderItemId===row.orderItemId))
      || changedTerms?.some(edit=>!handled.some(row=>row.orderItemId===edit.orderItemId)))) {
      throw new PurchaseError('请按本次实际修订的采购行和数量填写书面新报价');
    }
    const draftAllocations = draftWithdrawal || edits ? splitDraftAllocations(po,handled,edits,input) : undefined;
    if (input.retainedDraftTerms !== undefined && !draftWithdrawal && !edits) throw new PurchaseError('此次办理没有要拆分的替代草稿');
    const whole = handled.filter(row=>!draftAllocations?.some(change=>change.orderItemId===row.orderItemId));
    const revisedTerms = edits && whole.length ? whole.map(row=>{
      const line = po.lines.find(line=>line.orderItemId===row.orderItemId)!;
      const quote = draftQuote(line,row.quantity,edits.find(edit=>edit.orderItemId===row.orderItemId)!.terms);
      return {orderItemId:row.orderItemId,terms:quote.terms};
    }) : undefined;
    const withdrawnDraftLines = draftWithdrawal && whole.length ? whole.map(row=>{
      const line = po.lines.find(line=>line.orderItemId===row.orderItemId)!;
      return {...row,replacementId:line.replacementId,revision:line.revision,quotedCents:line.terms.linePayableCents ?? null};
    }) : undefined;
    const draftGroups = revisedTerms ? regroupDraftLines(po,revisedTerms) : undefined;
    const removed = [...(withdrawnDraftLines ?? []),...(draftAllocations ?? []),...(draftGroups?.moves ?? []).map(move=>
      po.remaining.find(line=>line.orderItemId===move.orderItemId)!)];
    ensureDraftSharesAreSeparate(po,incident.id,incidentProgress.handled,removed,incidentProgress.outstanding);
    return { action, outcome: input.outcome, incidentId: incident.id, previousStatus, incidentProgress, supplyFacts: supplyFacts(view,po.id,handled),
      responsibility: input.responsibility ? requiredText(input.responsibility,'需要核对的供方或环节') : incident.responsibility ?? undefined,
      supplierReference: requiredText(input.supplierReference, '人工协调供应商的书面依据'),
      customerReference: requiredText(input.customerReference, '客户对处理方案的书面回复'),
      ...writtenEvidence,
      description: requiredText(input.description, '双方确认的具体结果'), dispositions,withdrawnDraftLines,draftAllocations,draftGroups,
      refund: dispositions?.some(changesOriginalPurchase) && po.paidCents > 0 ? {
        status: 'pending_review', paidCents: po.paidCents, responsibleActor: actor.id,
        followup: requiredText(input.refundFollowup, '原付款与未决退款的后续核对安排'),
      } : null,
      revisedTerms };
  }
  throw new PurchaseError('无法识别的采购操作', 400);
}

function supplyEvidenceFor(po: PO, operation: ReturnType<typeof actionDetails>
  | Awaited<ReturnType<typeof previewCommitment> | ReturnType<typeof reviewSupplierPaymentIssue> | ReturnType<typeof correctSupplierPaymentAttribution>>) {
  if (operation.action === 'approve' || operation.action === 'approve_lead_time') return po.lines;
  if (operation.action === 'reapprove_purchase') return operation.execution.lines;
  if (operation.action === 'review_legacy_approval' || operation.action === 'resolve_change') {
    const edits = operation.action === 'review_legacy_approval' ? operation.checkedTerms : operation.revisedTerms ?? [];
    const originals = edits.map(edit => ({ source: po.lines.find(line => line.orderItemId === edit.orderItemId)!.source, terms: edit.terms }));
    const replacements = operation.action === 'resolve_change' ? (operation.dispositions ?? []).flatMap(row => row.replacement ? [row.replacement] : []) : [];
    const allocations = operation.action === 'resolve_change' ? (operation.draftAllocations ?? []).flatMap(row=>
      row.moved ? [row.retained,row.moved] : [row.retained]) : [];
    return [...originals, ...replacements, ...allocations];
  }
  return [];
}

async function prepareCoordinationEvidence(
  tx: Db, po: PO, input: PurchaseActionInput, details: Extract<ReturnType<typeof actionDetails>, { action: 'resolve_change' }>,
) {
  const { orderId, purchaseOrderId } = input;
  const { supplierSha256 } = details;
  let { customerSha256 } = details;
  const effects: DecisionEffect[] = details.dispositions?.map(row=>({ ...row, document:input.dispositions?.find(source=>
    source.orderItemId===row.orderItemId && (source.shortfallId??source.forwardingLossId)===row.shortfallId) })) ?? [];
  if (details.outcome==='revised_terms') {
    for (const edit of details.revisedTerms ?? []) {
      const prior = po.lines.find(row=>row.orderItemId===edit.orderItemId);
      if (!prior?.replacementId || !decisionTermsChanged(prior.source,prior.terms,edit.terms)) continue;
      effects.push({orderItemId:edit.orderItemId,quantity:prior.source.quantity,outcome:'reconfirm_terms',
        replacement:{source:prior.source,terms:edit.terms}});
    }
    for (const split of details.draftAllocations ?? []) {
      if (!split.moved) continue;
      effects.push({orderItemId:split.orderItemId,quantity:split.quantity,outcome:'reconfirm_terms',replacement:split.moved});
    }
  } else if (!details.dispositions && customerSha256 && (supplierSha256 || details.withdrawnDraftLines || details.draftAllocations)) {
    const outcome = details.outcome === 'original_terms' ? 'continue_contract' : 'decline_preparation';
    effects.push(...incidentLineTotals(details.incidentProgress.handled).map(line => ({...line,outcome})));
  }
  for (const split of details.draftAllocations ?? []) {
    const prior = po.lines.find(row=>row.orderItemId===split.orderItemId)!;
    const originalTerms = decisionMaterialTerms({source:prior.source,terms:prior.terms});
    if (!split.customerDecision && pricingContentHash(originalTerms)===pricingContentHash(decisionMaterialTerms(split.retained))) continue;
    effects.push({orderItemId:split.orderItemId,quantity:split.retained.source.quantity,outcome:'reconfirm_terms',replacement:split.retained,
      customerDecision:split.customerDecision,document:input.retainedDraftTerms?.find(row=>row.orderItemId===split.orderItemId)});
  }
  if (effects.length && (details.draftAllocations || details.outcome==='revised_terms')) {
    customerSha256 = documentSha256(input.customerSha256,'替代条件变更后客户同意的书证摘要');
  }
  if (!effects.length) return { ...details, decisionDocuments: undefined };
  const decisionDocuments = await previewDecisionDocuments(tx, { orderId,purchaseOrderId,supplierSha256,customerSha256,effects,
    documents: details.dispositions ? [] : input.decisionDocumentLines ?? [],
  });
  return { ...details,customerSha256,decisionDocuments };
}

export async function previewPurchaseAction(
  tx: Db,
  input: PurchaseActionInput,
  actor: PurchaseActor,
  internalOptions?: PurchaseInternalOptions,
) {
  const view = await purchaseWorkspace(tx, input.orderId);
  const po = view.orders.find(order => order.id === input.purchaseOrderId);
  if (!po) conflict();
  requiredText(input.requestId, '操作编号');
  const validateDemand = input.action === 'approve' || input.action === 'approve_lead_time' || input.action === 'reapprove_purchase'
    || !po.orderedBefore && (input.action === 'approve_remaining' || input.action === 'record_payment' && !input.paymentIssueId);
  const commitment = input.action === 'register_order' || input.action === 'record_late_order_exception';
  const validateSource = validateDemand || input.action === 'register_order' || input.action === 'review_legacy_approval';
  const original = validateSource || commitment || input.action === 'resolve_change' ? await loadPurchaseOrderSource(tx, input.orderId) : null;
  const currentLines = original ? await loadPurchaseLines(tx, original) : [];
  const remaining = original ? remainingDemand(original) : new Map<string, number>();
  const details = input.action === 'correct_payment_attribution' ? await correctSupplierPaymentAttribution(tx, view, po, input, actor)
    : input.action === 'review_payment_exception' ? await reviewSupplierPaymentIssue(tx, view, po, input, actor)
    : commitment ? await previewCommitment(tx, original!, view, po, input, actor) : actionDetails(view, po, input, currentLines, remaining, actor, internalOptions);
  const operation = details.action === 'resolve_change'
    ? await prepareCoordinationEvidence(tx, po, input, details)
    : details;
  if (operation.action === 'correct_payment_attribution') {
    await assertUnusedSupplierPayment(tx, operation.paymentEvidence, operation.source.paymentId, operation.paymentIssueId);
  } else if (operation.action === 'record_payment' || operation.action === 'review_payment_time' || operation.action === 'record_payment_exception') {
    await assertUnusedSupplierPayment(tx, operation.paymentEvidence,
      'sourcePaymentId' in operation ? operation.sourcePaymentId : undefined, 'paymentIssueId' in operation ? operation.paymentIssueId : undefined);
  }
  if (operation.action === 'record_payment_exception' && operation.sourcePaymentId
    && po.paymentExceptions.some(row => !row.postingId && row.purchaseOrderId === po.id
      && row.original.sourcePaymentId === operation.sourcePaymentId)) {
    throw new PurchaseError('这笔已记实付已有原付款待核记录，请在原待办继续');
  }
  await assertSupplierDocumentScopes(tx, supplyEvidenceFor(po, operation), operation.action === 'reapprove_purchase'
    ? { restoredLines: operation.documentScopes } : undefined);
  const scoped = operation.action === 'register_order' ? operation.execution.lines
    : operation.action === 'approve_remaining' ? operation.scope.lines
    : operation.action === 'reapprove_purchase' ? operation.execution.lines
    : operation.action === 'record_payment' ? po.remainingScope?.lines : undefined;
  if (validateSource) assertFreshPurchaseSource(view, po, scoped, currentLines, remaining, validateDemand);
  const demand = validateDemand || input.action === 'resolve_change' ? [...remaining].map(([orderItemId, unshipped]) => ({
    orderItemId, unshipped, activeReplacements: activeReplacementQuantity(view, orderItemId), attributed: attributedQuantity(view, po.id, orderItemId),
    supplierDispatched: supplierDispatchQuantity(view, po.id, orderItemId),
  })) : undefined;
  const preview = { actorId: actor.id, actorEmail: actor.email, requestId: input.requestId, orderId: view.orderId, purchaseOrderId: po.id,
    version: po.version, totalCents: po.totalCents, paidCents: po.paidCents, lines: po.lines.map(line => ({
      orderItemId: line.orderItemId, source: line.source, terms: line.terms, revision: line.revision,
      fromPurchaseOrderId: line.fromPurchaseOrderId,
    })), eligibility: view.eligibility, funding: { termsVersion: view.startReview.termsVersion, plan: view.startReview.plan }, demand, operation };
  return { snapshot: preview, actionHash: pricingContentHash(preview) };
}

async function applyLineEdits(
  tx: Db, orderId: string, po: PO, actor: PurchaseActor, edits: LineEdit[], plan: ReturnType<typeof regroupDraftLines>,
) {
  const targets = new Map<string,string>();
  for (const key of new Set(plan.moves.map(row=>row.groupKey))) {
    const draft = await createDraft(tx,orderId,pricingContentHash({revisedFrom:po.id,revision:po.revision,group:key}));
    if (draft.committed) conflict();
    targets.set(key,draft.id);
  }
  const moved = plan.moves.map(row=>({orderItemId:row.orderItemId,purchaseOrderId:targets.get(row.groupKey)!}));
  for (const edit of edits) {
    const line = po.lines.find(row => row.orderItemId === edit.orderItemId)!;
    const terms = attestPurchaseTerms(edit.terms, line.source, actor, true);
    if (missingPurchaseTerms(terms, line.source).length) conflict();
    const target = moved.find(row=>row.orderItemId===line.orderItemId)?.purchaseOrderId ?? po.id;
    const changed = line.replacementId
      ? await tx.$executeRaw`UPDATE PurchaseReplacementLine SET terms=${JSON.stringify(terms)},ownerId=${actor.id},purchaseOrderId=${target},
        revision=revision+1,updatedAt=${now()} WHERE id=${line.replacementId} AND purchaseOrderId=${po.id} AND revision=${line.revision}`
      : await tx.$executeRaw`UPDATE PurchaseRequirement SET terms=${JSON.stringify(terms)},ownerId=${actor.id},purchaseOrderId=${target},
        revision=revision+1,updatedAt=${now()} WHERE orderItemId=${line.orderItemId} AND purchaseOrderId=${po.id} AND revision=${line.revision}`;
    if (changed !== 1) conflict();
  }
  return moved;
}

async function prepareSplitDrafts(tx: Db, orderId: string, po: PO, actor: PurchaseActor, allocations: NonNullable<ReturnType<typeof splitDraftAllocations>>) {
  const targets = new Map<string,string>();
  const moved = [];
  for (const split of allocations) {
    const retained = attestPurchaseTerms(split.retained.terms,split.retained.source,actor,true);
    const changed = await tx.$executeRaw`UPDATE PurchaseReplacementLine
      SET source=${JSON.stringify(split.retained.source)},terms=${JSON.stringify(retained)},quantity=${split.retained.source.quantity},
        ownerId=${actor.id},revision=revision+1,updatedAt=${now()}
      WHERE id=${split.replacementId} AND purchaseOrderId=${po.id} AND authorizationId=${split.authorizationId} AND revision=${split.revision}`;
    if (changed!==1) conflict();
    if (!split.moved) continue;
    const key = group(split.moved.terms);
    let purchaseOrderId = targets.get(key);
    if (!purchaseOrderId) {
      const target = await createDraft(tx,orderId,pricingContentHash({splitFrom:po.id,revision:po.revision,group:key}));
      if (target.committed) conflict();
      purchaseOrderId = target.id;
      targets.set(key,purchaseOrderId);
    }
    moved.push({id:randomUUID(),orderItemId:split.orderItemId,purchaseOrderId,fromPurchaseOrderId:split.fromPurchaseOrderId,
      source:split.moved.source,terms:attestPurchaseTerms(split.moved.terms,split.moved.source,actor,true)});
  }
  return moved;
}

async function recordSplitDrafts(tx: Db, orderId: string, authorizationId: string, actor: PurchaseActor,
  rows: Awaited<ReturnType<typeof prepareSplitDrafts>>,
) {
  for (const row of rows) {
    const stamp = now();
    await tx.$executeRaw`INSERT INTO PurchaseReplacementLine
      (id,orderId,orderItemId,fromPurchaseOrderId,purchaseOrderId,authorizationId,quantity,ownerId,source,terms,revision,createdAt,updatedAt)
      VALUES (${row.id},${orderId},${row.orderItemId},${row.fromPurchaseOrderId},${row.purchaseOrderId},${authorizationId},${row.source.quantity},
        ${actor.id},${JSON.stringify(row.source)},${JSON.stringify(row.terms)},1,${stamp},${stamp})`;
  }
}

async function createReplacements(tx: Db, orderId: string, fromPurchaseOrderId: string, authorizationId: string, actor: PurchaseActor, dispositions: Disposition[]) {
  for (const disposition of dispositions) {
    if (!disposition.replacement) continue;
    const { source } = disposition.replacement;
    const terms = attestPurchaseTerms(disposition.replacement.terms, source, actor, true);
    if (missingPurchaseTerms(terms, source).length) conflict();
    const key = pricingContentHash({ group: group(terms), fromPurchaseOrderId, authorizationId });
    const draft = await createDraft(tx, orderId, key);
    if (draft.committed) conflict();
    const stamp = now();
    await tx.$executeRaw`INSERT INTO PurchaseReplacementLine
      (id,orderId,orderItemId,fromPurchaseOrderId,purchaseOrderId,authorizationId,quantity,ownerId,source,terms,revision,createdAt,updatedAt)
      VALUES (${randomUUID()},${orderId},${disposition.orderItemId},${fromPurchaseOrderId},${draft.id},${authorizationId},
      ${disposition.quantity},${actor.id},${JSON.stringify(source)},${JSON.stringify(terms)},1,${stamp},${stamp})`;
  }
}

export async function applyPurchaseAction(
  tx: Db,
  input: PurchaseActionInput,
  actor: PurchaseActor,
  authorization?: PurchaseAuthorization,
  internalOptions?: PurchaseInternalOptions,
) {
  const requestKey = pricingContentHash({ orderId: input.orderId, purchaseOrderId: input.purchaseOrderId, requestId: requiredText(input.requestId, '操作编号') });
  const intent = pricingContentHash({ actorId: actor.id, input: { ...input, actionHash: undefined } });
  const prior = await findPurchaseActivityByRequest(tx, requestKey);
  if (prior) {
    if (prior.intent !== intent || prior.actionHash !== input.actionHash || !input.actionHash) conflict();
    return purchaseWorkspace(tx, input.orderId);
  }
  const { snapshot: preview, actionHash } = await previewPurchaseAction(tx, input, actor, internalOptions);
  if (input.actionHash !== actionHash) conflict();
  const view = await purchaseWorkspace(tx, input.orderId);
  const po = view.orders.find(row => row.id === input.purchaseOrderId)!;
  const op = preview.operation;
  if (op.action==='report_change' && 'shortfallRecovery' in op && op.shortfallRecovery) {
    const {purchaseFollowup,reviewEventId}=op.shortfallRecovery;
    await recordShortfallFollowup(tx,input.orderId,purchaseFollowup,reviewEventId,{
      reference:op.reference,description:op.description,responsibility:op.responsibility,
      occurredAt:purchaseFollowup.target.occurredAt,
    },actor,{requestKey,detail:{intent,actionHash,authorization,snapshot:preview}});
    return purchaseWorkspace(tx,input.orderId);
  }
  if (op.action !== 'resolve_change' || op.dispositions?.some(line => line.replacement)) {
    await assertSupplierDocumentScopes(tx, supplyEvidenceFor(po, op), {
      attestation: { orderId: input.orderId, purchaseOrderId: op.action === 'resolve_change' ? undefined : po.id, actor },
      restoredLines: op.action === 'reapprove_purchase' ? op.documentScopes : undefined,
    });
  }
  let status = po.status;
  let approvedHash = po.approvedHash;
  let groupKey: string | null = null;
  let draftTransfers: Array<{orderItemId:string;purchaseOrderId:string;quantity?:number}> | undefined;
  let splitDrafts: Awaited<ReturnType<typeof prepareSplitDrafts>> | undefined;
  if (op.action === 'approve') { status = 'approved'; approvedHash = po.contentHash; }
  if (op.action === 'approve_remaining') { status = po.orderedBefore ? 'ordered' : 'approved'; approvedHash = po.contentHash; }
  if ((op.action === 'correct_payment_attribution' || op.action === 'record_payment' && 'needsRemainingRecheck' in op)
    && op.needsRemainingRecheck && status === 'approved') status = 'on_hold';
  if (op.action === 'register_order' && status === 'approved') status = 'ordered';
  if (op.action === 'record_late_order_exception' && op.category === 'credit') status = 'on_hold';
  if (op.action === 'resolve_order_exception') {
    status = op.resolution === 'payable_verified' && !po.incidents.length && !op.remainingReviewPending && po.remaining.length
      ? 'ordered' : 'on_hold';
  }
  if (op.action === 'report_change') status = 'on_hold';
  if (op.action === 'review_change_scope' && op.reviewResult !== 'scope_confirmed'
    && !po.incidents.some(row=>row.id!==op.incidentId) && po.commitmentState !== 'pending'
    && po.commitmentState !== 'supplier_cancelled' && !po.needsRemainingReview) {
    status = po.orderedBefore ? 'ordered' : po.approvedHash===po.contentHash && po.ledger.some(isPurchaseApproval) ? 'approved' : 'draft';
    if (status==='draft') groupKey = pricingContentHash({resumedDraft:po.id,group:group(po.lines[0].terms)});
  }
  if (op.action === 'resolve_change') {
    const supplyPending = op.incidentProgress.outstanding.length > 0 || po.incidents.some(row=>row.id!==op.incidentId);
    if (op.outcome === 'original_terms' || op.dispositions?.every(line => !changesOriginalPurchase(line))) {
      if (supplyPending || po.commitmentState === 'pending' || po.needsRemainingReview) status = 'on_hold';
      else if (po.orderedBefore) status = 'ordered';
      else if (po.approvedHash === po.contentHash && po.ledger.some(isPurchaseApproval)) status = 'approved';
      else status = 'draft';
    }
    if (op.withdrawnDraftLines || op.revisedTerms || op.draftAllocations) {
      if (op.withdrawnDraftLines) for (const line of op.withdrawnDraftLines) {
        if (line.replacementId) continue;
        const changed = await tx.$executeRaw`UPDATE PurchaseRequirement SET purchaseOrderId=NULL,ownerId=${actor.id},
          revision=revision+1,updatedAt=${now()} WHERE purchaseOrderId=${po.id} AND orderItemId=${line.orderItemId} AND revision=${line.revision}`;
        if (changed !== 1) conflict();
      }
      if (op.revisedTerms && op.draftGroups) draftTransfers = await applyLineEdits(tx,input.orderId,po,actor,op.revisedTerms,op.draftGroups);
      const removed = (op.withdrawnDraftLines?.length ?? 0)+(draftTransfers?.length ?? 0);
      if (op.draftAllocations) {
        splitDrafts = await prepareSplitDrafts(tx,input.orderId,po,actor,op.draftAllocations);
        if (splitDrafts.length) draftTransfers = [...(draftTransfers ?? []),...splitDrafts.map(row=>({
          orderItemId:row.orderItemId,purchaseOrderId:row.purchaseOrderId,quantity:row.source.quantity,
        }))];
      }
      status = supplyPending ? 'on_hold' : po.lines.length===removed ? 'superseded' : 'draft';
      approvedHash = null;
    }
    if (status === 'draft') groupKey = pricingContentHash({resumedDraft:po.id,group:op.draftGroups?.retainedGroup ?? group(po.lines[0].terms)});
  }
  const referenceKey = op.action === 'correct_payment_attribution'
    ? pricingContentHash({ action: op.action, paymentId: op.source.paymentId })
    : op.action === 'record_payment'
    ? pricingContentHash({ action: op.action, bankTrace: op.paymentEvidence.traceKey })
    : op.action === 'register_order' || op.action === 'record_late_order_exception'
    ? pricingContentHash({ action: 'register_order', party: po.lines[0].terms.supplier, reference: op.reference })
    : undefined;
  if (referenceKey) {
    const existing = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM PurchaseActivity WHERE referenceKey=${referenceKey}`;
    if (existing.length) throw new PurchaseError('同一笔实际业务凭证已登记，请核对原记录');
  }
  const updated = await tx.$executeRaw`UPDATE PurchaseOrder SET status=${status},approvedHash=${approvedHash},
    groupKey=COALESCE(${groupKey},groupKey),revision=revision+1,updatedAt=${now()}
    WHERE id=${po.id} AND orderId=${input.orderId} AND revision=${po.revision}`;
  if (updated !== 1) conflict();
  if (op.action === 'correct_payment_attribution') {
    const moved = await tx.$executeRaw`UPDATE PurchaseOrder SET revision=revision+1,updatedAt=${now()}
      WHERE id=${op.source.purchaseOrderId} AND orderId=${op.source.orderId} AND revision=${op.source.revision}`;
    if (moved !== 1) conflict();
  }
  const authorizationId = await addPurchaseActivity(tx, { orderId: input.orderId, purchaseOrderId: po.id, action: op.action, actor,
    requestKey, referenceKey, amountCents: op.action === 'record_payment' ? op.amountCents : undefined,
    detail: { intent, actionHash, authorization, contentHash: po.contentHash, draftTransfers,
      customerPlanVersion: fundingVersion(view.startReview, view.startReview.plan, true),
      fundingTermsVersion: fundingVersion(view.startReview, op.action === 'review_legacy_approval' ? op.fundingPlan : view.startReview.plan), snapshot: preview } });
  if (op.action === 'resolve_change' && op.dispositions) {
    await createReplacements(tx, input.orderId, po.id, authorizationId, actor, op.dispositions);
  }
  if (splitDrafts?.length) await recordSplitDrafts(tx,input.orderId,authorizationId,actor,splitDrafts);
  return purchaseWorkspace(tx, input.orderId);
}
