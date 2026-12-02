import { NextRequest, NextResponse } from 'next/server';
import { PurchaseError } from '@/lib/purchase-terms';
import { getPublicSiteOrigin } from '@/lib/site-url';
import { HARNESS_HEADER_REGION, harnessError, isMonitorId, isMonitorRegion, type HarnessErrorClass, type MonitorRegion } from './auth';
import type { BrainEnvelope, BrainInquiryChain, BrainOrderChain, BrainOverview, BrainQueue } from './brain-contract';
import { HarnessServiceError } from './inquiry-tools-service';
import { machineIdentity, monitorHeaders, MonitorFailure } from './monitor-workspace-authorization';
import { SUPERVISOR_STAGING_ORIGIN } from './supervisor-grant';

function failure(status: number, kind: HarnessErrorClass, code: string, message: string) {
  const response = harnessError(status, kind, code, message, status >= 500);
  for (const [name, value] of Object.entries(monitorHeaders)) response.headers.set(name, value);
  return response;
}
function authorize(req: NextRequest): MonitorRegion {
  const declared = [process.env.AUTH_URL, process.env.NEXTAUTH_URL, process.env.NEXT_PUBLIC_SITE_URL].filter(Boolean);
  const staging = declared.every(value => {
    try { return new URL(value!).origin === SUPERVISOR_STAGING_ORIGIN; } catch { return false; }
  });
  if (!staging || getPublicSiteOrigin() !== SUPERVISOR_STAGING_ORIGIN) throw new MonitorFailure(403, 'brain_site_forbidden');
  const client = machineIdentity(req, 'harness.brain.read', [HARNESS_HEADER_REGION]);
  const region = req.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !client.allowedRegions?.includes(region)) throw new MonitorFailure(403, 'brain_region_forbidden');
  return region;
}
function safeFailure(error: unknown) {
  if (error instanceof MonitorFailure) {
    if (error.status === 401) return failure(401, 'unauthorized', 'BRAIN_UNAUTHORIZED', '机器身份缺少凭据或凭据无效');
    if (error.status === 403) return failure(403, 'forbidden', 'BRAIN_FORBIDDEN', '此机器身份无权读取本区域的测试站数据');
    if (error.status === 503) return failure(503, 'disabled', 'BRAIN_DISABLED', '网站机器身份读取服务暂不可用');
  }
  if (error instanceof HarnessServiceError || error instanceof PurchaseError) {
    if (error.status === 404) return failure(404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND', '未找到这张单据');
    if (error.status === 400) return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    if (error.status === 409) return failure(409, 'version_conflict', 'BRAIN_VERSION_CONFLICT', '单据状态已变化，请刷新后重试');
  }
  return failure(503, 'internal_error', 'BRAIN_READ_UNAVAILABLE', '暂时无法读取网站业务数据，请稍后重试');
}

type Payload = BrainOverview | BrainQueue | BrainOrderChain | BrainInquiryChain;
export async function brainGet<T extends Payload>(req: NextRequest, read: (region: MonitorRegion) => Promise<T>, queue = false) {
  try {
    const region = authorize(req);
    if (req.method !== 'GET') return failure(405, 'validation_error', 'BRAIN_METHOD_FORBIDDEN', '此入口仅接受 GET');
    if ((!queue && req.nextUrl.search) || req.body || req.headers.has('transfer-encoding')
      || (req.headers.has('content-length') && req.headers.get('content-length') !== '0')) {
      return failure(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '读取参数无效');
    }
    // Capture even "not found" before rechecking. A slow read must not disclose existence after revocation.
    const result = await read(region).then(data => ({ data } as const), (error: unknown) => ({ error } as const));
    if (authorize(req) !== region) throw new MonitorFailure(403, 'brain_region_forbidden');
    if ('error' in result) return safeFailure(result.error);
    const data = result.data;
    const out: BrainEnvelope<T> = { ...data, ok: true, schemaVersion: 1, environment: 'staging', region, readAt: new Date().toISOString() };
    const headers = new Headers(monitorHeaders);
    if ('objectVersion' in data) headers.set('ETag', 'W/"' + data.objectVersion + '"');
    return NextResponse.json(out, { headers });
  } catch (error) { return safeFailure(error); }
}
export type BrainParams = { params: Promise<{ id: string }> };
export async function readBrainId(args: BrainParams) {
  const { id } = await args.params;
  if (!isMonitorId(id)) throw new HarnessServiceError(400, 'validation_error', 'INVALID_BRAIN_ID', '单据编号无效');
  return id;
}
