import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { reportError } from '@/lib/errorReporting';

type Context = { params: Promise<{ id: string }> };

export async function DELETE(_req: NextRequest, { params }: Context) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const invitation = await prisma.userInvitation.findFirst({
      where: { id, inviterId: userId },
      select: { id: true, status: true },
    });

    if (!invitation) {
      return NextResponse.json({ error: '邀请记录不存在' }, { status: 404 });
    }

    if (invitation.status !== 'pending') {
      return NextResponse.json({ error: '该邀请已使用或已失效，无法撤销' }, { status: 409 });
    }

    const now = new Date();
    const updated = await prisma.userInvitation.updateMany({
      where: { id: invitation.id, inviterId: userId, status: 'pending' },
      data: { status: 'revoked', revokedAt: now },
    });

    if (updated.count !== 1) {
      return NextResponse.json({ error: '该邀请状态已变化，请刷新后重试' }, { status: 409 });
    }

    return NextResponse.json({ ok: true, id: invitation.id, status: 'revoked' });
  } catch (err) {
    reportError(err, { tags: { route: 'account.invitations.delete' } });
    return NextResponse.json({ error: '服务器错误，请重试' }, { status: 500 });
  }
}
