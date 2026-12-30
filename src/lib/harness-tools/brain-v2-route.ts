import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { HARNESS_HEADER_REGION, HARNESS_HEADER_TOKEN, isMonitorId, isMonitorRegion,
  loadHarnessToolsConfig, resolveHarnessEnvironment,
  type BrainV2Scope, type HarnessClientConfig, type MonitorRegion } from './auth';
import { redactBrainV2 } from './brain-v2-redaction';
import { boundedText, machineIdentity, MonitorFailure, monitorHeaders } from './monitor-workspace-authorization';

export class BrainV2Error extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export const brainV2Id = z.string().refine(isMonitorId);
export const brainV2BrandId = z.string().regex(/^(?:brand:[A-Za-z0-9._-]{1,120}|[A-Za-z0-9._-]{1,160})$/)
  .refine(value => value !== '.' && value !== '..' && !value.includes('..'));
export const brainV2ProductId = z.string()
  .regex(/^(?:(?:prod|product)(?::[A-Za-z0-9._-]{1,80}){1,3}|[A-Za-z0-9._-]{1,160})$/)
  .refine(value => value.length <= 160 && value !== '.' && value !== '..' && !value.includes('..'));
export const brainV2VariantId = z.string()
  .regex(/^(?:(?:var|variant)(?::[A-Za-z0-9._-]{1,80}){1,3}|[A-Za-z0-9._-]{1,160})$/)
  .refine(value => value.length <= 160 && value !== '.' && value !== '..' && !value.includes('..'));
export const brainV2Version = z.string().regex(/^[a-f0-9]{64}$/);
export const brainV2PageNumber = (max: number) => z.string().max(6).regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().max(max));
export const brainV2Pagination = {
  page: brainV2PageNumber(1_000).default(1),
  limit: brainV2PageNumber(100).default(25),
};
export const brainV2QueryText = z.string().trim().min(1).max(160).regex(/^[^\p{C}]+$/u);

type Identity = { client: HarnessClientConfig; region: MonitorRegion };
export type BrainV2Identity = Identity & { assertCurrent: () => void };

function identity(request: NextRequest, scope: BrainV2Scope): Identity {
  const client = machineIdentity(request, scope, [HARNESS_HEADER_REGION]);
  const region = request.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !client.allowedRegions?.includes(region)) {
    throw new BrainV2Error(403, 'BRAIN_V2_REGION_FORBIDDEN');
  }
  return { client, region };
}

export function brainV2Parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  return parsed.data;
}

export function brainV2Query<T>(request: NextRequest, schema: z.ZodType<T>): T {
  const params = [...request.nextUrl.searchParams];
  if (new Set(params.map(([name]) => name)).size !== params.length) {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  }
  return brainV2Parse(schema, Object.fromEntries(params));
}

export async function brainV2Body(request: NextRequest, maxBytes = 32_768): Promise<unknown> {
  if (request.nextUrl.search) throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? '')) {
    throw new BrainV2Error(415, 'BRAIN_V2_JSON_REQUIRED');
  }
  const body = await boundedText(request, maxBytes);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new BrainV2Error(400, 'INVALID_BRAIN_V2_JSON');
  }
}

export type BrainV2Params = { params: Promise<{ id: string }> };

export async function brainV2Route(
  request: NextRequest, scope: BrainV2Scope, tool: string, run: (identity: BrainV2Identity) => Promise<unknown>,
  options?: { preserveTopLevelKeys?: readonly string[] },
) {
  try {
    const initial = identity(request, scope);
    const assertCurrent = () => {
      const current = identity(request, scope);
      if (JSON.stringify(initial) !== JSON.stringify(current)) throw new BrainV2Error(403, 'BRAIN_V2_AUTHORITY_CHANGED');
    };
    const read = scope === 'harness.brain.v2.read' && request.method === 'GET';
    if (read && (request.body || request.headers.has('transfer-encoding')
      || (request.headers.has('content-length') && request.headers.get('content-length') !== '0'))) {
      throw new BrainV2Error(400, 'INVALID_BRAIN_V2_REQUEST');
    }
    const outcome = await Promise.resolve().then(() => run({ ...initial, assertCurrent })).then(
      data => ({ data } as const), (error: unknown) => ({ error } as const),
    );
    assertCurrent();
    if ('error' in outcome) throw outcome.error;
    const secrets = [
      request.headers.get(HARNESS_HEADER_TOKEN), initial.client.tokenSha256,
      process.env.AUTH_SECRET, process.env.NEXTAUTH_SECRET,
    ];
    let data: unknown;
    if (options?.preserveTopLevelKeys?.length && outcome.data && typeof outcome.data === 'object' && !Array.isArray(outcome.data)) {
      const preserve = new Set(options.preserveTopLevelKeys);
      const raw = outcome.data as Record<string, unknown>;
      const toRedact: Record<string, unknown> = {};
      const preserved: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(raw)) {
        if (preserve.has(key)) preserved[key] = value;
        else toRedact[key] = value;
      }
      const redacted = redactBrainV2(toRedact, secrets);
      data = { ...(redacted && typeof redacted === 'object' && !Array.isArray(redacted) ? redacted as Record<string, unknown> : {}), ...preserved };
    } else {
      data = redactBrainV2(outcome.data, secrets);
    }
    return NextResponse.json({
      ok: true, schemaVersion: 2, tool,
      environment: resolveHarnessEnvironment(loadHarnessToolsConfig()),
      region: initial.region, observedAt: new Date().toISOString(), data,
    }, { headers: monitorHeaders });
  } catch (error) {
    let status = 503;
    let code = 'BRAIN_V2_UNAVAILABLE';
    if (error instanceof BrainV2Error) {
      ({ status, code } = error);
    } else if (error instanceof MonitorFailure) {
      status = error.status;
      code = status === 401 ? 'BRAIN_V2_UNAUTHORIZED' : status === 403 ? 'BRAIN_V2_FORBIDDEN'
        : status === 413 ? 'BRAIN_V2_BODY_TOO_LARGE' : status === 400 ? 'INVALID_BRAIN_V2_REQUEST' : code;
    }
    return NextResponse.json({ ok: false, code }, { status, headers: monitorHeaders });
  }
}
