import { describe, expect, it } from 'vitest';
import {
  calculateShippingQuote,
  detectShippingZone,
  estimateItemShippingWeightKg,
  estimateOrderShippingWeight,
  isColdChainStorageTemp,
  type CheckoutShippingPolicy,
} from '@/lib/checkout-shipping';

const TEST_POLICY: CheckoutShippingPolicy = {
  enabled: true,
  freeThreshold: 2000,
  halfRateThreshold: 500,
  halfRateMultiplier: 0.5,
  zones: {
    local_jzh: { label: '江浙沪', firstKgFee: 12, additionalKgFee: 3 },
    standard: { label: '普通跨省', firstKgFee: 20, additionalKgFee: 7 },
    remote: { label: '偏远地区', firstKgFee: 30, additionalKgFee: 14 },
  },
};

describe('detectShippingZone', () => {
  it('classifies local JZH, standard cross-province, and remote provinces', () => {
    expect(detectShippingZone('江苏省南京市鼓楼区汉口路22号')).toEqual({ zone: 'local_jzh', recognized: true });
    expect(detectShippingZone('浙江省杭州市西湖区浙大路38号')).toEqual({ zone: 'local_jzh', recognized: true });
    expect(detectShippingZone('上海市浦东新区张江高科技园区')).toEqual({ zone: 'local_jzh', recognized: true });
    expect(detectShippingZone('北京市海淀区学院路1号')).toEqual({ zone: 'standard', recognized: true });
    expect(detectShippingZone('广东省广州市天河区中山大道西')).toEqual({ zone: 'standard', recognized: true });
    expect(detectShippingZone('新疆乌鲁木齐市天山区解放北路')).toEqual({ zone: 'remote', recognized: true });
    expect(detectShippingZone('西藏拉萨市城关区北京中路')).toEqual({ zone: 'remote', recognized: true });
    expect(detectShippingZone('内蒙古呼和浩特市赛罕区')).toEqual({ zone: 'remote', recognized: true });
    expect(detectShippingZone('甘肃省兰州市城关区')).toEqual({ zone: 'remote', recognized: true });
    expect(detectShippingZone('海南省海口市美兰区')).toEqual({ zone: 'remote', recognized: true });
  });

  it('avoids false positives from road names referencing other cities', () => {
    expect(detectShippingZone('北京市海淀区南京路10号')).toEqual({ zone: 'standard', recognized: true });
    expect(detectShippingZone('湖北省武汉市江岸区上海街88号')).toEqual({ zone: 'standard', recognized: true });
    expect(detectShippingZone('新疆乌鲁木齐市江苏东路')).toEqual({ zone: 'remote', recognized: true });
  });

  it('supports city fallback and defaults empty/unknown addresses to standard', () => {
    expect(detectShippingZone('苏州市工业园区星湖街')).toEqual({ zone: 'local_jzh', recognized: true });
    expect(detectShippingZone('乌鲁木齐高新区')).toEqual({ zone: 'remote', recognized: true });
    expect(detectShippingZone('')).toEqual({ zone: 'standard', recognized: false });
    expect(detectShippingZone('未知园区3栋')).toEqual({ zone: 'standard', recognized: false });
  });
});

describe('shipping weight estimation', () => {
  it('prefers explicit shippingWeightKg over spec and category fallbacks', () => {
    expect(estimateItemShippingWeightKg({
      quantity: 1,
      shippingWeightKg: 1.75,
      spec: '500mL×6',
      category: '一抗',
    })).toEqual({ unitWeightKg: 1.75, estimated: false });
  });

  it('parses volumes, masses, and multipliers from spec strings', () => {
    // 500mL * 6 = 3L -> 3 * 1.15 + 0.08 = 3.53kg
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '500mL×6' }).unitWeightKg).toBe(3.53);
    // 2.5L -> 2.5 * 1.15 + 0.08 = 2.955kg
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '2.5L' }).unitWeightKg).toBe(2.955);
    // 500g * 2 = 1kg -> 1 + 0.12 = 1.12kg
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '500g*2' }).unitWeightKg).toBe(1.12);
    // 25kg -> 25 + 0.12 = 25.12kg
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '25kg' }).unitWeightKg).toBe(25.12);
    // micro-volumes fall through to category defaults
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '100uL', category: '一抗' }).unitWeightKg).toBe(0.1);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '50mg', category: 'ELISA试剂盒' }).unitWeightKg).toBe(0.35);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '1箱', packageType: 'case' }).unitWeightKg).toBe(3);
    // implausible multipliers and sanity caps fall through to category defaults
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '200×100mL', category: '化学试剂' }).unitWeightKg).toBe(0.2);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '100L', category: '化学试剂' }).unitWeightKg).toBe(0.2);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '80kg', category: '化学试剂' }).unitWeightKg).toBe(0.2);
  });

  it('never parses weights from product names (e.g. fluorophores, genes, mutations, catalog numbers)', () => {
    const asp3144 = {
      quantity: 1,
      name: 'Mouse monoclonal antibody to GFP-tag AF405 labeled',
      spec: '支',
      category: '一抗',
      storageTemp: 'Shipped at 4°C. Upon delivery aliquot and store at -20°C for one year.',
    };
    expect(estimateItemShippingWeightKg(asp3144)).toEqual({ unitWeightKg: 0.1, estimated: true });

    const quote = calculateShippingQuote({
      netMerchandise: 1000,
      addressText: '江苏省南京市鼓楼区汉口路22号',
      items: [asp3144],
    }, TEST_POLICY);
    expect(quote.billableWeightKg).toBe(1);
    expect(quote.standardFee).toBe(12);
    expect(quote.fee).toBe(6);

    expect(estimateItemShippingWeightKg({ quantity: 1, name: '0910001L09Rik antibody', spec: '支', category: '一抗' }).unitWeightKg).toBe(0.1);
    expect(estimateItemShippingWeightKg({ quantity: 1, name: 'KIAA1754L protein', spec: '支', category: '蛋白和细胞系' }).unitWeightKg).toBe(0.1);
    expect(estimateItemShippingWeightKg({ quantity: 1, name: 'Ret (V804L) recombinant', spec: '支', category: '蛋白和细胞系' }).unitWeightKg).toBe(0.1);
    expect(estimateItemShippingWeightKg({ quantity: 1, name: "201011210 L'S Pipettor 2-20 mL", spec: '支', category: '化学试剂' }).unitWeightKg).toBe(0.2);
  });

  it('ignores container capacities, pipette ranges, and dry-powder reconstitution yields', () => {
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '120升/216mm口径', category: '仪器设备' }).unitWeightKg).toBe(3);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '2-20 mL', category: '合成材料' }).unitWeightKg).toBe(0.4);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '500mL', subcategory: '合成材料' }).unitWeightKg).toBe(0.4);
    expect(estimateItemShippingWeightKg({ quantity: 1, spec: '10L', subcategory: '仪器设备' }).unitWeightKg).toBe(3);
    // Dry-powder / concentrate reconstitution yield volumes are ignored while explicit solid mass still parses
    expect(estimateItemShippingWeightKg({
      quantity: 1,
      name: '缺大量元素MS培养基基盐(粉剂)',
      spec: '500L',
      category: '生化试剂',
    }).unitWeightKg).toBe(0.2);
    expect(estimateItemShippingWeightKg({
      quantity: 1,
      name: '电泳缓冲液(1×, 粉末)',
      spec: '10×1L',
      category: '生化试剂',
    }).unitWeightKg).toBe(0.2);
    expect(estimateItemShippingWeightKg({
      quantity: 1,
      name: 'LB培养基(干粉)',
      spec: '500g',
      category: '生化试剂',
    }).unitWeightKg).toBe(0.62);
    // Explicit shippingWeightKg always wins even for non-bulk categories
    expect(estimateItemShippingWeightKg({
      quantity: 1,
      shippingWeightKg: 1.5,
      spec: '120升/216mm口径',
      category: '仪器设备',
    })).toEqual({ unitWeightKg: 1.5, estimated: false });
  });

  it('adds cold-chain or ambient order tare and rounds billable weight up to integer kg', () => {
    expect(isColdChainStorageTemp('-20°C')).toBe(true);
    expect(isColdChainStorageTemp('2-8℃')).toBe(true);
    expect(isColdChainStorageTemp('室温')).toBe(false);

    const cold = estimateOrderShippingWeight([
      { quantity: 2, category: '一抗', storageTemp: '-20°C' },
    ]);
    // 0.2 + 0.4 tare = 0.6 -> ceil 1kg
    expect(cold.hasColdChain).toBe(true);
    expect(cold.tareWeightKg).toBe(0.4);
    expect(cold.estimatedWeightKg).toBe(0.6);
    expect(cold.billableWeightKg).toBe(1);

    const ambientMulti = estimateOrderShippingWeight([
      { quantity: 2, shippingWeightKg: 0.9, storageTemp: '室温' },
    ]);
    // 1.8 + 0.15 tare = 1.95 -> ceil 2kg
    expect(ambientMulti.hasColdChain).toBe(false);
    expect(ambientMulti.estimatedWeightKg).toBe(1.95);
    expect(ambientMulti.billableWeightKg).toBe(2);
    expect(ambientMulti.hasEstimatedWeight).toBe(false);
  });
});

describe('calculateShippingQuote', () => {
  it('returns disabled zero quote when policy is null or disabled', () => {
    const quote = calculateShippingQuote({
      netMerchandise: 100,
      addressText: '北京市海淀区学院路1号',
      items: [{ quantity: 1, shippingWeightKg: 2 }],
    }, null);
    expect(quote.enabled).toBe(false);
    expect(quote.fee).toBe(0);
  });

  it('enforces 499.99 / 500.00 / 1999.99 / 2000.00 threshold boundaries', () => {
    const addr = '北京市海淀区学院路1号';
    const items = [{ quantity: 1, shippingWeightKg: 0.5 }];

    expect(calculateShippingQuote({ netMerchandise: 499.99, addressText: addr, items }, TEST_POLICY)).toMatchObject({
      rateLevel: 'standard',
      fee: 20,
      shortfallForHalf: 0.01,
      shortfallForFree: 1500.01,
    });
    expect(calculateShippingQuote({ netMerchandise: 500, addressText: addr, items }, TEST_POLICY)).toMatchObject({
      rateLevel: 'half',
      fee: 10,
      shortfallForHalf: 0,
      shortfallForFree: 1500,
    });
    expect(calculateShippingQuote({ netMerchandise: 1999.99, addressText: addr, items }, TEST_POLICY)).toMatchObject({
      rateLevel: 'half',
      fee: 10,
      shortfallForHalf: 0,
      shortfallForFree: 0.01,
    });
    expect(calculateShippingQuote({ netMerchandise: 2000, addressText: addr, items }, TEST_POLICY)).toMatchObject({
      rateLevel: 'free',
      fee: 0,
      shortfallForHalf: 0,
      shortfallForFree: 0,
    });
  });

  it('halves both first-kg and additional-kg charges in the 500-2000 tier', () => {
    const quote = calculateShippingQuote({
      netMerchandise: 800,
      addressText: '浙江省杭州市西湖区浙大路38号',
      items: [{ quantity: 1, shippingWeightKg: 2.5 }],
    }, TEST_POLICY);
    // 2.5 + 0.15 = 2.65 -> ceil 3kg; standard = 12 + 2*3 = 18; half = 9
    expect(quote.billableWeightKg).toBe(3);
    expect(quote.standardFee).toBe(18);
    expect(quote.fee).toBe(9);
  });
});
