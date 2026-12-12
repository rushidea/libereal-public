import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/session';
import { TIERS } from '@/lib/discount';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;
  const options = { select: { id: true, name: true }, orderBy: { name: 'asc' } } as const;
  const [templates, organizations, groups] = await Promise.all([
    prisma.discountTemplate.findMany(options), prisma.organization.findMany(options), prisma.researchGroup.findMany(options),
  ]);
  return NextResponse.json({ tiers: TIERS, templates, organizations, groups });
}
