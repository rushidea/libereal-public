import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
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
import { processAndStoreKycImage } from '@/lib/kyc-storage';

function mapStorageError(error: unknown): { status: number; message: string } {
  const code = error instanceof Error ? error.message : '';
  if (code === 'KYC_IMAGE_SIZE_INVALID') return { status: 400, message: '图片大小须在 8 MB 以内' };
  if (code === 'KYC_IMAGE_FORMAT_INVALID') return { status: 400, message: '仅支持实时拍摄生成的 JPEG / PNG / WebP 图片' };
  if (code === 'KYC_IMAGE_RESOLUTION_LOW') return { status: 400, message: '照片分辨率过低，请靠近并保持光线充足后重新拍摄' };
  return { status: 500, message: '证件照片处理失败，请重试' };
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip') ?? 'unknown';
  const [userLimit, ipLimit] = await Promise.all([
    rateLimitAsync(`kyc-submit:${userId}`),
    rateLimitAsync(`kyc-submit:${ip}`),
  ]);
  if (!userLimit.allowed || !ipLimit.allowed) {
    return NextResponse.json({ error: '提交过于频繁，请稍后再试' }, { status: 429 });
  }

  try {
    const formData = await req.formData();
    const docType = formData.get('docType');
    const consentAccepted = formData.get('consentAccepted');
    const triggerContextRaw = formData.get('triggerContext');
    const photo = formData.get('photo');

    if (consentAccepted !== 'true') {
      return NextResponse.json({ error: '请先单独勾选并同意证件实拍核验授权' }, { status: 400 });
    }
    if (!isValidKycDocType(docType)) {
      return NextResponse.json({ error: '请选择有效的证件类型' }, { status: 400 });
    }
    if (!(photo instanceof File)) {
      return NextResponse.json({ error: '请使用相机现场拍摄证件正面照片' }, { status: 400 });
    }

    const triggerContext = typeof triggerContextRaw === 'string'
      && ['register_complete', 'checkout_credit', 'account_settings'].includes(triggerContextRaw)
      ? triggerContextRaw
      : 'account_settings';

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, institutionName: true, institution: true },
    });
    if (!user) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }

    const submissionId = generateId('kyc');
    const buffer = Buffer.from(await photo.arrayBuffer());
    const stored = await processAndStoreKycImage(buffer, submissionId);
    const now = new Date();
    const fallbackDeleteAt = new Date(now.getTime() + KYC_PENDING_FALLBACK_RETENTION_DAYS * 24 * 60 * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.kycSubmission.create({
        data: {
          id: submissionId,
          userId: user.id,
          docType,
          status: 'pending',
          captureSource: 'live_camera',
          consentAcceptedAt: now,
          consentVersion: KYC_CONSENT_VERSION,
          imageRelativePath: stored.imageRelativePath,
          imageMimeType: stored.imageMimeType,
          imageSha256: stored.imageSha256,
          imageDeleteAfterAt: fallbackDeleteAt,
          triggerContext,
        },
      });
      await tx.user.update({
        where: { id: user.id },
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
          content: `${user.name || user.email}（${user.institutionName || user.institution || '未填单位'}）已实拍上传「${getKycDocTypeLabel(docType)}」，请及时审核。`,
          linkUrl: `/admin/users?userId=${encodeURIComponent(user.id)}`,
          metadata: JSON.stringify({ userId: user.id, submissionId }),
        },
      });
    });

    return NextResponse.json(
      { ok: true, submissionId, kycStatus: 'pending', docType },
      { status: 201 },
    );
  } catch (error) {
    const mapped = mapStorageError(error);
    if (mapped.status === 500) {
      reportError(error, { tags: { route: 'kyc.submit' } });
    }
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
