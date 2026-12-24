import { describe, expect, it } from 'vitest';
import {
  calculateCheckoutFeeAdjustments,
  calculateCheckoutSettlementAdjustments,
} from '@/lib/checkout-fees';

describe('generic checkout fee policy', () => {
  it('adds no merchant fees or shipping with public defaults', () => {
    expect(calculateCheckoutFeeAdjustments(100, true)).toEqual([]);
    const settled = calculateCheckoutSettlementAdjustments({
      netMerchandise: 100,
      isThirdPartyPayment: true,
      addressText: '江苏省南京市鼓楼区汉口路22号',
      items: [{ quantity: 1, shippingWeightKg: 1 }],
    });
    expect(settled.shipping.enabled).toBe(false);
    expect(settled.effectiveShippingFee).toBe(0);
    expect(settled.adjustments).toEqual([]);
  });

  it('calculates gross-up fee as round2(base / (1 - rate)) - base by default', () => {
    expect(calculateCheckoutFeeAdjustments(100, true, { platformRate: 0.1, transferFee: 0 })).toEqual([
      {
        type: 'platform_fee',
        label: '平台服务费',
        amount: 11.11,
        reason: '第三方平台 10%（总价 ÷ 0.90）',
      },
    ]);
    expect(calculateCheckoutFeeAdjustments(100, true, { platformRate: 0.02, transferFee: 0 })).toEqual([
      {
        type: 'platform_fee',
        label: '平台服务费',
        amount: 2.04,
        reason: '第三方平台 2%（总价 ÷ 0.98）',
      },
    ]);
  });

  it('supports additive mode and optional transfer fee when explicitly configured', () => {
    expect(calculateCheckoutFeeAdjustments(100, true, { platformRate: 0.1, platformFeeMode: 'additive', transferFee: 5 })).toEqual([
      { type: 'platform_fee', label: '平台服务费', amount: 10, reason: '第三方平台 10%' },
      { type: 'transfer_fee', label: '转账手续费', amount: 5 },
    ]);
  });

  it('includes shipping and manual shipping overrides in the gross-up platform fee base', () => {
    const policy = {
      platformRate: 0.02,
      platformFeeMode: 'gross_up' as const,
      transferFee: 0,
      shipping: {
        enabled: true,
        freeThreshold: 2000,
        halfRateThreshold: 500,
        halfRateMultiplier: 0.5,
        zones: {
          local_jzh: { label: '江浙沪', firstKgFee: 12, additionalKgFee: 3 },
          standard: { label: '普通跨省', firstKgFee: 20, additionalKgFee: 7 },
          remote: { label: '偏远地区', firstKgFee: 30, additionalKgFee: 14 },
        },
      },
    };

    const auto = calculateCheckoutSettlementAdjustments({
      netMerchandise: 100,
      isThirdPartyPayment: true,
      addressText: '江苏省南京市鼓楼区',
      items: [{ quantity: 1, shippingWeightKg: 0.5 }],
    }, policy);
    // (100 + 12) / 0.98 = 114.29 -> fee 2.29
    expect(auto.effectiveShippingFee).toBe(12);
    expect(auto.feeAdjustments[0].amount).toBe(2.29);

    const override = calculateCheckoutSettlementAdjustments({
      netMerchandise: 100,
      isThirdPartyPayment: true,
      addressText: '江苏省南京市鼓楼区',
      items: [{ quantity: 1, shippingWeightKg: 0.5 }],
      shippingFeeOverride: 25,
    }, policy);
    // (100 + 25) / 0.98 = 127.55 -> fee 2.55
    expect(override.effectiveShippingFee).toBe(25);
    expect(override.shippingAdjustment?.reason).toBe('人工调整');
    expect(override.feeAdjustments[0].amount).toBe(2.55);
  });
});
