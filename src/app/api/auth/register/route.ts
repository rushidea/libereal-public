import { DEFAULT_TIER } from '@/lib/discount';
import { generateId } from '@/lib/id';
import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { prisma } from '@/lib/prisma';
import { rateLimitAsync } from '@/lib/rateLimit';
import { reportError } from '@/lib/errorReporting';
import {
  clearPendingOAuthLinkCookie,
  consumePendingOAuthLinkCookie,
  readPendingOAuthLinkCookie,
  setPendingOAuthLinkCookie,
  upgradePendingOAuthToMerge,
} from '@/lib/account-linking';
import { MERGE_VERIFIED_COOKIE, normalizeEmail, userHasPassword } from '@/lib/auth-helpers';
import { linkPendingOAuthToUser } from '@/lib/oauth-account-link';
import { findUserByEmailCaseInsensitive } from '@/lib/user-lookup';
import {
  getRequiredLegalConsent,
  validateAcceptedLegalIds,
} from '@/lib/legal-documents';
import { validateNewPasswordLength } from '@/lib/password-policy';
import { consumeRegistrationEmailCode } from '@/lib/email-verification';
import { storePendingRegistration, type VerifiedRegistrationProfile } from '@/lib/pending-registration';
import { REGISTRATION_STAGES } from '@/lib/registration-stage';
import { isUniqueConstraintError } from '@/lib/checkout-idempotency';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.error('[verifyTurnstile] TURNSTILE_SECRET_KEY not configured');
    return false;
  }
  if (secret.startsWith('1x0000')) {
    if (process.env.NODE_ENV === 'production') {
      console.error('[verifyTurnstile] Test key detected in production — rejecting');
      return false;
    }
    return true;
  }
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }),
    });
    const data = await res.json();
    return data.success === true;
  } catch {
    return false;
  }
}

function canBypassTurnstileInLocalEnv(): boolean {
  if (process.env.NODE_ENV === 'production') return false;

  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
  const secretKey = process.env.TURNSTILE_SECRET_KEY ?? '';
  const usesLocalSiteKey = !siteKey || siteKey.startsWith('1x0000');
  const usesLocalSecretKey = !secretKey || secretKey.startsWith('1x0000');

  return usesLocalSiteKey || usesLocalSecretKey;
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip') ?? 'unknown';

  try {
    const body = await req.json() as Record<string, unknown>;
    const name = text(body.name);
    const email = text(body.email);
    const emailCode = text(body.emailCode);
    const password = typeof body.password === 'string' ? body.password : '';
    const turnstileToken = text(body.turnstileToken);
    const inviteToken = text(body.inviteToken);
    const acceptedLegalIds = body.acceptedLegalIds;

    if (!name || !email || !password) {
      return NextResponse.json({ error: '缺少必填信息' }, { status: 400 });
    }

    if (!EMAIL_PATTERN.test(email)) {
      return NextResponse.json({ error: '请输入有效的邮箱地址' }, { status: 400 });
    }

    const passwordLengthError = validateNewPasswordLength(password);
    if (passwordLengthError) {
      return NextResponse.json({ error: passwordLengthError }, { status: 400 });
    }

    if (!turnstileToken && !canBypassTurnstileInLocalEnv()) {
      return NextResponse.json({ error: '请先完成人机验证' }, { status: 403 });
    }

    if (turnstileToken) {
      const valid = await verifyTurnstile(turnstileToken, ip);
      if (!valid) {
        return NextResponse.json({ error: '人机验证失败，请刷新页面重试' }, { status: 403 });
      }
    }

    const { allowed } = await rateLimitAsync(`register:${ip}`);
    if (!allowed) {
      return NextResponse.json(
        { error: '该IP注册次数已达上限，请稍后再试。如需帮助请联系客服。' },
        { status: 429, headers: { 'Retry-After': '300' } },
      );
    }

    const normalizedEmail = normalizeEmail(email);

    let pendingInvitation: { id: string; inviteeIdentity: string | null } | null = null;
    if (inviteToken) {
      const inv = await prisma.userInvitation.findUnique({
        where: { token: inviteToken },
        select: {
          id: true,
          status: true,
          acceptedByUserId: true,
          expiresAt: true,
          inviteeIdentity: true,
          inviter: { select: { email: true } },
        },
      });
      if (!inv || inv.status !== 'pending' || inv.acceptedByUserId || inv.expiresAt.getTime() <= Date.now()) {
        return NextResponse.json(
          { error: '该邀请链接已失效或已被使用，请向邀请人重新获取，或直接常规注册' },
          { status: 400 },
        );
      }
      if (inv.inviter.email.toLowerCase() === normalizedEmail) {
        return NextResponse.json({ error: '不能使用自己的邀请链接注册' }, { status: 400 });
      }
      pendingInvitation = { id: inv.id, inviteeIdentity: inv.inviteeIdentity };
    }

    const legalAcceptedAt = new Date();
    const { requiredIds: requiredLegalIds, snapshot: legalAcceptedSnapshot } =
      await getRequiredLegalConsent('register', legalAcceptedAt);
    const legalCheck = validateAcceptedLegalIds(acceptedLegalIds, requiredLegalIds);
    if (!legalCheck.ok) {
      return NextResponse.json({ error: '请先阅读并同意全部必同意协议' }, { status: 400 });
    }

    const pending = await readPendingOAuthLinkCookie();
    const emailVerifiedByGoogle = Boolean(
      pending?.mode === 'register'
      && pending.provider === 'google'
      && pending.oauthEmail
      && normalizeEmail(pending.oauthEmail) === normalizedEmail,
    );

    if (!emailVerifiedByGoogle && !emailCode) {
      return NextResponse.json({ error: '请输入邮箱验证码' }, { status: 400 });
    }

    // Check duplicate email before consuming any email OTP so already-registered users don't burn codes.
    const existing = await findUserByEmailCaseInsensitive(normalizedEmail);
    if (existing) {
      if (existing.deactivatedAt != null) return NextResponse.json({ error: '该邮箱已注册，请联系管理员' }, { status: 409 });
      if (pending?.mode === 'register' && userHasPassword(existing.password)) {
        if (!emailVerifiedByGoogle) {
          const emailVerified = await consumeRegistrationEmailCode(normalizedEmail, String(emailCode));
          if (!emailVerified) {
            return NextResponse.json({ error: '邮箱验证码错误或已过期' }, { status: 400 });
          }
        }

        const pendingMerge = upgradePendingOAuthToMerge(pending, existing.id);
        const profile: VerifiedRegistrationProfile = {
          name: name.trim(),
          acceptedLegalIds: Array.isArray(acceptedLegalIds) ? acceptedLegalIds : [],
          legalAcceptedAt: legalAcceptedAt.toISOString(),
          legalAcceptedSnapshot,
        };
        const passwordMatches = await bcrypt.compare(password, existing.password!);
        if (passwordMatches) {
          const consumed = await consumePendingOAuthLinkCookie();
          if (
            !consumed
            || consumed.mode !== 'register'
            || consumed.provider !== pending.provider
            || consumed.providerAccountId !== pending.providerAccountId
          ) {
            return NextResponse.json({ error: '第三方登录已失效，请重新授权' }, { status: 400 });
          }

          const existingProfile = await prisma.user.findUnique({
            where: { id: existing.id },
            select: { name: true, registrationStage: true },
          });

          const linked = await linkPendingOAuthToUser(pendingMerge, existing.id);
          if (!linked.ok) {
            return NextResponse.json({ error: linked.error }, { status: 409 });
          }

          // Preserve existing user's real name, phone, locked institution fields, and registrationStage.
          const currentName = existingProfile?.name?.trim();
          await prisma.user.update({
            where: { id: existing.id },
            data: {
              name: currentName || name.trim(),
              emailVerified: new Date(),
              legalAcceptedAt,
              legalAcceptedIds: JSON.stringify(requiredLegalIds),
              legalAcceptedSnapshot: JSON.stringify(legalAcceptedSnapshot),
            },
          });

          await clearPendingOAuthLinkCookie();
          const cookieStore = await cookies();
          cookieStore.set(MERGE_VERIFIED_COOKIE, existing.id, {
            httpOnly: true,
            sameSite: 'lax',
            secure: process.env.NODE_ENV === 'production',
            path: '/',
            maxAge: 120,
          });
          const providerLabel = pending.provider === 'google' ? 'Google' : '微信';
          return NextResponse.json({
            ok: true,
            merged: true,
            email: existing.email,
            registrationStage: existingProfile?.registrationStage ?? REGISTRATION_STAGES.FORMAL,
            message: `${providerLabel} 账号已成功合并到您的账户`,
          });
        }

        const registrationToken = await storePendingRegistration(existing.id, profile);
        await setPendingOAuthLinkCookie({ ...pendingMerge, registrationToken });
        const providerLabel = pending.provider === 'google' ? 'Google' : '微信';
        return NextResponse.json(
          {
            error: `该邮箱已注册，请输入已有账户密码以绑定${providerLabel}并合并账户`,
            code: 'merge_required',
            redirect: `/login/merge?provider=${pending.provider}&email=${encodeURIComponent(existing.email)}`,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({ error: '该邮箱已注册，请直接登录或使用其他邮箱' }, { status: 409 });
    }

    if (!emailVerifiedByGoogle) {
      const emailVerified = await consumeRegistrationEmailCode(normalizedEmail, String(emailCode));
      if (!emailVerified) {
        return NextResponse.json({ error: '邮箱验证码错误或已过期' }, { status: 400 });
      }
    }

    const shouldAutoLinkPending = Boolean(
      pending?.mode === 'register'
      && (
        pending.provider === 'wechat'
        || (pending.provider === 'google' && (!pending.oauthEmail || normalizeEmail(pending.oauthEmail) === normalizedEmail))
      ),
    );

    if (shouldAutoLinkPending && pending) {
      const existingOAuth = await prisma.account.findFirst({
        where: {
          provider: pending.provider,
          providerAccountId: pending.providerAccountId,
        },
        select: { userId: true },
      });
      if (existingOAuth) {
        return NextResponse.json({ error: '该第三方账号已绑定其他账户' }, { status: 409 });
      }
    }

    const hashed = await bcrypt.hash(password, 12);
    const id = generateId('usr');
    const now = new Date();

    try {
      await prisma.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id,
            name,
            email: normalizedEmail,
            password: hashed,
            emailVerified: now,
            identity: pendingInvitation?.inviteeIdentity || null,
            registrationStage: REGISTRATION_STAGES.EMAIL_VERIFIED,
            profileCompletedAt: null,
            role: 'customer',
            isNewUser: true,
            approvalStatus: 'pending',
            points: 0,
            tier: DEFAULT_TIER.name,
            legalAcceptedAt,
            legalAcceptedIds: JSON.stringify(requiredLegalIds),
            legalAcceptedSnapshot: JSON.stringify(legalAcceptedSnapshot),
          },
        });

        if (pendingInvitation) {
          const claimed = await tx.userInvitation.updateMany({
            where: {
              id: pendingInvitation.id,
              status: 'pending',
              acceptedByUserId: null,
              expiresAt: { gt: now },
            },
            data: {
              status: 'registered',
              acceptedByUserId: id,
              acceptedAt: now,
            },
          });
          if (claimed.count !== 1) {
            throw Object.assign(new Error('INVITATION_ALREADY_USED'), { code: 'INVITATION_ALREADY_USED' });
          }
        }
      });
    } catch (createErr) {
      if ((createErr as { code?: string })?.code === 'INVITATION_ALREADY_USED') {
        return NextResponse.json({ error: '该邀请链接已被使用' }, { status: 409 });
      }
      if (isUniqueConstraintError(createErr)) {
        return NextResponse.json({ error: '该邮箱已注册或邀请链接已被使用' }, { status: 409 });
      }
      throw createErr;
    }

    if (shouldAutoLinkPending && pending) {
      const consumed = await consumePendingOAuthLinkCookie();
      if (
        consumed
        && consumed.mode === 'register'
        && consumed.provider === pending.provider
        && consumed.providerAccountId === pending.providerAccountId
      ) {
        await linkPendingOAuthToUser(consumed, id);
        // Keep the user-submitted Stage-1 name instead of overwriting it with WeChat nickname.
        await prisma.user.update({
          where: { id },
          data: { name },
        });
        await clearPendingOAuthLinkCookie();
      }
    }

    // Allow immediate credentials signIn without a second Turnstile challenge
    // (registration already verified Turnstile; tokens are single-use).
    const cookieStore = await cookies();
    cookieStore.set(MERGE_VERIFIED_COOKIE, id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 120,
    });

    return NextResponse.json(
      {
        id,
        email: normalizedEmail,
        name,
        registrationStage: REGISTRATION_STAGES.EMAIL_VERIFIED,
        nextStep: '/register/complete',
      },
      { status: 201 },
    );
  } catch (err) {
    reportError(err, { tags: { route: 'register' } });
    return NextResponse.json({ error: '服务器错误，请重试' }, { status: 500 });
  }
}
