import { NextRequest } from 'next/server';
import { authorizeWorkspaceRead, monitorError } from '@/lib/harness-tools/monitor-workspace-authorization';

export async function POST(request: NextRequest) {
  try { return await authorizeWorkspaceRead(request); }
  catch (error) { return monitorError(error); }
}
