import type { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  consumeStorefrontSupportRateLimit,
  enqueueAndWait,
  isRelayWorkerOnline,
  knocketOpenAiHeaders,
  resolveRelayRegion,
} from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure } from '@/lib/harness-tools/monitor-request';

export const dynamic = 'force-dynamic';

const storefrontChatSchema = z.strictObject({
  messages: z.array(
    z.strictObject({
      role: z.enum(['user', 'assistant']),
      content: z.string().trim().min(1).max(1000),
    }),
  ).min(1).max(12),
}).refine(
  value => value.messages.reduce((sum, item) => sum + item.content.length, 0) <= 4000
    && value.messages.at(-1)?.role === 'user',
  { message: 'Conversation bounds invalid.' },
);

function isStorefrontSupportEnabled() {
  return process.env.STOREFRONT_AI_SUPPORT_ENABLED !== 'false'
    && (process.env.STOREFRONT_AI_SUPPORT_ENABLED === 'true'
      || process.env.NEXT_PUBLIC_STOREFRONT_AI_SUPPORT_ENABLED === 'true');
}

function isAllowedSameOrigin(req: NextRequest) {
  const fetchSite = req.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite === 'cross-site') return false;

  const expectedHost = (
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
    || req.headers.get('host')
    || req.nextUrl.host
  ).toLowerCase();
  if (!expectedHost) return false;

  const origin = req.headers.get('origin')?.trim();
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = req.headers.get('referer')?.trim();
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}

function supportJsonError(status: number, code: string, error: string, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  for (const [name, value] of Object.entries(knocketOpenAiHeaders)) {
    responseHeaders.set(name, value);
  }
  return Response.json({ ok: false, code, error }, { status, headers: responseHeaders });
}

/** Reports storefront AI support availability and worker readiness without exposing secrets. */
export async function GET() {
  const enabled = isStorefrontSupportEnabled();
  return Response.json(
    {
      ok: true,
      enabled,
      online: enabled ? isRelayWorkerOnline() : false,
    },
    { headers: knocketOpenAiHeaders },
  );
}

/** Accepts same-origin storefront visitor turns and relays them to the Mac Harness support worker. */
export async function POST(req: NextRequest) {
  if (!isStorefrontSupportEnabled()) {
    return supportJsonError(404, 'STOREFRONT_SUPPORT_DISABLED', 'Storefront AI support is disabled.');
  }
  if (!isAllowedSameOrigin(req)) {
    return supportJsonError(403, 'FORBIDDEN_ORIGIN', 'Cross-origin requests are not allowed.');
  }
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return supportJsonError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected application/json.');
  }
  if (!consumeStorefrontSupportRateLimit(req)) {
    return supportJsonError(429, 'RATE_LIMITED', '请求过于频繁，请稍后再试。', { 'Retry-After': '60' });
  }

  let body: unknown;
  try {
    body = JSON.parse(await boundedText(req, 16_384));
  } catch (error) {
    if (error instanceof MonitorFailure && error.status === 413) {
      return supportJsonError(413, 'BODY_TOO_LARGE', 'Request body exceeds limit.');
    }
    return supportJsonError(400, 'INVALID_JSON', 'Invalid JSON body.');
  }

  const parsed = storefrontChatSchema.safeParse(body);
  if (!parsed.success) {
    return supportJsonError(400, 'INVALID_MESSAGES', 'Invalid chat messages payload.');
  }

  const result = await enqueueAndWait(
    { model: 'libereal-cs-v1', messages: parsed.data.messages },
    req.signal,
    resolveRelayRegion(),
  );
  return Response.json(
    {
      ok: true,
      replyText: result.replyText,
      status: result.status,
      suggestHandoff: result.status !== 'answered',
    },
    { headers: knocketOpenAiHeaders },
  );
}
