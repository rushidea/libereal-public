import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  countUserValidOrdersForKyc,
  getKycDocTypeLabel,
  getKycImageRetentionDays,
  isCreditOrderKycDueByCount,
  KYC_CONSENT_VERSION,
  resolveEffectiveKycStatus,
} from '@/lib/kyc';

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      identity: true,
      kycStatus: true,
      kycDocType: true,
      kycVerifiedAt: true,
      kycRejectReason: true,
      kycSubmissions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          docType: true,
          status: true,
          captureSource: true,
          createdAt: true,
          reviewedAt: true,
          reviewNote: true,
          imageDeletedAt: true,
          imageDeleteAfterAt: true,
        },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 });
  }

  const latest = user.kycSubmissions[0] ?? null;
  const effective = resolveEffectiveKycStatus({
    kycStatus: user.kycStatus,
    kycVerifiedAt: user.kycVerifiedAt,
    kycDocType: user.kycDocType,
    userIdentity: user.identity,
  });
  const priorValidOrderCount = effective.status === 'approved'
    ? 0
    : await countUserValidOrdersForKyc(prisma, userId, user.email);
  const creditOrderRequiresKyc = effective.status !== 'approved' && isCreditOrderKycDueByCount(priorValidOrderCount);
  return NextResponse.json({
    kycStatus: effective.status,
    kycExpired: effective.expired,
    creditOrderRequiresKyc,
    kycDocType: user.kycDocType ?? null,
    kycDocTypeLabel: user.kycDocType ? getKycDocTypeLabel(user.kycDocType) : null,
    kycVerifiedAt: user.kycVerifiedAt?.toISOString() ?? null,
    kycRejectReason: user.kycRejectReason ?? null,
    retentionDays: getKycImageRetentionDays(),
    consentVersion: KYC_CONSENT_VERSION,
    latestSubmission: latest
      ? {
          id: latest.id,
          docType: latest.docType,
          docTypeLabel: getKycDocTypeLabel(latest.docType),
          status: latest.status,
          captureSource: latest.captureSource,
          createdAt: latest.createdAt.toISOString(),
          reviewedAt: latest.reviewedAt?.toISOString() ?? null,
          reviewNote: latest.reviewNote ?? null,
          imageDeletedAt: latest.imageDeletedAt?.toISOString() ?? null,
          imageDeleteAfterAt: latest.imageDeleteAfterAt?.toISOString() ?? null,
        }
      : null,
  });
}
