import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { SupportConversation, SupportMessage } from '@prisma/client';
import { auth } from '@/lib/auth';
import { knocketOpenAiHeaders } from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { prisma } from '@/lib/prisma';

export const SUPPORT_COOKIE_NAME = 'libereal_support_sid';
export const SUPPORT_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
export const MAX_SUPPORT_CONTENT_CHARS = 1000;
export const MAX_SUPPORT_MESSAGES_PER_CONVERSATION = 80;
export const SUPPORT_AI_HISTORY_TURNS = 10;

export type SupportConversationStatus = 'ai' | 'human_requested' | 'human_active' | 'closed';
export type SupportSenderType = 'visitor' | 'ai' | 'human' | 'system';

export type PublicSupportConversationDto = {
  id: string;
  status: SupportConversationStatus;
  viewingProduct: string | null;
  entryPath: string | null;
  handoffRequestedAt: string | null;
  humanJoinedAt: string | null;
  updatedAt: string;
};

export type PublicSupportMessageDto = {
  id: string;
  senderType: SupportSenderType;
  senderLabel: string | null;
  content: string;
  suggestHandoff: boolean;
  createdAt: string;
};

/** Returns true only when the native storefront support widget feature gate is enabled. */
export function isNativeSupportWidgetEnabled(): boolean {
  return process.env.NATIVE_SUPPORT_WIDGET_ENABLED !== 'false'
    && (process.env.NATIVE_SUPPORT_WIDGET_ENABLED === 'true'
      || process.env.NEXT_PUBLIC_NATIVE_SUPPORT_WIDGET_ENABLED === 'true');
}

export function supportJsonError(status: number, code: string, error: string, headers?: HeadersInit) {
  const responseHeaders = new Headers(headers);
  for (const [name, value] of Object.entries(knocketOpenAiHeaders)) {
    responseHeaders.set(name, value);
  }
  return Response.json({ ok: false, code, error }, { status, headers: responseHeaders });
}

export function supportSuccessHeaders(extra?: HeadersInit) {
  const headers = new Headers(extra);
  for (const [name, value] of Object.entries(knocketOpenAiHeaders)) {
    headers.set(name, value);
  }
  return headers;
}

/** Strict same-origin guard matching storefront API rules; rejects cross-site, mismatched, or bare mutation origins. */
export function isSameOriginSupportRequest(
  req: NextRequest,
  options?: { requireOriginHeader?: boolean },
): boolean {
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

  return !options?.requireOriginHeader;
}

export async function parseBoundedSupportJson(req: NextRequest, maxBytes = 16_384): Promise<unknown> {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new MonitorFailure(415, 'UNSUPPORTED_MEDIA_TYPE');
  }
  try {
    return JSON.parse(await boundedText(req, maxBytes));
  } catch (error) {
    if (error instanceof MonitorFailure) throw error;
    throw new MonitorFailure(400, 'INVALID_JSON');
  }
}

export function issueVisitorToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashVisitorToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function readVisitorTokenFromRequest(req: Request): string | null {
  const rawCookie = req.headers.get('cookie');
  if (!rawCookie) return null;
  for (const part of rawCookie.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (name !== SUPPORT_COOKIE_NAME) continue;
    const value = part.slice(eqIndex + 1).trim();
    if (/^[A-Za-z0-9_-]{24,128}$/.test(value)) {
      return value;
    }
    return null;
  }
  return null;
}

export function buildSupportSessionCookieHeader(token: string, req: NextRequest): string {
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const isSecure = forwardedProto === 'https'
    || req.nextUrl.protocol === 'https:'
    || process.env.NODE_ENV === 'production';
  const attrs = [
    `${SUPPORT_COOKIE_NAME}=${token}`,
    'Path=/',
    `Max-Age=${SUPPORT_COOKIE_MAX_AGE_SECONDS}`,
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (isSecure) attrs.push('Secure');
  return attrs.join('; ');
}

export function sanitizeSupportContent(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .trim()
    .slice(0, MAX_SUPPORT_CONTENT_CHARS);
}

export function sanitizeSupportPath(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned || !cleaned.startsWith('/')) return null;
  const noQuery = cleaned.split('?')[0]?.split('#')[0] ?? cleaned;
  return noQuery.slice(0, 200) || null;
}

export function sanitizeViewingProduct(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  return cleaned ? cleaned.slice(0, 160) : null;
}

export function serializeSupportConversation(row: SupportConversation): PublicSupportConversationDto {
  return {
    id: row.id,
    status: (
      row.status === 'human_requested' || row.status === 'human_active' || row.status === 'closed'
        ? row.status
        : 'ai'
    ),
    viewingProduct: row.viewingProduct ?? null,
    entryPath: row.entryPath ?? null,
    handoffRequestedAt: row.handoffRequestedAt ? row.handoffRequestedAt.toISOString() : null,
    humanJoinedAt: row.humanJoinedAt ? row.humanJoinedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeSupportMessage(row: SupportMessage): PublicSupportMessageDto {
  const senderType: SupportSenderType = (
    row.senderType === 'visitor' || row.senderType === 'ai' || row.senderType === 'human' || row.senderType === 'system'
      ? row.senderType
      : 'system'
  );
  return {
    id: row.id,
    senderType,
    senderLabel: row.senderLabel ?? null,
    content: row.content,
    suggestHandoff: Boolean(row.suggestHandoff),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function readSignedInVisitorContext(): Promise<{
  userId: string | null;
  visitorName: string | null;
  visitorEmail: string | null;
}> {
  try {
    const session = await auth();
    const user = session?.user;
    if (!user?.id) return { userId: null, visitorName: null, visitorEmail: null };
    return {
      userId: user.id.slice(0, 128),
      visitorName: user.name ? user.name.trim().slice(0, 120) : null,
      visitorEmail: user.email ? user.email.trim().slice(0, 180) : null,
    };
  } catch {
    return { userId: null, visitorName: null, visitorEmail: null };
  }
}

export async function findActiveSupportConversation(visitorTokenHash: string): Promise<SupportConversation | null> {
  return prisma.supportConversation.findFirst({
    where: {
      visitorTokenHash,
      status: { not: 'closed' },
    },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });
}

export async function getOrCreateActiveSupportConversation(
  visitorTokenHash: string,
  context: {
    viewingProduct?: string | null;
    entryPath?: string | null;
  },
): Promise<SupportConversation> {
  const signedIn = await readSignedInVisitorContext();
  const viewingProduct = sanitizeViewingProduct(context.viewingProduct);
  const entryPath = sanitizeSupportPath(context.entryPath);
  const existing = await findActiveSupportConversation(visitorTokenHash);

  if (existing) {
    const updates: Partial<Pick<SupportConversation, 'userId' | 'visitorName' | 'visitorEmail' | 'viewingProduct' | 'entryPath'>> = {};
    if (signedIn.userId && existing.userId !== signedIn.userId) {
      updates.userId = signedIn.userId;
      updates.visitorName = signedIn.visitorName;
      updates.visitorEmail = signedIn.visitorEmail;
    }
    if (viewingProduct && existing.viewingProduct !== viewingProduct) {
      updates.viewingProduct = viewingProduct;
    }
    if (entryPath && existing.entryPath !== entryPath) {
      updates.entryPath = entryPath;
    }
    if (Object.keys(updates).length > 0) {
      return prisma.supportConversation.update({
        where: { id: existing.id },
        data: updates,
      });
    }
    return existing;
  }

  return prisma.supportConversation.create({
    data: {
      visitorTokenHash,
      userId: signedIn.userId,
      visitorName: signedIn.visitorName,
      visitorEmail: signedIn.visitorEmail,
      status: 'ai',
      viewingProduct,
      entryPath,
    },
  });
}

export function buildSupportTranscriptSummary(messages: SupportMessage[]): string {
  const relevant = messages.filter(m => m.senderType === 'visitor' || m.senderType === 'ai' || m.senderType === 'human').slice(-6);
  if (relevant.length === 0) return '（访客暂未发送消息，直接点击联系人工客服）';
  return relevant
    .map(m => {
      const role = m.senderType === 'visitor' ? '访客' : m.senderType === 'ai' ? 'AI' : '专员';
      return `[${role}] ${m.content.slice(0, 260)}`;
    })
    .join('\n');
}
