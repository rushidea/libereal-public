import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generateId } from '@/lib/id';
import { rateLimitAsync } from '@/lib/rateLimit';
import { reportError } from '@/lib/errorReporting';
import {
  getKycDocTypeLabel,
  isValidKycDocType,
  KYC_CONSENT_VERSION,
  KYC_PENDING_FALLBACK_RETENTION_DAYS,
} from '@/lib/kyc';
import { hashKycCaptureToken, processAndStoreKycImage } from '@/lib/kyc-storage';

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip') ?? 'unknown';
  const ipLimit = await rateLimitAsync(`kyc-mobile-upload:${ip}`);
  if (!ipLimit.allowed) {
    return NextResponse.json({ error: '提交过于频繁，请稍后再试' }, { status: 429 });
  }

  try {
    const formData = await req.formData();
    const token = typeof formData.get('token') === 'string' ? String(formData.get('token')).trim() : '';
    const docType = formData.get('docType');
    const consentAccepted = formData.get('consentAccepted');
    const photo = formData.get('photo');

    if (!token || token.length < 16) {
      return NextResponse.json({ error: '扫码凭证无效' }, { status: 400 });
    }
    if (consentAccepted !== 'true') {
      return NextResponse.json({ error: '请先单独勾选并同意证件实拍核验授权' }, { status: 400 });
    }
    if (!isValidKycDocType(docType)) {
      return NextResponse.json({ error: '请选择有效的证件类型' }, { status: 400 });
    }
    if (!(photo instanceof File)) {
      return NextResponse.json({ error: '请使用手机相机现场拍摄证件正面照片' }, { status: 400 });
    }

    const tokenHash = hashKycCaptureToken(token);
    const captureSession = await prisma.kycCaptureSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        status: true,
        expiresAt: true,
        triggerContext: true,
        user: {
          select: { id: true, name: true, email: true, institutionName: true, institution: true },
        },
      },
    });

    if (!captureSession) {
      return NextResponse.json({ error: '扫码凭证无效或已失效' }, { status: 404 });
    }
    if (captureSession.status !== 'waiting' || captureSession.expiresAt <= new Date()) {
      return NextResponse.json({ error: '二维码已过期或已使用，请在电脑端重新生成' }, { status: 410 });
    }

    const submissionId = generateId('kyc');
    const buffer = Buffer.from(await photo.arrayBuffer());
    const stored = await processAndStoreKycImage(buffer, submissionId);
    const now = new Date();
    const fallbackDeleteAt = new Date(now.getTime() + KYC_PENDING_FALLBACK_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.kycCaptureSession.updateMany({
        where: { id: captureSession.id, status: 'waiting' },
        data: { status: 'uploaded', submissionId, docType },
      });
      if (claimed.count !== 1) {
        throw new Error('CAPTURE_SESSION_ALREADY_USED');
      }

      await tx.kycSubmission.create({
        data: {
          id: submissionId,
          userId: captureSession.userId,
          docType,
          status: 'pending',
          captureSource: 'mobile_handoff',
          consentAcceptedAt: now,
          consentVersion: KYC_CONSENT_VERSION,
          imageRelativePath: stored.imageRelativePath,
          imageMimeType: stored.imageMimeType,
          imageSha256: stored.imageSha256,
          imageDeleteAfterAt: fallbackDeleteAt,
          triggerContext: captureSession.triggerContext ?? 'account_settings',
        },
      });
      await tx.user.update({
        where: { id: captureSession.userId },
        data: {
          kycStatus: 'pending',
          kycDocType: docType,
          kycRejectReason: null,
        },
      });
      await tx.notification.create({
        data: {
          email: 'admin',
          role: 'admin',
          type: 'kyc_submitted',
          title: '新科研证件实拍待审核',
          content: `${captureSession.user.name || captureSession.user.email}（${captureSession.user.institutionName || captureSession.user.institution || '未填单位'}）已通过手机实拍上传「${getKycDocTypeLabel(docType)}」，请及时审核。`,
          linkUrl: `/admin/users?userId=${encodeURIComponent(captureSession.userId)}`,
          metadata: JSON.stringify({ userId: captureSession.userId, submissionId }),
        },
      });
    });

    return NextResponse.json({ ok: true, submissionId, kycStatus: 'pending' }, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'CAPTURE_SESSION_ALREADY_USED') {
        return NextResponse.json({ error: '该二维码已被使用，无需重复提交' }, { status: 409 });
      }
      if (error.message === 'KYC_IMAGE_SIZE_INVALID') {
        return NextResponse.json({ error: '图片大小须在 8 MB 以内' }, { status: 400 });
      }
      if (error.message === 'KYC_IMAGE_FORMAT_INVALID') {
        return NextResponse.json({ error: '仅支持实时拍摄生成的 JPEG / PNG / WebP 图片' }, { status: 400 });
      }
      if (error.message === 'KYC_IMAGE_RESOLUTION_LOW') {
        return NextResponse.json({ error: '照片分辨率过低，请靠近并保持光线充足后重新拍摄' }, { status: 400 });
      }
    }
    reportError(error, { tags: { route: 'kyc.mobile-upload' } });
    return NextResponse.json({ error: '上传处理失败，请重试' }, { status: 500 });
  }
}
