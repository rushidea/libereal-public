import { NextRequest } from 'next/server';
import { monitorError, monitorHeaders, verifyWorkspaceSession } from '@/lib/harness-tools/monitor-workspace-authorization';

export async function POST(request: NextRequest) {
  try { return await verifyWorkspaceSession(request); }
  catch (error) { return monitorError(error); }
}

function methodNotAllowed() {
  return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'POST' } });
}

export {
  methodNotAllowed as GET,
  methodNotAllowed as HEAD,
  methodNotAllowed as OPTIONS,
  methodNotAllowed as PUT,
  methodNotAllowed as PATCH,
  methodNotAllowed as DELETE,
};
