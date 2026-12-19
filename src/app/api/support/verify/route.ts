import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { MonitorFailure } from '@/lib/harness-tools/monitor-request';
import {
  consumeSupportVerifyLimits,
  extractSupportClientIp,
  isSupportTurnstileEnforced,
  issueSupportVerifiedCookieHeader,
  verifySupportTurnstileToken,
} from '@/lib/support-anti-abuse';
import {
  buildSupportSessionCookieHeader,
  hashVisitorToken,
  isNativeSupportWidgetEnabled,
  isSameOriginSupportRequest,
  issueVisitorToken,
  parseBoundedSupportJson,
  readVisitorTokenFromRequest,
  supportJsonError,
  supportSuccessHeaders,
} from '@/lib/support-chat';

export const dynamic = 'force-dynamic';

const verifySchema = z.strictObject({
  turnstileToken: z.string().trim().min(1).max(4096),
  website: z.string().max(200).nullish(),
});

/** Verifies Cloudflare Turnstile for anonymous support visitors and issues a 24h signed verification cookie. */
export async function POST(req: NextRequest) {
  if (!isNativeSupportWidgetEnabled()) {
    return supportJsonError(404, 'SUPPORT_DISABLED', 'Native support widget is disabled.');
  }
  if (!isSameOriginSupportRequest(req, { requireOriginHeader: true })) {
    return supportJsonError(403, 'FORBIDDEN_ORIGIN', 'Cross-origin requests are not allowed.');
  }

  const ip = extractSupportClientIp(req);
  if (!consumeSupportVerifyLimits(ip)) {
    return supportJsonError(429, 'RATE_LIMITED', '安全验证请求过于频繁，请稍后再试。', { 'Retry-After': '60' });
  }

  let rawBody: unknown;
  try {
    rawBody = await parseBoundedSupportJson(req, 8_192);
  } catch (error) {
    if (error instanceof MonitorFailure) {
      const code = error.status === 413 ? 'BODY_TOO_LARGE'
        : error.status === 415 ? 'UNSUPPORTED_MEDIA_TYPE' : 'INVALID_JSON';
      return supportJsonError(error.status, code, 'Invalid request payload.');
    }
    return supportJsonError(400, 'INVALID_JSON', 'Invalid JSON body.');
  }

  const parsed = verifySchema.safeParse(rawBody);
  if (!parsed.success) {
    return supportJsonError(400, 'INVALID_VERIFY_INPUT', '请完成人机安全验证。');
  }
  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return supportJsonError(400, 'BOT_DETECTED', '请求校验失败。');
  }

  if (isSupportTurnstileEnforced()) {
    const valid = await verifySupportTurnstileToken(parsed.data.turnstileToken, ip);
    if (!valid) {
      return supportJsonError(403, 'TURNSTILE_INVALID', '安全验证未通过，请重试。');
    }
  }

  let token = readVisitorTokenFromRequest(req);
  let sessionCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    sessionCookieHeader = buildSupportSessionCookieHeader(token, req);
  }
  const tokenHash = hashVisitorToken(token);
  const verifiedCookieHeader = issueSupportVerifiedCookieHeader(tokenHash, req);

  const headers = supportSuccessHeaders();
  if (sessionCookieHeader) {
    headers.append('Set-Cookie', sessionCookieHeader);
  }
  headers.append('Set-Cookie', verifiedCookieHeader);

  return Response.json({ ok: true, verified: true }, { headers });
}
