import { formatOrderPaymentMethod, normalizeOrderPaymentMethod } from '@/data/payment-methods';

export const CORPORATE_INVOICE_REMINDER =
  '请仔细核对发票抬头与 18 位统一社会信用代码（税号），确保与单位财务开票信息完全一致；填写有误可能导致无法报销或开票延误。';

export const MAX_SAVED_INVOICE_PROFILES = 20;

export function normalizeInvoiceTitle(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

export function normalizeInvoiceTaxId(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, '').toUpperCase() : '';
}

const GB32100_TAX_ID_RE = /^[0-9A-HJ-NPQRTUWXY]{18}$/;
const GB32100_PREFIX_RE = /^(?:1[1239]|2[19]|3[1-59]|4[19]|5[1239]|6[129]|7[129]|8[19]|9[123]|A[19]|N[1239]|Y1)$/;
const GB32100_DIVISION_RE = /^(?:00|1[0-5]|2[1-3]|3[1-7]|4[1-6]|5[0-4]|6[1-5]|71|8[1-3])\d{4}$/;
const GB32100_CHARSET = '0123456789ABCDEFGHJKLMNPQRTUWXY';
const GB32100_WEIGHTS = [1, 3, 9, 27, 19, 26, 16, 17, 20, 29, 25, 13, 8, 24, 10, 30, 28] as const;

export function isValidInvoiceTaxId(normalized: string): boolean {
  return /^[0-9A-Z]{18}$/.test(normalized);
}

/**
 * Strictly validates an 18-character GB 32100-2015 Unified Social Credit Code
 * including registration authority/type prefix, GB/T 2260 division prefix,
 * excluded characters (I, O, Z, S, V), and its mod-31 check digit.
 */
export function isValidGb32100TaxId(raw: string): boolean {
  const clean = normalizeInvoiceTaxId(raw);
  if (!GB32100_TAX_ID_RE.test(clean)) return false;
  if (!GB32100_PREFIX_RE.test(clean.slice(0, 2))) return false;
  if (!GB32100_DIVISION_RE.test(clean.slice(2, 8))) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const idx = GB32100_CHARSET.indexOf(clean[i]);
    if (idx < 0) return false;
    sum += idx * GB32100_WEIGHTS[i];
  }
  const rem = 31 - (sum % 31);
  const expected = GB32100_CHARSET[rem === 31 ? 0 : rem];
  return expected === clean[17];
}

export function isFullyPaidByBluePointsOrder(input: {
  cashWalletCentsUsed?: number | null;
  totalYuan?: number | null;
  totalCents?: number | null;
}): boolean {
  const cashCents = Number(input.cashWalletCentsUsed ?? 0);
  if (!Number.isFinite(cashCents) || cashCents <= 0) return false;
  const totalCents = typeof input.totalCents === 'number'
    ? Math.round(input.totalCents)
    : typeof input.totalYuan === 'number'
      ? Math.round(input.totalYuan * 100)
      : null;
  return totalCents !== null && totalCents <= 0;
}

export function requiresOrderInvoice(input: {
  paymentMethod: unknown;
  fullyPaidByBluePoints?: boolean;
}): boolean {
  const normalized = normalizeOrderPaymentMethod(input.paymentMethod);
  if (!normalized) return false;
  if (input.fullyPaidByBluePoints) return false;
  return true;
}

export type InvoiceProfileFieldsValidationResult =
  | { ok: true; invoiceTitle: string; invoiceTaxId: string }
  | { ok: false; field: 'invoiceTitle' | 'invoiceTaxId'; error: string };

export function validateInvoiceProfileFields(input: {
  invoiceTitle?: unknown;
  invoiceTaxId?: unknown;
  strictGb32100?: boolean;
  missingTitleError?: string;
  missingTaxIdError?: string;
}): InvoiceProfileFieldsValidationResult {
  const title = normalizeInvoiceTitle(input.invoiceTitle);
  const taxId = normalizeInvoiceTaxId(input.invoiceTaxId);

  if (!title) {
    return {
      ok: false,
      field: 'invoiceTitle',
      error: input.missingTitleError ?? '请填写发票抬头',
    };
  }
  if (title.length < 2 || title.length > 120) {
    return { ok: false, field: 'invoiceTitle', error: '发票抬头长度应为 2 至 120 个字符' };
  }
  if (!taxId) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: input.missingTaxIdError ?? '请填写 18 位统一社会信用代码（税号）',
    };
  }
  if (!isValidInvoiceTaxId(taxId)) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '统一社会信用代码（税号）格式无效，请填写 18 位大写字母或数字',
    };
  }
  if (input.strictGb32100 && !isValidGb32100TaxId(taxId)) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '统一社会信用代码（税号）校验位无效，请核对 18 位 GB 32100 税号',
    };
  }

  return { ok: true, invoiceTitle: title, invoiceTaxId: taxId };
}

export type CorporateInvoiceValidationResult =
  | { ok: true; invoiceTitle: string | null; invoiceTaxId: string | null }
  | { ok: false; field: 'invoiceTitle' | 'invoiceTaxId'; error: string };

export function validateCorporateInvoiceInput(input: {
  paymentMethod: unknown;
  invoiceTitle?: unknown;
  invoiceTaxId?: unknown;
  required?: boolean;
  strictGb32100?: boolean;
  fullyPaidByBluePoints?: boolean;
}): CorporateInvoiceValidationResult {
  const normalizedMethod = normalizeOrderPaymentMethod(input.paymentMethod);
  if (!normalizedMethod || input.fullyPaidByBluePoints) {
    return { ok: true, invoiceTitle: null, invoiceTaxId: null };
  }

  const title = normalizeInvoiceTitle(input.invoiceTitle);
  const taxId = normalizeInvoiceTaxId(input.invoiceTaxId);
  const required = input.required !== false;
  const methodLabel = formatOrderPaymentMethod(normalizedMethod);

  if (required && !title) {
    return { ok: false, field: 'invoiceTitle', error: `选择${methodLabel}时请填写发票抬头` };
  }
  if (title && (title.length < 2 || title.length > 120)) {
    return { ok: false, field: 'invoiceTitle', error: '发票抬头长度应为 2 至 120 个字符' };
  }
  if (required && !taxId) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: `选择${methodLabel}时请填写 18 位统一社会信用代码（税号）`,
    };
  }
  if (taxId && !isValidInvoiceTaxId(taxId)) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '统一社会信用代码（税号）格式无效，请填写 18 位大写字母或数字',
    };
  }
  if (taxId && input.strictGb32100 && !isValidGb32100TaxId(taxId)) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '统一社会信用代码（税号）校验位无效，请核对 18 位 GB 32100 税号',
    };
  }

  return {
    ok: true,
    invoiceTitle: title || null,
    invoiceTaxId: taxId || null,
  };
}

type InvoiceProfileDelegateLike = {
  findFirst: (args: Record<string, unknown>) => Promise<{ id: string; isDefault: boolean } | null>;
  count?: (args: Record<string, unknown>) => Promise<number>;
  create: (args: Record<string, unknown>) => Promise<unknown>;
  update: (args: Record<string, unknown>) => Promise<unknown>;
  updateMany?: (args: Record<string, unknown>) => Promise<unknown>;
};

/**
 * Idempotently persists a validated customer invoice profile onto the user's account.
 * Safely no-ops when called against partial Prisma mocks in isolated route tests.
 */
export async function saveUserInvoiceProfileIfPresent(
  db: unknown,
  input: {
    userId?: string | null;
    invoiceTitle?: string | null;
    invoiceTaxId?: string | null;
    makeDefault?: boolean;
  },
): Promise<void> {
  const userId = typeof input.userId === 'string' ? input.userId.trim() : '';
  const title = normalizeInvoiceTitle(input.invoiceTitle);
  const taxId = normalizeInvoiceTaxId(input.invoiceTaxId);
  if (!userId || !title || !taxId || !isValidInvoiceTaxId(taxId)) return;

  const repo = (db as { invoiceProfile?: InvoiceProfileDelegateLike } | null | undefined)?.invoiceProfile;
  if (!repo || typeof repo.findFirst !== 'function' || typeof repo.create !== 'function' || typeof repo.update !== 'function') {
    return;
  }

  try {
    const existing = await repo.findFirst({
      where: { userId, title, taxId },
      select: { id: true, isDefault: true },
    });
    if (existing) {
      if (input.makeDefault && !existing.isDefault && typeof repo.updateMany === 'function') {
        await repo.updateMany({ where: { userId }, data: { isDefault: false } });
        await repo.update({ where: { id: existing.id }, data: { isDefault: true } });
      } else {
        await repo.update({ where: { id: existing.id }, data: { updatedAt: new Date() } });
      }
      return;
    }

    const totalCount = typeof repo.count === 'function'
      ? await repo.count({ where: { userId } })
      : 0;
    if (totalCount >= MAX_SAVED_INVOICE_PROFILES) return;

    const hasDefault = totalCount > 0
      ? Boolean(await repo.findFirst({ where: { userId, isDefault: true }, select: { id: true } }))
      : false;
    const shouldBeDefault = Boolean(input.makeDefault) || !hasDefault;
    if (shouldBeDefault && totalCount > 0 && typeof repo.updateMany === 'function') {
      await repo.updateMany({ where: { userId }, data: { isDefault: false } });
    }
    await repo.create({
      data: {
        userId,
        title,
        taxId,
        isDefault: shouldBeDefault,
      },
    });
  } catch {
    // Non-fatal on concurrent upsert collision; order creation itself remains authoritative.
  }
}
