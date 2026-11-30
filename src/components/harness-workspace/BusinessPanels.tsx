'use client';

import { RiArrowRightUpLine, RiBox3Line, RiChat3Line, RiFileTextLine, RiGroupLine, RiInformationLine, RiTimeLine, RiWallet3Line } from '@remixicon/react';
import { useState, type ReactNode } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { StatCards } from '@/components/boardui/application/dashboard/stat-cards';
import { ReceivableAgingChart } from '@/components/boardui/application/dashboard/business-chart-cards';
import { DataTable } from '@/components/boardui/application/data-table/data-table';
import { Avatar } from '@/components/boardui/base/avatar/avatar';
import { SearchField } from '@/components/boardui/base/search-field/search-field';
import { Select, SelectItem } from '@/components/boardui/base/select/select';
import { ScrollFade, useScrollFade } from '@/components/boardui/foundations/scroll-fade/scroll-fade';
import { cx } from '@/components/boardui/utils/cx';
import { AskButton, BusinessAction, BusinessLink, Empty, Panel, ResourceView, Status, quantity, when, yuan } from './primitives';
import type { BusinessAgent, BusinessOrder, BusinessReference, FinanceAttention, MarketingPromotion, WorkspaceData } from './contracts';

function SectionHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <header className="flex flex-wrap items-center justify-between gap-3 px-1"><div><h2 className="text-title-3-medium text-text-primary">{title}</h2>{subtitle && <p className="mt-1 text-body-2-regular text-text-tertiary">{subtitle}</p>}</div>{action}</header>;
}

export function OrdersPanel({ resource, onAsk, canRead }: { resource: WorkspaceData['orders']; onAsk: (reference: BusinessReference) => void; canRead: boolean }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const columns: ColumnDef<BusinessOrder>[] = [
    { accessorKey: 'label', header: '订单 / 客户', cell: ({ row }) => <div className="flex items-center gap-2.5"><Avatar size="md" initials={row.original.customer.slice(0, 1)} /><div className="flex flex-col gap-0.5"><BusinessLink reference={row.original} /><span className="text-caption-1-regular text-text-tertiary">{row.original.customer}</span></div></div> },
    { accessorKey: 'statusLabel', header: '业务状态', cell: ({ row }) => <Status tone={row.original.status === 'completed' ? 'green' : ['pending', 'unpaid'].includes(row.original.status) ? 'amber' : 'neutral'}>{row.original.statusLabel}</Status> },
    { accessorKey: 'amount', header: '订单金额', cell: ({ row }) => <span className="whitespace-nowrap tabular-nums">{yuan(row.original.amount) ?? '—'}</span> },
    { id: 'createdAt', accessorFn: (row) => Date.parse(row.createdAt), header: '创建时间', cell: ({ row }) => <time className="whitespace-nowrap text-text-secondary" dateTime={row.original.createdAt}>{when(row.original.createdAt)}</time> },
    { id: 'actions', header: () => <span className="sr-only">操作</span>, cell: ({ row }) => <AskButton reference={row.original} onAsk={onAsk} /> },
  ];
  return <section className="flex min-w-0 flex-col gap-4" aria-label="业务跟进">
    <SectionHeading title="业务跟进" subtitle="最近订单 · 状态以原业务记录为准" action={canRead && <BusinessAction href="/admin/orders">全部订单</BusinessAction>} />
    <ResourceView resource={resource} emptyTitle="订单未连接">{(data) => {
      const statuses = [...new Map(data.rows.map((row) => [row.status, row.statusLabel])).entries()];
      const rows = data.rows.filter((row) => (filter === 'all' || filter === row.status) && (row.id + ' ' + row.customer).toLowerCase().includes(search.trim().toLowerCase()));
      return <DataTable data={rows} columns={columns} title="最近订单" summary={data.rows.length + ' 笔已载入 · ' + rows.length + ' 笔符合筛选'}
        emptyLabel={data.rows.length ? '当前载入的记录中没有匹配项，可到全部订单中查询。' : '暂无订单'}
        toolbar={<><Select aria-label="按订单状态筛选" selectedKey={filter} onSelectionChange={(key) => setFilter(String(key))}><SelectItem id="all">全部状态</SelectItem>{statuses.map(([id, label]) => <SelectItem key={id} id={id} textValue={label}>{label}</SelectItem>)}</Select>
          <SearchField aria-label="搜索当前载入的订单" placeholder="搜索订单、客户…" clearLabel="清除订单搜索" value={search} onChange={setSearch} className="min-w-40 flex-1 sm:w-52 sm:flex-none" /></>}
        footer={'已载入最近 ' + data.rows.length + ' 笔，筛选后 ' + rows.length + ' 笔；该业务范围共 ' + data.total + ' 笔。分页与搜索仅针对已载入记录。'} />;
    }}</ResourceView>
  </section>;
}

export function DecisionsPanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const fade = useScrollFade();
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  return <Panel title="待我决策" subtitle="核对背景后，进入原业务处理" className="h-[344px]">
    <div className="relative min-h-0 flex-1"><div className="h-full overflow-y-auto" onScroll={fade.onScroll}><ResourceView resource={data.decisions} emptyTitle="集中决策清单待接入">{(items) => items.length
      ? <ul className="flex flex-col gap-3">{items.map((item) => <li key={item.id} className="flex items-start gap-3 rounded-xl bg-background-primary-default p-3"><div className="min-w-0 flex-1"><BusinessLink reference={item} /><p className="mt-1 text-body-2-regular text-text-secondary">{item.reason}</p>{item.owner && <p className="mt-2 text-caption-1-regular text-text-tertiary">{item.owner}</p>}{item.recommendation && <details className="mt-2 text-caption-1-regular text-text-secondary"><summary className="cursor-pointer">主管建议</summary><p className="pt-1">{item.recommendation}</p></details>}</div><AskButton reference={item} onAsk={onAsk} /></li>)}</ul>
      : <Empty title="目前没有待决策事项" />}</ResourceView></div><ScrollFade progress={fade.progress} surfaceClassName="from-background-secondary-default" /></div>
    <div className="mt-3 flex flex-wrap gap-2 border-t border-separator-border pt-3 text-body-2-medium text-text-secondary">
      {analytics?.pendingOrders != null && data.permissions.includes('orders.read') && <a className="flex flex-1 items-center justify-between gap-2 rounded-lg bg-background-primary-default px-3 py-2 hover:bg-background-primary-hover" href="/admin/orders"><span>待处理订单</span><strong className="text-text-primary tabular-nums">{quantity(analytics.pendingOrders)}</strong></a>}
      {analytics?.pendingInquiries != null && data.permissions.includes('inquiries.read') && <a className="flex flex-1 items-center justify-between gap-2 rounded-lg bg-background-primary-default px-3 py-2 hover:bg-background-primary-hover" href="/admin/inquiries"><span>待报价询价</span><strong className="text-text-primary tabular-nums">{quantity(analytics.pendingInquiries)}</strong></a>}
    </div>
  </Panel>;
}

function OperationsLinks({ data, finance = false }: { data: WorkspaceData; finance?: boolean }) {
  const links = finance ? [
    { permission: 'finance.read', href: '/admin/finance', title: '回款、付款与开票', text: '核对依据，查看原财务处理记录', icon: RiWallet3Line },
    { permission: 'purchases.read', href: '/admin/purchases', title: '供应商采购', text: '采购进展、付款依据与供应商业务', icon: RiBox3Line },
    { permission: 'orders.read', second: 'finance.read', href: '/admin/orders?view=receivable', title: '应收明细', text: '查看原订单与待核对应收', icon: RiFileTextLine },
  ] : [
    { permission: 'content.read', href: '/admin/wechat-articles', title: '服务号内容', text: '文章、发布与内容维护', icon: RiFileTextLine },
    { permission: 'products.read', href: '/admin/products', title: '商品目录', text: '商品资料与展示维护', icon: RiBox3Line },
    { permission: 'inquiries.read', href: '/admin/inquiries', title: '客户询价', text: '从需求进入报价跟进', icon: RiChat3Line },
  ];
  const accessible = links.filter((link) => data.permissions.includes(link.permission) && (!('second' in link) || !link.second || data.permissions.includes(link.second)));
  return accessible.length ? <div className={cx('grid gap-3', !finance && 'lg:grid-cols-3')}>{accessible.map(({ href, title, text, icon: Icon }) => <a key={href} href={href}
    className="flex items-center gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-4 outline-none transition-colors hover:bg-background-primary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring">
    <span className="flex size-9 shrink-0 items-center justify-center rounded-2lg bg-background-secondary-default"><Icon className="size-5 text-foreground-icon-secondary" aria-hidden /></span><span className="min-w-0 flex-1"><strong className="block text-body-medium text-text-primary">{title}</strong><span className="mt-1 block text-caption-1-regular text-text-tertiary">{text}</span></span><RiArrowRightUpLine className="size-4 shrink-0 text-foreground-icon-secondary" aria-hidden /></a>)}</div> : <Empty title="暂无可访问的业务入口" />;
}

export function FinancePanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  const columns: ColumnDef<FinanceAttention>[] = [
    { accessorKey: 'label', header: '关联业务', cell: ({ row }) => <BusinessLink reference={row.original} /> },
    { accessorKey: 'supplierDifferences', header: '供应商对账差异', cell: ({ row }) => <span className="tabular-nums">{row.original.supplierDifferences} 项</span> },
    { accessorKey: 'invoiceFollowups', header: '到期追票', cell: ({ row }) => <span className="tabular-nums">{row.original.invoiceFollowups} 项</span> },
    { id: 'actions', header: () => <span className="sr-only">操作</span>, cell: ({ row }) => <AskButton reference={row.original} onAsk={onAsk} /> },
  ];
  return <>
    <StatCards stats={[
      { icon: RiWallet3Line, label: '应收账面合计', value: yuan(analytics?.receivableAmount), hint: '包含原应收待核对金额。此金额不等于已到账款项。' },
      { icon: RiFileTextLine, label: '未结应收记录', value: quantity(analytics?.receivableCount), hint: '应收记录数量，非到账笔数。' },
      { icon: RiTimeLine, label: '逾期未收款', value: quantity(analytics?.receivableOverdueCount), hint: '仍有可收余额的逾期记录数量。' },
    ]} />
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
      <ReceivableAgingChart buckets={analytics?.aging ?? null} total={analytics?.receivableAmount ?? null} empty={<Empty title={analytics?.aging ? '暂无应收记录' : '暂无应收明细'}>{analytics?.aging ? undefined : '需要财务查看权限和有效的应收数据。'}</Empty>} />
      <Panel title="财务工作区" subtitle="从对应业务记录继续处理" className="self-start"><OperationsLinks data={data} finance /></Panel>
    </div>
    <section className="flex min-w-0 flex-col gap-4"><SectionHeading title="财务待核对" subtitle="供应商对账差异与到期追票" />
      <ResourceView resource={data.finance} emptyTitle="财务数据未连接">{(rows) => <DataTable data={rows} columns={columns} title="关注事项" summary={rows.length + ' 笔已载入'} emptyLabel="当前没有供应商对账差异或到期追票记录。" footer="最多载入 100 笔关注记录；此列表不代表全公司财务总量。" />}</ResourceView>
    </section>
  </>;
}

export function MarketingPanel({ data, onAsk }: { data: WorkspaceData; onAsk: (reference: BusinessReference) => void }) {
  const analytics = data.analytics.state === 'ready' ? data.analytics.data : null;
  const counts = analytics?.inquiryCounts;
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const promotionLabels: Record<string, string> = { active: '启用', draft: '草稿', paused: '已暂停', ended: '已结束' };
  const columns: ColumnDef<MarketingPromotion>[] = [
    { accessorKey: 'name', header: '活动名称', cell: ({ row }) => <BusinessLink reference={row.original}>{row.original.name}</BusinessLink> },
    { accessorKey: 'status', header: '配置状态', cell: ({ row }) => <Status tone={row.original.status === 'active' ? 'green' : 'neutral'}>{promotionLabels[row.original.status] ?? row.original.status}</Status> },
    { accessorKey: 'startsAt', header: '开始时间', cell: ({ row }) => <span className="whitespace-nowrap text-body-2-regular text-text-secondary">{row.original.startsAt ? when(row.original.startsAt, true) : '未提供'}</span> },
    { accessorKey: 'endsAt', header: '结束时间', cell: ({ row }) => <span className="whitespace-nowrap text-body-2-regular text-text-secondary">{row.original.endsAt ? when(row.original.endsAt, true) : '未提供'}</span> },
    { id: 'actions', header: () => <span className="sr-only">操作</span>, cell: ({ row }) => <AskButton reference={row.original} onAsk={onAsk} /> },
  ];
  return <>
    <StatCards stats={[
      { icon: RiChat3Line, label: '近 30 天询价', value: quantity(counts?.inquiries), hint: '近 30 天内未归档的询价记录。' },
      { icon: RiFileTextLine, label: '报价相关询价', value: quantity(counts?.quoted), hint: '近 30 天，包含已报价及已关闭记录。' },
      { icon: RiBox3Line, label: '询价关联订单', value: quantity(counts?.ordered), hint: '近 30 天内与询价关联的订单，不含取消和关闭订单。' },
      { icon: RiGroupLine, label: '本月新增客户', value: quantity(analytics?.newCustomersMonth), hint: '按客户系统当月新增口径。' },
    ]} />
    <p className="flex items-start gap-2 px-1 text-caption-1-regular text-text-tertiary"><RiInformationLine className="size-4 shrink-0" aria-hidden />指标统计对象不同，不据此计算同一批客户的转化率。</p>
    <section className="flex min-w-0 flex-col gap-4"><SectionHeading title="促销活动" subtitle="活动配置与时间分别展示" action={data.permissions.includes('pricing.read') && <BusinessAction href="/admin/promotions">管理活动</BusinessAction>} />
      <ResourceView resource={data.promotions} emptyTitle="促销活动未连接">{(items) => {
        const statuses = [...new Set(items.map((item) => item.status))];
        const rows = items.filter((item) => (filter === 'all' || item.status === filter) && item.name.toLowerCase().includes(search.trim().toLowerCase()));
        return <DataTable data={rows} columns={columns} title="活动列表" summary={items.length + ' 项已载入 · ' + rows.length + ' 项符合筛选'} emptyLabel={items.length ? '没有符合筛选条件的活动' : '暂无促销活动'}
          toolbar={<><Select aria-label="筛选活动状态" selectedKey={filter} onSelectionChange={(key) => setFilter(String(key))}><SelectItem id="all">全部状态</SelectItem>{statuses.map((id) => <SelectItem key={id} id={id} textValue={promotionLabels[id] ?? id}>{promotionLabels[id] ?? id}</SelectItem>)}</Select><SearchField aria-label="搜索促销活动" placeholder="搜索活动名称…" clearLabel="清除活动搜索" value={search} onChange={setSearch} className="min-w-40 flex-1 sm:w-52 sm:flex-none" /></>}
          footer="启用是配置状态，不代表当前适用。活动是否生效以原报价结果为准。" />;
      }}</ResourceView>
    </section>
    <section className="flex flex-col gap-4"><SectionHeading title="内容与商品运营" /><OperationsLinks data={data} /></section>
    <div className="flex items-start gap-3 rounded-2xl bg-background-secondary-default p-4"><RiInformationLine className="mt-0.5 size-5 shrink-0 text-foreground-icon-secondary" aria-hidden /><div><h2 className="text-body-medium text-text-secondary">渠道归因待接入</h2><p className="mt-1 text-body-2-regular text-text-tertiary">接入访问来源、询价来源与投放费用后，可在这里查看渠道贡献和投入回报。</p></div></div>
  </>;
}

export function AgentDetail({ agent, onAsk }: { agent: BusinessAgent; onAsk: (reference: BusinessReference) => void }) {
  return <article className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4">
    <div className="flex items-center gap-2.5"><Avatar initials={agent.name.slice(0, 1)} size="md" color="neutral" /><div className="min-w-0 flex-1"><h3 className="text-body-medium text-text-primary">{agent.name}</h3><p className="mt-0.5 text-caption-1-regular text-text-tertiary">{agent.responsibility}</p></div></div>
    <div><Status tone={agent.tone}>{agent.stateLabel}</Status></div>
    <dl className="flex flex-col gap-3 text-body-2-regular"><div><dt className="text-caption-1-medium text-text-tertiary">当前目标</dt><dd className="mt-1 text-text-primary">{agent.objective}</dd></div>{agent.blocker && <div><dt className="text-caption-1-medium text-status-yellow-text">等待事项</dt><dd className="mt-1 text-text-secondary">{agent.blocker}</dd></div>}<div><dt className="text-caption-1-medium text-text-tertiary">下一步</dt><dd className="mt-1 text-text-secondary">{agent.nextAction}</dd></div></dl>
    {agent.references.length > 0 && <div className="flex flex-col gap-2 border-t border-separator-border pt-3">{agent.references.map((reference) => <div key={reference.id} className="flex items-center justify-between gap-2"><BusinessLink reference={reference} className="text-body-2-medium" /><AskButton reference={reference} onAsk={onAsk} /></div>)}</div>}
    <time className="text-caption-1-regular text-text-tertiary" dateTime={agent.reportedAt}>最近汇报 {when(agent.reportedAt, true)}</time>
  </article>;
}
