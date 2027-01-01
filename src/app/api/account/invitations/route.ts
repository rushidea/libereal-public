import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { rateLimitAsync } from '@/lib/rateLimit';
import { reportError } from '@/lib/errorReporting';
import { normalizeChinaMobilePhone } from '@/lib/sms-verification';
import { CUSTOMER_IDENTITY_OPTIONS } from '@/lib/identity-options';
import {
  canUserCreateInvitation,
  generateInvitationToken,
  INVITATION_EXPIRY_DAYS,
  INVITATION_REWARD_GREEN_POINTS,
  MAX_PENDING_INVITATIONS_PER_USER,
  resolveEffectiveInvitationStatus,
} from '@/lib/invitation-service';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        email: true,
        registrationStage: true,
        approvalStatus: true,
        deactivatedAt: true,
        isFrozen: true,
        isBlacklisted: true,
        institutionType: true,
        institutionName: true,
        institutionUnit: true,
        department: true,
        institutionFacility: true,
        piLab: true,
      },
    });

    if (!user) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }

    const eligible = canUserCreateInvitation(user);
    if (!eligible) {
      return NextResponse.json({
        eligible: false,
        reason: user.isFrozen || user.isBlacklisted
          ? '当前账户状态受限，暂不可创建邀请链接。'
          : '账户审核通过并激活为正式账户后，即可生成专属邀请链接。',
        rewardPoints: INVITATION_REWARD_GREEN_POINTS,
        stats: {
          total: 0,
          pending: 0,
          registered: 0,
          rewarded: 0,
          totalEarnedGreenPoints: 0,
        },
        inviterProfile: null,
        invitations: [],
      });
    }

    const now = new Date();
    const rows = await prisma.userInvitation.findMany({
      where: { inviterId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        token: true,
        inviteeName: true,
        inviteeEmail: true,
        inviteePhone: true,
        inviteeIdentity: true,
        institutionType: true,
        institutionName: true,
        institutionUnit: true,
        department: true,
        institutionFacility: true,
        piLab: true,
        note: true,
        status: true,
        rewardPoints: true,
        acceptedAt: true,
        rewardedAt: true,
        revokedAt: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    let pending = 0;
    let registered = 0;
    let rewarded = 0;
    let totalEarnedGreenPoints = 0;

    const invitations = rows.map((row) => {
      const effectiveStatus = resolveEffectiveInvitationStatus(row.status, row.expiresAt, now);
      if (effectiveStatus === 'pending') pending += 1;
      if (effectiveStatus === 'registered') registered += 1;
      if (effectiveStatus === 'rewarded') {
        rewarded += 1;
        totalEarnedGreenPoints += row.rewardPoints;
      }
      return {
        id: row.id,
        token: effectiveStatus === 'pending' ? row.token : null,
        inviteeName: row.inviteeName,
        inviteeEmail: row.inviteeEmail,
        inviteePhone: row.inviteePhone,
        inviteeIdentity: row.inviteeIdentity,
        institutionType: row.institutionType,
        institutionName: row.institutionName,
        institutionUnit: row.institutionUnit,
        department: row.department,
        institutionFacility: row.institutionFacility,
        piLab: row.piLab,
        note: row.note,
        status: effectiveStatus,
        rewardPoints: row.rewardPoints,
        acceptedAt: row.acceptedAt?.toISOString() ?? null,
        rewardedAt: row.rewardedAt?.toISOString() ?? null,
        revokedAt: row.revokedAt?.toISOString() ?? null,
        expiresAt: row.expiresAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      };
    });

    return NextResponse.json({
      eligible: true,
      rewardPoints: INVITATION_REWARD_GREEN_POINTS,
      stats: {
        total: invitations.length,
        pending,
        registered,
        rewarded,
        totalEarnedGreenPoints,
      },
      inviterProfile: {
        institutionType: user.institutionType ?? '',
        institutionName: user.institutionName ?? '',
        institutionUnit: user.institutionUnit ?? '',
        department: user.department ?? '',
        institutionFacility: user.institutionFacility ?? '',
        piLab: user.piLab ?? '',
      },
      invitations,
    });
  } catch (err) {
    reportError(err, { tags: { route: 'account.invitations.get' } });
    return NextResponse.json({ error: '服务器错误，请重试' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: '请先登录' }, { status: 401 });
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        role: true,
        registrationStage: true,
        approvalStatus: true,
        deactivatedAt: true,
        isFrozen: true,
        isBlacklisted: true,
      },
    });
    if (!user) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }
    if (!canUserCreateInvitation(user)) {
      return NextResponse.json({ error: '当前账户暂不可生成邀请链接，请先完成账户审核' }, { status: 403 });
    }

    const limit = await rateLimitAsync(`invite-create:${user.id}`);
    if (!limit.allowed) {
      return NextResponse.json({ error: '生成邀请过于频繁，请稍后再试' }, { status: 429 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ error: '请求参数无效' }, { status: 400 });
    }

    const inviteeName = text(body.inviteeName, 60);
    if (!inviteeName) {
      return NextResponse.json({ error: '请填写被邀请人姓名' }, { status: 400 });
    }

    const rawEmail = text(body.inviteeEmail, 254).toLowerCase();
    let inviteeEmail: string | null = null;
    if (rawEmail) {
      if (!EMAIL_PATTERN.test(rawEmail)) {
        return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400 });
      }
      if (rawEmail === user.email.toLowerCase()) {
        return NextResponse.json({ error: '不能邀请自己的邮箱' }, { status: 400 });
      }
      const existing = await prisma.user.findFirst({
        where: { email: rawEmail },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json({ error: '该邮箱已注册账户，无需重复邀请' }, { status: 409 });
      }
      inviteeEmail = rawEmail;
    }

    const rawPhone = text(body.inviteePhone, 30);
    let inviteePhone: string | null = null;
    if (rawPhone) {
      const normalized = normalizeChinaMobilePhone(rawPhone);
      if (!normalized) {
        return NextResponse.json({ error: '请输入有效的中国大陆手机号' }, { status: 400 });
      }
      inviteePhone = normalized;
    }

    const rawIdentity = text(body.inviteeIdentity, 40);
    let inviteeIdentity: string | null = null;
    if (rawIdentity) {
      if (!(CUSTOMER_IDENTITY_OPTIONS as readonly string[]).includes(rawIdentity)) {
        return NextResponse.json({ error: '请选择有效的身份类型' }, { status: 400 });
      }
      inviteeIdentity = rawIdentity;
    }

    const now = new Date();
    const activePendingCount = await prisma.userInvitation.count({
      where: {
        inviterId: user.id,
        status: 'pending',
        expiresAt: { gt: now },
      },
    });
    if (activePendingCount >= MAX_PENDING_INVITATIONS_PER_USER) {
      return NextResponse.json(
        { error: `待注册邀请已达上限（${MAX_PENDING_INVITATIONS_PER_USER} 个），请撤销部分未使用链接后再生成` },
        { status: 429 },
      );
    }

    const token = generateInvitationToken();
    const expiresAt = new Date(now.getTime() + INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

    const created = await prisma.userInvitation.create({
      data: {
        inviterId: user.id,
        token,
        inviteeName,
        inviteeEmail,
        inviteePhone,
        inviteeIdentity,
        institutionType: text(body.institutionType, 40) || null,
        institutionName: text(body.institutionName, 120) || null,
        institutionUnit: text(body.institutionUnit, 120) || null,
        department: text(body.department, 120) || null,
        institutionFacility: text(body.institutionFacility, 120) || null,
        piLab: text(body.piLab, 120) || null,
        note: text(body.note, 200) || null,
        status: 'pending',
        rewardPoints: INVITATION_REWARD_GREEN_POINTS,
        expiresAt,
      },
      select: {
        id: true,
        token: true,
        inviteeName: true,
        inviteeEmail: true,
        inviteePhone: true,
        inviteeIdentity: true,
        institutionType: true,
        institutionName: true,
        institutionUnit: true,
        department: true,
        institutionFacility: true,
        piLab: true,
        note: true,
        status: true,
        rewardPoints: true,
        expiresAt: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        invitation: {
          ...created,
          acceptedAt: null,
          rewardedAt: null,
          revokedAt: null,
          expiresAt: created.expiresAt.toISOString(),
          createdAt: created.createdAt.toISOString(),
        },
        invitePath: `/register?invite=${encodeURIComponent(created.token)}`,
      },
      { status: 201 },
    );
  } catch (err) {
    reportError(err, { tags: { route: 'account.invitations.post' } });
    return NextResponse.json({ error: '服务器错误，请重试' }, { status: 500 });
  }
}
