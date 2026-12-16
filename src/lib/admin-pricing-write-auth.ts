import { NextResponse } from 'next/server';
import { requireAdmin, type SessionUser } from '@/lib/session';
import { consumeSecurityStepUpGrant } from '@/lib/security/security-step-up';

export function readPricingStepUpToken(request: Request, body?: unknown): string | undefined {
  const header = request.headers.get('x-step-up-token')?.trim();
  if (header) return header;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const candidate = (body as { stepUpToken?: unknown }).stepUpToken;
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return undefined;
}

export async function ensurePricingWriteSession(): Promise<SessionUser | NextResponse> {
  return requireAdmin('pricing.write', { skipStepUp: true });
}

export async function authorizePricingWriteRequest(
  request: Request,
  body?: unknown,
): Promise<{ admin: SessionUser; consume: () => Promise<NextResponse | null> } | NextResponse> {
  const token = readPricingStepUpToken(request, body);
  const admin = await requireAdmin('pricing.write', token ? { token, action: 'admin_sensitive' } : undefined);
  if (admin instanceof NextResponse) return admin;

  return {
    admin,
    consume: async () => {
      if (!token) return null;
      if (!admin.sessionId || !(await consumeSecurityStepUpGrant(token, {
        userId: admin.id,
        sessionId: admin.sessionId,
        action: 'admin_sensitive',
      }))) {
        return NextResponse.json({ error: '安全验证已失效，请重新验证' }, { status: 403 });
      }
      return null;
    },
  };
}

export function parseTemplateDiscountRate(raw: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, value: 1.0 };
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 2) {
    return { ok: false, error: '统一折扣率必须大于 0 且不超过 2（如 0.85 表示 85 折）' };
  }
  return { ok: true, value };
}
