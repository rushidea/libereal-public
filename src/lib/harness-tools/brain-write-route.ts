import { NextRequest, NextResponse } from 'next/server';
import { PurchaseError } from '@/lib/purchase-terms';
import { brainWriteTargetAllowed, HARNESS_HEADER_REGION, harnessError, isMonitorRegion, type BrainWriteScope } from './auth';
import { assertBrainStagingSite } from './brain-route';
import { commitBrainAction, requestBrainApproval } from './brain-write';
import { brainWriteScope, BrainWriteError, invalidBrainWrite, parseBrainWriteInput,
  type BrainWriteAuthority, type BrainWriteInput } from './brain-write-contract';
import { HarnessServiceError } from './inquiry-tools-service';
import { boundedText, machineIdentity, MonitorFailure, monitorHeaders } from './monitor-workspace-authorization';

function authorize(req: NextRequest, scope: BrainWriteScope, input: BrainWriteInput) {
  assertBrainStagingSite();
  const principal = machineIdentity(req, scope, [HARNESS_HEADER_REGION]);
  const region = req.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !brainWriteTargetAllowed(principal, scope, region, input)) {
    throw new MonitorFailure(403, 'brain_write_scope_forbidden');
  }
  return { clientId: principal.clientId, region, scope,
    ...(scope === 'harness.brain.write.l3' ? { approval: principal.brainWrite?.approval } : {}) };
}

function routeError(error: unknown): BrainWriteError {
  if (error instanceof BrainWriteError) return error;
  if (error instanceof MonitorFailure) {
    if (error.status === 401) return new BrainWriteError(401, 'unauthorized', 'BRAIN_UNAUTHORIZED', '机器身份缺少凭据或凭据无效。');
    if (error.status === 403) return new BrainWriteError(403, 'forbidden', 'BRAIN_FORBIDDEN', '此身份无权在本测试站和区域办理这张单据。');
    if (error.status === 413) return new BrainWriteError(413, 'validation_error', 'BRAIN_BODY_TOO_LARGE', '请求体过大。');
    if (error.status === 400) return new BrainWriteError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '写入请求字段或格式无效。');
    if (error.status === 503) return new BrainWriteError(503, 'disabled', 'BRAIN_DISABLED', '网站机器身份服务暂不可用。');
  }
  if (error instanceof HarnessServiceError || error instanceof PurchaseError) {
    if (error.status === 400) return new BrainWriteError(400, 'validation_error', 'INVALID_BRAIN_REQUEST', '写入请求字段或格式无效。');
    if (error.status === 404) return new BrainWriteError(404, 'not_found', 'BRAIN_OBJECT_NOT_FOUND', '未找到这张单据。');
    if (error.status === 409) return new BrainWriteError(409, 'version_conflict', 'BRAIN_WRITE_CONFLICT', '单据状态或业务依据已变化，请重新核对。');
  }
  return new BrainWriteError(503, 'internal_error', 'BRAIN_WRITE_UNAVAILABLE', '网站暂时无法处理这次操作，请核对原回执后再试。');
}

function failure(error: unknown) {
  const safe = routeError(error);
  const response = harnessError(safe.status, safe.kind, safe.code, safe.message, safe.status >= 500);
  for (const [name, value] of Object.entries(monitorHeaders)) response.headers.set(name, value);
  return response;
}

export async function brainWritePost(req: NextRequest, challenge: boolean) {
  let authority: BrainWriteAuthority | undefined;
  try {
    assertBrainStagingSite();
    if (req.headers.has('cookie') || req.headers.has('authorization')) throw new MonitorFailure(403, 'brain_machine_only');
    if (req.method !== 'POST') throw new BrainWriteError(405, 'validation_error', 'BRAIN_METHOD_FORBIDDEN', '此入口仅接受 POST。');
    if (req.nextUrl.search) return invalidBrainWrite();
    if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') ?? '')) {
      throw new BrainWriteError(415, 'validation_error', 'INVALID_BRAIN_MEDIA_TYPE', '请使用 JSON 请求体。');
    }
    // Preserve room for the phase-2 parameters plus the approval proof and write envelope.
    const text = await boundedText(req, 32_768);
    let raw: unknown;
    try { raw = JSON.parse(text); } catch { return invalidBrainWrite(); }
    const input = parseBrainWriteInput(raw, challenge);
    const scope = brainWriteScope(input.action);
    if (challenge && scope !== 'harness.brain.write.l3') throw new MonitorFailure(403, 'brain_challenge_scope_forbidden');
    const initial = authorize(req, scope, input);
    const originalApproval = JSON.stringify(initial.approval);
    authority = { ...initial, assertCurrent() {
      const current = authorize(req, scope, input);
      if (initial.region !== current.region || initial.clientId !== current.clientId || originalApproval !== JSON.stringify(current.approval)) {
        throw new MonitorFailure(403, 'brain_write_authority_changed');
      }
    } };
    const result = await (challenge ? requestBrainApproval(input, authority) : commitBrainAction(input, authority));
    authority.assertCurrent();
    return NextResponse.json(result, { headers: monitorHeaders });
  } catch (error) {
    try { authority?.assertCurrent(); } catch (revoked) { return failure(revoked); }
    return failure(error);
  }
}
