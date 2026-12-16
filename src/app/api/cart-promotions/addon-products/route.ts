import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
import { isRuleActive } from '@/lib/cart-promotions/detect';
import { attachDisplayPrices, resolveIsFormalMember } from '@/lib/product-display';
import { STOREFRONT_HIDDEN_HAZARDOUS } from '@/lib/product-visibility';
import type { AddonRuleConfig } from '@/lib/cart-promotions/types';
import { hasValidPromoPrice, isAddonProduct } from '@/lib/cart-promotions/matching';

export const dynamic = 'force-dynamic';

function matchesSelection(rule: AddonRuleConfig, product: { brand: string; promotionalPrice: number | null },
  selection: { catalogNumber: string; spec: string | null; promotionalPrice: number | null }) {
  return isAddonProduct(rule, { ...selection, brand: product.brand, hasProductPromotionalPrice:
    hasValidPromoPrice(product.promotionalPrice) || hasValidPromoPrice(selection.promotionalPrice) });
}

/** 返回一条换购规则的可选产品（在售、有价、非危化）。 */
async function productsForRule(rule: AddonRuleConfig, client: typeof prisma, isFormalMember: boolean) {
  if (rule.addonOptions?.length) {
    const optionByCatalog = new Map(rule.addonOptions.map((option) => [option.catalogNumber, option]));
    const products = await client.product.findMany({
      where: { AND: [
        { OR: [{ catalogNumber: { in: [...optionByCatalog.keys()] } }, { variants: { some: { catalogNumber: { in: [...optionByCatalog.keys()] } } } }] },
        ...(rule.addonBrand ? [{ brand: rule.addonBrand }] : []), { inStock: true }, { pricingMode: 'fixed' }, STOREFRONT_HIDDEN_HAZARDOUS,
      ] },
      select: { id: true, catalogNumber: true, brand: true, name: true, spec: true, salesUnit: true, price: true,
        originalPrice: true, promotionalPrice: true, imageUrl: true, inStock: true, stockQuantity: true, leadTime: true,
        variants: { select: { id: true, catalogNumber: true, spec: true, price: true, originalPrice: true,
          promotionalPrice: true, inventoryAccounts: { select: { availableQuantity: true }, take: 1 } } } },
      orderBy: { catalogNumber: 'asc' }, take: 60,
    });
    const choices = products.flatMap((product) => {
      const { variants, ...base } = product;
      const parentOption = optionByCatalog.get(product.catalogNumber);
      const parent = parentOption && matchesSelection(rule, product, product) && Number.isFinite(parentOption.price) && parentOption.price >= 0 && Number.isSafeInteger(parentOption.quantity) && parentOption.quantity > 0
        && !variants.length && product.price > 0 && product.price * parentOption.quantity >= parentOption.price && (product.stockQuantity < 0 || product.stockQuantity >= parentOption.quantity)
        ? [{ ...base, addonOption: parentOption }] : [];
      const selectedVariants = variants.flatMap((variant) => {
        const option = optionByCatalog.get(variant.catalogNumber); const stock = variant.inventoryAccounts[0]?.availableQuantity ?? product.stockQuantity;
        if (!option || !matchesSelection(rule, product, variant) || !Number.isFinite(option.price) || option.price < 0 || !Number.isSafeInteger(option.quantity) || option.quantity <= 0
          || variant.price <= 0 || variant.price * option.quantity < option.price || (stock >= 0 && stock < option.quantity)) return [];
        return [{ ...base, variantId: variant.id, catalogNumber: variant.catalogNumber, spec: variant.spec, price: variant.price,
          originalPrice: variant.originalPrice, stockQuantity: stock, addonOption: option }];
      });
      return [...parent, ...selectedVariants];
    });
    return { ruleId: rule.id, addonPrice: rule.addonPrice, products: attachDisplayPrices(choices, isFormalMember) };
  }

  const exactTerms = rule.addonExactTerms ?? [];
  const terms = [
    ...rule.addonTerms.map((term) => ({ catalogNumber: { startsWith: term } })),
    ...exactTerms.map((catalogNumber) => ({ catalogNumber })),
  ];
  const products = await client.product.findMany({
    where: { AND: [
      { OR: [...terms, { variants: { some: { OR: terms } } }] },
      ...(rule.addonBrand ? [{ brand: rule.addonBrand }] : []), { inStock: true }, { pricingMode: 'fixed' }, STOREFRONT_HIDDEN_HAZARDOUS,
    ] },
    select: { id: true, catalogNumber: true, brand: true, name: true, spec: true, salesUnit: true, price: true,
      originalPrice: true, promotionalPrice: true, imageUrl: true, inStock: true, stockQuantity: true, leadTime: true,
      variants: { select: { id: true, catalogNumber: true, spec: true, price: true, originalPrice: true,
        promotionalPrice: true, inventoryAccounts: { select: { availableQuantity: true }, take: 1 } } } },
    orderBy: { catalogNumber: 'asc' }, take: 60,
  });
  const choices = products.flatMap((product) => {
    const { variants, ...base } = product;
    const parent = !variants.length && matchesSelection(rule, product, product) && product.price > 0 && product.price >= rule.addonPrice
      && (product.stockQuantity < 0 || product.stockQuantity >= 1) ? [base] : [];
    const selectedVariants = variants.flatMap((variant) => {
      const stock = variant.inventoryAccounts[0]?.availableQuantity ?? product.stockQuantity;
      if (!matchesSelection(rule, product, variant) || variant.price <= 0 || variant.price < rule.addonPrice || (stock >= 0 && stock < 1)) return [];
      return [{ ...base, variantId: variant.id, catalogNumber: variant.catalogNumber, spec: variant.spec, price: variant.price,
        originalPrice: variant.originalPrice, stockQuantity: stock }];
    });
    return [...parent, ...selectedVariants];
  });
  return { ruleId: rule.id, addonPrice: rule.addonPrice, products: attachDisplayPrices(choices, isFormalMember) };
}

async function get(req: NextRequest, client: typeof prisma, formalMember: typeof resolveIsFormalMember) {
  const ruleIds = req.nextUrl.searchParams.getAll('ruleId');
  if (ruleIds.length > 16 || new Set(ruleIds).size !== ruleIds.length) {
    return NextResponse.json({ error: 'INVALID_RULE_GROUP' }, { status: 400 });
  }

  const now = new Date();
  const rules = ruleIds.flatMap((id) => {
    const rule = CART_ADDON_RULES.find((entry) => entry.id === id);
    return rule && isRuleActive(rule, now) ? [rule] : [];
  });
  if (!rules.length || rules.length !== ruleIds.length) {
    return NextResponse.json({ error: 'RULE_NOT_FOUND' }, { status: 404 });
  }
  const group = rules[0].sharedQuotaGroup;
  if (rules.length > 1 && (!group || rules.some((rule) => rule.sharedQuotaGroup !== group))) {
    return NextResponse.json({ error: 'INVALID_RULE_GROUP' }, { status: 400 });
  }

  const isFormalMember = await formalMember();
  const results = await Promise.all(rules.map((rule) => productsForRule(rule, client, isFormalMember)));
  return NextResponse.json(results.length === 1 ? results[0] : { rules: results });
}

const productionGet = (req: NextRequest) => get(req, prisma, resolveIsFormalMember);
export const GET = Object.assign(productionGet, {
  forTest: (req: NextRequest, client: typeof prisma, formalMember: typeof resolveIsFormalMember) => get(req, client, formalMember),
});
