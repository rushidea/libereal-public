import { DOMAIN_CJK_TERMS, expandSearchToken } from '@/lib/product-search-synonyms';

export const MAX_SEARCH_TOKENS = 6;

export type SearchTokenKind = 'cas' | 'cd' | 'catalog' | 'word';

export interface ParsedSearchToken {
  raw: string;
  normalized: string;
  variants: string[];
  kind: SearchTokenKind;
  casCanonical?: string;
  isCodeLike: boolean;
  isLatinWord: boolean;
  specificity: number;
}

export interface ParsedSearchQuery {
  raw: string;
  normalized: string;
  tokens: ParsedSearchToken[];
  preferInStock: boolean;
  hadIntentModifiers: boolean;
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const PURE_CJK_RE = /^[\u4e00-\u9fff]+$/;
const PURE_ASCII_LETTERS_RE = /^[a-zA-Z]+$/;
const HAS_DIGIT_RE = /\d/;
const CAS_RE = /^\d{2,7}-\d{2}-\d$/;
const CD_NUMBER_RE = /^CD\d{1,3}[a-z]?$/i;
const SPEC_MEASURE_RE = /^\d+(?:\.\d+)?(?:ml|ul|μl|l|mg|ug|μg|g|kg|mm|um|μm|nm|cm|孔)$/i;
const SPEC_WELL_PLATE_RE = /^(\d{1,4})孔板$/;
const HOST_ANTI_SPECIES_RE = /^(山羊|绵羊|羊|小鼠|大鼠|兔|鸡|驴|马|人)抗(山羊|小鼠|大鼠|兔|人|猪|猴|牛|鸡)(.*)$/;

const HOST_CANONICAL: Record<string, string> = {
  山羊: '山羊',
  绵羊: '山羊',
  羊: '山羊',
  小鼠: '小鼠',
  大鼠: '大鼠',
  兔: '兔',
  鸡: '鸡',
  驴: '驴',
  马: '马',
  人: '人源',
};

const TARGET_CANONICAL: Record<string, string> = {
  山羊: '山羊',
  小鼠: '小鼠',
  大鼠: '大鼠',
  兔: '兔',
  人: '人源',
  猪: '猪',
  猴: '猴',
  牛: '牛',
  鸡: '鸡',
};

const LEADING_FILLER_RE = /^(?:(?:请问|麻烦|帮我查一下|帮我找一下|帮我查|帮我找|我想买|我要买|想买|需要买|有没有|有没|找一下|查一下|想找|推荐一下|推荐)\s*)+/;
const TRAILING_FILLER_RE = /(?:\s*(?:有没有|有吗|吗|呢|啊|推荐|多少钱|怎么卖|怎么买|价格))+$/;
const GLUE_PHRASE_RE = /(?:相关的|用来|用于|用的|做的|相关的|或者|以及|还有|的|和|与|跟)/g;
const AVAILABILITY_HINT_RE = /^(?:现货|有货|仅看现货|带现货)$/;
const STOPWORD_SET = new Set([
  '的', '了', '吗', '呢', '啊', '吧', '呀', '和', '与', '或', '跟', '及',
  '用', '做', '买', '找', '查', '要', '想', '问', '有', '看', '在', '给', '号',
  '个', '支', '瓶', '盒', '袋', '包', '箱', '套', '份', '张', '块', '片', '根', '条',
  '种', '类', '款', '哪', '什么', '怎么', '哪个', '哪些', '一下', '一些', '一点',
  '产品', '东西', '品牌', '牌子', '相关', '实验', '研究', '货号', 'cas', 'cas号',
  '请问', '有没有', '推荐',
]);
const SINGLE_CJK_FILLER_SET = new Set([
  '的', '了', '吗', '呢', '啊', '吧', '用', '做', '买', '找', '查', '要', '想',
  '问', '有', '看', '跟', '和', '与', '或', '个', '支', '瓶', '盒', '袋', '包',
  '箱', '套', '份', '张', '块', '片', '根', '条', '种', '类', '款', '号',
]);

/**
 * Normalize trademarks, Unicode compatibility forms (fullwidth, sub/superscripts),
 * Unicode dashes, and excess whitespace.
 * Strip `[™®©]` before NFKC so `™` is removed instead of becoming `TM`.
 */
export function normalizeSearchInput(raw: string): string {
  return raw
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .replace(/\u3000/g, ' ')
    .replace(/[–—−－]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validate a compact 5–10 digit string against the official CAS Registry check-digit algorithm.
 * Returns canonical `<2..7 digits>-<2 digits>-<1 check digit>` when valid, otherwise null.
 */
export function formatValidatedCasFromDigits(digits: string): string | null {
  if (!/^\d{5,10}$/.test(digits)) return null;
  const p1 = digits.slice(0, -3).replace(/^0+/, '');
  const p2 = digits.slice(-3, -1);
  const check = Number(digits.slice(-1));
  if (p1.length < 2 || p1.length > 7) return null;

  const body = `${p1}${p2}`;
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    sum += Number(body[body.length - 1 - i]) * (i + 1);
  }
  return sum % 10 === check ? `${p1}-${p2}-${check}` : null;
}

/**
 * Preprocess structured search cues (CAS labels/spaces, catalog # prefixes,
 * spaced CD numbers, spaced Abcam codes, and two-word Greek biological names)
 * prior to tokenization.
 */
function preprocessStructuredCues(input: string): string {
  let out = input;

  // Strip explicit CAS prefixes when followed by digits: "CAS:67-68-5", "CAS号：67-68-5", "CAS#67685"
  out = out.replace(/(?:^|(?<=[\s,，;；]))CAS(?:\s*号)?\s*[:：#]?\s*(?=\d)/gi, ' ');

  // Strip explicit catalog prefixes when followed by a catalog/hash token: "货号:A5256701", "Cat#9101"
  out = out.replace(
    /(?:^|(?<=[\s,，;；]))(?:产品货号|货号|目录号|Cat\.?\s*No\.?|Catalog(?:\s*No\.?)?|SKU|Ref)\s*[:：#]?\s*(?=[#A-Za-z0-9])/gi,
    ' ',
  );

  // Split "CST#9101" -> "CST 9101" and strip standalone "#9101" -> "9101"
  out = out.replace(/([A-Za-z]+)#(\d+[A-Za-z0-9.-]*)/g, '$1 $2');
  out = out.replace(/(?:^|(?<=[\s,，;；:：]))#([A-Za-z0-9][A-Za-z0-9.-]*)/g, '$1');

  // Normalize hyphenated CAS with spaces or leading zeros: "000067-68-5", "67 - 68 - 5" -> "67-68-5"
  out = out.replace(
    /(?:^|(?<=[\s,，;；]))0*(\d{2,7})\s*-\s*(\d{2})\s*-\s*(\d)(?=$|[\s,，;；\u4e00-\u9fff])/g,
    (_, p1: string, p2: string, p3: string) => (p1.length >= 2 ? `${p1}-${p2}-${p3}` : `${p1}-${p2}-${p3}`),
  );

  // Normalize space-separated CAS ("67 68 5") only when CAS check-digit passes
  out = out.replace(
    /(?:^|(?<=[\s,，;；]))0*(\d{2,7})\s+(\d{2})\s+(\d)(?=$|[\s,，;；\u4e00-\u9fff])/g,
    (full, p1: string, p2: string, p3: string) => formatValidatedCasFromDigits(`${p1}${p2}${p3}`) ?? full,
  );

  // Normalize spaced/hyphenated CD numbers: "CD 4", "CD-4", "CD 11b" -> "CD4", "CD11b"
  out = out.replace(/(?<![A-Za-z0-9])CD\s*[-\s]\s*(\d{1,3}[a-z]?)(?![0-9])/gi, 'CD$1');

  // Merge spaced Abcam catalog numbers: "ab 16667" -> "ab16667"
  out = out.replace(/(?<![A-Za-z0-9])(ab)\s+(\d{3,7}[a-z]?)(?![A-Za-z0-9])/gi, '$1$2');

  // Merge two-word Greek/Latin biological names before whitespace splitting
  out = out.replace(
    /(?<![A-Za-z0-9])(TNF|IFN|IL-?\d+|TGF|PPAR)[-\s]+(alpha|beta|gamma|delta|kappa)(?:\s*(\d+))?(?![A-Za-z0-9])/gi,
    (_, stem: string, greek: string, suffix?: string) => {
      const symbolMap: Record<string, string> = {
        alpha: 'α',
        beta: 'β',
        gamma: 'γ',
        delta: 'δ',
        kappa: 'κ',
      };
      const g = symbolMap[greek.toLowerCase()] ?? greek;
      return /\d$/.test(stem) ? `${stem}${g}${suffix ?? ''}` : `${stem}-${g}${suffix ?? ''}`;
    },
  );
  out = out.replace(/(?<![A-Za-z0-9])(alpha|beta|gamma)\s+(actin|tubulin)(?![A-Za-z0-9])/gi, '$1-$2');
  out = out.replace(/(?<![A-Za-z0-9])NF\s+kappa\s*B(?![A-Za-z0-9])/gi, 'NF-κB');

  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Detect catalog numbers, CAS numbers, alphanumeric targets (p53, IL-6, CCK-8),
 * and measurement specs (500ml, 15ml, 96孔) that must not be split internally or typo-rewritten.
 */
export function isCatalogOrCodeLike(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (CAS_RE.test(trimmed) || SPEC_MEASURE_RE.test(trimmed)) return true;
  if (CJK_CHAR_RE.test(trimmed)) return false;
  if (HAS_DIGIT_RE.test(trimmed) && /[a-zA-Z]/.test(trimmed)) return true;
  if (/^\d{4,}$/.test(trimmed)) return true;
  if (/^[a-zA-Z0-9]+(?:[-_.][a-zA-Z0-9]+)+$/.test(trimmed)) return true;
  return false;
}

function splitLatinAndCjkBoundaries(segment: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let currentType: 'cjk' | 'noncjk' | null = null;

  const flush = () => {
    if (current) tokens.push(current);
    current = '';
    currentType = null;
  };

  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    const isCjk = CJK_CHAR_RE.test(ch);

    // Keep "<digits>孔" (or "<digits>孔板" to be split later) together as a single unit
    if (isCjk && ch === '孔' && currentType === 'noncjk' && /^\d+$/.test(current)) {
      current += ch;
      if (segment[i + 1] === '板') {
        current += '板';
        i++;
      }
      flush();
      continue;
    }

    const nextType = isCjk ? 'cjk' : 'noncjk';
    if (currentType && currentType !== nextType) {
      flush();
    }
    current += ch;
    currentType = nextType;
  }
  flush();
  return tokens;
}

function segmentCjkPhrase(
  phrase: string,
  dictionary: readonly string[],
  maxTermLength: number,
  dictSet: ReadonlySet<string>,
): string[] {
  // Handle "羊抗兔二抗" / "山羊抗小鼠IgG" patterns before generic segmentation
  const antiMatch = HOST_ANTI_SPECIES_RE.exec(phrase);
  if (antiMatch) {
    const result = [
      HOST_CANONICAL[antiMatch[1]] ?? antiMatch[1],
      TARGET_CANONICAL[antiMatch[2]] ?? antiMatch[2],
    ];
    if (antiMatch[3]) {
      result.push(...segmentCjkPhrase(antiMatch[3], dictionary, maxTermLength, dictSet));
    }
    return result;
  }

  if (phrase.length < 4 || dictSet.has(phrase)) {
    return [phrase];
  }

  const tokens: string[] = [];
  let unknownBuffer = '';
  let pos = 0;
  let matchedAny = false;

  const flushUnknown = () => {
    if (!unknownBuffer) return;
    if (unknownBuffer.length === 1 && SINGLE_CJK_FILLER_SET.has(unknownBuffer) && (matchedAny || tokens.length > 0)) {
      unknownBuffer = '';
      return;
    }
    tokens.push(unknownBuffer);
    unknownBuffer = '';
  };

  while (pos < phrase.length) {
    let matched: string | undefined;
    const upper = Math.min(maxTermLength, phrase.length - pos);
    for (let len = upper; len >= 2; len--) {
      const candidate = phrase.slice(pos, pos + len);
      if (dictSet.has(candidate)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      flushUnknown();
      tokens.push(matched);
      matchedAny = true;
      pos += matched.length;
    } else {
      unknownBuffer += phrase[pos];
      pos += 1;
    }
  }
  flushUnknown();

  return tokens.length > 0 ? tokens : [phrase];
}

function computeSpecificity(token: string, kind: SearchTokenKind, isCodeLike: boolean, isLatinWord: boolean): number {
  if (kind === 'cas' || kind === 'catalog') return 100;
  if (kind === 'cd') return 95;
  if (isCodeLike) return 90;
  if (isLatinWord) return Math.min(85, 50 + token.length * 4);
  if (token.length >= 3) return 70;
  if (token.length === 2) return 55;
  return 35;
}

function buildParsedToken(rawToken: string): ParsedSearchToken {
  let normalized = rawToken.trim();
  let kind: SearchTokenKind = 'word';
  let casCanonical: string | undefined;

  if (CAS_RE.test(normalized)) {
    kind = 'cas';
    casCanonical = normalized;
  } else if (CD_NUMBER_RE.test(normalized)) {
    normalized = `CD${normalized.slice(2)}`;
    kind = 'cd';
  } else if (isCatalogOrCodeLike(normalized)) {
    kind = 'catalog';
    if (/^\d{5,10}$/.test(normalized)) {
      casCanonical = formatValidatedCasFromDigits(normalized) ?? undefined;
    }
  }

  const isCodeLike = kind !== 'word' || isCatalogOrCodeLike(normalized);
  const isLatinWord = kind === 'word' && PURE_ASCII_LETTERS_RE.test(normalized);

  const expanded = expandSearchToken(normalized);
  const variants = casCanonical && !expanded.includes(casCanonical)
    ? [...expanded, casCanonical]
    : expanded;

  return {
    raw: normalized,
    normalized,
    variants: variants.length > 0 ? variants : [normalized],
    kind,
    ...(casCanonical ? { casCanonical } : {}),
    isCodeLike,
    isLatinWord,
    specificity: computeSpecificity(normalized, kind, isCodeLike, isLatinWord),
  };
}

/**
 * Parse a storefront query (exact SKU, CD, CAS, Greek bio-name, typo'd brand, or natural language)
 * into clean, deduplicated search tokens with bounded synonym variants.
 */
export function parseNaturalLanguageQuery(
  raw: string,
  extraDomainTerms: readonly string[] = [],
): ParsedSearchQuery {
  const baseNormalized = normalizeSearchInput(raw);
  if (!baseNormalized) {
    return {
      raw,
      normalized: '',
      tokens: [],
      preferInStock: false,
      hadIntentModifiers: false,
    };
  }

  const normalized = preprocessStructuredCues(baseNormalized) || baseNormalized;

  // Fast path: pure code/catalog/CAS/CD single token stays intact
  if (!normalized.includes(' ') && isCatalogOrCodeLike(normalized)) {
    return {
      raw,
      normalized,
      tokens: [buildParsedToken(normalized)],
      preferInStock: false,
      hadIntentModifiers: false,
    };
  }

  let dictionary = DOMAIN_CJK_TERMS;
  if (extraDomainTerms.length > 0) {
    const merged = new Set<string>(DOMAIN_CJK_TERMS);
    for (const term of extraDomainTerms) {
      const trimmed = term.trim();
      if (PURE_CJK_RE.test(trimmed) && trimmed.length >= 2) merged.add(trimmed);
    }
    dictionary = [...merged].sort((a, b) => b.length - a.length);
  }
  const dictSet = new Set(dictionary);
  const maxTermLength = dictionary[0]?.length ?? 8;

  // Strip conversational openings/closings if doing so leaves content
  let cleaned = normalized
    .replace(LEADING_FILLER_RE, '')
    .replace(TRAILING_FILLER_RE, '')
    .trim();
  const hadFiller = cleaned !== normalized;
  if (!cleaned) cleaned = normalized;

  // Replace Chinese natural-language glue words ("的", "用的", etc.) unless exact match is a known code
  const segments = cleaned
    .split(/[\s,，、;；:：/+|()（）[\]【】?？!！。]+/)
    .flatMap((part) => part.split(GLUE_PHRASE_RE))
    .map((part) => part.trim())
    .filter(Boolean);

  const rawTokens: string[] = [];
  let preferInStock = false;
  let hadIntentModifiers = hadFiller;

  for (const segment of segments) {
    if (AVAILABILITY_HINT_RE.test(segment)) {
      preferInStock = true;
      hadIntentModifiers = true;
      continue;
    }

    if (isCatalogOrCodeLike(segment)) {
      const wellMatch = SPEC_WELL_PLATE_RE.exec(segment);
      if (wellMatch) {
        rawTokens.push(`${wellMatch[1]}孔`, '培养板');
      } else {
        rawTokens.push(segment);
      }
      continue;
    }

    for (const piece of splitLatinAndCjkBoundaries(segment)) {
      if (AVAILABILITY_HINT_RE.test(piece)) {
        preferInStock = true;
        hadIntentModifiers = true;
        continue;
      }

      const wellMatch = SPEC_WELL_PLATE_RE.exec(piece);
      if (wellMatch) {
        rawTokens.push(`${wellMatch[1]}孔`, '培养板');
        continue;
      }

      if (PURE_CJK_RE.test(piece)) {
        for (const subToken of segmentCjkPhrase(piece, dictionary, maxTermLength, dictSet)) {
          if (AVAILABILITY_HINT_RE.test(subToken)) {
            preferInStock = true;
            hadIntentModifiers = true;
          } else {
            rawTokens.push(subToken);
          }
        }
      } else {
        rawTokens.push(piece);
      }
    }
  }

  // Filter stopwords while guaranteeing at least one token survives if input was non-empty
  const filtered = rawTokens.filter((token) => !STOPWORD_SET.has(token.toLowerCase()));
  const effectiveRawTokens = filtered.length > 0 ? filtered : [normalized];

  const deduped = new Map<string, ParsedSearchToken>();
  for (const token of effectiveRawTokens) {
    const key = token.toLowerCase();
    if (!key) continue;
    if (!deduped.has(key)) {
      deduped.set(key, buildParsedToken(token));
    }
  }

  let tokens = [...deduped.values()];
  if (tokens.length > MAX_SEARCH_TOKENS) {
    tokens = [...tokens]
      .sort((a, b) => b.specificity - a.specificity)
      .slice(0, MAX_SEARCH_TOKENS);
  }

  return {
    raw,
    normalized,
    tokens,
    preferInStock,
    hadIntentModifiers,
  };
}
