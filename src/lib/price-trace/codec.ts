/**
 * Pure TypeScript, browser-and-Node isomorphic codec for 8-character Crockford Base32
 * SKU-like price-trace tokens and route classification.
 *
 * Token layout (8 characters):
 * - Positions 0,1,3,4,5,6: 6-char masked master session code (32^6 = 1,073,741,824 space)
 * - Position 2: 1-char deterministic card/area salt (32 masks)
 * - Position 7: 1-char CRC-5 checksum (generator x^5 + x^2 + 1), catching 100% of single-char
 *   typos and adjacent transpositions.
 */

export const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

const CROCKFORD_LOOKUP: ReadonlyMap<string, number> = new Map(
  [...CROCKFORD_ALPHABET].map((ch, index) => [ch, index]),
);

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const utf8Encoder = new TextEncoder();

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

/** Pure-TS synchronous SHA-256 hex digest for browser/Node deterministic card derivation. */
export function sha256HexSync(input: string): string {
  const msgBytes = utf8Encoder.encode(input);
  const length = msgBytes.length;
  const bitLength = length * 8;
  const paddedLength = ((length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(paddedLength);
  padded.set(msgBytes, 0);
  padded[length] = 0x80;

  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  dv.setUint32(paddedLength - 4, bitLength >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let i = 0; i < paddedLength; i += 64) {
    for (let j = 0; j < 16; j += 1) {
      w[j] = dv.getUint32(i + j * 4, false);
    }
    for (let j = 16; j < 64; j += 1) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + K256[j] + w[j]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => outView.setUint32(idx * 4, val, false));
  return Array.from(out, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function normalizeCrockfordInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^REF[\s:-]*/i, '')
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export function isValidMasterCode6(master6: string): boolean {
  if (master6.length !== 6) return false;
  for (const ch of master6) {
    if (!CROCKFORD_LOOKUP.has(ch)) return false;
  }
  return true;
}

/**
 * 5-bit CRC (generator x^5 + x^2 + 1) over 7 Crockford Base32 symbols.
 * Detects 100% of single-character errors and adjacent character swaps.
 */
export function computeCrockfordCrc5(chars7: string): string | null {
  if (chars7.length !== 7) return null;
  let crc = 0x15;
  for (let i = 0; i < 7; i += 1) {
    const val = CROCKFORD_LOOKUP.get(chars7[i]);
    if (val === undefined) return null;
    for (let bit = 4; bit >= 0; bit -= 1) {
      const msb = (crc >> 4) & 1;
      const inBit = (val >> bit) & 1;
      crc = (crc << 1) & 0x1f;
      if (msb ^ inBit) crc ^= 0x05;
    }
  }
  return CROCKFORD_ALPHABET[crc];
}

export function isValidCrockford8(code8: string): boolean {
  if (code8.length !== 8) return false;
  for (const ch of code8) {
    if (!CROCKFORD_LOOKUP.has(ch)) return false;
  }
  return computeCrockfordCrc5(code8.slice(0, 7)) === code8[7];
}

const maskCache = new Map<string, readonly number[]>();

export function itemKeyToSaltChar(itemKey: string): string {
  const hash = sha256HexSync(`libereal-item-salt-v1|${itemKey}`);
  const idx = parseInt(hash.slice(0, 8), 16) % 32;
  return CROCKFORD_ALPHABET[idx];
}

export function deriveMask6FromSalt(saltChar: string): readonly number[] {
  const cached = maskCache.get(saltChar);
  if (cached) return cached;
  const hash = sha256HexSync(`libereal-card-mask-v1|${saltChar}`);
  const mask: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    mask.push(parseInt(hash.slice(i * 2, i * 2 + 2), 16) % 32);
  }
  maskCache.set(saltChar, mask);
  return mask;
}

export function encodeCardCode8FromSalt(master6: string, saltChar: string): string {
  if (!isValidMasterCode6(master6) || !CROCKFORD_LOOKUP.has(saltChar)) {
    throw new Error('INVALID_PRICE_TRACE_CODE_INPUT');
  }
  const mask = deriveMask6FromSalt(saltChar);
  const cipher: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const val = CROCKFORD_LOOKUP.get(master6[i])!;
    cipher.push(CROCKFORD_ALPHABET[(val + mask[i]) % 32]);
  }
  const base7 = `${cipher[0]}${cipher[1]}${saltChar}${cipher[2]}${cipher[3]}${cipher[4]}${cipher[5]}`;
  const crc = computeCrockfordCrc5(base7)!;
  return `${base7}${crc}`;
}

export function deriveCardCode8(master6: string, itemKey: string): string {
  return encodeCardCode8FromSalt(master6, itemKeyToSaltChar(itemKey));
}

export interface DecodedCardCode8 {
  validCrc: boolean;
  saltChar: string;
  master6: string;
  normalized: string;
}

export function decodeCardCode8(rawCode: string): DecodedCardCode8 | null {
  const normalized = normalizeCrockfordInput(rawCode);
  if (normalized.length !== 8) return null;
  for (const ch of normalized) {
    if (!CROCKFORD_LOOKUP.has(ch)) return null;
  }
  const validCrc = computeCrockfordCrc5(normalized.slice(0, 7)) === normalized[7];
  const saltChar = normalized[2];
  const cipherChars = [
    normalized[0],
    normalized[1],
    normalized[3],
    normalized[4],
    normalized[5],
    normalized[6],
  ];
  const mask = deriveMask6FromSalt(saltChar);
  let master6 = '';
  for (let i = 0; i < 6; i += 1) {
    const cv = CROCKFORD_LOOKUP.get(cipherChars[i])!;
    master6 += CROCKFORD_ALPHABET[(cv - mask[i] + 32) % 32];
  }
  return { validCrc, saltChar, master6, normalized };
}

export interface FuzzyMatchCandidate<T extends { masterCode: string }> {
  entry: T;
  matchedCode8: string;
  matchedSalt: string;
  distance: number;
}

export interface FuzzyMatchResult<T extends { masterCode: string }> {
  mode: 'exact' | 'crc_fallback' | 'fuzzy' | 'invalid';
  normalized: string;
  validCrc: boolean | null;
  candidates: FuzzyMatchCandidate<T>[];
}

function isSingleTypoOrAdjacentSwap(candidate: string, input: string): number | null {
  let diffCount = 0;
  const diffIndices: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    if (candidate[i] !== input[i]) {
      diffCount += 1;
      diffIndices.push(i);
    }
  }
  if (diffCount === 0) return 0;
  if (diffCount === 1) return 1;
  if (
    diffCount === 2 &&
    diffIndices[1] === diffIndices[0] + 1 &&
    candidate[diffIndices[0]] === input[diffIndices[1]] &&
    candidate[diffIndices[1]] === input[diffIndices[0]]
  ) {
    return 1;
  }
  return null;
}

export function matchFuzzyCandidates<T extends { masterCode: string }>(
  rawPattern: string,
  entries: readonly T[],
  limit = 20,
): FuzzyMatchResult<T> {
  const normalized = normalizeCrockfordInput(rawPattern);
  if (!normalized) {
    return { mode: 'invalid', normalized, validCrc: null, candidates: [] };
  }

  const hasWildcard = /[_?*]/.test(normalized);
  const allValidSymbols = [...normalized].every((ch) => CROCKFORD_LOOKUP.has(ch));

  if (!hasWildcard && normalized.length === 8 && allValidSymbols) {
    const decoded = decodeCardCode8(normalized);
    if (decoded && decoded.validCrc) {
      const exactMatches = entries
        .filter((entry) => entry.masterCode === decoded.master6)
        .slice(0, limit)
        .map((entry) => ({
          entry,
          matchedCode8: normalized,
          matchedSalt: decoded.saltChar,
          distance: 0,
        }));
      return {
        mode: 'exact',
        normalized,
        validCrc: true,
        candidates: exactMatches,
      };
    }

    const fallback: FuzzyMatchCandidate<T>[] = [];
    for (const entry of entries) {
      if (!isValidMasterCode6(entry.masterCode)) continue;
      for (const saltChar of CROCKFORD_ALPHABET) {
        const candidate = encodeCardCode8FromSalt(entry.masterCode, saltChar);
        const distance = isSingleTypoOrAdjacentSwap(candidate, normalized);
        if (distance !== null) {
          fallback.push({ entry, matchedCode8: candidate, matchedSalt: saltChar, distance });
          break;
        }
      }
      if (fallback.length >= limit) break;
    }
    return {
      mode: 'crc_fallback',
      normalized,
      validCrc: false,
      candidates: fallback,
    };
  }

  // Reject overly short queries without enough entropy (< 4 concrete characters)
  const concreteChars = normalized.replace(/[_?*]/g, '');
  if (concreteChars.length < 4) {
    return { mode: 'invalid', normalized, validCrc: null, candidates: [] };
  }

  const escapedParts = [...normalized].map((ch) => {
    if (ch === '_' || ch === '?' || ch === '*') return '[0-9A-HJ-KM-NP-TV-Z]';
    if (CROCKFORD_LOOKUP.has(ch)) return ch;
    return '';
  });
  if (escapedParts.some((part) => part === '')) {
    return { mode: 'invalid', normalized, validCrc: null, candidates: [] };
  }

  const regex =
    normalized.length === 8
      ? new RegExp(`^${escapedParts.join('')}$`)
      : new RegExp(escapedParts.join(''));
  const fixedSalt =
    normalized.length === 8 && CROCKFORD_LOOKUP.has(normalized[2]) ? normalized[2] : null;

  const fuzzyMatches: FuzzyMatchCandidate<T>[] = [];
  for (const entry of entries) {
    if (!isValidMasterCode6(entry.masterCode)) continue;
    const salts = fixedSalt ? [fixedSalt] : [...CROCKFORD_ALPHABET];
    for (const saltChar of salts) {
      const candidate = encodeCardCode8FromSalt(entry.masterCode, saltChar);
      if (regex.test(candidate)) {
        fuzzyMatches.push({
          entry,
          matchedCode8: candidate,
          matchedSalt: saltChar,
          distance: normalized.length === 8 ? 8 - concreteChars.length : 1,
        });
        break;
      }
    }
    if (fuzzyMatches.length >= limit) break;
  }

  return {
    mode: 'fuzzy',
    normalized,
    validCrc: null,
    candidates: fuzzyMatches,
  };
}

export type PriceTraceResourceType =
  | 'home'
  | 'catalog'
  | 'product'
  | 'brand'
  | 'promotion'
  | 'compare'
  | 'cart'
  | 'checkout'
  | 'account'
  | 'inquiry'
  | 'order'
  | 'organization'
  | 'points'
  | 'admin';

export interface PriceTraceRouteClassification {
  resourceType: PriceTraceResourceType;
  resourceId: string | null;
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).slice(0, 160);
  } catch {
    return segment.slice(0, 160);
  }
}

/**
 * Matches only routes that render product or quote prices. Non-price pages (/protocols,
 * /research-trends, /about, /faq, /login, /brands, etc.) return null and incur zero requests.
 */
export function classifyPriceTraceRoute(
  pathname: string,
  options?: { includeAdmin?: boolean },
): PriceTraceRouteClassification | null {
  const cleanPath = pathname.split('?')[0].replace(/\/+$/, '') || '/';

  if (cleanPath === '/') {
    return { resourceType: 'home', resourceId: 'home' };
  }
  if (cleanPath === '/products') {
    return { resourceType: 'catalog', resourceId: 'products-home' };
  }
  if (cleanPath === '/products/catalog') {
    return { resourceType: 'catalog', resourceId: 'catalog' };
  }
  if (cleanPath === '/products/categories') {
    return { resourceType: 'catalog', resourceId: 'categories' };
  }
  if (cleanPath.startsWith('/products/categories/')) {
    const slug = cleanPath.slice('/products/categories/'.length);
    return { resourceType: 'catalog', resourceId: slug ? safeDecodeSegment(slug) : 'categories' };
  }
  if (cleanPath.startsWith('/products/')) {
    const id = cleanPath.slice('/products/'.length);
    return id ? { resourceType: 'product', resourceId: safeDecodeSegment(id) } : null;
  }

  // /brands index itself only shows summaries; individual /brands/[brand] pages show ProductCards with prices.
  if (cleanPath.startsWith('/brands/')) {
    const brand = cleanPath.slice('/brands/'.length);
    return brand ? { resourceType: 'brand', resourceId: safeDecodeSegment(brand) } : null;
  }

  if (cleanPath === '/promotions') {
    return { resourceType: 'promotion', resourceId: 'hub' };
  }
  if (cleanPath.startsWith('/promotions/')) {
    const slug = cleanPath.slice('/promotions/'.length);
    return { resourceType: 'promotion', resourceId: slug ? safeDecodeSegment(slug) : 'hub' };
  }

  if (cleanPath === '/compare') {
    return { resourceType: 'compare', resourceId: 'compare' };
  }
  if (cleanPath === '/cart') {
    return { resourceType: 'cart', resourceId: 'cart' };
  }
  if (cleanPath === '/order' || cleanPath === '/ord') {
    return { resourceType: 'checkout', resourceId: 'order' };
  }

  if (cleanPath === '/account') {
    return { resourceType: 'account', resourceId: 'overview' };
  }
  if (cleanPath === '/account/inquiries') {
    return { resourceType: 'inquiry', resourceId: 'list' };
  }
  if (cleanPath.startsWith('/account/inquiries/')) {
    const id = cleanPath.slice('/account/inquiries/'.length);
    return { resourceType: 'inquiry', resourceId: id ? safeDecodeSegment(id) : 'list' };
  }

  if (cleanPath === '/account/orders') {
    return { resourceType: 'order', resourceId: 'list' };
  }
  if (cleanPath.startsWith('/account/orders/')) {
    const id = cleanPath.slice('/account/orders/'.length);
    return { resourceType: 'order', resourceId: id ? safeDecodeSegment(id) : 'list' };
  }

  if (cleanPath === '/account/organizations' || cleanPath.startsWith('/account/organizations/')) {
    return { resourceType: 'organization', resourceId: 'organizations' };
  }
  if (cleanPath === '/account/points') {
    return { resourceType: 'points', resourceId: 'points' };
  }

  if (options?.includeAdmin && (cleanPath === '/admin' || cleanPath.startsWith('/admin/'))) {
    return { resourceType: 'admin', resourceId: cleanPath.slice(0, 160) };
  }

  return null;
}
