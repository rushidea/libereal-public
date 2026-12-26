'use client';

// 运营数据图表组件集（内联 SVG，使用主题语义变量以保证日夜间对比度）

import { uiSurfaces } from '@/lib/ui-surfaces';

function niceCeil(value: number): number {
  if (!Number.isFinite(value) || value <= 1) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(value)));
  const norm = value / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return step * mag;
}

function formatCompactYuan(amount: number): string {
  if (!Number.isFinite(amount)) return '¥0';
  if (Math.abs(amount) < 10000) return `¥${Math.round(amount).toLocaleString('zh-CN')}`;
  return `¥${(amount / 10000).toFixed(1)}w`;
}

export function DualAxisLineChart({
  data,
  className,
}: {
  data: { date: string; label: string; revenue: number; orderCount: number }[];
  className?: string;
}) {
  const W = 560;
  const H = 210;
  const PAD = { top: 20, right: 44, bottom: 28, left: 54 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;

  const maxRevenue = Math.max(...data.map((d) => d.revenue), 1);
  const niceMax = niceCeil(maxRevenue);
  const maxCount = Math.max(...data.map((d) => d.orderCount), 1);
  const niceMaxCount = maxCount <= 1 ? 2 : Math.ceil(maxCount / 2) * 2;

  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const yRev = (v: number) => PAD.top + innerH - (v / niceMax) * innerH;
  const yCount = (v: number) => PAD.top + innerH - (v / niceMaxCount) * innerH;

  const revPoints = data.map((d, i) => `${(PAD.left + i * stepX).toFixed(1)},${yRev(d.revenue).toFixed(1)}`);
  const cntPoints = data.map((d, i) => `${(PAD.left + i * stepX).toFixed(1)},${yCount(d.orderCount).toFixed(1)}`);

  const gridLines = [0, 0.5, 1].map((f) => ({
    y: PAD.top + innerH - f * innerH,
    revLabel: formatCompactYuan(niceMax * f),
    cntLabel: `${Math.round(niceMaxCount * f)}`,
  }));
  const hasData = data.some((d) => d.revenue > 0 || d.orderCount > 0);
  const labelEvery = Math.max(1, Math.ceil(data.length / 10));

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>近 30 天营业额 / 订单数</h3>
        <div className={`flex items-center gap-3 text-[11px] ${uiSurfaces.textSecondary}`}>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-2.5 rounded bg-teal-600" /> 营业额（净额）
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-2.5 rounded bg-sky-600" /> 订单数
          </span>
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full tabular-nums" role="img" aria-label="近 30 天营业额与订单数双轴折线图">
        {gridLines.map((g) => (
          <g key={g.y}>
            <line
              x1={PAD.left}
              y1={g.y}
              x2={W - PAD.right}
              y2={g.y}
              stroke="var(--surface-border)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <text x={PAD.left - 6} y={g.y + 3} textAnchor="end" fontSize="10" fill="var(--text-muted)">
              {g.revLabel}
            </text>
            <text x={W - PAD.right + 6} y={g.y + 3} textAnchor="start" fontSize="10" fill="var(--text-muted)">
              {g.cntLabel}单
            </text>
          </g>
        ))}
        {hasData ? (
          <>
            <polyline points={revPoints.join(' ')} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={cntPoints.join(' ')} fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="4 3" />
            {data.map((d, i) => (
              <text key={d.date} x={PAD.left + i * stepX} y={H - 8} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                {i % labelEvery === 0 ? d.label : ''}
              </text>
            ))}
          </>
        ) : (
          <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="12" fill="var(--text-muted)">
            近 30 天暂无订单数据
          </text>
        )}
      </svg>
    </div>
  );
}

const DONUT_COLORS = ['#0d9488', '#0284c7', '#d97706', '#7c3aed', '#dc2626', '#64748b'];

export function PaymentMethodDonut({
  data,
  className,
}: {
  data: { method: string; label: string; amount: number; count: number }[];
  className?: string;
}) {
  const total = data.reduce((s, d) => s + d.amount, 0);
  const R = 44;
  const CX = 60;
  const CY = 60;
  const C = 2 * Math.PI * R;

  const arcs = data.map((d, i) => {
    const frac = total > 0 ? d.amount / total : 0;
    const dash = frac * C;
    const prior = data.slice(0, i).reduce((sum, item) => sum + (total > 0 ? item.amount / total : 0), 0);
    const offset = -prior * C;
    return { ...d, color: DONUT_COLORS[i % DONUT_COLORS.length], dash, offset };
  });

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <h3 className={`mb-2 text-sm font-medium ${uiSurfaces.titleText}`}>支付方式分布（近 90 天）</h3>
      <div className="flex items-center gap-4">
        <div className="relative flex-shrink-0">
          <svg viewBox="0 0 120 120" className="h-28 w-28" role="img" aria-label="支付方式分布环形图">
            <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--surface-muted)" strokeWidth="16" />
            {total > 0 && arcs.map((a) => (
              <circle
                key={a.method}
                cx={CX}
                cy={CY}
                r={R}
                fill="none"
                stroke={a.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(a.dash - 1.5, 0)} ${C - Math.max(a.dash - 1.5, 0)}`}
                strokeDashoffset={a.offset}
                strokeLinecap="butt"
                transform={`rotate(-90 ${CX} ${CY})`}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <b className={`text-sm font-medium leading-none tabular-nums ${uiSurfaces.titleText}`}>
              {formatCompactYuan(total)}
            </b>
            <span className={`mt-1 text-[10px] ${uiSurfaces.mutedText}`}>近 90 天</span>
          </div>
        </div>
        <ul className="min-w-0 flex-1 space-y-1.5 tabular-nums">
          {total === 0 && <li className={`text-xs ${uiSurfaces.mutedText}`}>近 90 天暂无支付数据</li>}
          {arcs.map((a) => (
            <li key={a.method} className="flex items-center gap-2 text-xs">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: a.color }} />
              <span className={`truncate ${uiSurfaces.textSecondary}`}>{a.label}</span>
              <span className={`ml-auto font-medium ${uiSurfaces.titleText}`}>¥{a.amount.toLocaleString('zh-CN')}</span>
              <span className={`w-10 text-right text-[10px] ${uiSurfaces.mutedText}`}>
                {total > 0 ? Math.round((a.amount / total) * 100) : 0}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function InquiryFunnel({
  data,
  className,
}: {
  data: { inquiries: number; quoted: number; ordered: number; completed: number; quotedRate: number; orderedRate: number; completedRate: number };
  className?: string;
}) {
  const W = 560;
  const H = 210;
  const PAD_X = 12;
  const TRACK_W = W - PAD_X * 2;
  const stages = [
    { label: '询价提交', value: data.inquiries, stroke: '#0284c7' },
    { label: '已报价', value: data.quoted, stroke: '#0d9488' },
    { label: '已下单', value: data.ordered, stroke: '#d97706' },
    { label: '成交', value: data.completed, stroke: '#639922' },
  ];
  const maxVal = Math.max(...stages.map((s) => s.value), 1);
  const rowH = 38;
  const gap = 10;
  const startY = 12;
  const rates = [
    { label: '报价率', value: data.quotedRate },
    { label: '下单率', value: data.orderedRate },
    { label: '成交率', value: data.completedRate },
  ];

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>询价转化漏斗（近 30 天）</h3>
        <div className={`flex items-center gap-3 text-[11px] tabular-nums ${uiSurfaces.textSecondary}`}>
          {rates.map((r) => (
            <span key={r.label}>
              {r.label} <b className={uiSurfaces.titleText}>{r.value}%</b>
            </span>
          ))}
        </div>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full tabular-nums" role="img" aria-label="询价转化漏斗图">
        {stages.map((s, i) => {
          const width = s.value > 0 ? Math.max((s.value / maxVal) * TRACK_W, 18) : 0;
          const x = PAD_X + (TRACK_W - width) / 2;
          const y = startY + i * (rowH + gap);
          return (
            <g key={s.label}>
              <rect
                x={PAD_X}
                y={y}
                width={TRACK_W}
                height={rowH}
                rx="6"
                fill="var(--surface-muted)"
                stroke="var(--surface-border)"
                strokeWidth="1"
              />
              {width > 0 && (
                <rect
                  x={x}
                  y={y}
                  width={width}
                  height={rowH}
                  rx="6"
                  fill={`color-mix(in srgb, ${s.stroke} 18%, transparent)`}
                  stroke={s.stroke}
                  strokeWidth="1"
                />
              )}
              <text x={PAD_X + 12} y={y + rowH / 2 + 1} dominantBaseline="central" fontSize="12" fill="var(--text-secondary)">
                {s.label}
              </text>
              <text x={PAD_X + TRACK_W - 12} y={y + rowH / 2 + 1} textAnchor="end" dominantBaseline="central" fontSize="12" fontWeight="600" fill="var(--text-title)">
                {s.value.toLocaleString('zh-CN')}
              </text>
            </g>
          );
        })}
        {data.inquiries === 0 && (
          <text x={W / 2} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--text-muted)">
            近 30 天暂无询价数据
          </text>
        )}
      </svg>
    </div>
  );
}

export function ReceivableAgingBar({
  data,
  total,
  className,
}: {
  data: { key: string; label: string; amount: number; count: number }[];
  total: number;
  className?: string;
}) {
  const W = 560;
  const H = 210;
  const PAD = { top: 16, right: 132, bottom: 26, left: 96 };
  const innerW = W - PAD.left - PAD.right;
  const rowH = 26;
  const gap = 10;
  const maxVal = Math.max(...data.map((d) => d.amount), 1);
  const isOverdue = (key: string) => key.startsWith('overdue-');
  const barColor = (key: string) => (isOverdue(key) ? '#e24b4a' : '#0d9488');

  return (
    <div className={`rounded-brand-lg p-4 sm:rounded-brand-lg ${uiSurfaces.panel} ${className ?? ''}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className={`text-sm font-medium ${uiSurfaces.titleText}`}>待收款账期分布</h3>
        <span className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
          待回款 <b className={uiSurfaces.titleText}>¥{total.toLocaleString('zh-CN')}</b>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full tabular-nums" role="img" aria-label="待收款账期分布条形图">
        {data.map((d, i) => {
          const y = PAD.top + i * (rowH + gap);
          const w = d.amount > 0 ? Math.max((d.amount / maxVal) * innerW, 4) : 0;
          return (
            <g key={d.key}>
              <text x={PAD.left - 8} y={y + rowH / 2 + 1} textAnchor="end" dominantBaseline="central" fontSize="11" fill="var(--text-secondary)">
                {d.label}
              </text>
              <rect x={PAD.left} y={y} width={innerW} height={rowH} rx="5" fill="var(--surface-muted)" opacity="0.55" />
              {w > 0 && <rect x={PAD.left} y={y} width={w} height={rowH} rx="5" fill={barColor(d.key)} />}
              {d.amount > 0 ? (
                <text x={PAD.left + w + 8} y={y + rowH / 2 + 1} dominantBaseline="central" fontSize="11" fontWeight="500" fill="var(--text-title)">
                  ¥{d.amount.toLocaleString('zh-CN')}
                  <tspan fontSize="10" fill="var(--text-muted)">（{d.count} 笔）</tspan>
                </text>
              ) : (
                <text x={PAD.left + 8} y={y + rowH / 2 + 1} dominantBaseline="central" fontSize="11" fill="var(--text-muted)">
                  —
                </text>
              )}
            </g>
          );
        })}
        {total === 0 && (
          <text x={W / 2} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--text-muted)">
            暂无待收款
          </text>
        )}
      </svg>
    </div>
  );
}
