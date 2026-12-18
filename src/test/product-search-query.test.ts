import { describe, expect, it } from 'vitest';
import { correctSearchTokens, damerauLevenshtein } from '@/lib/product-search-fuzzy';
import { isCatalogOrCodeLike, normalizeSearchInput, parseNaturalLanguageQuery } from '@/lib/product-search-query';
import { expandSearchToken, getStaticFuzzyDictionary } from '@/lib/product-search-synonyms';

describe('natural-language search query parser', () => {
  it('normalizes fullwidth characters, trademarks, and excess whitespace', () => {
    expect(normalizeSearchInput('　Ｇｉｂｃｏ™　５００ｍｌ　胎牛血清®  ')).toBe('Gibco 500ml 胎牛血清');
  });

  it('protects catalog codes, CAS numbers, and measurement specs while allowing CJK splitting', () => {
    expect(isCatalogOrCodeLike('A5256701')).toBe(true);
    expect(isCatalogOrCodeLike('67-68-5')).toBe(true);
    expect(isCatalogOrCodeLike('500ml')).toBe(true);
    expect(isCatalogOrCodeLike('p53')).toBe(true);
    expect(isCatalogOrCodeLike('15ml离心管')).toBe(false);
    expect(isCatalogOrCodeLike('96孔板')).toBe(false);
  });

  it.each([
    ['gbico血清', ['gbico', '血清']],
    ['gibco的巴西血清', ['gibco', '巴西', '血清']],
    ['巴西胎牛血清', ['巴西', '胎牛血清']],
    ['巴西血清', ['巴西', '血清']],
    ['养细胞用的血清', ['养细胞', '血清']],
    ['做wb用的p53抗体', ['wb', 'p53', '抗体']],
    ['测蛋白浓度的试剂盒', ['测蛋白浓度', '试剂盒']],
    ['15ml离心管', ['15ml', '离心管']],
    ['羊抗兔二抗', ['山羊', '兔', '二抗']],
    ['96孔板', ['96孔', '培养板']],
    ['A5256701', ['A5256701']],
    ['67-68-5', ['67-68-5']],
  ])('parses "%s" into tokens %j', (input, expectedTokens) => {
    const parsed = parseNaturalLanguageQuery(input);
    expect(parsed.tokens.map((token) => token.normalized)).toEqual(expectedTokens);
  });

  it('strips conversational filler and keeps fallback token for stopword-only input', () => {
    const conversational = parseNaturalLanguageQuery('请问有没有gibco的胎牛血清现货');
    expect(conversational.preferInStock).toBe(true);
    expect(conversational.tokens.map((token) => token.normalized)).toEqual(['gibco', '胎牛血清']);

    const stopwordOnly = parseNaturalLanguageQuery('的');
    expect(stopwordOnly.tokens.map((token) => token.normalized)).toEqual(['的']);
  });

  it('expands synonyms and formatting variants within bounded limits', () => {
    expect(expandSearchToken('FBS')).toEqual(expect.arrayContaining(['FBS', '胎牛血清', '血清']));
    expect(expandSearchToken('赛默飞')).toEqual(expect.arrayContaining(['赛默飞', 'Thermo Fisher']));
    expect(expandSearchToken('15ml')).toEqual(expect.arrayContaining(['15ml', '15 ml']));
    expect(expandSearchToken('cck8')).toEqual(expect.arrayContaining(['cck8', 'CCK-8', '细胞增殖']));
    expect(expandSearchToken('FBS').length).toBeLessThanOrEqual(6);
  });
});

describe('dictionary fuzzy spell correction', () => {
  const dictionary = getStaticFuzzyDictionary();

  it('computes Damerau-Levenshtein distance with single-cost adjacent transpositions', () => {
    expect(damerauLevenshtein('gbico', 'gibco')).toBe(1);
    expect(damerauLevenshtein('abcm', 'abcam')).toBe(1);
    expect(damerauLevenshtein('sgima', 'sigma')).toBe(1);
  });

  it('corrects brand typos while preserving CJK tokens', () => {
    const parsed = parseNaturalLanguageQuery('gbico血清');
    const result = correctSearchTokens(parsed.tokens, dictionary);
    expect(result.changed).toBe(true);
    expect(result.corrections).toEqual([{ from: 'gbico', to: 'Gibco' }]);
    expect(result.correctedTokens.map((token) => token.normalized)).toEqual(['Gibco', '血清']);

    const abcam = correctSearchTokens(parseNaturalLanguageQuery('abcm').tokens, dictionary);
    expect(abcam.corrections).toEqual([{ from: 'abcm', to: 'Abcam' }]);

    const sigma = correctSearchTokens(parseNaturalLanguageQuery('sgima').tokens, dictionary);
    expect(sigma.corrections).toEqual([{ from: 'sgima', to: 'Sigma' }]);
  });

  it('never rewrites short abbreviations, catalog codes, or CAS numbers', () => {
    for (const protectedQuery of ['AKT', 'ERK', 'CD4', 'A5256701', '67-68-5']) {
      const parsed = parseNaturalLanguageQuery(protectedQuery);
      const result = correctSearchTokens(parsed.tokens, dictionary);
      expect(result.changed).toBe(false);
      expect(result.correctedTokens.map((token) => token.normalized)).toEqual([protectedQuery]);
    }
  });
});
