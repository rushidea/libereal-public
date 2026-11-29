'use client';

import { RiBankLine, RiBox3Line, RiChat3Line, RiGroupLine, RiHome5Line, RiMegaphoneLine, RiMenuLine, RiRefreshLine, RiRobot2Line, RiWallet3Line } from '@remixicon/react';
import { useRef, useState } from 'react';
import { BoardUIProvider } from '@/components/boardui/BoardUIProvider';
import { DashboardSidebar, type BusinessNavItem } from '@/components/boardui/application/dashboard/dashboard-sidebar';
import { StatCards } from '@/components/boardui/application/dashboard/stat-cards';
import { OrderAmountChart } from '@/components/boardui/application/dashboard/business-chart-cards';
import { Breadcrumb, BreadcrumbItem } from '@/components/boardui/base/breadcrumb/breadcrumb';
import { Button } from '@/components/boardui/base/buttons/button';
import { IconButton } from '@/components/boardui/base/buttons/icon-button';
import { Drawer } from '@/components/boardui/base/drawer/drawer';
import { ScrollFade, useScrollFade } from '@/components/boardui/foundations/scroll-fade/scroll-fade';
import { ConversationPanel } from './ConversationPanel';
import { AgentDetail, DecisionsPanel, FinancePanel, MarketingPanel, OrdersPanel } from './BusinessPanels';
import { Empty, ResourceView, quantity, when, yuan } from './primitives';
import { unavailableConversation, type BusinessReference, type ConversationActions, type ConversationState, type SendRequest, type WorkspaceData, type WorkspaceView } from './contracts';
import './workspace.css';

const VIEWS = [
  { key: 'overview', label: '主页仪表盘', title: '业务总览', icon: RiHome5Line, subtitle: '订单、询价与今天需要关注的业务。' },
  { key: 'finance', label: '财务仪表盘', title: '财务与对账', icon: RiBankLine, subtitle: '查看应收账龄，跟进票款与对账事项。' },
  { key: 'marketing', label: '营销仪表盘', title: '营销与增长', icon: RiMegaphoneLine, subtitle: '从客户询价到促销活动，了解经营进展。' },
  { key: 'agents', label: 'AI 与智能体', title: 'AI 与智能体', icon: RiRobot2Line, subtitle: '与主管交流，了解业务团队的目标与下一步。' },
] as const;

export type HarnessWorkspaceProps = {
  /** Host's verified actor/region/permissions scope. Change it on revocation. */
  scopeKey: string;
  data: WorkspaceData;
  conversation?: ConversationState;
  conversationActions?: ConversationActions;
  onRefresh?: () => void;
  refreshing?: boolean;
  preview?: boolean;
  operatorName?: string;
};

function WorkspaceSession({ data, conversation = unavailableConversation, conversationActions, onRefresh, refreshing = false, preview = false, operatorName = '管理员' }: HarnessWorkspaceProps) {
  const [view, setView] = useState<WorkspaceView>('overview');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [reference, setReference] = useState<BusinessReference | null>(null);
  const [pending, setPending] = useState<SendRequest | null>(null);
  const chatRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLDivElement>(null);
  const mainFade = useScrollFade();
  const teamFade = useScrollFade();
  const active = VIEWS.find((item) => item.key === view)!;
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  function navigate(key: string) {
    if (VIEWS.some((item) => item.key === key)) setView(key as WorkspaceView);
    mainRef.current?.scrollTo?.({ top: 0 });
    mainFade.reset();
  }
  function ask(item?: BusinessReference) {
    if (!pending && !conversation.busy && item) { setReference(item); setDraft('请帮我了解「' + item.label + '」的当前情况、阻塞和下一步。'); }
    navigate('agents');
    requestAnimationFrame(() => { chatRef.current?.querySelector('textarea')?.focus({ preventScroll: true }); });
  }
  const links: BusinessNavItem[] = [
    ...(data.permissions.includes('orders.read') ? [{ label: '订单', href: '/admin/orders', icon: RiBox3Line }] : []),
    ...(data.permissions.includes('inquiries.read') ? [{ label: '询价', href: '/admin/inquiries', icon: RiChat3Line }] : []),
    ...(data.permissions.includes('finance.read') ? [{ label: '财务业务', href: '/admin/finance', icon: RiWallet3Line }] : []),
    ...(data.permissions.includes('tasks.read') ? [{ label: '运行与连接', href: '/admin/tasks', icon: RiRobot2Line }] : []),
    { label: '业务后台', href: '/admin', icon: RiHome5Line },
  ];
  const sidebar = { items: VIEWS, links, selected: view, onSelect: navigate, operatorName };
  return <div className="harness-shell flex w-full gap-4 bg-background-full p-3" data-view={view}>
    <div className="hidden h-full shrink-0 lg:block"><DashboardSidebar {...sidebar} /></div>
    <Drawer placement="start" size="sm" aria-label="工作区导航" isOpen={mobileOpen} onOpenChange={setMobileOpen} className="overflow-hidden bg-background-secondary-default p-0"><DashboardSidebar {...sidebar} mobile onClose={() => setMobileOpen(false)} /></Drawer>
    <div className="relative min-w-0 flex-1"><div ref={mainRef} onScroll={mainFade.onScroll} className="h-full overflow-y-auto overscroll-contain pe-1">
      <div className="mx-auto flex w-full max-w-[1300px] flex-col gap-5 px-1 pb-4 sm:px-2">
        {preview && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-background-secondary-default px-3 py-2 text-caption-1-regular text-text-secondary"><strong className="text-caption-1-semibold">合成示例</strong><span>仅供界面评审，不代表真实业务、在线 Agent 或实际审批。</span></div>}
        <header className="flex min-h-9 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2"><IconButton icon={RiMenuLine} aria-label="打开工作区导航" onClick={() => setMobileOpen(true)} className="lg:hidden" /><Breadcrumb aria-label="当前位置"><BreadcrumbItem onClick={() => navigate('overview')}>工作台</BreadcrumbItem><BreadcrumbItem current>{active.label}</BreadcrumbItem></Breadcrumb></div>
          <div className="flex shrink-0 items-center gap-3"><span className="hidden text-caption-1-regular text-text-tertiary md:block">{analytics ? '更新于 ' + when(analytics.generatedAt, true) : '数据连接待确认'}</span><IconButton icon={RiRefreshLine} aria-label="刷新业务数据" disabled={!onRefresh || refreshing} onClick={onRefresh} className={refreshing ? '[&_svg]:animate-spin' : undefined} /></div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-4 pb-1"><div><h1 className="text-title-1-medium text-text-primary">{active.title}</h1><p className="mt-1 text-body-regular text-text-tertiary">{active.subtitle}</p></div><Button leadingIcon={RiChat3Line} onClick={() => ask()}>与主管对话</Button></div>
        {data.analytics.state === 'error' && <div className="rounded-xl bg-status-rose-background px-4 py-3 text-body-2-regular text-status-rose-text" role="alert">{data.analytics.message} 当前不显示上次读取的业务金额。</div>}
        {view === 'overview' && <section aria-label="主页仪表盘" className="flex min-w-0 flex-col gap-5">
          <StatCards stats={[
            { icon: RiChat3Line, label: '待报价询价', value: quantity(analytics?.pendingInquiries), hint: '以网站当前待报价记录为准。缺失或未授权时不显示数量。', badge: analytics?.overdueInquiries ? { label: analytics.overdueInquiries + ' 笔超时', color: 'yellow' } : undefined },
            { icon: RiBox3Line, label: '待处理订单', value: quantity(analytics?.pendingOrders), hint: '以网站当前待处理订单记录为准。', badge: analytics?.overdueOrders ? { label: analytics.overdueOrders + ' 笔超时', color: 'yellow' } : undefined },
            { icon: RiWallet3Line, label: '应收账面合计', value: yuan(analytics?.receivableAmount), hint: '包含原应收待核对金额，单位为人民币。不是已到账款项。' },
            { icon: RiGroupLine, label: '本月新增客户', value: quantity(analytics?.newCustomersMonth), hint: '按客户系统当月新增口径。' },
          ]} />
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]"><OrderAmountChart points={analytics?.revenue30d ?? null} empty={<Empty title={analytics?.revenue30d ? '暂无趋势记录' : '暂无趋势数据'}>{analytics?.revenue30d ? undefined : '需要订单查看权限和有效的经营统计。'}</Empty>} /><DecisionsPanel data={data} onAsk={ask} /></div>
          <OrdersPanel resource={data.orders} onAsk={ask} canRead={data.permissions.includes('orders.read')} />
        </section>}
        {view === 'finance' && <section aria-label="财务仪表盘" className="flex min-w-0 flex-col gap-5"><FinancePanel data={data} onAsk={ask} /></section>}
        {view === 'marketing' && <section aria-label="营销仪表盘" className="flex min-w-0 flex-col gap-5"><MarketingPanel data={data} onAsk={ask} /></section>}
        {/* Keep this node mounted: navigation must not discard an in-flight send. */}
        <section aria-label="AI 与智能体工作区" hidden={view !== 'agents'}>
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div ref={chatRef} className="min-w-0"><ConversationPanel conversation={conversation} actions={conversationActions} draft={draft} setDraft={setDraft}
              reference={reference} clearReference={() => setReference(null)} pending={pending} setPending={setPending} preview={preview} visible={view === 'agents'} /></div>
            <aside className="flex min-w-0 flex-col gap-4" aria-label="业务团队"><div className="px-1"><h2 className="text-title-3-medium text-text-primary">业务 Agent 团队</h2><p className="mt-1 text-body-2-regular text-text-tertiary">目标、阻塞与下一步</p></div>
              <ResourceView resource={data.agents} emptyTitle="团队名册待接入">{(agents) => agents.length ? <div className="relative min-h-0"><div onScroll={teamFade.onScroll} className="harness-team flex flex-col gap-3 overflow-y-auto pe-1">{agents.map((agent) => <AgentDetail key={agent.id} agent={agent} onAsk={ask} />)}</div><ScrollFade progress={teamFade.progress} surfaceClassName="from-background-full" /></div> : <Empty title="尚无已登记的业务 Agent" />}</ResourceView>
            </aside>
          </div>
        </section>
        <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-separator-border pt-4 text-caption-1-regular text-text-tertiary"><span>业务状态以原记录为准 · 时间为北京时间</span><a href="/licenses/BoardUI-MIT.txt" target="_blank" rel="noopener noreferrer" className="hover:text-text-secondary">BoardUI · 开源组件</a></footer>
      </div>
    </div><ScrollFade progress={mainFade.progress} surfaceClassName="from-background-full" /></div>
  </div>;
}

export default function HarnessWorkspace(props: HarnessWorkspaceProps) {
  const scope = JSON.stringify([props.scopeKey, props.conversation?.threadId ?? null]);
  return <BoardUIProvider><WorkspaceSession key={scope} {...props} /></BoardUIProvider>;
}
