import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { resolveProtectedBrandPolicySet, sanitizeProductsWithVariants } from '@/lib/product-display';
import { ProductSearchService } from '@/lib/product-search';

export const dynamic = 'force-dynamic';

const catalogQuery = z.strictObject({
  q: z.string().trim().min(1).max(120).optional(),
  brand: z.string().trim().min(1).max(120).optional(),
  catalogNumber: z.string().trim().min(1).max(120).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(20)).default(8),
}).refine(({ q, brand, catalogNumber }) => Boolean(q || brand || catalogNumber));

export async function GET(req: NextRequest) {
  try {
    authorizeKnocketHarness(req, 'harness.knocket.read');
    const input = catalogQuery.safeParse(knocketGetParameters(req, ['q', 'brand', 'catalogNumber', 'limit']));
    if (!input.success) monitorFail(400, 'invalid_knocket_parameters');
    const { q, brand, catalogNumber, limit } = input.data;
    const [result, protectedBrands] = await Promise.all([
      ProductSearchService.search({
        keyword: q,
        brands: brand ? [brand] : undefined,
        catalogNumbers: catalogNumber ? [catalogNumber] : undefined,
        limit,
      }, { scope: 'storefront' }),
      resolveProtectedBrandPolicySet(),
    ]);

    const items = sanitizeProductsWithVariants(result.products, false, protectedBrands).map(product => ({
      id: product.id,
      catalogNumber: product.catalogNumber,
      name: product.name,
      brand: product.brand,
      subBrand: product.subBrand,
      category: product.category,
      spec: product.spec,
      host: product.host,
      target: product.target,
      hazardous: product.hazardous,
      leadTime: product.leadTime,
      displayPrice: {
        salePrice: product.displayPrice.salePrice,
        strikethroughPrice: product.displayPrice.strikethroughPrice ?? null,
        isPromo: product.displayPrice.isPromo,
        hasPrice: product.displayPrice.hasPrice,
      },
      variants: (product.variants ?? []).map(({ id, catalogNumber, spec }) => ({
        id: id ?? null, catalogNumber, spec,
      })),
    }));

    return NextResponse.json({
      ok: true, total: result.pagination.total, items, observedAt: new Date().toISOString(),
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
