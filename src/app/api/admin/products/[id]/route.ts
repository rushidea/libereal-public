import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decodeProductRouteParam } from '@/lib/product-href';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { redactProductCostPrice } from '@/lib/product-cost-price';
import { advanceSearchIndexVersion } from '@/lib/product-search-index-version';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { CatalogError, catalogErrorResponse, catalogStepUp, consumeProductStepUp, parseCatalogInput, readCatalogBody, restoreProductInput } from '../catalog-input';
import { changeProductTrashState, refreshCatalogViews } from '../catalog-mutations';
import { catalogImagesQuery, formatCatalogFields, inventorySelect, promotionSelect, summarizeInventory, summarizePromotions } from '../catalog-query';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteContext) {
  const admin = await requireAdmin('products.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const { id: rawId } = await params;
    const id = decodeProductRouteParam(rawId);
    const includeCostPrice = canReadProductCostPrice(await getAdminPermissions(admin));
    const record = await prisma.product.findUnique({
      where: { id },
      include: {
        brandRecord: true,
        categoryRecord: true,
        subcategoryRecord: true,
        variants: { orderBy: { catalogNumber: 'asc' } },
        images: catalogImagesQuery,
        attributes: { orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }] },
        documents: { orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }] },
        prices: { where: includeCostPrice ? undefined : { kind: { not: 'cost' } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 100 },
        priceBreaks: includeCostPrice ? { orderBy: [{ sortOrder: 'asc' }, { baseQuantity: 'asc' }] } : false,
        promotionLinks: { select: promotionSelect },
        inventoryAccounts: { select: inventorySelect },
      },
    });
    if (!record) throw new CatalogError('产品不存在。', 404);
    const { promotionLinks, inventoryAccounts, ...product } = record;
    const promotions = summarizePromotions(promotionLinks, new Date());
    return NextResponse.json({
      product: {
        ...formatCatalogFields(includeCostPrice ? product : redactProductCostPrice(product)),
        promotions,
        activePromotions: promotions.filter(({ state }) => state === 'active' || state === 'scheduled'),
        inventory: summarizeInventory(inventoryAccounts, product.stockQuantity),
        inventoryAccounts,
      },
    });
  } catch (error) {
    return catalogErrorResponse(error, 'detail');
  }
}

async function updateTrash(request: Request, { params }: RouteContext, action: 'soft_delete' | 'restore') {
  try {
    const body = request.body ? await readCatalogBody(request) : {};
    const stepUp = catalogStepUp(request, body);
    const admin = await requireAdmin('products.write', stepUp);
    if (admin instanceof NextResponse) return admin;
    const { id: rawId } = await params;
    const id = decodeProductRouteParam(rawId);
    const { catalogNumber } = action === 'restore' ? parseCatalogInput(restoreProductInput, body) : {};
    const stepUpFailure = await consumeProductStepUp(admin, stepUp);
    if (stepUpFailure) return stepUpFailure;
    const changed = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findUnique({
        where: { id }, select: { id: true, deletedAt: true, isListed: true, catalogNumber: true, name: true, brand: true },
      });
      if (!product) throw new CatalogError('产品不存在。', 404);
      const updated = await changeProductTrashState(tx, product, action, admin, catalogNumber);
      if (updated) await advanceSearchIndexVersion(tx);
      return updated;
    });
    if (changed) await refreshCatalogViews(`admin-product-${action}`);
    return NextResponse.json({
      success: true,
      ...(!changed ? (action === 'soft_delete' ? { alreadyDeleted: true } : { alreadyRestored: true }) : {}),
    });
  } catch (error) {
    return catalogErrorResponse(error, action);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  return updateTrash(request, context, 'soft_delete');
}

export async function POST(request: Request, context: RouteContext) {
  return updateTrash(request, context, 'restore');
}
