import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getAdminPermissions, requireAdmin } from '@/lib/session';

const catalogSelect = {
  id: true,
  catalogNumber: true,
  name: true,
  brand: true,
  spec: true,
  salesUnit: true,
  variants: {
    where: { isActive: true },
    orderBy: [{ catalogNumber: 'asc' }, { id: 'asc' }],
    select: { id: true, catalogNumber: true, spec: true, salesUnit: true },
  },
} satisfies Prisma.ProductSelect;

function positiveInteger(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Inventory's catalog picker intentionally has its own narrow read surface.
 * It must remain usable by an inventory-only operator without products.read,
 * and must never expose selling, cost, or promotion prices.
 */
export async function GET(request: NextRequest) {
  const admin = await requireAdmin();
  if (admin instanceof NextResponse) return admin;

  const permissions = await getAdminPermissions(admin);
  if (!permissions.includes('inventory.read') && !permissions.includes('inventory.write')) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'inventory.read' }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const page = positiveInteger(params.get('page'), 1);
  const pageSize = Math.min(positiveInteger(params.get('pageSize'), 20), 100);
  const search = params.get('search')?.trim().slice(0, 200) ?? '';
  const where = {
    deletedAt: null,
    ...(search ? {
      OR: [
        { name: { contains: search } },
        { catalogNumber: { contains: search } },
        { brand: { contains: search } },
        { spec: { contains: search } },
        { variants: { some: { isActive: true, catalogNumber: { contains: search } } } },
      ],
    } : {}),
  };

  const total = await prisma.product.count({ where });
  const products = await prisma.product.findMany({
    where,
    orderBy: [{ catalogNumber: 'asc' }, { id: 'asc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: catalogSelect,
  });

  return NextResponse.json({
    products,
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  });
}
