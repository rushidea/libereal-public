import { createHash, randomUUID } from 'node:crypto';
import { recordCarrierApiLog } from '../api-log';
import { isCarrierEnvEnabled, normalizeWaybillNo } from '../carrier-registry';
import { defaultClassifyRouteNode } from '../status-dictionary';
import type {
  AdapterBatchResult,
  AdapterQueryItem,
  CarrierAdapter,
  ResolvedNodeClassification,
  UnifiedRawRouteNode,
} from '../types';

export type YtoEnv = 'sandbox' | 'production';

export type YtoConfig = {
  enabled: boolean;
  env: YtoEnv;
  apiUrl: string;
  method: string;
  version: string;
  clientId: string | null;
  secret: string;
};

export const YTO_MAX_BATCH_SIZE = 1;
const YTO_RATE_LIMIT_CODES = new Set(['S06']);

const YTO_IN_TRANSIT_OPS = new Set([
  'ARRIVAL',
  'DEPARTURE',
  'FORWARDING',
  'AIRSEND',
  'AIRPICK',
]);

export function getYtoConfig(): YtoConfig {
  const rawEnv = process.env.YTO_ENV?.trim().toLowerCase();
  const env: YtoEnv = rawEnv === 'production' ? 'production' : 'sandbox';
  return {
    enabled: isCarrierEnvEnabled('YTO'),
    env,
    apiUrl: process.env.YTO_API_URL?.trim() ?? '',
    method: process.env.YTO_METHOD?.trim() ?? '',
    version: process.env.YTO_VERSION?.trim() ?? '',
    clientId: process.env.YTO_CLIENT_ID?.trim() || null,
    secret: process.env.YTO_SECRET?.trim() ?? '',
  };
}

export function hasYtoCredentials(config: YtoConfig): boolean {
  return Boolean(config.apiUrl && config.method && config.version && config.secret);
}

/**
 * YTO standard signature: Base64(MD5(param + method + v + secret)).
 */
export function computeYtoSign(
  paramJson: string,
  method: string,
  version: string,
  secret: string,
): string {
  return createHash('md5')
    .update(`${paramJson}${method}${version}${secret}`, 'utf8')
    .digest('base64');
}

function normalizeYtoUploadTime(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const trimmed = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  const isoCandidate = m ? `${m[1]}T${m[2]}+08:00` : trimmed;
  const parsed = new Date(isoCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function formatYtoAddress(city: unknown, district: unknown): string | null {
  const c = typeof city === 'string' ? city.trim() : '';
  const d = typeof district === 'string' ? district.trim() : '';
  if (c && d && d !== c) return `${c} ${d}`;
  return c || d || null;
}

function parseYtoTraceArray(items: ReadonlyArray<unknown>): UnifiedRawRouteNode[] {
  const nodes: UnifiedRawRouteNode[] = [];
  for (const entry of items) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const acceptTime = normalizeYtoUploadTime(row.upload_Time);
    if (!acceptTime) continue;

    const opCode = typeof row.infoContent === 'string' ? row.infoContent.trim() : '';
    const remark = typeof row.processInfo === 'string' ? row.processInfo.trim() : '';

    nodes.push({
      acceptTime,
      acceptAddress: formatYtoAddress(row.city, row.district),
      opCode: opCode || null,
      remark: remark || opCode || '圆通速递路由更新',
      firstStatusCode: opCode || null,
      secondaryStatusCode: null,
      reasonCode: null,
      reasonRemark: null,
    });
  }
  return nodes;
}

export function classifyYtoNode(
  node: Pick<
    UnifiedRawRouteNode,
    'firstStatusCode' | 'secondaryStatusCode' | 'opCode' | 'reasonCode' | 'remark'
  >,
): ResolvedNodeClassification {
  const op = (node.opCode?.trim() || node.firstStatusCode?.trim() || '').toUpperCase();
  const remark = node.remark || '';

  if (op === 'TMS_RETURN' || /退回|作废|订单取消|取消订单/.test(remark)) {
    return { stage: 'voided', isFinalStatus: true, isException: false };
  }

  if (op === 'SIGNED' && !/签收失败|异常|退回|作废|遗失/.test(remark)) {
    return { stage: 'signed', isFinalStatus: true, isException: false };
  }

  if (op === 'FAILED' || /签收失败|滞留|异常|遗失|破损|拒收|无法联系/.test(remark)) {
    return { stage: 'exception', isFinalStatus: false, isException: true };
  }

  if (op === 'SENT_SCAN' || op === 'INBOUND') {
    return { stage: 'delivering', isFinalStatus: false, isException: false };
  }

  if (op === 'GOT') {
    return { stage: 'collected', isFinalStatus: false, isException: false };
  }

  if (YTO_IN_TRANSIT_OPS.has(op)) {
    return { stage: 'in_transit', isFinalStatus: false, isException: false };
  }

  return defaultClassifyRouteNode(node);
}

async function querySingleYtoWaybill(
  waybillNo: string,
  config: YtoConfig,
  fetchImpl: typeof fetch,
): Promise<{
  nodes: UnifiedRawRouteNode[];
  code: string | null;
  errorMessage: string | null;
  rateLimited: boolean;
}> {
  const startedAt = Date.now();
  const requestId = randomUUID();
  const paramJson = JSON.stringify({ NUMBER: waybillNo });
  const sign = computeYtoSign(paramJson, config.method, config.version, config.secret);

  const form = new URLSearchParams();
  form.set('timestamp', String(Date.now()));
  form.set('param', paramJson);
  form.set('sign', sign);
  form.set('format', 'JSON');

  let response: Response;
  try {
    response = await fetchImpl(config.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      },
      body: form.toString(),
      cache: 'no-store',
    });
  } catch (err) {
    await recordCarrierApiLog({
      carrierCode: 'YTO',
      requestId,
      serviceCode: config.method,
      batchSize: 1,
      apiResultCode: 'NETWORK_ERROR',
      errorCode: null,
      latencyMs: Date.now() - startedAt,
      isSuccess: false,
    });
    throw err;
  }

  const latencyMs = Date.now() - startedAt;
  const rawJson = (await response.json().catch(() => null)) as unknown;

  if (!response.ok || rawJson === null) {
    const httpCode = `HTTP_${response.status}`;
    await recordCarrierApiLog({
      carrierCode: 'YTO',
      requestId,
      serviceCode: config.method,
      batchSize: 1,
      apiResultCode: httpCode,
      errorCode: null,
      latencyMs,
      isSuccess: false,
    });
    return {
      nodes: [],
      code: httpCode,
      errorMessage: `圆通接口返回 HTTP ${response.status}`,
      rateLimited: response.status === 429,
    };
  }

  // Case 1: Array of tracking events
  if (Array.isArray(rawJson)) {
    const nodes = parseYtoTraceArray(rawJson);
    await recordCarrierApiLog({
      carrierCode: 'YTO',
      requestId,
      serviceCode: config.method,
      batchSize: 1,
      apiResultCode: 'OK',
      errorCode: null,
      latencyMs,
      isSuccess: true,
    });
    return { nodes, code: 'OK', errorMessage: null, rateLimited: false };
  }

  // Case 2: Wrapper object (empty result code="1001" or platform error S01-S09)
  const obj = typeof rawJson === 'object' ? (rawJson as Record<string, unknown>) : {};
  const code = obj.code !== undefined && obj.code !== null ? String(obj.code) : null;
  const message =
    typeof obj.message === 'string'
      ? obj.message
      : typeof obj.reason === 'string'
        ? obj.reason
        : null;
  const isEmptySuccess =
    code === '1001' || obj.success === true || obj.success === 'true';

  await recordCarrierApiLog({
    carrierCode: 'YTO',
    requestId,
    serviceCode: config.method,
    batchSize: 1,
    apiResultCode: code,
    errorCode: isEmptySuccess ? null : code,
    latencyMs,
    isSuccess: isEmptySuccess,
  });

  if (isEmptySuccess) {
    return {
      nodes: [],
      code: code ?? '1001',
      errorMessage: null,
      rateLimited: false,
    };
  }

  return {
    nodes: [],
    code,
    errorMessage: message || `圆通接口错误 ${code ?? 'UNKNOWN'}`,
    rateLimited: response.status === 429 || Boolean(code && YTO_RATE_LIMIT_CODES.has(code)),
  };
}

export function createYtoCarrierAdapter(configOverride?: YtoConfig): CarrierAdapter {
  return {
    code: 'YTO',
    maxBatchSize: YTO_MAX_BATCH_SIZE,
    requiresPhoneLast4: false,
    isEnabled() {
      return (configOverride ?? getYtoConfig()).enabled;
    },
    hasCredentials() {
      return hasYtoCredentials(configOverride ?? getYtoConfig());
    },
    classifyNode(node) {
      return classifyYtoNode(node);
    },
    async queryRoutes(
      items: ReadonlyArray<AdapterQueryItem>,
      options?: { fetchImpl?: typeof fetch },
    ): Promise<AdapterBatchResult> {
      const config = configOverride ?? getYtoConfig();
      if (!hasYtoCredentials(config)) {
        throw new Error('圆通开放平台凭据未配置');
      }
      const fetchImpl = options?.fetchImpl ?? fetch;

      const waybills = [
        ...new Set(
          items
            .map((item) => normalizeWaybillNo(item.waybillNo))
            .filter((w): w is string => Boolean(w)),
        ),
      ];

      const routesByWaybill = new Map<string, UnifiedRawRouteNode[]>();
      let lastCode: string | null = null;
      let lastErrorMessage: string | null = null;
      let rateLimited = false;

      for (const waybillNo of waybills) {
        const res = await querySingleYtoWaybill(waybillNo, config, fetchImpl);
        lastCode = res.code;
        if (res.errorMessage) lastErrorMessage = res.errorMessage;
        if (res.rateLimited) rateLimited = true;
        if (!res.errorMessage) {
          routesByWaybill.set(waybillNo, res.nodes);
        }
        if (res.rateLimited) {
          break;
        }
      }

      return {
        routesByWaybill,
        emptyReasonByWaybill: new Map(),
        apiResultCode: lastCode,
        errorCode: lastErrorMessage ? lastCode : null,
        errorMessage: lastErrorMessage,
        rateLimited,
        permissionIssue: false,
      };
    },
  };
}

export const ytoCarrierAdapter: CarrierAdapter = createYtoCarrierAdapter();
