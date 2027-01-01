import crypto from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { writeAuditLog } from '@/lib/audit';
import { defaultRebateExpiryAt } from '@/lib/points-dual-wallet-service';

export const INVITATION_REWARD_GREEN_POINTS = 2000;
export const INVITATION_EXPIRY_DAYS = 30;
export const MAX_PENDING_INVITATIONS_PER_USER = 20;

export type InvitationStatus = 'pending' | 'registered' | 'rewarded' | 'revoked' | 'expired';

export function generateInvitationToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function canUserCreateInvitation(user: {
  role?: string | null;
  registrationStage?: string | null;
  approvalStatus?: string | null;
  deactivatedAt?: Date | string | null;
  isFrozen?: boolean | null;
  isBlacklisted?: boolean | null;
} | null | undefined): boolean {
  if (!user) return false;
  if (user.deactivatedAt || user.isFrozen || user.isBlacklisted) return false;
  if (user.role === 'admin') return true;
  return user.registrationStage === 'formal' && user.approvalStatus === 'approved';
}

export async function isUserExemptFromRegistrationKyc(
  db: Pick<PrismaClient, 'userInvitation'>,
  userId: string,
): Promise<boolean> {
  const invited = await db.userInvitation.findFirst({
    where: {
      acceptedByUserId: userId,
      status: { in: ['registered', 'rewarded'] },
    },
    select: { id: true },
  });
  return Boolean(invited);
}

export function resolveEffectiveInvitationStatus(
  status: string,
  expiresAt: Date,
  now = new Date(),
): InvitationStatus {
  if (status === 'pending' && expiresAt.getTime() <= now.getTime()) {
    return 'expired';
  }
  if (status === 'registered' || status === 'rewarded' || status === 'revoked' || status === 'expired') {
    return status;
  }
  return 'pending';
}

export async function settleInvitationRewardIfEligible(
  tx: Prisma.TransactionClient,
  inviteeUserId: string,
  now: Date,
  actor: { id: string | null; email: string },
): Promise<{ rewarded: boolean; invitationId?: string; rewardPoints?: number }> {
  const invitee = await tx.user.findUnique({
    where: { id: inviteeUserId },
    select: {
      id: true,
      name: true,
      email: true,
      registrationStage: true,
      approvalStatus: true,
      kycStatus: true,
      deactivatedAt: true,
    },
  });

  if (
    !invitee
    || invitee.deactivatedAt
    || invitee.registrationStage !== 'formal'
    || invitee.approvalStatus !== 'approved'
    || invitee.kycStatus !== 'approved'
  ) {
    return { rewarded: false };
  }

  // Atomic idempotent claim: only one concurrent/repeated call can transition registered -> rewarded.
  const claimed = await tx.userInvitation.updateMany({
    where: {
      acceptedByUserId: inviteeUserId,
      status: 'registered',
      rewardedAt: null,
    },
    data: {
      status: 'rewarded',
      rewardedAt: now,
    },
  });
  if (claimed.count !== 1) {
    return { rewarded: false };
  }

  const invitation = await tx.userInvitation.findUnique({
    where: { acceptedByUserId: inviteeUserId },
    select: {
      id: true,
      rewardPoints: true,
      inviterId: true,
      inviter: {
        select: {
          id: true,
          name: true,
          email: true,
          deactivatedAt: true,
        },
      },
    },
  });

  if (!invitation || !invitation.inviter || invitation.inviter.id === invitee.id) {
    // Undo claim if inviter is missing or self-referral slips through.
    await tx.userInvitation.updateMany({
      where: { id: invitation?.id ?? '', status: 'rewarded' },
      data: { status: 'revoked', revokedAt: now, rewardedAt: null },
    });
    return { rewarded: false };
  }

  const rewardPoints = Number.isInteger(invitation.rewardPoints) && invitation.rewardPoints > 0
    ? invitation.rewardPoints
    : INVITATION_REWARD_GREEN_POINTS;
  const expiresAt = defaultRebateExpiryAt(now);
  const inviteeLabel = invitee.name?.trim() || invitee.email;
  const rewardLabel = rewardPoints.toLocaleString('zh-CN');

  // 1) Credit invitee green points.
  await tx.user.update({
    where: { id: invitee.id },
    data: { rebatePoints: { increment: rewardPoints } },
  });
  await tx.pointsLog.create({
    data: {
      userId: invitee.id,
      delta: rewardPoints,
      type: 'invitation_reward',
      walletType: 'rebate_points',
      expiresAt,
      relatedId: invitation.id,
      reason: '受邀完成注册与身份认证奖励',
      adminEmail: actor.email,
    },
  });
  await tx.notification.create({
    data: {
      userId: invitee.id,
      email: invitee.email,
      role: 'customer',
      type: 'points_reward',
      title: `获得 ${rewardLabel} 绿色积分奖励`,
      content: `您已完成注册与身份认证，${rewardLabel} 绿色积分已发放至您的账户。`,
      linkUrl: '/account/points',
      metadata: JSON.stringify({ invitationId: invitation.id, rewardPoints }),
    },
  });

  // 2) Credit inviter green points (only if active).
  const inviterActive = !invitation.inviter.deactivatedAt;
  if (inviterActive) {
    await tx.user.update({
      where: { id: invitation.inviter.id },
      data: { rebatePoints: { increment: rewardPoints } },
    });
    await tx.pointsLog.create({
      data: {
        userId: invitation.inviter.id,
        delta: rewardPoints,
        type: 'invitation_reward',
        walletType: 'rebate_points',
        expiresAt,
        relatedId: invitation.id,
        reason: `邀请好友（${inviteeLabel}）完成注册与身份认证奖励`,
        adminEmail: actor.email,
      },
    });
    await tx.notification.create({
      data: {
        userId: invitation.inviter.id,
        email: invitation.inviter.email,
        role: 'customer',
        type: 'points_reward',
        title: `获得 ${rewardLabel} 绿色积分奖励`,
        content: `您邀请的 ${inviteeLabel} 已完成注册与身份认证，${rewardLabel} 绿色积分已发放至您的账户。`,
        linkUrl: '/account/points',
        metadata: JSON.stringify({ invitationId: invitation.id, rewardPoints }),
      },
    });
  }

  await writeAuditLog(
    {
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'invitation.rewarded',
      resource: 'invitations',
      targetType: 'UserInvitation',
      targetId: invitation.id,
      metadata: {
        inviterId: invitation.inviter.id,
        inviteeId: invitee.id,
        rewardPoints,
        inviterCredited: inviterActive,
      },
    },
    tx,
  );

  return { rewarded: true, invitationId: invitation.id, rewardPoints };
}
