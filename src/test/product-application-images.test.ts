import { describe, expect, it } from 'vitest';
import {
  APPLICATION_FALLBACK_FAMILIES,
  deriveApplicationImageContext,
  formatApplicationImageBadgeLabel,
  isSameApplicationOrFamily,
  resolveProductImageForContext,
} from '@/lib/product-application-images';
import type { ProductImageItem } from '@/types/Product';

const applications = [
  ['WB', 'Western Blot', 'WB'],
  ['Simple Western', 'simple western', 'Simple Western'],
  ['IHC-P', 'Immunohistochemistry (Paraffin)', 'IHC-P'],
  ['IHC-Fr', 'Immunohistochemistry (Frozen)', 'IHC-Fr'],
  ['IHC', 'Immunohistochemistry', 'IHC'],
  ['mIHC', 'Multiplex IHC', 'mIHC'],
  ['IF/ICC', 'Immunofluorescence', 'IF/ICC'],
  ['IF/ICC', 'Immunocytochemistry/Immunofluorescence', 'IF/ICC'],
  ['IF/ICC', 'Immunocytochemistry', 'IF/ICC'],
  ['eCLIP', 'eclip', 'eCLIP'],
  ['Flow Cytometry', 'FACS', '流式'],
  ['IP', 'Immunoprecipitation', 'IP'],
  ['ChIP', 'Chromatin IP', 'ChIP'],
  ['ChIP-seq', 'Chromatin IP-seq', 'ChIP-seq'],
  ['CUT&RUN', 'ChIC/CUT&RUN-seq', 'CUT&RUN'],
  ['CUT&Tag', 'CUT&Tag-seq', 'CUT&Tag'],
  ['ELISA', 'Sandwich ELISA', 'ELISA'],
  ['Dot Blot', 'DNA Dot Blot', 'Dot Blot'],
  ['Functional Studies', 'FuncS', '功能实验'],
  ['Mass Spectrometry', 'Mass Spec', '质谱'],
  ['Peptide Array', 'PepArr', '肽芯片'],
  ['Single Cell Analysis', 'single cell analysis', '单细胞分析'],
] as const;

const imageUrl = '/images/synthetic/default.webp';

function image(name: string, application?: string | null, sortOrder?: number): ProductImageItem {
  return { url: `/images/synthetic/${name}.webp`, application, sortOrder };
}

describe('deriveApplicationImageContext', () => {
  it('normalizes explicit selections, deduplicates them, and preserves their order and compound tokens', () => {
    expect(deriveApplicationImageContext({
      applications: ['facs', 'Western Blot', 'ICC/IF', 'flow cytometry', ' WB ', 'unknown'],
      subcategory: 'ChIP和IP抗体',
      keyword: 'ELISA',
    })).toEqual(['Flow Cytometry', 'WB', 'IF/ICC']);
  });

  it.each([
    ['WB抗体', ['WB']],
    ['流式抗体', ['Flow Cytometry']],
    ['IHC和成像抗体', ['IHC-P', 'IHC', 'IF/ICC', 'IHC-Fr', 'mIHC']],
    ['ChIP和IP抗体', ['ChIP', 'IP']],
  ] as const)('uses the application order for %s ahead of keyword intent', (subcategory, expected) => {
    expect(deriveApplicationImageContext({ applications: [], subcategory, keyword: 'ELISA' })).toEqual(expected);
  });

  it.each(applications)('recognizes the canonical keyword %s', (application) => {
    expect(deriveApplicationImageContext({ keyword: `抗体 (${application.toLowerCase()})` })).toEqual([application]);
  });

  it.each([
    ['抗体流式检测', ['Flow Cytometry']],
    ['免疫荧光染色', ['IF/ICC']],
    ['石蜡切片', ['IHC-P']],
    ['Flow or FACS', ['Flow Cytometry']],
    ['Western   Blot, then WB and IHC-Fr', ['WB', 'IHC-Fr']],
    ['ＷＢ，ＥＬＩＳＡ', ['WB', 'ELISA']],
    ['ICC/IF; IHC-P; ChIP-seq; Simple Western; IP; eCLIP', ['IF/ICC', 'IHC-P', 'ChIP-seq', 'Simple Western', 'IP', 'eCLIP']],
  ] as const)('extracts standalone applications from %s in query order', (keyword, expected) => {
    expect(deriveApplicationImageContext({ subcategory: '标签抗体', keyword })).toEqual(expected);
  });

  it.each([
    'workflow microfiber shipping microchip',
    'SYNWB42 SYN-IHC-P123 ABC_IP_42 ELISA2',
    'WB-123 SYN-WB SYN.IF.42 SYN-Flow-02',
    'myCUT&RUN myICC/IF ICC/IF2 preChIP-seq',
    '',
  ])('ignores unrelated words and catalog fragments in %j', (keyword) => {
    expect(deriveApplicationImageContext({ keyword })).toEqual([]);
  });

  it('uses keyword intent when explicit selections normalize to an empty list', () => {
    expect(deriveApplicationImageContext({ applications: ['', 'unknown'], keyword: 'FACS' })).toEqual(['Flow Cytometry']);
  });
});

describe('application image matching', () => {
  it.each(applications)('resolves %s from aliases and formats its badge', (application, alias, label) => {
    const validation = image('validation', alias);
    expect(resolveProductImageForContext({ imageUrl, images: [validation] }, { applications: [application] })).toEqual({
      displayImageUrl: validation.url, displayImageApplication: application, matched: 'exact',
    });
    expect(formatApplicationImageBadgeLabel(application)).toBe(label);
    expect(formatApplicationImageBadgeLabel(alias)).toBe(label);
    expect(isSameApplicationOrFamily(application, alias)).toBe(true);
  });

  it('prefers earlier exact selections and tries every exact selection before a family match', () => {
    const western = image('simple-western', 'Simple Western', -5);
    const flow = image('flow', 'Flow Cytometry', 0);
    const wb = image('wb', 'WB', 5);
    const context = { applications: ['WB', 'FACS'] };

    expect(resolveProductImageForContext({ images: [western, flow, wb] }, context)).toMatchObject({
      displayImageUrl: wb.url, matched: 'exact',
    });
    expect(resolveProductImageForContext({ images: [western, flow] }, context)).toMatchObject({
      displayImageUrl: flow.url, matched: 'exact',
    });
  });

  it('prefers non-packshot matches, then ascending sort order with stable ties', () => {
    const packshot = { ...image('packshot', 'WB', -10), kind: 'packshot' };
    const late = image('late', 'WB', 5);
    const first = { ...image('first', 'WB'), kind: 'gallery' };
    const tied = { ...image('tied', 'WB', 0), kind: 'validation' };
    const images = Object.freeze([late, packshot, first, tied]);

    expect(resolveProductImageForContext({ images }, { applications: ['WB'] })).toMatchObject({
      displayImageUrl: first.url, matched: 'exact',
    });
    expect(resolveProductImageForContext({ images: [packshot] }, { applications: ['WB'] })).toMatchObject({
      displayImageUrl: packshot.url, matched: 'exact',
    });
  });

  it.each(Object.entries({
    WB: ['Simple Western'],
    'Simple Western': ['WB'],
    'IHC-P': ['IHC', 'mIHC', 'IHC-Fr'],
    'IHC-Fr': ['IHC', 'IHC-P', 'mIHC'],
    IHC: ['IHC-P', 'IHC-Fr', 'mIHC'],
    mIHC: ['IHC-P', 'IHC', 'IHC-Fr'],
    ChIP: ['ChIP-seq', 'CUT&RUN', 'CUT&Tag'],
    'ChIP-seq': ['ChIP', 'CUT&RUN', 'CUT&Tag'],
    'CUT&RUN': ['ChIP', 'CUT&Tag', 'ChIP-seq'],
    'CUT&Tag': ['ChIP', 'CUT&RUN', 'ChIP-seq'],
  }))('uses the ordered family for %s ahead of image sort order', (target, family) => {
    expect(APPLICATION_FALLBACK_FAMILIES[target]).toEqual(family);
    const images = family.map((application, index) => image(`family-${index}`, application, -index));
    for (const [index, candidate] of images.entries()) {
      expect(isSameApplicationOrFamily(candidate.application, target)).toBe(true);
      expect(resolveProductImageForContext({ images: images.slice(index) }, { applications: [target] })).toEqual({
        displayImageUrl: candidate.url, displayImageApplication: candidate.application, matched: 'family',
      });
    }
  });

  it('matches unified IF/ICC images directly and honors application order ahead of families', () => {
    const ifPackshot = { ...image('if-packshot', 'IF', -10), kind: 'packshot' };
    const ifValidation = image('if', 'IF', 5);
    const western = image('western', 'Simple Western', -5);
    const images = [western, ifPackshot, ifValidation];

    expect(resolveProductImageForContext({ images }, { applications: ['ICC/IF', 'WB'] })).toEqual({
      displayImageUrl: ifValidation.url, displayImageApplication: 'IF/ICC', matched: 'exact',
    });
    expect(resolveProductImageForContext({ images }, { applications: ['WB', 'ICC/IF'] })).toEqual({
      displayImageUrl: ifValidation.url, displayImageApplication: 'IF/ICC', matched: 'exact',
    });
  });

  it.each([
    ['WB', 'Simple Western'],
    ['IHC-P', 'IHC-Fr', 'IHC', 'mIHC'],
    ['IF/ICC'],
    ['ChIP', 'ChIP-seq', 'CUT&RUN', 'CUT&Tag'],
    ['eCLIP'],
    ['Flow Cytometry'], ['IP'], ['ELISA'], ['Dot Blot'], ['Functional Studies'],
    ['Mass Spectrometry'], ['Peptide Array'], ['Single Cell Analysis'],
  ].map((group) => [group.join(', '), group] as const))('isolates %s from every other modality', (_label, group) => {
    for (const target of group) {
      for (const [other] of applications) {
        if (group.includes(other)) continue;
        expect(isSameApplicationOrFamily(other, target)).toBe(false);
        expect(resolveProductImageForContext({ imageUrl, images: [image('other', other)] }, { applications: [target] })).toEqual({
          displayImageUrl: imageUrl, displayImageApplication: null, matched: 'fallback',
        });
      }
    }
  });

  it('handles missing applications and tokens outside the built-in families', () => {
    expect(isSameApplicationOrFamily(null, 'WB')).toBe(false);
    expect(isSameApplicationOrFamily(undefined, 'WB')).toBe(false);
    expect(isSameApplicationOrFamily('WB', 'unknown')).toBe(false);
    expect(isSameApplicationOrFamily('WB', 'constructor')).toBe(false);
    expect(formatApplicationImageBadgeLabel('Custom assay')).toBe('Custom assay');
  });
});

describe('application image fallback', () => {
  it('labels the primary fallback URL with its actual canonical application', () => {
    const flow = image('flow', 'FACS', 5);
    const images = [image('general', null, 0), flow];
    expect(resolveProductImageForContext({ imageUrl: flow.url, images }, { applications: ['WB'] })).toEqual({
      displayImageUrl: flow.url, displayImageApplication: 'Flow Cytometry', matched: 'fallback',
    });
    expect(resolveProductImageForContext({ imageUrl: flow.url, images }, {})).toEqual({
      displayImageUrl: flow.url, displayImageApplication: 'Flow Cytometry', matched: 'default',
    });
  });

  it('skips invalid URLs even for exact and family matches and labels the first valid fallback', () => {
    const ihc = image('ihc', 'IHC (Paraffin)', 1);
    const images = [
      image('later', 'IF', 5),
      { url: '//example.test/synthetic.webp', application: 'WB', sortOrder: -10 },
      { url: '/products/synthetic.webp', application: 'Simple Western', sortOrder: -9 },
      { url: 'http://example.test/synthetic.webp', application: 'WB', sortOrder: -8 },
      ihc,
    ];
    const product = { imageUrl: 'javascript:void(0)', images };
    expect(resolveProductImageForContext(product, { applications: ['WB'] })).toEqual({
      displayImageUrl: ihc.url, displayImageApplication: 'IHC-P', matched: 'fallback',
    });
    expect(resolveProductImageForContext(product, {})).toEqual({
      displayImageUrl: ihc.url, displayImageApplication: 'IHC-P', matched: 'default',
    });
  });

  it('leaves an untagged fallback unlabeled and disregards applicationRaw for matching', () => {
    const general = { ...image('general', null), applicationRaw: 'WB', kind: 'packshot' };
    expect(resolveProductImageForContext({ images: [general] }, { applications: ['WB'] })).toEqual({
      displayImageUrl: general.url, displayImageApplication: null, matched: 'fallback',
    });
  });

  it('passes through a valid legacy image URL without image rows and returns none without a valid URL', () => {
    expect(resolveProductImageForContext({ imageUrl }, {})).toEqual({
      displayImageUrl: imageUrl, displayImageApplication: null, matched: 'default',
    });
    expect(resolveProductImageForContext({ imageUrl, images: [] }, { keyword: 'WB' })).toEqual({
      displayImageUrl: imageUrl, displayImageApplication: null, matched: 'fallback',
    });
    expect(resolveProductImageForContext({ imageUrl: null }, {})).toEqual({ displayImageApplication: null, matched: 'none' });
    expect(resolveProductImageForContext({ images: [{ url: '', application: 'WB' }] }, { keyword: 'WB' })).toEqual({
      displayImageApplication: null, matched: 'none',
    });
  });
});
