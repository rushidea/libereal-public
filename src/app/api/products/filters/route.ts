import { NextRequest, NextResponse } from 'next/server';
import { fetchDynamicProductFilters } from '@/lib/product-filter-cache';
import { resolveIsFormalMember } from '@/lib/product-display';
import { productSearchParamsFromUrl } from '@/lib/product-search-contract';

export async function GET(req: NextRequest) {
  try {
    const params = productSearchParamsFromUrl(new URL(req.url).searchParams);
    const isFormalMember = await resolveIsFormalMember();
    const data = await fetchDynamicProductFilters(params, { canViewLoginOnly: isFormalMember });
    return NextResponse.json(data);
  } catch (err) {
    console.error('[products/filters GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
