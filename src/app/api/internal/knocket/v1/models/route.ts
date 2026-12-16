import { authorizeKnocketOpenAi, knocketOpenAiHeaders } from '@/lib/harness-tools/knocket-relay';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  const denied = authorizeKnocketOpenAi(req);
  if (denied) return denied;

  return Response.json({
    object: 'list',
    data: [{ id: 'libereal-cs-v1', object: 'model', created: 1760000000, owned_by: 'libereal' }],
  }, { headers: knocketOpenAiHeaders });
}
