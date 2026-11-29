'use client';

import {
  ArrowUpRight, Bot, ChartNoAxesCombined, Check,
  ChevronRight, CircleHelp, Clock3, CreditCard, ExternalLink,
  FileText, LayoutGrid, MessageCircle, Package, RefreshCw,
  Search, Settings2, ShieldCheck, Sparkles, Users, Wallet, X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AgentComposer } from './boardui/AgentComposer';
import { StatCards } from './boardui/StatCards';
import { StatusDot } from './boardui/StatusDot';
import {
  businessHref, unavailableConversation, type BusinessAgent, type BusinessAnalytics,
  type BusinessReference, type ConversationActions, type ConversationState,
  type Resource, type SendOutcome, type SendRequest, type Tone, type TrendPoint,
  type WorkspaceData, type WorkspaceView,
} from './contracts';
import './workspace.css';

const VIEWS = [
  { id: 'overview', label: '主页仪表盘', short: '业务总览', icon: LayoutGrid, subtitle: '把握业务进展，让重要的事得到及时跟进。' },
  { id: 'finance', label: '财务仪表盘', short: '财务与对账', icon: Wallet, subtitle: '从应收到账，从票据到对账，每笔业务都有据可查。' },
  { id: 'marketing', label: '营销仪表盘', short: '营销与增长', icon: ChartNoAxesCombined, subtitle: '连接内容、商品、促销与询价，看见经营的真实进展。' },
  { id: 'agents', label: 'AI 与智能体', short: 'AI 与智能体', icon: Bot, subtitle: '和主管讨论方向，让业务 Agent 跟进每一件事。' },
] as const;
const yuan = (value: number | null | undefined) => value == null ? null : new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 }).format(value);
const quantity = (value: number | null | undefined) => value == null ? null : value.toLocaleString('zh-CN');
const when = (value: string, withTime = false) => new Date(value).toLocaleString('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
});
const toneColor = { neutral: 'neutral', violet: 'indigo', green: 'green', amber: 'yellow', red: 'red' } as const;

function Status({ children, tone = 'neutral' }: { children: ReactNode; tone?: Tone }) {
  return <span className={'hw-status hw-status-' + tone}><StatusDot color={toneColor[tone]} />{children}</span>;
}
function Panel({ title, subtitle, action, children, className = '' }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={'hw-panel ' + className}>
    <header className="hw-panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</header>{children}
  </section>;
}
function Empty({ title, children, error = false }: { title: string; children?: ReactNode; error?: boolean }) {
  return <div className={'hw-empty ' + (error ? 'hw-empty-error' : '')} role={error ? 'alert' : undefined}>
    <span className="hw-empty-icon">{error ? <CircleHelp /> : <LayoutGrid />}</span><h3>{title}</h3>{children && <p>{children}</p>}
  </div>;
}
function ResourceView<T>({ resource, emptyTitle, children }: { resource: Resource<T>; emptyTitle: string; children: (data: T) => ReactNode }) {
  if (resource.state === 'ready') return <>{children(resource.data)}</>;
  if (resource.state === 'loading') return <div className="hw-loading" role="status"><span /><span /><span />正在读取业务数据</div>;
  return <Empty title={resource.state === 'error' ? '暂时无法读取' : emptyTitle} error={resource.state === 'error'}>{resource.message}</Empty>;
}
function BusinessLink({ reference, children, className = '' }: { reference: BusinessReference; children?: ReactNode; className?: string }) {
  const href = businessHref(reference.href);
  return href ? <a className={className} href={href}>{children ?? reference.label}</a> : <span>{children ?? reference.label}</span>;
}
function AskButton({ reference, onAsk }: { reference: BusinessReference; onAsk: (reference: BusinessReference) => void }) {
  return <button type="button" className="hw-icon-button" aria-label={'询问主管：' + reference.label} onClick={() => onAsk(reference)}><MessageCircle size={17} /></button>;
}

function TrendChart({ points }: { points: TrendPoint[] | null }) {
  const [days, setDays] = useState<7 | 30>(30);
  const gradientId = useId().replace(/:/g, '');
  const rows = points?.slice(-days) ?? [];
  const max = Math.max(1, ...rows.map((point) => point.amount));
  const min = Math.min(0, ...rows.map((point) => point.amount));
  const y = (amount: number) => 156 - (amount - min) / (max - min) * 134;
  const x = (index: number) => 12 + index / Math.max(1, rows.length - 1) * 596;
  const line = rows.map((point, index) => (index === 0 ? 'M ' : ' L ') + x(index) + ' ' + y(point.amount)).join('');
  const total = rows.reduce((sum, point) => sum + point.amount, 0);
  return <Panel title="订单金额趋势" subtitle="逐日新增减取消及关闭，负值按零计 · 非回款"
    action={<div className="hw-segment" aria-label="趋势时间范围">
      {[7, 30].map((value) => <button type="button" key={value} aria-pressed={days === value} onClick={() => setDays(value as 7 | 30)}>{value} 天</button>)}
    </div>}>
    {!points ? <Empty title="暂无趋势数据">需要订单查看权限和有效的经营统计。</Empty>
      : rows.length === 0 ? <Empty title="暂无趋势记录" />
        : <><div className="hw-chart-summary"><strong>{yuan(total)}</strong><span>{rows.length} 天逐日金额合计</span></div>
          <div className="hw-chart">
            <svg viewBox="0 0 620 186" role="img" aria-label={'最近 ' + rows.length + ' 天订单金额趋势，逐日展示值合计 ' + yuan(total)}>
              <defs><linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--hw-accent)" stopOpacity=".20" /><stop offset="100%" stopColor="var(--hw-accent)" stopOpacity="0" /></linearGradient></defs>
              {[24, 68, 112, 156].map((top) => <line key={top} x1="12" x2="608" y1={top} y2={top} className="hw-chart-grid" />)}
              <path d={line + ' L ' + x(rows.length - 1) + ' 156 L 12 156 Z'} fill={'url(#' + gradientId + ')'} />
              <path d={line} fill="none" stroke="var(--hw-accent)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {rows.map((point, index) => <circle key={point.date} cx={x(index)} cy={y(point.amount)} r="2.5" fill="var(--hw-accent)"><title>{point.label + '：' + yuan(point.amount)}</title></circle>)}
              <text x="12" y="181">{rows[0].label}</text><text x="608" y="181" textAnchor="end">{rows[rows.length - 1].label}</text>
            </svg>
          </div>
          <details className="hw-chart-details"><summary>查看每日金额</summary><div className="hw-table-scroll"><table><thead><tr><th>日期</th><th>每日展示金额</th></tr></thead><tbody>{rows.map((point) => <tr key={point.date}><td>{point.date}</td><td>{yuan(point.amount)}</td></tr>)}</tbody></table></div></details>
        </>}
  </Panel>;
}

function OrdersPanel({ resource, onAsk, canRead }: { resource: WorkspaceData['orders']; onAsk: (reference: BusinessReference) => void; canRead: boolean }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  return <Panel title="业务跟进" subtitle="最近订单 · 状态以原业务记录为准" action={canRead && <a href="/admin/orders" className="hw-text-link">全部订单 <ArrowUpRight size={15} /></a>}>
    <ResourceView resource={resource} emptyTitle="订单未连接">{(data) => {
      const statuses = [...new Map(data.rows.map((row) => [row.status, row.statusLabel])).entries()];
      const rows = data.rows.filter((row) => (filter === 'all' || filter === row.status) && (row.id + ' ' + row.customer).toLowerCase().includes(search.trim().toLowerCase()));
      return <><div className="hw-table-tools">
        <label className="hw-search"><Search size={16} aria-hidden="true" /><input aria-label="搜索当前载入的订单" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索当前订单、客户…" /></label>
        <label className="hw-select"><span className="hw-sr-only">按订单状态筛选</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">全部状态</option>{statuses.map(([status, label]) => <option key={status} value={status}>{label}</option>)}</select></label>
      </div>
      <div className="hw-table-scroll"><table className="hw-business-table"><thead><tr><th>业务 / 客户</th><th>业务状态</th><th>订单金额</th><th>创建时间</th><th><span className="hw-sr-only">操作</span></th></tr></thead><tbody>
        {rows.map((row) => <tr key={row.id}><td><BusinessLink reference={row} className="hw-record-link" /><small>{row.customer}</small></td>
          <td><Status tone={row.status === 'completed' ? 'green' : row.status === 'pending' || row.status === 'unpaid' ? 'amber' : 'neutral'}>{row.statusLabel}</Status></td>
          <td className="hw-numeric">{yuan(row.amount) ?? '—'}</td><td><time dateTime={row.createdAt}>{when(row.createdAt)}</time></td>
          <td><AskButton reference={row} onAsk={onAsk} /></td></tr>)}
      </tbody></table></div>
      {rows.length === 0 && <Empty title={data.rows.length ? '当前载入的记录中没有匹配项' : '暂无订单'}>{data.rows.length ? '可更换筛选条件，或到全部订单中查询。' : '新订单出现后会显示在这里。'}</Empty>}
      <footer className="hw-table-footer">已载入最近 {data.rows.length} 笔，筛选后显示 {rows.length} 笔；该业务范围共 {data.total} 笔。</footer></>;
    }}</ResourceView>
  </Panel>;
}

function DecisionsPanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  return <Panel title="待我决策" subtitle="先了解背景，再进入原业务处理">
    <ResourceView resource={data.decisions} emptyTitle="集中决策清单待接入">{(items) => items.length
      ? <ul className="hw-decision-list">{items.map((item) => <li key={item.id}><div><BusinessLink reference={item} /><p>{item.reason}</p>{item.recommendation && <p className="hw-recommendation">主管建议：{item.recommendation}</p>}</div><AskButton reference={item} onAsk={onAsk} /></li>)}</ul>
      : <Empty title="目前没有待决策事项" />}</ResourceView>
    <div className="hw-attention-links">
      {analytics?.pendingOrders != null && <a href="/admin/orders"><Package size={17} /><span>待处理订单</span><strong>{quantity(analytics.pendingOrders)}</strong><ChevronRight size={15} /></a>}
      {analytics?.pendingInquiries != null && <a href="/admin/inquiries"><MessageCircle size={17} /><span>待报价询价</span><strong>{quantity(analytics.pendingInquiries)}</strong><ChevronRight size={15} /></a>}
    </div>
  </Panel>;
}

function FinancePanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  const aging = analytics?.aging ?? null;
  const max = Math.max(1, ...(aging ?? []).map((bucket) => bucket.amount));
  return <>
    <StatCards stats={[
      { icon: Wallet, label: '应收账面合计', value: yuan(analytics?.receivableAmount), caption: '包含原应收待核对金额', tone: 'violet' },
      { icon: FileText, label: '未结应收记录', value: quantity(analytics?.receivableCount), caption: '应收记录数量，非到账笔数', tone: 'blue' },
      { icon: Clock3, label: '逾期未收款', value: quantity(analytics?.receivableOverdueCount), caption: '仍有可收余额的逾期记录', tone: 'amber' },
      { icon: ShieldCheck, label: '票款与对账', value: data.finance.state === 'ready' ? '已连接' : null, caption: '核对依据与处理回执', tone: 'green' },
    ]} />
    <div className="hw-two-columns"><Panel title="应收账龄" subtitle="人民币 · 包含系统单列的待核对记录" action={data.permissions.includes('orders.read') && data.permissions.includes('finance.read') && <a className="hw-text-link" href="/admin/orders?view=receivable">查看应收 <ArrowUpRight size={15} /></a>}>
      {aging === null ? <Empty title="暂无应收明细">需要财务查看权限和有效的应收数据。</Empty>
        : aging.length === 0 ? <Empty title="暂无应收记录" />
          : <div className="hw-aging">{aging.map((bucket, index) => <div className="hw-aging-row" key={bucket.key}><div><span>{bucket.label}</span><strong>{yuan(bucket.amount)}</strong></div><div className="hw-bar-track"><span style={{ width: Math.max(0, bucket.amount / max * 100) + '%', opacity: 1 - index * .09 }} /></div><small>{bucket.count} 笔记录</small></div>)}</div>}
    </Panel>
      <Panel title="财务待核对" subtitle="供应商对账差异与到期追票 · 最多载入 100 笔">
        <ResourceView resource={data.finance} emptyTitle="财务数据未连接">{(rows) => rows.length ? <ul className="hw-finance-list">{rows.map((row) => <li key={row.id}><span className="hw-list-icon"><FileText size={19} /></span><div><BusinessLink reference={row} /><p>{row.supplierDifferences ? row.supplierDifferences + ' 项供应商对账差异' : ''}{row.supplierDifferences && row.invoiceFollowups ? ' · ' : ''}{row.invoiceFollowups ? row.invoiceFollowups + ' 项到期追票' : ''}</p></div><AskButton reference={row} onAsk={onAsk} /></li>)}</ul> : <Empty title="当前没有待核对记录">此处覆盖供应商对账差异和到期追票事项。</Empty>}</ResourceView>
      </Panel></div>
    <div className="hw-business-shortcuts">
      {data.permissions.includes('finance.read') && <a href="/admin/finance"><CreditCard /><div><h3>回款、付款与开票</h3><p>在原财务工作区预览、确认和核对结果。</p></div><ArrowUpRight /></a>}
      {data.permissions.includes('purchases.read') && <a href="/admin/purchases"><Package /><div><h3>供应商采购</h3><p>查看采购、付款依据与供应商业务。</p></div><ArrowUpRight /></a>}
    </div>
  </>;
}

function MarketingPanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  const counts = analytics?.inquiryCounts;
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const promotionLabels: Record<string, string> = { active: '启用', draft: '草稿', paused: '已暂停', ended: '已结束' };
  return <>
    <StatCards stats={[
      { icon: MessageCircle, label: '近 30 天询价', value: quantity(counts?.inquiries), caption: '未归档的询价记录', tone: 'violet' },
      { icon: FileText, label: '报价相关询价', value: quantity(counts?.quoted), caption: '近 30 天 · 含已报价及已关闭记录', tone: 'blue' },
      { icon: Package, label: '询价关联订单', value: quantity(counts?.ordered), caption: '近 30 天 · 不含取消和关闭订单', tone: 'green' },
      { icon: Users, label: '本月新增客户', value: quantity(analytics?.newCustomersMonth), caption: '按客户系统当月新增口径', tone: 'amber' },
    ]} />
    <p className="hw-data-note"><CircleHelp size={15} />上述指标统计对象不同，不据此计算同一批客户的转化率。</p>
    <Panel title="促销活动" subtitle="沿用已配置活动 · 实际适用性以报价结果为准" action={data.permissions.includes('pricing.read') && <a className="hw-text-link" href="/admin/promotions">管理活动 <ArrowUpRight size={15} /></a>}>
      <ResourceView resource={data.promotions} emptyTitle="促销活动未连接">{(items) => {
        const statuses = [...new Set(items.map((item) => item.status))];
        const rows = items.filter((item) => (filter === 'all' || item.status === filter) && item.name.toLowerCase().includes(search.trim().toLowerCase()));
        return <><div className="hw-table-tools"><label className="hw-search"><Search size={16} /><input aria-label="搜索促销活动" placeholder="搜索活动名称…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="hw-select"><span className="hw-sr-only">筛选活动状态</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">全部状态</option>{statuses.map((status) => <option key={status} value={status}>{promotionLabels[status] ?? status}</option>)}</select></label></div>
          <div className="hw-table-scroll"><table><thead><tr><th>活动名称</th><th>配置状态</th><th>开始时间</th><th>结束时间</th><th><span className="hw-sr-only">操作</span></th></tr></thead><tbody>{rows.map((item) => <tr key={item.id}><td><BusinessLink reference={item}>{item.name}</BusinessLink></td><td><Status tone={item.status === 'active' ? 'green' : 'neutral'}>{promotionLabels[item.status] ?? item.status}</Status></td><td>{item.startsAt ? when(item.startsAt, true) : '未提供'}</td><td>{item.endsAt ? when(item.endsAt, true) : '未提供'}</td><td><AskButton reference={item} onAsk={onAsk} /></td></tr>)}</tbody></table></div>
          {!rows.length && <Empty title={items.length ? '没有符合筛选条件的活动' : '暂无促销活动'} />}
          <footer className="hw-table-footer">显示 {rows.length} 项 · 启用状态与活动时间分别展示。</footer></>;
      }}</ResourceView>
    </Panel>
    <div className="hw-two-columns">
      <Panel title="内容与商品运营" subtitle="从已有业务入口继续工作">
        <div className="hw-channel-links">
          {data.permissions.includes('content.read') && <a href="/admin/wechat-articles"><FileText /><span><strong>服务号内容</strong><small>文章、发布与内容维护</small></span><ArrowUpRight /></a>}
          {data.permissions.includes('products.read') && <a href="/admin/products"><Package /><span><strong>商品目录</strong><small>商品资料与展示维护</small></span><ArrowUpRight /></a>}
          {data.permissions.includes('inquiries.read') && <a href="/admin/inquiries"><MessageCircle /><span><strong>客户询价</strong><small>从需求进入报价跟进</small></span><ArrowUpRight /></a>}
          {!['content.read', 'products.read', 'inquiries.read'].some((permission) => data.permissions.includes(permission)) && <Empty title="暂无可访问的运营入口" />}
        </div>
      </Panel>
      <Panel title="渠道与获客" subtitle="有来源依据，再评估渠道效果"><Empty title="渠道归因数据待接入">接入访问来源、询价来源与投放费用后，再展示渠道贡献和投入回报。</Empty></Panel>
    </div>
  </>;
}

function AgentDetail({ agent, onAsk }: { agent: BusinessAgent; onAsk: (reference: BusinessReference) => void }) {
  return <article className="hw-agent-card"><div className="hw-agent-heading"><span className="hw-agent-avatar"><Bot /></span><div><h3>{agent.name}</h3><p>{agent.responsibility}</p></div><Status tone={agent.tone}>{agent.stateLabel}</Status></div>
    <dl><div><dt>当前目标</dt><dd>{agent.objective}</dd></div>{agent.blocker && <div><dt>等待事项</dt><dd>{agent.blocker}</dd></div>}<div><dt>下一步</dt><dd>{agent.nextAction}</dd></div></dl>
    {agent.references.length > 0 && <div className="hw-agent-references">{agent.references.map((reference) => <button type="button" key={reference.id} onClick={() => onAsk(reference)}><MessageCircle size={14} />{reference.label}</button>)}</div>}
    <p className="hw-agent-time">最近汇报：<time dateTime={agent.reportedAt}>{when(agent.reportedAt, true)}</time></p>
  </article>;
}
function AgentsPanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  return <>
    <div className="hw-ai-intro"><span className="hw-supervisor-mark"><Sparkles /></span><div><span className="hw-eyebrow">YOUR BUSINESS TEAM</span><h2>方向交给你，协作交给主管。</h2><p>业务 Agent 持续跟进各自负责的领域，主管协调优先级、处理阻塞并向你汇报。</p></div></div>
    <Panel title="业务 Agent 团队" subtitle="看职责、目标、阻塞与下一步">
      <ResourceView resource={data.agents} emptyTitle="团队名册待接入">{(agents) => agents.length
        ? <div className="hw-agent-grid">{agents.map((agent) => <AgentDetail key={agent.id} agent={agent} onAsk={onAsk} />)}</div>
        : <Empty title="暂无业务 Agent" />}</ResourceView>
    </Panel>
    <DecisionsPanel data={data} onAsk={onAsk} />
  </>;
}

type ChatProps = {
  conversation: ConversationState;
  actions?: ConversationActions;
  draft: string;
  setDraft: (value: string) => void;
  reference: BusinessReference | null;
  clearReference: () => void;
  onClose: () => void;
  pending: SendRequest | null;
  setPending: (request: SendRequest | null) => void;
  preview: boolean;
};
function ConversationPanel({ conversation, actions, draft, setDraft, reference, clearReference, onClose, pending, setPending, preview }: ChatProps) {
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const sendingRef = useRef(false);
  const alive = useRef(true);
  const log = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const busy = conversation.busy || sending;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { if (nearBottom.current && log.current) log.current.scrollTop = log.current.scrollHeight; }, [conversation.messages, busy]);
  async function send(reconcile = false) {
    if (sendingRef.current || !actions || !conversation.available || !conversation.threadId || conversation.busy) return;
    if (pending && !reconcile || reconcile && (!pending || !actions.reconcile) || !reconcile && !draft.trim()) return;
    const request: SendRequest = pending ?? { clientMessageId: crypto.randomUUID(), threadId: conversation.threadId, text: draft.trim(), reference };
    sendingRef.current = true; setSending(true); setPending(request); setNotice('');
    let outcome: SendOutcome;
    try { outcome = reconcile ? await actions.reconcile!(request) : await actions.send(request); }
    catch { outcome = { state: 'unknown', message: '消息发送结果尚未确认，请先核对原会话。' }; }
    if (!alive.current) return;
    if (outcome.state === 'accepted') {
      setPending(null); setDraft(''); clearReference(); setNotice('消息已受理，回复会显示在当前会话中。');
    } else if (outcome.state === 'unknown') {
      setPending(request); setNotice(outcome.message);
    } else {
      setPending(null); setNotice(outcome.message);
    }
    sendingRef.current = false; setSending(false);
  }
  const connected = conversation.available && Boolean(conversation.threadId) && Boolean(actions);
  return <section className="hw-chat-panel" aria-label="主管对话">
    <header className="hw-chat-heading"><span className="hw-supervisor-avatar"><Sparkles /></span><div><h2>Libereal 主管</h2><p><StatusDot color={connected ? 'green' : 'neutral'} />{preview ? '示例对话' : connected ? '当前会话已连接' : '会话待连接'}</p></div>
      <button type="button" className="hw-icon-button hw-chat-close" onClick={onClose} aria-label="收起主管对话"><X size={18} /></button>
    </header>
    <div ref={log} className="hw-chat-log" role="log" aria-label="主管消息记录" aria-live="polite"
      onScroll={() => { if (log.current) nearBottom.current = log.current.scrollHeight - log.current.scrollTop - log.current.clientHeight < 80; }}>
      {conversation.messages.length === 0 && <div className="hw-chat-welcome"><span className="hw-orbit"><Sparkles /></span><span className="hw-eyebrow">LET&apos;S WORK TOGETHER</span><h3>从一段对话开始。</h3><p>讨论方向、了解业务，<br />或把下一件事交给主管。</p>
        <div className="hw-suggestions">{['今天有哪些业务需要我关注？', '哪些订单需要优先跟进？', '帮我梳理本周的业务重点。'].map((prompt) => <button type="button" key={prompt} disabled={busy || Boolean(pending)} onClick={() => setDraft(prompt)}>{prompt}<ArrowUpRight size={14} /></button>)}</div>
      </div>}
      {conversation.messages.map((message) => <article className={'hw-message hw-message-' + message.role} key={message.id}><div className="hw-message-author">{message.role === 'assistant' ? <><Sparkles size={13} />主管</> : '你'}<time dateTime={message.createdAt}>{when(message.createdAt, true)}</time></div><p>{message.text}</p>
        {message.references?.length ? <div className="hw-message-references">{message.references.map((item) => <BusinessLink key={item.id} reference={item}><FileText size={13} />{item.label}<ArrowUpRight size={13} /></BusinessLink>)}</div> : null}
      </article>)}
      {conversation.busy && <p className="hw-chat-thinking" role="status"><span /><span /><span />主管正在处理…</p>}
    </div>
    <div className="hw-chat-bottom">
      {!connected && <p className="hw-connection-note">{conversation.reason ?? '主管对话尚未接通，当前无法发送。'}</p>}
      {reference && <div className="hw-context"><FileText size={14} /><span>讨论：{reference.label}</span><button type="button" disabled={busy || Boolean(pending)} onClick={clearReference} aria-label="移除关联业务"><X size={14} /></button></div>}
      {notice && <p className="hw-chat-notice" role="status">{notice}</p>}
      {pending && <div className="hw-pending-message"><p>原消息结果待确认，请勿重复发送。</p>{actions?.reconcile && <button type="button" className="hw-secondary" disabled={busy} onClick={() => void send(true)}>核对原消息</button>}<small>消息编号：{pending.clientMessageId}</small></div>}
      <AgentComposer value={draft} onValueChange={setDraft} onSubmit={() => void send()} onStop={actions?.stop}
        busy={busy} canSend={connected} locked={busy || Boolean(pending)}
        status={preview ? '交互示例 · 不连接模型或执行业务' : connected ? '回复与业务结果请结合原业务记录核对。' : '草稿仅保留在当前页面，尚未发送。'} />
    </div>
  </section>;
}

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
  const [chatOpen, setChatOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [reference, setReference] = useState<BusinessReference | null>(null);
  const [pending, setPending] = useState<SendRequest | null>(null);
  const chatRef = useRef<HTMLElement>(null);
  const active = VIEWS.find((item) => item.id === view)!;
  const analytics: BusinessAnalytics | null = data.analytics.state === 'ready' ? data.analytics.data : null;
  function ask(item?: BusinessReference) {
    if (!pending && !conversation.busy && item) {
      setReference(item); setDraft('请帮我了解「' + item.label + '」的当前情况、阻塞和下一步。');
    }
    setChatOpen(true);
    requestAnimationFrame(() => { chatRef.current?.scrollIntoView({ behavior: 'auto', block: 'nearest' }); chatRef.current?.querySelector('textarea')?.focus({ preventScroll: true }); });
  }
  const statsCaption = data.analytics.state === 'loading' ? '正在读取业务数据' : data.analytics.state === 'ready' ? '网站业务记录' : '数据尚未确认';
  return <div className="harness-workspace" data-view={view}>
    <aside className="hw-sidebar">
      <a className="hw-brand" href="/admin/harness"><span className="hw-brand-mark"><span /><span /><span /><span /></span><span>libereal<small>BUSINESS WORKSPACE</small></span></a>
      <div className="hw-workspace-name"><span>L</span><div>Libereal 工作区<small>业务与智能体协作</small></div><ShieldCheck size={16} /></div>
      <p className="hw-nav-label">工作台</p>
      <nav className="hw-navigation" aria-label="Harness 工作台导航">{VIEWS.map((item) => <button type="button" key={item.id} aria-current={view === item.id ? 'page' : undefined} onClick={() => { setView(item.id); if (item.id === 'agents') setChatOpen(true); }}><item.icon size={19} /><span>{item.label}</span>{view === item.id && <span className="hw-nav-dot" />}</button>)}</nav>
      <div className="hw-sidebar-bottom"><div className="hw-sidebar-note"><Sparkles size={18} /><strong>与你的 AI 团队一起工作</strong><p>从业务出发，让讨论、行动与结果相互连接。</p><button type="button" onClick={() => ask()}>和主管聊聊 <ArrowUpRight size={14} /></button></div>
        {data.permissions.includes('tasks.read') && <a className="hw-system-link" href="/admin/tasks"><Settings2 size={17} />运行与连接<ArrowUpRight size={14} /></a>}
        <a className="hw-system-link" href="/admin"><ExternalLink size={17} />业务后台<ArrowUpRight size={14} /></a>
        <div className="hw-operator"><span>{operatorName.slice(0, 1)}</span><div>{operatorName}<small>当前工作区</small></div></div>
      </div>
    </aside>
    <div className="hw-body">
      {preview && <div className="hw-preview-banner"><Sparkles size={15} /><strong>交互预览</strong>以下均为合成示例数据，不代表真实业务、在线 Agent 或实际审批。</div>}
      <header className="hw-topbar"><div><span>工作台</span><ChevronRight size={14} /><strong>{active.label}</strong></div><div><span className="hw-updated">{analytics ? '更新于 ' + when(analytics.generatedAt, true) : '数据连接待确认'}</span><button type="button" className="hw-icon-button" aria-label="刷新业务数据" disabled={!onRefresh || refreshing} onClick={onRefresh}><RefreshCw size={17} className={refreshing ? 'hw-spin' : ''} /></button></div></header>
      <div className="hw-page-heading"><div><span className="hw-eyebrow">LIBEREAL WORKSPACE</span><h1>{active.short}</h1><p>{active.subtitle}</p></div><button type="button" className="hw-primary" onClick={() => ask()}><Sparkles size={16} />和主管聊聊</button></div>
      {data.analytics.state === 'error' && <div className="hw-inline-error" role="alert">{data.analytics.message} 当前不显示上次读取的业务金额。</div>}
      <div className="hw-content-grid">
        <section className={'hw-view hw-view-' + view} aria-label={active.label}>
          {view === 'overview' && <>
            <StatCards stats={[
              { icon: MessageCircle, label: '待报价询价', value: quantity(analytics?.pendingInquiries), caption: analytics?.overdueInquiries != null ? analytics.overdueInquiries + ' 笔超过处理时限' : statsCaption, tone: 'violet' },
              { icon: Package, label: '待处理订单', value: quantity(analytics?.pendingOrders), caption: analytics?.overdueOrders != null ? analytics.overdueOrders + ' 笔超过处理时限' : statsCaption, tone: 'blue' },
              { icon: Wallet, label: '应收账面合计', value: yuan(analytics?.receivableAmount), caption: '含原应收待核对 · 人民币', tone: 'green' },
              { icon: Users, label: '本月新增客户', value: quantity(analytics?.newCustomersMonth), caption: statsCaption, tone: 'amber' },
            ]} />
            <div className="hw-overview-middle"><TrendChart points={analytics?.revenue30d ?? null} /><DecisionsPanel data={data} onAsk={ask} /></div>
            <OrdersPanel resource={data.orders} onAsk={ask} canRead={data.permissions.includes('orders.read')} />
            <div className="hw-business-banner"><span><Check size={16} />业务事实来自原业务系统</span><p>Agent 的执行进度与业务的最终结果分别核对。</p></div>
          </>}
          {view === 'finance' && <FinancePanel data={data} onAsk={ask} />}
          {view === 'marketing' && <MarketingPanel data={data} onAsk={ask} />}
          {view === 'agents' && <AgentsPanel data={data} onAsk={ask} />}
        </section>
        <aside ref={chatRef} className={'hw-chat ' + (chatOpen ? 'hw-chat-open' : '')} aria-label="主管交流区域">
          <ConversationPanel key={conversation.threadId ?? 'unconnected'} conversation={conversation} actions={conversationActions}
            draft={draft} setDraft={setDraft} reference={reference} clearReference={() => setReference(null)} onClose={() => setChatOpen(false)}
            pending={pending} setPending={setPending} preview={preview} />
        </aside>
      </div>
      <footer className="hw-workspace-footer"><span>Libereal · Business, thoughtfully connected.</span><a href="/licenses/BoardUI-MIT.txt" target="_blank" rel="noopener noreferrer">部分组件基于 BoardUI · MIT</a></footer>
    </div>
  </div>;
}

export default function HarnessWorkspace(props: HarnessWorkspaceProps) {
  const scope = JSON.stringify([props.scopeKey, props.conversation?.threadId ?? null]);
  return <WorkspaceSession key={scope} {...props} />;
}
