import { businessGrantGet, businessGrantPost } from '@/lib/harness-tools/monitor-business-grant';
import { monitorHeaders } from '@/lib/harness-tools/monitor-workspace-authorization';

export const GET = businessGrantGet;
export const POST = businessGrantPost;
export function HEAD() { return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET, POST' } }); }
