import { NextResponse } from 'next/server';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { TIERS } from '@/lib/discount';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;
  // Customer administrators need tier identifiers to render filters and
  // selectors, but pricing and credit policy values are separately scoped.
  const permissions = await getAdminPermissions(admin);
  const canReadPricing = permissions.includes('pricing.read');
  const canReadCredit = permissions.includes('finance.read');

  const options = { select: { id: true, name: true }, orderBy: { name: 'asc' } } as const;
  const [templates, organizations, groups] = await Promise.all([
    prisma.discountTemplate.findMany(options),
    prisma.organization.findMany(options),
    prisma.researchGroup.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
  ]);
  const tiers = TIERS.map(({ level, name, min, discountRate, creditLimit }) => ({
    level,
    name,
    ...(canReadPricing ? { min, discountRate } : {}),
    ...(canReadCredit ? { creditLimit } : {}),
  }));
  return NextResponse.json({ tiers, templates, organizations, groups });
}
