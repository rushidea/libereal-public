import { NextRequest } from 'next/server';
import { readMonitorBusiness } from '@/lib/harness-tools/monitor-business-read';
import { monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export async function GET(request: NextRequest, context: { params: Promise<{ domain: string; id: string }> }) {
  const { domain, id } = await context.params;
  return readMonitorBusiness(request, domain, id);
}
export function HEAD() { return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET' } }); }
