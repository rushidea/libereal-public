import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizeEmail } from '@/lib/auth-helpers';
import { validateInvoiceProfileFields } from '@/lib/order-invoice';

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

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const userId = await resolveUserId(session);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await req.json() as {
      title?: unknown;
      taxId?: unknown;
      invoiceTitle?: unknown;
      invoiceTaxId?: unknown;
      isDefault?: unknown;
    };

    const existing = await prisma.invoiceProfile.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      return NextResponse.json({ error: '发票抬头记录不存在' }, { status: 404 });
    }

    const nextRawTitle = body.title !== undefined || body.invoiceTitle !== undefined
      ? (body.title ?? body.invoiceTitle)
      : existing.title;
    const nextRawTaxId = body.taxId !== undefined || body.invoiceTaxId !== undefined
      ? (body.taxId ?? body.invoiceTaxId)
      : existing.taxId;

    const validated = validateInvoiceProfileFields({
      invoiceTitle: nextRawTitle,
      invoiceTaxId: nextRawTaxId,
    });
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error, field: validated.field }, { status: 400 });
    }

    const duplicate = await prisma.invoiceProfile.findFirst({
      where: {
        userId,
        title: validated.invoiceTitle,
        taxId: validated.invoiceTaxId,
        NOT: { id },
      },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json({ error: '该发票抬头与税号已存在' }, { status: 409 });
    }

    const nextIsDefault = body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault;

    if (nextIsDefault) {
      const [, updated] = await prisma.$transaction([
        prisma.invoiceProfile.updateMany({ where: { userId }, data: { isDefault: false } }),
        prisma.invoiceProfile.update({
          where: { id },
          data: {
            title: validated.invoiceTitle,
            taxId: validated.invoiceTaxId,
            isDefault: true,
          },
        }),
      ]);
      return NextResponse.json(updated);
    }

    const updated = await prisma.invoiceProfile.update({
      where: { id },
      data: {
        title: validated.invoiceTitle,
        taxId: validated.invoiceTaxId,
        isDefault: nextIsDefault,
      },
    });
    return NextResponse.json(updated);
  } catch (err) {
    console.error('[invoice-profiles PATCH] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const userId = await resolveUserId(session);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const existing = await prisma.invoiceProfile.findFirst({
      where: { id, userId },
      select: { id: true, isDefault: true },
    });
    if (!existing) {
      return NextResponse.json({ error: '发票抬头记录不存在' }, { status: 404 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.invoiceProfile.delete({ where: { id } });
      if (existing.isDefault) {
        const fallback = await tx.invoiceProfile.findFirst({
          where: { userId },
          orderBy: { updatedAt: 'desc' },
          select: { id: true },
        });
        if (fallback) {
          await tx.invoiceProfile.update({
            where: { id: fallback.id },
            data: { isDefault: true },
          });
        }
      }
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[invoice-profiles DELETE] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
