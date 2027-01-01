import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { rateLimitAsync } from '@/lib/rateLimit';
import { reportError } from '@/lib/errorReporting';
import { normalizeChinaMobilePhone, verifySmsCode } from '@/lib/sms-verification';
import {
  buildLegacyInstitution,
  buildLegacySchoolFields,
  getMissingRequiredInstitutionFields,
  type InstitutionProfileInput,
} from '@/data/institution-profile';
import { REGISTRATION_STAGES } from '@/lib/registration-stage';

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip') ?? 'unknown';

  try {
    const session = await auth();
    const userId = session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: '请先登录后再完善资料' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        registrationStage: true,
        role: true,
        kycStatus: true,
        kycDocType: true,
        acceptedInvitation: { select: { id: true, status: true } },
      },
    });

    if (!user) {
      return NextResponse.json({ error: '账户不存在' }, { status: 404 });
    }

    if (user.registrationStage !== REGISTRATION_STAGES.EMAIL_VERIFIED) {
      return NextResponse.json({ error: '账户资料已完善，无需重复提交' }, { status: 409 });
    }

    const [userLimit, ipLimit] = await Promise.all([
      rateLimitAsync(`register-complete:${user.id}`),
      rateLimitAsync(`register-complete:${ip}`),
    ]);
    if (!userLimit.allowed || !ipLimit.allowed) {
      return NextResponse.json(
        { error: '提交过于频繁，请稍后再试' },
        { status: 429, headers: { 'Retry-After': '60' } },
      );
    }

    const body = await req.json() as Record<string, unknown>;
    const phone = text(body.phone);
    const smsCode = text(body.smsCode);
    const institutionType = text(body.institutionType) || (text(body.school) ? '高校' : '');
    const institutionProfile: InstitutionProfileInput = {
      institutionType,
      institutionName: text(body.institutionName) || text(body.school),
      institutionUnit: text(body.institutionUnit) || text(body.college),
      department: text(body.institutionDepartment) || text(body.department) || text(body.major),
      institutionFacility: text(body.institutionFacility) || text(body.building),
      piLab: text(body.piLab),
      affiliatedLab: text(body.affiliatedLab) || null,
    };

    const normalizedPhone = normalizeChinaMobilePhone(phone);
    if (!normalizedPhone) {
      return NextResponse.json({ error: '请输入有效的中国大陆手机号' }, { status: 400 });
    }

    if (!/^\d{6}$/.test(smsCode)) {
      return NextResponse.json({ error: '请输入 6 位短信验证码' }, { status: 400 });
    }

    const missingFields = getMissingRequiredInstitutionFields(institutionProfile);
    if (missingFields.length > 0) {
      return NextResponse.json(
        { error: `请完整填写以下必填机构信息：${missingFields.join('、')}` },
        { status: 400 },
      );
    }

    const isInvited = Boolean(
      user.acceptedInvitation && ['registered', 'rewarded'].includes(user.acceptedInvitation.status),
    );
    if (!isInvited && user.kycStatus !== 'pending' && user.kycStatus !== 'approved') {
      return NextResponse.json(
        { error: '请先完成身份认证照片提交后再激活正式账户', code: 'KYC_REQUIRED_FOR_REGISTRATION' },
        { status: 400 },
      );
    }

    // Verify SMS OTP only after all required phone, institution, and KYC fields are validated.
    const smsVerified = await verifySmsCode(normalizedPhone, smsCode, 'register');
    if (!smsVerified) {
      return NextResponse.json({ error: '短信验证码错误或已过期' }, { status: 400 });
    }

    const now = new Date();
    const fullInstitution = buildLegacyInstitution(institutionProfile);
    const legacy = buildLegacySchoolFields(institutionProfile);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        phone: normalizedPhone,
        phoneVerifiedAt: now,
        phoneLastChangedAt: now,
        institution: fullInstitution,
        institutionType: institutionProfile.institutionType,
        institutionName: institutionProfile.institutionName,
        institutionUnit: institutionProfile.institutionUnit || null,
        department: institutionProfile.department || null,
        institutionFacility: institutionProfile.institutionFacility || null,
        school: legacy.school,
        college: legacy.college,
        major: legacy.major,
        building: legacy.building,
        piLab: institutionProfile.piLab,
        affiliatedLab: institutionProfile.affiliatedLab || null,
        registrationStage: REGISTRATION_STAGES.FORMAL,
        profileCompletedAt: now,
      },
    });

    await prisma.notification.create({
      data: {
        email: 'admin',
        role: 'admin',
        type: 'inquiry_received',
        title: '新用户注册',
        content: `新用户注册：${user.name || user.email}（${user.email}），手机：${normalizedPhone}，机构：${fullInstitution}${institutionProfile.affiliatedLab ? `，依托实验室：${institutionProfile.affiliatedLab}` : ''}${isInvited ? '（邀请注册）' : '（已提交身份认证）'}`,
        linkUrl: `/admin/users?reviewQueue=pending&userId=${encodeURIComponent(user.id)}`,
        metadata: JSON.stringify({ userId: user.id, invited: isInvited, kycStatus: user.kycStatus }),
      },
    });

    return NextResponse.json({
      ok: true,
      registrationStage: REGISTRATION_STAGES.FORMAL,
    });
  } catch (err) {
    reportError(err, { tags: { route: 'register.complete' } });
    return NextResponse.json({ error: '服务器错误，请重试' }, { status: 500 });
  }
}
