import { promotionSkuKey } from '@/data/promotion-foundation';
import { searchPromotionPlan, type PreparedPromotionCandidate } from './promotion-plan-search';
import type { CatalogRuleFilter } from './cart-promotions/types';

/** Null means there is no valid ordinary price; the SKU must be covered in full. */
export type PromotionPlanSource = { sourceLineId: string; quantity: number; unitCents: number | null };
export type PromotionPlanLine = { productId: string; variantId: string | null; quantity: number; totalCents: number | null; ordinaryBands?: PromotionPlanSource[] };
export type SharedQuotaWitness = {
  groupId: string; ruleId: string;
  /** Verified cart qualifiers grant quota even when a separate activity prices them. */
  cartWide?: true;
  scope: CatalogRuleFilter & { eligibleBrand: string; eligibleTerms: string[]; eligibleExactTerms: string[]; eligibleNameIncludes: string[];
    minQuantity: number; selection: boolean; maxAddonsPerTrigger: number };
  qualifiers: Array<{ sourceLineId: string; productId: string; variantId: string | null; brand: string; catalogNumber: string; name: string; quantity: number;
    category?: string; subcategory?: string; spec?: string | null; hasProductPromotionalPrice?: boolean }>;
  selections: Array<{ sourceLineId: string; productId: string; variantId: string | null; quantity: number; perSelection: number }>;
  baselineSelections: Array<{ sourceLineId: string; productId: string; variantId: string | null; quantity: number; perSelection: number }>;
};
export type AddonSelectionWitness = {
  ruleId: string;
  selections: Array<{ sourceLineId: string; productId: string; variantId: string | null; quantity: number; perSelection: number }>;
};
export type QualifiedPlanCandidate = {
  promotionId: string;
  allocationId?: string;
  conflictGroupId?: string;
  /** Different rules may opt into the same offer. Their SKU and quota claims still compete. */
  conflictGroupOptionId?: string;
  sharedQuota?: SharedQuotaWitness;
  addonSelection?: AddonSelectionWitness;
  /** Additive per-SKU claims are combined back into one campaign allocation. */
  independent?: { order: number; omitLineRole?: true; activatesCampaign?: boolean; selectionOrder?: number[] };
  /** Opt-in qualifier sharing with a named fixed-price campaign. */
  fixedPriceCompanion?: { promotionId: string; qualifiers: string[] };
  /** Verified source rows that qualify the campaign, for presentation only. */
  qualifierSourceLineIds?: string[];
  qualified: boolean;
  /** SKU keys blocked from any other selected promotion, including qualifier use. */
  exclusiveKeys?: string[];
  /** A qualifier claim proves eligibility but does not consume or reprice that SKU. */
  lines: Array<{ productId: string; variantId: string | null; quantity: number; role?: 'benefit' | 'qualifier';
    totalAfterCents?: number; zeroPriceAuthorized?: boolean;
    priceBands?: Array<{ unitCents: number; quantity: number; source: 'ordinary' | 'promotion'; sourceLineId?: string }> }>;
};
export type PromotionPlan = { totalCents: number; promotionIds: string[]; allocationIds: string[] };

/** Exact bounded search over actual payable totals, never a fabricated missing-price baseline. */
export function solvePromotionPlan(cart: PromotionPlanLine[], candidates: QualifiedPlanCandidate[], maxNodes = 250000): PromotionPlan {
  const { totalCents, promotionIds, allocationIds } = solvePromotionPlanWithAssignments(cart, candidates, maxNodes);
  return { totalCents, promotionIds, allocationIds };
}

export function solvePromotionPlanWithAssignments(cart: PromotionPlanLine[], candidates: QualifiedPlanCandidate[],
  maxNodes = 250000, optionalCoverage?: ReadonlySet<string>) {
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 1) throw new Error('INVALID_PROMOTION_SOLVER_BUDGET');
  return preparePromotionPlan(cart, candidates).solve(optionalCoverage, undefined, maxNodes);
}

export function preparePromotionPlan(cart: PromotionPlanLine[], candidates: QualifiedPlanCandidate[]) {
  // Bound verification and index construction independently of search. Each
  // source, claim, witness and band is charged before it can expand an index.
  let validationWork = 0;
  const charge = (entries: number, characters = 0) => {
    validationWork += entries + Math.ceil(characters / 64);
    if (validationWork > 250000) throw new Error('PROMOTION_SOLVER_LIMIT');
  };
  charge(cart.length + candidates.length);
  const originals = new Map<string, PromotionPlanLine>();
  for (const line of cart) {
    charge(line.ordinaryBands?.length ?? 0, (line.productId?.length ?? 0) + (line.variantId?.length ?? 0));
    const key = promotionSkuKey(line);
    if (!line.productId || (line.variantId !== null && !line.variantId) || originals.has(key)
      || !Number.isSafeInteger(line.quantity) || line.quantity <= 0
      || (line.totalCents !== null && (!Number.isSafeInteger(line.totalCents) || line.totalCents <= 0))) throw new Error('INVALID_PROMOTION_PLAN_CART');
    if (line.ordinaryBands) {
      const ids = new Set<string>(); let count = 0; let total = BigInt(0); let missing = false;
      for (const band of line.ordinaryBands) {
        charge(1, band.sourceLineId?.length ?? 0);
        if (!band.sourceLineId || ids.has(band.sourceLineId) || !Number.isSafeInteger(band.quantity) || band.quantity <= 0
          || (band.unitCents !== null && (!Number.isSafeInteger(band.unitCents) || band.unitCents <= 0))) throw new Error('INVALID_PROMOTION_PLAN_CART');
        ids.add(band.sourceLineId); count += band.quantity;
        if (band.unitCents === null) missing = true; else total += BigInt(band.quantity) * BigInt(band.unitCents);
      }
      if (count !== line.quantity || total > BigInt(Number.MAX_SAFE_INTEGER)
        || (missing ? line.totalCents !== null : line.totalCents !== Number(total))) throw new Error('INVALID_PROMOTION_PLAN_CART');
    }
    originals.set(key, line);
  }
  const seenIds = new Set<string>();
  const eligible: PreparedPromotionCandidate[] = candidates.filter((candidate) => candidate.qualified).map((candidate) => {
    const allocationId = candidate.allocationId ?? candidate.promotionId;
    charge(candidate.lines.length + (candidate.exclusiveKeys?.length ?? 0),
      (candidate.promotionId?.length ?? 0) + (allocationId?.length ?? 0) + (candidate.conflictGroupId?.length ?? 0) + (candidate.conflictGroupOptionId?.length ?? 0));
    if (candidate.conflictGroupOptionId !== undefined && (!candidate.conflictGroupId || !candidate.conflictGroupOptionId
      || typeof candidate.conflictGroupOptionId !== 'string')) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const candidateKey = JSON.stringify([candidate.promotionId, allocationId]);
    if (!candidate.promotionId || !allocationId || seenIds.has(candidateKey) || !candidate.lines.length) throw new Error('INVALID_PROMOTION_CANDIDATE');
    seenIds.add(candidateKey);
    const claims = new Map<string, number>();
    const qualifiers = new Set<string>();
    for (const line of candidate.lines) {
      const key = promotionSkuKey(line); const original = originals.get(key);
      if (!original || claims.has(key) || qualifiers.has(key) || line.quantity !== original.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
      charge((line.priceBands?.length ?? 0) + (original.ordinaryBands?.length ?? 0), key.length);
      const role = line.role ?? 'benefit';
      if (original.ordinaryBands && line.priceBands) {
        const sources = new Map(original.ordinaryBands.map((band) => [band.sourceLineId, band]));
        const remaining = new Map(original.ordinaryBands.map((band) => [band.sourceLineId, band.quantity]));
        for (const band of line.priceBands) {
          const source = band.sourceLineId ? sources.get(band.sourceLineId) : undefined;
          if (!source || !Number.isSafeInteger(band.quantity) || band.quantity <= 0
            || (band.source === 'ordinary' && (source.unitCents === null || source.unitCents !== band.unitCents))
            || (source.unitCents === null && band.unitCents === 0 && !line.zeroPriceAuthorized)) throw new Error('INVALID_PROMOTION_CANDIDATE');
          const left = (remaining.get(source.sourceLineId) ?? 0) - band.quantity;
          if (left < 0) throw new Error('INVALID_PROMOTION_CANDIDATE');
          remaining.set(source.sourceLineId, left);
        }
        if ([...remaining.values()].some((value) => value !== 0)) throw new Error('INVALID_PROMOTION_CANDIDATE');
      } else if (original.ordinaryBands) throw new Error('INVALID_PROMOTION_CANDIDATE');
      if (role === 'qualifier') {
        if (line.zeroPriceAuthorized || original.totalCents === null
          || (line.totalAfterCents !== undefined && line.totalAfterCents !== original.totalCents)) throw new Error('INVALID_PROMOTION_CANDIDATE');
        if (line.priceBands) {
          let quantity = 0; let total = BigInt(0);
          for (const band of line.priceBands) {
            if (band.source !== 'ordinary' || !Number.isSafeInteger(band.quantity) || band.quantity <= 0
              || !Number.isSafeInteger(band.unitCents) || band.unitCents < 0
              || (band.sourceLineId !== undefined && (typeof band.sourceLineId !== 'string' || band.sourceLineId.length > 80))
              || (!original.ordinaryBands && BigInt(band.unitCents) * BigInt(original.quantity) !== BigInt(original.totalCents))) throw new Error('INVALID_PROMOTION_CANDIDATE');
            quantity += band.quantity;
            if (!Number.isSafeInteger(quantity)) throw new Error('INVALID_PROMOTION_CANDIDATE');
            total += BigInt(band.unitCents) * BigInt(band.quantity);
          }
          if (quantity !== original.quantity || total !== BigInt(original.totalCents)) throw new Error('INVALID_PROMOTION_CANDIDATE');
        }
        qualifiers.add(key);
        claims.set(key, original.totalCents);
        continue;
      }
      if (!Number.isSafeInteger(line.totalAfterCents) || line.totalAfterCents! < 0
        || (original.totalCents === null && line.totalAfterCents === 0 && line.zeroPriceAuthorized !== true)) throw new Error('INVALID_PROMOTION_CANDIDATE');
      if (line.priceBands) {
        let quantity = 0; let total = BigInt(0);
        for (const band of line.priceBands) {
          if (!Number.isSafeInteger(band.quantity) || band.quantity <= 0 || !Number.isSafeInteger(band.unitCents) || band.unitCents < 0
            || (band.source !== 'ordinary' && band.source !== 'promotion')
            || (band.sourceLineId !== undefined && (typeof band.sourceLineId !== 'string' || band.sourceLineId.length > 80))
            || (original.totalCents === null && !original.ordinaryBands && band.source === 'ordinary')) throw new Error('INVALID_PROMOTION_CANDIDATE');
          quantity += band.quantity;
          if (!Number.isSafeInteger(quantity)) throw new Error('INVALID_PROMOTION_CANDIDATE');
          total += BigInt(band.quantity) * BigInt(band.unitCents);
        }
        if (quantity !== line.quantity || total !== BigInt(line.totalAfterCents!)) throw new Error('INVALID_PROMOTION_CANDIDATE');
      }
      claims.set(key, line.totalAfterCents!);
    }
    if (!claims.size) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const exclusiveKeys = new Set(candidate.exclusiveKeys ?? []);
    if ([...exclusiveKeys].some((key) => !originals.has(key))) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const selectedAddon = candidate.addonSelection;
    charge(selectedAddon?.selections?.length ?? 0);
    if (selectedAddon && (!selectedAddon.ruleId || selectedAddon.ruleId !== candidate.promotionId || !Array.isArray(selectedAddon.selections)
      || selectedAddon.selections.some((line) => !line.sourceLineId || !claims.has(promotionSkuKey(line))
        || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.perSelection) || line.perSelection < 1))) {
      throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    const quota = candidate.sharedQuota;
    if (quota) {
      const s = quota.scope;
      charge((quota.qualifiers?.length ?? 0) + (quota.selections?.length ?? 0) + (quota.baselineSelections?.length ?? 0)
        + (s.eligibleTerms?.length ?? 0) + (s.eligibleExactTerms?.length ?? 0) + (s.eligibleNameIncludes?.length ?? 0), quota.groupId?.length ?? 0);
      for (const line of quota.qualifiers ?? []) {
        charge(1, (line.sourceLineId?.length ?? 0) + (line.productId?.length ?? 0) + (line.variantId?.length ?? 0)
          + (line.brand?.length ?? 0) + (line.catalogNumber?.length ?? 0) + (line.name?.length ?? 0)
          + (line.category?.length ?? 0) + (line.subcategory?.length ?? 0) + (line.spec?.length ?? 0));
      }
      for (const key of ['allowedCategories', 'allowedSubcategories', 'excludeCategories', 'excludeSubcategories', 'allowedSpecs',
        'excludeSpecs', 'nameIncludes', 'nameIncludesAny', 'excludeNameIncludes', 'excludeExactTerms', 'excludeTermPrefixes'] as const) {
        const terms = s[key];
        if (terms === undefined) continue;
        if (!Array.isArray(terms)) throw new Error('INVALID_PROMOTION_CANDIDATE');
        charge(terms.length);
        for (const term of terms) {
          if (typeof term !== 'string') throw new Error('INVALID_PROMOTION_CANDIDATE');
          charge(1, term.length);
        }
      }
      for (const term of [...(s.eligibleTerms ?? []), ...(s.eligibleExactTerms ?? []), ...(s.eligibleNameIncludes ?? [])]) {
        charge(1, term?.length ?? 0);
      }
      if (!quota.groupId || !quota.ruleId || typeof s.eligibleBrand !== 'string' || !Number.isSafeInteger(s.minQuantity) || s.minQuantity < 1
        || !Number.isSafeInteger(s.maxAddonsPerTrigger) || s.maxAddonsPerTrigger < 1 || typeof s.selection !== 'boolean'
        || ![s.eligibleTerms, s.eligibleExactTerms, s.eligibleNameIncludes].every((values) => Array.isArray(values) && values.every((value) => typeof value === 'string'))
        || quota.qualifiers.some((line) => !line.sourceLineId || !(quota.cartWide ? originals : claims).has(promotionSkuKey(line))
          || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)
        || quota.selections.some((line) => !line.sourceLineId || !claims.has(promotionSkuKey(line))
          || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)
        || quota.selections.some((line) => !Number.isSafeInteger(line.perSelection) || line.perSelection < 1)) throw new Error('INVALID_PROMOTION_CANDIDATE');
      if (!Array.isArray(quota.baselineSelections) || quota.baselineSelections.some((line) => !line.sourceLineId || !line.productId
        || !Number.isSafeInteger(line.quantity) || line.quantity <= 0 || !Number.isSafeInteger(line.perSelection) || line.perSelection < 1)) throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    const companion = candidate.fixedPriceCompanion;
    charge(companion?.qualifiers.length ?? 0, companion?.promotionId.length ?? 0);
    if (companion && (!selectedAddon?.selections.length || quota || !companion.promotionId
      || companion.promotionId === candidate.promotionId || !Array.isArray(companion.qualifiers) || !companion.qualifiers.length
      || new Set(companion.qualifiers).size !== companion.qualifiers.length
      || companion.qualifiers.some((key) => !qualifiers.has(key) || selectedAddon.selections.some((line) => promotionSkuKey(line) === key)))) {
      throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    if (candidate.independent && (!Number.isSafeInteger(candidate.independent.order) || candidate.independent.order < 0
      || claims.size !== 1 || qualifiers.size || companion || (quota && !quota.cartWide) || (selectedAddon && !quota?.cartWide)
      || (candidate.independent.selectionOrder && (candidate.independent.selectionOrder.length !== selectedAddon?.selections.length
        || candidate.independent.selectionOrder.some((order) => !Number.isSafeInteger(order) || order < 0))))) {
      throw new Error('INVALID_PROMOTION_CANDIDATE');
    }
    return { source: candidate, id: candidate.promotionId, conflictGroupId: candidate.conflictGroupId ?? candidate.promotionId,
      allocationId, candidateKey, claims, qualifiers, exclusiveKeys };
  });
  return {
    cart: originals,
    candidates: eligible,
    solve(optionalCoverage?: ReadonlySet<string>, excluded?: ReadonlySet<string>, maxNodes = 250000) {
      const active = excluded?.size ? eligible.filter((candidate) => !excluded.has(candidate.id)) : eligible;
      return searchPromotionPlan(originals, active, maxNodes, optionalCoverage);
    },
  };
}
