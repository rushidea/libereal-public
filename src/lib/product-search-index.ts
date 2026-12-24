import Database from 'better-sqlite3';
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { getDatabasePath } from '@/lib/databasePath';
import type { ProductSearchSort } from '@/lib/product-search-contract';
import {
  buildProductSearchDocument,
  type ProductIndexSourceRow,
} from '@/lib/search-normalizer';

export const SEARCH_INDEX_SCHEMA_VERSION = 'fts5-v2';

const SMALL_CATALOG_SYNC_THRESHOLD = 5_000;
const INCREMENTAL_SYNC_COOLDOWN_MS = 60_000;
const INCREMENTAL_SYNC_PAGE_SIZE = 500;
const INCREMENTAL_SYNC_MAX_PAGES = 10;
const STAT_CHECK_COOLDOWN_MS = 1_000;
const SQLITE_BUSY_TIMEOUT_MS = 5_000;

export function getSearchIndexPath(catalogDbPath = getDatabasePath()): string {
  const configured = process.env.SEARCH_INDEX_PATH?.trim();
  if (configured) return configured;
  return resolve(dirname(catalogDbPath), 'search-index.db');
}

function initSidecarSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS IndexedProduct (
      productId TEXT PRIMARY KEY,
      ftsRowId INTEGER NOT NULL,
      updatedAt TEXT NOT NULL
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS ProductSearchFts USING fts5(
      productId UNINDEXED,
      sku_text,
      title_text,
      brand_text,
      taxonomy_text,
      spec_text,
      detail_text,
      tokenize = 'unicode61 remove_diacritics 2 tokenchars ''_'''
    );
  `);
}

function loadCasEnrichmentMap(catalogDb: Database.Database): Map<string, string> {
  const rows = catalogDb.prepare(`
    SELECT trim(casNumber) AS cas, name, aliases
    FROM Product
    WHERE deletedAt IS NULL AND casNumber IS NOT NULL AND trim(casNumber) != ''
  `).all() as Array<{ cas: string; name: string; aliases: string | null }>;

  const grouped = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = row.cas.toLowerCase();
    let bucket = grouped.get(key);
    if (!bucket) {
      bucket = new Set<string>();
      grouped.set(key, bucket);
    }
    if (row.name) bucket.add(row.name.trim());
    if (row.aliases) {
      for (const alias of row.aliases.split(/[;,，、|]+/)) {
        const clean = alias.trim();
        if (clean.length >= 2 && clean.length <= 80) bucket.add(clean);
      }
    }
  }

  const enrichment = new Map<string, string>();
  for (const [cas, terms] of grouped.entries()) {
    if (terms.size >= 2) {
      enrichment.set(cas, [...terms].slice(0, 12).join(' '));
    }
  }
  return enrichment;
}

function loadVariantsByProductIds(
  catalogDb: Database.Database,
  productIds?: readonly string[],
): Map<string, Array<{ catalogNumber: string; spec: string | null }>> {
  const map = new Map<string, Array<{ catalogNumber: string; spec: string | null }>>();
  let rows: Array<{ productId: string; catalogNumber: string; spec: string | null }>;

  if (!productIds) {
    rows = catalogDb.prepare(`
      SELECT productId, catalogNumber, spec
      FROM ProductVariant
      WHERE isActive = 1
    `).all() as Array<{ productId: string; catalogNumber: string; spec: string | null }>;
  } else if (productIds.length === 0) {
    return map;
  } else {
    rows = [];
    for (let i = 0; i < productIds.length; i += 500) {
      const chunk = productIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const part = catalogDb.prepare(`
        SELECT productId, catalogNumber, spec
        FROM ProductVariant
        WHERE isActive = 1 AND productId IN (${placeholders})
      `).all(...chunk) as Array<{ productId: string; catalogNumber: string; spec: string | null }>;
      rows.push(...part);
    }
  }

  for (const row of rows) {
    const list = map.get(row.productId);
    if (list) list.push({ catalogNumber: row.catalogNumber, spec: row.spec });
    else map.set(row.productId, [{ catalogNumber: row.catalogNumber, spec: row.spec }]);
  }
  return map;
}

const PRODUCT_INDEX_COLUMNS_SQL = `
  id, catalogNumber, casNumber, name, brand, subBrand,
  category, subcategory, type, target, aliases, spec,
  host, applications, reactivity, speciesReactivity,
  cloneNumber, productUsage, description, updatedAt
`;

const PRODUCT_INDEX_SELECT_SQL = `SELECT ${PRODUCT_INDEX_COLUMNS_SQL} FROM Product`;

export interface RebuildSearchIndexResult {
  totalProducts: number;
  casEnrichedProducts: number;
  durationMs: number;
  indexSizeBytes: number;
  indexPath: string;
}

/**
 * Build a fresh sidecar FTS5 database offline in `<indexPath>.tmp.<pid>` and
 * atomically swap it into `<indexPath>`. Never acquires a write lock on `dev.db`.
 */
export function rebuildSearchIndexAtomic(options: {
  catalogDbPath?: string;
  indexPath?: string;
  batchSize?: number;
} = {}): RebuildSearchIndexResult {
  const startedAt = Date.now();
  const catalogDbPath = options.catalogDbPath ?? getDatabasePath();
  const indexPath = options.indexPath ?? getSearchIndexPath(catalogDbPath);
  const batchSize = options.batchSize ?? 2_000;

  mkdirSync(dirname(indexPath), { recursive: true });
  const tmpPath = `${indexPath}.tmp.${process.pid}.${Date.now()}`;
  const cleanTmp = () => {
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try {
        if (existsSync(`${tmpPath}${suffix}`)) unlinkSync(`${tmpPath}${suffix}`);
      } catch {
        // Ignore cleanup failures
      }
    }
  };

  let catalogDb: Database.Database | null = null;
  let indexDb: Database.Database | null = null;
  try {
    catalogDb = new Database(catalogDbPath, { readonly: true, timeout: 15_000 });
    const casEnrichment = loadCasEnrichmentMap(catalogDb);
    const variantsByProductId = loadVariantsByProductIds(catalogDb);

    indexDb = new Database(tmpPath);
    indexDb.pragma('journal_mode = OFF');
    indexDb.pragma('synchronous = OFF');
    indexDb.pragma('temp_store = MEMORY');
    initSidecarSchema(indexDb);

    const insertFts = indexDb.prepare(`
      INSERT INTO ProductSearchFts (
        productId, sku_text, title_text, brand_text, taxonomy_text, spec_text, detail_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertIndexed = indexDb.prepare(`
      INSERT INTO IndexedProduct (productId, ftsRowId, updatedAt) VALUES (?, ?, ?)
    `);

    // Keyset-paginated short reads (~15ms per batch) release the SHARED lock on dev.db
    // between every batch so concurrent writers in SQLite delete-journal mode never stall.
    const batchStmt = catalogDb.prepare(`
      ${PRODUCT_INDEX_SELECT_SQL}
      WHERE deletedAt IS NULL AND id > ?
      ORDER BY id ASC
      LIMIT ?
    `);
    let totalProducts = 0;
    let casEnrichedProducts = 0;
    let maxUpdatedAt = '';
    let maxUpdatedId = '';
    let lastId = '';

    const flushBatch = indexDb.transaction((items: Array<ProductIndexSourceRow & { updatedAt: string }>) => {
      for (const row of items) {
        const casKey = row.casNumber?.trim().toLowerCase();
        const casText = casKey ? casEnrichment.get(casKey) : undefined;
        if (casText) casEnrichedProducts += 1;
        const doc = buildProductSearchDocument(
          { ...row, variants: variantsByProductId.get(row.id) },
          casText,
        );
        const info = insertFts.run(
          doc.productId,
          doc.sku_text,
          doc.title_text,
          doc.brand_text,
          doc.taxonomy_text,
          doc.spec_text,
          doc.detail_text,
        );
        const upd = String(row.updatedAt ?? '');
        insertIndexed.run(row.id, Number(info.lastInsertRowid), upd);
        if (upd > maxUpdatedAt || (upd === maxUpdatedAt && row.id > maxUpdatedId)) {
          maxUpdatedAt = upd;
          maxUpdatedId = row.id;
        }
      }
    });

    while (true) {
      const batch = batchStmt.all(lastId, batchSize) as Array<ProductIndexSourceRow & { updatedAt: string }>;
      if (batch.length === 0) break;
      lastId = batch[batch.length - 1].id;
      totalProducts += batch.length;
      flushBatch(batch);
      if (batch.length < batchSize) break;
    }

    // Compact FTS5 inverted index segments for optimal read speed and size
    indexDb.exec(`INSERT INTO ProductSearchFts(ProductSearchFts) VALUES('optimize')`);

    const fingerprint = totalProducts <= SMALL_CATALOG_SYNC_THRESHOLD
      ? readCatalogFingerprint(catalogDb)
      : `large:${totalProducts}:${maxUpdatedAt}`;
    catalogDb.close();
    catalogDb = null;
    const setMeta = indexDb.prepare('INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)');
    setMeta.run('schemaVersion', SEARCH_INDEX_SCHEMA_VERSION);
    setMeta.run('rebuiltAt', new Date().toISOString());
    setMeta.run('maxUpdatedAt', maxUpdatedAt);
    setMeta.run('maxUpdatedId', maxUpdatedId);
    setMeta.run('totalProducts', String(totalProducts));
    setMeta.run('catalogFingerprint', fingerprint);

    indexDb.pragma('journal_mode = WAL');
    indexDb.pragma('wal_checkpoint(TRUNCATE)');
    indexDb.close();
    indexDb = null;

    // Remove temporary WAL/SHM before atomic swap
    for (const suffix of ['-wal', '-shm']) {
      if (existsSync(`${tmpPath}${suffix}`)) unlinkSync(`${tmpPath}${suffix}`);
    }

    renameSync(tmpPath, indexPath);
    // Clean stale WAL/SHM from previous sidecar inode if present
    for (const suffix of ['-wal', '-shm']) {
      try {
        if (existsSync(`${indexPath}${suffix}`)) unlinkSync(`${indexPath}${suffix}`);
      } catch {
        // Ignore if another reader still holds it
      }
    }

    resetSearchIndexHandles();
    const indexSizeBytes = statSync(indexPath).size;
    return {
      totalProducts,
      casEnrichedProducts,
      durationMs: Date.now() - startedAt,
      indexSizeBytes,
      indexPath,
    };
  } catch (error) {
    if (indexDb) {
      try { indexDb.close(); } catch { /* ignore */ }
    }
    cleanTmp();
    throw error;
  } finally {
    if (catalogDb) {
      try { catalogDb.close(); } catch { /* ignore */ }
    }
  }
}

function readCatalogFingerprint(catalogDb: Database.Database): string {
  const prod = catalogDb.prepare(`
    SELECT
      count(*) AS cnt,
      coalesce(max(updatedAt), '') AS maxUpd,
      coalesce(max(id), '') AS maxId,
      coalesce(sum(
        length(name) * 7 +
        length(catalogNumber) * 13 +
        coalesce(length(target), 0) * 17 +
        coalesce(length(aliases), 0) * 19 +
        coalesce(length(description), 0) * 23 +
        isListed * 3 +
        hazardous * 5 +
        loginOnly * 11
      ), 0) AS checksum
    FROM Product
    WHERE deletedAt IS NULL
  `).get() as { cnt: number; maxUpd: string; maxId: string; checksum: number };
  const varRow = catalogDb.prepare(`
    SELECT count(*) AS cnt, coalesce(sum(length(catalogNumber) * 7 + coalesce(length(spec), 0) * 3), 0) AS checksum
    FROM ProductVariant
    WHERE isActive = 1
  `).get() as { cnt: number; checksum: number };
  return `${prod.cnt}|${prod.maxUpd}|${prod.maxId}|${prod.checksum}|${varRow.cnt}|${varRow.checksum}`;
}

interface HandleState {
  catalogDbPath: string;
  indexPath: string;
  readDb: Database.Database | null;
  readInode: number | null;
  lastStatAt: number;
  lastSyncAt: number;
  stale: boolean;
}

const state: HandleState = {
  catalogDbPath: '',
  indexPath: '',
  readDb: null,
  readInode: null,
  lastStatAt: 0,
  lastSyncAt: 0,
  stale: false,
};

export function markSearchIndexStale(): void {
  state.stale = true;
}

export function resetSearchIndexHandles(): void {
  if (state.readDb) {
    try { state.readDb.close(); } catch { /* ignore */ }
  }
  state.readDb = null;
  state.readInode = null;
  state.lastStatAt = 0;
  state.lastSyncAt = 0;
}

function getAttachedReadDb(catalogDbPath: string, indexPath: string): Database.Database | null {
  const now = Date.now();
  if (
    state.readDb &&
    state.catalogDbPath === catalogDbPath &&
    state.indexPath === indexPath &&
    now - state.lastStatAt < STAT_CHECK_COOLDOWN_MS
  ) {
    return state.readDb;
  }

  if (!existsSync(indexPath)) {
    resetSearchIndexHandles();
    return null;
  }

  let currentInode: number;
  try {
    currentInode = statSync(indexPath).ino;
  } catch {
    resetSearchIndexHandles();
    return null;
  }

  state.lastStatAt = now;
  if (
    state.readDb &&
    state.catalogDbPath === catalogDbPath &&
    state.indexPath === indexPath &&
    state.readInode === currentInode
  ) {
    return state.readDb;
  }

  resetSearchIndexHandles();
  try {
    const db = new Database(indexPath, { readonly: true, timeout: SQLITE_BUSY_TIMEOUT_MS });
    db.pragma('query_only = ON');
    const escapedCatalog = catalogDbPath.replace(/'/g, "''");
    db.exec(`ATTACH DATABASE '${escapedCatalog}' AS catalog`);
    state.catalogDbPath = catalogDbPath;
    state.indexPath = indexPath;
    state.readDb = db;
    state.readInode = currentInode;
    state.lastStatAt = now;
    return db;
  } catch {
    resetSearchIndexHandles();
    return null;
  }
}

export interface IncrementalSyncResult {
  syncedCount: number;
  hasMore: boolean;
}

/**
 * Incrementally sync rows updated after the persisted `(maxUpdatedAt, maxUpdatedId)`
 * composite keyset cursor. Safely handles >pageSize rows sharing the exact same
 * `updatedAt` timestamp without skipping any records.
 */
export function syncSearchIndexIncremental(
  catalogDbPath: string,
  indexPath: string,
  options: { pageSize?: number; maxPages?: number } = {},
): IncrementalSyncResult {
  const pageSize = Math.max(1, options.pageSize ?? INCREMENTAL_SYNC_PAGE_SIZE);
  const maxPages = Math.max(1, options.maxPages ?? INCREMENTAL_SYNC_MAX_PAGES);
  let catalogDb: Database.Database | null = null;
  let writeDb: Database.Database | null = null;
  let syncedCount = 0;
  let hasMore = false;

  try {
    catalogDb = new Database(catalogDbPath, { readonly: true, timeout: SQLITE_BUSY_TIMEOUT_MS });
    writeDb = new Database(indexPath, { timeout: SQLITE_BUSY_TIMEOUT_MS });
    writeDb.pragma('journal_mode = WAL');
    const getMeta = writeDb.prepare('SELECT value FROM _meta WHERE key = ?');
    let cursorUpd = (getMeta.get('maxUpdatedAt') as { value: string } | undefined)?.value ?? '';
    let cursorId = (getMeta.get('maxUpdatedId') as { value: string } | undefined)?.value ?? '';

    const pageStmt = catalogDb.prepare(`
      SELECT ${PRODUCT_INDEX_COLUMNS_SQL}, deletedAt
      FROM Product
      WHERE updatedAt > ? OR (updatedAt = ? AND id > ?)
      ORDER BY updatedAt ASC, id ASC
      LIMIT ?
    `);
    const findIndexedRowId = writeDb.prepare('SELECT ftsRowId FROM IndexedProduct WHERE productId = ?');
    const deleteFtsByRowId = writeDb.prepare('DELETE FROM ProductSearchFts WHERE rowid = ?');
    const deleteIndexed = writeDb.prepare('DELETE FROM IndexedProduct WHERE productId = ?');
    const insertFts = writeDb.prepare(`
      INSERT INTO ProductSearchFts (
        productId, sku_text, title_text, brand_text, taxonomy_text, spec_text, detail_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const upsertIndexed = writeDb.prepare('INSERT OR REPLACE INTO IndexedProduct (productId, ftsRowId, updatedAt) VALUES (?, ?, ?)');
    const setMeta = writeDb.prepare('INSERT OR REPLACE INTO _meta (key, value) VALUES (?, ?)');
    const countIndexed = writeDb.prepare('SELECT count(*) AS cnt FROM IndexedProduct');

    for (let page = 0; page < maxPages; page += 1) {
      const changedRows = pageStmt.all(cursorUpd, cursorUpd, cursorId, pageSize) as Array<
        ProductIndexSourceRow & { updatedAt: string; deletedAt: string | null }
      >;
      if (changedRows.length === 0) {
        hasMore = false;
        break;
      }

      const activeIds = changedRows.filter((r) => !r.deletedAt).map((r) => r.id);
      const variantsById = loadVariantsByProductIds(catalogDb, activeIds);

      const applyPage = writeDb.transaction(() => {
        for (const row of changedRows) {
          const prev = findIndexedRowId.get(row.id) as { ftsRowId: number } | undefined;
          if (prev) deleteFtsByRowId.run(prev.ftsRowId);
          deleteIndexed.run(row.id);
          const upd = String(row.updatedAt ?? '');
          cursorUpd = upd;
          cursorId = row.id;
          if (row.deletedAt) continue;
          const doc = buildProductSearchDocument({ ...row, variants: variantsById.get(row.id) });
          const info = insertFts.run(
            doc.productId,
            doc.sku_text,
            doc.title_text,
            doc.brand_text,
            doc.taxonomy_text,
            doc.spec_text,
            doc.detail_text,
          );
          upsertIndexed.run(row.id, Number(info.lastInsertRowid), upd);
        }
        setMeta.run('maxUpdatedAt', cursorUpd);
        setMeta.run('maxUpdatedId', cursorId);
        const totalRow = countIndexed.get() as { cnt: number };
        setMeta.run('totalProducts', String(totalRow.cnt));
      });
      applyPage();
      syncedCount += changedRows.length;

      if (changedRows.length < pageSize) {
        hasMore = false;
        break;
      }
      hasMore = page === maxPages - 1;
    }
    return { syncedCount, hasMore };
  } catch {
    // Non-fatal: keep existing index readable
    return { syncedCount, hasMore: true };
  } finally {
    if (writeDb) {
      try { writeDb.close(); } catch { /* ignore */ }
    }
    if (catalogDb) {
      try { catalogDb.close(); } catch { /* ignore */ }
    }
  }
}

/**
 * Ensure the sidecar FTS5 index exists and is up to date.
 * - For small DBs (tests & dev <= 5,000 products): auto-builds/rebuilds synchronously
 *   whenever the catalog fingerprint changes (~5–20ms).
 * - For large DBs (Staging / Production): expects offline `rebuild-search-index.ts`,
 *   performs throttled incremental sync for recent edits, and returns `false` (clean
 *   fallback to Prisma) if the sidecar file does not exist yet.
 */
export function ensureSearchIndexSynced(): boolean {
  const catalogDbPath = getDatabasePath();
  if (!existsSync(catalogDbPath)) return false;
  const indexPath = getSearchIndexPath(catalogDbPath);

  const now = Date.now();
  const isSameTarget = state.catalogDbPath === catalogDbPath && state.indexPath === indexPath;
  if (
    isSameTarget &&
    state.readDb &&
    !state.stale &&
    now - state.lastSyncAt < INCREMENTAL_SYNC_COOLDOWN_MS &&
    process.env.NODE_ENV === 'production'
  ) {
    return true;
  }

  // Fast path for large prebuilt sidecar index (> 5,000 products):
  // avoid scanning dev.db with COUNT(*) on every sync window.
  if (existsSync(indexPath)) {
    const readDb = getAttachedReadDb(catalogDbPath, indexPath);
    if (readDb) {
      try {
        const ver = readDb.prepare("SELECT value FROM _meta WHERE key = 'schemaVersion'").get() as { value: string } | undefined;
        const totalMeta = readDb.prepare("SELECT value FROM _meta WHERE key = 'totalProducts'").get() as { value: string } | undefined;
        const indexedTotal = Number(totalMeta?.value ?? 0);
        if (ver?.value === SEARCH_INDEX_SCHEMA_VERSION && indexedTotal > SMALL_CATALOG_SYNC_THRESHOLD) {
          if (state.stale || now - state.lastSyncAt >= INCREMENTAL_SYNC_COOLDOWN_MS) {
            const syncResult = syncSearchIndexIncremental(catalogDbPath, indexPath);
            state.stale = syncResult.hasMore;
            state.lastSyncAt = now;
          }
          return true;
        }
      } catch {
        // Fall through to full check
      }
    }
  }

  let catalogDb: Database.Database | null = null;
  try {
    catalogDb = new Database(catalogDbPath, { readonly: true, timeout: SQLITE_BUSY_TIMEOUT_MS });
    const countRow = catalogDb.prepare('SELECT count(*) AS cnt FROM Product WHERE deletedAt IS NULL').get() as { cnt: number };
    const totalCount = countRow.cnt;

    if (totalCount <= SMALL_CATALOG_SYNC_THRESHOLD) {
      const fingerprint = readCatalogFingerprint(catalogDb);
      catalogDb.close();
      catalogDb = null;

      let needsRebuild = !existsSync(indexPath);
      if (!needsRebuild) {
        const readDb = getAttachedReadDb(catalogDbPath, indexPath);
        if (!readDb) {
          needsRebuild = true;
        } else {
          try {
            const ver = readDb.prepare("SELECT value FROM _meta WHERE key = 'schemaVersion'").get() as { value: string } | undefined;
            const fp = readDb.prepare("SELECT value FROM _meta WHERE key = 'catalogFingerprint'").get() as { value: string } | undefined;
            if (ver?.value !== SEARCH_INDEX_SCHEMA_VERSION || fp?.value !== fingerprint) {
              needsRebuild = true;
            }
          } catch {
            needsRebuild = true;
          }
        }
      }

      if (needsRebuild) {
        rebuildSearchIndexAtomic({ catalogDbPath, indexPath });
      }
      state.stale = false;
      state.lastSyncAt = now;
      return getAttachedReadDb(catalogDbPath, indexPath) !== null;
    }

    // Large catalog (> 5,000 rows): never block request on full build
    catalogDb.close();
    catalogDb = null;

    if (!existsSync(indexPath)) return false;

    const readDb = getAttachedReadDb(catalogDbPath, indexPath);
    if (!readDb) return false;

    try {
      const ver = readDb.prepare("SELECT value FROM _meta WHERE key = 'schemaVersion'").get() as { value: string } | undefined;
      if (ver?.value !== SEARCH_INDEX_SCHEMA_VERSION) return false;
    } catch {
      return false;
    }

    if (state.stale || now - state.lastSyncAt >= INCREMENTAL_SYNC_COOLDOWN_MS) {
      const syncResult = syncSearchIndexIncremental(catalogDbPath, indexPath);
      state.stale = syncResult.hasMore;
      state.lastSyncAt = now;
    }
    return true;
  } catch {
    return false;
  } finally {
    if (catalogDb) {
      try { catalogDb.close(); } catch { /* ignore */ }
    }
  }
}

export interface FtsQueryFilters {
  matchQuery: string;
  scope: 'storefront' | 'admin';
  canViewLoginOnly?: boolean;
  brands?: readonly string[];
  categoryValues?: readonly string[];
  subcategoryValues?: readonly string[];
  inStockOnly?: boolean;
  promotion?: boolean;
  catalogNumbers?: readonly string[];
  target?: string;
  maxIds?: number;
  page?: number;
  limit?: number;
  sort?: ProductSearchSort;
}

export interface FtsQueryResult {
  total: number;
  /** Populated when `total <= maxIds` (ordered by bm25 relevance). */
  matchedIds?: string[];
  /** Populated when `page` and `limit` are passed (for direct broad-query pagination). */
  pageIds?: string[];
}

function buildCatalogFilterSql(filters: FtsQueryFilters): { clauses: string[]; params: unknown[] } {
  const clauses: string[] = ['p.deletedAt IS NULL'];
  const params: unknown[] = [];

  if (filters.scope === 'storefront') {
    clauses.push('p.isListed = 1', 'p.hazardous = 0');
    if (!filters.canViewLoginOnly) clauses.push('p.loginOnly = 0');
  }

  if (filters.brands && filters.brands.length > 0) {
    clauses.push(`p.brand IN (${filters.brands.map(() => '?').join(',')})`);
    params.push(...filters.brands);
  }
  if (filters.categoryValues && filters.categoryValues.length > 0) {
    clauses.push(`p.category IN (${filters.categoryValues.map(() => '?').join(',')})`);
    params.push(...filters.categoryValues);
  }
  if (filters.subcategoryValues && filters.subcategoryValues.length > 0) {
    clauses.push(`p.subcategory IN (${filters.subcategoryValues.map(() => '?').join(',')})`);
    params.push(...filters.subcategoryValues);
  }
  if (filters.inStockOnly) {
    clauses.push('p.inStock = 1', 'p.stockQuantity != 0');
  }
  if (filters.promotion) {
    clauses.push('p.promotion = 1');
  }
  if (filters.target?.trim()) {
    clauses.push('p.target LIKE ?');
    params.push(`%${filters.target.trim()}%`);
  }
  if (filters.catalogNumbers && filters.catalogNumbers.length === 1) {
    clauses.push('p.catalogNumber LIKE ?');
    params.push(`%${filters.catalogNumbers[0]}%`);
  } else if (filters.catalogNumbers && filters.catalogNumbers.length > 1) {
    clauses.push(`p.catalogNumber IN (${filters.catalogNumbers.map(() => '?').join(',')})`);
    params.push(...filters.catalogNumbers);
  }

  return { clauses, params };
}

/**
 * Query the sidecar FTS5 index joined read-only against `catalog.Product`.
 * Returns `null` if FTS5 is unavailable or the match expression fails to parse.
 */
export function querySearchIndexFts(filters: FtsQueryFilters): FtsQueryResult | null {
  if (!ensureSearchIndexSynced()) return null;

  const catalogDbPath = getDatabasePath();
  const indexPath = getSearchIndexPath(catalogDbPath);
  const db = getAttachedReadDb(catalogDbPath, indexPath);
  if (!db) return null;

  const { clauses, params } = buildCatalogFilterSql(filters);
  const whereSql = `ProductSearchFts MATCH ? AND ${clauses.join(' AND ')}`;
  const allParams = [filters.matchQuery, ...params];

  try {
    const countRow = db.prepare(`
      SELECT count(*) AS cnt
      FROM ProductSearchFts
      INNER JOIN catalog.Product p ON p.id = ProductSearchFts.productId
      WHERE ${whereSql}
    `).get(...allParams) as { cnt: number };

    const total = countRow.cnt;
    if (total === 0) {
      return { total: 0, matchedIds: [], pageIds: [] };
    }

    // Column weights: productId(0), sku(12), title(10), brand(6), taxonomy(4), spec(3), detail(1)
    const bm25Expr = 'bm25(ProductSearchFts, 0.0, 12.0, 10.0, 6.0, 4.0, 3.0, 1.0)';
    let orderBySql = `${bm25Expr} ASC, (CASE WHEN p.inStock = 1 AND p.stockQuantity != 0 THEN 1 ELSE 0 END) DESC, p.createdAt DESC, p.id ASC`;
    if (filters.sort === 'price-low') orderBySql = 'p.price ASC, p.id ASC';
    else if (filters.sort === 'price-high') orderBySql = 'p.price DESC, p.id ASC';
    else if (filters.sort === 'name') orderBySql = 'p.name ASC, p.id ASC';
    else if (filters.scope === 'admin' && !filters.sort) orderBySql = 'p.createdAt DESC, p.id ASC';

    const result: FtsQueryResult = { total };
    const maxIds = filters.maxIds ?? 500;

    if (total <= maxIds) {
      const idRows = db.prepare(`
        SELECT p.id
        FROM ProductSearchFts
        INNER JOIN catalog.Product p ON p.id = ProductSearchFts.productId
        WHERE ${whereSql}
        ORDER BY ${orderBySql}
      `).all(...allParams) as Array<{ id: string }>;
      result.matchedIds = idRows.map((row) => row.id);
    }

    if (filters.page && filters.limit) {
      const offset = (filters.page - 1) * filters.limit;
      const pageRows = db.prepare(`
        SELECT p.id
        FROM ProductSearchFts
        INNER JOIN catalog.Product p ON p.id = ProductSearchFts.productId
        WHERE ${whereSql}
        ORDER BY ${orderBySql}
        LIMIT ? OFFSET ?
      `).all(...allParams, filters.limit, offset) as Array<{ id: string }>;
      result.pageIds = pageRows.map((row) => row.id);
    }

    return result;
  } catch {
    return null;
  }
}
