import { NextResponse } from 'next/server';
import { requireAdmin, type SessionUser } from '@/lib/session';
import { consumeSecurityStepUpGrant } from '@/lib/security/security-step-up';

export function extractAdminStepUpToken(request: Request, body?: Record<string, unknown> | null): string | undefined {
  const token = typeof body?.stepUpToken === 'string' ? body.stepUpToken.trim() : '';
  return token || request.headers.get('x-step-up-token')?.trim() || undefined;
}

/** 积分后台写操作统一使用管理员身份确认策略和一次性凭证。 */
export async function requireAdminPointsMutation(stepUpToken?: string): Promise<SessionUser | NextResponse> {
  const admin = await requireAdmin('points.write', {
    token: stepUpToken,
    action: 'admin_sensitive',
  });
  if (admin instanceof NextResponse) return admin;

  if (stepUpToken && (!admin.sessionId || !(await consumeSecurityStepUpGrant(
    stepUpToken,
    { userId: admin.id, sessionId: admin.sessionId, action: 'admin_sensitive' },
  )))) {
    return NextResponse.json({ error: '安全验证已失效，请重新验证' }, { status: 403 });
  }

  return admin;
}

/** Check access before parsing, then apply the same MFA policy as the ledger mutations. */
export async function readAdminPointsMutation(request: Request) {
  const preliminary = await requireAdmin('points.write', { skipStepUp: true });
  if (preliminary instanceof NextResponse) return preliminary;

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求内容格式无效' }, { status: 400 });
  }

  const fields = body as Record<string, unknown>;
  const admin = await requireAdminPointsMutation(extractAdminStepUpToken(request, fields));
  return admin instanceof NextResponse ? admin : { admin, body: fields };
}
