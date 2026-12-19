import { NextRequest, NextResponse } from 'next/server';
import { PurchaseError } from '@/lib/purchase-terms';
import { getPublicSiteOrigin } from '@/lib/site-url';
import { brainWriteTargetAllowed, HARNESS_HEADER_REGION, harnessError, isMonitorId, isMonitorRegion,
  loadHarnessToolsConfig, resolveHarnessEnvironment,
  type BrainWriteTarget, type HarnessClientConfig, type HarnessErrorClass, type MonitorRegion } from './auth';
import { brainDraftActions } from './brain-actions';
import type { BrainEnvelope, BrainOrderChain } from './brain-contract';
import { brainWriteScope } from './brain-write-contract';
import { isBrainActionAdmitted } from './brain-write-effects';
import { HarnessServiceError } from './inquiry-tools-service';
import { boundedText, machineIdentity, monitorHeaders, MonitorFailure } from './monitor-workspace-authorization';
import { SUPERVISOR_PRODUCTION_ORIGIN, SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';

function failure(status: number, kind: HarnessErrorClass, code: string, message: string) {
  const response = harnessError(status, kind, code, message, status >= 500);
  for (const [name, value] of Object.entries(monitorHeaders)) response.headers.set(name, value);
  return response;
}
export const BRAIN_CONTRACT_HEADER = 'x-libereal-harness-brain-contract';
const BRAIN_WRITE_CAPABILITY_HEADER = 'x-libereal-harness-brain-write';
type BrainIdentity = { region: MonitorRegion; clientId: string; client: HarnessClientConfig };
type Options = { method: 'GET' | 'POST'; query?: boolean; chain?: boolean };
export function assertBrainStagingSite() {
  const expectedEnv = resolveHarnessEnvironment(loadHarnessToolsConfig());
  const expectedOrigin = expectedEnv === 'production' ? SUPERVISOR_PRODUCTION_ORIGIN : SUPERVISOR_STAGING_ORIGIN;
  const declared = [process.env.AUTH_URL, process.env.NEXTAUTH_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean);
  const matches = declared.every(value => {
    try { return new URL(value!).origin === expectedOrigin; } catch { return false; }
  });
  if (!matches || getPublicSiteOrigin() !== expectedOrigin) throw new MonitorFailure(403, 'brain_site_forbidden');
}
function authorize(req: NextRequest, options: Options): BrainIdentity {
  assertBrainStagingSite();
  const headers: string[] = [HARNESS_HEADER_REGION];
  if (options.chain) headers.push(BRAIN_CONTRACT_HEADER);
  if (options.chain || options.method === 'POST') headers.push(BRAIN_WRITE_CAPABILITY_HEADER);
  const client = machineIdentity(req, 'harness.brain.read', headers);
  const region = req.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !client.allowedRegions?.includes(region)) throw new MonitorFailure(403, 'brain_region_forbidden');
  return { region, clientId: client.clientId, client };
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

function writeReady(identity: BrainIdentity, target: Omit<BrainWriteTarget, 'afterSaleCaseId'>, code: unknown, caseIds: string[]) {
  const action = brainDraftActions.find(candidate => candidate.actionCode === code);
  if (!action || !isBrainActionAdmitted(action.actionCode)) return false;
  const scope = brainWriteScope(action);
  if (scope === 'harness.brain.write.l3' && !identity.client.brainWrite?.approval) return false;
  const allowed = (afterSaleCaseId?: string) => brainWriteTargetAllowed(identity.client, scope, identity.region, { ...target, afterSaleCaseId });
  return action.domain === 'after_sale' ? caseIds.some(allowed) : allowed();
}

function displayWriteCapabilities<T extends object>(data: T, identity: BrainIdentity): T {
  if ('actionCode' in data && 'subjectId' in data && isMonitorId(data.subjectId)
    && 'subjectKind' in data && (data.subjectKind === 'order' || data.subjectKind === 'inquiry')) {
    const caseIds = 'afterSaleCaseId' in data && isMonitorId(data.afterSaleCaseId) ? [data.afterSaleCaseId] : [];
    return { ...data, phase3WriteReady: writeReady(identity, { subjectKind: data.subjectKind, subjectId: data.subjectId }, data.actionCode, caseIds) };
  }
  if ('availableActions' in data && Array.isArray(data.availableActions)) {
    const target: BrainWriteTarget | null = 'orderId' in data && isMonitorId(data.orderId) ? { subjectKind: 'order', subjectId: data.orderId }
      : 'inquiryId' in data && isMonitorId(data.inquiryId) ? { subjectKind: 'inquiry', subjectId: data.inquiryId } : null;
    if (!target) return data;
    const order = data as Partial<BrainOrderChain>;
    const caseIds = order.stages?.afterSale.cases.map(row => row.caseId).filter(isMonitorId) ?? [];
    return { ...data, availableActions: data.availableActions.map(row => ({
      ...row, phase3WriteReady: writeReady(identity, target, row.actionCode, caseIds),
    })) };
  }
  return data;
}

async function brainRead<T extends object>(req: NextRequest, options: Options, read: (identity: BrainIdentity) => Promise<T>) {
  try {
    const identity = authorize(req, options);
    if (req.method !== options.method) return failure(405, 'validation_error', 'BRAIN_METHOD_FORBIDDEN', options.method === 'GET' ? '此入口仅接受 GET' : '此入口仅接受 POST');
    const contract = req.headers.get(BRAIN_CONTRACT_HEADER);
    const writeCapability = req.headers.get(BRAIN_WRITE_CAPABILITY_HEADER);
    if ((!options.query && req.nextUrl.search) || (options.chain && contract !== null && contract !== '2')
      || (writeCapability !== null && (writeCapability !== '1' || options.chain && contract !== '2'))) {
      return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    }
    if (options.method === 'GET' && (req.body || req.headers.has('transfer-encoding')
      || (req.headers.has('content-length') && req.headers.get('content-length') !== '0'))) {
      return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    }
    if (options.method === 'POST' && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') ?? '')) {
      return failure(415, 'validation_error', 'INVALID_BRAIN_MEDIA_TYPE', '请使用 JSON 请求体');
    }
    // Errors, including missing objects and stale cursors, require the same post-read authority check as data.
    const result = await Promise.resolve().then(() => read(identity)).then(data => ({ data } as const), (error: unknown) => ({ error } as const));
    const current = authorize(req, options);
    if (current.region !== identity.region || current.clientId !== identity.clientId) throw new MonitorFailure(403, 'brain_identity_changed');
    if ('error' in result) return safeFailure(result.error);
    // Display capability does not participate in the authoritative object or draft hashes.
    const data = writeCapability === '1' ? displayWriteCapabilities(result.data, current) : result.data;
    const out: BrainEnvelope<T> = {
      ...data, ok: true, schemaVersion: 1,
      environment: resolveHarnessEnvironment(loadHarnessToolsConfig()),
      region: identity.region, readAt: new Date().toISOString(),
    };
    const headers = new Headers(monitorHeaders);
    if (options.chain && contract === '2') headers.set(BRAIN_CONTRACT_HEADER, '2');
    if (writeCapability === '1') headers.set(BRAIN_WRITE_CAPABILITY_HEADER, '1');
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
