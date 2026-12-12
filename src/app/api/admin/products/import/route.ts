import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { applyClassifyFallback, classifyProduct } from '@/data/product-smart-classify';
import { prisma } from '@/lib/prisma';
import { MAX_PRODUCT_IMPORT, type ProductImportResult, type ProductImportSuggestion } from '@/lib/product-import-contract';
import { advanceSearchIndexVersion } from '@/lib/product-search-index-version';
import { loadProductClassifyIndex } from '@/lib/product-smart-classify-catalog';
import { requireAdmin } from '@/lib/session';
import {
  CatalogError, catalogErrorResponse, catalogStepUp, consumeProductStepUp, importProductInput, isCatalogConflict, parseCatalogInput, readCatalogBody,
} from '../catalog-input';
import { createCatalogProduct, refreshCatalogViews } from '../catalog-mutations';

const importRequest = z.object({
  action: z.enum(['preview-classify', 'import']),
  isListed: z.boolean().default(false),
  category: z.string().trim().optional(),
  subcategory: z.string().trim().optional(),
  drafts: z.array(importProductInput).min(1).max(MAX_PRODUCT_IMPORT),
});

async function catalogTaken(tx: Prisma.TransactionClient, draft: z.infer<typeof importProductInput>) {
  const numbers = [...new Set([draft.catalogNumber, ...(draft.variants ?? []).map((variant) => variant.catalogNumber)].map((sku) => sku.toLowerCase()))];
  const values = Prisma.join(numbers);
  const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    SELECT p.id FROM Product p WHERE p.brand = ${draft.brand}
    AND (LOWER(p.catalogNumber) IN (${values}) OR EXISTS (
      SELECT 1 FROM ProductVariant v WHERE v.productId = p.id AND LOWER(v.catalogNumber) IN (${values})
    )) LIMIT 1
  `);
  return rows.length > 0;
}

export async function POST(request: Request) {
  try {
    const body = await readCatalogBody(request);
    const stepUp = catalogStepUp(request, body);
    const admin = await requireAdmin('products.write', stepUp);
    if (admin instanceof NextResponse) return admin;
    const pricingAdmin = await requireAdmin('pricing.write', stepUp);
    if (pricingAdmin instanceof NextResponse) return pricingAdmin;
    const input = parseCatalogInput(importRequest, body);
    const stepUpFailure = await consumeProductStepUp(admin, stepUp);
    if (stepUpFailure) return stepUpFailure;
    const index = input.drafts.some((draft) => !draft.category) ? await loadProductClassifyIndex() : undefined;

    const suggestions = input.drafts.map((draft): ProductImportSuggestion => {
      const key = { brand: draft.brand, catalogNumber: draft.catalogNumber };
      if (draft.category) return { ...key, category: draft.category, subcategory: draft.subcategory ?? null, type: draft.type ?? null, source: 'manual' };
      const result = classifyProduct(draft, { index });
      const placement = applyClassifyFallback(result, input);
      return {
        ...key, category: placement?.category || null, subcategory: placement?.subcategory || null, type: placement?.type || null,
        source: result.ok ? 'automatic' : placement ? 'fallback' : 'unclassified',
      };
    });
    if (input.action === 'preview-classify') return NextResponse.json({ suggestions });

    const result: ProductImportResult = {
      createdCount: 0, skippedCount: 0, failedCount: 0, unclassifiedCount: 0, classifiedCount: 0, fallbackCount: 0,
      isListed: input.isListed, skipped: [], failed: [],
    };
    for (const [i, draft] of input.drafts.entries()) {
      const { category, subcategory, type, source } = suggestions[i];
      const key = { brand: draft.brand, catalogNumber: draft.catalogNumber };
      try {
        const created = await prisma.$transaction(async (tx) => {
          if (await catalogTaken(tx, draft)) return false;
          const hasSellingPrice = draft.price != null || draft.variants?.some((variant) => variant.price != null);
          await createCatalogProduct(tx, {
            ...draft, category, subcategory, type, price: draft.price ?? 0,
            pricingMode: draft.pricingMode ?? (hasSellingPrice ? 'fixed' : 'inquiry'), isListed: input.isListed,
          }, admin, '商品库表格导入');
          await advanceSearchIndexVersion(tx);
          return true;
        });
        if (!created) {
          result.skipped.push({ ...key, reason: '该品牌下的商品或规格货号已存在，或位于回收站中。' });
          continue;
        }
        result.createdCount += 1;
        if (source === 'automatic') result.classifiedCount += 1;
        if (source === 'fallback') result.fallbackCount += 1;
        if (source === 'unclassified') result.unclassifiedCount += 1;
      } catch (error) {
        if (isCatalogConflict(error)) {
          result.skipped.push({ ...key, reason: '该品牌下货号已存在，或位于回收站中。' });
        } else if (error instanceof CatalogError) {
          result.failed.push({ ...key, reason: error.message });
        } else {
          console.error('[admin/products import row]', error);
          result.failed.push({ ...key, reason: '保存失败，请稍后重试。' });
        }
      }
    }
    if (result.createdCount) await refreshCatalogViews('admin-product-import');
    result.skippedCount = result.skipped.length;
    result.failedCount = result.failed.length;
    return NextResponse.json({ result });
  } catch (error) {
    return catalogErrorResponse(error, 'import');
  }
}
