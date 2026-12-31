import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { maskDisplayName } from '@/lib/kyc';
import { hashKycCaptureToken } from '@/lib/kyc-storage';

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token')?.trim() ?? '';
  if (!token || token.length < 16) {
    return NextResponse.json({ error: '扫码链接无效，请在电脑端重新生成二维码' }, { status: 400 });
  }

  const tokenHash = hashKycCaptureToken(token);
  const captureSession = await prisma.kycCaptureSession.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      docType: true,
      triggerContext: true,
      status: true,
      expiresAt: true,
      user: {
        select: { name: true, email: true, institutionName: true, institution: true },
      },
    },
  });

  if (!captureSession) {
    return NextResponse.json({ error: '扫码链接无效或已失效' }, { status: 404 });
  }
  if (captureSession.status === 'uploaded') {
    return NextResponse.json({ error: '该扫码链接已完成拍摄上传，无需重复提交', code: 'ALREADY_UPLOADED' }, { status: 409 });
  }
  if (captureSession.status !== 'waiting' || captureSession.expiresAt <= new Date()) {
    if (captureSession.status === 'waiting') {
      await prisma.kycCaptureSession.update({
        where: { id: captureSession.id },
        data: { status: 'expired' },
      });
    }
    return NextResponse.json({ error: '二维码已过期，请在电脑端刷新二维码后重试', code: 'EXPIRED' }, { status: 410 });
  }

  return NextResponse.json({
    ok: true,
    docType: captureSession.docType,
    triggerContext: captureSession.triggerContext ?? 'account_settings',
    userDisplayName: maskDisplayName(captureSession.user.name, captureSession.user.email),
    institutionSummary: captureSession.user.institutionName || captureSession.user.institution || '待完善单位',
    expiresAt: captureSession.expiresAt.toISOString(),
  });
}
