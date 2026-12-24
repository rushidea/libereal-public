import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';

const adminOrderCatalogSelect = {
  id: true,
  name: true,
  brand: true,
  catalogNumber: true,
  spec: true,
  salesUnit: true,
  category: true,
  subcategory: true,
  storageTemp: true,
  shippingWeightKg: true,
  price: true,
  originalPrice: true,
  promotionalPrice: true,
  pricingMode: true,
  inStock: true,
  stockQuantity: true,
  isListed: true,
  leadTime: true,
  casNumber: true,
  variants: {
    where: { isActive: true },
    orderBy: [{ baseQuantity: 'asc' }, { price: 'asc' }, { catalogNumber: 'asc' }],
    select: {
      id: true,
      catalogNumber: true,
      spec: true,
      price: true,
      originalPrice: true,
      promotionalPrice: true,
      packageType: true,
      salesUnit: true,
      baseQuantity: true,
      shippingWeightKg: true,
    },
  },
} satisfies Prisma.ProductSelect;

function parseLimit(value: string | null): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) return 20;
  return Math.min(parsed, 50);
}

/**
 * 订单/代客下单专用商品目录搜索接口（含启用的包装规格与真实目录/成交价）。
 * 严禁返回 costPrice 或 minimumSalePrice。
 */
export async function GET(request: NextRequest) {
  const admin = await requireAdmin('orders.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const params = request.nextUrl.searchParams;
    const q = params.get('q')?.trim().slice(0, 200) ?? '';
    const limit = parseLimit(params.get('limit'));
    const inStockOnly = params.get('inStockOnly') === 'true';

    const where: Prisma.ProductWhereInput = {
      deletedAt: null,
      ...(inStockOnly ? { inStock: true } : {}),
      ...(q ? {
        OR: [
          { name: { contains: q } },
          { catalogNumber: { contains: q } },
          { brand: { contains: q } },
          { casNumber: { contains: q } },
          {
            variants: {
              some: {
                isActive: true,
                OR: [
                  { catalogNumber: { contains: q } },
                  { spec: { contains: q } },
                ],
              },
            },
          },
        ],
      } : {}),
    };

    const products = await prisma.product.findMany({
      where,
      orderBy: [{ isListed: 'desc' }, { catalogNumber: 'asc' }, { id: 'asc' }],
      take: limit,
      select: adminOrderCatalogSelect,
    });

    return NextResponse.json({ products });
  } catch (err) {
    console.error('[admin/orders/catalog GET]', err);
    return NextResponse.json({ error: '服务器错误' }, { status: 500 });
  }
}
