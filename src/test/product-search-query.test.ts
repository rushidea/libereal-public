import { describe, expect, it } from 'vitest';
import { correctSearchTokens, damerauLevenshtein } from '@/lib/product-search-fuzzy';
import { formatValidatedCasFromDigits, isCatalogOrCodeLike, normalizeSearchInput, parseNaturalLanguageQuery } from '@/lib/product-search-query';
import { expandSearchToken, getStaticFuzzyDictionary } from '@/lib/product-search-synonyms';

describe('natural-language search query parser', () => {
  it('normalizes fullwidth characters, Unicode dashes, trademarks, and excess whitespace', () => {
    expect(normalizeSearchInput('　Ｇｉｂｃｏ™　５００ｍｌ　６７–６８—５®  ')).toBe('Gibco 500ml 67-68-5');
  });

  it('normalizes Unicode subscripts and superscripts to ASCII while still stripping trademark glyphs', () => {
    expect(normalizeSearchInput('H₂O₂')).toBe('H2O2');
    expect(normalizeSearchInput('C₅H₅N')).toBe('C5H5N');
    expect(normalizeSearchInput('甲醇-d₄')).toBe('甲醇-d4');
    expect(normalizeSearchInput('MPP⁺碘化物')).toBe('MPP+碘化物');
    expect(normalizeSearchInput('1.7 cm²/well')).toBe('1.7 cm2/well');
    expect(normalizeSearchInput('PhosSTOP™')).toBe('PhosSTOP');
    expect(normalizeSearchInput('Millicell® EZ玻片，4孔')).toBe('Millicell EZ玻片,4孔');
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
    ['CAS:67-68-5', ['67-68-5']],
    ['CAS号：67-68-5', ['67-68-5']],
    ['67–68–5', ['67-68-5']],
    ['67 68 5', ['67-68-5']],
    ['000067-68-5', ['67-68-5']],
    ['CD4', ['CD4']],
    ['CD-4', ['CD4']],
    ['CD 4', ['CD4']],
    ['cd4抗体', ['CD4', '抗体']],
    ['小鼠CD4', ['小鼠', 'CD4']],
    ['CD 11b', ['CD11b']],
    ['#9101', ['9101']],
    ['CST#9101', ['CST', '9101']],
    ['货号:A5256701', ['A5256701']],
    ['ab 16667', ['ab16667']],
    ['ab-16667', ['ab-16667']],
    ['A5256-701', ['A5256-701']],
    ['TNF alpha', ['TNF-α']],
    ['IL-1 beta', ['IL-1β']],
    ['NF kappa B', ['NF-κB']],
    ['beta actin', ['beta-actin']],
    ['马铃薯葡萄糖培养基', ['马铃薯葡萄糖', '培养基']],
    ['马铃薯葡萄糖琼脂', ['马铃薯葡萄糖', '琼脂']],
    ['马铃薯葡萄糖水', ['马铃薯葡萄糖水']],
    ['伊红美蓝琼脂', ['伊红美蓝', '琼脂']],
    ['沙氏葡萄糖琼脂', ['沙氏葡萄糖琼脂']],
  ])('parses "%s" into tokens %j', (input, expectedTokens) => {
    const parsed = parseNaturalLanguageQuery(input);
    expect(parsed.tokens.map((token) => token.normalized)).toEqual(expectedTokens);
  });

  it('validates CAS check-digit strictly for compact digit strings', () => {
    expect(formatValidatedCasFromDigits('67685')).toBe('67-68-5');
    expect(formatValidatedCasFromDigits('10296010')).toBeNull();

    const casDigits = parseNaturalLanguageQuery('67685');
    expect(casDigits.tokens[0]).toMatchObject({
      normalized: '67685',
      casCanonical: '67-68-5',
      variants: expect.arrayContaining(['67685', '67-68-5']),
    });
  });

  it('strips conversational filler and keeps fallback token for stopword-only input', () => {
    const conversational = parseNaturalLanguageQuery('请问有没有gibco的胎牛血清现货');
    expect(conversational.preferInStock).toBe(true);
    expect(conversational.tokens.map((token) => token.normalized)).toEqual(['gibco', '胎牛血清']);

    const stopwordOnly = parseNaturalLanguageQuery('的');
    expect(stopwordOnly.tokens.map((token) => token.normalized)).toEqual(['的']);
  });

  it('keeps one-way concept expansions downward-only without polluting specific targets', () => {
    expect(expandSearchToken('内参')).toEqual(expect.arrayContaining(['内参', 'GAPDH', 'Actin', 'Tubulin']));
    expect(expandSearchToken('GAPDH')).toEqual(['GAPDH']);
    expect(expandSearchToken('DMEM')).toEqual(['DMEM']);
    expect(expandSearchToken('BCA')).toEqual(['BCA']);
    expect(expandSearchToken('PVDF')).toEqual(['PVDF']);

    expect(expandSearchToken('FBS')).toEqual(expect.arrayContaining(['FBS', '胎牛血清']));
    expect(expandSearchToken('赛默飞')).toEqual(expect.arrayContaining(['赛默飞', 'Thermo Fisher']));
    expect(expandSearchToken('15ml')).toEqual(expect.arrayContaining(['15ml', '15 ml']));
    expect(expandSearchToken('cck8')).toEqual(expect.arrayContaining(['cck8', 'CCK-8']));
    expect(expandSearchToken('β-actin')).toEqual(expect.arrayContaining(['β-actin', 'beta-actin']));
    expect(expandSearchToken('PD-L1')).toEqual(expect.arrayContaining(['PD-L1', 'PDL1', 'CD274']));
    expect(expandSearchToken('TNF-α')).toEqual(expect.arrayContaining(['TNF-α', 'TNF alpha', 'TNFa']));
    expect(expandSearchToken('A5256-701')).toEqual(expect.arrayContaining(['A5256-701', 'A5256701']));
    expect(expandSearchToken('PDA')).toEqual(expect.arrayContaining(['PDA', '马铃薯葡萄糖', 'Potato Dextrose']));
    expect(expandSearchToken('重组蛋白')).toEqual(expect.arrayContaining(['重组蛋白', 'Recombinant Protein']));
    expect(expandSearchToken('抑制剂')).toEqual(expect.arrayContaining(['抑制剂', 'Inhibitor']));
    expect(expandSearchToken('琼脂糖')).toEqual(expect.arrayContaining(['琼脂糖', 'Agarose']));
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
    for (const protectedQuery of ['AKT', 'ERK', 'CD4', 'PDA', 'PCA', 'SDA', 'LB', 'A5256701', '67-68-5']) {
      const parsed = parseNaturalLanguageQuery(protectedQuery);
      const result = correctSearchTokens(parsed.tokens, dictionary);
      expect(result.changed).toBe(false);
      expect(result.correctedTokens.map((token) => token.normalized)).toEqual([protectedQuery]);
    }
  });
});
