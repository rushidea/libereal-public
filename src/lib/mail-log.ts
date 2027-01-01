import { prisma } from '@/lib/prisma';

export const MAIL_EVENT_TYPES = [
  'admin.inquiry_created',
  'admin.order_created',
  'admin.organization_created',
  'admin.organization_renamed',
  'organization.member_exit_requested',
  'auth.password_reset',
  'auth.registration_email_code',
  'account.email_bind_code',
  'security.step_up_email_code',
  'quote.published',
  'order.quote_sent',
  'order.accepted',
  'finance.credit_overdue_reminder',
  'business_letter.dispatched',
  'task.email_send',
  'system.generic',
] as const;

export type MailEventType = (typeof MAIL_EVENT_TYPES)[number];

export const MAIL_EVENT_LABELS: Record<MailEventType, string> = {
  'admin.inquiry_created': '新询价管理员提醒',
  'admin.order_created': '新订单管理员提醒',
  'admin.organization_created': '新组织申请管理员提醒',
  'admin.organization_renamed': '组织改名申请管理员提醒',
  'organization.member_exit_requested': '成员退出组织审核提醒',
  'auth.password_reset': '密码重置邮件',
  'auth.registration_email_code': '注册邮箱验证码',
  'account.email_bind_code': '绑定邮箱验证码',
  'security.step_up_email_code': '安全二次校验验证码',
  'quote.published': '询价报价发布通知',
  'order.quote_sent': '订单报价付款通知',
  'order.accepted': '订单确认通知',
  'finance.credit_overdue_reminder': '应付款逾期催办',
  'business_letter.dispatched': '商务信函发送',
  'task.email_send': '后台邮件任务',
  'system.generic': '其他系统邮件',
};

export const SENSITIVE_MAIL_EVENT_TYPES = new Set<string>([
  'auth.password_reset',
  'auth.registration_email_code',
  'account.email_bind_code',
  'security.step_up_email_code',
]);

export type MailDeliveryLogStatus = 'accepted' | 'failed' | 'skipped' | 'unknown';
export type MailDeliveryChannel = 'system' | 'business_letter';
export type MailTriggerMode = 'sync' | 'background_async' | 'worker_task';

export type MailTraceContext = {
  eventType?: MailEventType | string;
  channel?: MailDeliveryChannel;
  triggerMode?: MailTriggerMode;
  targetType?: string | null;
  targetId?: string | null;
  taskId?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  isSensitive?: boolean;
  redactedPreview?: string | null;
  metadata?: Record<string, unknown> | null;
};

export type EmailDeliveryLogInput = {
  provider: string;
  status?: MailDeliveryLogStatus;
  ok?: boolean;
  skipped?: boolean;
  deliveryState?: string | null;
  fromAddress?: string | null;
  recipients: string[];
  replyTo?: string | null;
  subject: string;
  text?: string;
  idempotencyKey?: string | null;
  providerMessageId?: string | null;
  httpStatus?: number | null;
  latencyMs?: number | null;
  errorMessage?: string | null;
  trace?: MailTraceContext;
};

export function getMailEventLabel(eventType: string): string {
  return (MAIL_EVENT_LABELS as Record<string, string>)[eventType] ?? eventType;
}

export function deriveDeliveryLogStatus(result: {
  ok: boolean;
  skipped?: boolean;
  deliveryState?: string | null;
}): MailDeliveryLogStatus {
  if (result.skipped) return 'skipped';
  if (result.deliveryState === 'unknown') return 'unknown';
  if (result.ok) return 'accepted';
  return 'failed';
}

function sensitivePlaceholder(eventType: string): string {
  if (eventType === 'auth.password_reset') return '已发送密码重置链接（敏感链接已脱敏）';
  if (
    eventType === 'auth.registration_email_code'
    || eventType === 'account.email_bind_code'
    || eventType === 'security.step_up_email_code'
  ) {
    return '已发送邮箱验证码（验证码已脱敏）';
  }
  return '敏感邮件正文已脱敏保护';
}

export function redactMailText(value: string): string {
  return value
    .replace(/([?&](?:token|code|secret|key|signature)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\bre_[A-Za-z0-9_]{8,}\b/g, 're_[REDACTED]')
    .replace(/(验证码[：:\s]*)\d{4,8}/g, '$1[REDACTED]');
}

export function buildSafeBodyPreview(
  text: string | undefined,
  isSensitive: boolean,
  eventType: string,
  customRedactedPreview?: string | null,
): string | null {
  if (isSensitive || SENSITIVE_MAIL_EVENT_TYPES.has(eventType)) {
    const safeCustom = customRedactedPreview?.trim();
    if (safeCustom) return redactMailText(safeCustom).slice(0, 500);
    return sensitivePlaceholder(eventType);
  }
  if (!text) return null;
  const cleaned = redactMailText(text).replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 500 ? `${cleaned.slice(0, 497)}...` : cleaned;
}

export function sanitizeMailError(error: string | undefined | null): string | null {
  if (!error) return null;
  const cleaned = redactMailText(String(error)).replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > 1000 ? `${cleaned.slice(0, 997)}...` : cleaned;
}

function normalizeRecipientList(list: string[]): string[] {
  return list.map((item) => item.trim()).filter(Boolean);
}

function serializeMetadata(metadata: Record<string, unknown> | null | undefined, isSensitive: boolean): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  try {
    if (!isSensitive) return JSON.stringify(metadata);
    const safe: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(metadata)) {
      if (/(token|code|secret|password|key|reseturl|html|text)/i.test(k)) continue;
      safe[k] = typeof v === 'string' ? redactMailText(v).slice(0, 300) : v;
    }
    return Object.keys(safe).length > 0 ? JSON.stringify(safe) : null;
  } catch {
    return null;
  }
}

export async function recordEmailDeliveryLog(input: EmailDeliveryLogInput): Promise<void> {
  try {
    const model = (prisma as unknown as {
      emailDeliveryLog?: { create?: (args: { data: Record<string, unknown> }) => Promise<unknown> };
    })?.emailDeliveryLog;
    if (!model || typeof model.create !== 'function') return;

    const trace = input.trace;
    const eventType = (trace?.eventType?.trim() || 'system.generic').slice(0, 120);
    const isSensitive = Boolean(trace?.isSensitive || SENSITIVE_MAIL_EVENT_TYPES.has(eventType));
    const recipients = normalizeRecipientList(input.recipients);
    const recipientSearch = recipients.map((r) => r.toLowerCase()).join(',');
    const status = input.status ?? deriveDeliveryLogStatus({
      ok: Boolean(input.ok),
      skipped: input.skipped,
      deliveryState: input.deliveryState,
    });

    await model.create({
      data: {
        eventType,
        channel: trace?.channel === 'business_letter' ? 'business_letter' : 'system',
        triggerMode: trace?.triggerMode ?? 'sync',
        provider: input.provider || 'unknown',
        status,
        deliveryState: input.deliveryState ?? null,
        fromAddress: input.fromAddress?.trim() || null,
        recipients: JSON.stringify(recipients),
        recipientSearch,
        replyTo: input.replyTo?.trim() || null,
        subject: (input.subject || '').slice(0, 500),
        bodyPreview: buildSafeBodyPreview(input.text, isSensitive, eventType, trace?.redactedPreview),
        isSensitive,
        targetType: trace?.targetType?.trim() || null,
        targetId: trace?.targetId?.trim() || null,
        taskId: trace?.taskId?.trim() || null,
        actorId: trace?.actorId?.trim() || null,
        actorEmail: trace?.actorEmail?.trim() || null,
        idempotencyKey: input.idempotencyKey?.trim() || null,
        providerMessageId: input.providerMessageId?.trim() || null,
        httpStatus: typeof input.httpStatus === 'number' && Number.isFinite(input.httpStatus) ? Math.trunc(input.httpStatus) : null,
        latencyMs: typeof input.latencyMs === 'number' && Number.isFinite(input.latencyMs) ? Math.max(0, Math.round(input.latencyMs)) : null,
        errorMessage: sanitizeMailError(input.errorMessage),
        metadata: serializeMetadata(trace?.metadata, isSensitive),
      },
    });
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[mail-log] failed to persist EmailDeliveryLog:', error instanceof Error ? error.message : 'unknown');
    }
  }
}

export async function enrichEmailDeliveryLogByIdempotencyKey(
  idempotencyKey: string,
  patch: { targetType?: string | null; targetId?: string | null; actorId?: string | null; actorEmail?: string | null; taskId?: string | null },
): Promise<void> {
  try {
    const model = (prisma as unknown as {
      emailDeliveryLog?: {
        updateMany?: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<unknown>;
      };
    })?.emailDeliveryLog;
    if (!model || typeof model.updateMany !== 'function') return;

    const data: Record<string, unknown> = {};
    if (patch.targetType !== undefined) data.targetType = patch.targetType;
    if (patch.targetId !== undefined) data.targetId = patch.targetId;
    if (patch.actorId !== undefined) data.actorId = patch.actorId;
    if (patch.actorEmail !== undefined) data.actorEmail = patch.actorEmail;
    if (patch.taskId !== undefined) data.taskId = patch.taskId;
    if (Object.keys(data).length === 0) return;

    await model.updateMany({ where: { idempotencyKey }, data });
  } catch {
    // Fault-isolated: never block business letter dispatch or DB-less unit tests.
  }
}
