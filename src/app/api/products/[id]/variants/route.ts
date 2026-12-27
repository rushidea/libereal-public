import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { decodeProductRouteParam } from '@/lib/product-href';
import {
  getCstBaseCatalogNumber,
  isCstCatalogSizeSibling,
} from '@/lib/product-variant-lookup';
import { getStorefrontProductWhere } from '@/lib/product-visibility';
import { attachDisplayPrices, resolveIsFormalMember, resolveProtectedBrandPolicySet } from '@/lib/product-display';
import { sortProductVariants } from '@/lib/product-variants';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await context.params;
  const id = decodeProductRouteParam(rawId);
  const baseSku = getCstBaseCatalogNumber(id);

  try {
    const [isFormalMember, protectedBrands] = await Promise.all([
      resolveIsFormalMember(),
      resolveProtectedBrandPolicySet(),
    ]);
    // CST size siblings only (T/S/L). Labselect must not use this endpoint's prefix logic.
    const rows = await prisma.product.findMany({
      where: {
        catalogNumber: { startsWith: baseSku },
        brand: 'CST',
        ...getStorefrontProductWhere(isFormalMember),
      },
      orderBy: {
        catalogNumber: 'asc',
      },
      omit: { costPrice: true, minimumSalePrice: true },
    });

    const variants = sortProductVariants(
      rows.filter((row) => isCstCatalogSizeSibling(id, row.catalogNumber)),
      'CST',
    );

    const parsed = variants.map((p) => ({
      ...p,
      id: p.catalogNumber,
      applications: JSON.parse(p.applications),
      reactivity: JSON.parse(p.reactivity),
    }));

    return NextResponse.json({ variants: attachDisplayPrices(parsed, isFormalMember, protectedBrands) });
  } catch (err) {
    console.error('[variants GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
