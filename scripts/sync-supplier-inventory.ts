// DATABASE_PATH=... node --import tsx scripts/sync-supplier-inventory.ts --file stock.csv --source feed --dry-run
// JSON array or first worksheet/CSV headers: brand,catalogNumber,supplierStatus,supplierQuantity,supplierLeadTime
import { readFile, stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { maxUploadBytes, parseSupplierFile } from '../src/lib/inventory/supplier-file';
import { syncSupplierInventory } from '../src/lib/inventory/supplier-stock';
import { prisma } from '../src/lib/prisma';

async function main() {
  const { values } = parseArgs({ options: { file: { type: 'string' }, source: { type: 'string' }, 'dry-run': { type: 'boolean' } } });
  if (!values.file || !values.source || !process.env.DATABASE_PATH?.trim()) {
    throw new Error('Set DATABASE_PATH and provide --file <json|csv|xlsx> --source <name> [--dry-run]');
  }
  if ((await stat(values.file)).size > maxUploadBytes) throw new Error('INVALID_FILE_SIZE');
  const records = await parseSupplierFile(values.file, await readFile(values.file));
  const result = await syncSupplierInventory(prisma, records, { source: values.source, dryRun: values['dry-run'], actorId: 'cron' });
  const { matchedCount, updatedCount, lockedSkippedCount, unmatchedCount, dryRun } = result;
  console.log(JSON.stringify({ dryRun, matchedCount, updatedCount, lockedSkippedCount, unmatchedCount }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
