import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { adminRefreshShipmentTracking, AdminTrackingInputError } from '@/lib/sf-express/admin-actions';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string; shipmentId: string }> },
) {
  const admin = await requireAdmin('orders.write', { skipStepUp: true });
  if (admin instanceof NextResponse) return admin;

  try {
    const { id, shipmentId } = await params;
    const result = await adminRefreshShipmentTracking(id, shipmentId);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    if (err instanceof AdminTrackingInputError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error('[admin/orders/[id]/shipments/[shipmentId]/tracking/refresh POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
