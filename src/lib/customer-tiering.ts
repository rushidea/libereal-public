import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { DEFAULT_TIER, getTierByRollingSpend, TIERS } from '@/lib/discount';
import { writeAuditLog } from '@/lib/audit';

type Tx = Prisma.TransactionClient;
const RETENTION_MONTHS = 12;
const monthNumber = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();
const monthStart = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));

// UTC throughout. Clamp Feb 29 to the last day of February two years earlier.
export function tierWindowStart(now: Date) {
  const start = new Date(now);
  start.setUTCFullYear(now.getUTCFullYear() - 2);
  if (start.getUTCMonth() !== now.getUTCMonth()) start.setUTCDate(0);
  return start;
}

// Inclusive count: January is 1 (11 left), November 11 (1 left), December 12 (downgrade).
export function retentionProgress(since: Date | null, now: Date) {
  const elapsed = since ? Math.max(0, monthNumber(now) - monthNumber(since) + 1) : 0;
  return { retentionMonthsElapsed: elapsed, retentionMonthsRemaining: Math.max(0, RETENTION_MONTHS - elapsed) };
}

export async function spend24mByUser(tx: Tx, ids: string[], now: Date) {
  const spend = new Map(ids.map(id => [id, 0]));
  if (!ids.length) return spend;
  const from = tierWindowStart(now);
  // The SQLite adapter writes ISO text. Earlier Prisma records may store epoch milliseconds.
  const rows = await tx.$queryRaw<{ customerId: string; spend: number }[]>(Prisma.sql`
    SELECT customerId, ROUND(SUM(total), 2) AS spend FROM "Order"
    WHERE customerId IN (${Prisma.join(ids)}) AND status = 'completed'
      AND CASE typeof(paidAt)
        WHEN 'text' THEN strftime('%Y-%m-%dT%H:%M:%fZ', paidAt) BETWEEN ${from.toISOString()} AND ${now.toISOString()}
        ELSE paidAt BETWEEN ${from.getTime()} AND ${now.getTime()}
      END
    GROUP BY customerId
  `);
  for (const row of rows) spend.set(row.customerId, Number(row.spend));
  return spend;
}

type ReviewOptions = { force?: boolean; settlement?: boolean; actorId?: string | null };

export async function recalculateUserTier(tx: Tx, userId: string, now = new Date(), options: ReviewOptions = {}) {
  const previous = await tx.user.findUniqueOrThrow({
    where: { id: userId }, select: { tier: true, tierBelowSince: true, tierEvaluatedAt: true },
  });
  const { tier: previousTier, tierEvaluatedAt, tierBelowSince } = previous;
  // Recheck inside the same write transaction, including when another cron already selected this id.
  if (!options.force && !options.settlement && tierEvaluatedAt && monthNumber(tierEvaluatedAt) >= monthNumber(now)) {
    return { action: 'skipped' as const, previousTier, newTier: previousTier, tierEvaluatedAt, tierBelowSince,
      ...retentionProgress(tierBelowSince, tierEvaluatedAt) };
  }

  const spend24m = (await spend24mByUser(tx, [userId], now)).get(userId) ?? 0;
  const tiers = [...TIERS].sort((a, b) => a.min - b.min);
  const qualified = getTierByRollingSpend(spend24m, tiers);
  const current = tiers.find(t => t.name === previousTier) ?? DEFAULT_TIER;
  const rank = (name: string) => tiers.findIndex(t => t.name === name);
  const difference = rank(qualified.name) - rank(current.name);
  let action = 'maintain';
  let newTier = previousTier;
  let since: Date | null = null;
  let reason: string | null = null;
  if (difference > 0) {
    action = 'upgrade';
    newTier = qualified.name;
    reason = 'monthly_upgrade';
  } else if (difference < 0) {
    // Settlement is not a monthly failure. A missed month also cannot prove a consecutive failure.
    if (options.settlement) {
      since = tierBelowSince;
    } else {
      const gap = tierEvaluatedAt && monthNumber(now) - monthNumber(tierEvaluatedAt) > 1;
      since = !tierBelowSince || gap ? monthStart(now) : tierBelowSince;
      action = 'retained';
      if (retentionProgress(since, now).retentionMonthsElapsed >= RETENTION_MONTHS) {
        action = 'downgrade';
        newTier = qualified.name;
        reason = 'monthly_downgrade_after_12m_retention';
        since = null;
      } else if (since !== tierBelowSince) {
        reason = 'monthly_retention_started';
      }
    }
  } else if (tierBelowSince) {
    reason = 'monthly_retention_cleared';
  }
  const result = {
    spend24m, qualifiedTier: qualified.name, previousTier, newTier, action,
    tierEvaluatedAt: options.settlement && !reason ? tierEvaluatedAt : now,
    tierBelowSince: since, ...retentionProgress(since, now),
  };
  if (options.settlement && !reason) return result;

  await tx.user.update({ where: { id: userId }, data: { tier: newTier, tierBelowSince: since, tierEvaluatedAt: now } });
  const baseLimit = (newTier === previousTier ? current : qualified).creditLimit;
  await tx.creditAccount.upsert({
    where: { userId }, create: { userId, baseLimit }, update: { baseLimit },
  });
  if (reason) {
    await tx.userTierHistory.create({ data: {
      userId, fromTier: previousTier, toTier: newTier, rollingSpend: spend24m,
      calculationFrom: tierWindowStart(now), calculationTo: now, reason, actorId: options.actorId,
    } });
  }
  if (reason || options.force) {
    await writeAuditLog({
      actorId: options.actorId, action: 'customer.tier_recalculated', resource: 'customers',
      targetType: 'User', targetId: userId, before: previous, after: result, reason: reason ?? 'manual_recalculation',
    }, tx);
  }
  return result;
}

export async function runDailyTierReview(now = new Date()) {
  const users = await prisma.user.findMany({
    where: { role: 'customer', OR: [{ tierEvaluatedAt: null }, { tierEvaluatedAt: { lt: monthStart(now) } }] },
    select: { id: true },
  });
  let count = 0;
  for (const { id } of users) {
    const result = await prisma.$transaction(tx => recalculateUserTier(tx, id, now));
    if (result.action !== 'skipped') count++;
  }
  return count;
}
