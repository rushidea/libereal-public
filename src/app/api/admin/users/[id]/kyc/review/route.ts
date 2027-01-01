import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { writeAuditLog } from '@/lib/audit';
import { checkPermission, mutationToken, verifyMutation } from '@/lib/admin-user-mutations';
import { getKycImageRetentionDays } from '@/lib/kyc';
import { deleteKycImageFile, purgeExpiredKycImages } from '@/lib/kyc-storage';
import { settleInvitationRewardIfEligible } from '@/lib/invitation-service';

type Context = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Context) {
  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    note?: unknown;
    deleteImageNow?: unknown;
    approveAccount?: unknown;
    stepUpToken?: unknown;
  } | null;

  const token = mutationToken(req, body ?? {});
  const admin = await checkPermission('customers.write', token);
  if (admin instanceof NextResponse) return admin;

  const action = body?.action;
  if (action !== 'approve' && action !== 'reject' && action !== 'purge_image') {
    return NextResponse.json({ error: '不支持的审核操作' }, { status: 400 });
  }

  const denied = await verifyMutation(admin, token, false);
  if (denied) return denied;

  const { id: userId } = await params;
  const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 300) : '';
  const deleteImageNow = Boolean(body?.deleteImageNow) || action === 'purge_image';
  const approveAccount = action === 'approve' && Boolean(body?.approveAccount);

  await purgeExpiredKycImages(prisma);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      approvalStatus: true,
      isNewUser: true,
      registrationStage: true,
      kycStatus: true,
      kycSubmissions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, status: true, imageRelativePath: true },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 });
  }

  const latest = user.kycSubmissions[0] ?? null;
  if (!latest) {
    return NextResponse.json({ error: '该用户尚未提交身份认证记录' }, { status: 404 });
  }

  const now = new Date();
  const actorEmail = admin.email ?? 'admin';
  const retentionDays = getKycImageRetentionDays();
  const deleteAfterAt = new Date(now.getTime() + retentionDays * 24 * 60 * 60 * 1000);

  if (action === 'purge_image') {
    if (latest.imageRelativePath) {
      await deleteKycImageFile(latest.imageRelativePath);
    }
    await prisma.kycSubmission.update({
      where: { id: latest.id },
      data: {
        imageRelativePath: null,
        imageDeletedAt: now,
      },
    });
    await writeAuditLog({
      actorId: admin.id ?? null,
      actorEmail,
      action: 'kyc.image.purged',
      resource: 'users.kyc',
      targetType: 'User',
      targetId: user.id,
      metadata: { submissionId: latest.id },
    });
    return NextResponse.json({ ok: true, imageDeletedAt: now.toISOString() });
  }

  const nextStatus = action === 'approve' ? 'approved' : 'rejected';
  if (deleteImageNow && latest.imageRelativePath) {
    await deleteKycImageFile(latest.imageRelativePath);
  }

  const shouldApproveAccount = Boolean(
    approveAccount
    && user.role !== 'admin'
    && user.approvalStatus === 'pending'
    && user.registrationStage === 'formal',
  );
  let accountApproved = false;
  let invitationReward: { rewarded: boolean; rewardPoints?: number } = { rewarded: false };

  await prisma.$transaction(async (tx) => {
    await tx.kycSubmission.update({
      where: { id: latest.id },
      data: {
        status: nextStatus,
        reviewedAt: now,
        reviewedBy: actorEmail,
        reviewNote: note || null,
        ...(deleteImageNow
          ? { imageRelativePath: null, imageDeletedAt: now, imageDeleteAfterAt: now }
          : { imageDeleteAfterAt: deleteAfterAt }),
      },
    });

    await tx.user.update({
      where: { id: user.id },
      data: {
        kycStatus: nextStatus,
        kycVerifiedAt: nextStatus === 'approved' ? now : null,
        kycReviewedBy: actorEmail,
        kycRejectReason: nextStatus === 'rejected' ? (note || '证件信息模糊或与资料不符，请重新拍摄清晰正面照片') : null,
        ...(shouldApproveAccount ? { approvalStatus: 'approved', isNewUser: false } : {}),
      },
    });
    accountApproved = shouldApproveAccount;

    await tx.notification.create({
      data: {
        userId: user.id,
        email: user.email,
        role: 'customer',
        type: 'kyc_reviewed',
        title: nextStatus === 'approved'
          ? (shouldApproveAccount ? '账号审核与身份认证已通过' : '身份认证已通过')
          : '身份认证未通过',
        content: nextStatus === 'approved'
          ? `您的${shouldApproveAccount ? '正式账号及' : ''}身份认证已通过，现在可正常下单与使用先货后款或授信方式；证件原图将在 ${retentionDays} 日内自动删除。`
          : `您的身份认证未通过：${note || '证件信息模糊或与资料不符，请重新拍摄清晰正面照片'}。`,
        linkUrl: shouldApproveAccount ? '/account' : '/account/settings',
        metadata: JSON.stringify({ submissionId: latest.id, status: nextStatus, accountApproved: shouldApproveAccount }),
      },
    });

    await writeAuditLog(
      {
        actorId: admin.id ?? null,
        actorEmail,
        action: `kyc.${nextStatus}`,
        resource: 'users.kyc',
        targetType: 'User',
        targetId: user.id,
        before: { kycStatus: user.kycStatus, ...(shouldApproveAccount ? { approvalStatus: user.approvalStatus } : {}) },
        after: { kycStatus: nextStatus, deleteImageNow, ...(shouldApproveAccount ? { approvalStatus: 'approved' } : {}) },
        reason: note || null,
        metadata: { submissionId: latest.id, accountApproved: shouldApproveAccount },
      },
      tx,
    );

    if (shouldApproveAccount) {
      await writeAuditLog(
        {
          actorId: admin.id ?? null,
          actorEmail,
          action: 'customer.approved',
          resource: 'customers',
          targetType: 'User',
          targetId: user.id,
          before: { approvalStatus: user.approvalStatus, isNewUser: user.isNewUser },
          after: { approvalStatus: 'approved', isNewUser: false },
          reason: note || '核验身份认证照片后一并批准账号',
        },
        tx,
      );
    }

    if (nextStatus === 'approved') {
      invitationReward = await settleInvitationRewardIfEligible(tx, user.id, now, {
        id: admin.id ?? null,
        email: actorEmail,
      });
    }
  });

  return NextResponse.json({
    ok: true,
    kycStatus: nextStatus,
    accountApproved,
    invitationRewarded: invitationReward.rewarded,
    rewardPoints: invitationReward.rewardPoints ?? null,
    imageDeleteAfterAt: (deleteImageNow ? now : deleteAfterAt).toISOString(),
  });
}
