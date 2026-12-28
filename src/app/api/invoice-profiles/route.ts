import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizeEmail } from '@/lib/auth-helpers';
import { incompleteRegistrationResponse, isRegistrationFormal } from '@/lib/registration-stage';
import {
  MAX_SAVED_INVOICE_PROFILES,
  validateInvoiceProfileFields,
} from '@/lib/order-invoice';

async function resolveUserId(session: { user?: { id?: string | null; email?: string | null } } | null): Promise<string | null> {
  const directId = session?.user?.id;
  if (directId) return directId;
  const email = session?.user?.email ? normalizeEmail(session.user.email) : '';
  if (!email) return null;
  const user = await prisma.user.findFirst({
    where: {
      OR: [
        { email: { equals: email } },
        { googleEmail: { equals: email } },
      ],
    },
    select: { id: true },
  });
  return user?.id ?? null;
}

export async function GET() {
  const session = await auth();
  const userId = await resolveUserId(session);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const profiles = await prisma.invoiceProfile.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
    return NextResponse.json(profiles);
  } catch (err) {
    console.error('[invoice-profiles GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = await resolveUserId(session);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json() as {
      title?: unknown;
      taxId?: unknown;
      invoiceTitle?: unknown;
      invoiceTaxId?: unknown;
      isDefault?: unknown;
    };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, registrationStage: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    if (!isRegistrationFormal(user)) {
      return incompleteRegistrationResponse();
    }

    const validated = validateInvoiceProfileFields({
      invoiceTitle: body.title ?? body.invoiceTitle,
      invoiceTaxId: body.taxId ?? body.invoiceTaxId,
    });
    if (!validated.ok) {
      return NextResponse.json(
        { error: validated.error, field: validated.field },
        { status: 400 },
      );
    }

    const { invoiceTitle: title, invoiceTaxId: taxId } = validated;
    const requestedDefault = body.isDefault === true;

    const existing = await prisma.invoiceProfile.findUnique({
      where: { userId_title_taxId: { userId, title, taxId } },
    });

    if (existing) {
      if (requestedDefault && !existing.isDefault) {
        const [, updated] = await prisma.$transaction([
          prisma.invoiceProfile.updateMany({ where: { userId }, data: { isDefault: false } }),
          prisma.invoiceProfile.update({
            where: { id: existing.id },
            data: { isDefault: true },
          }),
        ]);
        return NextResponse.json(updated, { status: 200 });
      }
      const touched = await prisma.invoiceProfile.update({
        where: { id: existing.id },
        data: { updatedAt: new Date() },
      });
      return NextResponse.json(touched, { status: 200 });
    }

    const count = await prisma.invoiceProfile.count({ where: { userId } });
    if (count >= MAX_SAVED_INVOICE_PROFILES) {
      return NextResponse.json(
        { error: `最多可保存 ${MAX_SAVED_INVOICE_PROFILES} 条常用发票抬头，请先删除不再使用的记录` },
        { status: 400 },
      );
    }

    const hasDefault = count > 0
      ? Boolean(await prisma.invoiceProfile.findFirst({ where: { userId, isDefault: true }, select: { id: true } }))
      : false;
    const shouldBeDefault = requestedDefault || !hasDefault;

    if (shouldBeDefault && count > 0) {
      const [, created] = await prisma.$transaction([
        prisma.invoiceProfile.updateMany({ where: { userId }, data: { isDefault: false } }),
        prisma.invoiceProfile.create({
          data: { userId, title, taxId, isDefault: true },
        }),
      ]);
      return NextResponse.json(created, { status: 201 });
    }

    const created = await prisma.invoiceProfile.create({
      data: { userId, title, taxId, isDefault: shouldBeDefault },
    });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error('[invoice-profiles POST] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
