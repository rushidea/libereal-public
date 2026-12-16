import { uiSurfaces } from '@/lib/ui-surfaces';
import { PRODUCT_CATEGORY_LABELS, POINTS_LOG_TYPE_LABELS } from '@/lib/points';
import {
  workbenchBadgeText, workbenchControl, workbenchDanger, workbenchPrimaryHover,
} from '@/components/admin/workbench/workbench-styles';

export const pointsInput = `w-full min-w-0 px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`;
export const pointsButton = `${uiSurfaces.button} ${workbenchControl}`;
export const pointsPrimaryButton = `${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`;
export const pointsDangerButton = `${uiSurfaces.buttonDanger} ${workbenchControl} ${workbenchDanger}`;
export const pointsField = `grid gap-1.5 text-sm ${uiSurfaces.titleText}`;
export const pointsPanel = `space-y-4 rounded-[var(--brand-border-radius-lg)] p-4 sm:p-5 ${uiSurfaces.panel}`;
export const workbenchErrorBox = `rounded-lg px-3 py-2 text-sm tabular-nums ${uiSurfaces.statusError}`;
export const workbenchSuccessBox = `rounded-lg px-3 py-2 text-sm tabular-nums ${uiSurfaces.statusSuccess}`;
export const workbenchSubtleBox = `rounded-lg px-3 py-2 text-sm tabular-nums ${uiSurfaces.statusInfo}`;

type Tone = keyof typeof uiSurfaces.semantic.badge;

export function badgeClass(tone: Tone = 'default') {
  return `${uiSurfaces.semantic.badge[tone]} ${workbenchBadgeText}`;
}

export const redemptionStatuses = [
  { value: 'pending', label: '待处理', tone: 'warning' },
  { value: 'processing', label: '处理中', tone: 'info' },
  { value: 'shipped', label: '已发货', tone: 'info' },
  { value: 'completed', label: '已完成', tone: 'success' },
  { value: 'cancelled', label: '已取消', tone: 'default' },
] as const;

export function redemptionBadge(status: string) {
  const entry = redemptionStatuses.find(({ value }) => value === status);
  return { label: entry?.label ?? status, className: badgeClass(entry?.tone) };
}

const logLabels: Record<string, string> = {
  ...POINTS_LOG_TYPE_LABELS,
  earn: '系统获取',
  redeem: '礼遇兑换',
  refund: '退还',
};
const logTones: Record<string, Tone> = {
  earn: 'success', order_credit: 'success', topup_alipay: 'success',
  order_rebate_pending: 'info', order_rebate_settled: 'success', order_rebate_clawback: 'warning', order_rebate_expire: 'default',
  redeem: 'info', redemption: 'info', order_redeem: 'info',
  order_cash_wallet_pay: 'info', order_cash_wallet_redeem: 'info', order_cash_wallet_refund: 'success',
  admin_adjust: 'warning', admin_undo: 'warning', admin_inject: 'info', admin_inject_reverse: 'warning',
  topup_cash_wallet: 'info', cash_topup_alipay: 'info',
  refund: 'success', redemption_refund: 'success', order_redeem_refund: 'success',
};

export function logBadge(type: string) {
  const group = type.startsWith('group_');
  const key = group ? type.slice(6) : type;
  const label = Object.hasOwn(logLabels, key) ? logLabels[key] : key;
  return {
    label: group ? `课题组 · ${label}` : label,
    className: badgeClass(Object.hasOwn(logTones, key) ? logTones[key] : 'default'),
  };
}

export const productCategories = Object.entries(PRODUCT_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));

export function categoryBadge(category: string) {
  const entry = productCategories.find(({ value }) => value === category);
  return { label: entry?.label ?? category, className: badgeClass(entry ? 'info' : 'default') };
}

export const groupStatuses = [
  { value: 'pending', label: '待审核', tone: 'warning' },
  { value: 'active', label: '正常使用', tone: 'success' },
  { value: 'archived', label: '已归档', tone: 'default' },
] as const;

export function groupBadge(status: string) {
  const entry = groupStatuses.find(({ value }) => value === status);
  return { label: entry?.label ?? status, className: badgeClass(entry?.tone) };
}
