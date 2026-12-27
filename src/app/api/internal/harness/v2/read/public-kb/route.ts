import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { brainV2Privacy } from '@/lib/harness-tools/brain-v2-redaction';
import { brainV2Query, brainV2Route } from '@/lib/harness-tools/brain-v2-route';
import { brainV2PublicKbFaqVersion, listPublicKbCustomFaqs } from '@/lib/harness-tools/brain-v2-wave3-helpers';
import { queryPublicCustomerKbWithCustom } from '@/lib/harness-tools/knocket-public-kb';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

const querySchema = z.strictObject({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(60).optional(),
  limit: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(20)).optional(),
  includeUnpublished: z.enum(['0', '1']).default('1'),
});

export function GET(request: NextRequest) {
  return brainV2Route(
    request,
    'harness.brain.v2.read',
    'read-public-kb',
    async () => {
      const q = brainV2Query(request, querySchema);
      const [queryResult, faqEntries] = await Promise.all([
        queryPublicCustomerKbWithCustom({
          ...(q.q ? { q: q.q } : {}),
          ...(q.category ? { category: q.category } : {}),
          limit: q.limit ?? 8,
        }, prisma),
        listPublicKbCustomFaqs(prisma, { includeUnpublished: q.includeUnpublished === '1' }),
      ]);
      return {
        ...brainV2Privacy('public'),
        queryResult,
        faqEntries: faqEntries.map(entry => ({
          id: entry.id,
          category: entry.category,
          question: entry.question,
          answer: entry.answer,
          published: entry.published,
          sortOrder: entry.sortOrder,
          updatedAt: entry.updatedAt,
          expectedVersion: brainV2PublicKbFaqVersion(entry),
        })),
      };
    },
  );
}
