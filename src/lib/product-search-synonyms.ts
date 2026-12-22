import { brandDescriptions } from '@/data/brands';
import {
  ALL_CANONICAL_CONCEPTS,
  BOUNDED_MEDIA_ABBREVIATIONS,
  BRAND_CONCEPT_GROUPS,
  DOMAIN_CJK_TERMS,
  isBoundedMediaAbbreviation,
  LAB_CONCEPT_GROUPS,
  ONE_WAY_CONCEPT_EXPANSIONS,
} from '@/lib/search-vocabulary';

export { BOUNDED_MEDIA_ABBREVIATIONS, DOMAIN_CJK_TERMS, isBoundedMediaAbbreviation, ONE_WAY_CONCEPT_EXPANSIONS };

const MAX_TOKEN_VARIANTS = 6;

export const BRAND_ALIAS_GROUPS: ReadonlyArray<readonly string[]> = BRAND_CONCEPT_GROUPS.map((group) => group.terms);
export const BIDIRECTIONAL_LAB_SYNONYMS: ReadonlyArray<readonly string[]> = LAB_CONCEPT_GROUPS.map((group) => group.terms);

const SYNONYM_INDEX: Map<string, readonly string[]> = (() => {
  const index = new Map<string, Set<string>>();
  for (const group of ALL_CANONICAL_CONCEPTS) {
    for (const rawTerm of group.terms) {
      const key = rawTerm.trim().toLowerCase();
      if (!key) continue;
      let bucket = index.get(key);
      if (!bucket) {
        bucket = new Set<string>();
        index.set(key, bucket);
      }
      for (const candidate of group.terms) {
        const trimmed = candidate.trim();
        if (trimmed) bucket.add(trimmed);
      }
    }
  }
  return new Map([...index.entries()].map(([key, bucket]) => [key, [...bucket]]));
})();

const UNIT_PATTERN = /^(\d+(?:\.\d+)?)(ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)$/i;
const COMPACT_CODE_PATTERN = /^([a-z]{2,6})(\d{1,3})$/i;
const CAS_RE = /^\d{2,7}-\d{2}-\d$/;

const GREEK_TO_LATIN: Readonly<Record<string, string>> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  κ: 'kappa',
};

const LATIN_TO_GREEK: Readonly<Record<string, string>> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  kappa: 'κ',
};

function expandGreekAndHyphenVariants(token: string, add: (candidate: string) => void): void {
  if (CAS_RE.test(token)) return;

  if (/[αβγδκ]/.test(token)) {
    const latinHyphen = token
      .replace(/([A-Za-z0-9])([αβγδκ])/g, '$1-$2')
      .replace(/[αβγδκ]/g, (g) => GREEK_TO_LATIN[g] ?? g);
    add(latinHyphen);
    add(latinHyphen.replace(/-/g, ' '));
    add(token.replace(/[αβγδκ]/g, (g) => GREEK_TO_LATIN[g] ?? g));
  }

  const latinGreekRe = /(?<=^|[-_\s])(alpha|beta|gamma|delta|kappa)(?=$|[-_\s0-9])/gi;
  if (latinGreekRe.test(token)) {
    const withGreek = token.replace(latinGreekRe, (word) => LATIN_TO_GREEK[word.toLowerCase()] ?? word);
    add(withGreek);
    add(withGreek.replace(/\s+/g, '-'));
    add(token.replace(/\s+/g, '-'));
  }

  if (/^[a-zA-Z0-9αβγδκ]+(?:-[a-zA-Z0-9αβγδκ]+)+$/i.test(token) && !/^\d+(?:-\d+)+$/.test(token)) {
    add(token.replace(/-/g, ''));
  }
}

/**
 * Expand a single search token into bounded synonym & formatting variants.
 * Used by fallback Prisma queries and spell-correction tests; FTS5 queries rely
 * on canonical `c_*` concepts in `search-normalizer.ts` without OR explosion.
 */
export function expandSearchToken(token: string): string[] {
  const trimmed = token.trim();
  if (!trimmed) return [];

  const results: string[] = [];
  const seenLower = new Set<string>();
  const add = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean || results.length >= MAX_TOKEN_VARIANTS) return;
    const key = clean.toLowerCase();
    if (seenLower.has(key)) return;
    seenLower.add(key);
    results.push(clean);
  };

  add(trimmed);
  const lower = trimmed.toLowerCase();

  const unitMatch = UNIT_PATTERN.exec(trimmed);
  if (unitMatch) {
    add(`${unitMatch[1]} ${unitMatch[2]}`);
    add(`${unitMatch[1]}${unitMatch[2].toLowerCase()}`);
    if (unitMatch[2].toLowerCase() === 'ul') {
      add(`${unitMatch[1]}μl`);
      add(`${unitMatch[1]} μl`);
    } else if (unitMatch[2].toLowerCase() === 'ug') {
      add(`${unitMatch[1]}μg`);
      add(`${unitMatch[1]} μg`);
    }
  }

  const compactMatch = COMPACT_CODE_PATTERN.exec(trimmed);
  if (compactMatch && !/^(?:ab|cd)\d+$/i.test(trimmed)) {
    add(`${compactMatch[1].toUpperCase()}-${compactMatch[2]}`);
  }

  const groupMatches = SYNONYM_INDEX.get(lower);
  if (groupMatches) {
    for (const candidate of groupMatches) add(candidate);
  }

  if (Object.hasOwn(ONE_WAY_CONCEPT_EXPANSIONS, lower)) {
    for (const candidate of ONE_WAY_CONCEPT_EXPANSIONS[lower]) add(candidate);
  }

  expandGreekAndHyphenVariants(trimmed, add);

  return results;
}

const ASCII_WORD_RE = /^[a-zA-Z][a-zA-Z0-9-]{2,}$/;

/**
 * Static dictionary words for spell correction (merged with dynamic DB terms at runtime).
 */
export function getStaticFuzzyDictionary(): string[] {
  const words = new Set<string>();
  const addFromText = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (ASCII_WORD_RE.test(trimmed)) words.add(trimmed);
    for (const part of trimmed.split(/[\s/&,]+/)) {
      if (ASCII_WORD_RE.test(part)) words.add(part);
    }
  };

  for (const [key, info] of Object.entries(brandDescriptions)) {
    addFromText(key);
    addFromText(info.name);
    for (const alias of info.aliases ?? []) addFromText(alias);
    for (const sb of info.subBrands ?? []) addFromText(sb.name);
  }
  for (const group of ALL_CANONICAL_CONCEPTS) {
    for (const entry of group.terms) addFromText(entry);
  }

  return [...words];
}
