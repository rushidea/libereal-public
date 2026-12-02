import { NextRequest, NextResponse } from 'next/server';
import { PurchaseError } from '@/lib/purchase-terms';
import { getPublicSiteOrigin } from '@/lib/site-url';
import { HARNESS_HEADER_REGION, harnessError, isMonitorId, isMonitorRegion, type HarnessErrorClass, type MonitorRegion } from './auth';
import type { BrainEnvelope } from './brain-contract';
import { HarnessServiceError } from './inquiry-tools-service';
import { boundedText, machineIdentity, monitorHeaders, MonitorFailure } from './monitor-workspace-authorization';
import { SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';

function failure(status: number, kind: HarnessErrorClass, code: string, message: string) {
  const response = harnessError(status, kind, code, message, status >= 500);
  for (const [name, value] of Object.entries(monitorHeaders)) response.headers.set(name, value);
  return response;
}
export const BRAIN_CONTRACT_HEADER = 'x-libereal-harness-brain-contract';
type BrainIdentity = { region: MonitorRegion; clientId: string };
function authorize(req: NextRequest, chain = false): BrainIdentity {
  const declared = [process.env.AUTH_URL, process.env.NEXTAUTH_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean);
  const staging = declared.every(value => {
    try { return new URL(value!).origin === SUPERVISOR_STAGING_ORIGIN; } catch { return false; }
  });
  if (!staging || getPublicSiteOrigin() !== SUPERVISOR_STAGING_ORIGIN) throw new MonitorFailure(403, 'brain_site_forbidden');
  const client = machineIdentity(req, 'harness.brain.read', chain ? [HARNESS_HEADER_REGION, BRAIN_CONTRACT_HEADER] : [HARNESS_HEADER_REGION]);
  const region = req.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !client.allowedRegions?.includes(region)) throw new MonitorFailure(403, 'brain_region_forbidden');
  return { region, clientId: client.clientId };
}
function safeFailure(error: unknown) {
  if (error instanceof MonitorFailure) {
    if (error.status === 400) return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    if (error.status === 413) return failure(413, 'validation_error', 'BRAIN_BODY_TOO_LARGE', '请求体过大');
    if (error.status === 401) return failure(401, 'unauthorized', 'BRAIN_UNAUTHORIZED', '机器身份缺少凭据或凭据无效');
    if (error.status === 403) return failure(403, 'forbidden', 'BRAIN_FORBIDDEN', '此机器身份无权读取本区域的测试站数据');
    if (error.status === 503) return failure(503, 'disabled', 'BRAIN_DISABLED', '网站机器身份读取服务暂不可用');
  }
  if (error instanceof HarnessServiceError || error instanceof PurchaseError) {
    if (error instanceof HarnessServiceError && error.code === 'BRAIN_EVENT_CURSOR_STALE') {
      return failure(409, 'version_conflict', error.code, '事件游标的来源已变化，请重新核对待办');
    }
    if (error.status === 404) return failure(404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND', '未找到这张单据');
    if (error.status === 400) return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    if (error.status === 409) return failure(409, 'version_conflict', 'BRAIN_VERSION_CONFLICT', '单据状态已变化，请刷新后重试');
  }
  return failure(503, 'internal_error', 'BRAIN_READ_UNAVAILABLE', '暂时无法读取网站业务数据，请稍后重试');
}

type Options = { method: 'GET' | 'POST'; query?: boolean; chain?: boolean };
async function brainRead<T extends object>(req: NextRequest, options: Options, read: (identity: BrainIdentity) => Promise<T>) {
  try {
    const identity = authorize(req, options.chain);
    if (req.method !== options.method) return failure(405, 'validation_error', 'BRAIN_METHOD_FORBIDDEN', options.method === 'GET' ? '此入口仅接受 GET' : '此入口仅接受 POST');
    if ((!options.query && req.nextUrl.search) || (options.chain && req.headers.has(BRAIN_CONTRACT_HEADER)
      && req.headers.get(BRAIN_CONTRACT_HEADER) !== '2')) return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    if (options.method === 'GET' && (req.body || req.headers.has('transfer-encoding')
      || (req.headers.has('content-length') && req.headers.get('content-length') !== '0'))) {
      return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    }
    if (options.method === 'POST' && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') ?? '')) {
      return failure(415, 'validation_error', 'INVALID_BRAIN_MEDIA_TYPE', '请使用 JSON 请求体');
    }
    // Errors, including missing objects and stale cursors, require the same post-read authority check as data.
    const result = await Promise.resolve().then(() => read(identity)).then(data => ({ data } as const), (error: unknown) => ({ error } as const));
    const current = authorize(req, options.chain);
    if (current.region !== identity.region || current.clientId !== identity.clientId) throw new MonitorFailure(403, 'brain_identity_changed');
    if ('error' in result) return safeFailure(result.error);
    const data = result.data;
    const out: BrainEnvelope<T> = { ...data, ok: true, schemaVersion: 1, environment: 'staging', region: identity.region, readAt: new Date().toISOString() };
    const headers = new Headers(monitorHeaders);
    if (options.chain && req.headers.get(BRAIN_CONTRACT_HEADER) === '2') headers.set(BRAIN_CONTRACT_HEADER, '2');
    if ('objectVersion' in data) headers.set('ETag', 'W/"' + data.objectVersion + '"');
    return NextResponse.json(out, { headers });
  } catch (error) { return safeFailure(error); }
}

export function brainGet<T extends object>(req: NextRequest, read: (region: MonitorRegion, clientId: string) => Promise<T>, options: boolean | 'chain' = false) {
  return brainRead(req, { method: 'GET', query: options === true, chain: options === 'chain' }, identity => read(identity.region, identity.clientId));
}

export function brainDraftPost<T extends object>(req: NextRequest, read: (raw: unknown) => Promise<T>) {
  return brainRead(req, { method: 'POST' }, async () => {
    const text = await boundedText(req, 16_384);
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { throw new MonitorFailure(400, 'invalid_brain_json'); }
    return read(raw);
  });
}
export type BrainParams = { params: Promise<{ id: string }> };
export async function readBrainId(args: BrainParams) {
  const { id } = await args.params;
  if (!isMonitorId(id)) throw new HarnessServiceError(400, 'validation_error', 'INVALID_BRAIN_ID', '单据编号无效');
  return id;
}
