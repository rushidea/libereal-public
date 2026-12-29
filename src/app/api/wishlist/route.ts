import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { attachDisplayPrice, resolveIsFormalMember, resolveProtectedBrandPolicySet } from '@/lib/product-display';
import { getStorefrontProductWhere } from '@/lib/product-visibility';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const userId = session.user.id as string;
    const [isFormalMember, protectedBrands] = await Promise.all([
      resolveIsFormalMember(),
      resolveProtectedBrandPolicySet(),
    ]);

    const items = await prisma.wishlist.findMany({
      where: { userId, product: getStorefrontProductWhere(isFormalMember) },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        createdAt: true,
        product: {
          select: {
            id: true,
            catalogNumber: true,
            name: true,
            brand: true,
            brandRecordId: true,
            price: true,
            pricingMode: true,
            loginOnly: true,
            hazardous: true,
            originalPrice: true,
            promotionalPrice: true,
            category: true,
            subcategory: true,
            spec: true,
            imageUrl: true,
            inStock: true,
          },
        },
      },
    });

    // Reshape to flat structure matching previous SQL response
    const flat = items.map((w) => ({
      wishlistId: w.id,
      addedAt: w.createdAt,
      id: w.product.id,
      catalogNumber: w.product.catalogNumber,
      name: w.product.name,
      brand: w.product.brand,
      brandRecordId: w.product.brandRecordId,
      price: w.product.price,
      pricingMode: w.product.pricingMode,
      loginOnly: w.product.loginOnly,
      hazardous: w.product.hazardous,
      originalPrice: w.product.originalPrice,
      promotionalPrice: w.product.promotionalPrice,
      category: w.product.category,
      subcategory: w.product.subcategory,
      spec: w.product.spec,
      imageUrl: w.product.imageUrl,
      inStock: w.product.inStock,
    }));

    return NextResponse.json(flat.map((item) => attachDisplayPrice(item, isFormalMember, protectedBrands)));
  } catch (err) {
    console.error('[wishlist GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { productId } = await req.json();
    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 });
    }

    const userId = session.user.id as string;
    const isFormalMember = await resolveIsFormalMember();

    const product = await prisma.product.findUnique({
      where: { id: productId, ...getStorefrontProductWhere(isFormalMember) },
      select: { id: true },
    });
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    await prisma.wishlist.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId },
      update: {},
    });

    return NextResponse.json({ success: true, productId });
  } catch (err) {
    console.error('[wishlist POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
