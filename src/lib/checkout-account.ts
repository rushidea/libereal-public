import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { normalizeEmail } from '@/lib/auth-helpers';

export class DeactivatedCustomerError extends Error {
  response() {
    return NextResponse.json({ code: 'ACCOUNT_DEACTIVATED', error: '账户已停用，不能提交交易。' }, { status: 403 });
  }
}

export class AmbiguousCheckoutCustomerError extends Error {
  response() {
    return NextResponse.json({ code: 'AMBIGUOUS_CUSTOMER_ACCOUNT', error: '存在多个同邮箱客户账号，请指定明确客户后重试。' }, { status: 409 });
  }
}

type CheckoutCustomer = { id: string; email: string; tier: string; deactivatedAt: Date | null };

// A stored ID is authoritative. For historical email-only records, a blocked
// match wins; multiple active matches require an explicit customer ID.
export async function checkoutCustomer(tx: Prisma.TransactionClient, id: string | null, email?: string) {
  if (id) return tx.user.findUnique({
    where: { id }, select: { id: true, email: true, tier: true, deactivatedAt: true },
  });
  if (!email) return null;
  const rows = await tx.$queryRaw<CheckoutCustomer[]>`
    SELECT id, email, tier, deactivatedAt FROM "User"
    WHERE lower(email) = ${normalizeEmail(email)}
  `;
  const deactivated = rows.find((row) => row.deactivatedAt != null);
  if (deactivated) return deactivated;
  if (rows.length > 1) throw new AmbiguousCheckoutCustomerError();
  return rows[0] ?? null;
}

// Recheck in the transaction, after pricing, before reserving stock/credit or creating records.
export async function assertCustomerNotDeactivated(tx: Prisma.TransactionClient, id: string | null, email?: string) {
  const customer = await checkoutCustomer(tx, id, email);
  if (customer?.deactivatedAt != null || (id && !customer)) throw new DeactivatedCustomerError();
  return customer;
}
