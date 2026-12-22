import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { alignBrandDiscountsPayload } from '@/lib/discount-brand-align';
import { loadCatalogBrandKeys } from '@/lib/discount-brand-catalog';
import {
  findBelowCostDiscounts,
  findParentBrandConflicts,
  formatBelowCostError,
  formatParentBrandConflictError,
  loadBrandCostDiscounts,
} from '@/lib/discount-brand-cost';
import {
  authorizePricingWriteRequest,
  ensurePricingWriteSession,
  parseTemplateDiscountRate,
} from '@/lib/admin-pricing-write-auth';

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const preliminary = await ensurePricingWriteSession();
  if (preliminary instanceof NextResponse) return preliminary;

  try {
    const { id: paramId } = await context.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const auth = await authorizePricingWriteRequest(request, body);
    if (auth instanceof NextResponse) return auth;

    const { name, discountRate, brandDiscounts, description, confirmBelowCost } = body as {
      id?: unknown;
      name?: unknown;
      discountRate?: unknown;
      brandDiscounts?: unknown;
      description?: unknown;
      confirmBelowCost?: unknown;
    };
    const id = (typeof body.id === 'string' && body.id) || paramId;

    if (!id) {
      return NextResponse.json({ error: '缺少模板ID' }, { status: 400 });
    }
    if (!name || typeof name !== 'string' || name.trim() === '') {
      return NextResponse.json({ error: '模板名称不能为空' }, { status: 400 });
    }
    const parsedRate = parseTemplateDiscountRate(discountRate);
    if (!parsedRate.ok) {
      return NextResponse.json({ error: parsedRate.error }, { status: 400 });
    }

    const existing = await prisma.discountTemplate.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: '模板不存在' }, { status: 404 });
    }

    const { serialized, result } = await alignBrandDiscountsPayload(prisma, brandDiscounts);
    const catalogBrands = await loadCatalogBrandKeys(prisma);
    const parentConflicts = findParentBrandConflicts(result.aligned, catalogBrands);
    if (parentConflicts.length > 0) {
      return NextResponse.json({
        error: formatParentBrandConflictError(parentConflicts),
        code: 'SUB_BRAND_SEPARATE_REQUIRED',
        conflicts: parentConflicts,
      }, { status: 400 });
    }

    const costMap = await loadBrandCostDiscounts(prisma);
    const violations = findBelowCostDiscounts({
      brandDiscounts: result.aligned,
      unifiedDiscountRate: parsedRate.value,
      catalogBrands,
      costMap,
    });
    if (violations.length > 0 && confirmBelowCost !== true) {
      return NextResponse.json({
        error: formatBelowCostError(violations),
        code: 'BELOW_COST_CONFIRMATION_REQUIRED',
        violations,
      }, { status: 400 });
    }

    const consumeErr = await auth.consume();
    if (consumeErr) return consumeErr;

    await prisma.discountTemplate.update({
      where: { id },
      data: {
        name: name.trim(),
        discountRate: parsedRate.value,
        brandDiscounts: serialized ?? '{}',
        description: typeof description === 'string' && description.trim() ? description.trim() : null,
      },
    });

    return NextResponse.json({
      success: true,
      unmappedBrands: result.unmapped,
      renames: result.renames,
    });
  } catch (err) {
    console.error('[discount-templates PUT]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authorizePricingWriteRequest(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const { id: paramId } = await context.params;
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id') || paramId;

    if (!id) {
      return NextResponse.json({ error: '缺少模板ID' }, { status: 400 });
    }

    const existing = await prisma.discountTemplate.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: '模板不存在' }, { status: 404 });
    }

    const consumeErr = await auth.consume();
    if (consumeErr) return consumeErr;

    await prisma.discountTemplate.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[discount-templates DELETE]', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
