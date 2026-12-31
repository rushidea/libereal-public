import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session';
import { writeAuditLog } from '@/lib/audit';
import { purgeExpiredKycImages, readDecryptedKycImage } from '@/lib/kyc-storage';

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Context) {
  const admin = await requireAdmin('customers.read');
  if (admin instanceof NextResponse) return admin;

  await purgeExpiredKycImages(prisma);
  const { id: userId } = await params;

  const submission = await prisma.kycSubmission.findFirst({
    where: { userId, imageRelativePath: { not: null } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, imageRelativePath: true, imageMimeType: true },
  });

  if (!submission?.imageRelativePath) {
    return NextResponse.json({ error: '暂无可查看的证件原图（未提交或已按期销毁）' }, { status: 404 });
  }

  const decrypted = await readDecryptedKycImage(submission.imageRelativePath);
  if (!decrypted) {
    return NextResponse.json({ error: '证件图片文件已销毁或不存在' }, { status: 404 });
  }

  await writeAuditLog({
    actorId: admin.id ?? null,
    actorEmail: admin.email ?? null,
    action: 'kyc.image.viewed',
    resource: 'users.kyc',
    targetType: 'User',
    targetId: userId,
    metadata: { submissionId: submission.id },
  });

  return new NextResponse(new Uint8Array(decrypted), {
    status: 200,
    headers: {
      'Content-Type': submission.imageMimeType || 'image/webp',
      'Cache-Control': 'no-store, private, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
