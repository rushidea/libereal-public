import { describe, expect, it, vi } from 'vitest';
import {
  getProductDocumentLinks,
  getSafeProductDocumentUrl,
  groupProductAttributes,
  parseProductAttributeTable,
  splitProductAliases,
} from '@/lib/product-detail-content';
import { buildProductSearchWhere } from '@/lib/product-search';
import type { ProductAttributeItem } from '@/types/Product';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

describe('product aliases', () => {
  it('adds trimmed aliases to the product keyword search alternatives', () => {
    expect(buildProductSearchWhere({ keyword: '  示例别名甲  ', category: '示例类别' })).toMatchObject({
      category: '示例类别',
      AND: [{ OR: expect.arrayContaining([
        { name: { contains: '示例别名甲' } },
        { aliases: { contains: '示例别名甲' } },
      ]) }],
    });
    expect(buildProductSearchWhere({ keyword: '  ' }).AND).toBeUndefined();
  });

  it('trims and deduplicates aliases across both forms of commas and semicolons', () => {
    expect(splitProductAliases(' 示例甲, 示例乙；示例甲，示例丙; ；')).toEqual(['示例甲', '示例乙', '示例丙']);
    expect(splitProductAliases(null)).toEqual([]);
  });
});

function attribute(id: string, label: string, value: string, unit?: string): ProductAttributeItem {
  return { id, key: id, label, value, unit };
}

describe('product technical attributes', () => {
  it('groups by the first delimiter and merges matching fields while preserving the input order', () => {
    const groups = groupProductAttributes([
      attribute('a', ' 测量 :: 范围::起点 ', ' 2 ', ' cm '),
      attribute('b', '颜色', '蓝'),
      attribute('c', '测量::范围::起点', '2', 'cm'),
      attribute('d', '测量::范围::起点', '2', 'mm'),
      attribute('e', '测量::范围::起点', '5', 'cm'),
      attribute('f', '测量::', '第一行\n第二行'),
      attribute('g', ':: 形状', '方形'),
      attribute('h', '忽略::空白项', '   '),
    ]);

    expect(groups.map(({ name }) => name)).toEqual(['测量', '更多技术参数']);
    expect(groups[0].fields).toEqual([
      { label: '范围::起点', values: [
        { id: 'a', value: '2', unit: 'cm' },
        { id: 'd', value: '2', unit: 'mm' },
        { id: 'e', value: '5', unit: 'cm' },
      ] },
      { label: '', values: [{ id: 'f', value: '第一行\n第二行', unit: undefined }] },
    ]);
    expect(groups[1].fields.map(({ label }) => label)).toEqual(['颜色', '形状']);
  });

  it('localizes known labels and collects custom columns across every object row', () => {
    expect(parseProductAttributeTable(`[
      {"application":"示例测试","species":"示例类别","dilution":"1:4","notes":"示例备注"},
      {"application":"示例另测","自定义":0,"constructor":false}
    ]`)).toEqual({
      columns: [
        { key: 'application', label: '应用' },
        { key: 'species', label: '物种' },
        { key: 'dilution', label: '稀释比例' },
        { key: 'notes', label: '备注' },
        { key: '自定义', label: '自定义' },
        { key: 'constructor', label: 'constructor' },
      ],
      rows: [
        ['示例测试', '示例类别', '1:4', '示例备注', '—', '—'],
        ['示例另测', '—', '—', '—', '0', 'false'],
      ],
    });
  });

  it('keeps an empty object row in the structured layout', () => {
    expect(parseProductAttributeTable('[{}]')).toEqual({
      columns: [{ key: '', label: '值' }],
      rows: [['—']],
    });
  });

  it.each(['说明文字', '[]', '{}', '[null]', '[[]]', '[{}, 1]', '[{]'])('keeps %s as plain text', (value) => {
    expect(parseProductAttributeTable(value)).toBeNull();
  });
});

describe('product document links', () => {
  it.each([
    '/manual.pdf',
    '//example.invalid/manual.pdf',
    'javascript:void(0)',
    'data:text/plain,example',
    'ftp://example.invalid/manual.pdf',
    'https:example.invalid/manual.pdf',
    'https:///example.invalid/manual.pdf',
    'https://',
    'https://user@example.invalid/manual.pdf',
  ])('rejects %s as a document URL', (url) => {
    expect(getSafeProductDocumentUrl(url)).toBeNull();
  });

  it('lists valid datasheets and manuals with a title or localized fallback', () => {
    expect(getProductDocumentLinks([
      { id: 'a', type: 'datasheet', title: ' 示例数据表 ', url: 'https://example.invalid/data.pdf' },
      { id: 'b', type: 'manual', title: '  ', url: ' http://example.invalid/manual.pdf ' },
      { id: 'c', type: 'manual', title: '示例文档', url: '/manual.pdf' },
      { id: 'd', type: 'other', title: '示例附件', url: 'https://example.invalid/other.pdf' },
      { id: 'e', type: 'datasheet', title: '', url: 'https://example.invalid/extra.pdf' },
    ])).toEqual([
      { id: 'a', label: '示例数据表', href: 'https://example.invalid/data.pdf' },
      { id: 'b', label: '使用说明书', href: 'http://example.invalid/manual.pdf' },
      { id: 'e', label: '产品数据表', href: 'https://example.invalid/extra.pdf' },
    ]);
  });
});
