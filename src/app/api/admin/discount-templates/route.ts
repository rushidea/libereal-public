import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { alignBrandDiscountsPayload } from '@/lib/discount-brand-align';
import {
  authorizePricingWriteRequest,
  ensurePricingWriteSession,
  parseTemplateDiscountRate,
} from '@/lib/admin-pricing-write-auth';

export async function GET() {
  const user = await requireAdmin('pricing.read');
  if (user instanceof NextResponse) return user;

  try {
    const templates = await prisma.discountTemplate.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(templates);
  } catch (err) {
    console.error('[discount-templates GET]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const preliminary = await ensurePricingWriteSession();
  if (preliminary instanceof NextResponse) return preliminary;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const auth = await authorizePricingWriteRequest(request, body);
    if (auth instanceof NextResponse) return auth;

    const { name, discountRate, brandDiscounts, description } = body as {
      name?: unknown;
      discountRate?: unknown;
      brandDiscounts?: unknown;
      description?: unknown;
    };

    if (!name || typeof name !== 'string' || name.trim() === '') {
      return NextResponse.json({ error: '模板名称不能为空' }, { status: 400 });
    }
    const parsedRate = parseTemplateDiscountRate(discountRate);
    if (!parsedRate.ok) {
      return NextResponse.json({ error: parsedRate.error }, { status: 400 });
    }

    const { serialized, result } = await alignBrandDiscountsPayload(prisma, brandDiscounts);
    const consumeErr = await auth.consume();
    if (consumeErr) return consumeErr;

    const template = await prisma.discountTemplate.create({
      data: {
        name: name.trim(),
        discountRate: parsedRate.value,
        brandDiscounts: serialized ?? '{}',
        description: typeof description === 'string' && description.trim() ? description.trim() : null,
      },
    });

    return NextResponse.json({
      success: true,
      id: template.id,
      unmappedBrands: result.unmapped,
      renames: result.renames,
    });
  } catch (err) {
    console.error('[discount-templates POST]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
