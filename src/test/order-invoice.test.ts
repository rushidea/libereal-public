import { describe, expect, it } from 'vitest';
import {
  CORPORATE_INVOICE_REMINDER,
  isValidInvoiceTaxId,
  normalizeInvoiceTaxId,
  normalizeInvoiceTitle,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';

describe('order-invoice helper', () => {
  it('normalizes title whitespace and uppercase tax ID', () => {
    expect(normalizeInvoiceTitle('  合成   测试   大学  ')).toBe('合成 测试 大学');
    expect(normalizeInvoiceTaxId('  9132 0114 3392 9369 0a ')).toBe('91320114339293690A');
  });

  it('validates strictly 18-char unified social credit code and rejects legacy 9-char org codes', () => {
    expect(isValidInvoiceTaxId('91320114339293690A')).toBe(true);
    expect(isValidInvoiceTaxId('12100000400002145K')).toBe(true);
    expect(isValidInvoiceTaxId('12345678-9')).toBe(false);
    expect(isValidInvoiceTaxId('12345678X')).toBe(false);
    expect(isValidInvoiceTaxId('91320114339293690')).toBe(false);
    expect(isValidInvoiceTaxId('91320114339293690AA')).toBe(false);
    expect(isValidInvoiceTaxId('91320114-39293690A')).toBe(false);
    expect(isValidInvoiceTaxId('中文税号123456789012')).toBe(false);
  });

  it('requires valid title and taxId when paymentMethod is bank_transfer', () => {
    expect(CORPORATE_INVOICE_REMINDER).toContain('仔细核对');

    const missingTitle = validateCorporateInvoiceInput({
      paymentMethod: 'bank_transfer',
      invoiceTitle: '   ',
      invoiceTaxId: '91110000000000001X',
    });
    expect(missingTitle).toMatchObject({ ok: false, field: 'invoiceTitle' });

    const shortTitle = validateCorporateInvoiceInput({
      paymentMethod: 'bank_transfer',
      invoiceTitle: '甲',
      invoiceTaxId: '91110000000000001X',
    });
    expect(shortTitle).toMatchObject({ ok: false, field: 'invoiceTitle' });

    const missingTax = validateCorporateInvoiceInput({
      paymentMethod: '对公转账',
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '',
    });
    expect(missingTax).toMatchObject({ ok: false, field: 'invoiceTaxId' });

    const badTax = validateCorporateInvoiceInput({
      paymentMethod: 'corporate',
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '123',
    });
    expect(badTax).toMatchObject({ ok: false, field: 'invoiceTaxId' });

    const valid = validateCorporateInvoiceInput({
      paymentMethod: 'bank_transfer',
      invoiceTitle: ' 合成测试大学 ',
      invoiceTaxId: ' 91110000000000001x ',
    });
    expect(valid).toEqual({
      ok: true,
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '91110000000000001X',
    });
  });

  it('returns null fields for non-bank-transfer payment methods and supports optional mode', () => {
    expect(
      validateCorporateInvoiceInput({
        paymentMethod: 'alipay',
        invoiceTitle: '合成测试大学',
        invoiceTaxId: '91110000000000001X',
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });

    expect(
      validateCorporateInvoiceInput({
        paymentMethod: 'rjmart',
        invoiceTitle: '',
        invoiceTaxId: '',
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });

    expect(
      validateCorporateInvoiceInput({
        paymentMethod: 'bank_transfer',
        invoiceTitle: '',
        invoiceTaxId: '',
        required: false,
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });
  });
});
