import { NextRequest } from 'next/server';
import { authorizeMonitorBusinessSummary } from '@/lib/harness-tools/monitor-business-read';

export async function POST(request: NextRequest, context: { params: Promise<{ domain: string; id: string }> }) {
  const { domain, id } = await context.params;
  return authorizeMonitorBusinessSummary(request, domain, id);
}
