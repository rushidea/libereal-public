import { createHmac } from 'node:crypto';
import { Prisma } from '@prisma/client';

// Inquiry has no updatedAt. Keep the exact head on the website; callers get a keyed digest only.
const head = Prisma.sql`json_array(id,checkoutAttemptId,checkout_request_fingerprint,has_unresolved_pricing,
  userId,organization_id,owner_scope,name,email,phone,institution,department,address,notes,subtotal,paymentMethod,
  leadTime,identity,advisorName,advisorPhone,status,operationLogs,ip,userAgent,createdAt,archivedAt)`;
function digest() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) throw new Error('Brain inquiry fingerprint unavailable');
  return createHmac('sha256', secret).update('libereal.brain.inquiry-head.v1\0');
}

export async function inquiryHeadVersion(db: Prisma.TransactionClient, id: string) {
  const [row] = await db.$queryRaw<{ value: string }[]>`SELECT ${head} AS value FROM Inquiry WHERE id = ${id}`;
  return digest().update(row.value).digest('hex');
}

export async function inquiryHeadCheckpoints(db: Prisma.TransactionClient, boundaries: string[]) {
  const cuts = [...new Set(boundaries)].map(rid => ({ rid, limit: BigInt(rid), hash: digest() }));
  const result = new Map<string, string>();
  if (!cuts.length) return result;
  const maximum = cuts.reduce((largest, cut) => cut.limit > largest ? cut.limit : largest, BigInt(0));
  let after = '0';
  const batchSize = 128;
  while (BigInt(after) < maximum) {
    const rows = await db.$queryRaw<{ rid: string; value: string }[]>`SELECT CAST(rowid AS TEXT) AS rid, ${head} AS value
      FROM Inquiry WHERE rowid > CAST(${after} AS INTEGER) AND rowid <= CAST(${maximum.toString()} AS INTEGER)
      ORDER BY rowid LIMIT ${batchSize}`;
    for (const row of rows) {
      const number = BigInt(row.rid);
      // The JSON-encoded row contains no literal line breaks. The rowid also detects row replacement.
      for (const cut of cuts) if (number <= cut.limit) cut.hash.update(row.rid).update(':').update(row.value).update('\n');
    }
    if (rows.length < batchSize) break;
    after = rows[rows.length - 1].rid;
  }
  for (const cut of cuts) result.set(cut.rid, cut.hash.digest('base64url'));
  return result;
}
