import { describe, expect, it } from 'vitest';
import {
  CORPORATE_INVOICE_REMINDER,
  isFullyPaidByBluePointsOrder,
  isValidInvoiceTaxId,
  normalizeInvoiceTaxId,
  normalizeInvoiceTitle,
  requiresOrderInvoice,
  validateCorporateInvoiceInput,
} from '@/lib/order-invoice';

describe('order-invoice helper', () => {
  it('normalizes title whitespace and uppercase tax ID', () => {
    expect(normalizeInvoiceTitle('  合成   测试   大学  ')).toBe('合成 测试 大学');
    expect(normalizeInvoiceTaxId('  9100 0000 0000 0000 1a ')).toBe('91000000000000001A');
  });

  it('validates strictly 18-char unified social credit code and rejects legacy 9-char org codes', () => {
    expect(isValidInvoiceTaxId('91000000000000001A')).toBe(true);
    expect(isValidInvoiceTaxId('12100000400002145K')).toBe(true);
    expect(isValidInvoiceTaxId('12345678-9')).toBe(false);
    expect(isValidInvoiceTaxId('12345678X')).toBe(false);
    expect(isValidInvoiceTaxId('91000000000000001')).toBe(false);
    expect(isValidInvoiceTaxId('91000000000000001AA')).toBe(false);
    expect(isValidInvoiceTaxId('91320114-39293690A')).toBe(false);
    expect(isValidInvoiceTaxId('中文税号123456789012')).toBe(false);
  });

  it.each([
    ['bank_transfer', '对公转账'],
    ['rjmart', '锐竞'],
    ['casmart', '喀斯玛'],
    ['alipay', '支付宝'],
  ] as const)('requires valid title and taxId across payment method %s (%s)', (method, label) => {
    expect(CORPORATE_INVOICE_REMINDER).toContain('仔细核对');
    expect(requiresOrderInvoice({ paymentMethod: method })).toBe(true);

    const missingTitle = validateCorporateInvoiceInput({
      paymentMethod: method,
      invoiceTitle: '   ',
      invoiceTaxId: '91110000000000001X',
    });
    expect(missingTitle).toEqual({
      ok: false,
      field: 'invoiceTitle',
      error: `选择${label}时请填写发票抬头`,
    });

    const shortTitle = validateCorporateInvoiceInput({
      paymentMethod: method,
      invoiceTitle: '甲',
      invoiceTaxId: '91110000000000001X',
    });
    expect(shortTitle).toMatchObject({ ok: false, field: 'invoiceTitle' });

    const missingTax = validateCorporateInvoiceInput({
      paymentMethod: method,
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '',
    });
    expect(missingTax).toEqual({
      ok: false,
      field: 'invoiceTaxId',
      error: `选择${label}时请填写 18 位统一社会信用代码（税号）`,
    });

    const badTax = validateCorporateInvoiceInput({
      paymentMethod: method,
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '123',
    });
    expect(badTax).toMatchObject({ ok: false, field: 'invoiceTaxId' });

    const valid = validateCorporateInvoiceInput({
      paymentMethod: method,
      invoiceTitle: ' 合成测试大学 ',
      invoiceTaxId: ' 91110000000000001x ',
    });
    expect(valid).toEqual({
      ok: true,
      invoiceTitle: '合成测试大学',
      invoiceTaxId: '91110000000000001X',
    });
  });

  it('exempts orders fully paid by Blue Points and supports optional mode', () => {
    expect(isFullyPaidByBluePointsOrder({ cashWalletCentsUsed: 10000, totalYuan: 0 })).toBe(true);
    expect(isFullyPaidByBluePointsOrder({ cashWalletCentsUsed: 5000, totalYuan: 50 })).toBe(false);
    expect(isFullyPaidByBluePointsOrder({ cashWalletCentsUsed: 0, totalYuan: 0 })).toBe(false);
    expect(requiresOrderInvoice({ paymentMethod: 'alipay', fullyPaidByBluePoints: true })).toBe(false);

    expect(
      validateCorporateInvoiceInput({
        paymentMethod: 'alipay',
        invoiceTitle: '已保存但不应写入全额蓝分单的抬头',
        invoiceTaxId: '91110000000000001X',
        fullyPaidByBluePoints: true,
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });

    expect(
      validateCorporateInvoiceInput({
        paymentMethod: '',
        invoiceTitle: '',
        invoiceTaxId: '',
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });

    expect(
      validateCorporateInvoiceInput({
        paymentMethod: 'rjmart',
        invoiceTitle: '',
        invoiceTaxId: '',
        required: false,
      }),
    ).toEqual({ ok: true, invoiceTitle: null, invoiceTaxId: null });
  });
});
