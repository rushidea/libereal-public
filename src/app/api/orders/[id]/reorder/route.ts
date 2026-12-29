import { NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { requireActiveSession } from '@/lib/session';
import { prisma } from '@/lib/prisma';
import { productPool, storefrontStock, variantPool } from '@/lib/inventory/fulfillment-decision';
import { PRODUCT_LIST_SELECT } from '@/lib/prisma-selects';
import { getProductDisplayPrice, isFormalMemberUser } from '@/lib/product-pricing';
import { isProtectedBrandProduct, resolveBrandDisplayPolicy, resolveProtectedBrandPolicySet, type ProtectedBrandPolicySet } from '@/lib/product-display';
import { computeBrandDefaultPrice } from '@/lib/supplier-quote-policy';
import { hasValidPromoPrice } from '@/lib/cart-promotions/matching';
import { canReorderFromOrderStatus } from '@/lib/order-domain';
import { emailKeyedAccess } from '@/lib/verified-email-access';
import { getStorefrontOrderableProductWhere } from '@/lib/product-visibility';
import { variantIdFromItemMetadata } from '@/lib/variant-removal-guard';
import { assertFormalRegistration } from '@/lib/registration-stage';

const reorderSelect = { ...PRODUCT_LIST_SELECT, inventoryAccounts: productPool };
type ProductRow = Prisma.ProductGetPayload<{ select: typeof reorderSelect }>;

function parseJsonArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function toCartProduct(
  product: ProductRow,
  variant: { id: string; catalogNumber: string; spec: string; price: number; originalPrice: number | null; promotionalPrice: number | null;
    inventoryAccounts: ProductRow['inventoryAccounts'] } | null,
  isFormalMember: boolean,
  protectedBrands?: ProtectedBrandPolicySet | null,
) {
  const { price, originalPrice, promotionalPrice, brandRecordId: _brandRecordId, applications, reactivity, inventoryAccounts, ...rest } = product;
  const account = variant?.inventoryAccounts?.[0] ?? inventoryAccounts?.[0];
  const selectedPrice = variant?.price ?? price;
  const selectedOriginalPrice = variant?.originalPrice ?? originalPrice;
  const selectedPromotionalPrice = variant?.promotionalPrice ?? promotionalPrice;
  const brandPolicy = resolveBrandDisplayPolicy(product, protectedBrands);
  const requiresInquiry = product.pricingMode === 'inquiry' || isProtectedBrandProduct({
    brand: product.brand,
    brandRecordId: product.brandRecordId,
    originalPrice: selectedOriginalPrice,
    promotionalPrice: selectedPromotionalPrice,
  }, protectedBrands);
  const brandDefaultPrice = !requiresInquiry && brandPolicy?.defaultDiscountRate != null
    ? computeBrandDefaultPrice(selectedOriginalPrice, brandPolicy.defaultDiscountRate)
    : null;
  const effectivePrice = brandDefaultPrice ?? selectedPrice;
  const effectivePromotionalPrice = brandDefaultPrice != null && hasValidPromoPrice(selectedPromotionalPrice) && selectedPromotionalPrice! >= brandDefaultPrice
    ? null
    : selectedPromotionalPrice;

  return {
    ...rest,
    ...(account ? storefrontStock(account) : {}),
    catalogNumber: variant?.catalogNumber ?? product.catalogNumber,
    spec: variant?.spec ?? product.spec,
    applications: parseJsonArray(applications),
    reactivity: parseJsonArray(reactivity),
    ...(variant ? { variantId: variant.id } : {}),
    displayPrice: requiresInquiry ? { salePrice: 0, showGuestDiscount: false, isPromo: false, hasPrice: false } : getProductDisplayPrice({
      brand: product.brand,
      pricingMode: product.pricingMode,
      price: effectivePrice,
      originalPrice: selectedOriginalPrice,
      promotionalPrice: effectivePromotionalPrice,
    }, { isFormalMember }),
  };
}

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireActiveSession();
  if (user instanceof NextResponse) return user;
  const incompleteBlock = await assertFormalRegistration(user.id);
  if (incompleteBlock) return incompleteBlock;

  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      ownerScope: true,
      customerId: true,
      email: true,
      orderItems: {
        orderBy: { position: 'asc' },
        select: { productId: true, catalogNumber: true, brand: true, quantity: true, name: true, metadata: true },
      },
    },
  });

  if (!order) return NextResponse.json({ error: '订单不存在' }, { status: 404 });
  if (!canReorderFromOrderStatus(order.status)) return NextResponse.json({ error: '仅已取消或已关闭订单可以再次下单' }, { status: 409 });

  const ownsPersonalOrder = order.ownerScope === 'personal'
    && (order.customerId === user.id || await emailKeyedAccess(user.id, order.email));
  if (!ownsPersonalOrder) return NextResponse.json({ error: '无权再次下单' }, { status: 403 });

  const current = await prisma.user.findUnique({
    where: { id: user.id },
    select: { role: true, approvalStatus: true, isNewUser: true, isFrozen: true, isBlacklisted: true, deactivatedAt: true, registrationStage: true },
  });
  if (!current) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
  if (current.deactivatedAt) return NextResponse.json({ error: '账户已停用，暂时无法再次下单。', code: 'ACCOUNT_DEACTIVATED' }, { status: 403 });
  if (current.isFrozen) return NextResponse.json({ error: '账户已冻结，暂时无法再次下单。', code: 'ACCOUNT_FROZEN' }, { status: 403 });
  if (current.isBlacklisted || current.approvalStatus === 'rejected') {
    return NextResponse.json({ error: '账户当前无法再次下单。', code: 'ACCOUNT_BLOCKED' }, { status: 403 });
  }
  if (current.role !== 'admin' && current.approvalStatus === 'pending') {
    return NextResponse.json(
      {
        error: '您的账户正在等待管理员审核确认，审核通过后即可再次下单；审核期间可先提交询价或联系客服。',
        code: 'ACCOUNT_APPROVAL_PENDING',
      },
      { status: 403 },
    );
  }
  if (order.orderItems.length === 0) return NextResponse.json({ error: '订单中没有可再次下单的商品' }, { status: 409 });

  const productIds = [...new Set(order.orderItems.map((item) => item.productId).filter((value): value is string => Boolean(value)))];
  const catalogNumbers = [...new Set(order.orderItems.map((item) => item.catalogNumber).filter((value): value is string => Boolean(value)))];
  const variantIds = [...new Set(order.orderItems.flatMap((item) => variantIdFromItemMetadata(item.metadata) ?? []))];
  const productConditions: Prisma.ProductWhereInput[] = [
    ...(productIds.length ? [{ id: { in: productIds } }] : []),
    ...order.orderItems
      .filter((item): item is typeof item & { catalogNumber: string } => Boolean(item.catalogNumber))
      .map((item) => ({ catalogNumber: item.catalogNumber, ...(item.brand ? { brand: item.brand } : {}) })),
  ];
  const isFormalMember = isFormalMemberUser(current);
  const products = productConditions.length
    ? await prisma.product.findMany({ where: { ...getStorefrontOrderableProductWhere(isFormalMember), OR: productConditions }, select: reorderSelect })
    : [];
  const productById = new Map(products.map((product) => [product.id, product]));
  const productByCatalog = new Map(products.map((product) => [`${product.brand}:${product.catalogNumber}`, product]));
  const productVariantRows = products.length && (catalogNumbers.length || variantIds.length)
    ? await prisma.productVariant.findMany({
        where: {
          productId: { in: products.map((product) => product.id) },
          OR: [{ id: { in: variantIds } }, { catalogNumber: { in: catalogNumbers } }],
        },
        select: { id: true, productId: true, catalogNumber: true, spec: true, price: true, originalPrice: true, promotionalPrice: true, isActive: true, inventoryAccounts: variantPool },
      })
    : [];

  const protectedBrands = await resolveProtectedBrandPolicySet();

  const unavailable: string[] = [];
  const cartItems = order.orderItems.map((item) => {
    const product = (item.productId ? productById.get(item.productId) : undefined)
      ?? (item.catalogNumber ? productByCatalog.get(`${item.brand ?? ''}:${item.catalogNumber}`) : undefined);
    if (!product) {
      unavailable.push(item.name);
      return null;
    }
    const variantId = variantIdFromItemMetadata(item.metadata);
    const variant = productVariantRows.find((candidate) => candidate.productId === product.id
      && (variantId ? candidate.id === variantId : candidate.catalogNumber === item.catalogNumber)) ?? null;
    if ((variantId && !variant) || variant?.isActive === false) {
      unavailable.push(item.name);
      return null;
    }
    return {
      product: toCartProduct(product, variant, isFormalMember, protectedBrands),
      quantity: Math.min(Math.max(item.quantity, 1), 999),
    };
  });

  if (unavailable.length > 0 || cartItems.some((item) => item === null)) {
    return NextResponse.json({ error: '订单中的部分商品已下架，暂时无法再次下单', unavailable }, { status: 409 });
  }

  const currentCart = await prisma.cart.findUnique({ where: { userId: user.id }, select: { items: true } });
  let existingItems: unknown[] = [];
  if (currentCart?.items) {
    try {
      const parsed = JSON.parse(currentCart.items) as unknown;
      if (Array.isArray(parsed)) existingItems = parsed;
    } catch {
      existingItems = [];
    }
  }

  await prisma.cart.upsert({
    where: { userId: user.id },
    update: { items: JSON.stringify([...existingItems, ...cartItems]) },
    create: { userId: user.id, items: JSON.stringify(cartItems) },
  });

  return NextResponse.json({ ok: true, itemCount: cartItems.length });
}
