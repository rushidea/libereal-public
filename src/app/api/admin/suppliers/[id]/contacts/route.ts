import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { previewLetterContact, readContact, saveLetterContact } from '@/lib/business-letter-contacts';
import { LetterError } from '@/lib/business-letter-render';
import {
  canWriteSuppliers,
  loadAvailableSupplierBrandKeys,
  resolveParentBrandIdsForAgreements,
} from '@/lib/admin-suppliers';

export const dynamic = 'force-dynamic';

/**
 * 在供应链后台统一维护或归档 BusinessLetterContact，
 * 自动同步 supplierId 与父级 Brand.id，确保商务信函和 Harness Brain V2 共用同一份联系人。
 */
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
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const payload = body as Record<string, unknown>;

    const supplier = await prisma.supplier.findUnique({
      where: { id: supplierId },
      include: { brandAgreements: { where: { status: 'active' }, select: { brandKey: true } } },
    });
    if (!supplier) return NextResponse.json({ error: '供应商不存在' }, { status: 404 });

    const { brandIdByName } = await loadAvailableSupplierBrandKeys(prisma);
    const derivedBrandIds = resolveParentBrandIdsForAgreements(
      supplier.brandAgreements.map((a) => a.brandKey),
      brandIdByName,
    );

    if (payload.action === 'claim' && typeof payload.contactId === 'string') {
      const existing = await readContact(prisma, payload.contactId);
      const mergedBrandIds = [...new Set([...existing.brandIds, ...derivedBrandIds])].sort();
      const claimInput = {
        id: existing.id,
        revision: existing.revision,
        supplierId: supplier.id,
        companyName: existing.companyName,
        contactName: existing.contactName,
        salutation: existing.salutation,
        email: existing.email,
        phone: existing.phone,
        qq: existing.qq,
        brandIds: mergedBrandIds,
        notes: existing.notes,
        sourceReference: existing.sourceReference,
        enabled: existing.enabled,
      };
      const preview = await previewLetterContact(claimInput);
      const contact = await saveLetterContact(
        { ...claimInput, previewHash: preview.previewHash, confirm: true },
        actor,
      );
      return NextResponse.json({ success: true, contact });
    }

    const input = {
      ...(typeof payload.id === 'string' && payload.id ? { id: payload.id, revision: payload.revision } : {}),
      supplierId: supplier.id,
      companyName: typeof payload.companyName === 'string' && payload.companyName.trim()
        ? payload.companyName.trim()
        : supplier.name,
      contactName: payload.contactName ?? '',
      salutation: payload.salutation ?? '',
      email: payload.email ?? '',
      phone: payload.phone ?? '',
      qq: payload.qq ?? '',
      brandIds: Array.isArray(payload.brandIds) && payload.brandIds.length > 0
        ? payload.brandIds
        : derivedBrandIds,
      notes: payload.notes ?? '',
      sourceReference: payload.sourceReference ?? '供应链管理维护',
      enabled: typeof payload.enabled === 'boolean' ? payload.enabled : true,
    };

    const preview = await previewLetterContact(input);
    const contact = await saveLetterContact(
      { ...input, previewHash: preview.previewHash, confirm: true },
      actor,
    );
    return NextResponse.json({ success: true, contact });
  } catch (err) {
    if (err instanceof LetterError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error('[admin/suppliers/[id]/contacts POST]', err);
    return NextResponse.json({ error: '保存联系人失败，请稍后重试' }, { status: 500 });
  }
}
