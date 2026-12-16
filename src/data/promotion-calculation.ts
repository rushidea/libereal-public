import { parsePromotionDefinition, promotionSkuKey, sameSkuAddonUnitPrice, validatePromotionBindings,
  type PromotionAssignment, type PromotionDefinition } from './promotion-foundation';

export interface BoundPromotion extends PromotionAssignment {
  name: string;
  version: number;
  priority?: number;
  exclusive?: boolean;
  /** Internal alias used to prevent multiple option candidates from one static rule. */
  legacyRuleIdentity?: string;
  definition: PromotionDefinition;
}
export interface PromotionPricingLine {
  id: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  unitPriceCents: number;
  basePriceCents: number;
  /** Trusted real-SKU identity when a SKU has been split into source rows. */
  sameSkuGroupKey?: string;
  minimumUnitCents?: number | null;
}
export interface PromotionStatus {
  id: string;
  name: string;
  version: number;
  qualified: boolean;
  groups: Array<{ key: string; unit: string; current: number; required: number; remaining: number }>;
  discountedQuantity: number;
  discountCents: number;
  message: string;
}
export interface PromotionCalculation {
  discountCents: number;
  lineDiscounts: Record<string, number>;
  lineRules: Record<string, { id: string; version: number }>;
  lineAllocations: Record<string, Array<{ id: string; version: number; quantity: number; discountCents: number; benefitQuantity?: number }>>;
  appliedRules: Record<string, number>;
  statuses: PromotionStatus[];
}

function integer(value: number, minimum = 0) {
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error('INVALID_PROMOTION_AMOUNT');
  return value;
}

/** 商品身份与基准价格须由服务端核验。此函数只分配优惠，从不增添购物车商品。 */
export function calculateBoundPromotions(lines: PromotionPricingLine[], campaigns: BoundPromotion[], now = new Date(), options?: {
  reserveFreeUnitsInPriceOrder?: boolean;
  exactMoneyAllocation?: boolean;
  onExactGroupPriceTie?: (lineIds: string[], winners: number) => void;
}): PromotionCalculation {
  const result: PromotionCalculation = { discountCents: 0, lineDiscounts: {}, lineRules: {}, lineAllocations: {}, appliedRules: {}, statuses: [] };
  const ids = new Set<string>();
  for (const line of lines) {
    if (ids.has(line.id)) throw new Error('DUPLICATE_PROMOTION_LINE');
    ids.add(line.id);
    integer(line.quantity, 1); integer(line.unitPriceCents); integer(line.basePriceCents);
    integer(line.quantity * Math.max(line.unitPriceCents, line.basePriceCents));
  }
  const remaining = new Map(lines.map((line) => [line.id, line.quantity]));
  const active = campaigns.filter((campaign) => campaign.status === 'active'
    && campaign.startsAt <= now && campaign.endsAt > now)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id));
  for (const campaign of active) {
    validatePromotionBindings(campaign.definition, campaign.bindings);
  }
  for (const campaign of active) {
    const beforeCampaign = new Map(remaining);
    const beforeLineDiscounts = { ...result.lineDiscounts };
    const definition = parsePromotionDefinition(campaign.definition);
    const bindings = new Map(campaign.bindings.map((binding) => [promotionSkuKey(binding), binding.groupKey]));
    const participating = lines.filter((line) => bindings.has(promotionSkuKey(line)))
      .sort((a, b) => a.id.localeCompare(b.id));
    if (!participating.length) continue;
    const groupLines = (key: string) => participating.filter((line) => bindings.get(promotionSkuKey(line)) === key);
    const availableQuantity = (line: PromotionPricingLine) => remaining.get(line.id) ?? 0;
    const groups = definition.groups.map((group) => {
      const current = groupLines(group.key).reduce((sum, line) => sum + availableQuantity(line), 0);
      return { key: group.key, unit: group.unit, current, required: group.quantity, remaining: Math.max(0, group.quantity - current) };
    });
    const qualifiers = definition.groups.filter((group) => group.role !== 'benefit');
    let applications = qualifiers.length ? Math.min(...qualifiers.map((group) =>
      Math.floor(groupLines(group.key).reduce((sum, line) => sum + availableQuantity(line), 0) / group.quantity))) : 1;
    if (!definition.repeat) applications = Math.min(applications, 1);
    if (definition.maxApplications !== null) applications = Math.min(applications, definition.maxApplications);
    if (!['direct-price', 'same-sku-gift', 'buy-n-get-m'].includes(definition.template)) {
      for (const group of definition.groups.filter((entry) => entry.role === 'benefit')) {
        const count = groupLines(group.key).reduce((sum, line) => sum + availableQuantity(line), 0);
        const benefitApplications = definition.partialBenefit
          ? (count > 0 ? Math.ceil(count / group.quantity) : 0)
          : Math.floor(count / group.quantity);
        applications = Math.min(applications, benefitApplications);
      }
    }
    let discountCents = 0;
    let discountedQuantity = 0;
    const sameSkuPrice = sameSkuAddonUnitPrice(definition);
    const sameSkuBenefits = sameSkuPrice === null ? null : new Map<string, number>();
    const allocationDiscounts = new Map<string, number>();
    const allocations = new Map<string, number>();
    const reserve = (candidates: PromotionPricingLine[], quantity: number) => {
      for (const line of candidates) {
        const count = Math.min(quantity, availableQuantity(line));
        if (!count) continue;
        remaining.set(line.id, availableQuantity(line) - count);
        allocations.set(line.id, (allocations.get(line.id) ?? 0) + count);
        quantity -= count;
        if (!quantity) break;
      }
      return quantity === 0;
    };
    const apply = (line: PromotionPricingLine, quantity: number, promotionalTotal: number) => {
      const saving = Math.max(0, integer(line.unitPriceCents * quantity) - integer(promotionalTotal));
      if (saving > 0) result.lineDiscounts[line.id] = integer((result.lineDiscounts[line.id] ?? 0) + saving);
      discountCents = integer(discountCents + saving);
      discountedQuantity += quantity;
      allocationDiscounts.set(line.id, integer((allocationDiscounts.get(line.id) ?? 0) + saving));
    };
    const sameSku = definition.template === 'same-sku-gift';
    const buyN = definition.template === 'buy-n-get-m';
    if (sameSku || buyN) {
      const size = definition.groups[0].quantity;
      const free = definition.freeQuantity!;
      const groupingKey = (line: PromotionPricingLine) => line.sameSkuGroupKey ?? promotionSkuKey(line);
      const batches = sameSku ? [...new Set(participating.map(groupingKey))].map((key) =>
        participating.filter((line) => groupingKey(line) === key)) : [participating];
      let remainingApplications = definition.repeat ? definition.maxApplications ?? Number.MAX_SAFE_INTEGER : 1;
      applications = 0;
      for (const batch of batches) {
        const count = batch.reduce((sum, line) => sum + availableQuantity(line), 0);
        const allowed = Math.min(Math.floor(count / size), remainingApplications);
        remainingApplications -= allowed;
        applications += allowed;
        let offset = 0;
        const freeBefore = (position: number) => Math.floor(position / size) * free + Math.max(0, position % size - (size - free));
        const priceOrderedBatch = [...batch].sort((a, b) => b.unitPriceCents - a.unitPriceCents || a.id.localeCompare(b.id));
        for (const line of priceOrderedBatch) {
          const lineQuantity = availableQuantity(line);
          const end = Math.min(offset + lineQuantity, allowed * size);
          const start = Math.min(offset, allowed * size);
          const benefitQuantity = freeBefore(end) - freeBefore(start);
          const benefitUnitPrice = sameSkuPrice === null ? 0
            : Math.min(line.unitPriceCents, Math.max(line.minimumUnitCents ?? 0, sameSkuPrice));
          sameSkuBenefits?.set(line.id, benefitQuantity);
          apply(line, benefitQuantity, benefitQuantity * benefitUnitPrice);
          offset += lineQuantity;
        }
        reserve(sameSkuPrice !== null || options?.reserveFreeUnitsInPriceOrder ? priceOrderedBatch : batch, allowed * size);
      }
    } else if (applications > 0) {
      for (const group of qualifiers) {
        reserve(groupLines(group.key), applications * group.quantity);
      }
      for (const group of definition.groups.filter((entry) => entry.role !== 'qualifier')) {
        const available = groupLines(group.key);
        const count = group.role === 'qualifier-and-benefit'
          ? available.reduce((sum, line) => sum + (allocations.get(line.id) ?? 0), 0)
          : available.reduce((sum, line) => sum + availableQuantity(line), 0);
        let quota = definition.template === 'direct-price'
          ? Math.min(count, definition.repeat ? (definition.maxApplications ?? count) * group.quantity : group.quantity)
          : applications * group.quantity;
        if (!definition.partialBenefit) quota = Math.min(quota, Math.floor(count / group.quantity) * group.quantity);
        const selected: Array<{ line: PromotionPricingLine; quantity: number }> = [];
        for (const line of available) {
          const quantity = Math.min(quota, group.role === 'qualifier-and-benefit'
            ? allocations.get(line.id) ?? 0 : availableQuantity(line));
          quota -= quantity;
          if (quantity) selected.push({ line, quantity });
        }
        if (group.role === 'benefit') reserve(available, selected.reduce((sum, item) => sum + item.quantity, 0));
        if (definition.benefit.kind === 'group-price') {
          if (options?.exactMoneyAllocation) {
            // Individual line amounts are safe cents. A whole group's ordinary
            // total may exceed that range even when its payable total fits.
            const capacities = selected.map(({ line, quantity }) => BigInt(integer(line.unitPriceCents * quantity)));
            const zero = BigInt(0);
            const total = capacities.reduce((sum, capacity) => sum + capacity, zero);
            if (total === zero) continue;
            const count = selected.reduce((sum, item) => sum + BigInt(item.quantity), zero);
            const size = BigInt(group.quantity);
            if (count % size !== zero) throw new Error('INVALID_PROMOTION_AMOUNT');
            const groupTarget = BigInt(definition.benefit.groupPriceCents) * (count / size);
            const target = groupTarget < total ? groupTarget : total;
            const floors = selected.map(({ line, quantity }) => BigInt(integer((line.minimumUnitCents ?? 0) * quantity)));
            const floorTotal = floors.reduce((sum, floor) => sum + floor, zero);
            if (floorTotal > target) {
              applications = 0; discountCents = 0; discountedQuantity = 0;
              result.lineDiscounts = beforeLineDiscounts;
              allocationDiscounts.clear();
              break;
            }
            const capacityTotal = total - floorTotal;
            const remainderTarget = target - floorTotal;
            const shares = selected.map(({ line, quantity }, index) => {
              const capacity = capacities[index];
              const floor = floors[index];
              if (floor > capacity) throw new Error('INVALID_PROMOTION_AMOUNT');
              const numerator = remainderTarget * (capacity - floor);
              return { line, quantity, capacity, price: floor + (capacityTotal ? numerator / capacityTotal : zero),
                remainder: capacityTotal ? numerator % capacityTotal : zero };
            });
            let remainder = target - shares.reduce((sum, share) => sum + share.price, zero);
            const order = [...shares].sort((a, b) => a.remainder === b.remainder
              ? (a.line.id < b.line.id ? -1 : a.line.id > b.line.id ? 1 : 0)
              : a.remainder > b.remainder ? -1 : 1);
            if (options.onExactGroupPriceTie && remainder > zero) {
              const eligible = order.filter((share) => share.price < share.capacity);
              const awards = Number(remainder);
              const boundary = eligible[awards - 1];
              if (boundary && eligible[awards]?.remainder === boundary.remainder) {
                const first = eligible.findIndex((share) => share.remainder === boundary.remainder);
                const tied = eligible.filter((share) => share.remainder === boundary.remainder);
                options.onExactGroupPriceTie(tied.map(({ line }) => line.id), awards - first);
              }
            }
            const one = BigInt(1);
            for (const share of order) {
              if (remainder > zero && share.price < share.capacity) { share.price += one; remainder -= one; }
            }
            if (remainder !== zero) throw new Error('INVALID_PROMOTION_AMOUNT');
            for (const share of shares) apply(share.line, share.quantity, Number(share.price));
          } else {
            const total = selected.reduce((sum, item) => sum + item.line.unitPriceCents * item.quantity, 0);
            if (total === 0) continue;
            const selectedCount = selected.reduce((sum, item) => sum + item.quantity, 0);
            const target = Math.min(total, definition.benefit.groupPriceCents * (selectedCount / group.quantity));
            let remainingTarget = target;
            selected.forEach(({ line, quantity }, index) => {
              const price = index === selected.length - 1 ? remainingTarget : Math.floor(target * (line.unitPriceCents * quantity / total));
              remainingTarget -= price;
              apply(line, quantity, price);
            });
          }
        } else {
          for (const { line, quantity } of selected) {
            const benefit = definition.benefit;
            const price = benefit.kind === 'gift' ? 0
              : benefit.kind === 'fixed-price' ? benefit.unitPriceCents
                : benefit.kind === 'amount-off' ? Math.max(0, line.basePriceCents - benefit.amountCents)
                  : options?.exactMoneyAllocation
                    ? Number((BigInt(line.basePriceCents) * BigInt(benefit.basisPoints) + BigInt(5000)) / BigInt(10000))
                    : Math.round(line.basePriceCents * benefit.basisPoints / 10000);
            apply(line, quantity, price * quantity);
          }
        }
      }
    }
    const qualified = applications > 0;
    if (discountCents === 0) {
      remaining.clear();
      beforeCampaign.forEach((quantity, lineId) => remaining.set(lineId, quantity));
      allocations.clear();
    }
    if (qualified && allocations.size) {
      result.appliedRules[campaign.id] = campaign.version;
      for (const [lineId, quantity] of allocations) {
        result.lineRules[lineId] ??= { id: campaign.id, version: campaign.version };
        result.lineAllocations[lineId] ??= [];
        result.lineAllocations[lineId].push({ id: campaign.id, version: campaign.version, quantity,
          discountCents: allocationDiscounts.get(lineId) ?? 0,
          ...(sameSkuBenefits ? { benefitQuantity: sameSkuBenefits.get(lineId) ?? 0 } : {}) });
      }
    }
    const remainingGroups = groups.filter((group) => qualifiers.some((entry) => entry.key === group.key) && group.remaining > 0);
    result.statuses.push({ id: campaign.id, name: campaign.name, version: campaign.version, qualified,
      groups, discountedQuantity, discountCents,
      message: discountCents > 0 ? `${sameSkuPrice === null ? '按活动价计算' : '同款加价购适用'} ${discountedQuantity} 件，其余商品按普通价格计算`
        : !qualified ? remainingGroups.length ? `还需${remainingGroups.map((group) => `${group.remaining} ${group.unit}`).join('、')}` : '同款商品数量尚未满足条件'
          : '主品满足条件，当前所选商品未产生活动优惠',
    });
    result.discountCents = integer(result.discountCents + discountCents);
  }
  return result;
}
