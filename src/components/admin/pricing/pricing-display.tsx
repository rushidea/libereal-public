import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { PRICE_LABELS, RISK_LABELS, type BatchStatus, type BatchSummary } from './types';

export const pricingPanel = `rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`;
export const pricingButton = `${uiSurfaces.button} ${workbenchControl}`;
export const pricingInput = `w-full px-2.5 ${uiSurfaces.input} ${workbenchControl}`;
export const pricingAlert = `rounded-[var(--brand-border-radius)] border border-[var(--brand-color-error-border)] bg-[var(--brand-color-error-bg)] p-3 text-sm text-[var(--brand-color-error-text)]`;

const priceFormatter = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' });
export function formatPrice(value: number | null | undefined) {
  return value == null ? '—' : priceFormatter.format(value);
}

export function PriceTransition({ before, after }: { before?: number | null; after?: number | null }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5 tabular-nums">
      <span className={uiSurfaces.textSecondary}>{formatPrice(before)}</span>
      <span aria-hidden="true">→</span><span className="sr-only">调整为</span>
      <strong className={`font-semibold ${uiSurfaces.titleText}`}>{formatPrice(after)}</strong>
    </span>
  );
}

export function PricingWarnings({ warnings }: { warnings: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {warnings.map((code) => (
        <li key={code} className={uiSurfaces.badgeWarning}>{RISK_LABELS[code] ?? '其他调价风险'}</li>
      ))}
    </ul>
  );
}

export const batchStatusLabels: Record<BatchStatus, string> = {
  applying: '执行中', applied: '已完成', failed: '执行失败',
  partially_rolled_back: '部分回滚', rolled_back: '已回滚',
};
const batchStatusClasses: Record<BatchStatus, string> = {
  applying: uiSurfaces.badgeInfo, applied: uiSurfaces.badgeSuccess, failed: uiSurfaces.badgeError,
  partially_rolled_back: uiSurfaces.badgeWarning, rolled_back: uiSurfaces.badgeInfo,
};

export function BatchStatusBadge({ status }: { status: BatchStatus }) {
  return <span className={batchStatusClasses[status] ?? uiSurfaces.badge}>{batchStatusLabels[status] ?? '未知状态'}</span>;
}

export function formatBatchDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN');
}

export function formatBatchScope(scope: BatchSummary['scopeSummary'], canReadCostPrice: boolean) {
  const parts: string[] = [];
  if (scope.selectedSheet) parts.push(`工作表 ${scope.selectedSheet}`);
  if (scope.catalogCount) parts.push(`${scope.catalogCount.toLocaleString('zh-CN')} 个货号`);
  const entries = [
    ['品牌', scope.brands?.length ? scope.brands : scope.brand ? [scope.brand] : []],
    ['分类', scope.categories ?? []], ['子分类', scope.subcategories ?? []], ['规格', scope.specs ?? []],
  ] as const;
  for (const [label, values] of entries) {
    if (values.length) parts.push(`${label} ${values.slice(0, 2).join('、')}${values.length > 2 ? ` 等 ${values.length} 个` : ''}`);
  }
  if (!parts.length && scope.confirmSiteWide) parts.push('全站商品');
  if (scope.mode !== 'file' && scope.priceField && (canReadCostPrice || scope.priceField !== 'costPrice')) {
    const field = PRICE_LABELS[scope.priceField];
    if (field && typeof scope.amount === 'number') {
      const direction = scope.mode === 'set' ? '设为' : scope.direction === 'decrease' ? '下调' : '上调';
      parts.push(`${field}${direction} ${scope.amount}${scope.mode === 'percent' ? '%' : ' 元'}`);
    }
  }
  return parts.join(' · ') || '范围摘要不可用';
}

export function PricingRiskSummary({ summary }: { summary: Record<string, number> }) {
  const entries = Object.entries(summary).filter(([, count]) => count > 0);
  if (!entries.length) return <span className={uiSurfaces.textSecondary}>无风险标记</span>;
  return (
    <ul className="flex flex-wrap gap-1.5">
      {entries.map(([code, count]) => (
        <li key={code} className={uiSurfaces.badgeWarning}>{RISK_LABELS[code] ?? '其他调价风险'} · {count.toLocaleString('zh-CN')}</li>
      ))}
    </ul>
  );
}
