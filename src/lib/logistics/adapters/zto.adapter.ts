import { constants as cryptoConstants, createHash, randomUUID } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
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

export type ZtoEnv = 'sandbox' | 'production';

export type ZtoConfig = {
  enabled: boolean;
  env: ZtoEnv;
  appKey: string;
  appSecret: string;
  apiBaseUrl: string;
  defaultSenderPhoneLast4: string | null;
  warehousePhoneLast4: string | null;
};

export const ZTO_SERVICE_TRACK_QUERY = 'zto.merchant.waybill.track.query';
export const ZTO_MAX_BATCH_SIZE = 1;

const DEFAULT_ZTO_ENDPOINTS: Record<ZtoEnv, string> = {
  sandbox: `https://japi-test.zto.com/${ZTO_SERVICE_TRACK_QUERY}`,
  production: `https://japi.zto.com/${ZTO_SERVICE_TRACK_QUERY}`,
};

const ZTO_PERMISSION_CODES = new Set(['E404', 'E409', 'E413', 'E418', 'S210']);
const ZTO_RATE_LIMIT_CODES = new Set(['S206', 'S221']);

const ZTO_VOID_RETURN_CODES = new Set(['RT_1', 'RT_2', 'RT_4', 'RT_10']);
const ZTO_VOID_SCAN_TYPES = new Set(['退件', '8']);
const ZTO_SIGNED_SCAN_TYPES = new Set(['签收', 'SIGNED', '5', '7']);
const ZTO_EXCEPTION_SCAN_TYPES = new Set(['问题件', 'DEPARTURE']);
const ZTO_EXCEPTION_EVENT_TYPES = new Set([
  'EL2',
  'EC1',
  'EC2',
  'EC3',
  'EC4',
  'EC5',
  'EY1',
  'EY2',
  'EY3',
  'EY4',
  'EY5',
]);
const ZTO_DELIVERING_SCAN_TYPES = new Set(['派件', 'DELIVERY', 'ARRIVAL', '4', '44']);
const ZTO_COLLECTED_SCAN_TYPES = new Set(['收件', '1']);
const ZTO_IN_TRANSIT_SCAN_TYPES = new Set(['发件', '到件', '转单', '安检', '事件', '2', '3', '9', '45']);

function resolveZtoEndpoint(rawUrl: string | undefined, env: ZtoEnv): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return DEFAULT_ZTO_ENDPOINTS[env];
  if (trimmed.includes(ZTO_SERVICE_TRACK_QUERY)) return trimmed;
  return `${trimmed.replace(/\/+$/, '')}/${ZTO_SERVICE_TRACK_QUERY}`;
}

export function getZtoConfig(): ZtoConfig {
  const rawEnv = process.env.ZTO_ENV?.trim().toLowerCase();
  const env: ZtoEnv = rawEnv === 'production' ? 'production' : 'sandbox';
  return {
    enabled: isCarrierEnvEnabled('ZTO'),
    env,
    appKey: process.env.ZTO_APP_KEY?.trim() ?? '',
    appSecret: process.env.ZTO_APP_SECRET?.trim() ?? '',
    apiBaseUrl: resolveZtoEndpoint(process.env.ZTO_API_BASE_URL, env),
    defaultSenderPhoneLast4: normalizePhoneLast4(process.env.ZTO_DEFAULT_SENDER_PHONE_LAST4),
    warehousePhoneLast4: normalizePhoneLast4(process.env.ZTO_WAREHOUSE_PHONE_LAST4),
  };
}

export function hasZtoCredentials(config: ZtoConfig): boolean {
  return Boolean(config.appKey && config.appSecret);
}

/**
 * ZTO standard signature: Base64(MD5(requestBodyString + appSecret)).
 */
export function computeZtoDataDigest(bodyJson: string, appSecret: string): string {
  return createHash('md5').update(`${bodyJson}${appSecret}`, 'utf8').digest('base64');
}

function isZtoPermissionIssue(statusCode: string | null, message: string | null): boolean {
  if (statusCode && ZTO_PERMISSION_CODES.has(statusCode)) return true;
  if (message && /电话|尾号|手机|权限|未绑定|授权/.test(message)) return true;
  return false;
}

function isZtoRateLimited(statusCode: string | null, httpStatus: number): boolean {
  if (httpStatus === 429) return true;
  return Boolean(statusCode && ZTO_RATE_LIMIT_CODES.has(statusCode));
}

function formatZtoSiteAddress(site: unknown): string | null {
  if (!site || typeof site !== 'object') return null;
  const obj = site as Record<string, unknown>;
  const prov = typeof obj.prov === 'string' ? obj.prov.trim() : '';
  const city = typeof obj.city === 'string' ? obj.city.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';

  const parts: string[] = [];
  if (prov) parts.push(prov);
  if (city && city !== prov) parts.push(city);
  if (name && !parts.some((p) => name.includes(p))) {
    parts.push(name);
  } else if (name && parts.length === 0) {
    parts.push(name);
  }
  return parts.length > 0 ? parts.join(' ') : (name || null);
}

function parseZtoExtendEventType(extendRaw: unknown): string | null {
  if (!extendRaw) return null;
  if (typeof extendRaw === 'object') {
    const val = (extendRaw as Record<string, unknown>).eventType;
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  }
  if (typeof extendRaw === 'string') {
    try {
      const parsed = JSON.parse(extendRaw) as Record<string, unknown>;
      const val = parsed.eventType;
      return typeof val === 'string' && val.trim() ? val.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

function parseZtoScanDate(rawDate: unknown): string | null {
  if (typeof rawDate === 'number' && Number.isFinite(rawDate)) {
    const d = new Date(rawDate);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof rawDate === 'string' && rawDate.trim()) {
    const trimmed = rawDate.trim();
    const numeric = /^\d{10,13}$/.test(trimmed) ? Number(trimmed) : NaN;
    const d = Number.isFinite(numeric)
      ? new Date(trimmed.length === 10 ? numeric * 1000 : numeric)
      : new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function parseZtoResultNodes(rawResult: unknown): UnifiedRawRouteNode[] {
  if (!Array.isArray(rawResult)) return [];
  const nodes: UnifiedRawRouteNode[] = [];
  for (const item of rawResult) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const acceptTime = parseZtoScanDate(row.scanDate);
    if (!acceptTime) continue;

    const scanType = typeof row.scanType === 'string' ? row.scanType.trim() : '';
    const desc = typeof row.desc === 'string' ? row.desc.trim() : '';
    const returnUpdateType =
      typeof row.returnUpdateType === 'string' ? row.returnUpdateType.trim() : '';
    const returnType =
      row.returnType !== null && row.returnType !== undefined
        ? String(row.returnType).trim()
        : '';
    const eventType = parseZtoExtendEventType(row.extend);

    nodes.push({
      acceptTime,
      acceptAddress: formatZtoSiteAddress(row.scanSite),
      opCode: scanType || null,
      remark: desc || scanType || '中通物流更新',
      firstStatusCode: returnUpdateType || (returnType ? `RT_${returnType}` : null),
      secondaryStatusCode: null,
      reasonCode: eventType || returnUpdateType || null,
      reasonRemark: null,
    });
  }
  return nodes;
}

export function classifyZtoNode(
  node: Pick<
    UnifiedRawRouteNode,
    'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
  >,
): ResolvedNodeClassification {
  const op = node.opCode?.trim() || '';
  const first = node.firstStatusCode?.trim() || '';
  const reason = node.reasonCode?.trim() || '';
  const remark = node.remark || '';

  // 1. Voided / returned (returnUpdateType starts with R- or void scanTypes / returnTypes)
  if (
    ZTO_VOID_SCAN_TYPES.has(op) ||
    first.startsWith('R-') ||
    ZTO_VOID_RETURN_CODES.has(first) ||
    /退回|作废|订单取消|取消订单/.test(remark)
  ) {
    return { stage: 'voided', isFinalStatus: true, isException: false };
  }

  // 2. Signed (including third-party locker/station sign-off)
  if (ZTO_SIGNED_SCAN_TYPES.has(op) && !/遗失|退回|作废|取消/.test(remark)) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  // 3. Carrier exceptions (问题件, DEPARTURE, RT_5, or exception eventTypes; EW1/ED1 stay in_transit)
  if (
    ZTO_EXCEPTION_SCAN_TYPES.has(op) ||
    first === 'RT_5' ||
    (op === '事件' && ZTO_EXCEPTION_EVENT_TYPES.has(reason)) ||
    /滞留|异常|遗失|破损|拒收|无法联系/.test(remark)
  ) {
    return { stage: 'exception', isFinalStatus: false, isException: true };
  }

  // 4. Delivering / awaiting pickup at locker or station
  if (ZTO_DELIVERING_SCAN_TYPES.has(op)) {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }

  // 5. Collected
  if (ZTO_COLLECTED_SCAN_TYPES.has(op)) {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }

  // 6. In transit (including non-exception events like EW1/ED1)
  if (ZTO_IN_TRANSIT_SCAN_TYPES.has(op)) {
    return { stage: 'in_transit', isFinalStatus: false, isException: false };
  }

  return defaultClassifyRouteNode(node);
}

type ZtoHttpResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

/**
 * ZTO's production gateway (japi.zto.com) requires legacy TLS renegotiation,
 * which Node 26 / OpenSSL 3 disables by default in undici fetch().
 * Keep full certificate verification enabled while allowing legacy renegotiation
 * only on ZTO adapter requests when no custom fetchImpl is injected.
 */
function postZtoWithLegacyTls(
  urlString: string,
  headers: Record<string, string>,
  body: string,
): Promise<ZtoHttpResponse> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(urlString);
    const isHttps = parsedUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const req = transport.request(
      parsedUrl,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Length': String(Buffer.byteLength(body, 'utf8')),
        },
        ...(isHttps
          ? { secureOptions: cryptoConstants.SSL_OP_LEGACY_SERVER_CONNECT }
          : {}),
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        res.on('end', () => {
          const status = res.statusCode ?? 0;
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            ok: status >= 200 && status < 300,
            status,
            async json() {
              return JSON.parse(text) as unknown;
            },
          });
        });
      },
    );
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function querySingleZtoWaybill(
  item: AdapterQueryItem,
  config: ZtoConfig,
  fetchImpl?: typeof fetch,
): Promise<{
  nodes: UnifiedRawRouteNode[];
  statusCode: string | null;
  errorMessage: string | null;
  rateLimited: boolean;
  permissionIssue: boolean;
}> {
  const startedAt = Date.now();
  const requestId = randomUUID();
  const phoneLast4 = normalizePhoneLast4(item.checkPhoneLast4);

  const payload: Record<string, string> = { billCode: item.waybillNo };
  if (phoneLast4) {
    payload.mobilePhone = phoneLast4;
  }
  const bodyJson = JSON.stringify(payload);
  const dataDigest = computeZtoDataDigest(bodyJson, config.appSecret);
  const requestHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'x-appKey': config.appKey,
    'x-dataDigest': dataDigest,
  };

  let response: ZtoHttpResponse;
  try {
    response = fetchImpl
      ? await fetchImpl(config.apiBaseUrl, {
          method: 'POST',
          headers: requestHeaders,
          body: bodyJson,
          cache: 'no-store',
        })
      : await postZtoWithLegacyTls(config.apiBaseUrl, requestHeaders, bodyJson);
  } catch (err) {
    await recordCarrierApiLog({
      carrierCode: 'ZTO',
      requestId,
      serviceCode: ZTO_SERVICE_TRACK_QUERY,
      batchSize: 1,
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
      carrierCode: 'ZTO',
      requestId,
      serviceCode: ZTO_SERVICE_TRACK_QUERY,
      batchSize: 1,
      apiResultCode: httpCode,
      errorCode: null,
      latencyMs,
      isSuccess: false,
    });
    return {
      nodes: [],
      statusCode: httpCode,
      errorMessage: `中通接口返回 HTTP ${response.status}`,
      rateLimited: response.status === 429,
      permissionIssue: false,
    };
  }

  const statusCode = typeof rawJson.statusCode === 'string' ? rawJson.statusCode : null;
  const message = typeof rawJson.message === 'string' ? rawJson.message : null;
  const isSuccess = rawJson.status === true && (!statusCode || statusCode === 'SYS000');

  await recordCarrierApiLog({
    carrierCode: 'ZTO',
    requestId,
    serviceCode: ZTO_SERVICE_TRACK_QUERY,
    batchSize: 1,
    apiResultCode: statusCode,
    errorCode: isSuccess ? null : statusCode,
    latencyMs,
    isSuccess,
  });

  if (!isSuccess) {
    return {
      nodes: [],
      statusCode,
      errorMessage: message || `中通接口错误 ${statusCode ?? 'UNKNOWN'}`,
      rateLimited: isZtoRateLimited(statusCode, response.status),
      permissionIssue: isZtoPermissionIssue(statusCode, message),
    };
  }

  return {
    nodes: parseZtoResultNodes(rawJson.result),
    statusCode,
    errorMessage: null,
    rateLimited: false,
    permissionIssue: false,
  };
}

export function createZtoCarrierAdapter(configOverride?: ZtoConfig): CarrierAdapter {
  return {
    code: 'ZTO',
    maxBatchSize: ZTO_MAX_BATCH_SIZE,
    requiresPhoneLast4: true,
    isEnabled() {
      return (configOverride ?? getZtoConfig()).enabled;
    },
    hasCredentials() {
      return hasZtoCredentials(configOverride ?? getZtoConfig());
    },
    classifyNode(node) {
      return classifyZtoNode(node);
    },
    async queryRoutes(
      items: ReadonlyArray<AdapterQueryItem>,
      options?: { fetchImpl?: typeof fetch },
    ): Promise<AdapterBatchResult> {
      const config = configOverride ?? getZtoConfig();
      if (!hasZtoCredentials(config)) {
        throw new Error('中通开放平台凭据未配置');
      }
      const fetchImpl = options?.fetchImpl;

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

      const routesByWaybill = new Map<string, UnifiedRawRouteNode[]>();
      const emptyReasonByWaybill = new Map<string, { reasonCode: string[]; reasonRemark: string[] }>();
      let lastStatusCode: string | null = null;
      let lastErrorMessage: string | null = null;
      let rateLimited = false;
      let permissionIssue = false;

      for (const entry of deduped.values()) {
        const res = await querySingleZtoWaybill(entry, config, fetchImpl);
        lastStatusCode = res.statusCode;
        if (res.errorMessage) lastErrorMessage = res.errorMessage;
        if (res.rateLimited) rateLimited = true;
        if (res.permissionIssue) permissionIssue = true;

        if (!res.errorMessage) {
          routesByWaybill.set(entry.waybillNo, res.nodes);
        } else if (res.permissionIssue) {
          emptyReasonByWaybill.set(entry.waybillNo, {
            reasonCode: res.statusCode ? [res.statusCode] : [],
            reasonRemark: [res.errorMessage],
          });
        }

        if (res.rateLimited) {
          break;
        }
      }

      return {
        routesByWaybill,
        emptyReasonByWaybill,
        apiResultCode: lastStatusCode,
        errorCode: lastErrorMessage ? lastStatusCode : null,
        errorMessage: lastErrorMessage,
        rateLimited,
        permissionIssue,
      };
    },
  };
}

export const ztoCarrierAdapter: CarrierAdapter = createZtoCarrierAdapter();
