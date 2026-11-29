/** SYNTHETIC UI EXAMPLES ONLY. Never imported by an application route. */
import type { ConversationState, WorkspaceData } from '../../src/components/harness-workspace/contracts';

export const previewData: WorkspaceData = {
  permissions: ['admin.access', 'orders.read', 'inquiries.read', 'finance.read', 'pricing.read', 'content.read', 'products.read', 'purchases.read', 'tasks.read'],
  analytics: { state: 'ready', data: {
    generatedAt: '2026-11-29T02:30:00.000Z',
    pendingInquiries: 12, pendingOrders: 8, overdueInquiries: 2, overdueOrders: 1,
    newCustomersMonth: 17, revenueToday: 12460,
    receivableAmount: 86450, receivableCount: 19, receivableOverdueCount: 3,
    revenue30d: [2300, 3600, 2800, 3200, 2100, 4500, 3800, 5100, 4200, 6100, 4600, 5700, 4900, 7200, 6400, 5900, 8200, 7400, 9100, 7300, 8600, 7800, 10200, 9200, 11000, 9800, 10500, 12300, 10800, 12460]
      .map((amount, index) => {
        const date = new Date(Date.UTC(2026, 10, index));
        return { date: date.toISOString().slice(0, 10), label: (date.getUTCMonth() + 1) + '/' + date.getUTCDate(), amount };
      }),
    aging: [
      { key: 'not-due', label: '未到期', amount: 53200, count: 12 },
      { key: '1-30', label: '逾期 1–30 天', amount: 18450, count: 3 },
      { key: '31-60', label: '逾期 31–60 天', amount: 9800, count: 2 },
      { key: '61-90', label: '逾期 61–90 天', amount: 3200, count: 1 },
      { key: 'principal-review', label: '原应收待核对', amount: 1800, count: 1 },
    ],
    inquiryCounts: { inquiries: 42, quoted: 29, ordered: 18 },
  } },
  orders: { state: 'ready', data: { total: 38, pageSize: 12, rows: [
    { id: 'DEMO-ORDER-001', label: 'DEMO-ORDER-001', customer: '示例实验室 A', status: 'pending', statusLabel: '待确认', amount: 4880, createdAt: '2026-11-29T01:40:00Z', href: '/admin/orders?orderId=DEMO-ORDER-001' },
    { id: 'DEMO-ORDER-002', label: 'DEMO-ORDER-002', customer: '示例研究机构 B', status: 'confirmed', statusLabel: '已确认', amount: 12560, createdAt: '2026-11-28T08:20:00Z', href: '/admin/orders?orderId=DEMO-ORDER-002' },
    { id: 'DEMO-ORDER-003', label: 'DEMO-ORDER-003', customer: '示例实验室 C', status: 'partially_shipped', statusLabel: '部分发货', amount: 7680, createdAt: '2026-11-28T02:10:00Z', href: '/admin/orders?orderId=DEMO-ORDER-003' },
    { id: 'DEMO-ORDER-004', label: 'DEMO-ORDER-004', customer: '示例检测中心 D', status: 'completed', statusLabel: '已完成', amount: 3560, createdAt: '2026-11-27T06:35:00Z', href: '/admin/orders?orderId=DEMO-ORDER-004' },
  ] } },
  finance: { state: 'ready', data: [
    { id: 'DEMO-ORDER-002', label: 'DEMO-ORDER-002', href: '/admin/finance?orderId=DEMO-ORDER-002', supplierDifferences: 1, invoiceFollowups: 0 },
    { id: 'DEMO-ORDER-003', label: 'DEMO-ORDER-003', href: '/admin/finance?orderId=DEMO-ORDER-003', supplierDifferences: 0, invoiceFollowups: 2 },
  ] },
  promotions: { state: 'ready', data: [
    { id: 'DEMO-PROMO-001', label: '科研补给季 · 示例活动', name: '科研补给季 · 示例活动', status: 'active', startsAt: '2026-11-01T00:00:00+08:00', endsAt: '2026-12-01T00:00:00+08:00', href: '/admin/promotions' },
    { id: 'DEMO-PROMO-002', label: '实验耗材组合 · 示例活动', name: '实验耗材组合 · 示例活动', status: 'draft', startsAt: '2026-12-01T00:00:00+08:00', endsAt: '2027-01-01T00:00:00+08:00', href: '/admin/promotions' },
    { id: 'DEMO-PROMO-003', label: '秋季试剂专场 · 示例活动', name: '秋季试剂专场 · 示例活动', status: 'ended', startsAt: '2026-10-01T00:00:00+08:00', endsAt: '2026-11-01T00:00:00+08:00', href: '/admin/promotions' },
  ] },
  decisions: { state: 'ready', data: [
    { id: 'DEMO-DECISION-001', label: '示例订单的接单复核', href: '/admin/orders?orderId=DEMO-ORDER-001', reason: '等待核对交付条件后决定是否接单。', recommendation: '先确认客户要求的交期与供应条件。', owner: '示例销售 Agent' },
    { id: 'DEMO-DECISION-002', label: '示例供应商对账差异', href: '/admin/finance?orderId=DEMO-ORDER-002', reason: '付款依据与对账记录存在待核对项。', recommendation: null, owner: '示例财务 Agent' },
  ] },
  agents: { state: 'ready', data: [
    { id: 'DEMO-SALES', name: '销售与询价 Agent', responsibility: '示例职责 · 需求澄清与报价跟进', stateLabel: '等待客户资料', tone: 'amber', objective: '补齐示例询价的规格与数量', blocker: '客户尚未确认包装规格', nextAction: '收到资料后回到原询价继续核对', reportedAt: '2026-11-29T02:18:00Z', references: [{ id: 'DEMO-INQUIRY-001', label: '示例询价', href: '/admin/inquiries?inquiryId=DEMO-INQUIRY-001' }] },
    { id: 'DEMO-FULFILLMENT', name: '采购与履约 Agent', responsibility: '示例职责 · 采购协调与发货跟进', stateLabel: '跟进中', tone: 'violet', objective: '核对示例订单剩余批次', blocker: null, nextAction: '读取供应商确认后更新业务跟进', reportedAt: '2026-11-29T02:24:00Z', references: [{ id: 'DEMO-ORDER-003', label: 'DEMO-ORDER-003', href: '/admin/orders?orderId=DEMO-ORDER-003' }] },
    { id: 'DEMO-FINANCE', name: '财务与对账 Agent', responsibility: '示例职责 · 票款核对与异常整理', stateLabel: '待人工核对', tone: 'amber', objective: '整理示例供应商对账差异', blocker: '一项原始付款依据待补充', nextAction: '补齐依据后提交原财务页面核对', reportedAt: '2026-11-29T02:27:00Z', references: [{ id: 'DEMO-ORDER-002', label: 'DEMO-ORDER-002', href: '/admin/finance?orderId=DEMO-ORDER-002' }] },
  ] },
};

export const previewConversation: ConversationState = {
  available: true, threadId: 'synthetic-preview-thread', busy: false,
  messages: [
    { id: 'demo-message-1', role: 'user', text: '今天先关注哪些业务？', createdAt: '2026-11-29T02:28:00Z' },
    { id: 'demo-message-2', role: 'assistant', text: '这是界面示例。你可以从三件事开始：\n\n1. 核对待接单业务的交付条件。\n2. 跟进缺少规格的客户询价。\n3. 查看供应商对账差异。\n\n点击业务旁的对话按钮，可以把这笔业务带进讨论。', createdAt: '2026-11-29T02:28:10Z', references: [{ id: 'DEMO-ORDER-001', label: '查看示例订单', href: '/admin/orders?orderId=DEMO-ORDER-001' }] },
  ],
};
