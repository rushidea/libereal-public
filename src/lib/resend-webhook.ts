import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { redactMailText } from '@/lib/mail-log';

export const RESEND_WEBHOOK_REPLAY_WINDOW_SECONDS = 300;
export const RESEND_WEBHOOK_MAX_BODY_BYTES = 256 * 1024;

export const MAIL_WEBHOOK_STATUSES = [
  'sent',
  'delivered',
  'delivery_delayed',
  'bounced',
  'complained',
  'failed',
  'opened',
  'clicked',
] as const;

export type MailWebhookStatus = (typeof MAIL_WEBHOOK_STATUSES)[number];

export const MAIL_WEBHOOK_STATUS_LABELS: Record<MailWebhookStatus, string> = {
  sent: '已投递至上游',
  delivered: '已送达',
  delivery_delayed: '投递延迟',
  bounced: '退信',
  complained: '垃圾投诉',
  failed: '上游投递失败',
  opened: '已打开',
  clicked: '已点击',
};

const EVENT_TYPE_TO_STATUS: Record<string, MailWebhookStatus> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delivery_delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.opened': 'opened',
  'email.clicked': 'clicked',
};

const TERMINAL_NEGATIVE_STATUSES = new Set<string>(['bounced', 'complained', 'failed']);

const PROGRESS_RANK: Record<string, number> = {
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  opened: 4,
  clicked: 5,
};

export function mapResendEventToWebhookStatus(eventType: unknown): MailWebhookStatus | null {
  if (typeof eventType !== 'string') return null;
  return EVENT_TYPE_TO_STATUS[eventType] ?? null;
}

export function shouldApplyWebhookStatus(
  currentStatus: string | null | undefined,
  nextStatus: MailWebhookStatus,
): boolean {
  if (!currentStatus) return true;
  if (currentStatus === nextStatus) return true;
  if (TERMINAL_NEGATIVE_STATUSES.has(currentStatus)) {
    return TERMINAL_NEGATIVE_STATUSES.has(nextStatus) && currentStatus === 'failed' && nextStatus !== 'failed';
  }
  if (TERMINAL_NEGATIVE_STATUSES.has(nextStatus)) {
    return true;
  }
  const currentRank = PROGRESS_RANK[currentStatus] ?? 0;
  const nextRank = PROGRESS_RANK[nextStatus] ?? 0;
  return nextRank >= currentRank;
}

export function parseResendWebhookSecrets(raw: string | string[] | null | undefined): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : [raw];
  const seen = new Set<string>();
  const secrets: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      secrets.push(trimmed);
    }
  }
  return secrets;
}

export function verifyResendWebhookSignature(input: {
  rawBody: string;
  svixId: string | null | undefined;
  svixTimestamp: string | null | undefined;
  svixSignature: string | null | undefined;
  secret: string | string[];
  nowMs?: number;
}): { ok: true } | { ok: false; reason: string } {
  const secrets = parseResendWebhookSecrets(input.secret);
  if (secrets.length === 0) return { ok: false, reason: 'missing_secret' };

  const svixId = input.svixId?.trim() ?? '';
  const svixTimestamp = input.svixTimestamp?.trim() ?? '';
  const svixSignature = input.svixSignature?.trim() ?? '';
  if (!svixId || !svixTimestamp || !svixSignature) {
    return { ok: false, reason: 'missing_signature_headers' };
  }

  if (!/^\d+$/.test(svixTimestamp)) {
    return { ok: false, reason: 'invalid_timestamp' };
  }
  const timestampSeconds = Number.parseInt(svixTimestamp, 10);
  const nowSeconds = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (!Number.isFinite(timestampSeconds) || Math.abs(nowSeconds - timestampSeconds) > RESEND_WEBHOOK_REPLAY_WINDOW_SECONDS) {
    return { ok: false, reason: 'timestamp_out_of_window' };
  }

  const signedContent = `${svixId}.${svixTimestamp}.${input.rawBody}`;
  const candidateBuffers: Buffer[] = [];
  for (const candidate of svixSignature.split(/\s+/)) {
    if (!candidate) continue;
    const commaIdx = candidate.indexOf(',');
    if (commaIdx <= 0) continue;
    const version = candidate.slice(0, commaIdx);
    const sig = candidate.slice(commaIdx + 1);
    if (version !== 'v1' || !sig) continue;
    candidateBuffers.push(Buffer.from(sig, 'utf8'));
  }

  let hasValidKey = false;
  for (const secret of secrets) {
    const keyBase64 = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : secret;
    let key: Buffer;
    try {
      key = Buffer.from(keyBase64, 'base64');
    } catch {
      continue;
    }
    if (key.length === 0) continue;
    hasValidKey = true;

    const expectedBase64 = createHmac('sha256', key).update(signedContent).digest('base64');
    const expectedBuf = Buffer.from(expectedBase64, 'utf8');

    for (const sigBuf of candidateBuffers) {
      if (sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)) {
        return { ok: true };
      }
    }
  }

  return { ok: false, reason: hasValidKey ? 'signature_mismatch' : 'invalid_secret' };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function sanitizeWebhookDetail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = redactMailText(raw)
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi, '$1?[REDACTED]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > 500 ? `${cleaned.slice(0, 497)}...` : cleaned;
}

export function extractResendWebhookDetail(data: Record<string, unknown> | null, status: MailWebhookStatus): string | null {
  if (!data) return null;
  if (status === 'bounced') {
    const bounce = asRecord(data.bounce);
    const parts = [
      typeof bounce?.type === 'string' ? bounce.type.trim() : '',
      typeof bounce?.subType === 'string' ? bounce.subType.trim() : '',
      typeof bounce?.message === 'string' ? bounce.message.trim() : '',
    ].filter(Boolean);
    return sanitizeWebhookDetail(parts.join(' · '));
  }
  if (status === 'failed') {
    const failed = asRecord(data.failed);
    const reason = typeof failed?.reason === 'string' ? failed.reason : '';
    return sanitizeWebhookDetail(reason);
  }
  if (status === 'complained') {
    const complaint = asRecord(data.complaint);
    const reason = typeof complaint?.reason === 'string' ? complaint.reason : '收件方标记为垃圾邮件';
    return sanitizeWebhookDetail(reason);
  }
  if (status === 'clicked') {
    const click = asRecord(data.click);
    const link = typeof click?.link === 'string' ? click.link : '';
    return sanitizeWebhookDetail(link ? `点击链接：${link}` : null);
  }
  return null;
}

export async function applyResendWebhookEvent(
  payload: unknown,
  svixId: string,
): Promise<{
  ok: true;
  ignored?: boolean;
  matched: boolean;
  updated: number;
  skippedDuplicate: number;
  status?: MailWebhookStatus;
}> {
  const root = asRecord(payload);
  const nextStatus = mapResendEventToWebhookStatus(root?.type);
  const data = asRecord(root?.data);
  const emailId = typeof data?.email_id === 'string' ? data.email_id.trim() : '';

  if (!nextStatus || !emailId) {
    return { ok: true, ignored: true, matched: false, updated: 0, skippedDuplicate: 0 };
  }

  const rows = await prisma.emailDeliveryLog.findMany({
    where: { providerMessageId: emailId },
    select: { id: true, webhookStatus: true, webhookEventId: true },
  });

  if (rows.length === 0) {
    return { ok: true, matched: false, updated: 0, skippedDuplicate: 0, status: nextStatus };
  }

  const detail = extractResendWebhookDetail(data, nextStatus);
  const now = new Date();
  let updated = 0;
  let skippedDuplicate = 0;

  for (const row of rows) {
    if (row.webhookEventId && row.webhookEventId === svixId) {
      skippedDuplicate += 1;
      continue;
    }
    if (!shouldApplyWebhookStatus(row.webhookStatus, nextStatus)) {
      continue;
    }
    await prisma.emailDeliveryLog.update({
      where: { id: row.id },
      data: {
        webhookStatus: nextStatus,
        webhookUpdatedAt: now,
        webhookEventId: svixId,
        ...(detail ? { webhookDetail: detail } : {}),
      },
    });
    updated += 1;
  }

  return { ok: true, matched: true, updated, skippedDuplicate, status: nextStatus };
}
