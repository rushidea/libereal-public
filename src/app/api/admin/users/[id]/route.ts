import { NextRequest, NextResponse } from 'next/server';
import { getAdminPermissions, requireAdmin } from '@/lib/session';
import { adminUserDetail, adminUserReadAccess } from '@/lib/admin-user-query';
import { updateAdminUser } from '@/lib/admin-user-update';

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Context) {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;
  const access = adminUserReadAccess(await getAdminPermissions(admin));
  const user = await adminUserDetail((await params).id, access);
  return user ? NextResponse.json({ user }) : NextResponse.json({ error: '用户不存在' }, { status: 404 });
}

export async function PATCH(req: NextRequest, { params }: Context) {
  return updateAdminUser(req, (await params).id);
}

export async function PUT(req: NextRequest, { params }: Context) {
  return updateAdminUser(req, (await params).id);
}
