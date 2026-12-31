import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { normalizeKycStatus } from '@/lib/kyc';

type Context = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Context) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const { id } = await params;
  const captureSession = await prisma.kycCaptureSession.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      status: true,
      submissionId: true,
      expiresAt: true,
      user: { select: { kycStatus: true } },
    },
  });

  if (!captureSession || captureSession.userId !== userId) {
    return NextResponse.json({ error: '扫码会话不存在' }, { status: 404 });
  }

  let status = captureSession.status;
  if (status === 'waiting' && captureSession.expiresAt <= new Date()) {
    await prisma.kycCaptureSession.update({
      where: { id: captureSession.id },
      data: { status: 'expired' },
    });
    status = 'expired';
  }

  return NextResponse.json({
    id: captureSession.id,
    status,
    submissionId: captureSession.submissionId,
    kycStatus: normalizeKycStatus(captureSession.user.kycStatus),
    expiresAt: captureSession.expiresAt.toISOString(),
  });
}
