import type { PromotionDefinition } from '@/data/promotion-foundation';

type GroupedLine = { groupKey: string; quantity: number; sameSkuKey: string; unitPriceCents: number | null };
export type GroupPriceTie = { indices: number[]; winners: number };
type VisitOrder = (ordered: number[], counts: readonly number[], traceTie?: boolean) => GroupPriceTie | void;
type Charge = (units?: number) => void;

function applicationCount(definition: PromotionDefinition, totals: readonly number[]): number {
  let count = definition.repeat ? definition.maxApplications ?? Number.POSITIVE_INFINITY : 1;
  for (const [index, group] of definition.groups.entries()) {
    const available = totals[index] / group.quantity;
    const capacity = group.role === 'benefit' && definition.partialBenefit
      ? Math.ceil(available) : Math.floor(available);
    count = Math.min(count, capacity);
  }
  return count;
}

function freeUnitBatches(definition: PromotionDefinition, lines: readonly GroupedLine[]) {
  const size = definition.groups[0].quantity;
  const capacities = new Map<string, number>();
  const keys = lines.map((line) => definition.template === 'same-sku-gift' ? line.sameSkuKey : '');
  keys.forEach((key, index) => capacities.set(key, (capacities.get(key) ?? 0) + lines[index].quantity));
  let available = 0;
  for (const [key, quantity] of capacities) {
    const complete = Math.floor(quantity / size) * size;
    capacities.set(key, complete);
    available += complete;
  }
  const cap = definition.repeat ? definition.maxApplications ?? Number.POSITIVE_INFINITY : 1;
  return { keys, capacities, size, maximum: Math.min(available, cap * size) };
}

function directQuantity(definition: PromotionDefinition, available: number): number {
  const size = definition.groups[0].quantity;
  const applications = definition.repeat ? definition.maxApplications ?? available : 1;
  const quantity = Math.min(available, applications * size);
  return definition.partialBenefit ? quantity : Math.min(quantity, Math.floor(available / size) * size);
}

/**
 * Visit only vectors that can contribute a reservation. For ordinary
 * reservations, discard any units the evaluator would leave unreserved:
 * every qualifier still supports the same application count, and each
 * trimmed benefit still covers that count (including a partial last group).
 * The trimmed vector occurs earlier in the original lexicographic traversal.
 * Free-unit rules can also drop unreserved tails: the same price order
 * within each real-SKU batch still places its free units at the same offsets.
 * With no leftovers, only free-unit placement and the group-price
 * remainder tie-break depend on the order of the selected SKUs.
 */
export function forEachPromotionOrder(
  definition: PromotionDefinition, lines: readonly GroupedLine[], charge: Charge, visit: VisitOrder,
): void {
  const groups = definition.groups;
  charge(1 + groups.length + lines.length);
  const groupIndices = new Map(groups.map(({ key }, index) => [key, index]));
  const memberships = lines.map(({ groupKey }) => groupIndices.get(groupKey)!);
  const available = groups.map(() => 0);
  lines.forEach(({ quantity }, index) => { available[memberships[index]] += quantity; });
  const minimum = groups.map(({ role, quantity }) => role === 'benefit' && definition.partialBenefit ? 1 : quantity);
  if (minimum.some((quantity, index) => quantity > available[index])) return;

  const freeUnits = definition.template === 'same-sku-gift' || definition.template === 'buy-n-get-m';
  const batches = freeUnits ? freeUnitBatches(definition, lines) : null;
  if (batches && batches.maximum < batches.size) return;
  const direct = definition.template === 'direct-price';
  const maxApplications = freeUnits || direct ? 0 : applicationCount(definition, available);
  const maximum = groups.map(({ quantity }, index) => {
    if (batches) return batches.maximum;
    if (direct) return directQuantity(definition, available[index]);
    return Math.min(available[index], maxApplications * quantity);
  });
  const reservedByBatch = new Map<string, number>();
  const counts = lines.map(() => 0);
  const totals = groups.map(() => 0);
  const remaining = [...available];

  function permutations(indices: number[], ordered: number[], fixed: number[] = []) {
    charge(1 + indices.length);
    if (!indices.length) {
      visit(fixed.length ? [...fixed, ...ordered] : ordered, counts);
      return;
    }
    for (const [index, sku] of indices.entries()) {
      permutations([...indices.slice(0, index), ...indices.slice(index + 1)], [...ordered, sku], fixed);
    }
  }

  function visitFreeUnits(ordered: number[], keys: readonly string[]) {
    // Ordinary price sets the order independently in each real-SKU batch.
    // Only rows tied at the same price within a batch can move a free unit.
    charge(ordered.length);
    const byPrice = new Map<string, number[]>();
    for (const index of ordered) {
      const key = JSON.stringify([keys[index], lines[index].unitPriceCents]);
      const indices = byPrice.get(key) ?? [];
      indices.push(index);
      byPrice.set(key, indices);
    }
    const tied = [...byPrice.values()].filter((indices) => indices.length > 1);
    if (tied.length === 0) {
      visit(ordered, counts);
    } else if (tied.length === 1) {
      const indices = new Set(tied[0]);
      permutations(tied[0], [], ordered.filter((index) => !indices.has(index)));
    } else {
      // Keep the original first-discovery order for multiple tied cohorts.
      permutations(ordered, []);
    }
  }

  function visitGroupPrice(ordered: number[]) {
    const tie = visit(ordered, counts, true);
    if (!tie) return;
    // Shares above the marginal remainder always receive the extra cent.
    // Only the winner set within the tied cohort can change a line total.
    const { indices, winners } = tie;
    const tied = new Set(indices);
    const fixed = ordered.filter((index) => !tied.has(index));
    const chosen = new Set<number>();
    let first = true;
    function choose(start: number, left: number) {
      charge();
      if (!left) {
        // The first subset is already covered by the sorted evaluation.
        if (first) { first = false; return; }
        charge(ordered.length);
        visit([...fixed, ...chosen, ...indices.filter((index) => !chosen.has(index))], counts);
        return;
      }
      for (let i = start; i <= indices.length - left; i++) {
        const index = indices[i];
        chosen.add(index);
        choose(i + 1, left - 1);
        chosen.delete(index);
      }
    }
    choose(0, winners);
  }

  function visitVector() {
    charge(1 + groups.length);
    if (!freeUnits) {
      if (direct) {
        if (totals[0] !== directQuantity(definition, totals[0])) return;
      } else {
        const applications = applicationCount(definition, totals);
        // A partial benefit group can consume fewer than its quota. All
        // qualifiers and whole benefit groups must consume the entire quota.
        if (groups.some(({ role, quantity }, index) => {
          const quota = applications * quantity;
          return role === 'benefit' && definition.partialBenefit ? totals[index] > quota : totals[index] !== quota;
        })) return;
      }
    }
    charge(lines.length);
    if (batches && [...reservedByBatch.values()].some((quantity) => quantity % batches.size)) return;
    const ordered = counts.flatMap((count, index) => count ? [index] : []);
    if (batches) {
      visitFreeUnits(ordered, batches.keys);
    } else if (definition.benefit.kind === 'group-price') {
      visitGroupPrice(ordered);
    } else {
      visit(ordered, counts);
    }
  }

  function vectors(index: number) {
    charge();
    if (index === lines.length) {
      visitVector();
      return;
    }
    const group = memberships[index];
    const { quantity } = lines[index];
    const previous = totals[group];
    remaining[group] -= quantity;
    const low = Math.max(0, minimum[group] - previous - remaining[group]);
    const batch = batches?.keys[index];
    const previousBatch = batch === undefined ? 0 : reservedByBatch.get(batch) ?? 0;
    const batchLimit = batch === undefined ? quantity : batches!.capacities.get(batch)! - previousBatch;
    const high = Math.min(quantity, maximum[group] - previous, batchLimit);
    for (let count = low; count <= high; count++) {
      counts[index] = count;
      totals[group] = previous + count;
      if (batch !== undefined) reservedByBatch.set(batch, previousBatch + count);
      vectors(index + 1);
    }
    if (batch !== undefined) reservedByBatch.set(batch, previousBatch);
    totals[group] = previous;
    remaining[group] += quantity;
  }
  vectors(0);
}
