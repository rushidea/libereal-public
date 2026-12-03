import { createHash } from 'node:crypto';
import type { CandidateCartLine } from '@/lib/promotion-candidate-enumerator';
import { findPromotionExclusionProposals } from '@/lib/promotion-plan-search';
import type { prepareUnifiedPromotionPricing } from '@/lib/unified-promotion-pricing';
import type { AppliedCartPromotionGroup, CartLinePromotion, CartPricingView, CartPromotionPlan } from './cart-pricing-view';
import { isPromotionPreferenceId, MAX_PROMOTION_EXCLUSIONS, PROMOTION_PREFERENCE_UNAVAILABLE } from './promotion-preference';

type PreparedPricing = ReturnType<typeof prepareUnifiedPromotionPricing>;
type PricingPlan = ReturnType<PreparedPricing['solve']>;
type Activity = { name: string; sharedQuotaGroup?: string };
type PlanView = {
  linePromotions: CartLinePromotion[][];
  appliedGroups: AppliedCartPromotionGroup[];
  coverageByPromotion: Map<string, Set<number>>;
  markedAllocations: string;
};

function projectPlan(plan: PricingPlan, lines: CandidateCartLine[], activities: ReadonlyMap<string, Activity>, markedSources: ReadonlySet<string>): PlanView {
  const sources = new Map(lines.map((line, index) => [line.sourceLineId!, { index, ordinary: line.unitPriceCents }]));
  const rows = lines.map(() => new Map<string, CartLinePromotion>());
  const marked: string[] = [];
  const coverageByPromotion = new Map<string, Set<number>>();
  const activity = (id: string) => activities.get(id) ?? { name: '促销活动' };
  for (const line of plan.pricing.lines) {
    for (const band of line.priceBands ?? []) {
      const source = sources.get(band.sourceLineId!);
      if (!source) throw new Error('INVALID_PROMOTION_PLAN');
      const id = band.source === 'promotion' ? line.promotionId : null;
      if (markedSources.has(band.sourceLineId!)) marked.push(JSON.stringify([band.sourceLineId, id, band.quantity, band.unitCents]));
      if (!id) continue;
      if (source.ordinary === null) {
        const covered = coverageByPromotion.get(id) ?? new Set<number>();
        covered.add(source.index);
        coverageByPromotion.set(id, covered);
      }
      const delta = source.ordinary === null ? 0 : (source.ordinary - band.unitCents) * band.quantity;
      const savedCents = (rows[source.index].get(id)?.savedCents ?? 0) + delta;
      if (!Number.isSafeInteger(savedCents)) throw new Error('INVALID_PROMOTION_AMOUNT');
      rows[source.index].set(id, { id, ...activity(id), role: 'benefit', savedCents });
    }
  }
  const groups = new Map<string, AppliedCartPromotionGroup>();
  rows.forEach((entries, index) => {
    for (const { id, savedCents } of entries.values()) {
      if (savedCents === 0 && lines[index].unitPriceCents !== null) {
        entries.delete(id);
        continue;
      }
      const group = groups.get(id) ?? { id, ...activity(id), savedCents: 0, lineIndices: [] };
      group.savedCents += savedCents;
      if (!Number.isSafeInteger(group.savedCents)) throw new Error('INVALID_PROMOTION_AMOUNT');
      group.lineIndices.push(index);
      groups.set(id, group);
    }
  });
  for (const candidate of plan.selected) {
    const group = groups.get(candidate.promotionId);
    for (const entry of candidate.addonSelection?.selections ?? []) {
      if (markedSources.has(entry.sourceLineId)) marked.push(JSON.stringify([entry.sourceLineId, candidate.promotionId, entry.quantity, entry.perSelection, 'selection']));
    }
    if (!group) continue;
    const qualifiers = new Set([
      ...(candidate.qualifierSourceLineIds ?? []),
      ...(candidate.sharedQuota?.qualifiers.map((entry) => entry.sourceLineId) ?? []),
    ]);
    for (const sourceId of qualifiers) {
      const index = sources.get(sourceId)?.index;
      if (index === undefined || rows[index].has(group.id)) continue;
      rows[index].set(group.id, { id: group.id, ...activity(group.id), role: 'qualifier', savedCents: 0 });
      group.lineIndices.push(index);
    }
    group.lineIndices.sort((a, b) => a - b);
  }
  return { linePromotions: rows.map((row) => [...row.values()]), appliedGroups: [...groups.values()],
    coverageByPromotion, markedAllocations: JSON.stringify(marked.sort()) };
}

function planOption(plan: PricingPlan, view: PlanView, excludedPromotionIds: string[], activities: ReadonlyMap<string, Activity>, targets: ReadonlySet<string>): CartPromotionPlan {
  const { totalCents, promotionIds } = plan.pricing;
  const promotionNames = promotionIds.map((id) => activities.get(id)?.name ?? '促销活动');
  const savedCents = view.appliedGroups.reduce((sum, group) => sum + group.savedCents, 0);
  if (!Number.isSafeInteger(savedCents)) throw new Error('INVALID_PROMOTION_AMOUNT');
  const targetNames = promotionIds.flatMap((id, index) => targets.has(id) ? [promotionNames[index]] : []);
  return {
    id: excludedPromotionIds.length ? createHash('sha256').update(JSON.stringify(excludedPromotionIds)).digest('hex') : 'default',
    label: excludedPromotionIds.length ? targetNames.join(' + ') : '最优价格方案',
    promotionIds, promotionNames, totalCents, savedCents, excludedPromotionIds,
  };
}

/** Reuse one set of verified candidates for every exact price calculation. */
export function selectCartPromotionPlan(pricing: PreparedPricing, best: PricingPlan, options: {
  lines: CandidateCartLine[];
  activities: ReadonlyMap<string, Activity>;
  lockedActivities: ReadonlySet<string>;
  markedSources: ReadonlySet<string>;
  optionalCoverage?: ReadonlySet<string>;
  excludedPromotionIds?: string[];
  includeCartView?: boolean;
}): { plan: PricingPlan; cartView?: CartPricingView } {
  const { activities, lines, lockedActivities, markedSources, includeCartView, optionalCoverage } = options;
  const requested = options.excludedPromotionIds ?? [];
  if (requested.some((id) => lockedActivities.has(id) || !pricing.candidates.some((entry) => entry.id === id))) {
    throw new Error(PROMOTION_PREFERENCE_UNAVAILABLE);
  }
  const requestedKey = JSON.stringify(requested);
  const bestView = projectPlan(best, lines, activities, markedSources);
  const initial = { plan: best, view: bestView, exclusions: [] as string[] };
  const queue = [initial];
  const attempts = new Set<string>();
  const allocations = new Set<string>([JSON.stringify([best.pricing.promotionIds, best.pricing.allocationIds])]);
  const lockedAllocations = new Map(best.selected.filter((entry) => lockedActivities.has(entry.promotionId))
    .map((entry) => [entry.promotionId, entry.allocationId]));
  const alternativePlans: CartPromotionPlan[] = [];
  let current = requested.length ? undefined : initial;

  for (const from of queue) {
    if (attempts.size >= 12 || alternativePlans.length >= 4) break;
    const previous = new Set(from.exclusions);
    const activeCandidates = previous.size ? pricing.candidates.filter((entry) => !previous.has(entry.id)) : pricing.candidates;
    const excludable = new Set(from.view.appliedGroups.flatMap(({ id, savedCents }) =>
      (savedCents > 0 || from.view.coverageByPromotion.has(id)) && isPromotionPreferenceId(id) && !lockedActivities.has(id) ? [id] : []));
    const proposals = findPromotionExclusionProposals(pricing.cart, activeCandidates, from.plan.selectedChoices, excludable, MAX_PROMOTION_EXCLUSIONS);
    for (const { excludedPromotionIds, targets } of proposals.values()) {
      if (attempts.size >= 12 || alternativePlans.length >= 4) break;
      const exclusions = [...previous, ...excludedPromotionIds].sort();
      if (exclusions.length > MAX_PROMOTION_EXCLUSIONS) continue;
      const key = JSON.stringify(exclusions);
      if (attempts.has(key)) continue;
      attempts.add(key);
      try {
        const plan = pricing.solve(optionalCoverage, new Set(exclusions), 12000);
        if (plan.omitted.size !== best.omitted.size || [...plan.omitted].some((sku) => !best.omitted.has(sku))) continue;
        if ([...lockedAllocations].some(([id, allocation]) =>
          !plan.selected.some((entry) => entry.promotionId === id && entry.allocationId === allocation))) continue;
        const view = projectPlan(plan, lines, activities, markedSources);
        if (view.markedAllocations !== bestView.markedAllocations) continue;
        const gains = new Set(view.appliedGroups.flatMap((group) => {
          if (!targets.has(group.id)) return [];
          const previousGroup = from.view.appliedGroups.find((entry) => entry.id === group.id);
          const previousCoverage = from.view.coverageByPromotion.get(group.id);
          const gainsCoverage = [...(view.coverageByPromotion.get(group.id) ?? [])]
            .some((index) => !previousCoverage?.has(index));
          return group.savedCents > (previousGroup?.savedCents ?? 0) || gainsCoverage ? [group.id] : [];
        }));
        if (!gains.size) continue;
        const allocation = JSON.stringify([plan.pricing.promotionIds, plan.pricing.allocationIds]);
        if (allocations.has(allocation)) continue;
        const option = planOption(plan, view, exclusions, activities, gains);
        const alternate = { plan, view, exclusions };
        allocations.add(allocation);
        queue.push(alternate);
        alternativePlans.push(option);
        // Checkout accepts exactly the same bounded set that cart can offer.
        if (key === requestedKey) {
          current = alternate;
          if (!includeCartView) return { plan };
        }
      } catch {
        // A bounded exploratory calculation must never replace the exact default.
      }
    }
  }
  if (!current) throw new Error(PROMOTION_PREFERENCE_UNAVAILABLE);
  if (!includeCartView) return { plan: current.plan };
  const available = alternativePlans.filter((option) => JSON.stringify(option.excludedPromotionIds) !== requestedKey);
  available.sort((a, b) => a.totalCents - b.totalCents);
  if (requested.length) available.unshift(planOption(best, bestView, [], activities, new Set()));
  return { plan: current.plan, cartView: {
    linePromotions: current.view.linePromotions, appliedGroups: current.view.appliedGroups, alternativePlans: available.slice(0, 4),
  } };
}
