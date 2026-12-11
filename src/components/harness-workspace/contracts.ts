/** Presentation contracts. Business facts remain owned by the website;
 * conversation history and agent execution remain owned by the Mac Harness. */
export type Resource<T> =
  | { state: 'loading' }
  | { state: 'ready'; data: T }
  | { state: 'unavailable' | 'error'; message: string };

export type WorkspaceView = 'overview' | 'finance' | 'marketing' | 'agents';
export type Tone = 'neutral' | 'violet' | 'green' | 'amber' | 'red';
export type BusinessReference = { id: string; label: string; href: string };
export type TrendPoint = { date: string; label: string; amount: number };
export type AgingBucket = { key: string; label: string; amount: number; count: number };
export type BusinessAnalytics = {
  generatedAt: string;
  pendingInquiries: number | null;
  pendingOrders: number | null;
  overdueInquiries: number | null;
  overdueOrders: number | null;
  newCustomersMonth: number | null;
  revenueToday: number | null;
  revenue30d: TrendPoint[] | null;
  receivableAmount: number | null;
  receivableCount: number | null;
  receivableOverdueCount: number | null;
  aging: AgingBucket[] | null;
  inquiryCounts: { inquiries: number | null; quoted: number | null; ordered: number | null } | null;
};
export type BusinessOrder = BusinessReference & {
  customer: string;
  status: string;
  statusLabel: string;
  amount: number | null;
  createdAt: string;
};
export type OrderList = { rows: BusinessOrder[]; total: number; pageSize: number };
export type FinanceAttention = BusinessReference & {
  supplierDifferences: number;
  invoiceFollowups: number;
};
export type MarketingPromotion = BusinessReference & {
  name: string;
  status: string;
  startsAt: string | null;
  endsAt: string | null;
};
export type BusinessAgent = {
  id: string;
  name: string;
  responsibility: string;
  stateLabel: string;
  tone: Tone;
  objective: string;
  blocker: string | null;
  nextAction: string;
  reportedAt: string;
  references: BusinessReference[];
};
export type Decision = BusinessReference & {
  reason: string;
  recommendation: string | null;
  owner: string | null;
};
export type WorkspaceData = {
  analytics: Resource<BusinessAnalytics>;
  orders: Resource<OrderList>;
  finance: Resource<FinanceAttention[]>;
  promotions: Resource<MarketingPromotion[]>;
  agents: Resource<BusinessAgent[]>;
  decisions: Resource<Decision[]>;
  permissions: string[];
};
export type ConversationMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  references?: BusinessReference[];
};
export type ConversationState = {
  available: boolean;
  reason?: string;
  threadId: string | null;
  messages: ConversationMessage[];
  busy: boolean;
};
export type SendRequest = {
  clientMessageId: string;
  threadId: string;
  text: string;
  reference: BusinessReference | null;
};
export type SendOutcome =
  | { state: 'accepted' }
  | { state: 'rejected'; message: string }
  | { state: 'unknown'; message: string };
export type ConversationActions = {
  send: (request: SendRequest) => Promise<SendOutcome>;
  /** Reads the result of the original message; must never submit it again. */
  reconcile?: (request: SendRequest) => Promise<SendOutcome>;
  stop?: () => void;
};

export const unavailableConversation: ConversationState = {
  available: false,
  reason: '主管对话尚未接通。你可以先整理想讨论的事情，连接后再发送。',
  threadId: null,
  messages: [],
  busy: false,
};

export function emptyWorkspace(state: 'loading' | 'unavailable' | 'error', message = '业务数据尚未连接。'): WorkspaceData {
  const resource = state === 'loading' ? { state } as const : { state, message };
  return {
    analytics: resource, orders: resource, finance: resource, promotions: resource,
    agents: { state: 'unavailable', message: '团队名册尚未接通，当前无法确认各 Agent 的工作状态。' },
    decisions: { state: 'unavailable', message: '集中决策清单尚未接通，请从相关业务页面核对待处理事项。' },
    permissions: [],
  };
}

/** Only existing business pages may be opened by a dashboard or message card. */
export function businessHref(value: string): string | null {
  const paths = new Set([
    '/admin/orders', '/admin/inquiries', '/admin/purchases', '/admin/finance',
    '/admin/after-sales', '/admin/promotions', '/admin/wechat-articles', '/admin/products', '/admin/tasks',
  ]);
  if (value.includes('\\') || Array.from(value).some((character) => character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(value, 'https://libereal.invalid');
    const originalPath = value.split(/[?#]/, 1)[0];
    return url.origin === 'https://libereal.invalid' && url.pathname === originalPath && paths.has(url.pathname)
      ? url.pathname + url.search + url.hash : null;
  } catch { return null; }
}
