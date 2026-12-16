import { calculateBoundPromotions, type BoundPromotion, type PromotionPricingLine } from '@/data/promotion-calculation';
import { promotionSkuKey, sameSkuAddonUnitPrice, validatePromotionBindings } from '@/data/promotion-foundation';
import type { PromotionPlanLine, QualifiedPlanCandidate } from '@/lib/promotion-plan-solver';
import { catalogPercentageCents } from '@/lib/promotion-catalog-pricing';
import { forEachPromotionOrder, type GroupPriceTie } from '@/lib/promotion-candidate-orders';

/** This input is server-verified; no client-supplied price may reach this boundary. */
export type CandidateCartLine = Omit<PromotionPricingLine, 'unitPriceCents' | 'basePriceCents'> & {
  sourceLineId?: string;
  databasePromotionEligible?: boolean;
  unitPriceCents: number | null;
  basePriceCents: number | null;
  catalogReferenceCents?: number | null;
  /** Trusted server-derived minimum payable price for one allocated unit, in cents. */
  minimumUnitCents?: number | null;
  /** Server-derived legacy reference-price results, keyed by promotion ID. */
  legacyPromotionUnitPriceOverridesCents?: Record<string, number>;
};
export type EnumeratedCandidates = { cart: PromotionPlanLine[]; candidates: QualifiedPlanCandidate[] };

type CandidatePriceBand = NonNullable<QualifiedPlanCandidate['lines'][number]['priceBands']>[number];
type Charge = (units?: number) => void;

/** Split an exact aggregate into integer-cent per-unit bands without inventing an average price. */
function appendPriceBand(bands: CandidatePriceBand[], totalCents: number, quantity: number,
  sourceFor: CandidatePriceBand['source'] | ((unitCents: number) => CandidatePriceBand['source'])): void {
  if (!quantity) return;
  if (!Number.isSafeInteger(totalCents) || totalCents < 0 || !Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('INVALID_PROMOTION_AMOUNT');
  const unitCents = Math.floor(totalCents / quantity);
  const remainder = totalCents % quantity;
  const source = (unit: number) => typeof sourceFor === 'function' ? sourceFor(unit) : sourceFor;
  const push = (unit: number, count: number) => {
    if (!count) return;
    const label = source(unit);
    const existing = bands.find((band) => band.unitCents === unit && band.source === label);
    if (existing) {
      existing.quantity += count;
      if (!Number.isSafeInteger(existing.quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
    } else bands.push({ unitCents: unit, quantity: count, source: label });
  };
  if (remainder) push(unitCents + 1, remainder);
  push(unitCents, quantity - remainder);
}

function priceBandTotal(bands: CandidatePriceBand[]): number {
  const total = bands.reduce((sum, band) => sum + BigInt(band.unitCents) * BigInt(band.quantity), BigInt(0));
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
  return Number(total);
}

function canonicalLegacyOverrides(value: Record<string, number> | undefined): string {
  return JSON.stringify(Object.entries(value ?? {}).sort(([left], [right]) => left.localeCompare(right)));
}

function additiveDirectPrice(definition: BoundPromotion['definition']) {
  return definition.template === 'direct-price' && definition.repeat && definition.maxApplications === null
    && definition.groups.length === 1 && definition.groups[0].quantity === 1 && definition.benefit.kind !== 'group-price';
}

/** Evaluate trusted sources separately, then claim their complete real SKU. */
function enumerateSourceCandidates(lines: CandidateCartLine[], campaigns: BoundPromotion[], now: Date,
  charge: Charge, disableDirectPriceFastPath: boolean): EnumeratedCandidates {
  charge(lines.length);
  const ids = new Set<string>();
  const grouped = new Map<string, CandidateCartLine[]>();
  for (const line of lines) {
    if (!line.sourceLineId || ids.has(line.sourceLineId) || !Number.isSafeInteger(line.quantity) || line.quantity <= 0
      || (line.unitPriceCents !== null && (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0))) throw new Error('INVALID_PROMOTION_PLAN_CART');
    ids.add(line.sourceLineId);
    const key = promotionSkuKey(line); const group = grouped.get(key) ?? [];
    group.push(line); grouped.set(key, group);
  }
  const cart: PromotionPlanLine[] = [...grouped.values()].map((group) => {
    const ordinaryBands = group.map((line) => ({ sourceLineId: line.sourceLineId!, quantity: line.quantity, unitCents: line.unitPriceCents }));
    const quantity = group.reduce((sum, line) => sum + line.quantity, 0);
    const sum = group.reduce((total, line) => total + BigInt(line.quantity) * BigInt(line.unitPriceCents ?? 0), BigInt(0));
    if (!Number.isSafeInteger(quantity) || sum > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
    return { productId: group[0].productId, variantId: group[0].variantId, quantity,
      totalCents: group.some((line) => line.unitPriceCents === null) ? null : Number(sum), ordinaryBands };
  });
  const virtual = lines.map((line, index) => ({ ...line, sourceLineId: undefined, databasePromotionEligible: undefined,
    sameSkuGroupKey: promotionSkuKey(line), productId: `__pricing_source_${index}`, variantId: null }));
  const byVirtual = new Map(virtual.map((line, index) => [promotionSkuKey(line), lines[index]]));
  const indicesBySku = new Map<string, number[]>();
  lines.forEach((line, index) => {
    if (line.databasePromotionEligible === false) return;
    const key = promotionSkuKey(line);
    const indices = indicesBySku.get(key) ?? [];
    indices.push(index);
    indicesBySku.set(key, indices);
  });
  const virtualCampaigns = campaigns.map((campaign) => {
    if (campaign.bindings.length > 2000 || campaign.definition.groups.length > 200) throw new Error('PROMOTION_ENUMERATION_LIMIT');
    charge(campaign.bindings.length + campaign.definition.groups.length + 1);
    if (campaign.status === 'active' && campaign.startsAt <= now && campaign.endsAt > now) {
      validatePromotionBindings(campaign.definition, campaign.bindings);
    }
    const bindings: BoundPromotion['bindings'] = [];
    const groupKeys = new Set<string>();
    for (const binding of campaign.bindings) {
      const indices = indicesBySku.get(promotionSkuKey(binding));
      if (!indices?.length) continue;
      if (bindings.length + indices.length > 2000) throw new Error('PROMOTION_ENUMERATION_LIMIT');
      charge(indices.length);
      for (const index of indices) bindings.push({ productId: virtual[index].productId, variantId: null, groupKey: binding.groupKey });
      groupKeys.add(binding.groupKey);
    }
    for (const group of campaign.definition.groups) if (!groupKeys.has(group.key)) {
      charge();
      bindings.push({ productId: `__pricing_missing_${campaign.id}_${group.key}`, variantId: null, groupKey: group.key });
    }
    return { ...campaign, bindings };
  });
  const generated = enumerateSkuCandidates(virtual, virtualCampaigns, now, charge, disableDirectPriceFastPath).candidates;
  const candidates: QualifiedPlanCandidate[] = [];
  const atoms = new Map<string, QualifiedPlanCandidate[]>();
  const ordinary = generated.filter((candidate) => {
    if (!candidate.independent) return true;
    const source = byVirtual.get(promotionSkuKey(candidate.lines[0]));
    if (!source) throw new Error('INVALID_PROMOTION_CANDIDATE');
    const key = JSON.stringify([candidate.promotionId, promotionSkuKey(source)]);
    const sameSku = atoms.get(key) ?? [];
    sameSku.push(candidate);
    atoms.set(key, sameSku);
    return false;
  });
  const skuOrder = new Map([...grouped.keys()].sort((a, b) => a.localeCompare(b)).map((key, index) => [key, index]));
  const sourceOrder = new Map(lines.map((line, index) => [line.sourceLineId, index]));
  for (const available of atoms.values()) {
    available.sort((a, b) => sourceOrder.get(byVirtual.get(promotionSkuKey(a.lines[0]))!.sourceLineId)!
      - sourceOrder.get(byVirtual.get(promotionSkuKey(b.lines[0]))!.sourceLineId)!);
    const compulsory = available.filter((candidate) => candidate.lines[0].priceBands?.some((band) => band.source === 'promotion'));
    const any = compulsory.length ? compulsory : [available.at(-1)!];
    const chosen = [any];
    const activating = available.filter((candidate) => candidate.independent?.activatesCampaign === true);
    if (!any.some((candidate) => candidate.independent?.activatesCampaign === true) && activating.length) {
      // An untouched ordinary band starts with sourceLineId in the historical
      // source allocation. For zero savings it is lexically earlier than a
      // touched band, so defer a necessary activation to the last source.
      chosen.push([...compulsory, activating.at(-1)!]);
    }
    for (const selection of chosen) {
      const sample = selection[0];
      const source = byVirtual.get(promotionSkuKey(sample.lines[0]))!;
      ordinary.push({ ...sample, lines: selection.map((candidate) => candidate.lines[0]), independent: {
        order: skuOrder.get(promotionSkuKey(source))!,
        omitLineRole: true,
        ...(sample.independent?.activatesCampaign !== undefined
          ? { activatesCampaign: selection.some((candidate) => candidate.independent?.activatesCampaign === true) } : {}),
      } });
    }
  }
  const qualifierKeys = new Map(campaigns.map(({ id, bindings, definition }) => {
    const groups = new Set(definition.groups.filter((group) => group.role !== 'benefit').map((group) => group.key));
    return [id, new Set(bindings.filter((binding) => groups.has(binding.groupKey)).map(promotionSkuKey))];
  }));
  for (const candidate of ordinary) {
    const touched = new Map<string, Map<string, QualifiedPlanCandidate['lines'][number]>>();
    const qualifierSourceLineIds: string[] = [];
    charge(candidate.lines.length);
    for (const claim of candidate.lines) {
      const source = byVirtual.get(promotionSkuKey(claim));
      if (!source || !source.sourceLineId || !claim.priceBands) throw new Error('INVALID_PROMOTION_CANDIDATE');
      const key = promotionSkuKey(source); const entries = touched.get(key) ?? new Map();
      entries.set(source.sourceLineId, claim); touched.set(key, entries);
      if (qualifierKeys.get(candidate.promotionId)?.has(key)) qualifierSourceLineIds.push(source.sourceLineId);
    }
    const claims: QualifiedPlanCandidate['lines'] = []; let missing = false;
    for (const [key, entries] of touched) {
      const group = grouped.get(key)!; const priceBands: CandidatePriceBand[] = [];
      charge(group.length);
      for (const source of group) {
        const claim = entries.get(source.sourceLineId!);
        if (claim) priceBands.push(...claim.priceBands!.map((band) => ({ ...band, sourceLineId: source.sourceLineId })));
        else if (source.unitPriceCents !== null) priceBands.push({ sourceLineId: source.sourceLineId, quantity: source.quantity, unitCents: source.unitPriceCents, source: 'ordinary' });
        else { missing = true; break; }
      }
      if (missing) break;
      claims.push({ productId: group[0].productId, variantId: group[0].variantId,
        quantity: group.reduce((sum, line) => sum + line.quantity, 0), totalAfterCents: priceBandTotal(priceBands), priceBands });
    }
    if (missing || !claims.length) continue;
    claims.sort((a, b) => promotionSkuKey(a).localeCompare(promotionSkuKey(b)));
    candidates.push({ promotionId: candidate.promotionId, qualified: true, allocationId: JSON.stringify(claims), lines: claims,
      ...(qualifierSourceLineIds.length ? { qualifierSourceLineIds } : {}),
      ...(candidate.independent ? { independent: candidate.independent } : {}) });
  }
  const unique = new Map(candidates.map((candidate) => [JSON.stringify([candidate.promotionId, candidate.allocationId]), candidate]));
  return { cart, candidates: [...unique.values()] };
}

/**
 * Enumerate per-campaign quantity vectors and SKU orderings over one immutable cart.
 * A hard work budget applies to both recursion and evaluator calls. A limit error
 * invalidates the entire result; it never returns a truncated candidate set.
 */
export function enumeratePromotionCandidates(lines: CandidateCartLine[], campaigns: BoundPromotion[], now: Date, maxWork = 100000, disableDirectPriceFastPath = false): EnumeratedCandidates {
  if (!Number.isSafeInteger(maxWork) || maxWork < 1 || !Number.isFinite(now.getTime())) throw new Error('INVALID_PROMOTION_ENUMERATION');
  if (lines.length > 2000 || campaigns.length > 200) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  let work = 0;
  const charge: Charge = (units = 1) => {
    work += units;
    if (!Number.isSafeInteger(work) || work > maxWork) throw new Error('PROMOTION_ENUMERATION_LIMIT');
  };
  return lines.some((line) => line.sourceLineId !== undefined)
    ? enumerateSourceCandidates(lines, campaigns, now, charge, disableDirectPriceFastPath)
    : enumerateSkuCandidates(lines, campaigns, now, charge, disableDirectPriceFastPath);
}

function enumerateSkuCandidates(lines: CandidateCartLine[], campaigns: BoundPromotion[], now: Date,
  charge: Charge, disableDirectPriceFastPath: boolean): EnumeratedCandidates {
  const cartMap = new Map<string, CandidateCartLine>();
  for (const line of lines) {
    if (!line.productId || (line.variantId !== null && !line.variantId) || !Number.isSafeInteger(line.quantity) || line.quantity <= 0
      || (line.unitPriceCents !== null && (!Number.isSafeInteger(line.unitPriceCents) || line.unitPriceCents <= 0))
      || (line.basePriceCents !== null && (!Number.isSafeInteger(line.basePriceCents) || line.basePriceCents <= 0))
      || (line.catalogReferenceCents != null && (!Number.isSafeInteger(line.catalogReferenceCents) || line.catalogReferenceCents <= 0))
      || (line.minimumUnitCents != null && (!Number.isSafeInteger(line.minimumUnitCents) || line.minimumUnitCents <= 0
        || (line.unitPriceCents !== null && line.minimumUnitCents > line.unitPriceCents)))
      || (line.legacyPromotionUnitPriceOverridesCents != null && (typeof line.legacyPromotionUnitPriceOverridesCents !== 'object'
        || Array.isArray(line.legacyPromotionUnitPriceOverridesCents)
        || Object.entries(line.legacyPromotionUnitPriceOverridesCents).some(([id, value]) => !id
          || !Number.isSafeInteger(value) || value <= 0)))) throw new Error('INVALID_PROMOTION_PLAN_CART');
    const key = promotionSkuKey(line); const current = cartMap.get(key);
    if (current) {
      if (current.unitPriceCents !== line.unitPriceCents || current.basePriceCents !== line.basePriceCents
        || (current.catalogReferenceCents ?? null) !== (line.catalogReferenceCents ?? null)
        || (current.minimumUnitCents ?? null) !== (line.minimumUnitCents ?? null)
        || canonicalLegacyOverrides(current.legacyPromotionUnitPriceOverridesCents) !== canonicalLegacyOverrides(line.legacyPromotionUnitPriceOverridesCents)) throw new Error('PROMOTION_SKU_PRICE_MISMATCH');
      current.quantity += line.quantity;
      if (!Number.isSafeInteger(current.quantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
    } else cartMap.set(key, { ...line });
  }
  const normalized = [...cartMap.values()].sort((a, b) => promotionSkuKey(a) < promotionSkuKey(b) ? -1 : promotionSkuKey(a) > promotionSkuKey(b) ? 1 : 0);
  let totalQuantity = 0;
  for (const line of normalized) {
    totalQuantity += line.quantity;
    if (!Number.isSafeInteger(totalQuantity)) throw new Error('INVALID_PROMOTION_AMOUNT');
  }
  const cart = normalized.map((line) => {
    const totalCents = line.unitPriceCents === null ? null : line.quantity * line.unitPriceCents;
    if (totalCents !== null && !Number.isSafeInteger(totalCents)) throw new Error('INVALID_PROMOTION_AMOUNT');
    return { productId: line.productId, variantId: line.variantId, quantity: line.quantity, totalCents };
  });
  const candidates: QualifiedPlanCandidate[] = [];
  const campaignIds = new Set<string>();
  const activeOwners = new Map<string, Set<string>>();
  for (const campaign of campaigns) {
    if (campaign.bindings.length > 2000 || campaign.definition.groups.length > 200) throw new Error('PROMOTION_ENUMERATION_LIMIT');
    if (campaign.status !== 'active' || campaign.startsAt > now || campaign.endsAt <= now) continue;
    charge(1 + campaign.bindings.length);
    for (const binding of campaign.bindings) {
      const key = promotionSkuKey(binding); const owners = activeOwners.get(key) ?? new Set<string>();
      owners.add(campaign.id); activeOwners.set(key, owners);
    }
  }
  for (const campaign of campaigns) {
    if (!campaign.id || campaignIds.has(campaign.id)) throw new Error('INVALID_PROMOTION_CANDIDATE');
    if (campaign.bindings.length > 2000 || campaign.definition.groups.length > 200) throw new Error('PROMOTION_ENUMERATION_LIMIT');
    campaignIds.add(campaign.id);
    if (campaign.status !== 'active' || campaign.startsAt > now || campaign.endsAt <= now) continue;
    charge(1 + campaign.bindings.length + campaign.definition.groups.length);
    validatePromotionBindings(campaign.definition, campaign.bindings);
    const sameSkuPrice = sameSkuAddonUnitPrice(campaign.definition);
    const bindingsBySku = new Map(campaign.bindings.map((binding) => [promotionSkuKey(binding), binding]));
    let relevant = [...bindingsBySku.keys()].filter((key) => cartMap.has(key)).sort()
      .map((key) => cartMap.get(key)!);
    if (!relevant.length) continue;
    const groupedLines = () => relevant.map((line) => ({
      quantity: line.quantity,
      groupKey: bindingsBySku.get(promotionSkuKey(line))!.groupKey,
      sameSkuKey: line.sameSkuGroupKey ?? promotionSkuKey(line),
      unitPriceCents: line.unitPriceCents,
    }));
    if (campaign.definition.priceBasis === 'catalog') {
      const definition = campaign.definition;
      if (definition.benefit.kind !== 'percentage') throw new Error('PROMOTION_CATALOG_RULE_UNSUPPORTED');
      const basisPoints = definition.benefit.basisPoints;
      const groupRoles = new Map(definition.groups.map((group) => [group.key, group.role]));
      const unitPrices = new Map<string, number>();
      let catalogCoveredSkus = 0;
      for (const line of relevant) {
        const group = bindingsBySku.get(promotionSkuKey(line));
        if (!group) throw new Error('INVALID_PROMOTION_CANDIDATE');
        if (groupRoles.get(group.groupKey) === 'qualifier') continue;
        if (line.catalogReferenceCents != null) {
          unitPrices.set(promotionSkuKey(line), catalogPercentageCents(line.catalogReferenceCents, basisPoints));
          catalogCoveredSkus++;
        }
      }
      if (!catalogCoveredSkus) throw new Error('PROMOTION_CATALOG_PRICE_REQUIRED');
      const counts = new Array<number>(relevant.length).fill(0);
      const unique = new Map<string, QualifiedPlanCandidate>();
      const quantitiesForOrder = (ordered: number[], selectedCounts: readonly number[]): Map<number, number> => {
        const remaining = new Map(ordered.map((index) => [index, selectedCounts[index]]));
        const allocations = new Map<number, number>();
        const indicesForGroup = (groupKey: string) => ordered.filter((index) => bindingsBySku.get(promotionSkuKey(relevant[index]))?.groupKey === groupKey);
        const availableTotal = (indices: number[]) => indices.reduce((sum, index) => sum + (remaining.get(index) ?? 0), 0);
        const allocatedTotal = (indices: number[]) => indices.reduce((sum, index) => sum + (allocations.get(index) ?? 0), 0);
        const reserve = (indices: number[], requested: number) => {
          let quantity = requested;
          for (const index of indices) {
            const count = Math.min(quantity, remaining.get(index) ?? 0);
            if (!count) continue;
            remaining.set(index, (remaining.get(index) ?? 0) - count);
            allocations.set(index, (allocations.get(index) ?? 0) + count);
            quantity -= count;
            if (!quantity) break;
          }
          return quantity === 0;
        };
        const qualifiers = definition.groups.filter((group) => group.role !== 'benefit');
        let applications = qualifiers.length ? Math.min(...qualifiers.map((group) =>
          Math.floor(availableTotal(indicesForGroup(group.key)) / group.quantity))) : 1;
        if (!definition.repeat) applications = Math.min(applications, 1);
        if (definition.maxApplications !== null) applications = Math.min(applications, definition.maxApplications);
        if (definition.template !== 'direct-price') {
          for (const group of definition.groups.filter((entry) => entry.role === 'benefit')) {
            const indices = indicesForGroup(group.key);
            const count = group.role === 'qualifier-and-benefit' ? allocatedTotal(indices) : availableTotal(indices);
            const benefitApplications = definition.partialBenefit
              ? (count > 0 ? Math.ceil(count / group.quantity) : 0)
              : Math.floor(count / group.quantity);
            applications = Math.min(applications, benefitApplications);
          }
        }
        if (!applications) return new Map();
        for (const group of qualifiers) {
          if (!reserve(indicesForGroup(group.key), applications * group.quantity)) return new Map();
        }
        let benefitedQuantity = 0;
        for (const group of definition.groups.filter((entry) => entry.role !== 'qualifier')) {
          const indices = indicesForGroup(group.key);
          const count = group.role === 'qualifier-and-benefit' ? allocatedTotal(indices) : availableTotal(indices);
          const maxByApplications = definition.template === 'direct-price'
            ? BigInt(definition.repeat ? definition.maxApplications ?? count : 1) * BigInt(group.quantity)
            : BigInt(applications) * BigInt(group.quantity);
          let quota = Number(maxByApplications < BigInt(count) ? maxByApplications : BigInt(count));
          if (!definition.partialBenefit) quota = Math.min(quota, Math.floor(count / group.quantity) * group.quantity);
          const selected: Array<{ index: number; quantity: number }> = [];
          for (const index of indices) {
            const available = group.role === 'qualifier-and-benefit' ? allocations.get(index) ?? 0 : remaining.get(index) ?? 0;
            const quantity = Math.min(quota, available);
            quota -= quantity;
            if (quantity) selected.push({ index, quantity });
            benefitedQuantity += quantity;
          }
          if (group.role === 'benefit') {
            const requested = selected.reduce((sum, item) => sum + item.quantity, 0);
            // The standard evaluator reserves the selected benefit quota in
            // SKU order after choosing it from the same available sequence.
            if (!reserve(indices, requested)) return new Map();
          }
        }
        return benefitedQuantity ? allocations : new Map();
      };
      const evaluateOrder = (ordered: number[], selectedCounts: readonly number[] = counts) => {
        charge(1 + definition.groups.length * ordered.length);
        const allocated = quantitiesForOrder(ordered, selectedCounts);
        const claims: QualifiedPlanCandidate['lines'] = [];
        let missingCoverage = false;
        for (const [index, quantity] of allocated) {
          if (!quantity) continue;
          const line = relevant[index];
          if (quantity > line.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
          const group = bindingsBySku.get(promotionSkuKey(line));
          if (!group) throw new Error('INVALID_PROMOTION_CANDIDATE');
          const benefitQuantity = groupRoles.get(group.groupKey) === 'qualifier' ? 0 : quantity;
          const ordinaryQuantity = line.quantity - benefitQuantity;
          if ((ordinaryQuantity && line.unitPriceCents === null) || (benefitQuantity && !unitPrices.has(promotionSkuKey(line)))) {
            missingCoverage = true;
            break;
          }
          const priceBands: CandidatePriceBand[] = [];
          if (ordinaryQuantity) appendPriceBand(priceBands, line.unitPriceCents! * ordinaryQuantity, ordinaryQuantity, 'ordinary');
          const catalogUnit = benefitQuantity ? unitPrices.get(promotionSkuKey(line))! : 0;
          const flooredUnit = line.minimumUnitCents == null ? catalogUnit : Math.max(line.minimumUnitCents, catalogUnit);
          const benefitUnit = line.unitPriceCents == null ? flooredUnit : Math.min(line.unitPriceCents, flooredUnit);
          if (benefitQuantity) appendPriceBand(priceBands, benefitUnit * benefitQuantity, benefitQuantity,
            (unitCents) => line.unitPriceCents === null || unitCents < line.unitPriceCents ? 'promotion' : 'ordinary');
          claims.push({ productId: line.productId, variantId: line.variantId, quantity: line.quantity,
            totalAfterCents: priceBandTotal(priceBands), priceBands });
        }
        if (missingCoverage || !claims.length || claims.length !== allocated.size) return;
        claims.sort((a, b) => promotionSkuKey(a) < promotionSkuKey(b) ? -1 : promotionSkuKey(a) > promotionSkuKey(b) ? 1 : 0);
        const allocationId = JSON.stringify(claims);
        unique.set(allocationId, { promotionId: campaign.id, allocationId, qualified: true, lines: claims });
      };
      if (additiveDirectPrice(definition)) {
        relevant.forEach((line, index) => {
          counts[index] = line.quantity;
          evaluateOrder([index]);
        });
        const orders = new Map(relevant.map((line, index) => [promotionSkuKey(line), index]));
        candidates.push(...[...unique.values()].map((candidate) => ({ ...candidate,
          independent: { order: orders.get(promotionSkuKey(candidate.lines[0]))! } })));
        continue;
      }
      if (definition.template === 'direct-price' && !definition.repeat && definition.groups[0].quantity === 1) {
        for (let index = 0; index < relevant.length; index++) { counts[index] = 1; evaluateOrder([index]); }
      } else forEachPromotionOrder(definition, groupedLines(), charge, evaluateOrder);
      candidates.push(...unique.values());
      continue;
    }
    // This legacy evaluator needs both prices; other campaigns may cover the
    // unpriced sources, so omit these sources rather than reject the cart.
    relevant = relevant.filter((line) => line.unitPriceCents !== null && line.basePriceCents !== null);
    if (!relevant.length) continue;
    const overlapsAnotherCampaign = relevant.some((line) => (activeOwners.get(promotionSkuKey(line))?.size ?? 0) > 1);
    const groupRoles = new Map(campaign.definition.groups.map((group) => [group.key, group.role]));
    const hasLegacyOverride = relevant.some((line) => Object.hasOwn(line.legacyPromotionUnitPriceOverridesCents ?? {}, campaign.id));
    const legacyOverridePrices = new Map<number, number>();
    if (hasLegacyOverride) {
      if (campaign.definition.template !== 'direct-price' || campaign.definition.groups.length !== 1
        || campaign.definition.groups[0].role !== 'benefit' || campaign.definition.benefit.kind !== 'percentage') {
        throw new Error('PROMOTION_LEGACY_PRICE_OVERRIDE_UNSUPPORTED');
      }
      for (let i = 0; i < relevant.length; i++) {
        const overrides = relevant[i].legacyPromotionUnitPriceOverridesCents;
        if (!overrides || !Object.hasOwn(overrides, campaign.id)) throw new Error('PROMOTION_LEGACY_PRICE_OVERRIDE_REQUIRED');
        const price = overrides[campaign.id];
        if (!Number.isSafeInteger(price) || price <= 0) throw new Error('INVALID_PROMOTION_PLAN_CART');
        legacyOverridePrices.set(i, price);
      }
    }
    const singleDirect = campaign.definition.template === 'direct-price' && !campaign.definition.repeat
      && campaign.definition.groups.length === 1 && campaign.definition.groups[0].quantity === 1;
    if (!hasLegacyOverride && !singleDirect) {
      for (const line of relevant) {
        if (!Number.isSafeInteger(line.quantity * Math.max(line.unitPriceCents!, line.basePriceCents!))) {
          throw new Error('INVALID_PROMOTION_AMOUNT');
        }
      }
    }
    const relevantBindings = relevant.map((line) => bindingsBySku.get(promotionSkuKey(line))!);
    const coveredGroups = new Set(relevantBindings.map(({ groupKey }) => groupKey));
    // Full bindings were already validated. Keep one witness for each absent
    // group so the shared evaluator can still validate the projected bindings.
    for (const binding of campaign.bindings) {
      if (coveredGroups.has(binding.groupKey)) continue;
      relevantBindings.push(binding);
      coveredGroups.add(binding.groupKey);
    }
    const unique = new Map<string, QualifiedPlanCandidate>();
    const counts = new Array<number>(relevant.length).fill(0);
    const evaluateOrder = (ordered: number[], selectedCounts: readonly number[] = counts, traceTie = false) => {
      const evaluationBindings = singleDirect ? [relevantBindings[ordered[0]]] : relevantBindings;
      const lineWork = campaign.definition.groups.length * ordered.length;
      charge(1 + evaluationBindings.length + lineWork + (traceTie ? ordered.length : 0));
      const idToLine = new Map<string, CandidateCartLine>();
      const idToIndex = new Map<string, number>();
      const current = ordered.map((index, rank) => {
        const id = String(rank).padStart(6, '0');
        const line = relevant[index]; idToLine.set(id, line); idToIndex.set(id, index);
        return { ...line, id, quantity: selectedCounts[index], unitPriceCents: line.unitPriceCents!, basePriceCents: line.basePriceCents! };
      });
      let result: ReturnType<typeof calculateBoundPromotions> | null = null;
      let tie: GroupPriceTie | undefined;
      const allocationsById = new Map<string, number>();
      if (hasLegacyOverride) {
        const group = campaign.definition.groups[0];
        const selectedCount = ordered.reduce((sum, index) => sum + selectedCounts[index], 0);
        const cap = BigInt(campaign.definition.repeat ? campaign.definition.maxApplications ?? selectedCount : 1) * BigInt(group.quantity);
        let quota = Number(cap < BigInt(selectedCount) ? cap : BigInt(selectedCount));
        if (!campaign.definition.partialBenefit) quota = Math.min(quota, Math.floor(selectedCount / group.quantity) * group.quantity);
        let hasSaving = false;
        for (let rank = 0; rank < ordered.length && quota > 0; rank++) {
          const index = ordered[rank];
          const quantity = Math.min(quota, selectedCounts[index]);
          if (!quantity) continue;
          quota -= quantity;
          const line = relevant[index];
          const floor = line.minimumUnitCents ?? 0;
          const overrideUnit = legacyOverridePrices.get(index)!;
          const payableUnit = Math.min(line.unitPriceCents!, Math.max(floor, overrideUnit));
          if (payableUnit < line.unitPriceCents!) hasSaving = true;
          allocationsById.set(String(rank).padStart(6, '0'), quantity);
        }
        if (!hasSaving) return;
      } else {
        result = calculateBoundPromotions(current, [{ ...campaign, bindings: evaluationBindings }], now, {
          reserveFreeUnitsInPriceOrder: true,
          exactMoneyAllocation: true,
          onExactGroupPriceTie: traceTie ? (lineIds, winners) => {
            tie = { indices: lineIds.map((id) => idToIndex.get(id)!), winners };
          } : undefined,
        });
        if (!Object.hasOwn(result.appliedRules, campaign.id) || result.discountCents <= 0) return;
        for (const [id, entries] of Object.entries(result.lineAllocations)) {
          allocationsById.set(id, entries.reduce((sum, entry) => sum + entry.quantity, 0));
        }
      }
      const claims = [...allocationsById.keys()].map((id) => {
        const original = idToLine.get(id);
        if (!original) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const originalTotal = original.quantity * original.unitPriceCents!;
        const discount = result?.lineDiscounts[id] ?? 0;
        if (!Number.isSafeInteger(originalTotal) || !Number.isSafeInteger(discount) || discount < 0 || discount > originalTotal) throw new Error('INVALID_PROMOTION_AMOUNT');
        const allocatedQuantity = allocationsById.get(id)!;
        if (allocatedQuantity <= 0 || allocatedQuantity > original.quantity) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const binding = bindingsBySku.get(promotionSkuKey(original));
        if (!binding) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const role = groupRoles.get(binding.groupKey);
        if (!role) throw new Error('INVALID_PROMOTION_CANDIDATE');
        const floor = original.minimumUnitCents ?? 0;
        const priceBands: CandidatePriceBand[] = [];
        if (hasLegacyOverride) {
          const overrideUnit = legacyOverridePrices.get(idToIndex.get(id)!)!;
          const payableUnit = Math.min(original.unitPriceCents!, Math.max(floor, overrideUnit));
          appendPriceBand(priceBands, payableUnit * allocatedQuantity, allocatedQuantity,
            payableUnit < original.unitPriceCents! ? 'promotion' : 'ordinary');
          appendPriceBand(priceBands, original.unitPriceCents! * (original.quantity - allocatedQuantity), original.quantity - allocatedQuantity, 'ordinary');
          return { productId: original.productId, variantId: original.variantId, quantity: original.quantity,
            totalAfterCents: priceBandTotal(priceBands), priceBands };
        }
        const sameGroupBenefit = campaign.definition.template === 'same-sku-gift' || campaign.definition.template === 'buy-n-get-m';
        if (sameGroupBenefit) {
          const originalUnit = original.unitPriceCents!;
          const benefitUnit = Math.min(originalUnit, Math.max(floor, sameSkuPrice ?? 0));
          if (sameSkuPrice === null && discount % originalUnit !== 0) throw new Error('PROMOTION_MINIMUM_PRICE_UNSUPPORTED');
          const benefitQuantity = sameSkuPrice === null ? discount / originalUnit : result?.lineAllocations[id]?.[0]?.benefitQuantity;
          if (benefitQuantity === undefined || benefitQuantity > allocatedQuantity
            || (sameSkuPrice !== null && discount !== (originalUnit - benefitUnit) * benefitQuantity)) {
            throw new Error('INVALID_PROMOTION_CANDIDATE');
          }
          appendPriceBand(priceBands, benefitUnit * benefitQuantity, benefitQuantity,
            benefitUnit < originalUnit ? 'promotion' : 'ordinary');
          const ordinaryQuantity = original.quantity - benefitQuantity;
          appendPriceBand(priceBands, originalUnit * ordinaryQuantity, ordinaryQuantity, 'ordinary');
          return { productId: original.productId, variantId: original.variantId, quantity: original.quantity,
            totalAfterCents: priceBandTotal(priceBands), priceBands };
        }
        if (role === 'qualifier') {
          appendPriceBand(priceBands, originalTotal, original.quantity, 'ordinary');
          return { productId: original.productId, variantId: original.variantId, quantity: original.quantity,
            totalAfterCents: priceBandTotal(priceBands), priceBands };
        }
        const benefit = campaign.definition.benefit;
        let benefitTotal: bigint;
        if (benefit.kind === 'group-price') {
          // The evaluator exposes the exact per-SKU share of a group target as
          // a line total. Flooring that total to minimum × allocated quantity
          // is exact without inventing a per-unit remainder allocation.
          const promoTotal = BigInt(original.unitPriceCents!) * BigInt(allocatedQuantity) - BigInt(discount);
          const floorTotal = BigInt(floor) * BigInt(allocatedQuantity);
          benefitTotal = promoTotal > floorTotal ? promoTotal : floorTotal;
        } else {
          const benefitUnit = benefit.kind === 'gift' ? 0
            : benefit.kind === 'fixed-price' ? benefit.unitPriceCents
              : benefit.kind === 'amount-off' ? Math.max(0, original.basePriceCents! - benefit.amountCents)
                : Number((BigInt(original.basePriceCents!) * BigInt(benefit.basisPoints) + BigInt(5000)) / BigInt(10000));
          const flooredUnit = Math.max(floor, benefitUnit);
          const payableUnit = Math.min(original.unitPriceCents!, flooredUnit);
          benefitTotal = BigInt(payableUnit) * BigInt(allocatedQuantity);
        }
        const actualBenefitTotal = Number(benefitTotal);
        if (!Number.isSafeInteger(actualBenefitTotal)) throw new Error('INVALID_PROMOTION_AMOUNT');
        appendPriceBand(priceBands, actualBenefitTotal, allocatedQuantity,
          (unitCents) => unitCents < original.unitPriceCents! ? 'promotion' : 'ordinary');
        appendPriceBand(priceBands, original.unitPriceCents! * (original.quantity - allocatedQuantity), original.quantity - allocatedQuantity, 'ordinary');
        return { productId: original.productId, variantId: original.variantId, quantity: original.quantity,
          totalAfterCents: priceBandTotal(priceBands), priceBands };
      }).sort((a, b) => promotionSkuKey(a) < promotionSkuKey(b) ? -1 : promotionSkuKey(a) > promotionSkuKey(b) ? 1 : 0);
      const allocationId = JSON.stringify(claims);
      unique.set(allocationId, { promotionId: campaign.id, allocationId, qualified: true, lines: claims });
      return tie;
    };
    if (additiveDirectPrice(campaign.definition)
      && !overlapsAnotherCampaign && !disableDirectPriceFastPath) {
      for (let i = 0; i < relevant.length; i++) counts[i] = relevant[i].quantity;
      evaluateOrder(relevant.map((_, i) => i));
    } else if (additiveDirectPrice(campaign.definition)) {
      const benefit = campaign.definition.benefit;
      if (benefit.kind === 'group-price') throw new Error('INVALID_PROMOTION_CANDIDATE');
      let rawSaving = BigInt(0);
      const direct: QualifiedPlanCandidate[] = [];
      for (let order = 0; order < relevant.length; order++) {
        charge();
        const line = relevant[order];
        const original = line.unitPriceCents!;
        const base = line.basePriceCents!;
        const unit = hasLegacyOverride ? legacyOverridePrices.get(order)!
          : benefit.kind === 'gift' ? 0
            : benefit.kind === 'fixed-price' ? benefit.unitPriceCents
              : benefit.kind === 'amount-off' ? Math.max(0, base - benefit.amountCents)
                : Number((BigInt(base) * BigInt(benefit.basisPoints) + BigInt(5000)) / BigInt(10000));
        if (!hasLegacyOverride && (!Number.isSafeInteger(line.quantity * Math.max(base, original))
          || !Number.isSafeInteger(unit * line.quantity))) throw new Error('INVALID_PROMOTION_AMOUNT');
        const payable = Math.min(original, Math.max(line.minimumUnitCents ?? 0, unit));
        const activationUnit = hasLegacyOverride ? payable : unit;
        const activatesCampaign = activationUnit < original;
        rawSaving += BigInt(Math.max(0, original - activationUnit)) * BigInt(line.quantity);
        const priceBands: CandidatePriceBand[] = [];
        appendPriceBand(priceBands, payable * line.quantity, line.quantity, payable < original ? 'promotion' : 'ordinary');
        const claims = [{ productId: line.productId, variantId: line.variantId, quantity: line.quantity,
          totalAfterCents: priceBandTotal(priceBands), priceBands }];
        direct.push({ promotionId: campaign.id, qualified: true, lines: claims, allocationId: JSON.stringify(claims),
          independent: { order, activatesCampaign } });
      }
      if (rawSaving > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
      if (rawSaving > BigInt(0)) candidates.push(...direct);
      continue;
    } else if (singleDirect) {
      for (let i = 0; i < relevant.length; i++) { counts[i] = 1; evaluateOrder([i]); counts[i] = 0; }
    } else forEachPromotionOrder(campaign.definition, groupedLines(), charge, evaluateOrder);
    candidates.push(...unique.values());
  }
  return { cart, candidates };
}
