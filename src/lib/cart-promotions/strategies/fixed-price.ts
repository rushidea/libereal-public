/**
 * 一口价策略（fixed-price）：主品按规格（spec）或货号享受指定固定价。
 *
 * 规则语义：
 * - 命中主品范围（brand + terms 前缀 / exactTerms 精确）的行：
 *   1. 先按「货号精确 + 规格」联合匹配 priceBySpec（term 存在时）——支持同规格异价（如 Annexin AP101 30T=269 vs AT101 30T=349）；
 *   2. 再按规格文本精确匹配 priceBySpec（term 缺省，全局规格价，如 EasyGo 48T/96T）；
 *   3. 再按货号前缀匹配 priceByTerm；
 *   4. 均未命中则无一口价（跳过）；
 * - 一口价 < 行价时产生优惠 = Σ (行价 - 一口价) × qty；
 * - 一口价 ≥ 行价时不产生优惠（不涨价）。
 *
 * 精确匹配防误伤：exactTerms 用「完整货号相等」匹配（如 Annexin 8 货号精确命中，
 * 不会误伤 AP101AVF/AP101PI/AT101C 等配件）；terms 前缀匹配保持原语义（EasyGo EK10 命中 EK101A）。
 */
import type {
  CartLine,
  FixedPriceRuleConfig,
  PriceAdjustment,
  RuleEvaluation,
  RuleStrategy,
} from '../types';
import { hasValidPromoPrice, matchesCatalogRule, normalizePromoSpec } from '../matching';

export function lookupFixedPrice(config: FixedPriceRuleConfig, line: { product: Pick<CartLine['product'], 'spec' | 'catalogNumber'> }): number | null {
  const spec = line.product.spec ?? line.product.catalogNumber;
  const cat = line.product.catalogNumber;
  const nSpec = normalizePromoSpec(spec);
  // 1. 货号精确 + 规格联合匹配（Annexin 同规格异价场景）
  const byTermSpec = config.priceBySpec?.find(
    (s) => s.term && cat === s.term && normalizePromoSpec(s.spec) === nSpec,
  );
  if (byTermSpec) return byTermSpec.price;
  // 2. 全局规格精确匹配（EasyGo 48T/96T 场景）
  const bySpec = config.priceBySpec?.find(
    (s) => !s.term && normalizePromoSpec(s.spec) === nSpec,
  );
  if (bySpec) return bySpec.price;
  // 3. 货号前缀匹配
  const byTerm = config.priceByTerm?.find((t) => cat.startsWith(t.term));
  if (byTerm) return byTerm.price;
  if (!nSpec || config.matchAllInBrand) return null;
  // 4. 兜底：spec 包含关系（如「48T」包含在「48T/96T」中）
  const loose = config.priceBySpec?.find(
    (s) => !s.term && (nSpec.includes(normalizePromoSpec(s.spec)) || normalizePromoSpec(s.spec).includes(nSpec)),
  );
  if (loose) return loose.price;
  return null;
}

export const fixedPriceStrategy: RuleStrategy<FixedPriceRuleConfig> = {
  type: 'fixed-price',
  evaluate(config, ctx): Omit<RuleEvaluation, 'rule'> {
    const lines = ctx.items.filter(
      (i) =>
        !i.isQuickOrder &&
        !i.promoMark &&
        hasValidPromoPrice(i.product.price) && matchesCatalogRule(i.product, config),
    );

    const adjustments: PriceAdjustment[] = [];
    let discountTotal = 0;
    for (const line of lines) {
      const fixed = lookupFixedPrice(config, line);
      const original = line.product.price ?? 0;
      if (!hasValidPromoPrice(fixed) || fixed >= original) continue;
      const amount = Math.round((original - fixed) * line.quantity * 100) / 100;
      adjustments.push({
        lineId: line.id,
        ruleId: config.id,
        type: 'fixed-price',
        name: config.name,
        description: config.description,
        amount,
        catalogNumber: line.product.catalogNumber,
        meta: { ...(config.promoCode ? { promoCode: config.promoCode } : {}), qty: line.quantity, original, fixedPrice: fixed, name: line.product.name },
      });
      discountTotal += amount;
    }
    discountTotal = Math.round(discountTotal * 100) / 100;

    const hitCount = adjustments.length;
    const summary = hitCount > 0
      ? `${config.name}：${hitCount} 件商品一口价生效（立减 ¥${discountTotal.toFixed(2)}）`
      : `${config.name}：加入活动商品即可享受一口价`;

    return {
      active: true,
      triggered: hitCount > 0,
      summary,
      details: { hitCount, discountTotal },
      adjustments,
      exclusiveLines: config.exclusive
        ? adjustments.map((a) => a.catalogNumber).filter((c): c is string => Boolean(c))
        : undefined,
    };
  },
};
