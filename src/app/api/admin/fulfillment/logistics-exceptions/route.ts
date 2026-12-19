import { NextRequest, NextResponse } from 'next/server';
import { CARRIER_REGISTRY } from '@/lib/logistics/carrier-registry';
import { getLogisticsExceptionsPayload } from '@/lib/logistics/logistics-view';
import type {
  CarrierCode,
  LogisticsDirection,
  LogisticsExceptionCategory,
} from '@/lib/logistics/types';
import { requireAdmin } from '@/lib/session';

const VALID_CATEGORIES = new Set<LogisticsExceptionCategory>([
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
    const rawCarrier = req.nextUrl.searchParams.get('carrier')?.trim().toUpperCase() ?? '';

    const category = VALID_CATEGORIES.has(rawCategory as LogisticsExceptionCategory)
      ? (rawCategory as LogisticsExceptionCategory)
      : null;
    const direction: LogisticsDirection | null =
      rawDirection === 'inbound' || rawDirection === 'outbound' ? rawDirection : null;
    const carrierCode: CarrierCode | null =
      rawCarrier && rawCarrier in CARRIER_REGISTRY ? (rawCarrier as CarrierCode) : null;

    const payload = await getLogisticsExceptionsPayload({
      category,
      direction,
      carrierCode,
    });

    return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[admin/fulfillment/logistics-exceptions GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
