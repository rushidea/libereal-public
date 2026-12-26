export type ShippingZone = 'local_jzh' | 'standard' | 'remote';
export type ShippingRateLevel = 'free' | 'half' | 'standard';

export type ShippingZoneRate = {
  label: string;
  firstKgFee: number;
  additionalKgFee: number;
};

export type CheckoutShippingPolicy = {
  enabled: boolean;
  freeThreshold: number;
  halfRateThreshold: number;
  halfRateMultiplier: number;
  zones: Record<ShippingZone, ShippingZoneRate>;
};

export type ShippingItemInput = {
  quantity: number;
  shippingWeightKg?: number | null;
  spec?: string | null;
  name?: string | null;
  category?: string | null;
  subcategory?: string | null;
  salesUnit?: string | null;
  packageType?: string | null;
  storageTemp?: string | null;
};

export type OrderShippingWeightEstimate = {
  itemWeightKg: number;
  tareWeightKg: number;
  estimatedWeightKg: number;
  billableWeightKg: number;
  hasEstimatedWeight: boolean;
  hasColdChain: boolean;
};

export type ShippingQuote = {
  enabled: boolean;
  fee: number;
  standardFee: number;
  zone: ShippingZone;
  zoneLabel: string;
  addressRecognized: boolean;
  rateLevel: ShippingRateLevel;
  estimatedWeightKg: number;
  billableWeightKg: number;
  hasEstimatedWeight: boolean;
  hasColdChain: boolean;
  freeThreshold: number;
  halfRateThreshold: number;
  shortfallForHalf: number;
  shortfallForFree: number;
  reason: string | null;
};

const REMOTE_PROVINCE_PATTERN =
  /新疆(?:维吾尔自治区)?|西藏(?:自治区)?|青海(?:省)?|宁夏(?:回族自治区)?|内蒙古(?:自治区)?|甘肃(?:省)?|海南(?:省)?|香港(?:特别行政区)?|澳门(?:特别行政区)?|台湾(?:省)?/;

const LOCAL_JZH_PROVINCE_PATTERN = /江苏(?:省)?|浙江(?:省)?|上海(?:市)?/;

const OTHER_STANDARD_PROVINCE_PATTERN =
  /北京(?:市)?|天津(?:市)?|重庆(?:市)?|河北(?:省)?|山西(?:省)?|辽宁(?:省)?|吉林(?:省)?|黑龙江(?:省)?|安徽(?:省)?|福建(?:省)?|江西(?:省)?|山东(?:省)?|河南(?:省)?|湖北(?:省)?|湖南(?:省)?|广东(?:省)?|广西(?:壮族自治区)?|四川(?:省)?|贵州(?:省)?|云南(?:省)?|陕西(?:省)?/;

const REMOTE_CITY_PATTERN =
  /乌鲁木齐|拉萨|西宁|银川|呼和浩特|包头|鄂尔多斯|兰州|海口|三亚/;

const LOCAL_JZH_CITY_PATTERN =
  /南京|苏州|无锡|常州|南通|扬州|镇江|徐州|泰州|盐城|淮安|连云港|宿迁|杭州|宁波|温州|嘉兴|湖州|绍兴|金华|台州|衢州|舟山|丽水|昆山|张家港|常熟|太仓|江阴|宜兴|义乌/;

const ROAD_SUFFIX_PATTERN = /[\u4e00-\u9fff]{1,6}(?:大道|大街|公路|马路|路|街|巷|弄|胡同)/g;

const COLD_CHAIN_PATTERN = /-80|-70|-20|−80|−70|−20|2\s*[-~～至]\s*8|4\s*[℃°]|冷藏|冷冻|干冰|冰袋|冷链/;

const SPEC_VOLUME_OR_MASS_PATTERN =
  /(?:^|[\s,，;；(/（+×*])(?:(\d+(?:\.\d+)?)\s*[xX×*]\s*)?(\d+(?:\.\d+)?)\s*(kg|g|mg|μg|ug|ml|mL|L|l|升|毫升|千克|公斤|克)(?:\s*[xX×*]\s*(\d+(?:\.\d+)?))?(?=$|[\s,，;；)/）+×*瓶盒袋支桶箱个包套管])/;

const SPEC_RANGE_PATTERN =
  /\d+(?:\.\d+)?\s*[-~～至]\s*\d+(?:\.\d+)?\s*(?:kg|g|mg|μg|ug|ml|mL|L|l|升|毫升|千克|公斤|克)/i;

const NON_BULK_MASS_CATEGORIES = new Set([
  '一抗',
  '二抗',
  '蛋白和细胞系',
  'ELISA试剂盒',
  '生化和细胞检测试剂盒',
  '合成材料',
  '仪器设备',
  '抗体偶联试剂盒',
  '检测试剂盒',
]);

const RECONSTITUTION_OR_CONTAINER_NAME_PATTERN =
  /干粉|粉剂|粉末|母液|基盐|浓缩|配制|液氮罐|储液罐|试剂瓶|培养基瓶|容量瓶|烧杯|量筒|移液|离心管|样品瓶|冻存|培养瓶/;

const MAX_AUTO_PARSED_MASS_KG = 50;
const MAX_AUTO_PARSED_VOLUME_L = 25;
const MAX_AUTO_PARSED_MULTIPLIER = 100;

const CONSUMABLE_CATEGORIES = new Set(['合成材料', '分子生物学耗材']);
const KIT_CATEGORIES = new Set(['ELISA试剂盒', '生化和细胞检测试剂盒', '样本制备和检测试剂盒']);
const MICRO_BIO_CATEGORIES = new Set(['一抗', '二抗', '蛋白和细胞系', '分子生物学']);

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundWeight(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Resolve shipping zone from a free-text Chinese shipping address.
 * Strips road/street suffixes before province/city fallback matching so that
 * addresses like "北京市海淀区南京路" match 北京 (standard), not 南京 (local_jzh).
 */
export function detectShippingZone(addressText?: string | null): { zone: ShippingZone; recognized: boolean } {
  const raw = typeof addressText === 'string' ? addressText.trim() : '';
  if (!raw) return { zone: 'standard', recognized: false };

  const cleaned = raw.replace(ROAD_SUFFIX_PATTERN, '');

  // Check province/municipality prefixes in the leading portion first so a street/building
  // name referencing another city later in the address cannot override the destination province.
  const leading = cleaned.slice(0, 18);
  const matchProvince = (text: string): { zone: ShippingZone; recognized: boolean } | null => {
    const remote = text.match(REMOTE_PROVINCE_PATTERN);
    const local = text.match(LOCAL_JZH_PROVINCE_PATTERN);
    const standard = text.match(OTHER_STANDARD_PROVINCE_PATTERN);
    const candidates: Array<{ index: number; zone: ShippingZone }> = [];
    if (remote && remote.index !== undefined) candidates.push({ index: remote.index, zone: 'remote' });
    if (local && local.index !== undefined) candidates.push({ index: local.index, zone: 'local_jzh' });
    if (standard && standard.index !== undefined) candidates.push({ index: standard.index, zone: 'standard' });
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.index - b.index);
    return { zone: candidates[0].zone, recognized: true };
  };

  const fromLeading = matchProvince(leading);
  if (fromLeading) return fromLeading;

  const fromFull = matchProvince(cleaned);
  if (fromFull) return fromFull;

  if (REMOTE_CITY_PATTERN.test(cleaned)) return { zone: 'remote', recognized: true };
  if (LOCAL_JZH_CITY_PATTERN.test(cleaned)) return { zone: 'local_jzh', recognized: true };

  return { zone: 'standard', recognized: false };
}

export function isColdChainStorageTemp(storageTemp?: string | null): boolean {
  if (!storageTemp || typeof storageTemp !== 'string') return false;
  return COLD_CHAIN_PATTERN.test(storageTemp);
}

function parseMassOrVolumeWeightKg(
  text?: string | null,
  options?: { ignoreVolume?: boolean },
): number | null {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed || SPEC_RANGE_PATTERN.test(trimmed)) return null;

  const match = trimmed.match(SPEC_VOLUME_OR_MASS_PATTERN);
  if (!match) return null;

  const leftMult = match[1] ? Number(match[1]) : 1;
  const amount = Number(match[2]);
  const unit = match[3];
  const rightMult = match[4] ? Number(match[4]) : 1;

  if (!Number.isFinite(leftMult) || leftMult <= 0 || leftMult > MAX_AUTO_PARSED_MULTIPLIER) return null;
  if (!Number.isFinite(rightMult) || rightMult <= 0 || rightMult > MAX_AUTO_PARSED_MULTIPLIER) return null;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const count = leftMult * rightMult;
  const totalUnitAmount = amount * count;
  const normalizedUnit = unit.toLowerCase();

  if (normalizedUnit === 'kg' || unit === '千克' || unit === '公斤') {
    if (totalUnitAmount > MAX_AUTO_PARSED_MASS_KG) return null;
    return roundWeight(totalUnitAmount + (totalUnitAmount >= 0.1 ? 0.12 : 0));
  }
  if (normalizedUnit === 'g' || unit === '克') {
    const kg = totalUnitAmount / 1000;
    if (kg < 0.1 || kg > MAX_AUTO_PARSED_MASS_KG) return null; // trace or implausible solids fall through
    return roundWeight(kg + 0.12);
  }
  if (options?.ignoreVolume) return null;
  if (normalizedUnit === 'l' || unit === '升') {
    if (totalUnitAmount > MAX_AUTO_PARSED_VOLUME_L) return null;
    return roundWeight(totalUnitAmount * 1.15 + 0.08);
  }
  if (normalizedUnit === 'ml' || unit === '毫升') {
    if (totalUnitAmount < 50) return null; // micro-volumes fall through to category defaults
    const liters = totalUnitAmount / 1000;
    if (liters > MAX_AUTO_PARSED_VOLUME_L) return null;
    return roundWeight(liters * 1.15 + (totalUnitAmount >= 100 ? 0.08 : 0));
  }
  return null;
}

export function estimateItemShippingWeightKg(item: ShippingItemInput): { unitWeightKg: number; estimated: boolean } {
  if (typeof item.shippingWeightKg === 'number' && Number.isFinite(item.shippingWeightKg) && item.shippingWeightKg > 0) {
    return { unitWeightKg: roundWeight(item.shippingWeightKg), estimated: false };
  }

  const category = item.category?.trim() ?? '';
  const subcategory = item.subcategory?.trim() ?? '';
  const skipSpecMassParsing =
    NON_BULK_MASS_CATEGORIES.has(category) || NON_BULK_MASS_CATEGORIES.has(subcategory);

  if (!skipSpecMassParsing) {
    const ignoreVolume = typeof item.name === 'string' && RECONSTITUTION_OR_CONTAINER_NAME_PATTERN.test(item.name);
    const parsedFromSpec = parseMassOrVolumeWeightKg(item.spec, { ignoreVolume });
    if (parsedFromSpec != null) return { unitWeightKg: parsedFromSpec, estimated: true };
  }

  const specAndUnit = `${item.spec ?? ''} ${item.salesUnit ?? ''}`;

  if (item.packageType === 'case' || /箱|case/i.test(specAndUnit)) {
    return { unitWeightKg: 3.0, estimated: true };
  }
  if (/仪器|设备/.test(category) || /仪器|设备/.test(subcategory) || /台/.test(item.salesUnit ?? '')) {
    return { unitWeightKg: 3.0, estimated: true };
  }
  if (CONSUMABLE_CATEGORIES.has(category) || CONSUMABLE_CATEGORIES.has(subcategory)) {
    return { unitWeightKg: 0.4, estimated: true };
  }
  if (KIT_CATEGORIES.has(category)) {
    return { unitWeightKg: 0.35, estimated: true };
  }
  if (MICRO_BIO_CATEGORIES.has(category)) {
    return { unitWeightKg: 0.1, estimated: true };
  }
  return { unitWeightKg: 0.2, estimated: true };
}

export function estimateOrderShippingWeight(items: ShippingItemInput[]): OrderShippingWeightEstimate {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      itemWeightKg: 0,
      tareWeightKg: 0,
      estimatedWeightKg: 0,
      billableWeightKg: 0,
      hasEstimatedWeight: false,
      hasColdChain: false,
    };
  }

  let itemWeightKg = 0;
  let hasEstimatedWeight = false;
  let hasColdChain = false;
  let hasPositiveQuantity = false;

  for (const item of items) {
    const qty = typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
      ? item.quantity
      : 0;
    if (qty <= 0) continue;
    hasPositiveQuantity = true;
    const { unitWeightKg, estimated } = estimateItemShippingWeightKg(item);
    itemWeightKg += unitWeightKg * qty;
    if (estimated) hasEstimatedWeight = true;
    if (isColdChainStorageTemp(item.storageTemp)) hasColdChain = true;
  }

  if (!hasPositiveQuantity) {
    return {
      itemWeightKg: 0,
      tareWeightKg: 0,
      estimatedWeightKg: 0,
      billableWeightKg: 0,
      hasEstimatedWeight: false,
      hasColdChain: false,
    };
  }

  const tareWeightKg = hasColdChain ? 0.4 : 0.15;
  const estimatedWeightKg = roundWeight(itemWeightKg + tareWeightKg);
  const billableWeightKg = Math.max(1, Math.ceil(estimatedWeightKg - 1e-9));

  return {
    itemWeightKg: roundWeight(itemWeightKg),
    tareWeightKg,
    estimatedWeightKg,
    billableWeightKg,
    hasEstimatedWeight,
    hasColdChain,
  };
}

const DEFAULT_ZONE_LABELS: Record<ShippingZone, string> = {
  local_jzh: '江浙沪',
  standard: '普通跨省',
  remote: '偏远地区',
};

export function calculateShippingQuote(
  input: {
    netMerchandise: number;
    addressText?: string | null;
    items: ShippingItemInput[];
  },
  policy?: CheckoutShippingPolicy | null,
): ShippingQuote {
  const { zone, recognized } = detectShippingZone(input.addressText);
  const weight = estimateOrderShippingWeight(input.items);

  if (!policy || !policy.enabled) {
    return {
      enabled: false,
      fee: 0,
      standardFee: 0,
      zone,
      zoneLabel: DEFAULT_ZONE_LABELS[zone],
      addressRecognized: recognized,
      rateLevel: 'free',
      estimatedWeightKg: weight.estimatedWeightKg,
      billableWeightKg: weight.billableWeightKg,
      hasEstimatedWeight: weight.hasEstimatedWeight,
      hasColdChain: weight.hasColdChain,
      freeThreshold: 0,
      halfRateThreshold: 0,
      shortfallForHalf: 0,
      shortfallForFree: 0,
      reason: null,
    };
  }

  const rate = policy.zones[zone];
  const net = Number.isFinite(input.netMerchandise) ? Math.max(0, roundMoney(input.netMerchandise)) : 0;
  const billableWeightKg = Math.max(1, weight.billableWeightKg || 1);
  const standardFee = net <= 0
    ? 0
    : roundMoney(rate.firstKgFee + Math.max(0, billableWeightKg - 1) * rate.additionalKgFee);

  let rateLevel: ShippingRateLevel = 'standard';
  let fee = standardFee;
  if (net <= 0 || net >= policy.freeThreshold) {
    rateLevel = 'free';
    fee = 0;
  } else if (net >= policy.halfRateThreshold) {
    rateLevel = 'half';
    fee = roundMoney(standardFee * policy.halfRateMultiplier);
  }

  const shortfallForHalf = net > 0 && net < policy.halfRateThreshold
    ? roundMoney(policy.halfRateThreshold - net)
    : 0;
  const shortfallForFree = net > 0 && net < policy.freeThreshold
    ? roundMoney(policy.freeThreshold - net)
    : 0;

  let reason: string | null = null;
  if (fee > 0) {
    const rateText = rateLevel === 'half' ? `满 ${policy.halfRateThreshold} 享半价` : '标准资费';
    const weightText = `${weight.hasEstimatedWeight ? '约 ' : ''}${billableWeightKg} kg`;
    reason = `${rate.label} · ${weightText} · ${rateText}`;
  } else if (net >= policy.freeThreshold) {
    reason = `满 ${policy.freeThreshold} 包邮`;
  }

  return {
    enabled: true,
    fee,
    standardFee,
    zone,
    zoneLabel: rate.label,
    addressRecognized: recognized,
    rateLevel,
    estimatedWeightKg: weight.estimatedWeightKg,
    billableWeightKg: net <= 0 ? 0 : billableWeightKg,
    hasEstimatedWeight: weight.hasEstimatedWeight,
    hasColdChain: weight.hasColdChain,
    freeThreshold: policy.freeThreshold,
    halfRateThreshold: policy.halfRateThreshold,
    shortfallForHalf,
    shortfallForFree,
    reason,
  };
}
