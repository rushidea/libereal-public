import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '@/lib/prisma';
import { allocatePointsRefund } from '@/lib/points-checkout';
import { parseCouponScope, type CouponScopeLine } from '@/lib/coupon-scope';
import { calculateOrderAmounts } from '@/lib/order-domain';
import {
  buildDualWalletAdjustments,
  buildDualWalletPreviewLines,
  resolveCouponInScopeFlags,
  sumOrderMerchandiseDiscountYuan,
} from '@/lib/points-dual-wallet-checkout';
import {
  allocateDualWalletCheckout,
  calculateEstimatedRebatePoints,
  calculateLinePartialReturnReversal,
  type CheckoutTierLineInput,
  type DualWalletCheckoutAllocation,
  type DualWalletSource,
  type LinePartialReturnReversalResult,
  type PointsTierPolicy,
} from '@/lib/points-tier-engine';
import { getActivePointsTierPolicy } from '@/lib/points-tier-policy';
import {
  resolveGroupBluePointsLock,
  resolveUserBluePointsCredit,
} from '@/lib/blue-points-credit';
import { formatBluePointsFromCents } from '@/lib/points';

type Tx = Prisma.TransactionClient | PrismaClient;

export type WalletType = 'legacy' | 'cash_wallet' | 'rebate_points';

export interface DualWalletBalance {
  personal: {
    cashWalletCents: number;
    rebatePoints: number;
    pendingRebatePoints: number;
    lockedCashWalletCents?: number;
    spendableCashWalletCents?: number;
  };
  group: {
    id: string;
    name: string;
    status: string;
    cashWalletCents: number;
    rebatePoints: number;
    role: string;
    usable: boolean;
    lockedCashWalletCents?: number;
    spendableCashWalletCents?: number;
  } | null;
}

export interface PreviewDualWalletLineArg {
  lineId: string;
  productId?: string | null;
  variantId?: string | null;
  quantity: number;
  linePayableCents: number;
  promoGroupId?: string | null;
  inquiryQuoteConfirmed?: boolean;
  promoCostOverrideCents?: number | null;
  promoCostOverrideRef?: string | null;
}

export interface StoredLinePointsSnapshot {
  policyVersion: string;
  rebateRate: number;
  redemptionCapRate: number;
  resolvedUnitCostCents: number | null;
  promoGroupId: string | null;
  externalCashPaidCents: number;
  rebateBasisCents: number;
  orderPersonalRebatePointsUsed: number;
  orderGroupRebatePointsUsed: number;
  orderPersonalCashWalletCentsUsed: number;
  orderGroupCashWalletCentsUsed: number;
}

export interface OrderRebateSettlementOverview {
  status: 'not_credited' | 'pending' | 'settled' | 'clawed_back';
  reason: GreenRebateEligibilityReason | null;
  receivedAt: string | null;
  unlockAt: string | null;
}

function toCents(amountYuan: number | null | undefined): number | null {
  if (amountYuan == null || !Number.isFinite(amountYuan)) return null;
  return Math.round(amountYuan * 100);
}

/** Reads isolated prepaid cash wallet and T1-T8 rebate points balances for a user and their research group. */
export async function getDualWalletBalance(tx: Tx, userId: string): Promise<DualWalletBalance | null> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: {
      cashWalletCents: true,
      rebatePoints: true,
      pendingRebatePoints: true,
      researchGroupMembership: {
        select: {
          role: true,
          group: {
            select: {
              id: true,
              name: true,
              cashWalletCents: true,
              rebatePoints: true,
              status: true,
            },
          },
        },
      },
    },
  });
  if (!user) return null;

  const creditState = await resolveUserBluePointsCredit(tx, userId);
  const membership = user.researchGroupMembership;
  const grp = membership?.group;
  const groupCashWalletCents = grp?.cashWalletCents ?? 0;
  const groupLockedCents = grp && grp.status === 'active' ? creditState.groupLockedCents : 0;
  const group = grp && grp.status !== 'archived'
    ? {
        id: grp.id,
        name: grp.name,
        status: grp.status,
        cashWalletCents: groupCashWalletCents,
        rebatePoints: grp.rebatePoints ?? 0,
        role: membership!.role,
        usable: grp.status === 'active',
        lockedCashWalletCents: groupLockedCents,
        spendableCashWalletCents: grp.status === 'active' ? Math.max(0, groupCashWalletCents - groupLockedCents) : 0,
      }
    : null;

  const personalCashWalletCents = user.cashWalletCents ?? 0;
  const personalLockedCents = creditState.personalLockedCents;
  return {
    personal: {
      cashWalletCents: personalCashWalletCents,
      rebatePoints: user.rebatePoints ?? 0,
      pendingRebatePoints: user.pendingRebatePoints ?? 0,
      lockedCashWalletCents: personalLockedCents,
      spendableCashWalletCents: Math.max(0, personalCashWalletCents - personalLockedCents),
    },
    group,
  };
}

/**
 * Credits prepaid cash recharge into the isolated cash wallet.
 * Cash wallet deposits represent customer cash and NEVER receive an expiry timestamp.
 */
export async function topupCashWallet(
  tx: Tx,
  args: {
    userId: string;
    targetType: 'personal' | 'group';
    groupId?: string | null;
    amountCents: number;
    relatedId?: string | null;
    reason?: string;
    skipGroupStatusCheck?: boolean;
  },
): Promise<{ ok: true; balanceCents: number } | { ok: false; error: string }> {
  if (!Number.isSafeInteger(args.amountCents) || args.amountCents <= 0) {
    return { ok: false, error: '蓝色积分变动数量必须为正整数分' };
  }

  if (args.targetType === 'personal') {
    const updated = await tx.user.update({
      where: { id: args.userId },
      data: { cashWalletCents: { increment: args.amountCents } },
      select: { cashWalletCents: true },
    });
    await tx.pointsLog.create({
      data: {
        userId: args.userId,
        delta: args.amountCents,
        type: 'topup_cash_wallet',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: args.relatedId ?? null,
        reason: args.reason ?? '蓝色积分充值',
      },
    });
    return { ok: true, balanceCents: updated.cashWalletCents };
  }

  if (!args.groupId) return { ok: false, error: '课题组充值需指定课题组' };
  if (!args.skipGroupStatusCheck) {
    const grp = await tx.researchGroup.findUnique({
      where: { id: args.groupId },
      select: { id: true, status: true },
    });
    if (!grp || grp.status !== 'active') {
      return { ok: false, error: '课题组不存在或未激活' };
    }
  }
  const updated = await tx.researchGroup.update({
    where: { id: args.groupId },
    data: { cashWalletCents: { increment: args.amountCents } },
    select: { cashWalletCents: true },
  });
  await tx.groupPointsLog.create({
    data: {
      groupId: args.groupId,
      delta: args.amountCents,
      type: 'topup_cash_wallet',
      walletType: 'cash_wallet',
      expiresAt: null,
      relatedId: args.relatedId ?? null,
      actorUserId: args.userId,
      reason: args.reason ?? '课题组蓝色积分充值',
    },
  });
  return { ok: true, balanceCents: updated.cashWalletCents };
}

/**
 * Reverses manually injected or prepaid Blue Points (`cash_wallet`) with strict positive-balance guard.
 * Recorded in ledger as `admin_inject_reverse` (`walletType = 'cash_wallet'`, never expires).
 */
export async function reverseCashWalletPoints(
  tx: Tx,
  args: {
    targetType: 'personal' | 'group';
    userId?: string | null;
    groupId?: string | null;
    actorUserId?: string | null;
    adminEmail?: string | null;
    amountCents: number;
    relatedId?: string | null;
    reason: string;
  },
): Promise<{ ok: true; oldBalanceCents: number; newBalanceCents: number } | { ok: false; error: string }> {
  const trimmedReason = args.reason.trim();
  if (!trimmedReason) {
    return { ok: false, error: '蓝色积分冲红必须填写原因' };
  }
  if (!Number.isSafeInteger(args.amountCents) || args.amountCents <= 0) {
    return { ok: false, error: '蓝色积分冲红数量必须为正整数分' };
  }

  if (args.targetType === 'personal') {
    if (!args.userId) return { ok: false, error: '缺少用户标识' };
    const target = await tx.user.findUnique({
      where: { id: args.userId },
      select: { id: true, cashWalletCents: true },
    });
    if (!target) return { ok: false, error: '用户不存在' };
    if (target.cashWalletCents < args.amountCents) {
      return { ok: false, error: '蓝色积分余额不足，无法冲红' };
    }
    const locks = await resolveUserBluePointsCredit(tx, target.id);
    if (locks.personalLockedCents > 0 && target.cashWalletCents - args.amountCents < locks.personalLockedCents) {
      const maxReverse = Math.max(0, target.cashWalletCents - locks.personalLockedCents);
      return {
        ok: false,
        error: `部分蓝色积分正用于未结清账期订单授信担保，当前最多可冲红 ${formatBluePointsFromCents(maxReverse)} 蓝分`,
      };
    }
    if (locks.groupActive && locks.groupId) {
      const guard = await tx.researchGroup.updateMany({
        where: { id: locks.groupId, status: 'active', cashWalletCents: locks.groupCashWalletCents },
        data: { updatedAt: new Date() },
      });
      if (guard.count !== 1) {
        return { ok: false, error: '课题组蓝色积分余额已被其他操作修改，请刷新后重试' };
      }
    }
    const updated = await tx.user.updateMany({
      where: { id: target.id, cashWalletCents: { gte: args.amountCents + locks.personalLockedCents } },
      data: { cashWalletCents: { decrement: args.amountCents } },
    });
    if (updated.count !== 1) {
      return { ok: false, error: '蓝色积分余额已被其他操作修改，请刷新后重试' };
    }
    await tx.pointsLog.create({
      data: {
        userId: target.id,
        delta: -args.amountCents,
        type: 'admin_inject_reverse',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: args.relatedId ?? null,
        adminEmail: args.adminEmail ?? null,
        reason: trimmedReason,
      },
    });
    return {
      ok: true,
      oldBalanceCents: target.cashWalletCents,
      newBalanceCents: target.cashWalletCents - args.amountCents,
    };
  }

  if (!args.groupId) return { ok: false, error: '缺少课题组标识' };
  const grp = await tx.researchGroup.findUnique({
    where: { id: args.groupId },
    select: { id: true, status: true, cashWalletCents: true },
  });
  if (!grp || grp.status === 'archived') {
    return { ok: false, error: '课题组不存在或已归档' };
  }
  if (grp.cashWalletCents < args.amountCents) {
    return { ok: false, error: '课题组蓝色积分余额不足，无法冲红' };
  }
  const groupLock = await resolveGroupBluePointsLock(tx, grp.id);
  const totalLockedCents = groupLock?.totalLockedCents ?? 0;
  if (totalLockedCents > 0 && grp.cashWalletCents - args.amountCents < totalLockedCents) {
    const maxReverse = Math.max(0, grp.cashWalletCents - totalLockedCents);
    return {
      ok: false,
      error: `部分课题组蓝色积分正用于未结清账期订单授信担保，当前最多可冲红 ${formatBluePointsFromCents(maxReverse)} 蓝分`,
    };
  }
  const updated = await tx.researchGroup.updateMany({
    where: { id: grp.id, cashWalletCents: { gte: args.amountCents + totalLockedCents } },
    data: { cashWalletCents: { decrement: args.amountCents } },
  });
  if (updated.count !== 1) {
    return { ok: false, error: '课题组蓝色积分余额已被其他操作修改，请刷新后重试' };
  }
  await tx.groupPointsLog.create({
    data: {
      groupId: grp.id,
      delta: -args.amountCents,
      type: 'admin_inject_reverse',
      walletType: 'cash_wallet',
      expiresAt: null,
      relatedId: args.relatedId ?? null,
      actorUserId: args.actorUserId ?? args.userId ?? null,
      reason: trimmedReason,
    },
  });
  return {
    ok: true,
    oldBalanceCents: grp.cashWalletCents,
    newBalanceCents: grp.cashWalletCents - args.amountCents,
  };
}

/**
 * Resolves authoritative SKU/variant costs and tax-basis metadata from the database
 * and computes the T1-T8 dual-wallet allocation preview.
 */
export async function previewDualWalletCheckout(
  tx: Tx,
  args: {
    userId: string;
    policy: PointsTierPolicy;
    lines: readonly PreviewDualWalletLineArg[];
    requestedRebatePoints: number;
    requestedCashWalletCents?: number;
    walletSource?: DualWalletSource;
    useGroupWallets?: boolean;
    allowSamePriceParentFallback?: boolean;
    extraBalances?: {
      personalRebatePoints?: number;
      groupRebatePoints?: number;
      personalCashWalletCents?: number;
      groupCashWalletCents?: number;
    };
  },
): Promise<
  | { ok: true; allocation: DualWalletCheckoutAllocation; groupId: string | null }
  | { ok: false; error: string }
> {
  const balance = await getDualWalletBalance(tx, args.userId);
  if (!balance) return { ok: false, error: '用户不存在' };

  const productIds = [...new Set(args.lines.map((l) => l.productId).filter((id): id is string => Boolean(id)))];
  const variantIds = [...new Set(args.lines.map((l) => l.variantId).filter((id): id is string => Boolean(id)))];

  const [products, variants] = await Promise.all([
    productIds.length
      ? tx.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            price: true,
            promotionalPrice: true,
            costPrice: true,
            pricingMode: true,
            costTaxBasis: true,
            costVatRate: true,
          },
        })
      : Promise.resolve([]),
    variantIds.length
      ? tx.productVariant.findMany({
          where: { id: { in: variantIds } },
          select: {
            id: true,
            productId: true,
            price: true,
            promotionalPrice: true,
            costPrice: true,
            baseQuantity: true,
            costTaxBasis: true,
            costVatRate: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const prodMap = new Map(products.map((p) => [p.id, p]));
  const varMap = new Map(variants.map((v) => [v.id, v]));

  const engineLines: CheckoutTierLineInput[] = args.lines.map((line) => {
    const product = line.productId ? prodMap.get(line.productId) : undefined;
    const variant = line.variantId ? varMap.get(line.variantId) : undefined;
    if (variant && product && variant.productId !== product.id) {
      throw new Error(`VARIANT_PRODUCT_MISMATCH:${line.lineId}`);
    }

    const effectiveTaxBasis = variant?.costTaxBasis ?? product?.costTaxBasis ?? null;
    const effectiveVatRate = variant?.costVatRate ?? product?.costVatRate ?? null;

    return {
      lineId: line.lineId,
      productId: line.productId ?? null,
      variantId: line.variantId ?? null,
      quantity: line.quantity,
      linePayableCents: line.linePayableCents,
      promoGroupId: line.promoGroupId ?? null,
      pricingMode: product?.pricingMode ?? 'fixed',
      inquiryQuoteConfirmed: line.inquiryQuoteConfirmed ?? false,
      costInput: {
        variantId: line.variantId ?? null,
        productCostCents: toCents(product?.costPrice),
        variantCostCents: toCents(variant?.costPrice),
        productPriceCents: toCents(product?.promotionalPrice && product.promotionalPrice > 0 ? product.promotionalPrice : product?.price),
        variantPriceCents: toCents(variant?.promotionalPrice && variant.promotionalPrice > 0 ? variant.promotionalPrice : variant?.price),
        variantBaseQuantity: variant?.baseQuantity ?? 1,
        allowSamePriceParentFallback: args.allowSamePriceParentFallback ?? false,
        costTaxBasis: effectiveTaxBasis,
        costVatRate: effectiveVatRate,
        promoCostOverrideCents: line.promoCostOverrideCents ?? null,
        promoCostOverrideRef: line.promoCostOverrideRef ?? null,
      },
    };
  });

  const walletSource: DualWalletSource =
    args.walletSource ?? (args.useGroupWallets === true ? 'group' : 'personal');
  const useGroup = walletSource === 'group';
  const groupUsable = useGroup && balance.group?.usable === true;
  if (useGroup && !groupUsable && (args.requestedRebatePoints > 0 || (args.requestedCashWalletCents ?? 0) > 0)) {
    return { ok: false, error: '当前没有可用的课题组积分账户' };
  }
  const groupId = groupUsable ? balance.group!.id : null;
  const extra = args.extraBalances;

  const personalSpendable = Math.max(
    0,
    balance.personal.cashWalletCents - (balance.personal.lockedCashWalletCents ?? 0),
  );
  const groupSpendable = groupUsable
    ? Math.max(0, balance.group!.cashWalletCents - (balance.group!.lockedCashWalletCents ?? 0))
    : 0;

  const allocation = allocateDualWalletCheckout({
    lines: engineLines,
    policy: args.policy,
    walletSource,
    personalRebatePoints: !useGroup ? balance.personal.rebatePoints + (extra?.personalRebatePoints ?? 0) : 0,
    groupRebatePoints: groupUsable ? balance.group!.rebatePoints + (extra?.groupRebatePoints ?? 0) : 0,
    requestedRebatePoints: args.requestedRebatePoints,
    personalCashWalletCents: !useGroup ? personalSpendable + (extra?.personalCashWalletCents ?? 0) : 0,
    groupCashWalletCents: groupUsable ? groupSpendable + (extra?.groupCashWalletCents ?? 0) : 0,
    requestedCashWalletCents: args.requestedCashWalletCents ?? 0,
  });

  return { ok: true, allocation, groupId };
}

/**
 * Atomically deducts allocated rebate points and cash wallet funds, records wallet-typed
 * audit logs, and freezes per-line margin tier and points snapshots onto OrderItem rows.
 */
export async function commitOrderDualWalletAllocation(
  tx: Tx,
  args: {
    orderId: string;
    userId: string;
    groupId?: string | null;
    allocation: DualWalletCheckoutAllocation;
    lineIdToOrderItemId: ReadonlyMap<string, string>;
    reason?: string;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { totals } = args.allocation;
  const usedPersonal = totals.personalRebatePointsUsed > 0 || totals.personalCashWalletCentsUsed > 0;
  const usedGroup = totals.groupRebatePointsUsed > 0 || totals.groupCashWalletCentsUsed > 0;
  if (usedPersonal && usedGroup) {
    return { ok: false, error: '个人积分与课题组积分不可混用' };
  }
  if ((totals.groupRebatePointsUsed > 0 || totals.groupCashWalletCentsUsed > 0) && !args.groupId) {
    return { ok: false, error: '使用课题组钱包需提供课题组' };
  }

  const needsCashCollateralCheck = totals.personalCashWalletCentsUsed > 0 || totals.groupCashWalletCentsUsed > 0;
  const cashLocks = needsCashCollateralCheck
    ? await resolveUserBluePointsCredit(tx, args.userId)
    : null;
  if (
    totals.personalCashWalletCentsUsed > 0
    && cashLocks
    && cashLocks.personalLockedCents > 0
    && totals.personalCashWalletCentsUsed > cashLocks.spendablePersonalCashWalletCents
  ) {
    return { ok: false, error: '部分个人蓝色积分正用于未结清账期订单的授信担保，请先结清账期应收后再抵扣' };
  }
  if (
    totals.groupCashWalletCentsUsed > 0
    && cashLocks
    && cashLocks.groupLockedCents > 0
    && totals.groupCashWalletCentsUsed > cashLocks.spendableGroupCashWalletCents
  ) {
    return { ok: false, error: '部分课题组蓝色积分正用于未结清账期订单的授信担保，请先结清账期应收后再抵扣' };
  }

  const claimed = await tx.order.updateMany({
    where: { id: args.orderId, rebatePointsPolicyVersion: null },
    data: {
      rebatePointsPolicyVersion: args.allocation.policyVersion,
      rebatePointsUsed: totals.redeemedRebatePoints,
      cashWalletCentsUsed: totals.cashWalletCentsUsed,
      rebatePointsEarned: totals.earnedRebatePoints,
      pointsGroupId: totals.groupRebatePointsUsed > 0 || totals.groupCashWalletCentsUsed > 0 ? args.groupId ?? null : null,
    },
  });
  if (claimed.count !== 1) {
    return { ok: false, error: '订单已锁定双钱包结算快照' };
  }

  if (totals.personalRebatePointsUsed > 0) {
    const upd = await tx.user.updateMany({
      where: { id: args.userId, rebatePoints: { gte: totals.personalRebatePointsUsed } },
      data: { rebatePoints: { decrement: totals.personalRebatePointsUsed } },
    });
    if (upd.count !== 1) throw new Error('INSUFFICIENT_PERSONAL_REBATE_POINTS');
    await tx.pointsLog.create({
      data: {
        userId: args.userId,
        delta: -totals.personalRebatePointsUsed,
        type: 'order_redeem',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: args.orderId,
        reason: args.reason ?? '订单绿色积分抵扣',
      },
    });
  }

  if (totals.groupRebatePointsUsed > 0 && args.groupId) {
    const upd = await tx.researchGroup.updateMany({
      where: { id: args.groupId, status: 'active', rebatePoints: { gte: totals.groupRebatePointsUsed } },
      data: { rebatePoints: { decrement: totals.groupRebatePointsUsed } },
    });
    if (upd.count !== 1) throw new Error('INSUFFICIENT_GROUP_REBATE_POINTS');
    await tx.groupPointsLog.create({
      data: {
        groupId: args.groupId,
        delta: -totals.groupRebatePointsUsed,
        type: 'order_redeem',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: args.orderId,
        actorUserId: args.userId,
        reason: args.reason ?? '订单课题组绿色积分抵扣',
      },
    });
  }

  if (totals.personalCashWalletCentsUsed > 0) {
    const personalLockedCents = cashLocks?.personalLockedCents ?? 0;
    if (cashLocks?.groupActive && cashLocks.groupId) {
      const guard = await tx.researchGroup.updateMany({
        where: { id: cashLocks.groupId, status: 'active', cashWalletCents: cashLocks.groupCashWalletCents },
        data: { updatedAt: new Date() },
      });
      if (guard.count !== 1) throw new Error('INSUFFICIENT_PERSONAL_CASH_WALLET');
    }
    const upd = await tx.user.updateMany({
      where: { id: args.userId, cashWalletCents: { gte: totals.personalCashWalletCentsUsed + personalLockedCents } },
      data: { cashWalletCents: { decrement: totals.personalCashWalletCentsUsed } },
    });
    if (upd.count !== 1) throw new Error('INSUFFICIENT_PERSONAL_CASH_WALLET');
    await tx.pointsLog.create({
      data: {
        userId: args.userId,
        delta: -totals.personalCashWalletCentsUsed,
        type: 'order_cash_wallet_redeem',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: args.orderId,
        reason: args.reason ?? '订单蓝色积分抵扣',
      },
    });
  }

  if (totals.groupCashWalletCentsUsed > 0 && args.groupId) {
    const groupLockedCents = cashLocks?.groupLockedCents ?? 0;
    const upd = await tx.researchGroup.updateMany({
      where: { id: args.groupId, status: 'active', cashWalletCents: { gte: totals.groupCashWalletCentsUsed + groupLockedCents } },
      data: { cashWalletCents: { decrement: totals.groupCashWalletCentsUsed } },
    });
    if (upd.count !== 1) throw new Error('INSUFFICIENT_GROUP_CASH_WALLET');
    await tx.groupPointsLog.create({
      data: {
        groupId: args.groupId,
        delta: -totals.groupCashWalletCentsUsed,
        type: 'order_cash_wallet_redeem',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: args.orderId,
        actorUserId: args.userId,
        reason: args.reason ?? '订单课题组蓝色积分抵扣',
      },
    });
  }

  for (const line of args.allocation.lines) {
    const orderItemId = args.lineIdToOrderItemId.get(line.lineId);
    if (!orderItemId) throw new Error(`MISSING_ORDER_ITEM_MAPPING:${line.lineId}`);

    const snapshot: StoredLinePointsSnapshot = {
      policyVersion: args.allocation.policyVersion,
      rebateRate: line.rebateRate,
      redemptionCapRate: line.redemptionCapRate,
      resolvedUnitCostCents: line.resolvedUnitCostCents,
      promoGroupId: line.promoGroupId,
      externalCashPaidCents: line.externalCashPaidCents,
      rebateBasisCents: line.rebateBasisCents,
      orderPersonalRebatePointsUsed: totals.personalRebatePointsUsed,
      orderGroupRebatePointsUsed: totals.groupRebatePointsUsed,
      orderPersonalCashWalletCentsUsed: totals.personalCashWalletCentsUsed,
      orderGroupCashWalletCentsUsed: totals.groupCashWalletCentsUsed,
    };

    await tx.orderItem.update({
      where: { id: orderItemId },
      data: {
        marginTier: line.tier,
        realTimeMarginBps: line.realTimeMarginBps,
        rebatePointsAllocated: line.redeemedRebatePoints,
        cashWalletCentsAllocated: line.cashWalletCentsAllocated,
        lineCashPaidCents: line.externalCashPaidCents,
        rebatePointsEarned: line.earnedRebatePoints,
        pointsSnapshot: JSON.stringify(snapshot),
      },
    });
  }

  return { ok: true };
}

/**
 * Idempotently credits newly earned order rebate points into `pendingRebatePoints`
 * so return-window reversals can claw them back before settlement.
 */
export async function creditOrderPendingRebatePoints(
  tx: Tx,
  args: { orderId: string; userId: string; reason?: string },
): Promise<{ creditedPoints: number }> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: { id: true, customerId: true, rebatePointsEarned: true },
  });
  if (!order || order.rebatePointsEarned <= 0) return { creditedPoints: 0 };
  if (order.customerId && order.customerId !== args.userId) {
    throw new Error('ORDER_CUSTOMER_MISMATCH');
  }

  const existing = await tx.pointsLog.findFirst({
    where: { userId: args.userId, relatedId: args.orderId, walletType: 'rebate_points', type: 'order_rebate_pending' },
    select: { id: true },
  });
  if (existing) return { creditedPoints: 0 };

  await tx.user.update({
    where: { id: args.userId },
    data: { pendingRebatePoints: { increment: order.rebatePointsEarned } },
  });
  await tx.pointsLog.create({
    data: {
      userId: args.userId,
      delta: order.rebatePointsEarned,
      type: 'order_rebate_pending',
      walletType: 'rebate_points',
      expiresAt: null,
      relatedId: args.orderId,
      reason: args.reason ?? '订单待解冻绿色积分入账',
    },
  });
  return { creditedPoints: order.rebatePointsEarned };
}

export const GREEN_REBATE_COMPLAINT_WINDOW_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type GreenRebateEligibilityReason =
  | 'order_not_found'
  | 'missing_customer'
  | 'not_dual_wallet'
  | 'no_earned_rebate'
  | 'order_not_completed'
  | 'order_unpaid'
  | 'unsettled_receivable'
  | 'missing_receipt_timestamp'
  | 'within_complaint_window'
  | 'open_after_sale_case';

export interface GreenRebateSettlementEligibility {
  eligible: boolean;
  reason?: GreenRebateEligibilityReason;
  orderId: string;
  customerId: string | null;
  receivedAt: Date | null;
  unlockAt: Date | null;
}

/**
 * Resolves when the buyer's receipt/completion confirmation occurred:
 * latest `OrderStatusHistory(toStatus = 'completed').createdAt`, falling back to latest `Shipment.deliveredAt`.
 */
export async function resolveOrderReceiptTimestamp(tx: Tx, orderId: string): Promise<Date | null> {
  const completedHistory = await tx.orderStatusHistory.findFirst({
    where: { orderId, toStatus: 'completed' },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (completedHistory) return completedHistory.createdAt;

  const deliveredShipment = await tx.shipment.findFirst({
    where: { orderId, deliveredAt: { not: null } },
    orderBy: { deliveredAt: 'desc' },
    select: { deliveredAt: true },
  });
  return deliveredShipment?.deliveredAt ?? null;
}

/**
 * Enforces the Owner settlement gate before pending Green Points unlock:
 * 1) order completed; 2) payment received (`paidAt != null` & zero open/overdue receivables);
 * 3) receipt + 30-day complaint window elapsed; 4) zero open after-sales cases.
 */
export async function checkOrderGreenRebateSettlementEligibility(
  tx: Tx,
  orderId: string,
  now = new Date(),
): Promise<GreenRebateSettlementEligibility> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      customerId: true,
      status: true,
      paidAt: true,
      rebatePointsPolicyVersion: true,
      rebatePointsEarned: true,
      rebatePointsClawedBack: true,
    },
  });
  if (!order) {
    return { eligible: false, reason: 'order_not_found', orderId, customerId: null, receivedAt: null, unlockAt: null };
  }
  if (!order.customerId) {
    return { eligible: false, reason: 'missing_customer', orderId, customerId: null, receivedAt: null, unlockAt: null };
  }
  if (!order.rebatePointsPolicyVersion) {
    return { eligible: false, reason: 'not_dual_wallet', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }
  if (order.rebatePointsEarned - order.rebatePointsClawedBack <= 0) {
    return { eligible: false, reason: 'no_earned_rebate', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }
  if (order.status !== 'completed') {
    return { eligible: false, reason: 'order_not_completed', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }
  if (!order.paidAt) {
    return { eligible: false, reason: 'order_unpaid', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }

  const unsettledReceivables = await tx.accountReceivable.count({
    where: { orderId, status: { in: ['open', 'overdue'] } },
  });
  if (unsettledReceivables > 0) {
    return { eligible: false, reason: 'unsettled_receivable', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }

  const receivedAt = await resolveOrderReceiptTimestamp(tx, orderId);
  if (!receivedAt) {
    return { eligible: false, reason: 'missing_receipt_timestamp', orderId, customerId: order.customerId, receivedAt: null, unlockAt: null };
  }

  const unlockAt = new Date(receivedAt.getTime() + GREEN_REBATE_COMPLAINT_WINDOW_DAYS * MS_PER_DAY);
  if (now.getTime() < unlockAt.getTime()) {
    return { eligible: false, reason: 'within_complaint_window', orderId, customerId: order.customerId, receivedAt, unlockAt };
  }

  const openAfterSales = await tx.afterSaleCase.count({
    where: { orderId, customerState: { not: 'closed' } },
  });
  if (openAfterSales > 0) {
    return { eligible: false, reason: 'open_after_sale_case', orderId, customerId: order.customerId, receivedAt, unlockAt };
  }

  return { eligible: true, orderId, customerId: order.customerId, receivedAt, unlockAt };
}

/**
 * Settles remaining un-clawed-back order rebate points from `pendingRebatePoints` into spendable
 * `rebatePoints` with an explicit year-end expiry timestamp.
 */
export async function settlePendingRebatePoints(
  tx: Tx,
  args: { orderId: string; userId: string; expiresAt: Date; reason?: string },
): Promise<{ settledPoints: number }> {
  if (!(args.expiresAt instanceof Date) || Number.isNaN(args.expiresAt.getTime())) {
    throw new Error('INVALID_REBATE_EXPIRY');
  }

  const existing = await tx.pointsLog.findFirst({
    where: { userId: args.userId, relatedId: args.orderId, walletType: 'rebate_points', type: 'order_rebate_settled' },
    select: { id: true },
  });
  if (existing) return { settledPoints: 0 };

  const pendingLog = await tx.pointsLog.findFirst({
    where: { userId: args.userId, relatedId: args.orderId, walletType: 'rebate_points', type: 'order_rebate_pending' },
    select: { id: true },
  });
  if (!pendingLog) return { settledPoints: 0 };

  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: { rebatePointsEarned: true, rebatePointsClawedBack: true },
  });
  const user = await tx.user.findUnique({
    where: { id: args.userId },
    select: { pendingRebatePoints: true },
  });
  if (!order || !user) return { settledPoints: 0 };

  const netEligible = Math.max(0, order.rebatePointsEarned - order.rebatePointsClawedBack);
  const settlePoints = Math.min(netEligible, user.pendingRebatePoints);
  if (settlePoints <= 0) return { settledPoints: 0 };

  const updated = await tx.user.updateMany({
    where: { id: args.userId, pendingRebatePoints: { gte: settlePoints } },
    data: {
      pendingRebatePoints: { decrement: settlePoints },
      rebatePoints: { increment: settlePoints },
    },
  });
  if (updated.count !== 1) throw new Error('PENDING_REBATE_CONCURRENCY_CONFLICT');

  await tx.pointsLog.create({
    data: {
      userId: args.userId,
      delta: settlePoints,
      type: 'order_rebate_settled',
      walletType: 'rebate_points',
      expiresAt: args.expiresAt,
      relatedId: args.orderId,
      reason: args.reason ?? '订单确认收货满 30 天，绿色积分自动入账',
    },
  });
  return { settledPoints: settlePoints };
}

/**
 * Settles one order's pending Green Points only when the 30-day post-receipt, paid, and
 * closed-after-sale settlement gate passes.
 */
export async function settlePendingRebatePointsIfEligible(
  tx: Tx,
  args: { orderId: string; userId: string; now?: Date; expiresAt?: Date; reason?: string },
): Promise<{ eligible: boolean; reason?: GreenRebateEligibilityReason; settledPoints: number }> {
  const now = args.now ?? new Date();
  const eligibility = await checkOrderGreenRebateSettlementEligibility(tx, args.orderId, now);
  if (!eligibility.eligible) {
    return { eligible: false, reason: eligibility.reason, settledPoints: 0 };
  }
  const { settledPoints } = await settlePendingRebatePoints(tx, {
    orderId: args.orderId,
    userId: args.userId,
    expiresAt: args.expiresAt ?? defaultRebateExpiryAt(now),
    reason: args.reason,
  });
  return { eligible: true, settledPoints };
}

/**
 * Scans completed, paid dual-wallet orders with unsettled pending Green Points and settles those
 * whose 30-day post-receipt complaint window has elapsed with zero open after-sale cases.
 */
export async function settleEligiblePendingRebatePoints(
  now = new Date(),
  limit = 100,
  db: PrismaClient = defaultPrisma,
): Promise<{ scanned: number; settledOrders: number; settledPoints: number; skipped: number }> {
  const usersWithPending = await db.user.findMany({
    where: { pendingRebatePoints: { gt: 0 } },
    select: { id: true },
    take: 500,
  });
  if (usersWithPending.length === 0) {
    return { scanned: 0, settledOrders: 0, settledPoints: 0, skipped: 0 };
  }

  const userIds = usersWithPending.map((u) => u.id);
  const logs = await db.pointsLog.findMany({
    where: {
      userId: { in: userIds },
      walletType: 'rebate_points',
      type: { in: ['order_rebate_pending', 'order_rebate_settled'] },
      relatedId: { not: null },
    },
    select: { type: true, relatedId: true },
  });

  const settledOrderIds = new Set<string>();
  const pendingOrderIdSet = new Set<string>();
  for (const log of logs) {
    if (!log.relatedId) continue;
    if (log.type === 'order_rebate_settled') {
      settledOrderIds.add(log.relatedId);
    } else if (log.type === 'order_rebate_pending') {
      pendingOrderIdSet.add(log.relatedId);
    }
  }

  const unsettledOrderIds = [...pendingOrderIdSet].filter((id) => !settledOrderIds.has(id));
  if (unsettledOrderIds.length === 0) {
    return { scanned: 0, settledOrders: 0, settledPoints: 0, skipped: 0 };
  }

  const candidates = await db.order.findMany({
    where: {
      id: { in: unsettledOrderIds },
      status: 'completed',
      paidAt: { not: null },
      rebatePointsPolicyVersion: { not: null },
      rebatePointsEarned: { gt: 0 },
      customerId: { not: null },
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
    select: { id: true, customerId: true },
  });

  let settledOrders = 0;
  let settledPoints = 0;
  let skipped = 0;

  for (const candidate of candidates) {
    if (!candidate.customerId) {
      skipped += 1;
      continue;
    }
    try {
      const result = await db.$transaction(
        (tx) =>
          settlePendingRebatePointsIfEligible(tx, {
            orderId: candidate.id,
            userId: candidate.customerId!,
            now,
          }),
        { isolationLevel: 'Serializable' },
      );
      if (result.eligible && result.settledPoints > 0) {
        settledOrders += 1;
        settledPoints += result.settledPoints;
      } else {
        skipped += 1;
      }
    } catch (error) {
      console.error('[points.settle_pending_rebate] failed order:', candidate.id, error);
      skipped += 1;
    }
  }

  return {
    scanned: candidates.length,
    settledOrders,
    settledPoints,
    skipped,
  };
}

export function parseStoredLinePointsSnapshot(raw: string | null): StoredLinePointsSnapshot | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredLinePointsSnapshot;
  } catch {
    return null;
  }
}

const parseSnapshot = parseStoredLinePointsSnapshot;

/** Summarizes the current Green Points settlement lifecycle state for an order. */
export async function getOrderRebateSettlementOverview(
  db: Tx,
  order: {
    id: string;
    customerId: string | null;
    rebatePointsPolicyVersion: string | null;
    rebatePointsEarned: number;
    rebatePointsClawedBack: number;
  },
): Promise<OrderRebateSettlementOverview | null> {
  if (!order.rebatePointsPolicyVersion || !order.customerId) return null;
  const logs = await db.pointsLog.findMany({
    where: {
      userId: order.customerId,
      relatedId: order.id,
      walletType: 'rebate_points',
      type: { in: ['order_rebate_pending', 'order_rebate_settled'] },
    },
    select: { type: true },
  });
  const hasSettled = logs.some((l) => l.type === 'order_rebate_settled');
  if (hasSettled) {
    return { status: 'settled', reason: null, receivedAt: null, unlockAt: null };
  }
  if (order.rebatePointsEarned > 0 && order.rebatePointsEarned - order.rebatePointsClawedBack <= 0) {
    return { status: 'clawed_back', reason: null, receivedAt: null, unlockAt: null };
  }
  const hasPending = logs.some((l) => l.type === 'order_rebate_pending');
  if (!hasPending) {
    return { status: 'not_credited', reason: null, receivedAt: null, unlockAt: null };
  }
  const elig = await checkOrderGreenRebateSettlementEligibility(db, order.id);
  return {
    status: 'pending',
    reason: elig.eligible ? null : (elig.reason ?? null),
    receivedAt: elig.receivedAt?.toISOString() ?? null,
    unlockAt: elig.unlockAt?.toISOString() ?? null,
  };
}

function variantIdFromOrderItemMeta(metadata: string | null): string | null {
  if (!metadata) return null;
  try {
    const parsed = JSON.parse(metadata) as { variantId?: unknown };
    return typeof parsed.variantId === 'string' && parsed.variantId ? parsed.variantId : null;
  } catch {
    return null;
  }
}

/**
 * Recalculates dual-wallet margin tiers, redemption caps, and earned Green Points inside the
 * caller's transaction whenever order line prices, coupons, or merchandise discounts change.
 *
 * - Unpaid & unaccepted (`unpaid` / `pending`, `paidAt == null`): releases hold and re-locks.
 * - Confirmed or paid: enforces already-redeemed points cap (throws `DUAL_WALLET_REDEEM_CAP_EXCEEDED`),
 *   recomputes earned rebate points, and atomically adjusts `User.pendingRebatePoints` if credited.
 */
export async function recalculateOrderDualWallet(
  tx: Tx,
  args: {
    orderId: string;
    actorUserId?: string | null;
    reason?: string;
    priorHoldOverride?: {
      rebatePointsUsed: number;
      cashWalletCentsUsed: number;
      walletSource: DualWalletSource;
      alreadyReleased: boolean;
    };
  },
): Promise<{
  handled: boolean;
  total?: number;
  subtotal?: number;
  adjustmentTotal?: number;
  rebatePointsUsed?: number;
  cashWalletCentsUsed?: number;
  rebatePointsEarned?: number;
}> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    include: {
      orderItems: { orderBy: { position: 'asc' } },
      adjustments: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!order || !order.customerId) return { handled: false };
  if (!order.rebatePointsPolicyVersion && !args.priorHoldOverride) return { handled: false };

  const couponInstance = await tx.couponInstance.findFirst({
    where: { redeemedOrderId: order.id, status: 'used' },
    include: { coupon: true },
  });
  let couponInScope: boolean[] | undefined;
  if (couponInstance) {
    const productIds = [
      ...new Set(order.orderItems.map((i) => i.productId).filter((id): id is string => Boolean(id))),
    ];
    const products = productIds.length
      ? await tx.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, brand: true, category: true, subcategory: true, deletedAt: true },
        })
      : [];
    const prodMap = new Map(products.map((p) => [p.id, p]));
    const scopeLines: CouponScopeLine[] = order.orderItems.map((item, idx) => {
      const prod = item.productId ? prodMap.get(item.productId) : undefined;
      return {
        quantity: item.quantity,
        product: {
          id: item.productId ?? `line-${idx}`,
          variantId: variantIdFromOrderItemMeta(item.metadata) ?? undefined,
          brand: prod?.brand ?? item.brand ?? '',
          price: item.unitPrice,
          category: prod?.category ?? null,
          subcategory: prod?.subcategory ?? null,
          delisted: Boolean(prod?.deletedAt),
        },
      };
    });
    const scope = parseCouponScope(couponInstance.coupon.scopeType, couponInstance.coupon.scopeTargets);
    couponInScope = resolveCouponInScopeFlags(scopeLines, {
      couponType: couponInstance.coupon.type as 'threshold' | 'unrestricted',
      scope,
    });
  }

  const couponDiscountYuan = order.adjustments
    .filter((adj) => adj.type === 'coupon')
    .reduce((sum, adj) => sum + Math.max(0, -adj.amount), 0);
  const orderDiscountYuan = sumOrderMerchandiseDiscountYuan(order.adjustments);
  const promoGroupIds = order.orderItems.map((item) => parseStoredLinePointsSnapshot(item.pointsSnapshot)?.promoGroupId ?? null);

  const dualLines = buildDualWalletPreviewLines({
    items: order.orderItems.map((item) => ({
      productId: item.productId,
      variantId: variantIdFromOrderItemMeta(item.metadata),
      quantity: item.quantity,
      lineTotal: item.unitPrice * item.quantity,
    })),
    promoGroupIds,
    couponDiscountYuan,
    couponInScope,
    orderDiscountYuan,
    inquiryQuoteConfirmed: Boolean(order.inquiryId || order.createdByAdminId),
  });

  const policy = getActivePointsTierPolicy();
  const isUnpaidUnaccepted = order.paidAt == null && (order.status === 'unpaid' || order.status === 'pending');

  if (isUnpaidUnaccepted) {
    const priorRebatePointsUsed = args.priorHoldOverride?.rebatePointsUsed ?? (order.rebatePointsUsed ?? 0);
    const priorCashWalletCentsUsed = args.priorHoldOverride?.cashWalletCentsUsed ?? (order.cashWalletCentsUsed ?? 0);
    const priorWalletSource: DualWalletSource =
      args.priorHoldOverride?.walletSource ?? (order.pointsGroupId ? 'group' : 'personal');

    if (!args.priorHoldOverride?.alreadyReleased) {
      const released = await releaseUnpaidOrderDualWalletHold(tx, order.id, args.actorUserId);
      if (!released.ok) throw new Error('DUAL_WALLET_RECALC_CONFLICT');
      await tx.orderAdjustment.deleteMany({
        where: { orderId: order.id, type: { in: ['rebate_points_redeem', 'cash_wallet_redeem'] } },
      });
    }

    let preview = await previewDualWalletCheckout(tx, {
      userId: order.customerId,
      policy,
      lines: dualLines,
      requestedRebatePoints: priorRebatePointsUsed,
      requestedCashWalletCents: priorCashWalletCentsUsed,
      walletSource: priorWalletSource,
      useGroupWallets: priorWalletSource === 'group',
    });
    if (!preview.ok && priorRebatePointsUsed === 0 && priorCashWalletCentsUsed === 0) {
      preview = await previewDualWalletCheckout(tx, {
        userId: order.customerId,
        policy,
        lines: dualLines,
        requestedRebatePoints: 0,
        requestedCashWalletCents: 0,
        walletSource: 'personal',
        useGroupWallets: false,
      });
    }
    if (!preview.ok) throw new Error('DUAL_WALLET_RECALC_CONFLICT');

    const dualAdjustments = buildDualWalletAdjustments(preview.allocation);
    if (dualAdjustments.length > 0) {
      await tx.orderAdjustment.createMany({
        data: dualAdjustments.map((adj) => ({
          orderId: order.id,
          type: adj.type,
          label: adj.label,
          amount: adj.amount,
          reason: adj.reason ?? null,
        })),
      });
    }
    const nonDualAdjustments = order.adjustments.filter(
      (adj) => adj.type !== 'rebate_points_redeem' && adj.type !== 'cash_wallet_redeem',
    );
    const finalAmounts = calculateOrderAmounts(
      order.orderItems.map((item) => ({ unitPrice: item.unitPrice, quantity: item.quantity })),
      [...nonDualAdjustments, ...dualAdjustments],
    );
    await tx.order.update({
      where: { id: order.id },
      data: {
        subtotal: finalAmounts.subtotal,
        adjustmentTotal: finalAmounts.adjustmentTotal,
        total: finalAmounts.total,
      },
    });
    const lineIdToOrderItemId = new Map(
      order.orderItems.map((oi) => [`L${oi.position}`, oi.id]),
    );
    const committed = await commitOrderDualWalletAllocation(tx, {
      orderId: order.id,
      userId: order.customerId,
      groupId: preview.groupId,
      allocation: preview.allocation,
      lineIdToOrderItemId,
      reason: args.reason ?? '订单金额变更重算积分',
    });
    if (!committed.ok) throw new Error('DUAL_WALLET_RECALC_CONFLICT');

    return {
      handled: true,
      subtotal: finalAmounts.subtotal,
      adjustmentTotal: finalAmounts.adjustmentTotal,
      total: finalAmounts.total,
      rebatePointsUsed: preview.allocation.totals.redeemedRebatePoints,
      cashWalletCentsUsed: preview.allocation.totals.cashWalletCentsUsed,
      rebatePointsEarned: preview.allocation.totals.earnedRebatePoints,
    };
  }

  // Confirmed or paid order: preserve already-booked redemptions if within new floor caps,
  // otherwise block with DUAL_WALLET_REDEEM_CAP_EXCEEDED.
  const evalPreview = await previewDualWalletCheckout(tx, {
    userId: order.customerId,
    policy,
    lines: dualLines,
    requestedRebatePoints: 0,
    requestedCashWalletCents: 0,
    walletSource: 'personal',
    useGroupWallets: false,
  });
  if (!evalPreview.ok) throw new Error('DUAL_WALLET_RECALC_CONFLICT');

  const evaluatedLines = evalPreview.allocation.lines;
  const newMaxOrderCap = evaluatedLines.reduce((sum, line) => sum + line.maxRebateRedeemPoints, 0);
  const newTotalPayableCents = evaluatedLines.reduce((sum, line) => sum + line.linePayableCents, 0);
  if (
    newMaxOrderCap < (order.rebatePointsUsed ?? 0)
    || newTotalPayableCents < (order.rebatePointsUsed ?? 0) + (order.cashWalletCentsUsed ?? 0)
  ) {
    throw new Error('DUAL_WALLET_REDEEM_CAP_EXCEEDED');
  }

  const rebateLogs = await tx.pointsLog.findMany({
    where: {
      userId: order.customerId,
      relatedId: order.id,
      walletType: 'rebate_points',
      type: { in: ['order_rebate_pending', 'order_rebate_settled'] },
    },
    select: { type: true },
  });
  const hasSettled = rebateLogs.some((l) => l.type === 'order_rebate_settled');
  const hasPending = rebateLogs.some((l) => l.type === 'order_rebate_pending');
  if (hasSettled) {
    throw new Error('DUAL_WALLET_RECALC_CONFLICT');
  }

  let newOrderEarned = 0;
  for (let i = 0; i < order.orderItems.length; i += 1) {
    const item = order.orderItems[i];
    const evalLine = evaluatedLines[i];
    if (!evalLine) continue;
    if (
      item.rebatePointsAllocated + item.cashWalletCentsAllocated > evalLine.linePayableCents
      || item.rebatePointsAllocated > evalLine.maxRebateRedeemPoints
    ) {
      throw new Error('DUAL_WALLET_REDEEM_CAP_EXCEEDED');
    }

    const afterRebate = evalLine.linePayableCents - item.rebatePointsAllocated;
    const externalCashPaidCents = Math.max(0, afterRebate - item.cashWalletCentsAllocated);
    const rebateBasisCents = policy.cashWalletEarnsRebate ? afterRebate : externalCashPaidCents;
    const earnedRebatePoints = calculateEstimatedRebatePoints(rebateBasisCents, evalLine.rebateRate);
    newOrderEarned += earnedRebatePoints;

    const prevSnap = parseStoredLinePointsSnapshot(item.pointsSnapshot);
    const nextSnap: StoredLinePointsSnapshot = {
      policyVersion: policy.version,
      rebateRate: evalLine.rebateRate,
      redemptionCapRate: evalLine.redemptionCapRate,
      resolvedUnitCostCents: evalLine.resolvedUnitCostCents,
      promoGroupId: evalLine.promoGroupId,
      externalCashPaidCents,
      rebateBasisCents,
      orderPersonalRebatePointsUsed: prevSnap?.orderPersonalRebatePointsUsed ?? (order.pointsGroupId ? 0 : order.rebatePointsUsed ?? 0),
      orderGroupRebatePointsUsed: prevSnap?.orderGroupRebatePointsUsed ?? (order.pointsGroupId ? order.rebatePointsUsed ?? 0 : 0),
      orderPersonalCashWalletCentsUsed: prevSnap?.orderPersonalCashWalletCentsUsed ?? (order.pointsGroupId ? 0 : order.cashWalletCentsUsed ?? 0),
      orderGroupCashWalletCentsUsed: prevSnap?.orderGroupCashWalletCentsUsed ?? (order.pointsGroupId ? order.cashWalletCentsUsed ?? 0 : 0),
    };

    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        marginTier: evalLine.tier,
        realTimeMarginBps: evalLine.realTimeMarginBps,
        lineCashPaidCents: externalCashPaidCents,
        rebatePointsEarned: earnedRebatePoints,
        pointsSnapshot: JSON.stringify(nextSnap),
      },
    });
  }

  const oldOrderEarned = order.rebatePointsEarned ?? 0;
  await tx.order.update({
    where: { id: order.id },
    data: {
      rebatePointsPolicyVersion: policy.version,
      rebatePointsEarned: newOrderEarned,
    },
  });

  if (hasPending && newOrderEarned !== oldOrderEarned) {
    const delta = newOrderEarned - oldOrderEarned;
    if (delta < 0) {
      const dec = -delta;
      const upd = await tx.user.updateMany({
        where: { id: order.customerId, pendingRebatePoints: { gte: dec } },
        data: { pendingRebatePoints: { decrement: dec } },
      });
      if (upd.count !== 1) throw new Error('DUAL_WALLET_RECALC_CONFLICT');
    } else {
      await tx.user.update({
        where: { id: order.customerId },
        data: { pendingRebatePoints: { increment: delta } },
      });
    }
    await tx.pointsLog.create({
      data: {
        userId: order.customerId,
        delta,
        type: 'order_rebate_recalc',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: order.id,
        reason: args.reason ?? '订单改价重算待解冻绿色积分',
      },
    });
  }

  return {
    handled: true,
    subtotal: order.subtotal,
    adjustmentTotal: order.adjustmentTotal,
    total: order.total,
    rebatePointsUsed: order.rebatePointsUsed ?? 0,
    cashWalletCentsUsed: order.cashWalletCentsUsed ?? 0,
    rebatePointsEarned: newOrderEarned,
  };
}

/**
 * Reverses allocated rebate points, cash wallet payments, and earned rebate points for a
 * returned OrderItem quantity, using optimistic concurrency on `OrderItem.returnedQuantity`.
 */
export async function reverseOrderLineDualWalletOnReturn(
  tx: Tx,
  args: {
    orderId: string;
    orderItemId: string;
    returnQuantity: number;
    actorUserId?: string | null;
    reason?: string;
  },
): Promise<
  | {
      ok: true;
      reversal: LinePartialReturnReversalResult;
      refundPersonalRebatePoints: number;
      refundGroupRebatePoints: number;
      refundPersonalCashWalletCents: number;
      refundGroupCashWalletCents: number;
    }
  | { ok: false; error: string }
> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: {
      id: true,
      customerId: true,
      pointsGroupId: true,
      rebatePointsUsed: true,
      cashWalletCentsUsed: true,
      rebatePointsRefunded: true,
      cashWalletCentsRefunded: true,
    },
  });
  if (!order) return { ok: false, error: '订单不存在' };
  if (!order.customerId) return { ok: false, error: '订单缺少客户' };

  const item = await tx.orderItem.findUnique({
    where: { id: args.orderItemId },
    select: {
      id: true,
      orderId: true,
      quantity: true,
      returnedQuantity: true,
      unitPrice: true,
      rebatePointsAllocated: true,
      cashWalletCentsAllocated: true,
      lineCashPaidCents: true,
      rebatePointsEarned: true,
      rebatePointsRefunded: true,
      cashWalletCentsRefunded: true,
      rebatePointsClawedBack: true,
      pointsSnapshot: true,
    },
  });
  if (!item || item.orderId !== order.id) return { ok: false, error: '订单行不存在' };
  if (!Number.isSafeInteger(args.returnQuantity) || args.returnQuantity < 1 || item.returnedQuantity + args.returnQuantity > item.quantity) {
    return { ok: false, error: '退货数量无效或超过可退数量' };
  }

  const user = await tx.user.findUnique({
    where: { id: order.customerId },
    select: { pendingRebatePoints: true, rebatePoints: true },
  });
  if (!user) return { ok: false, error: '用户不存在' };

  const pendingCreditedLog =
    item.rebatePointsEarned > 0
      ? await tx.pointsLog.findFirst({
          where: {
            userId: order.customerId,
            relatedId: order.id,
            walletType: 'rebate_points',
            type: 'order_rebate_pending',
          },
          select: { id: true },
        })
      : null;

  const linePayableCents = item.rebatePointsAllocated + item.cashWalletCentsAllocated + item.lineCashPaidCents;
  const alreadyRefundedExtCash = Math.max(
    0,
    Math.floor((item.lineCashPaidCents * item.returnedQuantity) / item.quantity),
  );

  const reversal = calculateLinePartialReturnReversal({
    lineQuantity: item.quantity,
    previouslyReturnedQty: item.returnedQuantity,
    returnQty: args.returnQuantity,
    linePayableCents,
    rebatePointsAllocated: item.rebatePointsAllocated,
    cashWalletCentsAllocated: item.cashWalletCentsAllocated,
    lineCashPaidCents: item.lineCashPaidCents,
    // Unpaid/uncredited orders have never granted pending/spendable rebate points; never claw back unearned points.
    rebatePointsEarned: pendingCreditedLog ? item.rebatePointsEarned : 0,
    alreadyRefundedRebatePoints: item.rebatePointsRefunded,
    alreadyRefundedCashWalletCents: item.cashWalletCentsRefunded,
    alreadyRefundedExternalCashCents: alreadyRefundedExtCash,
    alreadyClawedBackRebatePoints: item.rebatePointsClawedBack,
    availablePendingRebatePoints: user.pendingRebatePoints,
    availableSpendableRebatePoints: user.rebatePoints,
  });

  const claimed = await tx.orderItem.updateMany({
    where: { id: item.id, returnedQuantity: item.returnedQuantity },
    data: {
      returnedQuantity: reversal.nextReturnedQty,
      rebatePointsRefunded: { increment: reversal.refundRedeemedRebatePoints },
      cashWalletCentsRefunded: { increment: reversal.refundCashWalletCents },
      rebatePointsClawedBack: { increment: reversal.clawbackEarnedRebatePoints },
    },
  });
  if (claimed.count !== 1) return { ok: false, error: '退货状态已变化，请刷新后重试' };

  const snap = parseSnapshot(item.pointsSnapshot);
  const origPersonalRebate = snap?.orderPersonalRebatePointsUsed ?? order.rebatePointsUsed;
  const origGroupRebate = snap?.orderGroupRebatePointsUsed ?? 0;
  const prevRebateTarget = allocatePointsRefund(origPersonalRebate, origGroupRebate, order.rebatePointsRefunded);
  const nextRebateTarget = allocatePointsRefund(
    origPersonalRebate,
    origGroupRebate,
    order.rebatePointsRefunded + reversal.refundRedeemedRebatePoints,
  );
  const rebateSplit = {
    personal: nextRebateTarget.personal - prevRebateTarget.personal,
    group: nextRebateTarget.group - prevRebateTarget.group,
  };

  const origPersonalCash = snap?.orderPersonalCashWalletCentsUsed ?? order.cashWalletCentsUsed;
  const origGroupCash = snap?.orderGroupCashWalletCentsUsed ?? 0;
  const prevCashTarget = allocatePointsRefund(origPersonalCash, origGroupCash, order.cashWalletCentsRefunded);
  const nextCashTarget = allocatePointsRefund(
    origPersonalCash,
    origGroupCash,
    order.cashWalletCentsRefunded + reversal.refundCashWalletCents,
  );
  const cashSplit = {
    personal: nextCashTarget.personal - prevCashTarget.personal,
    group: nextCashTarget.group - prevCashTarget.group,
  };

  if ((rebateSplit.group > 0 || cashSplit.group > 0) && !order.pointsGroupId) {
    throw new Error('ORDER_MISSING_GROUP_FOR_RETURN');
  }

  // Claw back earned rebate points first (pending -> spendable) before returning redeemed points.
  if (reversal.clawbackFromPendingPoints > 0 || reversal.clawbackFromSpendablePoints > 0) {
    const clawUpd = await tx.user.updateMany({
      where: {
        id: order.customerId,
        pendingRebatePoints: { gte: reversal.clawbackFromPendingPoints },
        rebatePoints: { gte: reversal.clawbackFromSpendablePoints },
      },
      data: {
        pendingRebatePoints: { decrement: reversal.clawbackFromPendingPoints },
        rebatePoints: { decrement: reversal.clawbackFromSpendablePoints },
      },
    });
    if (clawUpd.count !== 1) throw new Error('REBATE_CLAWBACK_CONCURRENCY_CONFLICT');
    await tx.pointsLog.create({
      data: {
        userId: order.customerId,
        delta: -(reversal.clawbackFromPendingPoints + reversal.clawbackFromSpendablePoints),
        type: 'order_rebate_clawback',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: order.id,
        reason: args.reason ?? `订单行退货扣回绿色积分(${item.id})`,
      },
    });
  }

  if (rebateSplit.personal > 0) {
    await tx.user.update({
      where: { id: order.customerId },
      data: { rebatePoints: { increment: rebateSplit.personal } },
    });
    await tx.pointsLog.create({
      data: {
        userId: order.customerId,
        delta: rebateSplit.personal,
        type: 'order_redeem_refund',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: order.id,
        reason: args.reason ?? `订单行退货退回绿色积分(${item.id})`,
      },
    });
  }
  if (rebateSplit.group > 0 && order.pointsGroupId) {
    await tx.researchGroup.update({
      where: { id: order.pointsGroupId },
      data: { rebatePoints: { increment: rebateSplit.group } },
    });
    await tx.groupPointsLog.create({
      data: {
        groupId: order.pointsGroupId,
        delta: rebateSplit.group,
        type: 'order_redeem_refund',
        walletType: 'rebate_points',
        expiresAt: null,
        relatedId: order.id,
        actorUserId: args.actorUserId ?? order.customerId,
        reason: args.reason ?? `订单行退货退回课题组绿色积分(${item.id})`,
      },
    });
  }

  if (cashSplit.personal > 0) {
    await tx.user.update({
      where: { id: order.customerId },
      data: { cashWalletCents: { increment: cashSplit.personal } },
    });
    await tx.pointsLog.create({
      data: {
        userId: order.customerId,
        delta: cashSplit.personal,
        type: 'order_cash_wallet_refund',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: order.id,
        reason: args.reason ?? `订单行退货退回蓝色积分(${item.id})`,
      },
    });
  }
  if (cashSplit.group > 0 && order.pointsGroupId) {
    await tx.researchGroup.update({
      where: { id: order.pointsGroupId },
      data: { cashWalletCents: { increment: cashSplit.group } },
    });
    await tx.groupPointsLog.create({
      data: {
        groupId: order.pointsGroupId,
        delta: cashSplit.group,
        type: 'order_cash_wallet_refund',
        walletType: 'cash_wallet',
        expiresAt: null,
        relatedId: order.id,
        actorUserId: args.actorUserId ?? order.customerId,
        reason: args.reason ?? `订单行退货退回课题组蓝色积分(${item.id})`,
      },
    });
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      rebatePointsRefunded: { increment: reversal.refundRedeemedRebatePoints },
      cashWalletCentsRefunded: { increment: reversal.refundCashWalletCents },
      rebatePointsClawedBack: { increment: reversal.clawbackEarnedRebatePoints },
    },
  });

  return {
    ok: true,
    reversal,
    refundPersonalRebatePoints: rebateSplit.personal,
    refundGroupRebatePoints: rebateSplit.group,
    refundPersonalCashWalletCents: cashSplit.personal,
    refundGroupCashWalletCents: cashSplit.group,
  };
}

/**
 * Default year-end expiration timestamp in Asia/Shanghai (23:59:59 CST = 15:59:59 UTC on Dec 31 of next year).
 */
export function defaultRebateExpiryAt(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear() + 1, 11, 31, 15, 59, 59));
}

/**
 * Reverses all remaining unreturned dual-wallet order items on order cancellation/close.
 * Returns `{ ok: true, handled: false }` untouched when the order uses legacy points.
 */
export async function reverseAllOrderDualWalletLinesOnCancel(
  tx: Tx,
  args: {
    orderId: string;
    actorUserId?: string | null;
    reason?: string;
  },
): Promise<
  | { ok: true; handled: false }
  | {
      ok: true;
      handled: true;
      linesReversed: number;
      refundPersonalRebatePoints: number;
      refundGroupRebatePoints: number;
      refundPersonalCashWalletCents: number;
      refundGroupCashWalletCents: number;
      clawbackEarnedRebatePoints: number;
      netExternalCashRefundCents: number;
      clawbackShortfallCashOffsetCents: number;
    }
  | { ok: false; error: string }
> {
  const order = await tx.order.findUnique({
    where: { id: args.orderId },
    select: {
      id: true,
      rebatePointsPolicyVersion: true,
      orderItems: {
        orderBy: { position: 'asc' },
        select: { id: true, quantity: true, returnedQuantity: true },
      },
    },
  });
  if (!order || !order.rebatePointsPolicyVersion) {
    return { ok: true, handled: false };
  }

  let linesReversed = 0;
  let refundPersonalRebatePoints = 0;
  let refundGroupRebatePoints = 0;
  let refundPersonalCashWalletCents = 0;
  let refundGroupCashWalletCents = 0;
  let clawbackEarnedRebatePoints = 0;
  let netExternalCashRefundCents = 0;
  let clawbackShortfallCashOffsetCents = 0;

  for (const item of order.orderItems) {
    const remaining = item.quantity - item.returnedQuantity;
    if (remaining <= 0) continue;

    const rev = await reverseOrderLineDualWalletOnReturn(tx, {
      orderId: order.id,
      orderItemId: item.id,
      returnQuantity: remaining,
      actorUserId: args.actorUserId,
      reason: args.reason,
    });
    if (!rev.ok) {
      return { ok: false, error: rev.error };
    }
    linesReversed += 1;
    refundPersonalRebatePoints += rev.refundPersonalRebatePoints;
    refundGroupRebatePoints += rev.refundGroupRebatePoints;
    refundPersonalCashWalletCents += rev.refundPersonalCashWalletCents;
    refundGroupCashWalletCents += rev.refundGroupCashWalletCents;
    clawbackEarnedRebatePoints += rev.reversal.clawbackEarnedRebatePoints;
    netExternalCashRefundCents += rev.reversal.netExternalCashRefundCents;
    clawbackShortfallCashOffsetCents += rev.reversal.clawbackShortfallCashOffsetCents;
  }

  return {
    ok: true,
    handled: true,
    linesReversed,
    refundPersonalRebatePoints,
    refundGroupRebatePoints,
    refundPersonalCashWalletCents,
    refundGroupCashWalletCents,
    clawbackEarnedRebatePoints,
    netExternalCashRefundCents,
    clawbackShortfallCashOffsetCents,
  };
}

/**
 * Releases held dual-wallet deductions on an unpaid order before re-quoting in prepay settlement,
 * resetting Order and OrderItem snapshots so `commitOrderDualWalletAllocation` can lock again.
 */
export async function releaseUnpaidOrderDualWalletHold(
  tx: Tx,
  orderId: string,
  actorUserId?: string | null,
): Promise<{ ok: true; handled: boolean } | { ok: false; error: string }> {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    select: { id: true, paidAt: true, rebatePointsPolicyVersion: true },
  });
  if (!order || !order.rebatePointsPolicyVersion) {
    return { ok: true, handled: false };
  }
  if (order.paidAt != null) {
    return { ok: false, error: '已支付订单不能释放未付款双钱包占用' };
  }

  const rev = await reverseAllOrderDualWalletLinesOnCancel(tx, {
    orderId: order.id,
    actorUserId,
    reason: '未付款订单调整双钱包释放原占用',
  });
  if (!rev.ok) {
    return { ok: false, error: rev.error };
  }

  await tx.order.update({
    where: { id: order.id },
    data: {
      rebatePointsPolicyVersion: null,
      rebatePointsUsed: 0,
      cashWalletCentsUsed: 0,
      rebatePointsEarned: 0,
      rebatePointsRefunded: 0,
      cashWalletCentsRefunded: 0,
      rebatePointsClawedBack: 0,
      pointsGroupId: null,
    },
  });

  await tx.orderItem.updateMany({
    where: { orderId: order.id },
    data: {
      returnedQuantity: 0,
      marginTier: null,
      realTimeMarginBps: null,
      rebatePointsAllocated: 0,
      cashWalletCentsAllocated: 0,
      lineCashPaidCents: 0,
      rebatePointsEarned: 0,
      rebatePointsRefunded: 0,
      cashWalletCentsRefunded: 0,
      rebatePointsClawedBack: 0,
      pointsSnapshot: null,
    },
  });

  return { ok: true, handled: true };
}
