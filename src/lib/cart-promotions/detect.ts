/**
 * 购物车促销检测与规则资格适配层。
 *
 * 所有检测/计算均委托给规则引擎（engine.ts + strategies/*），
 * 为购物车、商品详情页与加购校验提供状态转换与资格判断。
 */
import type { CartItem, ProductCartItem } from '@/context/CartContext';
import { CART_ADDON_RULES, type AddonPromotionRule } from './rules';
import { promotionEngine } from './engine';
import type { CartLine, RuleEvaluation } from './types';
import { getEffectiveProductPrice, isPricedProduct } from '@/lib/product-pricing';
import { hasValidPromoPrice } from './matching';
import { getRuleLifecycle } from './lifecycle';
import { getPromotionQualificationViews } from './qualification';
export type { PromotionQualificationView } from './qualification';
export { isEligibleMainProduct, isAddonProduct } from './matching';

/** 类型守卫：普通商品行（非快速下单行） */
function isProductCartItem(i: CartItem): i is ProductCartItem {
  return !i.isQuickOrder;
}

/** 适配：CartContext.CartItem → 引擎 CartLine（addon 标记映射为 promoMark） */
export function toCartLines(items: CartItem[], catalogTargets: ReadonlyArray<Readonly<Record<string, number>> | undefined> = []): CartLine[] {
  return items.filter(isProductCartItem).map((i, index) => {
    const selected = i.product.variants?.find((variant) => i.product.variantId
      ? variant.id === i.product.variantId : !variant.id && variant.catalogNumber === i.product.catalogNumber);
    return {
      id: String(index),
      product: {
        id: i.product.id,
        variantId: i.product.variantId,
        brand: i.product.brand,
        catalogNumber: i.product.catalogNumber,
        price: i.product.pricingMode === 'inquiry' || (i.product.price != null && !hasValidPromoPrice(i.product.price))
          ? null : getEffectiveProductPrice(i.product),
        name: i.product.name,
        spec: i.product.spec ?? null,
        category: i.product.category,
        subcategory: i.product.subcategory,
        hasProductPromotionalPrice: Boolean(i.product.hasProductPromotionalPrice || hasValidPromoPrice(i.product.promotionalPrice)
          || i.product.displayPrice?.isPromo || selected?.displayPrice?.isPromo || selected?.hasProductPromotionalPrice),
        catalogReferenceCents: selected ? selected.catalogReferenceCents : i.product.catalogReferenceCents,
        catalogOfferTargets: catalogTargets[index] ?? {},
      },
      quantity: i.quantity,
      isQuickOrder: i.isQuickOrder,
      promoMark: i.addon ? { ruleId: i.addon.ruleId, price: i.addon.addonPrice, choice: i.product.catalogNumber } : null,
    };
  });
}

export function isRuleActive(rule: AddonPromotionRule, now: Date = new Date()): boolean {
  return getRuleLifecycle(rule, now) === 'active';
}

/**
 * 促销页面的只读业务入口。数量来自购物车，未提交的页面数量不能另行累加。
 * 与购物车加入操作一致，仅有价普通商品贡献资格；保留加购行用于失效校验。
 * 返回值仅用于展示，订单预览及下单仍由服务端重新验证。
 */
export function getCartPromotionQualificationViews(items: CartItem[], now: Date = new Date()) {
  const participatingItems = items.filter((item) => !item.isQuickOrder
    && (item.addon || isPricedProduct(item.product)));
  return getPromotionQualificationViews(toCartLines(participatingItems), CART_ADDON_RULES, now);
}

export type AddonEligibility = {
  rule: AddonPromotionRule;
  /** 活动是否有效（启用 + 未过期） */
  active: boolean;
  /** 已触发（主品件数 >= minQuantity） */
  triggered: boolean;
  /** 购物车主品累计件数 */
  mainCount: number;
  /** 理论可换购件数 = floor(mainCount / minQuantity) */
  quota: number;
  /** 已用于换购的件数（购物车中的换购品件数） */
  usedQuota: number;
  /** 还可换购件数 */
  remainingQuota: number;
  /** 距触发还差几件（0 表示已触发） */
  shortfall: number;
};

export function canIncreasePromotionItem(item: ProductCartItem, evaluations: RuleEvaluation[]): boolean {
  if (!item.addon) return true;
  const evaluation = evaluations.find((entry) => entry.rule.id === item.addon!.ruleId);
  const remaining = evaluation?.details?.[evaluation.rule.type === 'gift' ? 'remainingGifts' : 'remainingQuota'];
  return Boolean(evaluation?.active && evaluation.triggered && Number(remaining ?? 0) > 0);
}

/** 兼容旧签名：仅换购规则的资格检测（内部走引擎） */
export function detectAddonEligibility(
  items: CartItem[],
  rules: AddonPromotionRule[] = CART_ADDON_RULES,
  now: Date = new Date(),
): AddonEligibility[] {
  const evals = promotionEngine.evaluateAll(toCartLines(items), rules, now);
  return evals.map((ev) => ({
    rule: ev.rule as AddonPromotionRule,
    active: ev.active,
    triggered: ev.triggered,
    mainCount: (ev.details?.mainCount as number) ?? 0,
    quota: (ev.details?.quota as number) ?? 0,
    usedQuota: (ev.details?.usedQuota as number) ?? 0,
    remainingQuota: (ev.details?.remainingQuota as number) ?? 0,
    shortfall: (ev.details?.shortfall as number) ?? 0,
  }));
}
