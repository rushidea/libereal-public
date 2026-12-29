import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { assertNoPendingForcedAck } from '@/lib/notification-ack';
import { attachDisplayPrice, resolveIsFormalMember } from '@/lib/product-display';

// 方案③：清洗购物车条目 —— 老数据可能残留原始价，统一算好 displayPrice 后剥离原始价
function sanitizeCartItems(items: unknown[], isFormalMember: boolean): unknown[] {
  return items.map((raw) => {
    const item = raw as { isQuickOrder?: boolean; product?: Record<string, unknown> };
    if (!item || item.isQuickOrder || !item.product || typeof item.product !== 'object') {
      return raw;
    }
    const p = item.product;
    const hasRawPrice =
      typeof p.price === 'number' ||
      typeof p.originalPrice === 'number' ||
      typeof p.promotionalPrice === 'number';
    if (!hasRawPrice) return raw; // 已是剥离后的新格式
    // 老格式：用现有原始价算展示价（多规格按最低变体价），然后剥离
    const product = attachDisplayPrice(
      p as { price?: number | null; originalPrice?: number | null; promotionalPrice?: number | null; brand?: string | null; variants?: Array<{ price?: number | null }> },
      isFormalMember,
    );
    return { ...item, product };
  });
}

export async function GET(req: NextRequest) {
  const session = await auth();
  const userId = cartOwner(req, session?.user?.id);
  if (typeof userId !== 'string') return userId;

  try {
    const cart = await prisma.cart.findUnique({
      where: { userId },
    });
    if (!cart) return NextResponse.json({ items: [] });
    const items = JSON.parse(cart.items);
    const isFormalMember = await resolveIsFormalMember();
    return NextResponse.json({ items: sanitizeCartItems(items, isFormalMember) });
  } catch (err) {
    console.error('[cart GET] error:', err);
    return NextResponse.json({ error: '购物车读取失败，请重试' }, { status: 500 });
  }
}

/** A stale tab may now send another user's session cookie. It must keep its local edits. */
function cartOwner(req: NextRequest, userId: string | null | undefined) {
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (req.headers.get('X-Cart-Owner') !== userId) {
    return NextResponse.json({ error: '购物车登录身份已变化，请刷新后重试', code: 'CART_SESSION_CHANGED' }, { status: 409 });
  }
  return userId;
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  const userId = cartOwner(req, session?.user?.id);
  if (typeof userId !== 'string') return userId;

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    const forcedAckBlock = await assertNoPendingForcedAck(
      userId,
      user?.role,
    );
    if (forcedAckBlock) return forcedAckBlock;

    const { items } = await req.json();
    if (!Array.isArray(items)) {
      return NextResponse.json({ error: 'items must be an array' }, { status: 400 });
    }

    const productIds = [
      ...new Set(
        items.flatMap((raw) => {
          const item = raw as { isQuickOrder?: boolean; productId?: unknown; product?: { id?: unknown } };
          if (!item || typeof item !== 'object') return [];
          const candidateId = item.isQuickOrder ? item.productId : item.product?.id;
          return typeof candidateId === 'string' && candidateId.trim() ? [candidateId.trim()] : [];
        }),
      ),
    ];
    if (productIds.length > 0 && typeof prisma.product?.findMany === 'function') {
      const hazardousItems = await prisma.product.findMany({
        where: { id: { in: productIds }, hazardous: true },
        select: { id: true, catalogNumber: true },
      });
      if (hazardousItems.length > 0) {
        return NextResponse.json(
          {
            error: '该产品无法订购，请联系客服',
            code: 'HAZARDOUS_PRODUCT_UNAVAILABLE',
            catalogNumber: hazardousItems[0].catalogNumber,
          },
          { status: 400 },
        );
      }
    }

    await prisma.cart.upsert({
      where: { userId },
      update: { items: JSON.stringify(items) },
      create: { userId, items: JSON.stringify(items) },
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[cart PUT] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
