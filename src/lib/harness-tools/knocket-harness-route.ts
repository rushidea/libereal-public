import type { NextRequest } from 'next/server';
import { HARNESS_HEADER_REGION, isMonitorRegion, type KnocketScope } from './auth';
import { machineIdentity, monitorFail, strictParams } from './monitor-workspace-authorization';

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
