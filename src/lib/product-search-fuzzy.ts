import type { ProductSearchCorrection } from '@/lib/product-search-contract';
import { getSearchIndexVersion } from '@/lib/product-search-index-version';
import { expandSearchToken } from '@/lib/product-search-synonyms';
import type { ParsedSearchToken } from '@/lib/product-search-query';
import { getStaticFuzzyDictionary } from '@/lib/product-search-synonyms';
import { prisma } from '@/lib/prisma';
import { STOREFRONT_HIDDEN_HAZARDOUS } from '@/lib/product-visibility';

const DICTIONARY_TTL_MS = 5 * 60 * 1000;
const ASCII_LATIN_RE = /^[a-zA-Z][a-zA-Z0-9-]{2,}$/;

let cachedDictionary: {
  version: string;
  expiresAt: number;
  latinTerms: string[];
} | null = null;

export function clearSearchDictionaryCache(): void {
  cachedDictionary = null;
}

/**
 * Optimal String Alignment (restricted Damerau-Levenshtein) distance:
 * single substitution, insertion, deletion, or adjacent transposition each cost 1.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (s1 === s2) return 0;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      let best = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && s1[i - 1] === s2[j - 2] && s1[i - 2] === s2[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }
  return dp[m][n];
}

function collectLatinTerms(values: Iterable<string | null | undefined>, out: Map<string, string>) {
  const register = (word: string) => {
    const trimmed = word.trim();
    if (!ASCII_LATIN_RE.test(trimmed)) return;
    const key = trimmed.toLowerCase();
    if (!out.has(key)) out.set(key, trimmed);
  };

  for (const raw of values) {
    if (!raw) continue;
    register(raw);
    for (const part of raw.split(/[\s/&,()（）]+/)) {
      register(part);
      if (part.includes('-')) {
        for (const piece of part.split('-')) register(piece);
      }
    }
  }
}

/**
 * Load canonical dictionary terms from active storefront catalog metadata + static lab dictionary.
 * Keyed by `searchIndexVersion` so newly imported brands/sub-brands take effect automatically.
 */
export async function getSearchDictionaryTerms(): Promise<string[]> {
  const now = Date.now();
  let version = 'initial';
  try {
    version = await getSearchIndexVersion();
  } catch {
    version = 'fallback';
  }

  if (cachedDictionary && cachedDictionary.version === version && cachedDictionary.expiresAt > now) {
    return cachedDictionary.latinTerms;
  }

  const termMap = new Map<string, string>();
  collectLatinTerms(getStaticFuzzyDictionary(), termMap);

  try {
    const where = { deletedAt: null, ...STOREFRONT_HIDDEN_HAZARDOUS };
    const [brandRows, categoryRows, targetRows] = await Promise.all([
      prisma.product.groupBy({ by: ['brand', 'subBrand'], where }),
      prisma.product.groupBy({ by: ['category', 'subcategory', 'type'], where }),
      prisma.product.groupBy({ by: ['host', 'target'], where }),
    ]);

    for (const row of brandRows) collectLatinTerms([row.brand, row.subBrand], termMap);
    for (const row of categoryRows) collectLatinTerms([row.category, row.subcategory, row.type], termMap);
    for (const row of targetRows) collectLatinTerms([row.host, row.target], termMap);
  } catch {
    // Keep static dictionary when DB is unavailable (e.g., unit-mocked prisma)
  }

  const latinTerms = [...termMap.values()];
  cachedDictionary = {
    version,
    expiresAt: now + DICTIONARY_TTL_MS,
    latinTerms,
  };
  return latinTerms;
}

function sameCharMultiset(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return [...a].sort().join('') === [...b].sort().join('');
}

/**
 * Correct obvious typos on non-code Latin words (length >= 4) against the catalog dictionary.
 * Short abbreviations (< 4 chars) and catalog/CAS codes are never rewritten.
 */
export function correctSearchTokens(
  tokens: readonly ParsedSearchToken[],
  dictionary: readonly string[],
): {
  correctedTokens: ParsedSearchToken[];
  corrections: ProductSearchCorrection[];
  changed: boolean;
} {
  const dictLowerSet = new Set(dictionary.map((term) => term.toLowerCase()));
  const correctedTokens: ParsedSearchToken[] = [];
  const corrections: ProductSearchCorrection[] = [];

  for (const token of tokens) {
    if (!token.isLatinWord || token.isCodeLike || token.normalized.length < 4) {
      correctedTokens.push(token);
      continue;
    }

    const tokenLower = token.normalized.toLowerCase();
    if (dictLowerSet.has(tokenLower)) {
      correctedTokens.push(token);
      continue;
    }

    const maxDist = tokenLower.length <= 5 ? 1 : 2;
    let bestCandidate: string | undefined;
    let bestRank = Number.POSITIVE_INFINITY;

    for (const candidate of dictionary) {
      const candLower = candidate.toLowerCase();
      if (candLower.length < 4 || Math.abs(candLower.length - tokenLower.length) > maxDist) continue;
      // Avoid rewriting hyphenated multi-part codes onto single typo words unless exact length matches closely
      if (candidate.includes('-') && candLower.length > tokenLower.length + 2) continue;

      const dist = damerauLevenshtein(tokenLower, candLower);
      if (dist === 0 || dist > maxDist) continue;

      let rank = dist;
      if (sameCharMultiset(tokenLower, candLower)) rank -= 0.5;
      if (tokenLower[0] === candLower[0]) rank -= 0.25;
      if (tokenLower[tokenLower.length - 1] === candLower[candLower.length - 1]) rank -= 0.1;
      rank += Math.abs(candLower.length - tokenLower.length) * 0.05;

      if (rank < bestRank) {
        bestRank = rank;
        bestCandidate = candidate;
      }
    }

    if (bestCandidate && bestCandidate.toLowerCase() !== tokenLower) {
      corrections.push({ from: token.raw, to: bestCandidate });
      correctedTokens.push({
        raw: bestCandidate,
        normalized: bestCandidate,
        variants: expandSearchToken(bestCandidate),
        kind: 'word',
        isCodeLike: false,
        isLatinWord: /^[a-zA-Z]+$/.test(bestCandidate),
        specificity: token.specificity,
      });
    } else {
      correctedTokens.push(token);
    }
  }

  return {
    correctedTokens,
    corrections,
    changed: corrections.length > 0,
  };
}
