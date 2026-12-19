import { NextRequest, NextResponse } from 'next/server';
import { customerCanReadOrder } from '@/lib/customer-order-access';
import { prisma } from '@/lib/prisma';
import { requireActiveSession, requireAdmin } from '@/lib/session';
import { refreshCustomerOrderLogistics } from '@/lib/sf-express/logistics-view';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = await requireActiveSession();
  if (user instanceof NextResponse) return user;
  if (user.role === 'admin') {
    const admin = await requireAdmin('orders.read');
    if (admin instanceof NextResponse) return admin;
  }

  try {
    const order = await prisma.order.findUnique({
      where: { id },
      select: { id: true, ownerScope: true, organizationId: true, customerId: true, email: true },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    if (user.role !== 'admin' && !(await customerCanReadOrder(user.id, order))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => null) as { shipmentId?: unknown } | null;
    const shipmentId = typeof body?.shipmentId === 'string' && body.shipmentId.trim()
      ? body.shipmentId.trim()
      : null;

    const payload = await refreshCustomerOrderLogistics(order.id, shipmentId);
    return NextResponse.json(payload, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (err) {
    console.error('[orders/[id]/logistics/refresh POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
