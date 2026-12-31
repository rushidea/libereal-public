import { isPostDeliveryPaymentMethod } from '@/data/payment-methods';

export const KYC_CONSENT_VERSION = '2026-12-24.1';
export const DEFAULT_KYC_CREDIT_ORDER_THRESHOLD_YUAN = 1000;
export const DEFAULT_KYC_IMAGE_RETENTION_DAYS = 7;
export const KYC_PENDING_FALLBACK_RETENTION_DAYS = 30;
export const KYC_CAPTURE_SESSION_TTL_MINUTES = 15;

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

export function evaluateOrderKycRequirement(input: {
  userKycStatus?: string | null;
  paymentMethod: unknown;
  orderTotalYuan: number;
  thresholdYuan?: number;
}): {
  required: boolean;
  reason?: 'credit_order_threshold';
  thresholdYuan: number;
  kycStatus: KycStatus;
  message?: string;
} {
  const thresholdYuan = input.thresholdYuan ?? getKycCreditOrderThresholdYuan();
  const kycStatus = normalizeKycStatus(input.userKycStatus);

  if (!isPostDeliveryPaymentMethod(input.paymentMethod)) {
    return { required: false, thresholdYuan, kycStatus };
  }
  if (!Number.isFinite(input.orderTotalYuan) || input.orderTotalYuan <= thresholdYuan) {
    return { required: false, thresholdYuan, kycStatus };
  }
  if (kycStatus === 'approved') {
    return { required: false, thresholdYuan, kycStatus };
  }

  const message = kycStatus === 'pending'
    ? `您的科研证件实拍正在审核中；审核通过后即可使用先货后款/授信方式提交超 ¥${thresholdYuan} 订单，您也可改选支付宝先付。`
    : `先货后款/授信方式下单金额超出 ¥${thresholdYuan} 时，需先完成一次现场实拍证件身份认证（或改选支付宝先付）。`;

  return {
    required: true,
    reason: 'credit_order_threshold',
    thresholdYuan,
    kycStatus,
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
