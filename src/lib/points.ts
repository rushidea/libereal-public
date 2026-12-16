export type PointsLogType =
  | 'admin_adjust'
  | 'order_credit'
  | 'redemption'
  | 'redemption_refund'
  | 'admin_undo'
  | 'order_redeem'
  | 'order_redeem_refund'
  | 'topup_alipay'
  | 'admin_inject'
  | 'admin_inject_reverse'
  | 'topup_cash_wallet'
  | 'cash_topup_alipay'
  | 'order_cash_wallet_redeem'
  | 'order_cash_wallet_pay'
  | 'order_cash_wallet_refund'
  | 'order_rebate_pending'
  | 'order_rebate_settled'
  | 'order_rebate_clawback'
  | 'order_rebate_expire'
  | 'legacy_points_migrate_cash'
  | 'legacy_points_migrate_rebate';

export const POINTS_LOG_TYPE_LABELS: Record<PointsLogType, string> = {
  admin_adjust: '管理员调整',
  order_credit: '订单获得',
  redemption: '礼遇兑换',
  redemption_refund: '兑换退回',
  admin_undo: '撤销调整',
  order_redeem: '订单抵扣',
  order_redeem_refund: '抵扣退回',
  topup_alipay: '支付宝充值',
  admin_inject: '管理员注入',
  admin_inject_reverse: '蓝色积分冲红',
  topup_cash_wallet: '蓝色积分充值',
  cash_topup_alipay: '支付宝购买蓝色积分',
  order_cash_wallet_redeem: '蓝色积分抵扣',
  order_cash_wallet_pay: '蓝色积分支付',
  order_cash_wallet_refund: '蓝色积分退回',
  order_rebate_pending: '绿色积分待解冻',
  order_rebate_settled: '绿色积分已入账',
  order_rebate_clawback: '退货扣回绿色积分',
  order_rebate_expire: '绿色积分到期清零',
  legacy_points_migrate_cash: '历史积分转蓝色积分',
  legacy_points_migrate_rebate: '历史积分转绿色积分',
};

export const POINTS_LOG_TYPE_COLORS: Record<PointsLogType, string> = {
  admin_adjust: 'bg-amber-100 text-amber-700',
  order_credit: 'bg-green-100 text-green-700',
  redemption: 'bg-purple-100 text-purple-700',
  redemption_refund: 'bg-fuchsia-100 text-fuchsia-700',
  admin_undo: 'bg-rose-100 text-rose-700',
  order_redeem: 'bg-blue-100 text-blue-700',
  order_redeem_refund: 'bg-sky-100 text-sky-700',
  topup_alipay: 'bg-emerald-100 text-emerald-700',
  admin_inject: 'bg-indigo-100 text-indigo-700',
  admin_inject_reverse: 'bg-rose-100 text-rose-700',
  topup_cash_wallet: 'bg-emerald-100 text-emerald-700',
  cash_topup_alipay: 'bg-emerald-100 text-emerald-700',
  order_cash_wallet_redeem: 'bg-teal-100 text-teal-800',
  order_cash_wallet_pay: 'bg-teal-100 text-teal-800',
  order_cash_wallet_refund: 'bg-cyan-100 text-cyan-800',
  order_rebate_pending: 'bg-amber-100 text-amber-800',
  order_rebate_settled: 'bg-green-100 text-green-800',
  order_rebate_clawback: 'bg-rose-100 text-rose-700',
  order_rebate_expire: 'bg-slate-200 text-slate-700',
  legacy_points_migrate_cash: 'bg-emerald-50 text-emerald-700',
  legacy_points_migrate_rebate: 'bg-indigo-50 text-indigo-700',
};

export type WalletType = 'all' | 'cash_wallet' | 'rebate_points' | 'legacy';

export const WALLET_TYPE_LABELS: Record<WalletType, string> = {
  all: '全部积分',
  cash_wallet: '蓝色积分',
  rebate_points: '绿色积分',
  legacy: '历史积分',
};

export function formatBluePointsFromCents(cents: number): string {
  const safeCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const sign = safeCents < 0 ? '-' : '';
  const abs = Math.abs(safeCents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const formattedWhole = new Intl.NumberFormat('zh-CN').format(whole);
  return `${sign}${formattedWhole}.${frac}`;
}

export function parseBluePointsToCents(input: string | number): number | null {
  const raw = typeof input === 'number' ? String(input) : input;
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const [wholeStr, fracStr = ''] = trimmed.split('.');
  const cents = Number(wholeStr) * 100 + Number(fracStr.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) return null;
  return cents;
}

export function formatYuanFromCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const formatted = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(cents) / 100);
  return `${sign}¥${formatted}`;
}

export function formatWalletDelta(delta: number, walletType?: string | null): string {
  const prefix = delta > 0 ? '+' : delta < 0 ? '-' : '';
  if (walletType === 'cash_wallet') {
    return `${prefix}${formatBluePointsFromCents(Math.abs(delta))} 蓝分`;
  }
  if (walletType === 'rebate_points') {
    return `${prefix}${formatPoints(Math.abs(delta))} 绿分`;
  }
  return `${delta > 0 ? '+' : ''}${formatPoints(delta)}`;
}

export function calculateOrderPoints(amount: number, _pointsPerYuan = 0.001, active = true): number {
  if (!active) return 0;
  if (amount <= 0) return 0;
  return Math.floor(amount / 1000);
}

export function canRedeem(userPoints: number, cost: number): boolean {
  return userPoints >= cost && cost > 0;
}

export function validatePointsDelta(delta: number): { valid: boolean; error?: string } {
  if (!Number.isInteger(delta)) {
    return { valid: false, error: '积分变动必须为整数' };
  }
  if (delta === 0) {
    return { valid: false, error: '积分变动不能为 0' };
  }
  if (Math.abs(delta) > 1000000) {
    return { valid: false, error: '单次变动不能超过 1,000,000' };
  }
  return { valid: true };
}

/** 验证设置后的积分余额；允许设置为 0，但限制单次操作范围。 */
export function validatePointsTarget(points: number): { valid: boolean; error?: string } {
  if (!Number.isInteger(points)) {
    return { valid: false, error: '目标积分必须为整数' };
  }
  if (points < 0) {
    return { valid: false, error: '目标积分不能为负' };
  }
  if (points > 1000000) {
    return { valid: false, error: '目标积分不能超过 1,000,000' };
  }
  return { valid: true };
}

export function formatPoints(points: number): string {
  return new Intl.NumberFormat('zh-CN').format(points);
}

export type ProductCategory = 'tool' | 'digital' | 'physical';

export const PRODUCT_CATEGORY_LABELS: Record<ProductCategory, string> = {
  tool: '实用工具',
  digital: '数字商品',
  physical: '实物商品',
};

export const PRODUCT_CATEGORY_COLORS: Record<ProductCategory, string> = {
  tool: 'bg-blue-100 text-blue-700',
  digital: 'bg-cyan-100 text-cyan-700',
  physical: 'bg-orange-100 text-orange-700',
};
