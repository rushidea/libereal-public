import { prisma } from '@/lib/prisma';
import { pricingRoute } from '@/lib/pricing-adjustment-http';
import { countActivePromotions } from '@/lib/pricing-adjustment-risks';

function values(rows: { value: string | null }[]) {
  return [...new Set(rows.map(row => row.value?.trim() ?? '').filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

export async function GET(request: Request) {
  return pricingRoute(async actor => {
    const search = new URL(request.url).searchParams.get('search')?.trim().toLocaleLowerCase() ?? '';
    const [brands, categories, specs, activePromotionCount] = await Promise.all([
      prisma.$queryRaw<{ value: string }[]>`
        SELECT brand AS value FROM Product WHERE deletedAt IS NULL UNION SELECT name FROM Brand WHERE isActive = 1`,
      prisma.$queryRaw<{ value: string | null }[]>`
        SELECT category AS value FROM Product WHERE deletedAt IS NULL UNION SELECT name FROM ProductCategory WHERE isActive = 1`,
      prisma.$queryRaw<{ value: string | null }[]>`
        SELECT spec AS value FROM Product WHERE deletedAt IS NULL
        UNION SELECT v.spec FROM ProductVariant v JOIN Product p ON p.id = v.productId WHERE p.deletedAt IS NULL`,
      countActivePromotions(prisma),
    ]);
    return {
      brands: values(brands).filter(brand => brand.toLocaleLowerCase().includes(search)),
      categories: values(categories), specs: values(specs), activePromotionCount,
      canReadCostPrice: actor.canReadCostPrice, canEditCostPrice: actor.canEditCostPrice,
    };
  });
}
