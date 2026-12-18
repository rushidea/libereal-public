import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { listSfExceptionTrackings } from '@/lib/sf-express/logistics-view';
import type { SfDirection, SfExceptionCategory } from '@/lib/sf-express/types';

const VALID_CATEGORIES = new Set<SfExceptionCategory>([
  'carrier_exception',
  'pickup_overdue_24h',
  'transit_stagnant_48h',
  'sync_failed',
]);

export async function GET(req: NextRequest) {
  const admin = await requireAdmin('orders.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const rawCategory = req.nextUrl.searchParams.get('category')?.trim() ?? '';
    const rawDirection = req.nextUrl.searchParams.get('direction')?.trim() ?? '';
    const category = VALID_CATEGORIES.has(rawCategory as SfExceptionCategory)
      ? (rawCategory as SfExceptionCategory)
      : null;
    const direction: SfDirection | null = rawDirection === 'inbound' || rawDirection === 'outbound'
      ? rawDirection
      : null;

    const allItems = await listSfExceptionTrackings({ direction });
    const counts = {
      total: allItems.length,
      carrier_exception: allItems.filter((item) => item.category === 'carrier_exception').length,
      pickup_overdue_24h: allItems.filter((item) => item.category === 'pickup_overdue_24h').length,
      transit_stagnant_48h: allItems.filter((item) => item.category === 'transit_stagnant_48h').length,
      sync_failed: allItems.filter((item) => item.category === 'sync_failed').length,
    };
    const items = category ? allItems.filter((item) => item.category === category) : allItems;

    return NextResponse.json({ items, counts }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[admin/fulfillment/sf-exceptions GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
