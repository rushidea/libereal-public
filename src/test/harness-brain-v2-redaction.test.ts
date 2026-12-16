import { describe, expect, it } from 'vitest';
import { brainV2Privacy, redactBrainV2 } from '@/lib/harness-tools/brain-v2-redaction';

describe('Harness Brain V2 redaction', () => {
  it('omits nested credentials, sessions, MFA, gateway keys and bank identifiers', () => {
    const secret = 'synthetic-do-not-return';
    const concealed = {
      passwordHash: secret + '-password', api_key: secret + '-api-key', serviceToken: secret + '-service',
      tokenSha256: secret + '-hash', refresh_token: secret + '-refresh', SetCookie: secret + '-cookie',
      userSession: { data: secret + '-session' }, MFARecoveryCodes: [secret + '-code'],
      webAuthn: { credentialId: secret + '-credential' }, gateway: { adminPrivateKey: secret + '-private' },
      paymentGateway: { setting: secret + '-payment-gateway' },
      bankAccount: secret + '-bank', account_number: secret + '-account', IBAN: secret + '-iban',
    };
    const data = { records: [{ nested: [{ ...concealed, company: 'Synthetic Company' }] }],
      metadata: JSON.stringify({ ...concealed, wholesalePrice: 24.95 }),
      note: 'The echoed value is ' + concealed.serviceToken };
    const redacted = redactBrainV2(data);
    expect(redacted).toEqual({
      records: [{ nested: [{ gateway: {}, company: 'Synthetic Company' }] }],
      metadata: '{"gateway":{},"wholesalePrice":24.95}',
      note: 'The echoed value is [REDACTED]',
    });
    expect(JSON.stringify(redacted)).not.toContain(secret);
  });

  it('removes embedded credentials and card numbers without removing business text or version digests', () => {
    const values = [
      '1234567890123456', '3782 822463 10005 0000', '1000-0000-0000-0000-123',
      'abc-unsafe-key', 'synthetic-session-value', 'aKeyValueThatMustBeHidden',
      'eyJabcdefgh.eyJabcdefgh.signature', '-----BEGIN PRIVATE KEY-----\nSYNTHETIC\n-----END PRIVATE KEY-----',
    ];
    const digest = 'abcdef1234567890123456ab'.padEnd(64, 'b');
    const result = redactBrainV2({
      customerFeedback: '客户原文。' + values[0] + '  合格包装 ' + values[1] + '，' + values[2] + '。请保留这句。',
      notes: 'Supplier note API_KEY=' + values[3] + ' and session_id: ' + values[4] + ' remain here.',
      reference: 'Authorization: Bearer ' + values[6] + ' and ' + values[5] + '\n' + values[7],
      digest,
    }, [values[5]]);
    const serialized = JSON.stringify(result, (key, value: unknown) => key === 'digest' ? undefined : value);
    for (const value of values) expect(serialized).not.toContain(value);
    expect(result).toMatchObject({ digest });
    for (const phrase of ['客户原文。', '合格包装', '请保留这句。', 'Supplier note', 'remain here.']) {
      expect(serialized).toContain(phrase);
    }
  });

  it('redacts Chinese keys, numeric cards and complete card groups after a label', () => {
    const value = redactBrainV2({
      客户: { 联系人: '合成客户', '登录密码': 'synthetic-chinese-password', 系统密钥: 'synthetic-chinese-key' },
      nested: JSON.stringify([{ 供应商: '合成供应商', '银 行 卡 号': 'synthetic-chinese-card',
        发票信息: '{"银行卡号":9999999999999999999,"本次报价":500}' }]),
      structured: { cardLikeValue: 1234567890123456, fifteenDigits: 378282246310005,
        bigValue: BigInt('9999999999999999999'), normalPrice: 1488 },
      original: '银行卡号： 1234  5678 9012 3456。信用卡号: 3782 822463 10005。请保留到货日期。',
    });
    expect(value).toMatchObject({
      客户: { 联系人: '合成客户' },
      structured: { cardLikeValue: '[REDACTED]', fifteenDigits: '[REDACTED]', bigValue: '[REDACTED]', normalPrice: 1488 },
    });
    const serialized = JSON.stringify(value);
    expect(serialized).toContain('合成供应商');
    expect(serialized).toContain('本次报价');
    expect(serialized).toContain('请保留到货日期');
    expect(serialized).not.toMatch(/synthetic-chinese|登录密码|系统密钥|银 行 卡 号|9999999999999999999|10000000000000000000|1234567890123456|378282246310005|5678 9012 3456|822463 10005/);
  });

  it('separates neighboring card numbers from dates and ordinary evidence digests', () => {
    const digest = 'abcd1234567890123456ef'.padEnd(64, 'e');
    expect(redactBrainV2({
      continuousWithDate: '请核对 1234567890123456 2026-12-12 到账',
      adjacent: '请核对 1234567890123456 9876543210987654321 到账',
      grouped: '请核对 1111 2222 3333 4444 5555 6666 7777 8888 到账',
      groupedWithDate: '请核对 1234 5678 9012 3456 2026-12-12 到账',
      fifteenWithDate: '请核对 3782 822463 10005 2026-12-12 到账',
      dateBeforeGroup: '2026-12-12 1234 5678 9012 3456 到账',
      shortFirstGroupOfNextCard: '请核对 1234 5678 9012 3456 56 7890 1234 567890 到账',
      dateInsideGroup: '请核对 1234 2026-12-12 3456 到账',
      ambiguousDate: '请核对 2026-12-12 1234 5678 到账',
      evidence: '书证摘要 ' + digest,
    })).toEqual({
      continuousWithDate: '请核对 [REDACTED] 2026-12-12 到账',
      adjacent: '请核对 [REDACTED] 到账',
      grouped: '请核对 [REDACTED] 到账',
      groupedWithDate: '请核对 [REDACTED] 2026-12-12 到账',
      fifteenWithDate: '请核对 [REDACTED] 2026-12-12 到账',
      dateBeforeGroup: '2026-12-12 [REDACTED] 到账',
      shortFirstGroupOfNextCard: '请核对 [REDACTED] 到账',
      dateInsideGroup: '请核对 [REDACTED] 到账',
      ambiguousDate: '请核对 [REDACTED] 到账',
      evidence: '书证摘要 ' + digest,
    });
  });

  it('redacts unqualified Chinese key and passphrase labels in business text', () => {
    expect(redactBrainV2('采购备注。密钥：synthetic-key；口令：synthetic-passphrase。请保留交付日期。'))
      .toBe('采购备注。[REDACTED]；[REDACTED]。请保留交付日期。');
  });

  it('preserves business contacts, pricing, procurement, fulfillment and financial records', () => {
    const business = {
      ...brainV2Privacy('business_sensitive', 'customer_contact', 'procurement', 'finance'),
      customer: { name: 'Synthetic Contact', institution: 'Synthetic Laboratory', phone: '010-5550123' },
      line: { catalogNumber: 'SYNTH-202611-001', unitPrice: 125.25, discountRate: 0.8, inventory: 14 },
      originalInquiry: '请按周四上午到货报价。', supplierWrittenQuote: 'Supplier quoted 125.25 CNY including tax.',
      supplier: { email: 'supplier@example.invalid', sourceReference: 'https://supplier.example.invalid/contact' },
      ledger: { procurementStatus: 'in_progress', afterSaleReport: '破损一件', trackingNumber: 'SYNTH-CARRIER-2345',
        receivableAmountCents: 123_456, purchaseCostCents: 100_000, freightTerms: '送货到单位' },
    };
    expect(redactBrainV2(business)).toEqual(business);
    expect(redactBrainV2(brainV2Privacy('public', 'catalog'))).toEqual({ sensitivity: 'public', privacyCategories: ['catalog'] });
  });
});
