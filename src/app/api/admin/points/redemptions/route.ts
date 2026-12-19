import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import type { Prisma } from '@prisma/client';
import { pointsPagination } from '../pagination';

export async function GET(req: NextRequest) {
  const user = await requireAdmin('points.read');
  if (user instanceof NextResponse) return user;

  try {
    const { searchParams } = new URL(req.url);
    const status = searchParams.get('status');
    const q = searchParams.get('q')?.trim();
    const { page, pageSize, skip } = pointsPagination(searchParams);
    const search: Prisma.PointsRedemptionWhereInput = q ? { OR: [
      { productName: { contains: q } },
      { trackingNumber: { contains: q } },
      { user: { email: { contains: q } } },
      { user: { name: { contains: q } } },
    ] } : {};
    const where = status ? { ...search, status } : search;

    const [redemptions, grouped] = await Promise.all([
      prisma.pointsRedemption.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.pointsRedemption.groupBy({ by: ['status'], where: search, _count: { _all: true } }),
    ]);
    const byStatus = new Map(grouped.map(({ status, _count }) => [status, _count._all]));
    const counts = {
      all: grouped.reduce((total, { _count }) => total + _count._all, 0),
      pending: byStatus.get('pending') ?? 0,
      processing: byStatus.get('processing') ?? 0,
      shipped: byStatus.get('shipped') ?? 0,
      completed: byStatus.get('completed') ?? 0,
      cancelled: byStatus.get('cancelled') ?? 0,
    };
    const total = status ? byStatus.get(status) ?? 0 : counts.all;

    const flat = redemptions.map((r) => ({
      ...r,
      userName: r.user?.name ?? null,
      userEmail: r.user?.email ?? '',
    }));

    return NextResponse.json({ redemptions: flat, total, page, pageSize, counts });
  } catch (err) {
    console.error('[admin/points/redemptions]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
