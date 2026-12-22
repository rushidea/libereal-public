import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { listLetterContacts } from '@/lib/business-letter-contacts';
import {
  canReadSuppliers,
  canWriteSuppliers,
  loadAvailableSupplierBrandKeys,
  redactAgreementCostFields,
  supplierInputSchema,
} from '@/lib/admin-suppliers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canReadSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.read' }, { status: 403 });
  }

  try {
    const canReadCost = canReadProductCostPrice(permissions);
    const canWrite = canWriteSuppliers(permissions);
    const canWriteCost = permissions.includes('pricing.write');
    const q = request.nextUrl.searchParams.get('q')?.trim().toLowerCase() ?? '';
    const brandFilter = request.nextUrl.searchParams.get('brand')?.trim() ?? '';

    const [suppliers, unlinkedContacts, brandInfo] = await Promise.all([
      prisma.supplier.findMany({
        orderBy: [{ status: 'asc' }, { name: 'asc' }],
        include: {
          brandAgreements: {
            orderBy: [{ brandKey: 'asc' }, { isPrimary: 'desc' }, { priorityOrder: 'asc' }],
          },
        },
      }),
      listLetterContacts('', { supplierId: null, limit: 200 }),
      loadAvailableSupplierBrandKeys(prisma),
    ]);

    const { contacts: linkedContacts } = await listLetterContacts('', { limit: 500 });
    const contactsBySupplier = new Map<string, typeof linkedContacts>();
    for (const c of linkedContacts) {
      if (!c.supplierId) continue;
      const arr = contactsBySupplier.get(c.supplierId) ?? [];
      arr.push(c);
      contactsBySupplier.set(c.supplierId, arr);
    }

    const parentBrandKeys = [...brandInfo.parentBrands.keys()];
    const formatted = suppliers
      .map((s) => ({
        ...s,
        brandAgreements: s.brandAgreements.map((a) => ({
          ...redactAgreementCostFields(a, canReadCost),
          needsSubBrandSplit: !a.brandKey.includes(' > ') && brandInfo.parentBrands.has(a.brandKey),
        })),
        contacts: contactsBySupplier.get(s.id) ?? [],
      }))
      .filter((s) => {
        if (brandFilter && !s.brandAgreements.some((a) => a.brandKey === brandFilter)) {
          return false;
        }
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q)
          || (s.code ?? '').toLowerCase().includes(q)
          || (s.region ?? '').toLowerCase().includes(q)
          || s.brandAgreements.some((a) => a.brandKey.toLowerCase().includes(q))
          || s.contacts.some(
            (c) => c.contactName.toLowerCase().includes(q)
              || c.email.toLowerCase().includes(q)
              || c.phone.toLowerCase().includes(q),
          )
        );
      });

    const leafBrandKeys = brandInfo.brandKeys.filter(
      (k) => k.includes(' > ') || !brandInfo.parentBrands.has(k),
    );
    const coveredBrands = new Set<string>();
    const primaryBrands = new Set<string>();
    for (const s of suppliers) {
      if (s.status !== 'active') continue;
      for (const a of s.brandAgreements) {
        if (a.status !== 'active') continue;
        coveredBrands.add(a.brandKey);
        if (a.isPrimary) primaryBrands.add(a.brandKey);
      }
    }

    return NextResponse.json({
      suppliers: formatted,
      unlinkedContacts: unlinkedContacts.contacts,
      availableBrands: leafBrandKeys,
      parentBrands: parentBrandKeys,
      stats: {
        totalSuppliers: suppliers.length,
        activeSuppliers: suppliers.filter((s) => s.status === 'active').length,
        coveredBrandCount: coveredBrands.size,
        primaryBrandCount: primaryBrands.size,
        unlinkedContactCount: unlinkedContacts.contacts.length,
      },
      permissions: { canReadCost, canWrite, canWriteCost },
    });
  } catch (err) {
    console.error('[admin/suppliers GET]', err);
    return NextResponse.json({ error: '供应链数据暂时无法加载，请稍后重试' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const actor = await requireAdmin();
  if (actor instanceof NextResponse) return actor;
  const permissions = await getAdminPermissions(actor);
  if (!canWriteSuppliers(permissions)) {
    return NextResponse.json({ error: 'Forbidden', requiredPermission: 'purchases.write' }, { status: 403 });
  }

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
    }
    const parsed = supplierInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? '供应商信息无效' }, { status: 400 });
    }

    const created = await prisma.$transaction(async (tx) => {
      const supplier = await tx.supplier.create({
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
        action: 'supplier.created',
        resource: 'purchases',
        targetType: 'Supplier',
        targetId: supplier.id,
        after: supplier,
      }, tx);
      return supplier;
    });

    return NextResponse.json({ success: true, supplier: created });
  } catch (err) {
    if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
      return NextResponse.json({ error: '供应商名称或编码已存在' }, { status: 409 });
    }
    console.error('[admin/suppliers POST]', err);
    return NextResponse.json({ error: '创建供应商失败，请稍后重试' }, { status: 500 });
  }
}
