import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { authorizePricingWriteRequest } from '@/lib/admin-pricing-write-auth';
import {
  agreementBatchInputSchema,
  agreementInputSchema,
  assertValidAgreementBrandKey,
  canWriteSuppliers,
  clearOtherPrimaryAgreements,
  hasActiveCostBearingPrimaryAgreement,
  loadAvailableSupplierBrandKeys,
  payloadContainsCostFields,
} from '@/lib/admin-suppliers';

export const dynamic = 'force-dynamic';

export async function POST(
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
    const { id: supplierId } = await context.params;
    const rawBody = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const bodyObj = rawBody as Record<string, unknown>;
    const touchesCost = payloadContainsCostFields(bodyObj);
    const isBatch = Array.isArray(bodyObj.brandKeys);

    const supplier = await prisma.supplier.findUnique({ where: { id: supplierId }, select: { id: true, name: true } });
    if (!supplier) return NextResponse.json({ error: '供应商不存在' }, { status: 404 });

    const { brandKeys: availableBrandKeys } = await loadAvailableSupplierBrandKeys(prisma);

    if (isBatch) {
      const parsed = agreementBatchInputSchema.safeParse(bodyObj);
      if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '供货协议信息无效' }, { status: 400 });
      }

      const dedupedValidKeys: string[] = [];
      const seenKeys = new Set<string>();
      for (const rawKey of parsed.data.brandKeys) {
        const brandCheck = assertValidAgreementBrandKey(rawKey, availableBrandKeys);
        if (!brandCheck.ok) {
          return NextResponse.json({ error: brandCheck.error, code: brandCheck.code }, { status: 400 });
        }
        if (!seenKeys.has(brandCheck.brandKey)) {
          seenKeys.add(brandCheck.brandKey);
          dedupedValidKeys.push(brandCheck.brandKey);
        }
      }

      const existing = await prisma.supplierBrandAgreement.findMany({
        where: { supplierId, brandKey: { in: dedupedValidKeys } },
        select: { brandKey: true },
      });
      const existingSet = new Set(existing.map((e) => e.brandKey));
      const newBrandKeys = dedupedValidKeys.filter((k) => !existingSet.has(k));
      const skippedBrandKeys = dedupedValidKeys.filter((k) => existingSet.has(k));

      if (newBrandKeys.length === 0) {
        return NextResponse.json({
          success: true,
          agreements: [],
          createdCount: 0,
          skippedBrandKeys,
        });
      }

      let displacesCostPrimary = false;
      if (parsed.data.isPrimary && parsed.data.status === 'active') {
        for (const bk of newBrandKeys) {
          if (await hasActiveCostBearingPrimaryAgreement(prisma, bk)) {
            displacesCostPrimary = true;
            break;
          }
        }
      }

      const requiresPricingAuth = touchesCost
        || parsed.data.regularCostDiscountRate != null
        || displacesCostPrimary;

      let pricingAuth: Awaited<ReturnType<typeof authorizePricingWriteRequest>> | null = null;
      if (requiresPricingAuth) {
        if (!permissions.includes('pricing.write')) {
          return NextResponse.json({
            error: displacesCostPrimary
              ? '顶替已设日常成本折扣的优先供应商协议需要定价写入权限（pricing.write）'
              : '修改日常成本折扣需要定价写入权限（pricing.write）',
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

      const createdList = await prisma.$transaction(async (tx) => {
        const results = [];
        for (const bk of newBrandKeys) {
          if (parsed.data.isPrimary && parsed.data.status === 'active') {
            await clearOtherPrimaryAgreements(tx, bk);
          }
          const agreement = await tx.supplierBrandAgreement.create({
            data: {
              supplierId,
              brandKey: bk,
              isPrimary: parsed.data.isPrimary,
              priorityOrder: parsed.data.isPrimary ? 1 : parsed.data.priorityOrder,
              status: parsed.data.status,
              supplyScope: parsed.data.supplyScope,
              procurementMode: parsed.data.procurementMode,
              portalOrderUrl: parsed.data.portalOrderUrl ?? null,
              scopeNote: parsed.data.scopeNote ?? null,
              regularCostDiscountRate: parsed.data.regularCostDiscountRate ?? null,
              costTaxBasis: parsed.data.costTaxBasis ?? 'included',
              costVatRate: parsed.data.costTaxBasis === 'excluded' ? (parsed.data.costVatRate ?? null) : null,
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
            action: 'supplier.agreement_created',
            resource: requiresPricingAuth ? 'pricing' : 'purchases',
            targetType: 'SupplierBrandAgreement',
            targetId: agreement.id,
            after: agreement,
          }, tx);
          results.push(agreement);
        }
        return results;
      });

      return NextResponse.json({
        success: true,
        agreements: createdList,
        createdCount: createdList.length,
        skippedBrandKeys,
      });
    }

    const parsed = agreementInputSchema.safeParse(bodyObj);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '供货协议信息无效' }, { status: 400 });
    }

    const brandCheck = assertValidAgreementBrandKey(parsed.data.brandKey, availableBrandKeys);
    if (!brandCheck.ok) {
      return NextResponse.json({ error: brandCheck.error, code: brandCheck.code }, { status: 400 });
    }

    const displacesCostPrimary = parsed.data.isPrimary
      && parsed.data.status === 'active'
      && await hasActiveCostBearingPrimaryAgreement(prisma, brandCheck.brandKey);

    const requiresPricingAuth = touchesCost
      || parsed.data.regularCostDiscountRate != null
      || displacesCostPrimary;

    let pricingAuth: Awaited<ReturnType<typeof authorizePricingWriteRequest>> | null = null;
    if (requiresPricingAuth) {
      if (!permissions.includes('pricing.write')) {
        return NextResponse.json({
          error: displacesCostPrimary
            ? '顶替已设日常成本折扣的优先供应商协议需要定价写入权限（pricing.write）'
            : '修改日常成本折扣需要定价写入权限（pricing.write）',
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

    const created = await prisma.$transaction(async (tx) => {
      if (parsed.data.isPrimary && parsed.data.status === 'active') {
        await clearOtherPrimaryAgreements(tx, brandCheck.brandKey);
      }
      const agreement = await tx.supplierBrandAgreement.create({
        data: {
          supplierId,
          brandKey: brandCheck.brandKey,
          isPrimary: parsed.data.isPrimary,
          priorityOrder: parsed.data.isPrimary ? 1 : parsed.data.priorityOrder,
          status: parsed.data.status,
          supplyScope: parsed.data.supplyScope,
          procurementMode: parsed.data.procurementMode,
          portalOrderUrl: parsed.data.portalOrderUrl ?? null,
          scopeNote: parsed.data.scopeNote ?? null,
          regularCostDiscountRate: parsed.data.regularCostDiscountRate ?? null,
          costTaxBasis: parsed.data.costTaxBasis ?? 'included',
          costVatRate: parsed.data.costTaxBasis === 'excluded' ? (parsed.data.costVatRate ?? null) : null,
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
        action: 'supplier.agreement_created',
        resource: requiresPricingAuth ? 'pricing' : 'purchases',
        targetType: 'SupplierBrandAgreement',
        targetId: agreement.id,
        after: agreement,
      }, tx);
      return agreement;
    });

    return NextResponse.json({ success: true, agreement: created });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      return NextResponse.json({ error: '该供应商已绑定此品牌/子品牌，或该品牌已存在优先供应商' }, { status: 409 });
    }
    console.error('[admin/suppliers/[id]/agreements POST]', err);
    return NextResponse.json({ error: '保存品牌供货协议失败，请稍后重试' }, { status: 500 });
  }
}
