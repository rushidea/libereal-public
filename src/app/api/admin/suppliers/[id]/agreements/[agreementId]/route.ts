import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { authorizePricingWriteRequest } from '@/lib/admin-pricing-write-auth';
import {
  agreementInputSchema,
  assertValidAgreementBrandKey,
  canWriteSuppliers,
  clearOtherPrimaryAgreements,
  hasActiveCostBearingPrimaryAgreement,
  loadAvailableSupplierBrandKeys,
  payloadContainsCostFields,
} from '@/lib/admin-suppliers';

export const dynamic = 'force-dynamic';

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string; agreementId: string }> },
) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canWriteSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.write' }, { status: 403 });
  }

  try {
    const { id: supplierId, agreementId } = await context.params;
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const bodyObj = rawBody as Record<string, unknown>;
    const existing = await prisma.supplierBrandAgreement.findFirst({
      where: { id: agreementId, supplierId },
    });
    if (!existing) return NextResponse.json({ error: '供货协议不存在' }, { status: 404 });

    const touchesCost = payloadContainsCostFields(bodyObj);
    const hasPortalOrderUrl = Object.prototype.hasOwnProperty.call(bodyObj, 'portalOrderUrl');
    const parsed = agreementInputSchema.safeParse({
      ...bodyObj,
      brandKey: bodyObj.brandKey ?? existing.brandKey,
      procurementMode: bodyObj.procurementMode ?? existing.procurementMode,
      ...(hasPortalOrderUrl ? {} : { portalOrderUrl: existing.portalOrderUrl }),
    });
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '供货协议信息无效' }, { status: 400 });
    }

    const { brandKeys } = await loadAvailableSupplierBrandKeys(prisma);
    const brandCheck = assertValidAgreementBrandKey(parsed.data.brandKey, brandKeys);
    if (!brandCheck.ok) {
      return NextResponse.json({ error: brandCheck.error, code: brandCheck.code }, { status: 400 });
    }

    const displacesCostPrimary = parsed.data.isPrimary
      && parsed.data.status === 'active'
      && await hasActiveCostBearingPrimaryAgreement(prisma, brandCheck.brandKey, agreementId);

    const switchesEffectivePrimary = (
      existing.regularCostDiscountRate != null
      && (
        parsed.data.isPrimary !== existing.isPrimary
        || parsed.data.status !== existing.status
        || (parsed.data.validFrom?.getTime() ?? null) !== (existing.validFrom?.getTime() ?? null)
        || (parsed.data.validUntil?.getTime() ?? null) !== (existing.validUntil?.getTime() ?? null)
      )
    );
    const requiresPricingAuth = touchesCost || switchesEffectivePrimary || displacesCostPrimary;

    let pricingAuth: Awaited<ReturnType<typeof authorizePricingWriteRequest>> | null = null;
    if (requiresPricingAuth) {
      if (!permissions.includes('pricing.write')) {
        return NextResponse.json({
          error: '修改日常成本折扣或切换/顶替含成本的生效优先协议需要定价写入权限（pricing.write）',
          requiredPermission: 'pricing.write',
        }, { status: 403 });
      }
      pricingAuth = await authorizePricingWriteRequest(request, bodyObj);
      if (pricingAuth instanceof NextResponse) return pricingAuth;
    }

    if (pricingAuth) {
      const consumeErr = await pricingAuth.consume();
      if (consumeErr) return consumeErr;
    }

    const nextCostRate = touchesCost
      ? (parsed.data.regularCostDiscountRate ?? null)
      : existing.regularCostDiscountRate;
    const nextTaxBasis = touchesCost
      ? (parsed.data.costTaxBasis ?? existing.costTaxBasis)
      : existing.costTaxBasis;
    const nextVatRate = touchesCost
      ? (nextTaxBasis === 'excluded' ? (parsed.data.costVatRate ?? null) : null)
      : existing.costVatRate;

    const updated = await prisma.$transaction(async (tx) => {
      if (parsed.data.isPrimary && parsed.data.status === 'active') {
        await clearOtherPrimaryAgreements(tx, brandCheck.brandKey, agreementId);
      }
      const agreement = await tx.supplierBrandAgreement.update({
        where: { id: agreementId },
        data: {
          brandKey: brandCheck.brandKey,
          isPrimary: parsed.data.isPrimary,
          priorityOrder: parsed.data.isPrimary ? 1 : parsed.data.priorityOrder,
          status: parsed.data.status,
          supplyScope: parsed.data.supplyScope,
          procurementMode: parsed.data.procurementMode,
          portalOrderUrl: parsed.data.portalOrderUrl ?? null,
          scopeNote: parsed.data.scopeNote ?? null,
          regularCostDiscountRate: nextCostRate,
          costTaxBasis: nextTaxBasis,
          costVatRate: nextVatRate,
          catalogVersion: parsed.data.catalogVersion ?? null,
          catalogUrl: parsed.data.catalogUrl ?? null,
          validFrom: parsed.data.validFrom ?? null,
          validUntil: parsed.data.validUntil ?? null,
          leadTimeNote: parsed.data.leadTimeNote ?? null,
          paymentTerms: parsed.data.paymentTerms ?? null,
          notes: parsed.data.notes ?? null,
        },
      });
      await writeAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'supplier.agreement_updated',
        resource: requiresPricingAuth ? 'pricing' : 'purchases',
        targetType: 'SupplierBrandAgreement',
        targetId: agreementId,
        before: existing,
        after: agreement,
      }, tx);
      return agreement;
    });

    return NextResponse.json({ success: true, agreement: updated });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      return NextResponse.json({ error: '该供应商已绑定此品牌/子品牌，或该品牌已存在优先供应商' }, { status: 409 });
    }
    console.error('[admin/suppliers/[id]/agreements/[agreementId] PUT]', err);
    return NextResponse.json({ error: '更新供货协议失败，请稍后重试' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; agreementId: string }> },
) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canWriteSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.write' }, { status: 403 });
  }

  try {
    const { id: supplierId, agreementId } = await context.params;
    const existing = await prisma.supplierBrandAgreement.findFirst({
      where: { id: agreementId, supplierId },
    });
    if (!existing) return NextResponse.json({ error: '供货协议不存在' }, { status: 404 });

    let pricingAuth: Awaited<ReturnType<typeof authorizePricingWriteRequest>> | null = null;
    if (existing.regularCostDiscountRate != null) {
      if (!permissions.includes('pricing.write')) {
        return NextResponse.json({
          error: '移除含日常成本折扣的协议需要定价写入权限（pricing.write）',
          requiredPermission: 'pricing.write',
        }, { status: 403 });
      }
      pricingAuth = await authorizePricingWriteRequest(request);
      if (pricingAuth instanceof NextResponse) return pricingAuth;
    }

    if (pricingAuth) {
      const consumeErr = await pricingAuth.consume();
      if (consumeErr) return consumeErr;
    }

    await prisma.$transaction(async (tx) => {
      await tx.supplierBrandAgreement.delete({ where: { id: agreementId } });
      await writeAuditLog({
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'supplier.agreement_deleted',
        resource: existing.regularCostDiscountRate != null ? 'pricing' : 'purchases',
        targetType: 'SupplierBrandAgreement',
        targetId: agreementId,
        before: existing,
      }, tx);
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[admin/suppliers/[id]/agreements/[agreementId] DELETE]', err);
    return NextResponse.json({ error: '删除供货协议失败，请稍后重试' }, { status: 500 });
  }
}
