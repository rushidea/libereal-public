import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { parseExplicitStockQuantity } from '@/lib/admin-product-stock';
import { redactProductCostPrice } from '@/lib/product-cost-price';
import { advanceSearchIndexVersion } from '@/lib/product-search-index-version';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import {
  batchProductInput, CatalogError, catalogErrorResponse, catalogStepUp, createProductInput,
  consumeProductStepUp, parseCatalogInput, readCatalogBody, updateProductInput,
} from './catalog-input';
import { batchChangeProducts, createCatalogProduct, refreshCatalogViews, updateCatalogProduct } from './catalog-mutations';
import { formatCatalogFields, listCatalogProducts } from './catalog-query';

export async function GET(request: Request) {
  const admin = await requireAdmin('products.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const includeCostPrice = canReadProductCostPrice(await getAdminPermissions(admin));
    return NextResponse.json(await listCatalogProducts(new URL(request.url).searchParams, includeCostPrice));
  } catch (error) {
    return catalogErrorResponse(error, 'GET');
  }
}

export async function POST(request: Request) {
  try {
    const body = await readCatalogBody(request);
    const stepUp = catalogStepUp(request, body);
    const admin = await requireAdmin('products.write', stepUp);
    if (admin instanceof NextResponse) return admin;
    const input = parseCatalogInput(createProductInput, body);
    // The daily selling price is required on creation.
    const pricingAdmin = await requireAdmin('pricing.write', stepUp);
    if (pricingAdmin instanceof NextResponse) return pricingAdmin;
    const stepUpFailure = await consumeProductStepUp(admin, stepUp);
    if (stepUpFailure) return stepUpFailure;

    const product = await prisma.$transaction(async (tx) => {
      const created = await createCatalogProduct(tx, input, admin, '后台新建商品');
      await advanceSearchIndexVersion(tx);
      return created;
    });
    await refreshCatalogViews('admin-product-create');
    return NextResponse.json({ product: formatCatalogFields(product) }, { status: 201 });
  } catch (error) {
    return catalogErrorResponse(error, 'POST');
  }
}

export async function PUT(request: Request) {
  try {
    const body = await readCatalogBody(request);
    const stepUp = catalogStepUp(request, body);
    const admin = await requireAdmin('products.write', stepUp);
    if (admin instanceof NextResponse) return admin;
    const input = parseCatalogInput(updateProductInput, body);

    let stockQuantity: number | undefined;
    if (Object.hasOwn(body, 'stockQuantity')) {
      const inventoryAdmin = await requireAdmin('inventory.write', stepUp);
      if (inventoryAdmin instanceof NextResponse) return inventoryAdmin;
      const quantity = parseExplicitStockQuantity(body.stockQuantity);
      if (quantity === null || quantity > 2_147_483_647) {
        throw new CatalogError('库存数量无效。请填写整数，0 表示无库存，-1 表示不限库存。');
      }
      stockQuantity = quantity;
    }
    const includeCostPrice = canReadProductCostPrice(await getAdminPermissions(admin));
    const update = (mayWritePrices: boolean, dryRun = false) => prisma.$transaction((tx) =>
      updateCatalogProduct(tx, input, stockQuantity, admin, { mayReadCost: includeCostPrice, mayWritePrices, dryRun }),
    );
    // A supplied grant must survive the price-permission probe, but never a write.
    let result = await update(false, Boolean(stepUp.token));
    const requiresPricing = Boolean(result.requiresPricing);
    if (requiresPricing) {
      const pricingAdmin = await requireAdmin('pricing.write', stepUp);
      if (pricingAdmin instanceof NextResponse) return pricingAdmin;
    }
    const stepUpFailure = await consumeProductStepUp(admin, stepUp);
    if (stepUpFailure) return stepUpFailure;
    if (stepUp.token || requiresPricing) result = await update(requiresPricing);
    if (!result.product) throw new CatalogError('商品价格权限要求已变更，请重试。', 409);
    if (result.changed) await refreshCatalogViews('admin-product-update');

    return NextResponse.json({
      product: formatCatalogFields(includeCostPrice ? result.product : redactProductCostPrice(result.product)),
    });
  } catch (error) {
    return catalogErrorResponse(error, 'PUT');
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await readCatalogBody(request);
    const stepUp = catalogStepUp(request, body);
    const admin = await requireAdmin('products.write', stepUp);
    if (admin instanceof NextResponse) return admin;
    const input = parseCatalogInput(batchProductInput, body);
    const stepUpFailure = await consumeProductStepUp(admin, stepUp);
    if (stepUpFailure) return stepUpFailure;
    const result = await prisma.$transaction((tx) => batchChangeProducts(tx, input, admin), { timeout: 15_000 });
    if (result.updatedCount) await refreshCatalogViews('admin-products-batch');
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return catalogErrorResponse(error, 'PATCH');
  }
}
