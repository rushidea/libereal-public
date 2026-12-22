import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { markSearchIndexStale } from '@/lib/product-search-index';

const key = 'search:index-version';

export async function getSearchIndexVersion(): Promise<string> {
  const entry = await prisma.transientEntry.findUnique({ where: { key }, select: { value: true } });
  return entry?.value ?? 'initial';
}

export async function advanceSearchIndexVersion(client: Prisma.TransactionClient = prisma): Promise<void> {
  const data = { value: randomUUID(), expiresAt: new Date('2999-12-31T00:00:00.000Z') };
  await client.transientEntry.upsert({ where: { key }, create: { key, ...data }, update: data });
  markSearchIndexStale();
}
