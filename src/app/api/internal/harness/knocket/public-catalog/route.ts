import { type NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authorizeKnocketHarness, knocketGetParameters } from '@/lib/harness-tools/knocket-harness-route';
import { monitorError, monitorFail, monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';
import { prisma } from '@/lib/prisma';
import { resolveProtectedBrandPolicySet, sanitizeProductsWithVariants } from '@/lib/product-display';
import { ProductSearchService } from '@/lib/product-search';

export const dynamic = 'force-dynamic';

const PUBLIC_CATALOG_DETAIL_SELECT = {
  id: true,
  description: true,
  productUsage: true,
  concentration: true,
  storageTemp: true,
  storageBuffer: true,
  casNumber: true,
  specificity: true,
  purity: true,
  molecularWeight: true,
  speciesReactivity: true,
} as const;

const DETAIL_FIELDS = [
  'description',
  'productUsage',
  'concentration',
  'storageTemp',
  'storageBuffer',
  'casNumber',
  'specificity',
  'purity',
  'molecularWeight',
  'speciesReactivity',
] as const;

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

    const productIds = result.products.map(product => product.id).filter(Boolean);
    const detailRows = productIds.length > 0
      ? await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: PUBLIC_CATALOG_DETAIL_SELECT,
      })
      : [];
    const detailById = new Map(detailRows.map(row => [row.id, row]));

    const items = sanitizeProductsWithVariants(result.products, false, protectedBrands).map(product => {
      const detail = detailById.get(product.id);
      const extras: Record<string, unknown> = {};
      if (detail) {
        for (const field of DETAIL_FIELDS) {
          const val = detail[field];
          if (val !== null && val !== undefined && val !== '') {
            extras[field] = typeof val === 'string' ? val.slice(0, 600).toWellFormed() : val;
          }
        }
      }
      return {
        id: product.id,
        catalogNumber: product.catalogNumber,
        name: product.name,
        brand: product.brand,
        subBrand: product.subBrand,
        category: product.category,
        ...(product.subcategory ? { subcategory: product.subcategory } : {}),
        spec: product.spec,
        host: product.host,
        target: product.target,
        hazardous: product.hazardous,
        leadTime: product.leadTime,
        ...(product.applications?.length ? { applications: product.applications } : {}),
        ...(product.reactivity?.length ? { reactivity: product.reactivity } : {}),
        ...extras,
        displayPrice: {
          salePrice: product.displayPrice.salePrice,
          strikethroughPrice: product.displayPrice.strikethroughPrice ?? null,
          isPromo: product.displayPrice.isPromo,
          hasPrice: product.displayPrice.hasPrice,
        },
        variants: (product.variants ?? []).map(({ id, catalogNumber, spec }) => ({
          id: id ?? null, catalogNumber, spec,
        })),
      };
    });

    return NextResponse.json({
      ok: true, total: result.pagination.total, items, observedAt: new Date().toISOString(),
    }, { headers: monitorHeaders });
  } catch (error) {
    return monitorError(error);
  }
}
