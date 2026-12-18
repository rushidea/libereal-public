import type { NextRequest } from 'next/server';
import { HARNESS_HEADER_REGION, isMonitorRegion, type KnocketScope } from './auth';
import { boundedText, machineIdentity, monitorFail, MonitorFailure, strictParams } from './monitor-workspace-authorization';

export function authorizeKnocketHarness(req: NextRequest, scope: KnocketScope) {
  const client = machineIdentity(req, scope, [HARNESS_HEADER_REGION]);
  const region = req.headers.get(HARNESS_HEADER_REGION);
  if (!isMonitorRegion(region) || !client.allowedRegions?.includes(region)) {
    monitorFail(403, 'knocket_region_forbidden');
  }
  return { clientId: client.clientId, region };
}

export function knocketGetParameters(req: NextRequest, keys: readonly string[]) {
  const length = req.headers.get('content-length');
  if (req.body !== null || req.headers.has('transfer-encoding') || (length !== null && length !== '0')) {
    monitorFail(400, 'invalid_knocket_request');
  }
  const params = req.nextUrl.searchParams;
  strictParams(params, [], keys);
  return Object.fromEntries(params);
}

export async function knocketPostJson(req: NextRequest, maxBytes = 32_768): Promise<unknown> {
  if (req.nextUrl.search) monitorFail(400, 'invalid_knocket_parameters');
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    monitorFail(415, 'knocket_unsupported_media_type');
  }
  try {
    return JSON.parse(await boundedText(req, maxBytes));
  } catch (error) {
    if (error instanceof MonitorFailure) throw error;
    monitorFail(400, 'invalid_knocket_request');
  }
}
