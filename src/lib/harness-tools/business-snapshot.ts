import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

/** An existing preview can participate in the same SQLite snapshot as its owning Brain chain. */
export function businessSnapshot<T>(db: Prisma.TransactionClient | undefined, read: (tx: Prisma.TransactionClient) => Promise<T>) {
  return db ? read(db) : prisma.$transaction(read);
}
