import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { rateLimitAsync } from '@/lib/rateLimit';
import { maskDisplayName } from '@/lib/kyc';

type Context = { params: Promise<{ token: string }> };

export async function GET(req: NextRequest, { params }: Context) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim()
    ?? req.headers.get('x-real-ip') ?? 'unknown';
  const limit = await rateLimitAsync(`invite-lookup:${ip}`);
  if (!limit.allowed) {
    return NextResponse.json(
      { valid: false, reason: 'rate_limited', error: '查询过于频繁，请稍后再试' },
      { status: 429, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const { token } = await params;
  const trimmed = token?.trim() ?? '';
  if (!trimmed || trimmed.length > 128) {
    return NextResponse.json(
      { valid: false, reason: 'invalid', error: '邀请链接无效' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const invitation = await prisma.userInvitation.findUnique({
    where: { token: trimmed },
    select: {
      id: true,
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
      status: true,
      rewardPoints: true,
      expiresAt: true,
      inviter: {
        select: {
          name: true,
          email: true,
          institutionName: true,
        },
      },
    },
  });

  if (!invitation) {
    return NextResponse.json(
      { valid: false, reason: 'invalid', error: '邀请链接无效或不存在' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (invitation.status === 'revoked') {
    return NextResponse.json(
      { valid: false, reason: 'revoked', error: '该邀请链接已被邀请人撤销' },
      { status: 410, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (invitation.status === 'registered' || invitation.status === 'rewarded') {
    return NextResponse.json(
      { valid: false, reason: 'used', error: '该邀请链接已被使用' },
      { status: 410, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  if (invitation.status !== 'pending' || invitation.expiresAt.getTime() <= Date.now()) {
    return NextResponse.json(
      { valid: false, reason: 'expired', error: '该邀请链接已过期，请联系邀请人重新生成' },
      { status: 410, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    {
      valid: true,
      rewardPoints: invitation.rewardPoints,
      inviterDisplayName: maskDisplayName(invitation.inviter.name, invitation.inviter.email),
      inviterInstitutionName: invitation.inviter.institutionName || null,
      expiresAt: invitation.expiresAt.toISOString(),
      prefill: {
        name: invitation.inviteeName,
        email: invitation.inviteeEmail || '',
        phone: invitation.inviteePhone || '',
        identity: invitation.inviteeIdentity || '',
        institutionType: invitation.institutionType || '',
        institutionName: invitation.institutionName || '',
        institutionUnit: invitation.institutionUnit || '',
        department: invitation.department || '',
        institutionFacility: invitation.institutionFacility || '',
        piLab: invitation.piLab || '',
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
