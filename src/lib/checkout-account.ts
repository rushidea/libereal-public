import type { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';

export class DeactivatedCustomerError extends Error {
  response() {
    return NextResponse.json({ code: 'ACCOUNT_DEACTIVATED', error: '账户已停用，不能提交交易。' }, { status: 403 });
  }
}

// Recheck in the transaction, after pricing, before reserving stock/credit or creating records.
// Historical orders may only have an email, and a guest may have no matching account.
export async function assertCustomerNotDeactivated(tx: Prisma.TransactionClient, id: string | null, email?: string) {
  const customer = await tx.user.findUnique({
    where: id ? { id } : { email }, select: { deactivatedAt: true },
  });
  if (customer?.deactivatedAt != null || (id && !customer)) throw new DeactivatedCustomerError();
}
