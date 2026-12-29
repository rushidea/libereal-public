import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import type { SupportConversation, SupportMessage } from '@prisma/client';
import { auth } from '@/lib/auth';
import {
  knocketOpenAiHeaders,
  sanitizeSafeWaybillToken,
  type SupportSelfOrderItem,
  type SupportSelfOrderShipment,
} from '@/lib/harness-tools/knocket-relay';
import { boundedText, MonitorFailure } from '@/lib/harness-tools/monitor-request';
import { getReadableOrganizationIds } from '@/lib/organization-record-access';
import { listOrganizationIdsForPermission } from '@/lib/organization-service';
import { prisma } from '@/lib/prisma';
import { isSecuritySessionActive } from '@/lib/security/security-session-service';
import { verifiedStoredEmail } from '@/lib/verified-email-access';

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

const INVISIBLE_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CONTEXT_PROMPT_DELIM_RE = /[<>\[\]{}"'`\\;|]/;

export function sanitizeSupportPath(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.normalize('NFKC').replace(INVISIBLE_CHARS_RE, '').trim();
  if (!cleaned || !cleaned.startsWith('/') || cleaned.startsWith('//')) return null;
  const noQuery = cleaned.split('?')[0]?.split('#')[0] ?? cleaned;
  if (!noQuery || /\s/.test(noQuery) || CONTEXT_PROMPT_DELIM_RE.test(noQuery)) return null;
  return noQuery.slice(0, 160) || null;
}

export function sanitizeViewingProduct(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .normalize('NFKC')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length > 80) return null;
  if (CONTEXT_PROMPT_DELIM_RE.test(cleaned)) return null;
  if (cleaned.split(' ').length > 5) return null;
  return cleaned;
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

export type SignedInVisitorContext = {
  userId: string | null;
  sessionId: string | null;
  visitorName: string | null;
  visitorEmail: string | null;
};

const EMPTY_SIGNED_IN: SignedInVisitorContext = {
  userId: null,
  sessionId: null,
  visitorName: null,
  visitorEmail: null,
};

export async function readSignedInVisitorContext(): Promise<SignedInVisitorContext> {
  try {
    const session = await auth();
    const user = session?.user as ({
      id?: string;
      name?: string | null;
      email?: string | null;
      sessionId?: string | null;
    } | undefined);
    if (!user?.id) return EMPTY_SIGNED_IN;
    const userId = user.id.slice(0, 128);
    const sessionId = typeof user.sessionId === 'string' && user.sessionId.trim()
      ? user.sessionId.trim().slice(0, 128)
      : null;
    if (sessionId) {
      const active = await isSecuritySessionActive(userId, sessionId);
      if (!active) return EMPTY_SIGNED_IN;
    }
    if (prisma.user?.findUnique) {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, deactivatedAt: true, isBlacklisted: true },
      });
      if (dbUser && (dbUser.deactivatedAt || dbUser.isBlacklisted)) {
        return EMPTY_SIGNED_IN;
      }
    }
    return {
      userId,
      sessionId,
      visitorName: user.name ? user.name.trim().slice(0, 120) : null,
      visitorEmail: user.email ? user.email.trim().slice(0, 180) : null,
    };
  } catch {
    return EMPTY_SIGNED_IN;
  }
}

const SELF_ORDER_INTENT_RE = /订单|物流|快递|运单|发货|签收|配送|发票|开票|单号|进度|查单|售后|退款|到货|ORD-|order|track|ship|deliver|invoice/i;
const REMARK_EMAIL_RE = /[\p{L}\p{M}\p{N}_.!#$%&'*+/=?^`{}|~-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)*/gu;
const REMARK_PHONE_RE = /(?<![A-Za-z\d+])(?:\+\d{1,3}[ .-]?)?(?:\(\d{1,4}\)[ .-]?)?\d(?:[ .-]?\d){6,14}(?![A-Za-z\d])/g;

export function hasSelfOrderLookupIntent(messages: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>): boolean {
  const recentVisitor = messages.filter(m => m.role === 'user').slice(-3);
  return recentVisitor.some(m => SELF_ORDER_INTENT_RE.test(m.content));
}

function sanitizeTrackingRemark(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw
    .normalize('NFKC')
    .replace(INVISIBLE_CHARS_RE, ' ')
    .replace(REMARK_EMAIL_RE, '[已脱敏]')
    .replace(REMARK_PHONE_RE, '[已脱敏]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return clean || null;
}

/**
 * Loads a strictly scoped, public-safe summary of the authenticated visitor's own recent orders.
 * Never returns costs, prices, suppliers, phone numbers, emails, addresses, tax IDs, invoice numbers,
 * or any orders belonging to another customer or revoked organization.
 */
export async function loadAuthenticatedSelfOrdersSummary(signedIn: {
  userId: string | null;
  sessionId?: string | null;
}): Promise<SupportSelfOrderItem[]> {
  if (!signedIn.userId) return [];
  try {
    if (signedIn.sessionId) {
      const active = await isSecuritySessionActive(signedIn.userId, signedIn.sessionId);
      if (!active) return [];
    }
    if (!prisma.user?.findUnique || !prisma.order?.findMany) return [];
    const user = await prisma.user.findUnique({
      where: { id: signedIn.userId },
      select: { id: true, email: true, emailVerified: true, deactivatedAt: true, isBlacklisted: true },
    });
    if (!user || user.deactivatedAt || user.isBlacklisted) return [];
    const personalEmail = verifiedStoredEmail(user);

    let allowedOrgIds: string[] = [];
    try {
      const [readableOrgIds, orderCreatingOrgIds] = await Promise.all([
        getReadableOrganizationIds(user.id),
        listOrganizationIdsForPermission(user.id, 'organization.orders.create'),
      ]);
      allowedOrgIds = [...new Set([...readableOrgIds, ...orderCreatingOrgIds])];
    } catch {
      allowedOrgIds = [];
    }

    const rows = await prisma.order.findMany({
      where: {
        archivedAt: null,
        OR: [
          { ownerScope: 'personal', customerId: user.id },
          ...(personalEmail ? [{ ownerScope: 'personal' as const, email: personalEmail }] : []),
          ...(allowedOrgIds.length > 0
            ? [{ ownerScope: 'organization' as const, customerId: user.id, organizationId: { in: allowedOrgIds } }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        status: true,
        createdAt: true,
        _count: { select: { orderItems: true } },
        orderItems: {
          orderBy: { position: 'asc' },
          take: 5,
          select: { catalogNumber: true },
        },
        shipments: {
          orderBy: { createdAt: 'desc' },
          take: 3,
          select: {
            carrier: true,
            trackingNumber: true,
            status: true,
            shippedAt: true,
            deliveredAt: true,
            tracking: {
              select: {
                carrierCode: true,
                waybillNo: true,
                displayStage: true,
                latestRemark: true,
              },
            },
          },
        },
        invoicePlans: {
          where: { side: 'customer' },
          select: {
            allocations: { take: 1, select: { id: true } },
          },
        },
      },
    });

    return rows.map(row => {
      const shipments: SupportSelfOrderShipment[] = (row.shipments ?? []).slice(0, 3).map(s => ({
        carrier: (s.carrier || s.tracking?.carrierCode || null)?.slice(0, 40) ?? null,
        trackingNumber: sanitizeSafeWaybillToken(s.trackingNumber || s.tracking?.waybillNo),
        status: String(s.status || 'pending').slice(0, 32),
        displayStage: s.tracking?.displayStage ? String(s.tracking.displayStage).slice(0, 32) : null,
        latestRemark: sanitizeTrackingRemark(s.tracking?.latestRemark),
        shippedAt: s.shippedAt ? s.shippedAt.toISOString() : null,
        deliveredAt: s.deliveredAt ? s.deliveredAt.toISOString() : null,
      }));
      const itemSkus = [...new Set(
        (row.orderItems ?? [])
          .map(item => (item.catalogNumber ?? '').trim().slice(0, 64))
          .filter(Boolean),
      )].slice(0, 5);
      const invoiceIssued = (row.invoicePlans ?? []).some(plan => (plan.allocations?.length ?? 0) > 0);
      return {
        orderId: row.id.slice(0, 64),
        status: String(row.status || 'pending').slice(0, 32),
        createdAt: row.createdAt.toISOString(),
        itemCount: row._count?.orderItems ?? row.orderItems?.length ?? 0,
        itemSkus,
        invoiceIssued,
        shipments,
      };
    });
  } catch {
    return [];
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

/**
 * Resolves the visitor support token and active conversation while strictly enforcing account boundaries.
 * If the cookie points to a conversation owned by a different signed-in user (e.g. post-logout or
 * account switch on a shared lab computer), rotates to a fresh cookie and never exposes or mutates
 * the previous user's conversation.
 */
export async function resolveSupportVisitorSession(
  req: NextRequest,
  signedIn: SignedInVisitorContext,
): Promise<{
  token: string;
  visitorTokenHash: string;
  setCookieHeader: string | null;
  existingConversation: SupportConversation | null;
}> {
  let token = readVisitorTokenFromRequest(req);
  let setCookieHeader: string | null = null;
  if (!token) {
    token = issueVisitorToken();
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
    return {
      token,
      visitorTokenHash: hashVisitorToken(token),
      setCookieHeader,
      existingConversation: null,
    };
  }

  let visitorTokenHash = hashVisitorToken(token);
  const existing = await findActiveSupportConversation(visitorTokenHash);
  if (existing && existing.userId !== null && existing.userId !== signedIn.userId) {
    token = issueVisitorToken();
    visitorTokenHash = hashVisitorToken(token);
    setCookieHeader = buildSupportSessionCookieHeader(token, req);
    return {
      token,
      visitorTokenHash,
      setCookieHeader,
      existingConversation: null,
    };
  }

  return {
    token,
    visitorTokenHash,
    setCookieHeader,
    existingConversation: existing,
  };
}

export async function getOrCreateActiveSupportConversation(
  visitorTokenHash: string,
  context: {
    viewingProduct?: string | null;
    entryPath?: string | null;
  },
  signedInOverride?: SignedInVisitorContext,
): Promise<SupportConversation> {
  const signedIn = signedInOverride ?? await readSignedInVisitorContext();
  const viewingProduct = sanitizeViewingProduct(context.viewingProduct);
  const entryPath = sanitizeSupportPath(context.entryPath);
  const existing = await findActiveSupportConversation(visitorTokenHash);

  if (existing && (existing.userId === null || existing.userId === signedIn.userId)) {
    const updates: Partial<Pick<SupportConversation, 'userId' | 'visitorName' | 'visitorEmail' | 'viewingProduct' | 'entryPath'>> = {};
    // Only allow anonymous -> authenticated promotion; never overwrite one user's conversation with another user.
    if (signedIn.userId && existing.userId === null) {
      updates.userId = signedIn.userId;
      updates.visitorName = signedIn.visitorName;
      updates.visitorEmail = signedIn.visitorEmail;
    }
    if (context.viewingProduct !== undefined && existing.viewingProduct !== viewingProduct) {
      updates.viewingProduct = viewingProduct;
    }
    if (context.entryPath !== undefined && existing.entryPath !== entryPath) {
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
