import type { Prisma } from '@prisma/client';
import { checkoutCustomer } from '@/lib/checkout-account';
import { creditLimitForAccount } from '@/lib/customer-credit';
import { resolveUserBluePointsCredit, type PendingCashWalletDeduction } from '@/lib/blue-points-credit';
import { TIERS } from '@/lib/discount';
import { isPostDeliveryPaymentMethod } from '@/data/payment-methods';
import { assertVariantCheckoutStock, variantIdFromOrderLine } from '@/lib/inventory';
import { assertCatalogLinesAvailable } from '@/lib/product-visibility';
import { inquiryItemStoredBrand } from '@/lib/commerce-records';

type GuardDb = Prisma.TransactionClient;

function quoteMetadata(metadata: string | null | undefined): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(metadata ?? 'null');
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Some older rows have invalid metadata. Preserve the resolved identity on the new order.
  }
  return {};
}

type QuoteLine = {
  productId: string | null; catalogNumber?: string | null; brand?: string | null;
  name?: string; spec?: string | null; quantity: number; variantId?: string | null; metadata?: string | null;
};

export async function resolveQuoteLines(
  db: GuardDb, lines: QuoteLine[], { persistSpec = false, canViewLoginOnly = false } = {},
) {
  const catalogLines = lines.map((line) => {
    const { spec } = quoteMetadata(line.metadata);
    return {
      productId: line.productId?.trim() || null, catalogNumber: line.catalogNumber?.trim(),
      brand: line.brand?.trim() || inquiryItemStoredBrand(line.metadata),
      name: line.name ?? line.productId ?? '所选商品', variantId: variantIdFromOrderLine(line),
      spec: line.spec || (typeof spec === 'string' ? spec.trim() || null : null),
    };
  });
  const resolved = await assertCatalogLinesAvailable(db, catalogLines, { allowUnknownProducts: true, resolveLegacyVariants: true, canViewLoginOnly });
  return resolved.map(({ spec, ...identity }, index) => {
    const metadata = lines[index].metadata;
    const savedSpec = persistSpec ? spec || catalogLines[index].spec : null;
    if (!identity.variantId && !savedSpec) return { ...identity, metadata };
    const canonical = quoteMetadata(metadata);
    if (identity.variantId) canonical.variantId = identity.variantId;
    if (savedSpec) canonical.spec = savedSpec;
    return { ...identity, metadata: JSON.stringify(canonical) };
  });
}

export async function assertQuoteAcceptanceStock(db: GuardDb, lines: QuoteLine[], { canViewLoginOnly = false } = {}) {
  const resolved = await resolveQuoteLines(db, lines, { canViewLoginOnly });
  await assertVariantCheckoutStock(db, resolved.flatMap((identity, index) =>
    identity.inventoryExempt ? [] : [{ ...identity, quantity: lines[index].quantity }],
  ));
  return resolved;
}

export async function assertQuoteAcceptanceCredit(
  db: GuardDb,
  input: {
    userId: string | null;
    email: string;
    paymentMethod: string | null;
    total: number;
    pendingCashWalletDeduction?: PendingCashWalletDeduction;
  },
) {
  if (!isPostDeliveryPaymentMethod(input.paymentMethod)) return;
  const user = await checkoutCustomer(db, input.userId, input.email);
  if (!user) return;
  const now = new Date();
  const [account, bluePoints] = await Promise.all([
    db.creditAccount.findUnique({ where: { userId: user.id } }),
    resolveUserBluePointsCredit(db, user.id, {
      now,
      pendingDeduction: input.pendingCashWalletDeduction,
    }),
  ]);
  if (account && !['active', 'credit_limited'].includes(account.status)) throw new Error('CREDIT_ACCOUNT_SUSPENDED');
  const tierLimit = TIERS.find((tier) => tier.name === user.tier)?.creditLimit ?? TIERS[TIERS.length - 1].creditLimit;
  const limit = account
    ? creditLimitForAccount({
        ...account,
        bluePointsTemporaryLimit: bluePoints.bluePointsTemporaryLimit,
      }, now)
    : creditLimitForAccount({
        baseLimit: tierLimit,
        overrideLimit: null,
        temporaryLimit: 0,
        temporaryUntil: null,
        status: 'active',
        bluePointsTemporaryLimit: bluePoints.bluePointsTemporaryLimit,
      }, now);
  const used = account?.usedAmount ?? 0;
  if (used + input.total > limit) throw new Error('CREDIT_LIMIT_EXCEEDED');
}

export type QuoteAcceptanceDualWalletAudit = {
  policyVersion?: string | null;
  earnedRebatePoints: number;
  redeemedRebatePoints: number;
  cashWalletCentsUsed: number;
};

/** 报价转订单积分审计：仅记录当前双钱包积分结果，不再按旧版千分比预估回款积分。 */
export function quoteAcceptancePointsAudit(
  total: number,
  dualWallet?: QuoteAcceptanceDualWalletAudit | null,
) {
  if (dualWallet) {
    return {
      pointsBasisAmount: total,
      pointsMode: 'dual_wallet' as const,
      policyVersion: dualWallet.policyVersion ?? null,
      earnablePoints: dualWallet.earnedRebatePoints,
      earnedRebatePoints: dualWallet.earnedRebatePoints,
      pointsRedeemed: dualWallet.redeemedRebatePoints,
      redeemedRebatePoints: dualWallet.redeemedRebatePoints,
      cashWalletCentsUsed: dualWallet.cashWalletCentsUsed,
    };
  }

  return {
    pointsBasisAmount: total,
    pointsMode: 'legacy_none' as const,
    policyVersion: null,
    earnablePoints: 0,
    earnedRebatePoints: 0,
    pointsRedeemed: 0,
    redeemedRebatePoints: 0,
    cashWalletCentsUsed: 0,
  };
}
