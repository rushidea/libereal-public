import { Prisma } from '@prisma/client';

/** Promotion repository writes are epoch milliseconds. Older Prisma writes are ISO text. */
export function promotionTimestamp(column: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`CASE WHEN typeof(${column}) IN ('integer', 'real') THEN ${column}
    ELSE CAST(strftime('%s', ${column}) AS INTEGER) * 1000 + CAST(substr(strftime('%f', ${column}), 4, 3) AS INTEGER)
    END`;
}
