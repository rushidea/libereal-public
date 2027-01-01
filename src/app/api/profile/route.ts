import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import type { Prisma } from '@prisma/client';
import { isPlaceholderOAuthEmail, userHasPassword } from '@/lib/auth-helpers';
import { normalizeChinaMobilePhone, verifySmsCode } from '@/lib/sms-verification';
import { assertFormalRegistration, REGISTRATION_STAGES } from '@/lib/registration-stage';
import { maskDisplayName } from '@/lib/kyc';

const PHONE_CHANGE_INTERVAL_MS = 365 * 24 * 60 * 60 * 1000;

function presentedSessionCookie(req: NextRequest): boolean {
  return req.cookies.getAll().some((cookie) =>
    cookie.name === 'authjs.session-token'
    || cookie.name === '__Secure-authjs.session-token'
    || cookie.name.startsWith('authjs.session-token.')
    || cookie.name.startsWith('__Secure-authjs.session-token.')
  );
}

export async function GET(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;
  const email = session?.user?.email;

  if (!userId || !email) {
    // Anonymous reads stay empty. A presented session cookie that auth()
    // rejected (revoked, expired, or unknown) must not look like a soft miss.
    if (presentedSessionCookie(req)) {
      return NextResponse.json({ error: '未登录' }, { status: 401 });
    }
    return NextResponse.json({ profile: null });
  }

  try {
    const row = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true, email: true, phone: true, phoneVerifiedAt: true, phoneLastChangedAt: true, institution: true, department: true,
        institutionType: true, institutionName: true, institutionUnit: true, institutionFacility: true,
        identity: true, advisorName: true, advisorPhone: true, avatar: true,
        school: true, college: true, major: true, building: true, piLab: true, affiliatedLab: true,
        password: true,
        emailVerified: true,
        registrationStage: true,
        profileCompletedAt: true,
        approvalStatus: true,
        kycStatus: true,
        kycDocType: true,
        role: true,
        wechatNickname: true, displayAvatarUrl: true,
        acceptedInvitation: {
          select: {
            id: true,
            status: true,
            rewardPoints: true,
            inviteePhone: true,
            institutionType: true,
            institutionName: true,
            institutionUnit: true,
            department: true,
            institutionFacility: true,
            piLab: true,
            inviter: { select: { name: true, email: true } },
          },
        },
        accounts: {
          select: { provider: true },
        },
      },
    });

    if (!row) {
      return NextResponse.json({ profile: null });
    }

    const linkedProviders = row.accounts.map((account) => account.provider);
    const googleLinked = linkedProviders.includes('google');
    const wechatLinked = linkedProviders.includes('wechat');
    const hasPassword = userHasPassword(row.password);
    const placeholderEmail = isPlaceholderOAuthEmail(row.email);

    return NextResponse.json({
      profile: {
        name: row.name ?? '',
        email: row.email ?? email,
        phone: row.phone ?? '',
        phoneVerified: Boolean(row.phoneVerifiedAt),
        phoneVerifiedAt: row.phoneVerifiedAt?.toISOString() ?? null,
        phoneLastChangedAt: row.phoneLastChangedAt?.toISOString() ?? null,
        institution: row.institution ?? '',
        department: row.department ?? '',
        institutionType: row.institutionType ?? '',
        institutionName: row.institutionName ?? '',
        institutionUnit: row.institutionUnit ?? '',
        institutionFacility: row.institutionFacility ?? '',
        identity: row.identity ?? '',
        advisorName: row.advisorName ?? '',
        advisorPhone: row.advisorPhone ?? '',
        avatar: row.avatar ?? '',
        school: row.school ?? '',
        college: row.college ?? '',
        major: row.major ?? '',
        building: row.building ?? '',
        piLab: row.piLab ?? '',
        affiliatedLab: row.affiliatedLab ?? '',
        wechatNickname: row.wechatNickname ?? '',
        displayAvatarUrl: row.displayAvatarUrl ?? '',
        googleLinked,
        wechatLinked,
        hasPassword,
        placeholderEmail,
        emailVerified: Boolean(row.emailVerified) && !placeholderEmail,
        registrationStage: row.registrationStage ?? REGISTRATION_STAGES.FORMAL,
        profileCompletedAt: row.profileCompletedAt?.toISOString() ?? null,
        approvalStatus: row.approvalStatus ?? 'approved',
        kycStatus: row.kycStatus ?? 'none',
        kycDocType: row.kycDocType ?? null,
        invitedRegistration: row.acceptedInvitation && ['registered', 'rewarded'].includes(row.acceptedInvitation.status)
          ? {
              inviterDisplayName: maskDisplayName(row.acceptedInvitation.inviter.name, row.acceptedInvitation.inviter.email),
              rewardPoints: row.acceptedInvitation.rewardPoints,
              prefill: {
                phone: row.acceptedInvitation.inviteePhone ?? '',
                institutionType: row.acceptedInvitation.institutionType ?? '',
                institutionName: row.acceptedInvitation.institutionName ?? '',
                institutionUnit: row.acceptedInvitation.institutionUnit ?? '',
                department: row.acceptedInvitation.department ?? '',
                institutionFacility: row.acceptedInvitation.institutionFacility ?? '',
                piLab: row.acceptedInvitation.piLab ?? '',
              },
            }
          : null,
        isAdmin: row.role === 'admin',
        linkedProviders,
        credentialsEnabled: hasPassword,
      }
    });
  } catch (err) {
    console.error('[profile API] error:', err);
    return NextResponse.json({ profile: null });
  }
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  const userId = session?.user?.id;

  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const incompleteBlock = await assertFormalRegistration(userId);
  if (incompleteBlock) return incompleteBlock;

  try {
    const body = await req.json();
    const { name, phone, smsCode, wechatNickname, displayAvatarUrl } = body;
    // institution, department, advisorName, advisorPhone, school, college, major, building, piLab, affiliatedLab
    // are LOCKED at registration time — cannot be updated from settings.
    // identity is chosen once via PUT /api/profile/identity, not this route.

    const current = await prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true, phoneVerifiedAt: true, phoneLastChangedAt: true },
    });

    if (!current) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404 });
    }

    const normalizedPhone = phone === undefined
      ? current.phone
      : typeof phone === 'string' && phone.trim() ? normalizeChinaMobilePhone(phone) : null;
    if (phone && !normalizedPhone) {
      return NextResponse.json({ error: '请输入有效的中国大陆手机号' }, { status: 400 });
    }

    const phoneChanged = normalizedPhone !== (current.phone ?? null);
    const verifyingUnverifiedCurrentPhone = Boolean(!phoneChanged && normalizedPhone && !current.phoneVerifiedAt && smsCode);
    if (phoneChanged) {
      if (current.phoneLastChangedAt && Date.now() - current.phoneLastChangedAt.getTime() < PHONE_CHANGE_INTERVAL_MS) {
        return NextResponse.json({ error: '手机号一年内只能更改一次' }, { status: 403 });
      }
      if (!smsCode || !normalizedPhone || !(await verifySmsCode(normalizedPhone, String(smsCode), 'phone-change'))) {
        return NextResponse.json({ error: '请先完成新手机号短信验证' }, { status: 400 });
      }
    } else if (verifyingUnverifiedCurrentPhone && normalizedPhone) {
      if (!(await verifySmsCode(normalizedPhone, String(smsCode), 'phone-change'))) {
        return NextResponse.json({ error: '请先完成手机号短信验证' }, { status: 400 });
      }
    }

    const updateData: Prisma.UserUpdateInput = {
      ...(name !== undefined ? { name } : {}),
      ...(phoneChanged ? { phone: normalizedPhone } : {}),
      ...(wechatNickname !== undefined ? { wechatNickname } : {}),
      ...(displayAvatarUrl !== undefined ? { displayAvatarUrl } : {}),
    };

    if (phoneChanged) {
      updateData.phoneVerifiedAt = new Date();
      updateData.phoneLastChangedAt = new Date();
    } else if (verifyingUnverifiedCurrentPhone) {
      updateData.phoneVerifiedAt = new Date();
    }

    // Guard contact writes with the snapshot read above. A concurrent phone edit or
    // verification then becomes a conflict instead of overwriting the winner.
    if (phoneChanged) {
      const result = await prisma.user.updateMany({
        where: { id: userId, phone: current.phone, phoneLastChangedAt: current.phoneLastChangedAt },
        data: updateData,
      });
      if (result.count !== 1) {
        return NextResponse.json({ error: '手机号状态已变更，请刷新后重试' }, { status: 409 });
      }
    } else if (verifyingUnverifiedCurrentPhone) {
      const result = await prisma.user.updateMany({
        where: { id: userId, phone: current.phone, phoneVerifiedAt: null },
        data: updateData,
      });
      if (result.count !== 1) {
        return NextResponse.json({ error: '手机号状态已变更，请刷新后重试' }, { status: 409 });
      }
    } else {
      await prisma.user.update({ where: { id: userId }, data: updateData });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[profile PUT] error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
