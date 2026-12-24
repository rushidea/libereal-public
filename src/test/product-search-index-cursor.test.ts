import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  rebuildSearchIndexAtomic,
  resetSearchIndexHandles,
  syncSearchIndexIncremental,
} from '@/lib/product-search-index';

function createCatalogSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE Product (
      id TEXT PRIMARY KEY,
      catalogNumber TEXT NOT NULL,
      casNumber TEXT,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      subBrand TEXT,
      category TEXT,
      subcategory TEXT,
      type TEXT,
      target TEXT,
      aliases TEXT,
      spec TEXT,
      host TEXT,
      applications TEXT NOT NULL DEFAULT '[]',
      reactivity TEXT NOT NULL DEFAULT '[]',
      description TEXT,
      productUsage TEXT,
      speciesReactivity TEXT,
      cloneNumber TEXT,
      isListed INTEGER NOT NULL DEFAULT 1,
      hazardous INTEGER NOT NULL DEFAULT 0,
      loginOnly INTEGER NOT NULL DEFAULT 0,
      deletedAt TEXT,
      updatedAt TEXT NOT NULL
    );
    CREATE TABLE ProductVariant (
      id TEXT PRIMARY KEY,
      productId TEXT NOT NULL,
      catalogNumber TEXT NOT NULL,
      spec TEXT,
      isActive INTEGER NOT NULL DEFAULT 1
    );
  `);
}

function insertProduct(
  db: Database.Database,
  row: {
    id: string;
    catalogNumber: string;
    name: string;
    brand?: string;
    updatedAt: string;
    deletedAt?: string | null;
  },
): void {
  db.prepare(`
    INSERT INTO Product (id, catalogNumber, name, brand, updatedAt, deletedAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.catalogNumber,
    row.name,
    row.brand ?? 'Thermo Fisher',
    row.updatedAt,
    row.deletedAt ?? null,
  );
}

describe('product-search-index composite (updatedAt, id) cursor', () => {
  let tmpDir: string;
  let catalogPath: string;
  let indexPath: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'libereal-fts-cursor-'));
    catalogPath = join(tmpDir, 'dev.db');
    indexPath = join(tmpDir, 'search-index.db');
    const db = new Database(catalogPath);
    createCatalogSchema(db);
    db.close();
  });

  afterEach(() => {
    resetSearchIndexHandles();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists maxUpdatedAt and maxUpdatedId on atomic rebuild', () => {
    const db = new Database(catalogPath);
    insertProduct(db, { id: 'p-001', catalogNumber: 'CAT-1', name: 'Alpha', updatedAt: '2026-12-24T01:00:00.000Z' });
    insertProduct(db, { id: 'p-003', catalogNumber: 'CAT-3', name: 'Gamma', updatedAt: '2026-12-24T02:00:00.000Z' });
    insertProduct(db, { id: 'p-002', catalogNumber: 'CAT-2', name: 'Beta', updatedAt: '2026-12-24T02:00:00.000Z' });
    db.close();

    rebuildSearchIndexAtomic({ catalogDbPath: catalogPath, indexPath });

    const idx = new Database(indexPath, { readonly: true });
    const maxUpd = idx.prepare("SELECT value FROM _meta WHERE key = 'maxUpdatedAt'").get() as { value: string };
    const maxId = idx.prepare("SELECT value FROM _meta WHERE key = 'maxUpdatedId'").get() as { value: string };
    const total = idx.prepare("SELECT value FROM _meta WHERE key = 'totalProducts'").get() as { value: string };
    idx.close();

    expect(maxUpd.value).toBe('2026-12-24T02:00:00.000Z');
    expect(maxId.value).toBe('p-003');
    expect(total.value).toBe('3');
  });

  it('indexes >500 products sharing the exact same updatedAt across paged cursor syncs without loss', () => {
    const db = new Database(catalogPath);
    insertProduct(db, { id: 'base-1', catalogNumber: 'BASE-1', name: 'Baseline Product', updatedAt: '2026-12-24T00:00:00.000Z' });
    insertProduct(db, { id: 'del-target', catalogNumber: 'DEL-1', name: 'Will Be Deleted', updatedAt: '2026-12-24T00:00:00.000Z' });
    db.close();

    rebuildSearchIndexAtomic({ catalogDbPath: catalogPath, indexPath });

    const batchTs = '2026-12-24T04:41:14.935Z';
    const batchCount = 650;
    const dbWrite = new Database(catalogPath);
    const tx = dbWrite.transaction(() => {
      for (let i = 1; i <= batchCount; i += 1) {
        const padded = String(i).padStart(4, '0');
        insertProduct(dbWrite, {
          id: `pepro-${padded}`,
          catalogNumber: `PT-${padded}`,
          name: `PeproTech Cytokine ${padded}`,
          updatedAt: batchTs,
        });
      }
      dbWrite.prepare(`
        INSERT INTO ProductVariant (id, productId, catalogNumber, spec, isActive)
        VALUES ('var-650', 'pepro-0650', 'PT-0650-1MG', '1 mg', 1)
      `).run();
      dbWrite.prepare('UPDATE Product SET deletedAt = ?, updatedAt = ? WHERE id = ?').run(
        batchTs,
        batchTs,
        'del-target',
      );
    });
    tx();
    dbWrite.close();

    // Round 1: pageSize=200, maxPages=3 -> 600 rows synced, hasMore=true
    const r1 = syncSearchIndexIncremental(catalogPath, indexPath, { pageSize: 200, maxPages: 3 });
    expect(r1.syncedCount).toBe(600);
    expect(r1.hasMore).toBe(true);

    // Round 2: remaining 51 rows (50 products + 1 soft-delete) -> hasMore=false
    const r2 = syncSearchIndexIncremental(catalogPath, indexPath, { pageSize: 200, maxPages: 3 });
    expect(r2.syncedCount).toBe(51);
    expect(r2.hasMore).toBe(false);

    // Round 3: caught up -> 0 rows
    const r3 = syncSearchIndexIncremental(catalogPath, indexPath, { pageSize: 200, maxPages: 3 });
    expect(r3).toEqual({ syncedCount: 0, hasMore: false });

    const idx = new Database(indexPath, { readonly: true });
    const indexedCount = (idx.prepare('SELECT count(*) AS cnt FROM IndexedProduct').get() as { cnt: number }).cnt;
    const ftsCount = (idx.prepare('SELECT count(*) AS cnt FROM ProductSearchFts').get() as { cnt: number }).cnt;
    const deletedRow = idx.prepare('SELECT 1 FROM IndexedProduct WHERE productId = ?').get('del-target');
    const lastHit = idx.prepare('SELECT productId FROM ProductSearchFts WHERE ProductSearchFts MATCH ?').get('"pt06501mg"') as { productId: string } | undefined;
    const metaTotal = (idx.prepare("SELECT value FROM _meta WHERE key = 'totalProducts'").get() as { value: string }).value;
    idx.close();

    // 1 baseline + 650 new (del-target removed) = 651
    expect(indexedCount).toBe(651);
    expect(ftsCount).toBe(651);
    expect(metaTotal).toBe('651');
    expect(deletedRow).toBeUndefined();
    expect(lastHit?.productId).toBe('pepro-0650');
  });

  it('stays backward-compatible when legacy index lacks _meta.maxUpdatedId', () => {
    const db = new Database(catalogPath);
    const sharedTs = '2026-12-24T05:00:00.000Z';
    insertProduct(db, { id: 'a-001', catalogNumber: 'A-1', name: 'Existing Same Ts', updatedAt: sharedTs });
    db.close();

    rebuildSearchIndexAtomic({ catalogDbPath: catalogPath, indexPath });

    // Simulate a legacy index created before maxUpdatedId existed
    const idxMut = new Database(indexPath);
    idxMut.prepare("DELETE FROM _meta WHERE key = 'maxUpdatedId'").run();
    idxMut.close();

    const dbAdd = new Database(catalogPath);
    insertProduct(dbAdd, { id: 'z-999', catalogNumber: 'Z-999', name: 'Added Same Ts', updatedAt: sharedTs });
    dbAdd.close();

    const res = syncSearchIndexIncremental(catalogPath, indexPath, { pageSize: 10, maxPages: 2 });
    expect(res.hasMore).toBe(false);

    const idx = new Database(indexPath, { readonly: true });
    const indexedIds = (idx.prepare('SELECT productId FROM IndexedProduct ORDER BY productId ASC').all() as Array<{ productId: string }>).map((r) => r.productId);
    const maxId = (idx.prepare("SELECT value FROM _meta WHERE key = 'maxUpdatedId'").get() as { value: string }).value;
    idx.close();

    expect(indexedIds).toEqual(['a-001', 'z-999']);
    expect(maxId).toBe('z-999');
  });
});
