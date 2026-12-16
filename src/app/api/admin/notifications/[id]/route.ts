import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit';

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await requireAdmin('content.write');
  if (admin instanceof NextResponse) return admin;

  try {
    const rawId = (await context.params).id;
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id || id.length > 128) {
      return NextResponse.json({ error: 'id required' }, { status: 400 });
    }

    const existing = await prisma.notification.findUnique({
      where: { id },
      select: { id: true, title: true, scope: true, type: true, deletedAt: true },
    });
    if (!existing) {
      return NextResponse.json({ error: '通知不存在' }, { status: 404 });
    }
    if (existing.deletedAt) {
      return NextResponse.json({ success: true, alreadyDeleted: true });
    }

    await prisma.$transaction(async (tx) => {
      const deletedAt = new Date();
      await tx.notification.update({
        where: { id },
        data: { deletedAt },
      });
      await writeAuditLog(
        {
          actorId: admin.id,
          actorEmail: admin.email,
          action: 'notification.delete',
          resource: 'content',
          targetType: 'Notification',
          targetId: id,
          before: { title: existing.title, scope: existing.scope, type: existing.type },
          after: { deletedAt: deletedAt.toISOString() },
        },
        tx,
      );
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[admin notifications DELETE] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
