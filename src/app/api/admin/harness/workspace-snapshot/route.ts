import { NextRequest, NextResponse } from 'next/server';
import { GET as access } from '@/app/api/admin/access/route';
import { GET as analytics } from '@/app/api/admin/analytics/route';
import { GET as orders } from '@/app/api/admin/orders/route';
import { GET as finance } from '@/app/api/admin/finance/route';
import { GET as promotions } from '@/app/api/admin/promotions/route';
import { loadWebsiteWorkspace } from '@/components/harness-workspace/website-data';
import { loadHarnessToolsConfig } from '@/lib/harness-tools/auth';
import { requireAdmin } from '@/lib/session';
import {
  browserAuthority, confirmMonitorPair, currentWebsiteAuthority, hiddenFields, issueMonitorTicket, monitorError, monitorFail,
  monitorForm, monitorHeaders, monitorPage, monitorPeer, newBindingId, pairParameters, requireMonitorActor, sealSession, stagingRequest, strictParams,
} from '@/lib/harness-tools/monitor-workspace-authorization';
import { monitorAudience, SUPERVISOR_MONITOR_URL, SUPERVISOR_STAGING_ORIGIN } from '@/lib/harness-tools/supervisor-grant';
import {
  allowedWorkspaceResources, signWorkspaceSnapshot, signWorkspaceSnapshotV2, WORKSPACE_CHALLENGE, WORKSPACE_TTL_MS,
  workspaceResourcesV2, workspaceSnapshotPublicKey, workspaceV2PublicKey,
} from '@/lib/harness-tools/workspace-snapshot';

const path = '/api/admin/harness/workspace-snapshot';
const readers = new Map<string, (req: NextRequest) => Promise<Response>>([
  ['/api/admin/access?view=current', access], ['/api/admin/analytics', analytics],
  ['/api/admin/orders?page=1&pageSize=12', orders], ['/api/admin/finance?attention=1', finance], ['/api/admin/promotions', promotions],
]);
function enabled() {
  const config = loadHarnessToolsConfig();
  if (!config?.enabled || config.environment !== 'staging') monitorFail(503, 'monitor_authority_unavailable');
}
async function confirmation(request: NextRequest, params: URLSearchParams) {
  if (params.get('version') === '2') {
    const auth = await browserAuthority(request);
    strictParams(params, ['version', 'clientId', 'region', 'challenge'], ['returnOrigin']);
    const pair = pairParameters(params);
    const { peer } = monitorPeer(pair.clientId, 'supervisor.workspace.verify', pair.region);
    requireMonitorActor(auth, peer);
    const selection = ['workspace', pair.clientId, pair.region, pair.audience];
    confirmMonitorPair(pair.challenge, auth, selection, request.method === 'GET');
    return { kind: 'v2', ...pair, auth, selection, fields: { version: '2', clientId: pair.clientId, region: pair.region, challenge: pair.challenge,
      returnOrigin: pair.audience } } as const;
  }
  strictParams(params, ['challenge'], ['version', 'returnOrigin']);
  const challenge = params.get('challenge');
  const audience = monitorAudience(params.get('returnOrigin'), SUPERVISOR_MONITOR_URL);
  if (!challenge || !WORKSPACE_CHALLENGE.test(challenge) || !audience || (params.has('version') && params.get('version') !== '1')) {
    monitorFail(400, 'invalid_monitor_pair');
  }
  const website = await requireAdmin('admin.access');
  if (website instanceof NextResponse) return website;
  enabled();
  return { kind: 'v1', challenge, audience, fields: { challenge, returnOrigin: audience } } as const;
}

export async function GET(request: NextRequest) {
  try {
    stagingRequest(request);
    const search = request.nextUrl.searchParams;
    if (search.get('format') === 'key') {
      enabled();
      strictParams(search, ['format'], ['version']);
      if (search.has('version') && !['1', '2'].includes(search.get('version')!)) monitorFail(400, 'invalid_monitor_parameters');
      return NextResponse.json({ key: workspaceSnapshotPublicKey(), keyV2: workspaceV2PublicKey() }, { headers: monitorHeaders });
    }
    const pair = await confirmation(request, search);
    if (pair instanceof NextResponse) return pair;
    const destination = pair.kind === 'v2' ? '本次授权用于 ' + pair.region + ' 区主管的只读核查，返回地址为 ' + pair.audience + '。' : '';
    return monitorPage('读取经营面板数据', '<p>将当前账号有权查看的经营汇总、最近订单、财务待处理和促销状态发给本机 Monitor。'
      + '快照五分钟后到期。' + destination + '</p><form method="post" action="' + path + '">'
      + hiddenFields(pair.fields) + '<button type="submit">确认读取并返回 Monitor</button></form>', true);
  } catch (error) { return monitorError(error); }
}

export async function POST(request: NextRequest) {
  try {
    const pair = await confirmation(request, await monitorForm(request));
    if (pair instanceof NextResponse) return pair;
    // These are the original website handlers, with the browser's ordinary session and resource permissions.
    const observations = new Map<string, string>();
    const fetcher: typeof fetch = async input => {
      const url = typeof input === 'string' ? input : '';
      const read = readers.get(url);
      if (!read) throw new Error('Unknown workspace resource');
      const result = await read(new NextRequest(new URL(url, SUPERVISOR_STAGING_ORIGIN)));
      observations.set(url, new Date().toISOString());
      return result;
    };
    const workspace = await loadWebsiteWorkspace(fetcher, request.signal);
    const recent = workspace.orders;
    const orderRows = recent.state === 'ready' ? { ...recent, data: { ...recent.data,
      rows: recent.data.rows.map(({ id, label, href, status, statusLabel, amount, createdAt }) => ({ id, label, href, status, statusLabel, amount, createdAt })) } } : recent;
    const resources = { analytics: workspace.analytics, orders: orderRows, finance: workspace.finance, promotions: workspace.promotions };
    let snapshot: string | null;
    if (pair.kind === 'v1') {
      snapshot = signWorkspaceSnapshot(pair.challenge, resources, pair.audience);
    } else {
      const current = await currentWebsiteAuthority(pair.auth.actorId, pair.auth.sessionId);
      const { peer } = monitorPeer(pair.clientId, 'supervisor.workspace.verify', pair.region);
      if (current.actorId !== peer.supervisorActorId || current.permissionVersion !== pair.auth.permissionVersion
        || JSON.stringify([...current.permissions].sort()) !== JSON.stringify([...workspace.permissions].sort())) monitorFail(403, 'workspace_snapshot_rejected');
      const issuedAt = Date.now();
      const expiresAt = Math.min(issuedAt + WORKSPACE_TTL_MS, Date.parse(peer.expiresAt!), current.sessionExpiresAt, pair.auth.sessionExpiresAt);
      const snapshotId = newBindingId('snap');
      snapshot = signWorkspaceSnapshotV2({ snapshotId,
        audience: pair.audience, actorId: current.actorId, region: pair.region, challenge: pair.challenge, clientId: pair.clientId,
        sessionRef: sealSession(current, 'workspace_assistant_read', snapshotId), permissionVersion: current.permissionVersion,
        allowedResources: allowedWorkspaceResources(current.permissions), issuedAt, expiresAt,
      }, workspaceResourcesV2(resources, current.permissions, new Date(issuedAt).toISOString(), observations));
      if (snapshot) {
        confirmMonitorPair(pair.challenge, current, pair.selection, false);
        issueMonitorTicket(snapshotId, pair.challenge, expiresAt);
      }
    }
    if (!snapshot) monitorFail(413, 'workspace_snapshot_too_large');
    return monitorPage('经营数据已读取', '<p><a rel="noreferrer" href="' + pair.audience + '#workspaceSnapshot=' + snapshot + '">返回 Monitor</a></p>');
  } catch (error) { return monitorError(error); }
}

export function HEAD() { return new Response(null, { status: 405, headers: { ...monitorHeaders, Allow: 'GET, POST' } }); }
