/* Adapted from BoardUI revenue-chart-card.tsx and orders-chart-card.tsx.
 * MIT · Copyright (c) 2026 Mertcan Dundar Esmergul. Original 344px card,
 * Recharts axes, hover readout and chart palette. Required host data and CNY;
 * no example series, default year, previous-period curve or invented delta. */
'use client';

import { useId, useState, type ReactNode } from 'react';
import { Area, Bar, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { SegmentedControl, SegmentedControlItem } from '../../base/segmented-control/segmented-control';
import { StatHint } from './stat-cards';
import { Table, TableHeader, TableBody, TableRow, TableColumn, TableCell } from '../../base/table/table';

type AmountPoint = { date: string; label: string; amount: number };
type AgingPoint = { key: string; label: string; amount: number; count: number };
const money = (value: number) => new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 }).format(value);
const shortMoney = (value: number) => value >= 10000 ? (value / 10000).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + '万' : value.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
const frame = 'flex h-[344px] min-w-0 flex-1 flex-col gap-6 rounded-2xl bg-background-secondary-default px-4 pt-4 pb-3';
function ActiveDot({ cx, cy }: { cx?: number; cy?: number }) {
  if (cx === undefined || cy === undefined) return null;
  return <g><circle cx={cx} cy={cy} r={7} fill="var(--color-chart-2-active)" opacity={0.25} /><circle cx={cx} cy={cy} r={4} fill="var(--color-chart-2-active)" stroke="var(--color-background-secondary-default)" strokeWidth={2} /></g>;
}

export function OrderAmountChart({ points, empty }: { points: AmountPoint[] | null; empty: ReactNode }) {
  const [days, setDays] = useState(30);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const gradient = useId().replaceAll(':', '');
  const rows = points?.slice(-days) ?? [];
  const hovered = activeIndex === null ? null : rows[activeIndex];
  const total = rows.reduce((sum, point) => sum + point.amount, 0);
  return <div className="min-w-0">
    <section className={frame} aria-label="订单金额趋势">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex items-center gap-2"><h2 className="text-body-medium text-text-secondary">订单金额趋势</h2><StatHint label="订单金额趋势" hint="逐日新增减取消及关闭，负值按零计。这是订单展示金额，不是回款或净收入。" /></div>
          <p className="text-title-1-medium text-text-primary tabular-nums">{rows.length ? money(hovered?.amount ?? total) : '—'}</p>
          <p className="text-caption-1-regular text-text-tertiary">{hovered ? hovered.date : rows.length ? rows.length + ' 天逐日金额合计 · 人民币' : '人民币 · 业务数据待确认'}</p>
        </div>
        <SegmentedControl aria-label="趋势时间范围" selectedKeys={[String(days)]} onSelectionChange={(keys) => { setDays(Number([...keys][0])); setActiveIndex(null); }}>
          <SegmentedControlItem id="7">7 天</SegmentedControlItem><SegmentedControlItem id="30">30 天</SegmentedControlItem>
        </SegmentedControl>
      </div>
      {rows.length === 0 ? <div className="flex min-h-0 flex-1 items-center justify-center">{empty}</div> : <div className="min-h-0 w-full flex-1" role="img" aria-label={'最近 ' + rows.length + ' 天订单金额，逐日展示值合计 ' + money(total)}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 4, right: 6, bottom: 0, left: 0 }}
            onMouseMove={(state) => { const index = Number(state?.activeTooltipIndex); if (state?.isTooltipActive && Number.isFinite(index)) setActiveIndex(index); }}
            onMouseLeave={() => setActiveIndex(null)}>
            <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-chart-2)" stopOpacity={0.35} /><stop offset="100%" stopColor="var(--color-chart-2)" stopOpacity={0} /></linearGradient></defs>
            <YAxis width={48} domain={[0, Math.max(1, ...rows.map((point) => point.amount)) * 1.1]} tickCount={4} tickFormatter={shortMoney} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={12} minTickGap={28} interval="preserveStartEnd" tick={{ fontSize: 13, fill: 'var(--color-text-tertiary)' }} />
            <Tooltip content={({ active, payload }) => {
              const point = payload?.[0]?.payload as AmountPoint | undefined;
              return active && point ? <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 shadow-dropdown"><p className="text-caption-1-regular text-text-tertiary">{point.date}</p><p className="mt-1 text-body-medium text-text-primary tabular-nums">{money(point.amount)}</p></div> : null;
            }} cursor={{ stroke: 'var(--color-chart-cursor)', strokeWidth: 1, strokeDasharray: '4 4' }} />
            <Area type="monotone" dataKey="amount" stroke="none" fill={'url(#' + gradient + ')'} isAnimationActive={false} />
            <Line type="monotone" dataKey="amount" stroke="var(--color-chart-2-active)" strokeWidth={2.5} dot={rows.length === 1} activeDot={<ActiveDot />} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>}
    </section>
    {rows.length > 0 && <details className="px-2 pt-2 text-caption-1-regular text-text-tertiary"><summary className="cursor-pointer">查看每日金额与统计口径</summary>
      <p className="py-2">逐日新增减取消及关闭，负值按零计 · 非回款</p>
      <Table aria-label="每日订单金额" size="sm"><TableHeader><TableColumn isRowHeader>日期</TableColumn><TableColumn>每日展示金额</TableColumn></TableHeader>
        <TableBody>{rows.map((point) => <TableRow key={point.date} id={point.date}><TableCell>{point.date}</TableCell><TableCell>{money(point.amount)}</TableCell></TableRow>)}</TableBody></Table>
    </details>}
  </div>;
}

export function ReceivableAgingChart({ buckets, total, empty }: { buckets: AgingPoint[] | null; total: number | null; empty: ReactNode }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const point = activeIndex === null ? null : buckets?.[activeIndex];
  const colors = ['var(--color-chart-1)', 'var(--color-chart-2)', 'var(--color-chart-3)', 'var(--color-chart-4)', 'var(--color-chart-5)'];
  return <div className="min-w-0">
    <section className={frame} aria-label="应收账龄">
      <div className="flex flex-col gap-0.5"><div className="flex items-center gap-2"><h2 className="text-body-medium text-text-secondary">应收账龄</h2><StatHint label="应收账龄" hint="按业务系统返回的账龄区间显示，保留待核对记录。包含原应收待核对金额。" /></div>
        <p className="text-title-1-medium text-text-primary tabular-nums">{point ? money(point.amount) : total === null ? '—' : money(total)}</p>
        <p className="text-caption-1-regular text-text-tertiary">{point ? point.label + ' · ' + point.count + ' 笔记录' : '包含原应收待核对金额'}</p>
      </div>
      {!buckets?.length ? <div className="flex flex-1 items-center justify-center">{empty}</div> : <div className="min-h-0 w-full flex-1" role="img" aria-label="各账龄区间应收金额，精确金额见下方明细">
        <ResponsiveContainer width="100%" height="100%"><ComposedChart data={buckets} margin={{ top: 4, right: 6, bottom: 0, left: 0 }}
          onMouseMove={(state) => { const index = Number(state?.activeTooltipIndex); if (state?.isTooltipActive && Number.isFinite(index)) setActiveIndex(index); }} onMouseLeave={() => setActiveIndex(null)}>
          <YAxis width={48} tickCount={4} tickFormatter={shortMoney} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={12} interval="preserveStartEnd" tickFormatter={(value) => String(value).replace(/^逾期\s*/, '').replace('原应收待核对', '待核对')} tick={{ fontSize: 12, fill: 'var(--color-text-tertiary)' }} />
          <Tooltip content={({ active, payload }) => {
            const bucket = payload?.[0]?.payload as AgingPoint | undefined;
            return active && bucket ? <div className="rounded-xl border border-border-button-default bg-background-primary-default px-3 py-2 shadow-dropdown"><p className="text-caption-1-regular text-text-tertiary">{bucket.label}</p><p className="mt-1 text-body-medium text-text-primary tabular-nums">{money(bucket.amount)}</p><p className="mt-1 text-caption-1-regular text-text-secondary">{bucket.count} 笔记录</p></div> : null;
          }} cursor={{ fill: 'var(--color-chart-cursor)', opacity: 0.15 }} />
          <Bar dataKey="amount" radius={[5, 5, 0, 0]} maxBarSize={48} isAnimationActive={false}>{buckets.map((bucket, index) => <Cell key={bucket.key} fill={colors[index % colors.length]} />)}</Bar>
        </ComposedChart></ResponsiveContainer>
      </div>}
    </section>
    {buckets && buckets.length > 0 && <details className="px-2 pt-2 text-caption-1-regular text-text-tertiary"><summary className="cursor-pointer">查看账龄金额与笔数</summary>
      <Table aria-label="应收账龄明细" size="sm"><TableHeader><TableColumn isRowHeader>账龄</TableColumn><TableColumn>金额</TableColumn><TableColumn>记录数</TableColumn></TableHeader>
        <TableBody>{buckets.map((bucket) => <TableRow key={bucket.key} id={bucket.key}><TableCell>{bucket.label}</TableCell><TableCell>{money(bucket.amount)}</TableCell><TableCell>{bucket.count}</TableCell></TableRow>)}</TableBody></Table>
    </details>}
  </div>;
}
