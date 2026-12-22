import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { listLetterContacts } from '@/lib/business-letter-contacts';
import { authorizePricingWriteRequest } from '@/lib/admin-pricing-write-auth';
import {
  canReadSuppliers,
  canWriteSuppliers,
  redactAgreementCostFields,
  supplierHasActiveCostBearingPrimaryAgreement,
  supplierInputSchema,
} from '@/lib/admin-suppliers';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canReadSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.read' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const canReadCost = canReadProductCostPrice(permissions);
    const [supplier, contacts] = await Promise.all([
      prisma.supplier.findUnique({
        where: { id },
        include: {
          brandAgreements: {
            orderBy: [{ brandKey: 'asc' }, { isPrimary: 'desc' }, { priorityOrder: 'asc' }],
          },
        },
      }),
      listLetterContacts('', { supplierId: id, limit: 200 }),
    ]);
    if (!supplier) return NextResponse.json({ error: '供应商不存在' }, { status: 404 });

    return NextResponse.json({
      supplier: {
        ...supplier,
        brandAgreements: supplier.brandAgreements.map((a) => redactAgreementCostFields(a, canReadCost)),
        contacts: contacts.contacts,
      },
    });
  } catch (err) {
    console.error('[admin/suppliers/[id] GET]', err);
    return NextResponse.json({ error: '读取供应商失败' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canWriteSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.write' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const parsed = supplierInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '供应商信息无效' }, { status: 400 });
    }

    const existing = await prisma.supplier.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: '供应商不存在' }, { status: 404 });

    const bodyObj = body as Record<string, unknown>;
    const deactivatesCostPrimary = existing.status === 'active'
      && parsed.data.status === 'inactive'
      && await supplierHasActiveCostBearingPrimaryAgreement(prisma, id);

    let pricingAuth: Awaited<ReturnType<typeof authorizePricingWriteRequest>> | null = null;
    if (deactivatesCostPrimary) {
      if (!permissions.includes('pricing.write')) {
        return NextResponse.json({
          error: '停用持有含成本折扣优先协议的供应商需要定价写入权限（pricing.write）',
          requiredPermission: 'pricing.write',
        }, { status: 403 });
      }
      pricingAuth = await authorizePricingWriteRequest(request, bodyObj);
      if (pricingAuth instanceof NextResponse) return pricingAuth;
      const consumeErr = await pricingAuth.consume();
      if (consumeErr) return consumeErr;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.update({
        where: { id },
        data: {
          name: parsed.data.name,
          code: parsed.data.code ?? null,
          supplierType: parsed.data.supplierType,
          status: parsed.data.status,
          region: parsed.data.region ?? null,
          websiteUrl: parsed.data.websiteUrl ?? null,
          paymentTerms: parsed.data.paymentTerms ?? null,
          notes: parsed.data.notes ?? null,
        },
      });
      await writeAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'supplier.updated',
        resource: deactivatesCostPrimary ? 'pricing' : 'purchases',
        targetType: 'Supplier',
        targetId: id,
        before: existing,
        after: supplier,
      }, tx);
      return supplier;
    });

    return NextResponse.json({ success: true, supplier: updated });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      return NextResponse.json({ error: '供应商名称或编码已存在' }, { status: 409 });
    }
    console.error('[admin/suppliers/[id] PUT]', err);
    return NextResponse.json({ error: '更新供应商失败，请稍后重试' }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canWriteSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.write' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const existing = await prisma.supplier.findUnique({
      where: { id },
      include: { _count: { select: { brandAgreements: true } } },
    });
    if (!existing) return NextResponse.json({ error: '供应商不存在' }, { status: 404 });
    if (existing._count.brandAgreements > 0) {
      return NextResponse.json({
        error: '该供应商仍关联品牌协议，请先停用供应商或移除全部品牌协议后再删除',
      }, { status: 409 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE BusinessLetterContact SET supplierId = NULL WHERE supplierId = ${id}`;
      await tx.supplier.delete({ where: { id } });
      await writeAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'supplier.deleted',
        resource: 'purchases',
        targetType: 'Supplier',
        targetId: id,
        before: existing,
      }, tx);
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[admin/suppliers/[id] DELETE]', err);
    return NextResponse.json({ error: '删除供应商失败，请稍后重试' }, { status: 500 });
  }
}
