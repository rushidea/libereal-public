import { createHash, randomUUID } from 'node:crypto';
import { getEphemeralStore } from '@/lib/ephemeral-store';
import { recordCarrierApiLog } from '../api-log';
import {
  isCarrierEnvEnabled,
  normalizePhoneLast4,
  normalizeWaybillNo,
} from '../carrier-registry';
import { defaultClassifyRouteNode } from '../status-dictionary';
import type {
  AdapterBatchResult,
  AdapterQueryItem,
  CarrierAdapter,
  ResolvedNodeClassification,
  UnifiedRawRouteNode,
} from '../types';

export type KyeEnv = 'sandbox' | 'production';
export type KyeSignMode = 'md5' | 'none';

export type KyeConfig = {
  enabled: boolean;
  env: KyeEnv;
  appKey: string;
  appSecret: string;
  platformFlag: string;
  customerCode: string | null;
  signMode: KyeSignMode;
  apiBaseUrl: string;
  tokenUrl: string;
  defaultSenderPhoneLast4: string | null;
  warehousePhoneLast4: string | null;
};

export const KYE_METHOD_PHONE_ROUTE = 'open.api.common.queryPublicRoute';
export const KYE_METHOD_CUSTOMER_ROUTE = 'open.api.openCommon.queryPublicRoute';
export const KYE_MAX_BATCH_SIZE_PHONE = 1;
export const KYE_MAX_BATCH_SIZE_CUSTOMER = 20;

const DEFAULT_KYE_API_URLS: Record<KyeEnv, string> = {
  sandbox: 'https://open.ky-express.com/sandbox/router/rest',
  production: 'https://open.ky-express.com/router/rest',
};

const DEFAULT_KYE_TOKEN_URLS: Record<KyeEnv, string> = {
  sandbox: 'https://open.ky-express.com/security/sandbox/accessToken',
  production: 'https://open.ky-express.com/security/token',
};

const KYE_TOKEN_EXPIRED_CODES = new Set(['6000', '6001', '6002', '6003']);
const KYE_DEFAULT_TOKEN_TTL_MS = 90 * 60 * 1000;

const KYE_PENDING_PICKUP_IDS = new Set(['220', '1']);
const KYE_COLLECTED_IDS = new Set(['2', '3']);
const KYE_IN_TRANSIT_IDS = new Set(['4', '5', '6', '7', '8', '9', '10', '35', '45']);
const KYE_DELIVERING_IDS = new Set(['12', '14']);

export function getKyeConfig(): KyeConfig {
  const rawEnv = process.env.KYE_ENV?.trim().toLowerCase();
  const env: KyeEnv = rawEnv === 'production' ? 'production' : 'sandbox';
  const rawSignMode = process.env.KYE_SIGN_MODE?.trim().toLowerCase();
  const signMode: KyeSignMode = rawSignMode === 'none' ? 'none' : 'md5';
  const customerCode = process.env.KYE_CUSTOMER_CODE?.trim() || null;

  return {
    enabled: isCarrierEnvEnabled('KYE'),
    env,
    appKey: process.env.KYE_APP_KEY?.trim() ?? '',
    appSecret: process.env.KYE_APP_SECRET?.trim() ?? '',
    platformFlag: process.env.KYE_PLATFORM_FLAG?.trim() ?? '',
    customerCode,
    signMode,
    apiBaseUrl: process.env.KYE_API_BASE_URL?.trim() || DEFAULT_KYE_API_URLS[env],
    tokenUrl: process.env.KYE_TOKEN_URL?.trim() || DEFAULT_KYE_TOKEN_URLS[env],
    defaultSenderPhoneLast4: normalizePhoneLast4(process.env.KYE_DEFAULT_SENDER_PHONE_LAST4),
    warehousePhoneLast4: normalizePhoneLast4(process.env.KYE_WAREHOUSE_PHONE_LAST4),
  };
}

export function hasKyeCredentials(config: KyeConfig): boolean {
  return Boolean(config.appKey && config.appSecret && config.platformFlag);
}

/**
 * KYE MD5 signature: 32-char uppercase MD5(appSecret + timestamp + body).
 */
export function computeKyeMd5Sign(
  appSecret: string,
  timestamp: string,
  bodyJson: string,
): string {
  return createHash('md5')
    .update(`${appSecret}${timestamp}${bodyJson}`, 'utf8')
    .digest('hex')
    .toUpperCase();
}

function tokenCacheKey(config: KyeConfig): string {
  return `kye:oauth:token:${config.env}:${config.appKey}`;
}

export async function invalidateKyeAccessToken(config: KyeConfig): Promise<void> {
  await getEphemeralStore().delete(tokenCacheKey(config));
}

export async function getKyeAccessToken(options: {
  config?: KyeConfig;
  fetchImpl?: typeof fetch;
} = {}): Promise<string> {
  const config = options.config ?? getKyeConfig();
  if (!config.appKey || !config.appSecret) {
    throw new Error('跨越速运开放平台凭据未配置');
  }

  const store = getEphemeralStore();
  const cached = await store.get(tokenCacheKey(config));
  if (cached) return cached;

  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(config.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-from': 'openapi_app',
    },
    body: JSON.stringify({
      appkey: config.appKey,
      appsecret: config.appSecret,
    }),
    cache: 'no-store',
  });

  const raw = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !raw) {
    throw new Error(`跨越获取 Token 失败 (HTTP ${response.status})`);
  }

  const data = raw.data && typeof raw.data === 'object' ? (raw.data as Record<string, unknown>) : null;
  const token = data && typeof data.token === 'string' ? data.token.trim() : '';
  if (!token || raw.success === false) {
    const msg = typeof raw.msg === 'string' ? raw.msg : '跨越 Token 返回无效';
    throw new Error(msg);
  }

  const expireSec = data && typeof data.expire_time === 'number' ? data.expire_time : 7200;
  const ttlMs = Math.max(5 * 60 * 1000, Math.min(KYE_DEFAULT_TOKEN_TTL_MS, (expireSec - 600) * 1000));
  await store.set(tokenCacheKey(config), token, ttlMs);
  return token;
}

function normalizeKyeDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  const isoCandidate = m ? `${m[1]}T${m[2]}+08:00` : trimmed;
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseKyeEsWaybills(dataRaw: unknown): Map<string, UnifiedRawRouteNode[]> {
  const routesByWaybill = new Map<string, UnifiedRawRouteNode[]>();
  if (!dataRaw || typeof dataRaw !== 'object') return routesByWaybill;

  const data = dataRaw as Record<string, unknown>;
  const esWaybill = Array.isArray(data.esWaybill) ? data.esWaybill : [];

  for (const waybillEntry of esWaybill) {
    if (!waybillEntry || typeof waybillEntry !== 'object') continue;
    const wb = waybillEntry as Record<string, unknown>;
    const waybillNo = normalizeWaybillNo(
      typeof wb.waybillNumber === 'string' ? wb.waybillNumber : undefined,
    );
    if (!waybillNo) continue;

    const returnFlag =
      wb.returnFlag !== null && wb.returnFlag !== undefined ? String(wb.returnFlag).trim() : '';
    const routeList = Array.isArray(wb.exteriorRouteList) ? wb.exteriorRouteList : [];
    const nodes: UnifiedRawRouteNode[] = [];

    for (const nodeRaw of routeList) {
      if (!nodeRaw || typeof nodeRaw !== 'object') continue;
      const row = nodeRaw as Record<string, unknown>;
      const acceptTime = normalizeKyeDate(row.uploadDate);
      if (!acceptTime) continue;

      const idStr = row.id !== null && row.id !== undefined ? String(row.id).trim() : '';
      const routeStep = typeof row.routeStep === 'string' ? row.routeStep.trim() : '';
      const routeDesc = typeof row.routeDescription === 'string' ? row.routeDescription.trim() : '';
      const city = typeof row.city === 'string' ? row.city.trim() : '';

      nodes.push({
        acceptTime,
        acceptAddress: city || null,
        opCode: idStr || null,
        remark: routeDesc || routeStep || '跨越速运路由更新',
        firstStatusCode: returnFlag === '10' ? 'RF_10' : null,
        secondaryStatusCode: routeStep || null,
        reasonCode: null,
        reasonRemark: null,
      });
    }

    routesByWaybill.set(waybillNo, nodes);
  }

  return routesByWaybill;
}

export function classifyKyeNode(
  node: Pick<
    UnifiedRawRouteNode,
    'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
  >,
): ResolvedNodeClassification {
  const op = node.opCode?.trim() || '';
  const first = node.firstStatusCode?.trim() || '';
  const remark = node.remark || '';

  if (first === 'RF_10' || /取消|已删除|退回|作废/.test(remark)) {
    return { stage: 'voided', isFinalStatus: true, isException: false };
  }

  if (op === '100' || (/签收/.test(remark) && !/未签收|异常|退回/.test(remark))) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  if (op === '13' || /异常|拦截|滞留|破损|遗失|拒收/.test(remark)) {
    return { stage: 'exception', isFinalStatus: false, isException: true };
  }

  if (KYE_DELIVERING_IDS.has(op)) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }

  if (KYE_COLLECTED_IDS.has(op)) {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }

  if (KYE_PENDING_PICKUP_IDS.has(op)) {
    return { stage: 'pending_pickup', isFinalStatus: false, isException: false };
  }

  if (KYE_IN_TRANSIT_IDS.has(op)) {
    return { stage: 'in_transit', isFinalStatus: false, isException: false };
  }

  return defaultClassifyRouteNode(node);
}

function isKyeTokenExpired(code: string | null, msg: string | null): boolean {
  if (code && KYE_TOKEN_EXPIRED_CODES.has(code)) return true;
  if (msg && /token|令牌|过期|失效/i.test(msg)) return true;
  return false;
}

function isKyePermissionIssue(msg: string | null): boolean {
  return Boolean(msg && /电话|手机|尾号|权限|未订阅|客户编码/.test(msg));
}

async function executeKyeRequest(
  method: string,
  bodyPayload: Record<string, unknown>,
  batchSize: number,
  config: KyeConfig,
  fetchImpl: typeof fetch,
  allowTokenRetry: boolean,
): Promise<{
  routesByWaybill: Map<string, UnifiedRawRouteNode[]>;
  code: string | null;
  errorMessage: string | null;
  rateLimited: boolean;
  permissionIssue: boolean;
}> {
  const startedAt = Date.now();
  const requestId = randomUUID();

  let token: string;
  try {
    token = await getKyeAccessToken({ config, fetchImpl });
  } catch (err) {
    await recordCarrierApiLog({
      carrierCode: 'KYE',
      requestId,
      serviceCode: method,
      batchSize,
      apiResultCode: 'KYE_AUTH_ERROR',
      errorCode: null,
      latencyMs: Date.now() - startedAt,
      isSuccess: false,
    });
    throw err;
  }

  const timestamp = String(Date.now());
  const bodyJson = JSON.stringify(bodyPayload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    appkey: config.appKey,
    token,
    method,
    timestamp,
    format: 'JSON',
  };
  if (config.signMode === 'md5') {
    headers.sign = computeKyeMd5Sign(config.appSecret, timestamp, bodyJson);
  }

  let response: Response;
  try {
    response = await fetchImpl(config.apiBaseUrl, {
      method: 'POST',
      headers,
      body: bodyJson,
      cache: 'no-store',
    });
  } catch (err) {
    await recordCarrierApiLog({
      carrierCode: 'KYE',
      requestId,
      serviceCode: method,
      batchSize,
      apiResultCode: 'NETWORK_ERROR',
      errorCode: null,
      latencyMs: Date.now() - startedAt,
      isSuccess: false,
    });
    throw err;
  }

  const latencyMs = Date.now() - startedAt;
  const rawJson = (await response.json().catch(() => null)) as Record<string, unknown> | null;

  if (!response.ok || !rawJson) {
    const httpCode = `HTTP_${response.status}`;
    await recordCarrierApiLog({
      carrierCode: 'KYE',
      requestId,
      serviceCode: method,
      batchSize,
      apiResultCode: httpCode,
      errorCode: null,
      latencyMs,
      isSuccess: false,
    });
    return {
      routesByWaybill: new Map(),
      code: httpCode,
      errorMessage: `跨越接口返回 HTTP ${response.status}`,
      rateLimited: response.status === 429,
      permissionIssue: false,
    };
  }

  const code =
    rawJson.code !== null && rawJson.code !== undefined ? String(rawJson.code) : null;
  const msg = typeof rawJson.msg === 'string' ? rawJson.msg : null;
  const isSuccess = rawJson.success === true && code === '10000';

  await recordCarrierApiLog({
    carrierCode: 'KYE',
    requestId,
    serviceCode: method,
    batchSize,
    apiResultCode: code,
    errorCode: isSuccess ? null : code,
    latencyMs,
    isSuccess,
  });

  if (!isSuccess) {
    if (allowTokenRetry && isKyeTokenExpired(code, msg)) {
      await invalidateKyeAccessToken(config);
      return executeKyeRequest(method, bodyPayload, batchSize, config, fetchImpl, false);
    }

    return {
      routesByWaybill: new Map(),
      code,
      errorMessage: msg || `跨越接口错误 ${code ?? 'UNKNOWN'}`,
      rateLimited: Boolean(msg && /限流|频繁|QPS/i.test(msg)),
      permissionIssue: isKyePermissionIssue(msg),
    };
  }

  return {
    routesByWaybill: parseKyeEsWaybills(rawJson.data),
    code,
    errorMessage: null,
    rateLimited: false,
    permissionIssue: false,
  };
}

export function createKyeCarrierAdapter(configOverride?: KyeConfig): CarrierAdapter {
  return {
    code: 'KYE',
    get maxBatchSize() {
      const cfg = configOverride ?? getKyeConfig();
      return cfg.customerCode ? KYE_MAX_BATCH_SIZE_CUSTOMER : KYE_MAX_BATCH_SIZE_PHONE;
    },
    requiresPhoneLast4: true,
    isEnabled() {
      return (configOverride ?? getKyeConfig()).enabled;
    },
    hasCredentials() {
      return hasKyeCredentials(configOverride ?? getKyeConfig());
    },
    classifyNode(node) {
      return classifyKyeNode(node);
    },
    async queryRoutes(
      items: ReadonlyArray<AdapterQueryItem>,
      options?: { fetchImpl?: typeof fetch },
    ): Promise<AdapterBatchResult> {
      const config = configOverride ?? getKyeConfig();
      if (!hasKyeCredentials(config)) {
        throw new Error('跨越速运开放平台凭据未配置');
      }
      const fetchImpl = options?.fetchImpl ?? fetch;

      const deduped = new Map<string, AdapterQueryItem>();
      for (const item of items) {
        const waybillNo = normalizeWaybillNo(item.waybillNo);
        if (!waybillNo) continue;
        const phoneLast4 = normalizePhoneLast4(item.checkPhoneLast4);
        const existing = deduped.get(waybillNo);
        if (!existing || (!existing.checkPhoneLast4 && phoneLast4)) {
          deduped.set(waybillNo, { waybillNo, checkPhoneLast4: phoneLast4 });
        }
      }

      const entries = [...deduped.values()];
      const routesByWaybill = new Map<string, UnifiedRawRouteNode[]>();
      const emptyReasonByWaybill = new Map<string, { reasonCode: string[]; reasonRemark: string[] }>();
      let lastCode: string | null = null;
      let lastErrorMessage: string | null = null;
      let rateLimited = false;
      let permissionIssue = false;

      if (config.customerCode) {
        for (let i = 0; i < entries.length; i += KYE_MAX_BATCH_SIZE_CUSTOMER) {
          const chunk = entries.slice(i, i + KYE_MAX_BATCH_SIZE_CUSTOMER);
          const res = await executeKyeRequest(
            KYE_METHOD_CUSTOMER_ROUTE,
            {
              waybillNumbers: chunk.map((c) => c.waybillNo),
              platformFlag: config.platformFlag,
              customerCode: config.customerCode,
            },
            chunk.length,
            config,
            fetchImpl,
            true,
          );
          lastCode = res.code;
          if (res.errorMessage) lastErrorMessage = res.errorMessage;
          if (res.rateLimited) rateLimited = true;
          if (res.permissionIssue) permissionIssue = true;
          for (const [wb, nodes] of res.routesByWaybill.entries()) {
            routesByWaybill.set(wb, nodes);
          }
          if (res.rateLimited) break;
        }
      } else {
        for (const entry of entries) {
          const phoneLast4 = normalizePhoneLast4(entry.checkPhoneLast4);
          if (!phoneLast4) {
            permissionIssue = true;
            emptyReasonByWaybill.set(entry.waybillNo, {
              reasonCode: ['MISSING_PHONE_LAST4'],
              reasonRemark: ['缺少寄/收件人手机号后4位'],
            });
            continue;
          }
          const res = await executeKyeRequest(
            KYE_METHOD_PHONE_ROUTE,
            {
              waybillNumber: entry.waybillNo,
              phone: phoneLast4,
              platformFlag: config.platformFlag,
            },
            1,
            config,
            fetchImpl,
            true,
          );
          lastCode = res.code;
          if (res.errorMessage) lastErrorMessage = res.errorMessage;
          if (res.rateLimited) rateLimited = true;
          if (res.permissionIssue) permissionIssue = true;
          for (const [wb, nodes] of res.routesByWaybill.entries()) {
            routesByWaybill.set(wb, nodes);
          }
          if (res.errorMessage && res.permissionIssue) {
            emptyReasonByWaybill.set(entry.waybillNo, {
              reasonCode: res.code ? [res.code] : [],
              reasonRemark: [res.errorMessage],
            });
          }
          if (res.rateLimited) break;
        }
      }

      return {
        routesByWaybill,
        emptyReasonByWaybill,
        apiResultCode: lastCode,
        errorCode: lastErrorMessage ? lastCode : null,
        errorMessage: lastErrorMessage,
        rateLimited,
        permissionIssue,
      };
    },
  };
}

export const kyeCarrierAdapter: CarrierAdapter = createKyeCarrierAdapter();
