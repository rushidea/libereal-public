import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { adminPatchParcelTracking, AdminTrackingInputError } from '@/lib/sf-express/admin-actions';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ parcelId: string }> },
) {
  const admin = await requireAdmin('orders.write', { skipStepUp: true });
  if (admin instanceof NextResponse) return admin;

  try {
    const { parcelId } = await params;
    const body = await req.json().catch(() => null);
    const tracking = await adminPatchParcelTracking(parcelId, body);
    return NextResponse.json({ tracking }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    if (err instanceof AdminTrackingInputError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error('[admin/fulfillment/parcels/[parcelId]/tracking PATCH] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
