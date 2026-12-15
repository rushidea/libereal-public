import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';

function parseBrandDiscounts(value: string | null): Record<string, number> | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as Record<string, number>;
  } catch {
    return null;
  }
}

export async function GET(): Promise<NextResponse>;
export async function GET(req: NextRequest): Promise<NextResponse>;
export async function GET(req?: NextRequest): Promise<NextResponse> {
  const user = await requireAdmin('customers.read');
  if (user instanceof NextResponse) return user;

  try {
    const searchParams = req ? new URL(req.url).searchParams : null;
    const q = searchParams?.get('q')?.trim().slice(0, 200) ?? '';
    const includeDeactivated = searchParams?.get('includeDeactivated') === 'true';
    const rawLimit = searchParams?.get('limit');
    const parsedLimit = rawLimit ? Number(rawLimit) : Number.NaN;
    const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : undefined;

    const where: Prisma.UserWhereInput = {
      role: 'customer',
      ...(includeDeactivated ? {} : { deactivatedAt: null }),
      ...(q ? {
        OR: [
          { name: { contains: q } },
          { email: { contains: q } },
          { institution: { contains: q } },
          { phone: { contains: q } },
        ],
      } : {}),
    };

    const customers = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...(limit ? { take: limit } : {}),
      select: {
        id: true, name: true, email: true, institution: true,
        department: true, institutionType: true, institutionName: true, institutionUnit: true, institutionFacility: true,
        school: true, college: true, major: true, building: true, piLab: true, affiliatedLab: true,
        phone: true, discountRate: true,
        brandDiscounts: true, tier: true, points: true,
        rebatePoints: true, pendingRebatePoints: true, cashWalletCents: true,
        creditAccount: true,
        addresses: {
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
          select: { id: true, name: true, phone: true, address: true, institution: true, isDefault: true },
        },
      },
    });

    return NextResponse.json({
      customers: customers.map(customer => ({
        ...customer,
        brandDiscounts: parseBrandDiscounts(customer.brandDiscounts),
      })),
    });
  } catch (err) {
    console.error("[admin/customers GET]", err);
    return NextResponse.json({ error: "服务器错误" }, { status: 500 });
  }
}
