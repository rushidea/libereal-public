import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { getSfAccessToken, invalidateSfAccessToken, SfAuthError } from './auth';
import {
  getSfConfig,
  hasSfCredentials,
  normalizePhoneLast4,
  normalizeWaybillNo,
  SF_MAX_BATCH_SIZE,
  SF_SERVICE_SEARCH_ROUTES,
  type SfConfig,
} from './config';
import type { SfRawRouteNode, SfRouteResponseItem } from './types';

export type SfQueryWaybillInput = {
  waybillNo: string;
  checkPhoneLast4?: string | null;
};

export type SfBatchQueryResult = {
  routesByWaybill: Map<string, SfRawRouteNode[]>;
  emptyReasonByWaybill: Map<string, { reasonCode: string[]; reasonRemark: string[] }>;
  apiResultCode: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  rateLimited: boolean;
  permissionIssue: boolean;
};

const TOKEN_EXPIRED_CODES = new Set(['A1001', 'A1002', 'A1004', 'A1008', 'A1011']);
const RATE_LIMIT_CODES = new Set(['A1005']);

function isTokenExpiredResponse(apiResultCode: string | null, errorMsg: string | null): boolean {
  if (apiResultCode && TOKEN_EXPIRED_CODES.has(apiResultCode)) return true;
  if (errorMsg && /token|令牌|认证失效|过期/i.test(errorMsg)) return true;
  return false;
}

function isPermissionOrPhoneError(errorCode: string | null, errorMsg: string | null): boolean {
  const combined = `${errorCode ?? ''} ${errorMsg ?? ''}`;
  return /phone|手机|尾号|权限|S0002|A1007/i.test(combined);
}

function normalizeRawNode(raw: Record<string, unknown>): SfRawRouteNode | null {
  const acceptTime = typeof raw.acceptTime === 'string' ? raw.acceptTime.trim() : '';
  const remark = typeof raw.remark === 'string' ? raw.remark.trim() : '';
  if (!acceptTime || !remark) return null;

  return {
    acceptTime,
    acceptAddress: typeof raw.acceptAddress === 'string' ? raw.acceptAddress.trim() || null : null,
    opCode: raw.opCode !== undefined && raw.opCode !== null ? String(raw.opCode).trim() || null : null,
    remark,
    firstStatusCode: raw.firstStatusCode !== undefined && raw.firstStatusCode !== null
      ? String(raw.firstStatusCode).trim() || null
      : null,
    secondaryStatusCode: raw.secondaryStatusCode !== undefined && raw.secondaryStatusCode !== null
      ? String(raw.secondaryStatusCode).trim() || null
      : null,
    reasonCode: raw.reasonCode !== undefined && raw.reasonCode !== null
      ? String(raw.reasonCode).trim() || null
      : null,
    reasonRemark: typeof raw.reasonRemark === 'string' ? raw.reasonRemark.trim() || null : null,
  };
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
}

function parseRouteResps(msgData: unknown): Array<SfRouteResponseItem & {
  reasonCode: string[];
  reasonRemark: string[];
}> {
  if (!msgData || typeof msgData !== 'object') return [];
  const dataObj = msgData as Record<string, unknown>;
  const list = Array.isArray(dataObj.routeResps) ? dataObj.routeResps : [];
  const results: Array<SfRouteResponseItem & { reasonCode: string[]; reasonRemark: string[] }> = [];

  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const mailNo = normalizeWaybillNo(typeof item.mailNo === 'string' ? item.mailNo : '');
    if (!mailNo) continue;
    const rawRoutes = Array.isArray(item.routes) ? item.routes : [];
    const routes: SfRawRouteNode[] = [];
    for (const r of rawRoutes) {
      if (!r || typeof r !== 'object') continue;
      const normalized = normalizeRawNode(r as Record<string, unknown>);
      if (normalized) routes.push(normalized);
    }
    results.push({
      mailNo,
      routes,
      reasonCode: parseStringArray(item.reasonCode),
      reasonRemark: parseStringArray(item.reasonRemark),
    });
  }
  return results;
}

async function writeSfApiLog(entry: {
  requestId: string;
  serviceCode: string;
  batchSize: number;
  apiResultCode: string | null;
  errorCode: string | null;
  latencyMs: number;
  isSuccess: boolean;
}): Promise<void> {
  try {
    await prisma.sfApiLog.create({ data: entry });
  } catch {
    // Audit logging must not crash tracking queries.
  }
}

async function executeSingleBatch(
  batch: SfQueryWaybillInput[],
  config: SfConfig,
  fetchImpl: typeof fetch,
  allowTokenRetry: boolean,
): Promise<SfBatchQueryResult> {
  const startedAt = Date.now();
  const requestId = randomUUID();
  const waybills = batch.map((item) => item.waybillNo);
  const phones = batch.map((item) => normalizePhoneLast4(item.checkPhoneLast4));
  const includePhones = phones.every((p): p is string => Boolean(p));

  let accessToken: string;
  try {
    accessToken = await getSfAccessToken({ config, fetchImpl });
  } catch (err) {
    const code = err instanceof SfAuthError ? err.apiResultCode ?? err.code : 'SF_AUTH_ERROR';
    await writeSfApiLog({
      requestId,
      serviceCode: SF_SERVICE_SEARCH_ROUTES,
      batchSize: batch.length,
      apiResultCode: code,
      errorCode: null,
      latencyMs: Date.now() - startedAt,
      isSuccess: false,
    });
    throw err;
  }

  const msgData: Record<string, unknown> = {
    language: 'zh-CN',
    trackingType: '1',
    trackingNumber: waybills,
    methodType: '1',
  };
  if (includePhones) {
    msgData.checkPhoneNo = phones.join(',');
  }

  const form = new URLSearchParams();
  form.set('partnerID', config.partnerId);
  form.set('requestID', requestId);
  form.set('serviceCode', SF_SERVICE_SEARCH_ROUTES);
  form.set('timestamp', String(Date.now()));
  form.set('accessToken', accessToken);
  form.set('msgData', JSON.stringify(msgData));

  let response: Response;
  try {
    response = await fetchImpl(config.apiBaseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      },
      body: form.toString(),
      cache: 'no-store',
    });
  } catch (err) {
    await writeSfApiLog({
      requestId,
      serviceCode: SF_SERVICE_SEARCH_ROUTES,
      batchSize: batch.length,
      apiResultCode: 'NETWORK_ERROR',
      errorCode: null,
      latencyMs: Date.now() - startedAt,
      isSuccess: false,
    });
    throw err;
  }

  const latencyMs = Date.now() - startedAt;
  const rawJson = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !rawJson) {
    await writeSfApiLog({
      requestId,
      serviceCode: SF_SERVICE_SEARCH_ROUTES,
      batchSize: batch.length,
      apiResultCode: `HTTP_${response.status}`,
      errorCode: null,
      latencyMs,
      isSuccess: false,
    });
    return {
      routesByWaybill: new Map(),
      emptyReasonByWaybill: new Map(),
      apiResultCode: `HTTP_${response.status}`,
      errorCode: null,
      errorMessage: `顺丰接口返回 HTTP ${response.status}`,
      rateLimited: response.status === 429,
      permissionIssue: false,
    };
  }

  const apiResultCode = typeof rawJson.apiResultCode === 'string' ? rawJson.apiResultCode : null;
  const apiErrorMsg = typeof rawJson.apiErrorMsg === 'string' ? rawJson.apiErrorMsg : null;

  if (apiResultCode !== 'A1000') {
    await writeSfApiLog({
      requestId,
      serviceCode: SF_SERVICE_SEARCH_ROUTES,
      batchSize: batch.length,
      apiResultCode,
      errorCode: null,
      latencyMs,
      isSuccess: false,
    });

    if (allowTokenRetry && isTokenExpiredResponse(apiResultCode, apiErrorMsg)) {
      await invalidateSfAccessToken(config);
      return executeSingleBatch(batch, config, fetchImpl, false);
    }

    return {
      routesByWaybill: new Map(),
      emptyReasonByWaybill: new Map(),
      apiResultCode,
      errorCode: null,
      errorMessage: apiErrorMsg || `网关错误 ${apiResultCode ?? 'UNKNOWN'}`,
      rateLimited: Boolean(apiResultCode && RATE_LIMIT_CODES.has(apiResultCode)),
      permissionIssue: isPermissionOrPhoneError(apiResultCode, apiErrorMsg),
    };
  }

  let parsedData: Record<string, unknown> | null = null;
  if (typeof rawJson.apiResultData === 'string') {
    try {
      parsedData = JSON.parse(rawJson.apiResultData) as Record<string, unknown>;
    } catch {
      parsedData = null;
    }
  } else if (rawJson.apiResultData && typeof rawJson.apiResultData === 'object') {
    parsedData = rawJson.apiResultData as Record<string, unknown>;
  }

  if (!parsedData) {
    await writeSfApiLog({
      requestId,
      serviceCode: SF_SERVICE_SEARCH_ROUTES,
      batchSize: batch.length,
      apiResultCode,
      errorCode: 'PARSE_ERROR',
      latencyMs,
      isSuccess: false,
    });
    return {
      routesByWaybill: new Map(),
      emptyReasonByWaybill: new Map(),
      apiResultCode,
      errorCode: 'PARSE_ERROR',
      errorMessage: '顺丰业务响应解析失败',
      rateLimited: false,
      permissionIssue: false,
    };
  }

  const businessSuccess = parsedData.success === true || parsedData.success === 'true';
  const errorCode = typeof parsedData.errorCode === 'string' ? parsedData.errorCode : null;
  const errorMsg = typeof parsedData.errorMsg === 'string' ? parsedData.errorMsg : null;

  await writeSfApiLog({
    requestId,
    serviceCode: SF_SERVICE_SEARCH_ROUTES,
    batchSize: batch.length,
    apiResultCode,
    errorCode,
    latencyMs,
    isSuccess: businessSuccess,
  });

  if (!businessSuccess) {
    return {
      routesByWaybill: new Map(),
      emptyReasonByWaybill: new Map(),
      apiResultCode,
      errorCode,
      errorMessage: errorMsg || `业务错误 ${errorCode ?? 'UNKNOWN'}`,
      rateLimited: false,
      permissionIssue: isPermissionOrPhoneError(errorCode, errorMsg),
    };
  }

  const routeResps = parseRouteResps(parsedData.msgData);
  const routesByWaybill = new Map<string, SfRawRouteNode[]>();
  const emptyReasonByWaybill = new Map<string, { reasonCode: string[]; reasonRemark: string[] }>();
  for (const resp of routeResps) {
    routesByWaybill.set(resp.mailNo, resp.routes);
    if (resp.reasonCode.length > 0 || resp.reasonRemark.length > 0) {
      emptyReasonByWaybill.set(resp.mailNo, {
        reasonCode: resp.reasonCode,
        reasonRemark: resp.reasonRemark,
      });
    }
  }

  return {
    routesByWaybill,
    emptyReasonByWaybill,
    apiResultCode,
    errorCode,
    errorMessage: null,
    rateLimited: false,
    permissionIssue: false,
  };
}

/**
 * Queries SF Express routes in compliant batches (<= 10 waybills per request),
 * isolating items with vs without checkPhoneLast4 so checkPhoneNo stays strictly aligned.
 */
export async function querySfRoutes(
  items: ReadonlyArray<SfQueryWaybillInput>,
  options: { config?: SfConfig; fetchImpl?: typeof fetch } = {},
): Promise<SfBatchQueryResult> {
  const config = options.config ?? getSfConfig();
  if (!hasSfCredentials(config)) {
    throw new SfAuthError('顺丰开放平台凭据未配置', 'SF_CREDENTIALS_MISSING');
  }
  const fetchImpl = options.fetchImpl ?? fetch;

  const deduped = new Map<string, SfQueryWaybillInput>();
  for (const item of items) {
    const waybillNo = normalizeWaybillNo(item.waybillNo);
    if (!waybillNo) continue;
    const phoneLast4 = normalizePhoneLast4(item.checkPhoneLast4);
    const existing = deduped.get(waybillNo);
    if (!existing || (!existing.checkPhoneLast4 && phoneLast4)) {
      deduped.set(waybillNo, { waybillNo, checkPhoneLast4: phoneLast4 });
    }
  }

  const withPhone: SfQueryWaybillInput[] = [];
  const withoutPhone: SfQueryWaybillInput[] = [];
  for (const entry of deduped.values()) {
    if (entry.checkPhoneLast4) withPhone.push(entry);
    else withoutPhone.push(entry);
  }

  const batches: SfQueryWaybillInput[][] = [];
  for (const group of [withPhone, withoutPhone]) {
    for (let i = 0; i < group.length; i += SF_MAX_BATCH_SIZE) {
      batches.push(group.slice(i, i + SF_MAX_BATCH_SIZE));
    }
  }

  const combinedRoutes = new Map<string, SfRawRouteNode[]>();
  const combinedEmptyReasons = new Map<string, { reasonCode: string[]; reasonRemark: string[] }>();
  let lastApiResultCode: string | null = null;
  let lastErrorCode: string | null = null;
  let lastErrorMessage: string | null = null;
  let rateLimited = false;
  let permissionIssue = false;

  for (const batch of batches) {
    const res = await executeSingleBatch(batch, config, fetchImpl, true);
    lastApiResultCode = res.apiResultCode;
    if (res.errorCode) lastErrorCode = res.errorCode;
    if (res.errorMessage) lastErrorMessage = res.errorMessage;
    if (res.rateLimited) rateLimited = true;
    if (res.permissionIssue) permissionIssue = true;

    for (const [waybill, routes] of res.routesByWaybill.entries()) {
      combinedRoutes.set(waybill, routes);
    }
    for (const [waybill, reason] of res.emptyReasonByWaybill.entries()) {
      combinedEmptyReasons.set(waybill, reason);
    }

    if (res.rateLimited) {
      break;
    }
  }

  return {
    routesByWaybill: combinedRoutes,
    emptyReasonByWaybill: combinedEmptyReasons,
    apiResultCode: lastApiResultCode,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
    rateLimited,
    permissionIssue,
  };
}
