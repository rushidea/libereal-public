import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { loadCatalogBrandKeys } from '@/lib/discount-brand-catalog';
import { loadBrandCostDiscounts } from '@/lib/discount-brand-cost';

export async function GET() {
  const user = await requireAdmin('pricing.read');
  if (user instanceof NextResponse) return user;

  try {
    const includeCost = canReadProductCostPrice(await getAdminPermissions(user));
    if (!includeCost) {
      const brands = await loadCatalogBrandKeys(prisma);
      return NextResponse.json({ brands });
    }
    const [brands, brandCostDiscounts] = await Promise.all([
      loadCatalogBrandKeys(prisma),
      loadBrandCostDiscounts(prisma),
    ]);
    return NextResponse.json({ brands, brandCostDiscounts });
  } catch (err) {
    console.error('[discount-templates/brands GET]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
