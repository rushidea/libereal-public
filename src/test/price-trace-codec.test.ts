// @vitest-environment node

import { describe, expect, it } from 'vitest';
import {
  CROCKFORD_ALPHABET,
  classifyPriceTraceRoute,
  decodeCardCode8,
  deriveCardCode8,
  encodeCardCode8FromSalt,
  isValidCrockford8,
  isValidMasterCode6,
  matchFuzzyCandidates,
  normalizeCrockfordInput,
} from '@/lib/price-trace/codec';

describe('price-trace Crockford codec & route classifier', () => {
  const sampleMaster6 = '9K2M4T';

  it('round-trips encodeCardCode8FromSalt and decodeCardCode8 across all 32 salts', () => {
    const seenCodes = new Set<string>();

    for (const salt of CROCKFORD_ALPHABET) {
      const code8 = encodeCardCode8FromSalt(sampleMaster6, salt);
      expect(code8).toHaveLength(8);
      expect(code8[2]).toBe(salt);
      expect(isValidCrockford8(code8)).toBe(true);

      const decoded = decodeCardCode8(code8);
      expect(decoded).not.toBeNull();
      expect(decoded?.validCrc).toBe(true);
      expect(decoded?.saltChar).toBe(salt);
      expect(decoded?.master6).toBe(sampleMaster6);
      seenCodes.add(code8);
    }

    expect(seenCodes.size).toBe(32);
  });

  it('derives deterministic per-card tokens that decode back to the same master6', () => {
    const keys = [
      'card:CAT-1001',
      'pdp:CAT-1001',
      'pdp-card:CAT-1001',
      'cart:CAT-1001',
      'order:CAT-1001',
      'hub-card:promo-1',
    ];
    const codes = keys.map((key) => deriveCardCode8(sampleMaster6, key));

    expect(codes.every((code) => isValidCrockford8(code))).toBe(true);
    expect(new Set(codes).size).toBeGreaterThanOrEqual(4);

    for (const code of codes) {
      expect(decodeCardCode8(code)?.master6).toBe(sampleMaster6);
      expect(deriveCardCode8(sampleMaster6, 'card:CAT-1001')).toBe(codes[0]);
    }
  });

  it('normalizes lowercase, hyphens, spaces, REF prefix, and O/I/L aliases', () => {
    const canonical = encodeCardCode8FromSalt('0119KM', 'A');
    const aliased = canonical
      .replace(/0/g, 'o')
      .replace(/1/g, 'l')
      .toLowerCase();

    const formatted = `ref-${aliased.slice(0, 4)} ${aliased.slice(4)}`;
    expect(normalizeCrockfordInput(formatted)).toBe(canonical);

    const decoded = decodeCardCode8(formatted);
    expect(decoded).not.toBeNull();
    expect(decoded?.validCrc).toBe(true);
    expect(decoded?.master6).toBe('0119KM');
  });

  it('rejects 100% of single-char typos and adjacent swaps via CRC-5 and recovers via fuzzy match', () => {
    const canonical = encodeCardCode8FromSalt(sampleMaster6, '7');
    const entries = [
      { id: 'target', masterCode: sampleMaster6 },
      { id: 'other', masterCode: 'WXYZ23' },
    ];

    // 1. Every single-character substitution (8 positions x 31 alternatives = 248 mutations)
    for (let pos = 0; pos < 8; pos += 1) {
      for (const replacement of CROCKFORD_ALPHABET) {
        if (replacement === canonical[pos]) continue;
        const mutated = `${canonical.slice(0, pos)}${replacement}${canonical.slice(pos + 1)}`;
        expect(isValidCrockford8(mutated)).toBe(false);

        const recovery = matchFuzzyCandidates(mutated, entries);
        expect(recovery.mode).toBe('crc_fallback');
        expect(recovery.validCrc).toBe(false);
        expect(recovery.candidates.some((c) => c.entry.id === 'target' && c.distance === 1)).toBe(true);
      }
    }

    // 2. Every adjacent transposition (7 swaps where chars differ)
    for (let pos = 0; pos < 7; pos += 1) {
      if (canonical[pos] === canonical[pos + 1]) continue;
      const swapped =
        `${canonical.slice(0, pos)}${canonical[pos + 1]}${canonical[pos]}${canonical.slice(pos + 2)}`;
      expect(isValidCrockford8(swapped)).toBe(false);

      const recovery = matchFuzzyCandidates(swapped, entries);
      expect(recovery.mode).toBe('crc_fallback');
      expect(recovery.candidates.some((c) => c.entry.id === 'target' && c.distance === 1)).toBe(true);
    }
  });

  it('supports wildcard fuzzy matching while rejecting low-entropy inputs', () => {
    const canonical = encodeCardCode8FromSalt(sampleMaster6, 'H');
    const entries = [{ id: 'target', masterCode: sampleMaster6 }];

    const wildcardPattern = `${canonical.slice(0, 3)}??${canonical.slice(5)}`;
    const fuzzy = matchFuzzyCandidates(wildcardPattern, entries);
    expect(fuzzy.mode).toBe('fuzzy');
    expect(fuzzy.candidates).toHaveLength(1);
    expect(fuzzy.candidates[0]?.matchedCode8).toBe(canonical);

    const tooShort = matchFuzzyCandidates('9K?', entries);
    expect(tooShort.mode).toBe('invalid');
    expect(tooShort.candidates).toHaveLength(0);

    expect(isValidMasterCode6(sampleMaster6)).toBe(true);
    expect(isValidMasterCode6('9K2M4')).toBe(false);
    expect(isValidMasterCode6('9K2M4O')).toBe(false);
  });

  it('classifies only price-bearing routes and returns null for non-price routes', () => {
    expect(classifyPriceTraceRoute('/')).toEqual({ resourceType: 'home', resourceId: 'home' });
    expect(classifyPriceTraceRoute('/products')).toEqual({ resourceType: 'catalog', resourceId: 'products-home' });
    expect(classifyPriceTraceRoute('/products/catalog')).toEqual({ resourceType: 'catalog', resourceId: 'catalog' });
    expect(classifyPriceTraceRoute('/products/categories/antibodies')).toEqual({
      resourceType: 'catalog',
      resourceId: 'antibodies',
    });
    expect(classifyPriceTraceRoute('/products/ABC-123')).toEqual({ resourceType: 'product', resourceId: 'ABC-123' });
    expect(classifyPriceTraceRoute('/brands/LabTest')).toEqual({ resourceType: 'brand', resourceId: 'LabTest' });
    expect(classifyPriceTraceRoute('/promotions')).toEqual({ resourceType: 'promotion', resourceId: 'hub' });
    expect(classifyPriceTraceRoute('/promotions/spring')).toEqual({ resourceType: 'promotion', resourceId: 'spring' });
    expect(classifyPriceTraceRoute('/compare')).toEqual({ resourceType: 'compare', resourceId: 'compare' });
    expect(classifyPriceTraceRoute('/cart')).toEqual({ resourceType: 'cart', resourceId: 'cart' });
    expect(classifyPriceTraceRoute('/order')).toEqual({ resourceType: 'checkout', resourceId: 'order' });
    expect(classifyPriceTraceRoute('/account')).toEqual({ resourceType: 'account', resourceId: 'overview' });
    expect(classifyPriceTraceRoute('/account/orders/ord-1')).toEqual({ resourceType: 'order', resourceId: 'ord-1' });
    expect(classifyPriceTraceRoute('/account/inquiries/inq-1')).toEqual({
      resourceType: 'inquiry',
      resourceId: 'inq-1',
    });

    for (const nonPrice of ['/about', '/login', '/protocols', '/research-trends', '/faq', '/brands', '/admin']) {
      expect(classifyPriceTraceRoute(nonPrice)).toBeNull();
    }

    expect(classifyPriceTraceRoute('/admin/price-trace', { includeAdmin: true })).toEqual({
      resourceType: 'admin',
      resourceId: '/admin/price-trace',
    });
  });
});
