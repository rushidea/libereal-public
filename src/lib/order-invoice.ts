import { normalizeOrderPaymentMethod } from '@/data/payment-methods';

export const CORPORATE_INVOICE_REMINDER =
  '请仔细核对发票抬头与组织机构代码（统一社会信用代码/税号），确保与单位财务开票信息完全一致；填写有误可能导致无法报销或开票延误。';

export function normalizeInvoiceTitle(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

export function normalizeInvoiceTaxId(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, '').toUpperCase() : '';
}

export function isValidInvoiceTaxId(normalized: string): boolean {
  if (!normalized || !/^[0-9A-Z-]+$/.test(normalized)) return false;
  if (normalized.startsWith('-') || normalized.endsWith('-') || normalized.includes('--')) return false;
  const bareLength = normalized.replace(/-/g, '').length;
  return bareLength >= 8 && bareLength <= 20;
}

export type CorporateInvoiceValidationResult =
  | { ok: true; invoiceTitle: string | null; invoiceTaxId: string | null }
  | { ok: false; field: 'invoiceTitle' | 'invoiceTaxId'; error: string };

export function validateCorporateInvoiceInput(input: {
  paymentMethod: unknown;
  invoiceTitle?: unknown;
  invoiceTaxId?: unknown;
  required?: boolean;
}): CorporateInvoiceValidationResult {
  if (normalizeOrderPaymentMethod(input.paymentMethod) !== 'bank_transfer') {
    return { ok: true, invoiceTitle: null, invoiceTaxId: null };
  }

  const title = normalizeInvoiceTitle(input.invoiceTitle);
  const taxId = normalizeInvoiceTaxId(input.invoiceTaxId);
  const required = input.required !== false;

  if (required && !title) {
    return { ok: false, field: 'invoiceTitle', error: '选择对公转账时请填写发票抬头' };
  }
  if (title && (title.length < 2 || title.length > 120)) {
    return { ok: false, field: 'invoiceTitle', error: '发票抬头长度应为 2 至 120 个字符' };
  }
  if (required && !taxId) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '选择对公转账时请填写组织机构代码（或统一社会信用代码/税号）',
    };
  }
  if (taxId && !isValidInvoiceTaxId(taxId)) {
    return {
      ok: false,
      field: 'invoiceTaxId',
      error: '组织机构代码格式无效，请填写 9 位组织机构代码或 18 位统一社会信用代码/税号',
    };
  }

  return {
    ok: true,
    invoiceTitle: title || null,
    invoiceTaxId: taxId || null,
  };
}
