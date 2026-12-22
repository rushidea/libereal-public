#!/usr/bin/env npx tsx
import { rebuildSearchIndexAtomic } from '../src/lib/product-search-index';

function main() {
  const catalogArg = process.argv.find((arg) => arg.startsWith('--db='))?.slice('--db='.length);
  const outArg = process.argv.find((arg) => arg.startsWith('--out='))?.slice('--out='.length);
  const batchArg = process.argv.find((arg) => arg.startsWith('--batch='))?.slice('--batch='.length);

  const result = rebuildSearchIndexAtomic({
    ...(catalogArg ? { catalogDbPath: catalogArg } : {}),
    ...(outArg ? { indexPath: outArg } : {}),
    ...(batchArg && Number(batchArg) > 0 ? { batchSize: Number(batchArg) } : {}),
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        ...result,
        indexSizeMb: Number((result.indexSizeBytes / (1024 * 1024)).toFixed(2)),
      },
      null,
      2,
    ),
  );
}

main();
