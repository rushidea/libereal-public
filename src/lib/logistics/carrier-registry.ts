import type { CarrierCode, CarrierMetadata, TrackingMode } from './types';

export const CARRIER_REGISTRY: Record<CarrierCode, CarrierMetadata> = {
  SF: {
    code: 'SF',
    label: '顺丰速运',
    aliases: ['顺丰', '顺丰速运', '顺丰冷运', 'sf', 'sf-express', 'sf_express'],
    requiresPhoneLast4: true,
    apiIntegrated: true,
    queryUrlTemplate: 'https://www.sf-express.com/chn/sc/dynamic_function/waybill/#search/bill-number/{waybillNo}',
    envSwitchKey: 'LOGISTICS_ENABLED_SF',
  },
  JD: {
    code: 'JD',
    label: '京东物流',
    aliases: ['京东', '京东物流', '京东快递', 'jd', 'jdl'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.jdl.com/orderSearch?waybillCode={waybillNo}',
    envSwitchKey: 'LOGISTICS_ENABLED_JD',
  },
  ZTO: {
    code: 'ZTO',
    label: '中通快递',
    aliases: ['中通', '中通快递', 'zto'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.zto.com/express/expressCheck.html?txtBill={waybillNo}',
    envSwitchKey: 'LOGISTICS_ENABLED_ZTO',
  },
  KYE: {
    code: 'KYE',
    label: '跨越速运',
    aliases: ['跨越', '跨越速运', 'kye', 'ky'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.ky-express.com/search?waybillNumber={waybillNo}',
    envSwitchKey: 'LOGISTICS_ENABLED_KYE',
  },
  YTO: {
    code: 'YTO',
    label: '圆通速递',
    aliases: ['圆通', '圆通速递', 'yto'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.yto.net.cn/',
    envSwitchKey: 'LOGISTICS_ENABLED_YTO',
  },
  STO: {
    code: 'STO',
    label: '申通快递',
    aliases: ['申通', '申通快递', 'sto'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.sto.cn/',
    envSwitchKey: 'LOGISTICS_ENABLED_STO',
  },
  YD: {
    code: 'YD',
    label: '韵达快递',
    aliases: ['韵达', '韵达快递', '韵达速递', 'yunda', 'yd'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.yundaex.com/',
    envSwitchKey: 'LOGISTICS_ENABLED_YD',
  },
  DBL: {
    code: 'DBL',
    label: '德邦快递',
    aliases: ['德邦', '德邦快递', '德邦物流', 'deppon', 'dbl'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.deppon.com/new/track/',
    envSwitchKey: 'LOGISTICS_ENABLED_DBL',
  },
  EMS: {
    code: 'EMS',
    label: '中国邮政 EMS',
    aliases: ['ems', '邮政', '中国邮政', '邮政速递'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: 'https://www.ems.com.cn/queryList',
    envSwitchKey: 'LOGISTICS_ENABLED_EMS',
  },
  OTHER: {
    code: 'OTHER',
    label: '其他物流',
    aliases: ['其他', '其他物流', 'other'],
    requiresPhoneLast4: false,
    apiIntegrated: false,
    queryUrlTemplate: null,
    envSwitchKey: 'LOGISTICS_ENABLED_OTHER',
  },
};

export const CARRIER_OPTIONS: ReadonlyArray<CarrierMetadata> = [
  CARRIER_REGISTRY.SF,
  CARRIER_REGISTRY.JD,
  CARRIER_REGISTRY.ZTO,
  CARRIER_REGISTRY.KYE,
  CARRIER_REGISTRY.YTO,
  CARRIER_REGISTRY.STO,
  CARRIER_REGISTRY.YD,
  CARRIER_REGISTRY.DBL,
  CARRIER_REGISTRY.EMS,
  CARRIER_REGISTRY.OTHER,
];

const WAYBILL_PREFIX_RULES: ReadonlyArray<{ code: Exclude<CarrierCode, 'OTHER'>; pattern: RegExp }> = [
  { code: 'SF', pattern: /^SF\d{10,}$/i },
  { code: 'JD', pattern: /^(JD|JDX|JDVA|JDVB|JDV|JDK)\d{8,}$/i },
  { code: 'ZTO', pattern: /^(ZT|ZTO)\d{10,}$|^(73|75|78)\d{12}$/i },
  { code: 'KYE', pattern: /^(KY|KYE)\d{9,}$/i },
  { code: 'YTO', pattern: /^(YT|YTO)\d{10,}$/i },
  { code: 'STO', pattern: /^(ST|STO)\d{10,}$|^77\d{11,13}$/i },
  { code: 'YD', pattern: /^(YD)\d{10,}$|^(31|43|46)\d{11,13}$/i },
  { code: 'DBL', pattern: /^(DBL|DPK|DP)\d{10,}$/i },
  { code: 'EMS', pattern: /^(E[A-Z]\d{9}[A-Z]{2}|1[01]\d{11})$/i },
];

export function normalizeWaybillNo(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizePhoneLast4(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 4) return null;
  return digits.slice(-4);
}

export function normalizeCarrierCode(raw: string | null | undefined): CarrierCode {
  if (!raw) return 'OTHER';
  const upper = raw.trim().toUpperCase();
  if (upper in CARRIER_REGISTRY) {
    return upper as CarrierCode;
  }
  return detectCarrierCode(raw, null);
}

export function getCarrierMetadata(code: CarrierCode): CarrierMetadata {
  return CARRIER_REGISTRY[code] ?? CARRIER_REGISTRY.OTHER;
}

export function guessCarrierFromWaybill(trackingNumber: string | null | undefined): Exclude<CarrierCode, 'OTHER'> | null {
  const normalized = normalizeWaybillNo(trackingNumber);
  if (!normalized) return null;
  for (const rule of WAYBILL_PREFIX_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.code;
    }
  }
  return null;
}

export function detectCarrierCode(
  carrier: string | null | undefined,
  trackingNumber?: string | null | undefined,
): CarrierCode {
  const trimmedCarrier = typeof carrier === 'string' ? carrier.trim() : '';
  if (trimmedCarrier) {
    const lower = trimmedCarrier.toLowerCase();
    const upper = trimmedCarrier.toUpperCase();
    if (upper in CARRIER_REGISTRY && upper !== 'OTHER') {
      return upper as CarrierCode;
    }
    for (const meta of CARRIER_OPTIONS) {
      if (meta.code === 'OTHER') continue;
      if (meta.aliases.some((alias) => lower === alias || lower.includes(alias))) {
        return meta.code;
      }
    }
    // Generic labels fall back to waybill prefix detection
    if (lower !== '物流' && lower !== '快递') {
      return 'OTHER';
    }
  }

  return guessCarrierFromWaybill(trackingNumber) ?? 'OTHER';
}

export function buildManualQueryUrl(
  code: CarrierCode,
  waybillNo: string | null | undefined,
): string | null {
  const meta = getCarrierMetadata(code);
  if (!meta.queryUrlTemplate) return null;
  const normalized = normalizeWaybillNo(waybillNo);
  if (!normalized) {
    return meta.queryUrlTemplate.includes('{waybillNo}')
      ? meta.queryUrlTemplate.split('?')[0]!.split('#')[0]!
      : meta.queryUrlTemplate;
  }
  return meta.queryUrlTemplate.replace('{waybillNo}', encodeURIComponent(normalized));
}

export function isCarrierEnvEnabled(code: CarrierCode): boolean {
  const meta = getCarrierMetadata(code);
  const specific = process.env[meta.envSwitchKey]?.trim().toLowerCase();
  if (specific === 'true') return true;
  if (specific === 'false') return false;
  if (code === 'SF') {
    return process.env.SF_TRACKING_ENABLED?.trim().toLowerCase() === 'true';
  }
  return false;
}

export function isCarrierRequiresPhoneLast4(code: CarrierCode): boolean {
  return getCarrierMetadata(code).requiresPhoneLast4;
}

export function getCarrierTrackingMode(code: CarrierCode): TrackingMode {
  return getCarrierMetadata(code).apiIntegrated ? 'api' : 'manual_link';
}

export function isCarrierApiIntegrated(
  carrier: string | null | undefined,
  trackingNumber?: string | null | undefined,
): boolean {
  const normalizedTracking = normalizeWaybillNo(trackingNumber);
  if (!normalizedTracking) return false;
  return getCarrierMetadata(detectCarrierCode(carrier, normalizedTracking)).apiIntegrated;
}
