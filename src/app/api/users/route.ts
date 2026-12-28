import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { summarizeCustomerCredit } from '@/lib/customer-credit';
import { resolveBatchUsersBluePointsCredit, type UserBluePointsCreditState } from '@/lib/blue-points-credit';

export async function GET() {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;

  try {
    const canReadPricing = !(await requireAdmin('pricing.read') instanceof NextResponse);
    const users = await prisma.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true, name: true, email: true, role: true,
        institution: true, department: true,
        institutionType: true, institutionName: true, institutionUnit: true, institutionFacility: true,
        identity: true,
        school: true, college: true, major: true, building: true, piLab: true, affiliatedLab: true,
        tier: true, phone: true, creditAccount: true,
        isNewUser: true, points: true, rebatePoints: true, pendingRebatePoints: true, cashWalletCents: true, sourceTemplateId: true, createdAt: true, deactivatedAt: true,
        ...(canReadPricing ? { discountRate: true, brandDiscounts: true } : {}),
        approvalStatus: true, isBlacklisted: true, isFrozen: true,
        registrationStage: true, profileCompletedAt: true,
      },
    });
    const lastSeen = users.length === 0
      ? []
      : await prisma.userSession.groupBy({
        by: ['userId'],
        where: { userId: { in: users.map(user => user.id) } },
        _max: { lastSeenAt: true },
      });
    const now = new Date();
    const bluePointsByUserId = users.length === 0
      ? new Map<string, UserBluePointsCreditState>()
      : await resolveBatchUsersBluePointsCredit(prisma, users.map(user => user.id), now);
    const lastLoginAtByUserId = new Map(lastSeen.map(row => [row.userId, row._max.lastSeenAt]));
    return NextResponse.json(users.map(user => ({
      ...user,
      lastLoginAt: lastLoginAtByUserId.get(user.id) ?? null,
      creditSummary: summarizeCustomerCredit(user, user.creditAccount, now, bluePointsByUserId.get(user.id)),
    })));
  } catch (err) {
    console.error('[users GET] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
