import { NextResponse } from 'next/server';
import { checkPermission, mutationToken, verifyMutation } from '@/lib/admin-user-mutations';
import { adminUserReadAccess } from '@/lib/admin-user-query';
import { getAdminPermissions } from '@/lib/session';
import { recalculateUserTier } from '@/lib/customer-credit';
import { prisma } from '@/lib/prisma';

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const body = await req.json().catch(() => null);
  const token = mutationToken(req, body ?? {});
  const admin = await checkPermission('customers.write', token);
  if (admin instanceof NextResponse) return admin;
  const denied = await verifyMutation(admin, token, true);
  if (denied) return denied;
  const { canReadSpend } = adminUserReadAccess(await getAdminPermissions(admin));
  const { id } = await params;
  return prisma.$transaction(async tx => {
    const user = await tx.user.findUnique({ where: { id }, select: { role: true } });
    if (!user) return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    if (user.role !== 'customer') return NextResponse.json({ error: '仅支持客户等级重算' }, { status: 403 });
    const result = await recalculateUserTier(tx, id, new Date(), { force: true, actorId: admin.id });
    return NextResponse.json(canReadSpend ? result : { ...result, spend24m: null });
  });
}
