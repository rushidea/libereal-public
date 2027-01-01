import { isPostDeliveryPaymentMethod } from '@/data/payment-methods';
import { identityRequiresAdvisor } from '@/lib/identity-options';

export const KYC_CONSENT_VERSION = '2026-12-24.1';
export const DEFAULT_KYC_CREDIT_ORDER_THRESHOLD_YUAN = 1000;
export const DEFAULT_KYC_IMAGE_RETENTION_DAYS = 7;
export const KYC_PENDING_FALLBACK_RETENTION_DAYS = 30;
export const KYC_CAPTURE_SESSION_TTL_MINUTES = 15;
// 内置规则（仅后端校验，不在前台页面或面向用户的接口中展示数字）
export const KYC_POST_DELIVERY_ORDER_TRIGGER = 3;
export const KYC_STUDENT_RENEWAL_MONTHS = 24;
export const KYC_STAFF_RENEWAL_MONTHS = 36;

export const KYC_DOC_TYPES = [
  { value: 'student_id', label: '研究生证 / 学生证' },
  { value: 'faculty_id', label: '教师证 / 导师工作证' },
  { value: 'work_badge', label: '单位工作证 / 胸牌' },
  { value: 'campus_card', label: '校园卡 / 科研院所出入证' },
] as const;

export type KycDocType = (typeof KYC_DOC_TYPES)[number]['value'];
export type KycStatus = 'none' | 'pending' | 'approved' | 'rejected';

const KYC_DOC_LABEL_MAP: Record<string, string> = Object.fromEntries(
  KYC_DOC_TYPES.map((item) => [item.value, item.label]),
);

export function isValidKycDocType(value: unknown): value is KycDocType {
  return typeof value === 'string' && value in KYC_DOC_LABEL_MAP;
}

export function getKycDocTypeLabel(docType: string | null | undefined): string {
  if (!docType) return '未提交';
  return KYC_DOC_LABEL_MAP[docType] ?? docType;
}

export function normalizeKycStatus(value: string | null | undefined): KycStatus {
  if (value === 'pending' || value === 'approved' || value === 'rejected') return value;
  return 'none';
}

export function getKycCreditOrderThresholdYuan(): number {
  const raw = Number(process.env.KYC_CREDIT_ORDER_THRESHOLD_YUAN);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return DEFAULT_KYC_CREDIT_ORDER_THRESHOLD_YUAN;
}

export function getKycImageRetentionDays(): number {
  const raw = Number(process.env.KYC_IMAGE_RETENTION_DAYS);
  if (Number.isInteger(raw) && raw >= 1 && raw <= 30) return raw;
  return DEFAULT_KYC_IMAGE_RETENTION_DAYS;
}

export type KycRenewalProfile = {
  kycDocType?: string | null;
  userIdentity?: string | null;
};

export function isStudentKycProfile(profile: KycRenewalProfile): boolean {
  return profile.kycDocType === 'student_id' || identityRequiresAdvisor(profile.userIdentity);
}

export function getKycRenewalMonths(profile: KycRenewalProfile): 24 | 36 {
  return isStudentKycProfile(profile) ? KYC_STUDENT_RENEWAL_MONTHS : KYC_STAFF_RENEWAL_MONTHS;
}

function addUtcMonths(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const targetYear = year + Math.floor((month + months) / 12);
  const targetMonth = (month + months) % 12;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(
    targetYear,
    targetMonth,
    Math.min(day, lastDayOfTargetMonth),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  ));
}

function parseValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getKycExpiresAt(
  verifiedAt: Date | string | null | undefined,
  profile: KycRenewalProfile,
): Date | null {
  const parsed = parseValidDate(verifiedAt);
  if (!parsed) return null;
  return addUtcMonths(parsed, getKycRenewalMonths(profile));
}

export function isKycApprovalExpired(
  verifiedAt: Date | string | null | undefined,
  profile: KycRenewalProfile & { now?: Date },
): boolean {
  const expiresAt = getKycExpiresAt(verifiedAt, profile);
  if (!expiresAt) return false;
  return (profile.now ?? new Date()).getTime() >= expiresAt.getTime();
}

export function resolveEffectiveKycStatus(input: {
  kycStatus?: string | null;
  kycVerifiedAt?: Date | string | null;
  kycDocType?: string | null;
  userIdentity?: string | null;
  now?: Date;
}): { status: KycStatus; expired: boolean } {
  const raw = normalizeKycStatus(input.kycStatus);
  if (raw === 'approved' && isKycApprovalExpired(input.kycVerifiedAt, {
    kycDocType: input.kycDocType,
    userIdentity: input.userIdentity,
    now: input.now,
  })) {
    return { status: 'none', expired: true };
  }
  return { status: raw, expired: false };
}

export function isCreditOrderKycDueByCount(priorValidOrderCount: number): boolean {
  const safePrior = Number.isFinite(priorValidOrderCount) ? Math.max(0, Math.floor(priorValidOrderCount)) : 0;
  return safePrior + 1 >= KYC_POST_DELIVERY_ORDER_TRIGGER;
}

export async function countUserValidOrdersForKyc(
  db: {
    order: {
      count: (args: {
        where: {
          archivedAt: null;
          status: { notIn: string[] };
          customerId?: string;
          OR?: Array<{ customerId: string } | { customerId: null; email: string }>;
        };
      }) => Promise<number>;
    };
  },
  userId: string,
  userEmail?: string | null,
): Promise<number> {
  const normalizedEmail = userEmail?.trim().toLowerCase() || '';
  return db.order.count({
    where: {
      archivedAt: null,
      status: { notIn: ['cancelled', 'closed'] },
      ...(normalizedEmail
        ? { OR: [{ customerId: userId }, { customerId: null, email: normalizedEmail }] }
        : { customerId: userId }),
    },
  });
}

export function evaluateOrderKycRequirement(input: {
  userKycStatus?: string | null;
  userKycVerifiedAt?: Date | string | null;
  userKycDocType?: string | null;
  userIdentity?: string | null;
  paymentMethod: unknown;
  priorValidOrderCount?: number;
  orderTotalYuan?: number;
  thresholdYuan?: number;
  now?: Date;
}): {
  required: boolean;
  reason?: 'credit_order_threshold';
  thresholdYuan: number;
  kycStatus: KycStatus;
  expired: boolean;
  message?: string;
} {
  const thresholdYuan = input.thresholdYuan ?? getKycCreditOrderThresholdYuan();
  const effective = resolveEffectiveKycStatus({
    kycStatus: input.userKycStatus,
    kycVerifiedAt: input.userKycVerifiedAt,
    kycDocType: input.userKycDocType,
    userIdentity: input.userIdentity,
    now: input.now,
  });

  if (!isPostDeliveryPaymentMethod(input.paymentMethod)) {
    return { required: false, thresholdYuan, kycStatus: effective.status, expired: effective.expired };
  }
  if (effective.status === 'approved') {
    return { required: false, thresholdYuan, kycStatus: effective.status, expired: false };
  }
  if (!isCreditOrderKycDueByCount(input.priorValidOrderCount ?? 0)) {
    return { required: false, thresholdYuan, kycStatus: effective.status, expired: effective.expired };
  }

  const message = effective.status === 'pending'
    ? '您的身份认证正在审核中；审核通过后即可正常使用先货后款或授信方式提交订单，您也可以改用支付宝支付。'
    : effective.expired
      ? '当前授信超限，您的身份认证已到期，请重新完成一次身份认证后再提交本单（或改用支付宝支付）。'
      : '当前授信超限，请先完成一次身份认证（或改用支付宝支付）。';

  return {
    required: true,
    reason: 'credit_order_threshold',
    thresholdYuan,
    kycStatus: effective.status,
    expired: effective.expired,
    message,
  };
}

export function maskDisplayName(name: string | null | undefined, email: string | null | undefined): string {
  const trimmed = name?.trim();
  if (trimmed) {
    if (trimmed.length === 1) return trimmed;
    if (trimmed.length === 2) return `${trimmed[0]}*`;
    return `${trimmed[0]}${'*'.repeat(Math.min(trimmed.length - 2, 3))}${trimmed[trimmed.length - 1]}`;
  }
  const local = email?.split('@')[0]?.trim() ?? '';
  if (!local) return '当前用户';
  return local.length <= 2 ? `${local[0]}*` : `${local.slice(0, 2)}***`;
}
