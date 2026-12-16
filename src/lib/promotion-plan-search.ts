import { promotionSkuKey } from '@/data/promotion-foundation';
import type { PromotionPlanLine, QualifiedPlanCandidate, SharedQuotaWitness } from './promotion-plan-solver';
import { matchesAddonMain } from './cart-promotions/matching';

export type PreparedPromotionCandidate = {
  source: QualifiedPlanCandidate;
  id: string;
  conflictGroupId: string;
  allocationId: string;
  candidateKey: string;
  claims: Map<string, number>;
  qualifiers: Set<string>;
  exclusiveKeys: Set<string>;
};

type Choice = PreparedPromotionCandidate;
type Cart = ReadonlyMap<string, PromotionPlanLine>;
type WideQuota = { qualifyingQuantity: Map<string, number>; capacity: number; signature: string };
type Entry = { key: string; candidate: QualifiedPlanCandidate; choices: Choice[] };
type Component = { choices: Choice[]; keys: Set<string> };
type SuffixPrices = Array<{ group: number; minimum: number }>;

const compare = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
const candidateError = () => new Error('INVALID_PROMOTION_CANDIDATE');

function qualifies(scope: SharedQuotaWitness['scope'], line: SharedQuotaWitness['qualifiers'][number]) {
  return matchesAddonMain(scope, line);
}

function cartWideQuotas(cart: Cart, choices: Choice[]) {
  const groups = new Map<string, WideQuota>();
  const claimedGroups = new Set<string>();
  const costs = new Map<Choice, number>();
  for (const choice of choices) {
    const quota = choice.source.sharedQuota;
    if (!quota) continue;
    if (!quota.cartWide) { claimedGroups.add(quota.groupId); continue; }
    const { scope, qualifiers, selections, groupId } = quota;
    if (quota.ruleId !== choice.id || !choice.source.addonSelection
      || JSON.stringify(choice.source.addonSelection.selections) !== JSON.stringify(selections)
      || scope.selection || scope.minQuantity !== 1 || scope.maxAddonsPerTrigger !== 1 || quota.baselineSelections.length
      || !qualifiers.length || !selections.length
      || new Set(qualifiers.map((line) => line.sourceLineId)).size !== qualifiers.length
      || new Set(selections.map((line) => line.sourceLineId)).size !== selections.length) throw candidateError();

    const qualifyingQuantity = new Map<string, number>();
    let capacity = 0;
    for (const qualifier of qualifiers) {
      const key = promotionSkuKey(qualifier);
      const original = cart.get(key);
      const band = original?.ordinaryBands?.find((item) => item.sourceLineId === qualifier.sourceLineId);
      const quantity = (qualifyingQuantity.get(key) ?? 0) + qualifier.quantity;
      if (!original || original.totalCents === null || quantity > original.quantity || choice.claims.has(key)
        || choice.exclusiveKeys.has(key) || !qualifies(scope, qualifier)
        || (original.ordinaryBands && (!band || band.quantity !== qualifier.quantity))) throw candidateError();
      qualifyingQuantity.set(key, quantity);
      capacity += qualifier.quantity;
    }
    const discounted = new Map<string, number>();
    for (const line of choice.source.lines) {
      for (const band of line.priceBands ?? []) {
        if (band.source === 'promotion' && band.sourceLineId) {
          discounted.set(band.sourceLineId, (discounted.get(band.sourceLineId) ?? 0) + band.quantity);
        }
      }
    }
    const cost = selections.reduce((sum, selection) => sum + selection.quantity, 0);
    if (!Number.isSafeInteger(capacity) || !Number.isSafeInteger(cost) || cost > capacity || discounted.size !== selections.length
      || selections.some((line) => line.perSelection !== 1 || discounted.get(line.sourceLineId) !== line.quantity)) throw candidateError();

    const signature = JSON.stringify([scope, qualifiers]);
    const previous = groups.get(groupId);
    if (previous && previous.signature !== signature) throw candidateError();
    if (!previous) groups.set(groupId, { qualifyingQuantity, capacity, signature });
    costs.set(choice, cost);
  }
  if ([...claimedGroups].some((id) => groups.has(id))) throw candidateError();
  return { groups, costs };
}

function claimedQuotasValid(chosen: Choice[]) {
  const groups = new Map<string, SharedQuotaWitness[]>();
  for (const { source: { sharedQuota } } of chosen) {
    if (!sharedQuota || sharedQuota.cartWide) continue;
    const group = groups.get(sharedQuota.groupId) ?? [];
    group.push(sharedQuota);
    groups.set(sharedQuota.groupId, group);
  }
  for (const witnesses of groups.values()) {
    const qualifiers = witnesses.flatMap((witness) => witness.qualifiers);
    const baseline = witnesses[0].baselineSelections;
    if (witnesses.some((witness) => JSON.stringify(witness.baselineSelections) !== JSON.stringify(baseline))) return false;
    const selected = witnesses.flatMap((witness) => witness.selections);
    const baselineBySource = new Map(baseline.map((line) => [line.sourceLineId, line]));
    if (baselineBySource.size !== baseline.length) return false;
    for (const line of selected) {
      const fixed = baselineBySource.get(line.sourceLineId);
      if (fixed && (fixed.productId !== line.productId || fixed.variantId !== line.variantId
        || fixed.perSelection !== line.perSelection || line.quantity > fixed.quantity)) return false;
    }
    const selections = [...baseline, ...selected.filter((line) => !baselineBySource.has(line.sourceLineId))];
    if (new Set(qualifiers.map((line) => line.sourceLineId)).size !== qualifiers.length
      || new Set(selected.map((line) => line.sourceLineId)).size !== selected.length
      || new Set(selections.map((line) => line.sourceLineId)).size !== selections.length) return false;
    for (const { scope } of witnesses) {
      const count = qualifiers.filter((line) => qualifies(scope, line)).reduce((sum, line) => sum + line.quantity, 0);
      const used = selections.reduce((sum, line) => sum + (scope.selection ? Math.ceil(line.quantity / line.perSelection) : line.quantity), 0);
      if (!Number.isSafeInteger(count) || !Number.isSafeInteger(used)
        || BigInt(used) > BigInt(Math.floor(count / scope.minQuantity)) * BigInt(scope.selection ? 1 : scope.maxAddonsPerTrigger)) return false;
    }
  }
  return true;
}

/** All cross-candidate constraints are represented as edges before separating the cart. */
function connectedComponents(choices: Choice[]) {
  const parent = choices.map((_, index) => index);
  function root(index: number): number {
    while (parent[index] !== index) {
      parent[index] = parent[parent[index]];
      index = parent[index];
    }
    return index;
  }
  const owners = new Map<string, number>();
  const keysByChoice = choices.map((choice, index) => {
    const { sharedQuota, fixedPriceCompanion } = choice.source;
    const keys = new Set([...choice.claims.keys(), ...choice.exclusiveKeys]);
    if (sharedQuota?.cartWide) for (const qualifier of sharedQuota.qualifiers) keys.add(promotionSkuKey(qualifier));
    const link = (kind: string, value: string) => {
      const token = JSON.stringify([kind, value]);
      const prior = owners.get(token);
      if (prior === undefined) owners.set(token, index);
      else parent[root(index)] = root(prior);
    };
    for (const key of keys) link('sku', key);
    link('promotion', choice.id);
    link('conflict', choice.conflictGroupId);
    if (sharedQuota) link('quota', sharedQuota.groupId);
    if (fixedPriceCompanion) link('promotion', fixedPriceCompanion.promotionId);
    return keys;
  });

  const components = new Map<number, Component>();
  choices.forEach((choice, index) => {
    const id = root(index);
    const component = components.get(id) ?? { choices: [], keys: new Set<string>() };
    component.choices.push(choice);
    for (const key of keysByChoice[index]) component.keys.add(key);
    components.set(id, component);
  });
  return [...components.values()];
}

function sameFamily(selected: Choice | undefined, next: Choice) {
  return !selected || (selected.id === next.id && selected.source.independent !== undefined && next.source.independent !== undefined);
}

function conflictingOffers(left: Choice, right: Choice) {
  if (left.conflictGroupId !== right.conflictGroupId || left.id === right.id) return false;
  return !left.source.conflictGroupOptionId || left.source.conflictGroupOptionId !== right.source.conflictGroupOptionId;
}

function sharesQualifier(qualifying: Choice, fixed: Choice, key: string) {
  const sharing = qualifying.source.fixedPriceCompanion;
  return sharing?.promotionId === fixed.id && sharing.qualifiers.includes(key) && !fixed.qualifiers.has(key)
    && !fixed.source.addonSelection && !fixed.source.sharedQuota;
}

function canShareClaim(choice: Choice, holders: Choice[], key: string) {
  return holders.some((holder) => sharesQualifier(choice, holder, key))
    || holders.every((holder) => sharesQualifier(holder, choice, key));
}

function toEntry(candidate: QualifiedPlanCandidate, choices: Choice[]): Entry {
  return { key: JSON.stringify([candidate.promotionId, candidate.allocationId ?? candidate.promotionId]), candidate, choices };
}

function selectionEntries(chosen: Choice[]): Entry[] {
  const result: Entry[] = [];
  const families = new Map<string, Choice[]>();
  for (const choice of chosen) {
    if (!choice.source.independent) { result.push(toEntry(choice.source, [choice])); continue; }
    const family = families.get(choice.id) ?? [];
    family.push(choice);
    families.set(choice.id, family);
  }
  for (const family of families.values()) {
    family.sort((left, right) => left.source.independent!.order - right.source.independent!.order);
    const first = family[0].source;
    const lines = family.flatMap((choice) => choice.source.lines);
    const allocationLines = first.independent?.omitLineRole ? lines.map((line) => ({ ...line, role: undefined })) : lines;
    const exclusiveKeys = [...new Set(family.flatMap((choice) => choice.source.exclusiveKeys ?? []))];
    const selections = family.flatMap((choice) => choice.source.addonSelection?.selections.map((selection, index) =>
      ({ selection, order: choice.source.independent?.selectionOrder?.[index] ?? index })) ?? [])
      .sort((left, right) => left.order - right.order).map(({ selection }) => selection);
    const sharedQuota = first.sharedQuota ? { ...first.sharedQuota, selections } : undefined;
    const addonSelection = first.addonSelection ? { ...first.addonSelection, selections } : undefined;
    const allocationId = JSON.stringify(addonSelection ? [allocationLines, sharedQuota ?? null, addonSelection] : allocationLines);
    const { promotionId, qualified, conflictGroupId, conflictGroupOptionId } = first;
    result.push(toEntry({ promotionId, qualified, ...(conflictGroupId ? { conflictGroupId } : {}), ...(conflictGroupOptionId ? { conflictGroupOptionId } : {}),
      lines, allocationId, ...(sharedQuota ? { sharedQuota } : {}),
      ...(addonSelection ? { addonSelection } : {}), ...(exclusiveKeys.length ? { exclusiveKeys } : {}) }, family));
  }
  return result.sort((left, right) => compare(left.key, right.key));
}

function additiveCampaignsValid(chosen: Choice[]) {
  const pending = new Set<string>();
  const activated = new Set<string>();
  for (const choice of chosen) {
    const awakens = choice.source.independent?.activatesCampaign;
    if (awakens === true) activated.add(choice.id);
    if (awakens === false) pending.add(choice.id);
  }
  return [...pending].every((id) => activated.has(id));
}

function futureMinimum(prices: SuffixPrices | undefined, group: number): number {
  if (!prices) return Infinity;
  let first = 0;
  let last = prices.length;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    if (prices[mid].group < group) first = mid + 1;
    else last = mid;
  }
  return prices[first]?.minimum ?? Infinity;
}

function minimumClaimCosts(choices: Choice[][]) {
  const suffix = new Map<string, SuffixPrices>();
  for (let group = choices.length - 1; group >= 0; group--) {
    for (const choice of choices[group]) {
      for (const [key, value] of choice.claims) {
        const prices = suffix.get(key) ?? [];
        const previous = prices.at(-1);
        const minimum = Math.min(value, previous?.minimum ?? Infinity);
        if (previous?.group === group) previous.minimum = minimum;
        else prices.push({ group, minimum });
        suffix.set(key, prices);
      }
    }
  }
  for (const prices of suffix.values()) prices.reverse();
  return suffix;
}

type Best = { total: bigint; path: Entry[]; terminals: Set<number> };

/** Keep the lexically first path with end sorted last, plus its feasible ends.
 * A divergent, greater key remains greater when merged with other components.
 * A feasible end can win or lose depending on whether there is a global suffix.
 */
function recordEqual(best: Best, entries: Entry[]) {
  let shared = 0;
  while (shared < entries.length && shared < best.path.length && entries[shared].key === best.path[shared].key) shared++;
  if (shared === entries.length) { best.terminals.add(shared); return; }
  if (shared < best.path.length && entries[shared].key > best.path[shared].key) return;
  best.path = entries;
  best.terminals = new Set([...best.terminals].filter((end) => end <= shared));
  best.terminals.add(entries.length);
}

function mergeOptimal(previous: Best | undefined, next: Best): Best {
  if (!previous || next.total < previous.total) return { ...next, terminals: new Set(next.terminals) };
  if (next.total > previous.total) return previous;
  recordEqual(previous, next.path);
  for (const end of next.terminals) {
    if (end !== next.path.length) recordEqual(previous, next.path.slice(0, end));
  }
  return previous;
}

/** Multiple-choice knapsack for a shared cart quota whose SKU assignments
 * have no other conflicts. Each state retains the canonical equal-cost suffix.
 */
function independentQuotaPlan(cart: Cart, component: Component, wideQuotas: ReturnType<typeof cartWideQuotas>,
  spend: (units: number) => void): Best | undefined {
  const priced = [...component.keys].map((key) => cart.get(key)!.totalCents);
  if (priced.some((subtotal) => subtotal === null)) return;
  const groupIds = new Map<string, string>();
  const skuIds = new Map<string, string>();
  const wide = new Map<string, Choice[]>();
  const fixed: Choice[] = [];
  const fixedKeys = new Set<string>();
  const regularIds = new Set<string>();
  let quotaId: string | undefined;
  for (const choice of component.choices) {
    const source = choice.source;
    if (choice.claims.size !== 1 || choice.qualifiers.size || choice.exclusiveKeys.size || source.fixedPriceCompanion
      || source.independent?.activatesCampaign !== undefined) return;
    const [key, amount] = choice.claims.entries().next().value!;
    if ((skuIds.has(key) && skuIds.get(key) !== choice.id)
      || (groupIds.has(choice.conflictGroupId) && groupIds.get(choice.conflictGroupId) !== choice.id)) return;
    skuIds.set(key, choice.id);
    groupIds.set(choice.conflictGroupId, choice.id);
    if (!source.sharedQuota) {
      if (amount >= cart.get(key)!.totalCents! || source.addonSelection || fixedKeys.has(key)
        || (!source.independent && regularIds.has(choice.id))) return;
      fixedKeys.add(key);
      regularIds.add(choice.id);
      fixed.push(choice);
      continue;
    }
    if (!source.sharedQuota.cartWide || (quotaId && quotaId !== source.sharedQuota.groupId)) return;
    quotaId = source.sharedQuota.groupId;
    const alternatives = wide.get(choice.id) ?? [];
    if (alternatives.length && !alternatives[0].claims.has(key)) return;
    alternatives.push(choice);
    wide.set(choice.id, alternatives);
  }
  if (!quotaId || [...wide.keys()].some((id) => regularIds.has(id))
    || [...wide.values()].some((choices) => fixedKeys.has(choices[0].claims.keys().next().value!))) return;
  const uniqueFixed = new Map<string, boolean>();
  for (const choice of fixed) {
    const independent = !!choice.source.independent;
    if (uniqueFixed.has(choice.id) && !(uniqueFixed.get(choice.id) && independent)) return;
    uniqueFixed.set(choice.id, independent);
  }

  const capacity = wideQuotas.groups.get(quotaId)!.capacity;
  let frontier = new Map<number, Best>([[0, { total: BigInt(0), path: [], terminals: new Set([0]) }]]);
  const sequence = [...wide.entries()].sort(([left], [right]) => compare(JSON.stringify(right), JSON.stringify(left)));
  for (const [, choices] of sequence) {
    const alternatives = choices.map((choice) => {
      const [key, amount] = choice.claims.entries().next().value!;
      return { cost: wideQuotas.costs.get(choice)!, difference: BigInt(amount) - BigInt(cart.get(key)!.totalCents!),
        entry: selectionEntries([choice])[0] };
    });
    const next = new Map<number, Best>();
    for (const [used, suffix] of frontier) {
      spend(1 + suffix.path.length + suffix.terminals.size);
      next.set(used, mergeOptimal(next.get(used), suffix));
      for (const { cost, difference, entry } of alternatives) {
        spend(1 + suffix.path.length + suffix.terminals.size);
        if (cost > capacity - used) continue;
        const amount = used + cost;
        next.set(amount, mergeOptimal(next.get(amount), { total: suffix.total + difference,
          path: [entry, ...suffix.path], terminals: new Set([...suffix.terminals].map((end) => end + 1)) }));
      }
    }
    frontier = next;
  }
  const fixedEntries = selectionEntries(fixed);
  const ordinary = priced.reduce<bigint>((sum, subtotal) => sum + BigInt(subtotal!), BigInt(0));
  const fixedDifference = fixed.reduce((sum, candidate) => {
    const [key, amount] = candidate.claims.entries().next().value!;
    return sum + BigInt(amount) - BigInt(cart.get(key)!.totalCents!);
  }, BigInt(0));
  let best: Best | undefined;
  for (const row of frontier.values()) {
    spend(1 + fixedEntries.length + row.path.length + row.terminals.size);
    const total = ordinary + fixedDifference + row.total;
    if (best && total > best.total) continue;
    for (const end of row.terminals) {
      spend(1 + fixedEntries.length + end);
      const path = [...fixedEntries, ...row.path.slice(0, end)].sort((left, right) => compare(left.key, right.key));
      best = mergeOptimal(best, { total, path, terminals: new Set([path.length]) });
    }
  }
  return best;
}

function removeDominatedChoices(choices: Choice[], spend: (units: number) => void) {
  const special: Choice[] = [];
  const byFootprint = new Map<string, { choice: Choice; total: bigint }>();
  for (const choice of choices) {
    spend(1 + choice.claims.size + choice.exclusiveKeys.size);
    if (choice.source.independent || choice.source.sharedQuota || choice.source.fixedPriceCompanion) { special.push(choice); continue; }
    const footprint = JSON.stringify([choice.id, choice.conflictGroupId, [...choice.claims.keys()].sort(),
      [...choice.qualifiers].sort(), [...choice.exclusiveKeys].sort(), Boolean(choice.source.addonSelection)]);
    const total = [...choice.claims.values()].reduce((sum, amount) => sum + BigInt(amount), BigInt(0));
    const other = byFootprint.get(footprint);
    if (!other || total < other.total || (total === other.total && choice.candidateKey < other.choice.candidateKey)) {
      byFootprint.set(footprint, { choice, total });
    }
  }
  return [...special, ...[...byFootprint.values()].map(({ choice }) => choice)];
}

function optimizeComponent(cart: Cart, component: Component, wideQuotas: ReturnType<typeof cartWideQuotas>,
  optional: ReadonlySet<string>, charge: () => void, spend: (units: number) => void): { best: Best; omitted: Set<string> } {
  // When all prices are known and the entire component is one exclusion group,
  // solve each offer once. A per-SKU search across mutually exclusive offers
  // would otherwise explore impossible mixtures before finding its lower bound.
  const first = component.choices[0];
  if (first?.source.conflictGroupId && component.choices.every((choice) => choice.conflictGroupId === first.conflictGroupId)
    && [...component.keys].every((key) => cart.get(key)!.totalCents !== null)) {
    const offers = new Map<string, Choice[]>();
    for (const choice of component.choices) {
      const option = JSON.stringify(choice.source.conflictGroupOptionId ? ['offer', choice.source.conflictGroupOptionId] : ['rule', choice.id]);
      const members = offers.get(option) ?? [];
      members.push(choice);
      offers.set(option, members);
    }
    if (offers.size > 1) {
      let best: Best | undefined;
      for (const choices of offers.values()) {
        spend(choices.length + component.keys.size);
        best = mergeOptimal(best, optimizeComponent(cart, { choices, keys: component.keys }, wideQuotas, optional, charge, spend).best);
      }
      return { best: best!, omitted: new Set() };
    }
  }
  const quotaPlan = component.choices.some((choice) => choice.source.sharedQuota?.cartWide)
    ? independentQuotaPlan(cart, component, wideQuotas, spend) : undefined;
  if (quotaPlan) return { best: quotaPlan, omitted: new Set<string>() };
  const { groups: quotaGroups, costs } = wideQuotas;
  const companionTargets = new Set(component.choices.flatMap((choice) =>
    choice.source.fixedPriceCompanion ? [choice.source.fixedPriceCompanion.promotionId] : []));
  const grouped = new Map<string, Choice[]>();
  const scores = new Map<Choice, { coverage: number; savings: bigint }>();
  for (const choice of removeDominatedChoices(component.choices, spend)) {
    const atomKey = choice.source.independent ? choice.claims.keys().next().value : null;
    const group = JSON.stringify([choice.id, atomKey]);
    const alternatives = grouped.get(group) ?? [];
    alternatives.push(choice);
    grouped.set(group, alternatives);
    let savings = BigInt(0);
    let coverage = 0;
    for (const [key, cost] of choice.claims) {
      const ordinary = cart.get(key)!.totalCents;
      if (ordinary === null) coverage++;
      else savings += BigInt(ordinary) - BigInt(cost);
    }
    scores.set(choice, { coverage, savings });
  }
  const rank = (left: Choice, right: Choice) => {
    const a = scores.get(left)!;
    const b = scores.get(right)!;
    return Number(companionTargets.has(right.id)) - Number(companionTargets.has(left.id))
      || b.coverage - a.coverage || (b.savings > a.savings ? 1 : b.savings < a.savings ? -1 : 0)
      || compare(left.candidateKey, right.candidateKey);
  };
  const choices = [...grouped.values()].map((alternatives) => alternatives.sort(rank)).sort((left, right) => rank(left[0], right[0]));
  const suffix = minimumClaimCosts(choices);
  const keys = [...component.keys];
  const choicesById = new Map<string, Choice[]>();
  const choicesByGroup = new Map<string, Choice[]>();
  const claimsBySku = new Map<string, Choice[]>();
  const blocked = new Map<string, Choice[]>();
  const demand = new Map<string, number>();
  const selected: Choice[] = [];
  const quotas = new Map([...quotaGroups].filter(([, quota]) => [...quota.qualifyingQuantity.keys()].some((key) => component.keys.has(key))));
  const remaining = new Map([...quotas].map(([id, quota]) => [id, quota.capacity]));

  function fits(choice: Choice) {
    spend(1 + choice.claims.size + choice.exclusiveKeys.size);
    if (!sameFamily(choicesById.get(choice.id)?.[0], choice)) return false;
    const offer = choicesByGroup.get(choice.conflictGroupId)?.[0];
    if (offer && conflictingOffers(offer, choice)) return false;
    for (const key of choice.exclusiveKeys) if (claimsBySku.has(key)) return false;
    for (const key of choice.claims.keys()) {
      if (blocked.has(key)) return false;
      const holders = claimsBySku.get(key);
      if (!holders) continue;
      if (!canShareClaim(choice, holders, key)) return false;
    }
    const cost = costs.get(choice);
    const group = choice.source.sharedQuota?.groupId;
    if (cost !== undefined && cost > remaining.get(group!)! - (demand.get(group!) ?? 0)) return false;
    if (choice.exclusiveKeys.size) {
      spend(quotas.size * choice.exclusiveKeys.size);
      for (const [id, quota] of quotas) {
        const blockedQuantity = [...choice.exclusiveKeys].reduce((sum, key) =>
          sum + (blocked.has(key) ? 0 : quota.qualifyingQuantity.get(key) ?? 0), 0);
        if ((demand.get(id) ?? 0) > remaining.get(id)! - blockedQuantity) return false;
      }
    }
    return true;
  }

  function track(index: Map<string, Choice[]>, key: string, choice: Choice, add: boolean) {
    const active = index.get(key) ?? [];
    if (add) active.push(choice);
    else active.pop();
    if (active.length) index.set(key, active);
    else index.delete(key);
  }

  function recordChoice(choice: Choice, add: boolean) {
    const direction = add ? 1 : -1;
    track(choicesById, choice.id, choice, add);
    track(choicesByGroup, choice.conflictGroupId, choice, add);
    for (const key of choice.claims.keys()) track(claimsBySku, key, choice, add);
    for (const key of choice.exclusiveKeys) {
      const prior = blocked.has(key);
      track(blocked, key, choice, add);
      if (prior !== blocked.has(key)) {
        for (const [id, quota] of quotas) remaining.set(id, remaining.get(id)! - direction * (quota.qualifyingQuantity.get(key) ?? 0));
      }
    }
    const cost = costs.get(choice);
    if (cost !== undefined) {
      const id = choice.source.sharedQuota!.groupId;
      demand.set(id, (demand.get(id) ?? 0) + direction * cost);
    }
    if (add) selected.push(choice);
    else selected.pop();
  }

  function assess(start: number, omit: ReadonlySet<string>, required: ReadonlySet<string>) {
    spend(1 + keys.length);
    let total = BigInt(0);
    for (const key of keys) {
      const holders = claimsBySku.get(key);
      const ordinary = cart.get(key)!.totalCents;
      const benefit = holders?.find((holder) => !holder.qualifiers.has(key));
      const priced = benefit ?? holders?.[0];
      let price: number;
      if (priced) {
        price = priced.claims.get(key)!;
        // A selected qualifier can be replaced by its named fixed companion.
        if (!benefit && start < choices.length) price = Math.min(price, futureMinimum(suffix.get(key), start));
      } else {
        const fallback = ordinary ?? (omit.has(key) && !required.has(key) ? 0 : Infinity);
        price = Math.min(fallback, futureMinimum(suffix.get(key), start));
      }
      if (price === Infinity) return null;
      total += BigInt(price);
    }
    return total;
  }

  function search(omit: ReadonlySet<string>, required: ReadonlySet<string>, feasibilityOnly: boolean) {
    let best: Best | undefined;
    const record = (total: bigint) => {
      spend(1 + selected.reduce((work, choice) => work + choice.claims.size + (choice.source.sharedQuota?.selections.length ?? 0), 0));
      if (!additiveCampaignsValid(selected) || !claimedQuotasValid(selected)) return;
      if (feasibilityOnly) { best = { total, path: [], terminals: new Set() }; return; }
      const entries = selectionEntries(selected);
      if (!best || total < best.total) best = { total, path: entries, terminals: new Set([entries.length]) };
      else recordEqual(best, entries);
    };
    // Start with a feasible greedy upper bound when one is available. All
    // subsequent pruning uses the independent per-SKU optimistic lower bound.
    if (!feasibilityOnly) {
      for (const alternatives of choices) {
        const preferred = alternatives.find((choice) => fits(choice) && (scores.get(choice)!.coverage > 0 || scores.get(choice)!.savings > BigInt(0)));
        if (preferred) recordChoice(preferred, true);
      }
      const total = assess(choices.length, omit, required);
      if (total !== null) record(total);
      while (selected.length) recordChoice(selected.at(-1)!, false);
    }
    type Frame = { group: number; next: number; picked?: Choice };
    const stack: Frame[] = [{ group: 0, next: -1 }];
    const backtrack = () => {
      const picked = stack.pop()?.picked;
      if (picked) recordChoice(picked, false);
    };
    while (stack.length) {
      const frame = stack.at(-1)!;
      if (frame.next < 0) {
        charge();
        frame.next = 0;
        const lower = assess(frame.group, omit, required);
        if (lower === null || (best && lower > best.total)) { backtrack(); continue; }
        if (frame.group === choices.length) {
          record(lower);
          backtrack();
          if (feasibilityOnly && best) break;
          continue;
        }
      }
      const alternatives = choices[frame.group];
      if (frame.next > alternatives.length) { backtrack(); continue; }
      const picked = alternatives[frame.next++];
      if (picked && !fits(picked)) { charge(); continue; }
      if (picked) recordChoice(picked, true);
      stack.push({ group: frame.group + 1, next: -1, picked });
    }
    while (stack.length) backtrack();
    return best;
  }

  const allMissing = new Set(keys.filter((key) => optional.has(key) && cart.get(key)!.totalCents === null));
  const empty = new Set<string>();
  const full = search(empty, empty, false);
  if (full) return { best: full, omitted: empty };
  if (!allMissing.size) throw new Error('PROMOTION_PRICE_COVERAGE_REQUIRED');

  // A family of feasible coverage sets has a unique maximal set precisely
  // when its union is feasible. Probe each coverable SKU within its component.
  const union = new Set<string>();
  for (const key of allMissing) {
    if (suffix.has(key) && search(allMissing, new Set([key]), true)) union.add(key);
  }
  if (union.size === allMissing.size) throw new Error('PROMOTION_COVERAGE_CONFLICT');
  const best = search(allMissing, union, false);
  if (!best) throw new Error(union.size ? 'PROMOTION_COVERAGE_CONFLICT' : 'PROMOTION_PRICE_COVERAGE_REQUIRED');
  return { best, omitted: new Set([...allMissing].filter((key) => !union.has(key))) };
}

type ExclusionProposal = { excludedPromotionIds: string[]; targets: Set<string> };

/** Find activities that would improve if specific competing winners were removed. */
export function findPromotionExclusionProposals(cart: Cart, candidates: Choice[], selected: Choice[],
  excludable: ReadonlySet<string>, maxExclusions: number) {
  const proposals = new Map<string, ExclusionProposal>();
  if (!excludable.size) return proposals;
  const { groups: quotas, costs } = cartWideQuotas(cart, candidates);
  const coveredBy = new Map<string, string>();
  for (const choice of selected) {
    for (const key of choice.claims.keys()) {
      if (cart.get(key)!.totalCents === null) coveredBy.set(key, choice.id);
    }
  }
  const coverageProviders = new Map<string, Set<string>>();
  if (coveredBy.size) {
    for (const choice of candidates) {
      for (const key of choice.claims.keys()) {
        if (!coveredBy.has(key)) continue;
        const ids = coverageProviders.get(key) ?? new Set<string>();
        ids.add(choice.id);
        coverageProviders.set(key, ids);
      }
    }
  }
  const savings = (choice: Choice) => {
    let result = BigInt(0);
    for (const line of choice.source.lines) {
      const original = cart.get(promotionSkuKey(line))!;
      if (original.totalCents !== null) {
        result += BigInt(original.totalCents) - BigInt(choice.claims.get(promotionSkuKey(line))!);
      } else {
        const ordinary = new Map(original.ordinaryBands?.map((band) => [band.sourceLineId, band.unitCents]));
        for (const band of line.priceBands ?? []) {
          const baseline = ordinary.get(band.sourceLineId!);
          if (baseline != null) result += (BigInt(baseline) - BigInt(band.unitCents)) * BigInt(band.quantity);
        }
      }
    }
    return result;
  };
  const selectedSavings = new Map(selected.map((choice) => [choice, savings(choice)]));
  const selectedById = new Map<string, Choice[]>();
  for (const choice of selected) {
    const prior = selectedById.get(choice.id) ?? [];
    prior.push(choice);
    selectedById.set(choice.id, prior);
  }

  let work = 0;
  for (const candidate of candidates) {
    if (work > 250000 || proposals.size >= 12) break;
    work += 1 + candidate.claims.size;
    const replaces = (selectedChoice: Choice) => selectedChoice.id === candidate.id
      && (!candidate.source.independent || [...candidate.claims.keys()].some((key) => selectedChoice.claims.has(key)));
    const ownSavings = (selectedById.get(candidate.id) ?? []).reduce((total, choice) =>
      replaces(choice) ? total + selectedSavings.get(choice)! : total, BigInt(0));
    const candidateSavings = savings(candidate);
    const competesForCoverage = [...candidate.claims.keys()].some((key) => {
      const winner = coveredBy.get(key);
      return winner !== undefined && winner !== candidate.id && excludable.has(winner);
    });
    if (!competesForCoverage && (candidateSavings <= BigInt(0) || candidateSavings <= ownSavings)) continue;

    const retained = selected.filter((choice) => !replaces(choice));
    const fits = (exclusions: ReadonlySet<string>) => {
      const active = retained.filter((choice) => !exclusions.has(choice.id));
      const bySku = new Map<string, Choice[]>();
      const exclusive = new Set(candidate.exclusiveKeys);
      const demand = new Map<string, number>();
      for (const choice of [candidate, ...active]) {
        const quotaCost = costs.get(choice);
        if (quotaCost !== undefined) {
          const id = choice.source.sharedQuota!.groupId;
          demand.set(id, (demand.get(id) ?? 0) + quotaCost);
        }
        work += 1 + choice.claims.size + choice.exclusiveKeys.size
          + (choice.source.sharedQuota ? choice.source.sharedQuota.qualifiers.length + choice.source.sharedQuota.selections.length : 0);
        if (work > 250000) return false;
        if (choice === candidate) continue;
        if (conflictingOffers(choice, candidate)) return false;
        if ([...choice.exclusiveKeys].some((key) => candidate.claims.has(key))) return false;
        for (const key of choice.exclusiveKeys) exclusive.add(key);
        for (const key of choice.claims.keys()) {
          if (candidate.exclusiveKeys.has(key)) return false;
          if (!candidate.claims.has(key)) continue;
          const holders = bySku.get(key) ?? [];
          holders.push(choice);
          bySku.set(key, holders);
        }
      }
      if ([...bySku].some(([key, holders]) => !canShareClaim(candidate, holders, key))) return false;
      for (const [id, used] of demand) {
        const quota = quotas.get(id)!;
        work += exclusive.size;
        const blocked = [...exclusive].reduce((sum, key) => sum + (quota.qualifyingQuantity.get(key) ?? 0), 0);
        if (used > quota.capacity - blocked) return false;
      }
      return claimedQuotasValid([candidate, ...active]);
    };
    if (fits(new Set())) continue;

    const record = (ids: ReadonlySet<string>) => {
      if (work > 250000 || !ids.size || ids.size > maxExclusions) return;
      // Removing a winner must leave a qualified price source for each
      // currently priced SKU without an ordinary price.
      for (const [key, winner] of coveredBy) {
        if (!ids.has(winner)) continue;
        const providers = coverageProviders.get(key)!;
        work += providers.size;
        if (work > 250000 || [...providers].every((id) => ids.has(id))) return;
      }
      const excludedPromotionIds = [...ids].sort();
      const key = JSON.stringify(excludedPromotionIds);
      const proposal = proposals.get(key) ?? { excludedPromotionIds, targets: new Set<string>() };
      proposal.targets.add(candidate.id);
      proposals.set(key, proposal);
    };
    const related = new Set<string>();
    const quota = candidate.source.sharedQuota;
    for (const choice of retained) {
      if (work > 250000 || !excludable.has(choice.id)) continue;
      work += 1 + choice.claims.size + choice.exclusiveKeys.size;
      if (conflictingOffers(choice, candidate)
        || [...choice.claims.keys()].some((key) => candidate.claims.has(key) || candidate.exclusiveKeys.has(key))
        || [...choice.exclusiveKeys].some((key) => candidate.claims.has(key) || (quota && quotas.get(quota.groupId)?.qualifyingQuantity.has(key)))
        || (choice.source.sharedQuota && (choice.source.sharedQuota.groupId === quota?.groupId
          || choice.source.sharedQuota.qualifiers.some((entry) => candidate.exclusiveKeys.has(promotionSkuKey(entry)))))) {
        related.add(choice.id);
      }
    }
    let singleton = false;
    for (const id of related) {
      if (proposals.size >= 12 || work > 250000) break;
      const one = new Set([id]);
      if (fits(one)) {
        record(one);
        singleton = true;
      }
    }
    if (singleton) continue;
    if (related.size > 1 && fits(related)) {
      // Keep only exclusions needed to admit the competing allocation.
      for (const id of related) {
        const without = new Set([...related].filter((entry) => entry !== id));
        if (fits(without)) related.delete(id);
      }
      record(related);
    }
  }
  return proposals;
}

export function searchPromotionPlan(cart: Cart, candidates: Choice[], maxNodes: number, optionalCoverage?: ReadonlySet<string>) {
  let nodes = 0;
  const charge = () => { if (++nodes > maxNodes) throw new Error('PROMOTION_SOLVER_LIMIT'); };
  let work = 0;
  const maxWork = Math.min(Number.MAX_SAFE_INTEGER, Math.max(256, maxNodes * 32));
  const spend = (units: number) => {
    work += units;
    if (!Number.isSafeInteger(work) || work > maxWork) throw new Error('PROMOTION_SOLVER_LIMIT');
  };
  const independent = new Map<string, { group: string; orders: Map<string, number>; keysByOrder: Map<number, string>; quota?: string }>();
  const offerByPromotion = new Map<string, string | undefined>();
  for (const choice of candidates) {
    if (offerByPromotion.has(choice.id) && offerByPromotion.get(choice.id) !== choice.source.conflictGroupOptionId) throw candidateError();
    offerByPromotion.set(choice.id, choice.source.conflictGroupOptionId);
    if (!choice.source.independent) continue;
    const axis = independent.get(choice.id) ?? { group: choice.conflictGroupId, orders: new Map(), keysByOrder: new Map(), quota: choice.source.sharedQuota?.groupId };
    const key = choice.claims.keys().next().value!;
    const order = choice.source.independent.order;
    if (axis.group !== choice.conflictGroupId || axis.quota !== choice.source.sharedQuota?.groupId
      || (axis.orders.has(key) && axis.orders.get(key) !== order) || (axis.keysByOrder.has(order) && axis.keysByOrder.get(order) !== key)) throw candidateError();
    axis.orders.set(key, order);
    axis.keysByOrder.set(order, key);
    independent.set(choice.id, axis);
  }
  const components = connectedComponents(candidates);
  const quotas = cartWideQuotas(cart, candidates);
  const omitted = new Set<string>();
  const covered = new Set<string>();
  const optional = optionalCoverage ?? new Set<string>();
  let totalCents = BigInt(0);
  const optimals = components.map((component) => {
    const result = optimizeComponent(cart, component, quotas, optional, charge, spend);
    for (const key of component.keys) covered.add(key);
    for (const key of result.omitted) omitted.add(key);
    totalCents += result.best.total;
    return { ...result.best, cursor: 0 };
  });
  for (const [key, line] of cart) {
    if (covered.has(key)) continue;
    if (line.totalCents !== null) totalCents += BigInt(line.totalCents);
    else if (optional.has(key)) omitted.add(key);
    else throw new Error('PROMOTION_PRICE_COVERAGE_REQUIRED');
  }
  if (totalCents > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('INVALID_PROMOTION_AMOUNT');
  const selected: QualifiedPlanCandidate[] = [];
  const selectedChoices: Choice[] = [];
  while (optimals.some((component) => !component.terminals.has(component.cursor))) {
    const next = optimals.reduce<typeof optimals[number] | undefined>((smallest, component) => {
      const entry = component.path[component.cursor];
      if (!entry) return smallest;
      return !smallest || entry.key < smallest.path[smallest.cursor].key ? component : smallest;
    }, undefined)!;
    const entry = next.path[next.cursor++];
    selected.push(entry.candidate);
    selectedChoices.push(...entry.choices);
  }

  // The authoritative source allocations stay immutable for replay and audit.
  const byId = new Map(selected.map((candidate) => [candidate.promotionId, candidate]));
  const assignments = selected.map((candidate) => {
    const companion = candidate.fixedPriceCompanion;
    const fixed = companion && byId.get(companion.promotionId);
    if (!fixed) return candidate;
    const repriced = new Set(fixed.lines.filter((line) => line.role !== 'qualifier').map(promotionSkuKey));
    return { ...candidate, lines: candidate.lines.filter((line) => !companion.qualifiers.includes(promotionSkuKey(line))
      || !repriced.has(promotionSkuKey(line))) };
  });
  return { totalCents: Number(totalCents), promotionIds: selected.map((candidate) => candidate.promotionId),
    allocationIds: selected.map((candidate) => candidate.allocationId ?? candidate.promotionId), selected, assignments, omitted, selectedChoices };
}
