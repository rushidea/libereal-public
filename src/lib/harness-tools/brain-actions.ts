import type { BrainDomain } from './brain-contract';

type Risk = 'L2_AUTO_DRAFT' | 'L3_HUMAN_APPROVAL';
function action<D extends BrainDomain, C extends string>(domain: D, actionCode: C, riskTier: Risk) {
  const requiresApproval = riskTier === 'L3_HUMAN_APPROVAL';
  return { domain, actionCode, riskTier, requiresApproval, requiresYubikeyApproval: requiresApproval,
    phase3WriteReady: false as const, executableNow: false as const };
}

export const brainDraftActions = [
  action('inquiry', 'prepare_quote_draft', 'L2_AUTO_DRAFT'),
  action('inquiry', 'prepare_supplier_review', 'L2_AUTO_DRAFT'),
  action('pricing', 'preview_pricing_impact', 'L2_AUTO_DRAFT'),
  action('order', 'prepare_merchant_approval', 'L3_HUMAN_APPROVAL'),
  action('purchase', 'prepare_purchase_order', 'L2_AUTO_DRAFT'),
  action('purchase', 'prepare_supplier_payment', 'L3_HUMAN_APPROVAL'),
  action('purchase', 'prepare_supply_change', 'L3_HUMAN_APPROVAL'),
  action('fulfillment', 'prepare_fulfillment_event', 'L2_AUTO_DRAFT'),
  action('finance', 'prepare_finance_action', 'L3_HUMAN_APPROVAL'),
  action('after_sale', 'prepare_after_sale_action', 'L3_HUMAN_APPROVAL'),
] as const;
export type BrainDraftAction = typeof brainDraftActions[number];
export type BrainDraftActionCode = BrainDraftAction['actionCode'];
export type BrainSubjectKind = 'order' | 'inquiry';
export function draftActionsForDomains(domains: readonly BrainDomain[]) {
  return brainDraftActions.filter(action => domains.includes(action.domain));
}
