import type { AfterSaleIssue } from '@/lib/after-sale-options';
import type { InquiryFeedbackType } from '@/lib/inquiry-feedback';
import type { InquiryStatus } from '@/lib/inquiry-status';
import type { OrderStatus } from '@/lib/order-domain';
import type { HarnessEnvironment, MonitorRegion } from './auth';

export const inquiryStages = ['inquiry', 'pricing', 'awaiting_customer', 'converted'] as const;
export const orderStages = ['order', 'purchase', 'fulfillment', 'finance', 'after_sale', 'completed'] as const;
export const brainDomains = ['inquiry', 'pricing', 'order', 'purchase', 'fulfillment', 'finance', 'after_sale'] as const;
export type InquiryStage = typeof inquiryStages[number];
export type OrderStage = typeof orderStages[number];
export type BrainStage = InquiryStage | OrderStage;
export type BrainDomain = typeof brainDomains[number];
export type QueueKind = 'all' | 'inquiry' | 'order';
export type BrainEnvelope<T> = { ok: true; schemaVersion: 1; environment: HarnessEnvironment; region: MonitorRegion; readAt: string } & T;
export type AttentionFlag = 'overdue' | 'human_review' | 'missing_quote' | 'customer_feedback' | 'after_sale_open';
export type BrainCounts = Record<BrainDomain, { active: number; overdue: number }>;
export type StageSummary = Record<'order' | 'purchase' | 'fulfillment' | 'finance' | 'afterSale', { count: number; pending: boolean }>;
export interface InquiryQueueRow {
  inquiryId: string; status: InquiryStatus | 'unknown'; stage: InquiryStage; convertedOrderId: string | null;
  itemCount: number; updatedAt: string; attentionFlags: AttentionFlag[]; objectVersion: string; summary: string;
}
export interface OrderQueueRow {
  orderId: string; sourceInquiryId: string | null; status: OrderStatus | 'unknown'; currentStage: OrderStage;
  stageSummary: StageSummary; afterSaleCount: number; updatedAt: string; attentionFlags: AttentionFlag[];
  objectVersion: string; summary: string;
}
export interface BrainQueue {
  inquiries: InquiryQueueRow[]; orders: OrderQueueRow[]; counts: BrainCounts; nextCursor: string | null;
}
export const brainActionCodes = ['review_inquiry', 'review_pricing', 'review_merchant_approval', 'review_purchase_preparation',
  'review_fulfillment_event', 'review_finance_action', 'review_after_sale'] as const;
export interface BrainAction {
  domain: BrainDomain; code: typeof brainActionCodes[number]; phase: 2 | 3; requiresApproval: boolean; enabled: false;
}
export const quoteStatuses = ['draft', 'sent', 'superseded', 'accepted', 'expired', 'declined'] as const;
export const supplierEvidenceStatuses = ['not_prepared', 'awaiting_human', 'succeeded', 'expired', 'source_changed', 'failed', 'unavailable'] as const;
export const financeInvoiceStatuses = ['unplanned', 'not_issued', 'correction_pending', 'partial', 'complete'] as const;
export const creditCheckStatuses = ['not_applicable', 'requires_review', 'sufficient', 'not_evaluated'] as const;
export const customerSaleStates = ['reported', 'reviewing', 'awaiting_technical', 'awaiting_customer', 'awaiting_fulfillment',
  'awaiting_invoice', 'awaiting_invoice_reissue', 'awaiting_refund', 'refund_prepared', 'refund_approved',
  'refund_followup', 'awaiting_close', 'closed'] as const;
export const supplierSaleStates = ['unreviewed', 'following', 'no_claim', 'resolved'] as const;
export const agingKeys = ['not_started', 'current', 'overdue-0-30', 'overdue-31-60', 'overdue-61-90', 'overdue-90+', 'principal-review'] as const;
export type EnumValue<T extends readonly string[]> = T[number] | 'unknown';
export interface BrainInquiryChain {
  inquiryId: string; currentStage: InquiryStage; convertedOrderId: string | null; convertedOrderIds: string[]; objectVersion: string;
  inquiry: { status: InquiryQueueRow['status']; itemCount: number; createdAt: string; updatedAt: string; archived: boolean };
  feedback: { count: number; pendingCount: number; resolvedCount: number; ignoredCount: number; types: Record<InquiryFeedbackType | 'unknown', number> };
  supplierEvidence: { count: number; entries: { status: EnumValue<typeof supplierEvidenceStatuses>; quantity: number | null;
    quote: { currency: 'CNY'; supplierUnitPrice: number; customerUnitPrice: number; taxBasis: 'included' | 'excluded'; validUntil: string } | null }[] };
  pricing: { currency: 'CNY' | null; itemCount: number; unresolvedPricing: boolean; activeQuoteVersion: number | null;
    quoteStatus: EnumValue<typeof quoteStatuses> | null; subtotal: number | null };
  availableActions: BrainAction[];
}
export interface BrainOrderChain {
  orderId: string; sourceInquiryId: string | null; currentStage: OrderStage; objectVersion: string;
  sourceInquiry: { inquiryId: string; status: InquiryQueueRow['status']; itemCount: number } | null;
  stages: {
    order: { orderStatus: OrderQueueRow['status']; currency: 'CNY'; totalAmount: number; itemCount: number;
      creditCheckStatus: EnumValue<typeof creditCheckStatuses>; readyForMerchantReview: boolean };
    purchase: { orderStatus: OrderQueueRow['status']; requirementCount: number; purchaseOrderCount: number;
      pendingApprovalCount: number; supplyExceptionCount: number };
    fulfillment: { orderStatus: OrderQueueRow['status']; packageCount: number; directShipmentCount: number;
      warehouseReceiptCount: number; signedDeliveryCount: number; carrierNoticeCount: number };
    finance: { currency: 'CNY'; receivableTotal: number | null; allocatedAmount: number; unallocatedAmount: number | null;
      invoiceStatus: EnumValue<typeof financeInvoiceStatuses>; supplierPayablePending: number | null; pendingInvoiceFollowups: number };
    afterSale: { count: number; state: 'none' | 'present'; cases: { caseId: string; caseStatus: EnumValue<typeof customerSaleStates>;
      supplierState: EnumValue<typeof supplierSaleStates>; caseType: AfterSaleIssue | 'refund_after_return' | null; returnPackageReceived: boolean; quantity: number; revision: number; reportedAt: string }[] };
  };
  availableActions: BrainAction[];
}
export interface BrainOverview {
  analytics: { currency: 'CNY'; pendingInquiries: number; overdueInquiries: number; pendingOrders: number; overdueOrders: number;
    newCustomersMonth: number; revenueToday: number; revenue30d: { date: string; amount: number }[];
    inquiryCounts: { inquiries: number; quoted: number; ordered: number } };
  finance: { currency: 'CNY'; receivableAmount: number; receivableCount: number; receivableOverdueCount: number;
    attentionOrders: number; supplierDifferences: number; invoiceFollowups: number; aging: { key: typeof agingKeys[number]; amount: number; count: number }[] };
  promotions: { activeCount: number; scheduledCount: number; pausedCount: number; draftCount: number; endedCount: number };
}
