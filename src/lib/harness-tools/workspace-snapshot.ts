import { createHmac, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import type { WorkspaceData } from '@/components/harness-workspace/contracts';
import type { AdminPermissionKey } from '@/lib/admin-permissions';
import type { MonitorRegion } from './auth';
import { signMonitorBytes, supervisorGrantPublicKey, verifyMonitorBytes, SUPERVISOR_MONITOR_URL, SUPERVISOR_STAGING_ORIGIN, type MonitorAudience } from './supervisor-grant';

export const WORKSPACE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
export const WORKSPACE_TTL_MS = 5 * 60 * 1000;
export const WORKSPACE_TOKEN_LIMIT = 64 * 1024;
const jsonLimit = 512 * 1024;
const keyContext = 'libereal/staging/workspace-snapshot/v1';
const privatePrefix = Buffer.from('302e020100300506032b657004220420', 'hex');
type MonitorOrderList = Omit<Extract<WorkspaceData['orders'], { state: 'ready' }>['data'], 'rows'> & {
  rows: Omit<Extract<WorkspaceData['orders'], { state: 'ready' }>['data']['rows'][number], 'customer'>[];
};
type MonitorOrders = { state: 'ready'; data: MonitorOrderList } | Exclude<WorkspaceData['orders'], { state: 'ready' }>;
export type WorkspaceResources = Pick<WorkspaceData, 'analytics' | 'finance' | 'promotions'> & { orders: MonitorOrders };

function signer() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error('Missing workspace signing configuration');
  const seed = createHmac('sha256', secret).update(keyContext).digest();
  return createPrivateKey({ key:Buffer.concat([privatePrefix, seed]), format:'der', type:'pkcs8' });
}

export function workspaceSnapshotPublicKey() {
  return createPublicKey(signer()).export({ format:'der', type:'spki' }).toString('base64url');
}

export function signWorkspaceSnapshot(challenge: string, data: WorkspaceResources, audience: MonitorAudience = SUPERVISOR_MONITOR_URL) {
  const issuedAt = Date.now();
  const payload = Buffer.from(JSON.stringify({
    issuer:SUPERVISOR_STAGING_ORIGIN, audience, scope:'staging-website', challenge,
    issuedAt, expiresAt:issuedAt + WORKSPACE_TTL_MS, data,
  }));
  if (payload.byteLength > jsonLimit) return null;
  const folded = gzipSync(payload).toString('base64url');
  const message = 'w1.' + folded;
  const token = message + '.' + sign(null, Buffer.from(message), signer()).toString('base64url');
  return token.length > WORKSPACE_TOKEN_LIMIT ? null : token;
}

const workspaceV2Context = 'libereal/staging/workspace-snapshot/v2';
export const aggregateResources = ['analytics', 'finance', 'promotions'] as const;
export type AggregateResource = (typeof aggregateResources)[number];

export function workspaceV2PublicKey() { return supervisorGrantPublicKey(workspaceV2Context); }

export function allowedWorkspaceResources(permissions: readonly AdminPermissionKey[]): AggregateResource[] {
  return aggregateResources.filter(key => permissions.includes({
    analytics: 'admin.access', finance: 'finance.read', promotions: 'pricing.read',
  }[key] as AdminPermissionKey));
}

export function workspaceResourcesV2(workspace: WorkspaceResources, permissions: readonly AdminPermissionKey[],
  collectedAt: string, observed: ReadonlyMap<string, string> = new Map()) {
  const resource = (key: keyof WorkspaceResources, permission: AdminPermissionKey, window: string, path: string) => {
    const original = workspace[key];
    const metadata = {
      collectedAt: key === 'analytics' && workspace.analytics.state === 'ready' ? workspace.analytics.data.generatedAt : observed.get(path) ?? collectedAt,
      timezone: 'Asia/Shanghai', window, source: path, ...(key === 'promotions' ? {} : { currency: 'CNY' }),
    };
    if (!permissions.includes(permission)) return { ...metadata, state: 'unavailable', message: '当前账号没有此项读取权限。' };
    if (original.state !== 'ready') return { ...metadata, state: original.state === 'unavailable' ? 'unavailable' : 'error',
      message: original.state === 'unavailable' ? '当前资源不可用。' : '本次读取未取得完整资料。' };
    return { ...metadata, state: 'ready' };
  };
  const analytics = resource('analytics', 'admin.access', 'today_and_30d', '/api/admin/analytics');
  const orders = resource('orders', 'orders.read', 'latest_12', '/api/admin/orders?page=1&pageSize=12');
  const finance = resource('finance', 'finance.read', 'attention', '/api/admin/finance?attention=1');
  const promotions = resource('promotions', 'pricing.read', 'active_catalog', '/api/admin/promotions');
  const source = workspace.analytics.state === 'ready' ? workspace.analytics.data : undefined;
  const permittedAnalytics = source && {
    generatedAt: source.generatedAt,
    ...(permissions.includes('inquiries.read') ? { pendingInquiries: source.pendingInquiries, overdueInquiries: source.overdueInquiries,
      inquiryCounts: source.inquiryCounts && { inquiries: source.inquiryCounts.inquiries, quoted: source.inquiryCounts.quoted,
        ...(permissions.includes('orders.read') ? { ordered: source.inquiryCounts.ordered } : {}) } } : {}),
    ...(permissions.includes('orders.read') ? { pendingOrders: source.pendingOrders, overdueOrders: source.overdueOrders,
      revenueToday: source.revenueToday, revenue30d: source.revenue30d } : {}),
    ...(permissions.includes('customers.read') ? { newCustomersMonth: source.newCustomersMonth } : {}),
    ...(permissions.includes('finance.read') ? { receivableAmount: source.receivableAmount, receivableCount: source.receivableCount,
      receivableOverdueCount: source.receivableOverdueCount, aging: source.aging } : {}),
  };
  const recent = workspace.orders.state === 'ready' ? workspace.orders.data : undefined;
  function activePromotions() {
    if (promotions.state !== 'ready' || workspace.promotions.state !== 'ready') return promotions;
    const collected = Date.parse(promotions.collectedAt);
    const candidates = workspace.promotions.data.filter(row => row.status === 'active');
    const periods = candidates.map(row => ({ row, start: Date.parse(row.startsAt ?? ''), end: Date.parse(row.endsAt ?? '') }));
    // A known future start or past end already rules a row out, even when its other boundary is missing.
    const active = periods.filter(({ start, end }) => !(start > collected || end <= collected));
    if (!Number.isFinite(collected) || active.some(({ start, end }) => !Number.isFinite(start) || !Number.isFinite(end))) {
      return { ...promotions, state: 'error', message: '活动有效期不完整，无法核实本次生效的活动。' };
    }
    return { ...promotions, pageSize: 100, total: active.length, truncated: active.length > 100,
      data: active.slice(0, 100).map(({ row: { id, name, status, startsAt, endsAt } }) => ({ id, name, status, startsAt, endsAt })) };
  }
  return {
    analytics: analytics.state === 'ready' && permittedAnalytics ? { ...analytics, data: permittedAnalytics } : analytics,
    orders: orders.state === 'ready' && recent ? { ...orders, total: recent.total, pageSize: recent.pageSize,
      truncated: recent.total > Math.min(12, recent.rows.length), data: { total: recent.total, pageSize: recent.pageSize,
        rows: recent.rows.slice(0, 12).map(({ id, statusLabel, amount, createdAt }) => ({ id, statusLabel, amount, createdAt })) } } : orders,
    finance: finance.state === 'ready' && workspace.finance.state === 'ready' ? { ...finance,
      pageSize: 100, truncated: workspace.finance.data.length >= 100, ...(workspace.finance.data.length < 100 ? { total: workspace.finance.data.length } : {}),
      data: workspace.finance.data.slice(0, 100).map(({ id, supplierDifferences, invoiceFollowups }) => ({ id, supplierDifferences, invoiceFollowups })) } : finance,
    promotions: activePromotions(),
  };
}

export interface WorkspaceBindingV2 {
  snapshotId: string; actorId: string; sessionRef: string; permissionVersion: string; clientId: string;
  region: MonitorRegion; audience: MonitorAudience; challenge: string; issuedAt: number; expiresAt: number;
  allowedResources: AggregateResource[];
}

export function signWorkspaceSnapshotV2(binding: WorkspaceBindingV2, resources: ReturnType<typeof workspaceResourcesV2>) {
  const json = Buffer.from(JSON.stringify({ schemaVersion: 2, purpose: 'workspace_assistant_read', issuer: SUPERVISOR_STAGING_ORIGIN,
    environment: 'staging', ...binding, resources }));
  if (json.length > jsonLimit) return null;
  const token = signMonitorBytes(workspaceV2Context, 'w2', gzipSync(json));
  return token.length <= WORKSPACE_TOKEN_LIMIT ? token : null;
}

export function verifiedWorkspacePayload(token: unknown): Record<string, unknown> | null {
  const packed = verifyMonitorBytes(workspaceV2Context, 'w2', token, WORKSPACE_TOKEN_LIMIT);
  if (!packed) return null;
  try {
    const json: unknown = JSON.parse(gunzipSync(packed, { maxOutputLength: jsonLimit }).toString('utf8'));
    return json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : null;
  } catch { return null; }
}
