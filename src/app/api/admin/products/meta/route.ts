import { NextResponse } from 'next/server';
import { brandDescriptions } from '@/data/brands';
import { productCategories } from '@/data/categories';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { catalogErrorResponse } from '../catalog-input';

export async function GET() {
  const admin = await requireAdmin('products.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const [records, products] = await Promise.all([
      prisma.brand.findMany({ select: { name: true } }),
      prisma.product.findMany({ where: { deletedAt: null }, select: { brand: true }, distinct: ['brand'] }),
    ]);
    const brands = [...new Set([
      ...Object.keys(brandDescriptions),
      ...records.map(({ name }) => name.trim()),
      ...products.map(({ brand }) => brand.trim()),
    ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
    return NextResponse.json({ brands, categories: productCategories });
  } catch (error) {
    return catalogErrorResponse(error, 'meta');
  }
}
