import {
  DOMAIN_CJK_TERMS,
  lookupCanonicalConcepts,
  ONE_WAY_CONCEPT_EXPANSIONS,
  PHRASE_CONCEPT_MATCHERS,
} from '@/lib/search-vocabulary';
import {
  formatValidatedCasFromDigits,
  normalizeSearchInput,
  type ParsedSearchToken,
} from '@/lib/product-search-query';

export interface ProductIndexSourceRow {
  id: string;
  catalogNumber: string;
  casNumber: string | null;
  name: string;
  brand: string;
  subBrand: string | null;
  category: string;
  subcategory: string | null;
  type: string | null;
  target: string | null;
  aliases: string | null;
  spec: string | null;
  host: string | null;
  applications: string | null;
  reactivity: string | null;
  speciesReactivity: string | null;
  cloneNumber: string | null;
  productUsage: string | null;
  description: string | null;
  variants?: ReadonlyArray<{ catalogNumber: string; spec: string | null }>;
}

export interface ProductSearchDocument {
  productId: string;
  sku_text: string;
  title_text: string;
  brand_text: string;
  taxonomy_text: string;
  spec_text: string;
  detail_text: string;
}

const CJK_RUN_RE = /[\u4e00-\u9fff]+/g;
const PURE_CJK_RE = /^[\u4e00-\u9fff]+$/;
const ASCII_TOKEN_RE = /[a-z0-9αβγδκ]+(?:[-_.][a-z0-9αβγδκ]+)*/gi;
const CAS_RE = /\b0*(\d{2,7})-(\d{2})-(\d)\b/g;
const CD_SPACED_RE = /(?<![a-z0-9])cd\s*[-\s]?\s*(\d{1,3}[a-z]?)(?![0-9])/gi;
const UNIT_NORMALIZE_RE = /(\d+(?:\.\d+)?)\s*(ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)(?![a-z])/gi;
const HTML_TAG_RE = /<[^>]{1,32}>/g;

export const MEDIA_CORE_FORM_RE = /(?:培养基|琼脂|肉汤|平板|培养液|增菌液|agar|broth|medium|media|mpda|tsa-ye|tsb-ye|lst-mug|na-mug)/i;
export const MEDIA_LIQUID_WATER_RE = /(?:蛋白胨水|葡萄糖水|pd水)/i;

const CJK_NEGATION_RE = /(?:不含|不带|未含|除去|无)\s*([A-Za-z0-9αβγδκ\-+]+|[\u4e00-\u9fff]{1,6}(?:[、,，和与及][\u4e00-\u9fffA-Za-z0-9\-+]{1,6})*)/g;
const EN_FREE_NEGATION_RE = /\b([a-z0-9]+(?:-[a-z0-9]+)?(?:\s+red)?)\s*-\s*free\b|\b([a-z0-9]+)\s+free\b/gi;

const DOMAIN_CJK_SET = new Set<string>(DOMAIN_CJK_TERMS);
const MAX_DOMAIN_CJK_LEN = DOMAIN_CJK_TERMS[0]?.length ?? 10;

const GREEK_TO_ASCII: Readonly<Record<string, string>> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  κ: 'kappa',
};

/**
 * Strip vendor-prepended SKU codes from product names (e.g. "BS-PDB-120 培养皿刷" -> "培养皿刷",
 * "BS-02-CFC-A" vs "BS-02-CFC 2ml程序降温盒" -> "2ml程序降温盒") so catalog prefixes never
 * pollute title keyword tokenization.
 */
export function stripLeadingCatalogPrefix(name: string, catalogNumber: string | null | undefined): string {
  const trimmed = name.trim();
  const sku = catalogNumber?.trim();
  if (!trimmed || !sku) return trimmed;

  const lowerName = trimmed.toLowerCase();
  const lowerSku = sku.toLowerCase();
  if (lowerName.startsWith(lowerSku)) {
    const rest = trimmed.slice(sku.length).trim();
    if (rest.length > 0) return rest;
  }

  // Handle minor suffix differences like SKU "BS-02-CFC-A" vs name "BS-02-CFC ..."
  const firstTokenMatch = /^([A-Za-z0-9]+(?:-[A-Za-z0-9]+)+)\s+(.+)$/.exec(trimmed);
  if (firstTokenMatch) {
    const prefixLower = firstTokenMatch[1].toLowerCase();
    if (prefixLower.length >= 4 && lowerSku.startsWith(prefixLower)) {
      return firstTokenMatch[2].trim();
    }
  }
  return trimmed;
}

function normalizeCommonText(raw: string): string {
  return normalizeSearchInput(raw.replace(HTML_TAG_RE, ' '));
}

function canonicalizeCasToken(cas: string): string {
  return `cas_${cas.replace(/-/g, '_')}`;
}

function normalizeUnitToken(num: string, unit: string): string {
  const lowerUnit = unit.toLowerCase().replace('μ', 'u');
  return `${num}${lowerUnit}`;
}

function normalizeNegatedItem(rawItem: string): string[] {
  const clean = normalizeCommonText(rawItem).toLowerCase();
  if (!clean) return [];
  const out = new Set<string>();
  if (PURE_CJK_RE.test(clean)) {
    out.add(`neg_${clean}`);
  } else {
    const ascii = clean.replace(/[^a-z0-9]+/g, '');
    if (ascii.length >= 2) out.add(`neg_${ascii}`);
  }
  for (const concept of lookupCanonicalConcepts(clean)) {
    out.add(`neg_${concept.id}`);
  }
  return [...out];
}

/**
 * Separate negated ingredients/components (e.g. "不含EDTA", "不含琼脂", "EDTA-free",
 * "无RNA酶") from the positive text stream so searching "EDTA" or "琼脂" does not
 * surface products explicitly lacking that component, while searching "不含EDTA" does.
 */
export function extractNegatedSpans(rawText: string): {
  positiveText: string;
  negTokens: string[];
  negGroups: string[][];
} {
  const text = normalizeCommonText(rawText);
  if (!text) return { positiveText: '', negTokens: [], negGroups: [] };

  const negTokens = new Set<string>();
  const negGroups: string[][] = [];
  const recordNegGroup = (rawItem: string) => {
    const group = normalizeNegatedItem(rawItem);
    if (group.length > 0) {
      negGroups.push(group);
      for (const t of group) negTokens.add(t);
    }
  };

  let positive = text.replace(CJK_NEGATION_RE, (full, captured: string) => {
    // Keep standard positive idioms like "无菌", "无热源", "无酶", "无水乙醇", "无糖"
    if (/^(?:菌|热源|水|糖|血清|酶)/.test(captured) && full.startsWith('无') && !/^无\s*(?:rna|dna)酶/i.test(full)) {
      return full;
    }
    const parts = captured.split(/[、,，和与及]+/).map((p) => p.trim()).filter(Boolean);
    for (const part of parts) recordNegGroup(part);
    return ' ';
  });

  positive = positive.replace(EN_FREE_NEGATION_RE, (_full, g1: string | undefined, g2: string | undefined) => {
    const target = (g1 ?? g2 ?? '').trim();
    if (!target) return ' ';
    recordNegGroup(target);
    return ' ';
  });

  return {
    positiveText: positive.replace(/\s+/g, ' ').trim(),
    negTokens: [...negTokens],
    negGroups,
  };
}

function segmentCjkRun(run: string): { domainTokens: string[]; bigrams: string[] } {
  const domainTokens: string[] = [];
  const bigrams: string[] = [];

  if (run.length === 1) {
    domainTokens.push(run);
    return { domainTokens, bigrams };
  }

  for (let i = 0; i < run.length - 1; i++) {
    bigrams.push(run.slice(i, i + 2));
  }

  let pos = 0;
  let unknown = '';
  const flushUnknown = () => {
    if (unknown.length >= 2) domainTokens.push(unknown);
    unknown = '';
  };

  while (pos < run.length) {
    let matched: string | undefined;
    const maxLen = Math.min(MAX_DOMAIN_CJK_LEN, run.length - pos);
    for (let len = maxLen; len >= 2; len--) {
      const candidate = run.slice(pos, pos + len);
      if (DOMAIN_CJK_SET.has(candidate)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      flushUnknown();
      domainTokens.push(matched);
      pos += matched.length;
    } else {
      unknown += run[pos];
      pos += 1;
    }
  }
  flushUnknown();

  return { domainTokens, bigrams };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function emitCanonicalForTerm(
  term: string,
  allowMediaGated: boolean,
  out: Set<string>,
): void {
  for (const concept of lookupCanonicalConcepts(term)) {
    if (concept.contextGated && !allowMediaGated) continue;
    out.add(concept.token);
  }
}

export interface TokenizeOptions {
  allowMediaGated?: boolean;
  extractNegations?: boolean;
  emitConcepts?: boolean;
  includeBigrams?: boolean;
}

/**
 * Convert arbitrary product text into a clean, space-separated FTS5 token stream
 * with normalized ASCII/Greek/unit/CAS/CD tokens, CJK domain + bigram tokens,
 * and canonical concept IDs (`c_*`).
 */
export function tokenizeTextForFts(rawText: string, options: TokenizeOptions = {}): string {
  const allowMediaGated = options.allowMediaGated ?? false;
  const extractNeg = options.extractNegations ?? false;
  const emitConcepts = options.emitConcepts ?? true;
  const includeBigrams = options.includeBigrams ?? true;

  const base = normalizeCommonText(rawText);
  if (!base) return '';

  const tokens: string[] = [];
  const conceptSet = new Set<string>();

  let working = base;
  if (extractNeg) {
    const extracted = extractNegatedSpans(base);
    working = extracted.positiveText;
    for (const neg of extracted.negTokens) tokens.push(neg);
  }

  // 1. Canonical CAS tokens
  for (const match of working.matchAll(CAS_RE)) {
    const p1 = match[1];
    const p2 = match[2];
    const p3 = match[3];
    if (p1.length >= 2) {
      tokens.push(canonicalizeCasToken(`${p1}-${p2}-${p3}`));
      tokens.push(`${p1}${p2}${p3}`);
    }
  }

  // 2. Normalized unit tokens (e.g. "500 ml" -> "500ml", "100 μl" -> "100ul")
  for (const match of working.matchAll(UNIT_NORMALIZE_RE)) {
    tokens.push(normalizeUnitToken(match[1], match[2]));
  }

  // 3. Normalized CD numbers ("CD 4", "CD-4", "CD4+" -> "cd4")
  for (const match of working.matchAll(CD_SPACED_RE)) {
    const cdTok = `cd${match[1].toLowerCase()}`;
    tokens.push(cdTok);
    if (emitConcepts) emitCanonicalForTerm(cdTok, allowMediaGated, conceptSet);
  }

  // 4. Multi-word phrase & CJK concept detection on positive text
  if (emitConcepts) {
    const workingLower = working.toLowerCase();
    for (const matcher of PHRASE_CONCEPT_MATCHERS) {
      if (!workingLower.includes(matcher.phraseLower)) continue;
      if (matcher.isAscii) {
        const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(matcher.phraseLower)}(?![a-z0-9])`, 'i');
        if (!re.test(workingLower)) continue;
      }
      conceptSet.add(matcher.token);
    }
  }

  // 5. Greek-to-ASCII normalized copies & ASCII word/code tokens
  const greekPreprocessed = working
    .replace(/([A-Za-z0-9])([αβγδκ])/g, '$1-$2')
    .replace(/[αβγδκ]/g, (g) => GREEK_TO_ASCII[g] ?? g);

  for (const match of greekPreprocessed.matchAll(ASCII_TOKEN_RE)) {
    const raw = match[0].toLowerCase();
    if (!raw) continue;
    const parts = raw.split(/[-_.]+/).filter(Boolean);
    for (const part of parts) {
      tokens.push(part);
      if (emitConcepts) emitCanonicalForTerm(part, allowMediaGated, conceptSet);
    }
    if (parts.length > 1) {
      const compact = parts.join('');
      const joinedHyphen = parts.join('-');
      tokens.push(compact);
      if (emitConcepts) {
        emitCanonicalForTerm(joinedHyphen, allowMediaGated, conceptSet);
        emitCanonicalForTerm(compact, allowMediaGated, conceptSet);
      }
    }
  }

  // 6. CJK runs: keep bigrams in order so FTS5 phrase matching ("氯霉 霉素") works exactly
  for (const match of working.matchAll(CJK_RUN_RE)) {
    const run = match[0];
    const { domainTokens, bigrams } = segmentCjkRun(run);
    if (includeBigrams) {
      for (const bg of bigrams) tokens.push(bg);
    }
    for (const dt of domainTokens) {
      tokens.push(dt);
      if (emitConcepts) emitCanonicalForTerm(dt, allowMediaGated, conceptSet);
    }
    if (run.length === 1 && emitConcepts) {
      emitCanonicalForTerm(run, allowMediaGated, conceptSet);
    }
  }

  for (const c of conceptSet) tokens.push(c);

  return tokens.join(' ');
}

function buildSkuColumn(row: ProductIndexSourceRow): string {
  const tokens = new Set<string>();
  const addSku = (raw: string | null | undefined) => {
    const clean = raw?.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    for (const part of lower.split(/[\s/]+/).filter(Boolean)) {
      tokens.add(part.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''));
      const compact = part.replace(/[^a-z0-9]+/g, '');
      if (compact) tokens.add(compact);
      for (const sub of part.split(/[-_.]+/).filter(Boolean)) {
        tokens.add(sub);
      }
      // Index CST base SKU without T/S/L size suffix (e.g. 9101S -> 9101)
      const baseDigits = /^(\d{3,6})[tsl]$/.exec(compact);
      if (baseDigits) tokens.add(baseDigits[1]);
    }
  };

  addSku(row.catalogNumber);
  for (const variant of row.variants ?? []) {
    addSku(variant.catalogNumber);
  }

  if (row.casNumber?.trim()) {
    const casClean = normalizeCommonText(row.casNumber).replace(/^0+/, '');
    if (/^\d{2,7}-\d{2}-\d$/.test(casClean)) {
      tokens.add(canonicalizeCasToken(casClean));
      tokens.add(casClean.replace(/-/g, ''));
      for (const part of casClean.split('-')) tokens.add(part);
    }
  }

  return [...tokens].filter(Boolean).join(' ');
}

export function isMediaProductRow(row: Pick<ProductIndexSourceRow, 'category' | 'subcategory' | 'name'>): boolean {
  if (row.category === '微生物学') return true;
  if (row.subcategory && /(?:培养基|琼脂|肉汤|微生物)/.test(row.subcategory)) return true;
  return MEDIA_CORE_FORM_RE.test(row.name) || MEDIA_LIQUID_WATER_RE.test(row.name);
}

/**
 * Build the 6-column standardized FTS5 search document for a product.
 * Optional `casEnrichmentText` injects cross-brand CN/EN names sharing the same CAS.
 */
export function buildProductSearchDocument(
  row: ProductIndexSourceRow,
  casEnrichmentText?: string,
): ProductSearchDocument {
  const isMedia = isMediaProductRow(row);
  const cleanName = stripLeadingCatalogPrefix(row.name, row.catalogNumber);

  const sku_text = buildSkuColumn(row);

  const isRecombinantProtein = row.category === '重组蛋白' ||
    (/\brecombinant\b/i.test(cleanName) && !/\bantibod(?:y|ies)\b|\bmab\b|\bpab\b|抗体/i.test(cleanName));

  const titleParts = [
    tokenizeTextForFts(cleanName, {
      allowMediaGated: isMedia,
      extractNegations: true,
      emitConcepts: true,
    }),
    row.target
      ? tokenizeTextForFts(row.target, {
        allowMediaGated: isMedia,
        extractNegations: false,
        emitConcepts: true,
      })
      : '',
    isRecombinantProtein ? 'c_tax_recombinant_protein' : '',
    isMedia ? 'f_media' : '',
  ].filter(Boolean);

  const brandParts = [
    tokenizeTextForFts(row.brand, { emitConcepts: true }),
    row.subBrand ? tokenizeTextForFts(row.subBrand, { emitConcepts: true }) : '',
  ].filter(Boolean);

  const taxonomyRaw = [
    row.category,
    row.subcategory ?? '',
    row.type ?? '',
    row.host ?? '',
    row.speciesReactivity ?? '',
    row.reactivity ?? '',
    row.applications ?? '',
    row.aliases ?? '',
    casEnrichmentText ?? '',
  ].filter(Boolean).join(' ');

  const taxonomy_text = tokenizeTextForFts(taxonomyRaw, {
    allowMediaGated: isMedia,
    extractNegations: false,
    emitConcepts: true,
  });

  const specRaw = [
    row.spec ?? '',
    row.cloneNumber ?? '',
    ...(row.variants ?? []).map((v) => v.spec ?? ''),
  ].filter(Boolean).join(' ');

  const spec_text = tokenizeTextForFts(specRaw, {
    allowMediaGated: false,
    extractNegations: false,
    emitConcepts: false,
  });

  const detailRaw = [row.productUsage ?? '', row.description ?? ''].filter(Boolean).join(' ');
  const detail_text = tokenizeTextForFts(detailRaw, {
    allowMediaGated: false,
    extractNegations: true,
    emitConcepts: true,
  });

  return {
    productId: row.id,
    sku_text,
    title_text: titleParts.join(' '),
    brand_text: brandParts.join(' '),
    taxonomy_text,
    spec_text,
    detail_text,
  };
}

function ftsQuote(token: string): string {
  return `"${token.replace(/"/g, '""')}"`;
}

function buildCjkFtsExpr(term: string): string {
  const clean = term.trim();
  if (clean.length <= 1) return ftsQuote(clean);
  if (clean.length === 2) return ftsQuote(clean);
  const bigrams: string[] = [];
  for (let i = 0; i < clean.length - 1; i++) {
    bigrams.push(clean.slice(i, i + 2));
  }
  // Exact contiguous bigram phrase match prevents scattered character false positives
  return ftsQuote(bigrams.join(' '));
}

function buildLiteralTokenFtsBranches(term: string, allowPrefixForSku = false): string[] {
  const clean = normalizeCommonText(term);
  if (!clean) return [];
  const lower = clean.toLowerCase();
  const branches: string[] = [];

  if (/^\d{2,7}-\d{2}-\d$/.test(lower)) {
    branches.push(ftsQuote(canonicalizeCasToken(lower)));
    branches.push(ftsQuote(lower.replace(/-/g, '')));
    return branches;
  }

  if (PURE_CJK_RE.test(clean)) {
    branches.push(buildCjkFtsExpr(clean));
    if (DOMAIN_CJK_SET.has(clean)) branches.push(ftsQuote(clean));
    return [...new Set(branches)];
  }

  // Greek-normalized ASCII token
  const greekNorm = lower
    .replace(/([a-z0-9])([αβγδκ])/g, '$1-$2')
    .replace(/[αβγδκ]/g, (g) => GREEK_TO_ASCII[g] ?? g);

  const compact = greekNorm.replace(/[^a-z0-9]+/g, '');
  const underscored = greekNorm.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const unitMatch = /^(\d+(?:\.\d+)?)(ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)$/i.exec(lower);
  if (unitMatch) {
    branches.push(ftsQuote(normalizeUnitToken(unitMatch[1], unitMatch[2])));
    return branches;
  }

  if (compact) {
    if (allowPrefixForSku && compact.length >= 4 && /\d/.test(compact)) {
      branches.push(`${ftsQuote(compact)}*`);
    } else {
      branches.push(ftsQuote(compact));
    }
  }
  if (underscored && underscored !== compact) {
    if (allowPrefixForSku && underscored.length >= 4) {
      branches.push(`${ftsQuote(underscored)}*`);
    } else {
      branches.push(ftsQuote(underscored));
    }
  }
  // Multi-word ASCII phrase (e.g. "Thermo Fisher", "Potato Dextrose", "Proteinase K")
  const words = greekNorm.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length >= 2) {
    branches.push(ftsQuote(words.join(' ')));
  }

  return [...new Set(branches)];
}

/**
 * Compile parsed tokens into a clean SQLite FTS5 MATCH expression.
 * - `storefront` mode leverages canonical concepts (`c_*`), one-way intent expansions,
 *   and negation tokens (`neg_*`) while restricting column scope in Stage 1a.
 * - `admin` mode is strictly literal/normalized (no synonym or intent expansion).
 */
export function buildFtsMatchQuery(
  tokens: readonly ParsedSearchToken[],
  options: {
    mode: 'storefront' | 'admin';
    includeLongText: boolean;
    combine?: 'and' | 'or';
    rawQuery?: string;
  },
): string | null {
  const { mode, includeLongText, combine = 'and', rawQuery } = options;
  const colPrefix = includeLongText
    ? ''
    : '{sku_text title_text brand_text taxonomy_text spec_text} : ';

  // Detect explicit user negation queries like "不含EDTA", "无琼脂", "EDTA-free"
  const extractedNeg = mode === 'storefront' && rawQuery ? extractNegatedSpans(rawQuery) : null;
  const negClauses: string[] = [];
  if (extractedNeg && extractedNeg.negGroups.length > 0) {
    for (const group of extractedNeg.negGroups) {
      negClauses.push(`(${colPrefix}(${group.map(ftsQuote).join(' OR ')}))`);
    }
    if (!extractedNeg.positiveText) {
      return negClauses.join(' AND ');
    }
  }

  const effectiveTokens = extractedNeg && extractedNeg.negGroups.length > 0
    ? tokens.filter((token) => {
      const lower = token.normalized.toLowerCase();
      if (/^(?:不含|不带|未含|除去|无|free)$/.test(lower)) return false;
      const inNeg = extractedNeg.negTokens.some((nt) => nt === `neg_${lower}` || nt === `neg_${lower.replace(/[^a-z0-9]+/g, '')}`);
      return !inNeg;
    })
    : tokens;

  const tokenExprs: string[] = [...negClauses];

  for (const token of effectiveTokens) {
    const norm = token.normalized.trim();
    if (!norm) continue;
    const lower = norm.toLowerCase();

    if (token.kind === 'cas') {
      const casTok = canonicalizeCasToken(token.casCanonical ?? lower);
      tokenExprs.push(`(${colPrefix}${ftsQuote(casTok)})`);
      continue;
    }

    if (token.kind === 'cd') {
      const branches = new Set<string>([ftsQuote(lower)]);
      if (mode === 'storefront') {
        for (const concept of lookupCanonicalConcepts(lower)) {
          branches.add(ftsQuote(concept.token));
        }
      }
      tokenExprs.push(`(${colPrefix}(${[...branches].join(' OR ')}))`);
      continue;
    }

    if (token.kind === 'catalog') {
      const branches = new Set<string>(buildLiteralTokenFtsBranches(norm, true));
      if (mode === 'storefront') {
        for (const concept of lookupCanonicalConcepts(lower)) {
          branches.add(ftsQuote(concept.token));
        }
      }
      if (token.casCanonical) {
        branches.add(ftsQuote(canonicalizeCasToken(token.casCanonical)));
      }
      const digitsOnly = norm.replace(/[^0-9]/g, '');
      if (digitsOnly.length >= 5 && formatValidatedCasFromDigits(digitsOnly)) {
        branches.add(ftsQuote(canonicalizeCasToken(formatValidatedCasFromDigits(digitsOnly)!)));
      }
      if (branches.size > 0) {
        tokenExprs.push(`(${colPrefix}(${[...branches].join(' OR ')}))`);
      }
      continue;
    }

    // Standard word token
    const branches = new Set<string>();
    const concepts = mode === 'storefront' ? lookupCanonicalConcepts(lower) : [];
    const mediaConcepts = concepts.filter((c) => c.kind === 'media');
    const nonMediaConcepts = concepts.filter((c) => c.kind !== 'media');

    if (mode === 'storefront' && mediaConcepts.length > 0) {
      // Media abbreviation query: match canonical media concept OR title/target/alias token
      // (excluding sku_text so LB/PDB/BS/TB never match catalog prefixes like LB-CM-* or BS-PDB-*).
      const mediaBranches: string[] = [];
      for (const mc of mediaConcepts) {
        mediaBranches.push(`{title_text taxonomy_text} : ${ftsQuote(mc.token)}`);
      }
      for (const lit of buildLiteralTokenFtsBranches(norm, false)) {
        mediaBranches.push(`{title_text taxonomy_text} : ${lit}`);
      }
      tokenExprs.push(`(${mediaBranches.join(' OR ')})`);
      continue;
    }

    for (const lit of buildLiteralTokenFtsBranches(norm, mode === 'admin')) {
      branches.add(lit);
    }

    if (mode === 'storefront') {
      for (const concept of nonMediaConcepts) {
        branches.add(ftsQuote(concept.token));
      }
      if (Object.hasOwn(ONE_WAY_CONCEPT_EXPANSIONS, lower)) {
        for (const expanded of ONE_WAY_CONCEPT_EXPANSIONS[lower]) {
          for (const lit of buildLiteralTokenFtsBranches(expanded, false)) {
            branches.add(lit);
          }
          for (const c of lookupCanonicalConcepts(expanded)) {
            if (!c.contextGated) branches.add(ftsQuote(c.token));
          }
        }
      }
    }

    if (branches.size > 0) {
      tokenExprs.push(`(${colPrefix}(${[...branches].join(' OR ')}))`);
    }
  }

  if (tokenExprs.length === 0) return null;
  const joiner = combine === 'or' ? ' OR ' : ' AND ';
  return tokenExprs.join(joiner);
}
