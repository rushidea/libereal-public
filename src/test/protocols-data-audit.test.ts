import { describe, expect, it } from 'vitest';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { buffers } from '@/data/buffers-detail';
import { bufferCategories, bufferSummaries } from '@/data/buffers-summary';
import { PROTOCOL_GROUPS } from '@/data/protocol-groups';
import { protocols } from '@/data/protocols-detail';
import { protocolCategories, protocolSummaries } from '@/data/protocols-summary';
import { parseProtocolSteps, scaleBufferAmount } from '@/lib/protocol-steps';

describe('protocol step parser & buffer scaler', () => {
  it('filters blank lines, extracts section headings, and numbers only actionable steps', () => {
    const parsed = parseProtocolSteps([
      '【准备阶段】',
      '步骤一：清洗细胞',
      '',
      '  ',
      '【处理阶段】',
      '步骤二：加入试剂',
      '【无步骤空尾段】',
    ]);

    expect(parsed.totalSteps).toBe(2);
    expect(parsed.sections).toEqual([
      {
        title: '准备阶段',
        items: [{ index: 1, text: '步骤一：清洗细胞' }],
      },
      {
        title: '处理阶段',
        items: [{ index: 2, text: '步骤二：加入试剂' }],
      },
    ]);
  });

  it('scales numeric buffer amounts cleanly without altering volume targets', () => {
    expect(scaleBufferAmount('8 g', 1)).toBe('8 g');
    expect(scaleBufferAmount('8 g', 5)).toBe('40 g');
    expect(scaleBufferAmount('0.272 g', 10)).toBe('2.72 g');
    expect(scaleBufferAmount('1%', 2)).toBe('2%');
    expect(scaleBufferAmount('4.84 g', 50)).toBe('242 g');
    expect(scaleBufferAmount('定容至 1 L', 10)).toBe('定容至 1 L');
    expect(scaleBufferAmount('临用前加入', 2)).toBe('临用前加入');
  });
});

describe('protocols data integrity and scientific audit', () => {
  it('expands library to 45 unique protocols synced 1:1 with summaries and category counts', () => {
    expect(protocols).toHaveLength(45);
    expect(protocolSummaries).toHaveLength(45);

    const detailIds = protocols.map((p) => p.id);
    const summaryIds = protocolSummaries.map((p) => p.id);
    expect(new Set(detailIds).size).toBe(45);
    expect(summaryIds).toEqual(detailIds);

    for (const detail of protocols) {
      const summary = protocolSummaries.find((s) => s.id === detail.id);
      expect(summary).toBeDefined();
      expect(summary?.title).toBe(detail.title);
      expect(summary?.category).toBe(detail.category);
      expect(summary?.difficulty).toBe(detail.difficulty);
      expect(summary?.duration).toBe(detail.duration);
      expect(summary?.description).toBe(detail.description);
    }

    const totalCategory = protocolCategories.find((c) => c.name === '全部');
    expect(totalCategory?.count).toBe(45);

    const categoryNames = new Set(protocolCategories.map((c) => c.name));
    for (const p of protocols) {
      expect(categoryNames.has(p.category)).toBe(true);
    }
    for (const cat of protocolCategories) {
      if (cat.name === '全部') continue;
      const actualCount = protocols.filter((p) => p.category === cat.name).length;
      expect(cat.count).toBe(actualCount);
    }
  });

  it('ensures every protocol has actionable steps, tips, communityTips, and no known typos or errors', () => {
    const serialized = JSON.stringify(protocols) + JSON.stringify(protocolSummaries);
    expect(serialized).not.toContain('転录因子');
    expect(serialized).not.toContain('选择性问题探针');
    expect(serialized).not.toContain('Codecelled');
    expect(serialized).not.toContain('**');

    for (const protocol of protocols) {
      const parsed = parseProtocolSteps(protocol.steps);
      expect(parsed.totalSteps).toBeGreaterThanOrEqual(2);
      expect(protocol.tips.length).toBeGreaterThanOrEqual(2);
      expect(protocol.communityTips?.length ?? 0).toBeGreaterThanOrEqual(1);
    }

    const elispot = protocols.find((p) => p.id === 'elispot');
    expect(elispot?.tips.join(' ')).not.toContain('FISH');
    expect(elispot?.tips.join(' ')).not.toContain('SSC 梯度');

    const fish = protocols.find((p) => p.id === 'fish');
    expect(fish?.tips.join(' ')).toContain('SSC');

    const lncCapture = protocols.find((p) => p.id === 'lncrna-interaction-capture');
    const chirpMsSection = lncCapture?.steps.find((s) => s.includes('ChIRP-MS') && s.includes('Trypsin'))
      ?? lncCapture?.steps.find((s) => s.includes('Trypsin'));
    expect(chirpMsSection).toBeDefined();
    expect(chirpMsSection).toContain('严禁');

    const immuneIso = protocols.find((p) => p.id === 'immune-cell-isolation');
    const percollStep = immuneIso?.steps.find((s) => s.includes('100% 等渗 Percoll'));
    expect(percollStep).toContain('9 份 Percoll 原液 + 1 份 10× PBS');

    const chip = protocols.find((p) => p.id === 'chip-seq');
    const chipLysis = chip?.steps.find((s) => s.includes('细胞核裂解'));
    expect(chipLysis).toContain('蛋白酶抑制剂');
    expect(chipLysis).not.toContain('RNase 抑制剂');

    const dualLuc = protocols.find((p) => p.id === 'dual-luciferase-reporter');
    const lastStep = dualLuc?.steps[dualLuc.steps.length - 1] ?? '';
    expect(lastStep).not.toMatch(/^【.+】$/);
  });
});

describe('buffers data integrity and chemical audit', () => {
  it('expands buffers to 34 unique recipes synced with summaries and categories', () => {
    expect(buffers).toHaveLength(34);
    expect(bufferSummaries).toHaveLength(34);

    const detailIds = buffers.map((b) => b.id);
    const summaryIds = bufferSummaries.map((b) => b.id);
    expect(new Set(detailIds).size).toBe(34);
    expect(summaryIds).toEqual(detailIds);

    const totalCategory = bufferCategories.find((c) => c.name === '全部');
    expect(totalCategory?.count).toBe(34);

    const categoryNames = new Set(bufferCategories.map((c) => c.name));
    for (const b of buffers) {
      expect(categoryNames.has(b.category)).toBe(true);
      expect(b.components.length).toBeGreaterThanOrEqual(2);
      expect(b.preparation.length).toBeGreaterThanOrEqual(2);
      expect(b.notes?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(b.communityTips?.length ?? 0).toBeGreaterThanOrEqual(1);
    }
    for (const cat of bufferCategories) {
      if (cat.name === '全部') continue;
      const actualCount = buffers.filter((b) => b.category === cat.name).length;
      expect(cat.count).toBe(actualCount);
    }
  });

  it('verifies critical stoichiometry and formulation fixes across audited buffers', () => {
    const serializedBuffers = JSON.stringify(buffers);
    expect(serializedBuffers).not.toContain('**');

    const byId = new Map(buffers.map((b) => [b.id, b]));

    const tbst = byId.get('tbst');
    expect(tbst?.components.find((c) => c.name.includes('NaCl'))?.amount).toBe('8 g');
    expect(tbst?.components.find((c) => c.name.includes('Tris-base'))?.amount).toBe('2.42 g');

    const tae = byId.get('tae');
    expect(tae?.components.find((c) => c.name.includes('Tris-base'))?.amount).toBe('4.84 g');
    expect(tae?.concentrationMultipliers).toEqual([1, 50]);

    const tbe = byId.get('tbe');
    expect(tbe?.components.find((c) => c.name.includes('Tris-base'))?.amount).toBe('10.8 g');
    expect(tbe?.components.find((c) => c.name.includes('硼酸'))?.amount).toBe('5.5 g');

    const bradford = byId.get('coomassie');
    expect(bradford?.components.some((c) => c.name.includes('磷酸'))).toBe(true);
    expect(bradford?.components.some((c) => c.name.includes('冰醋酸'))).toBe(false);

    const gelDye = byId.get('coomassie-gel');
    expect(gelDye?.components.find((c) => c.name.includes('去离子水'))?.amount).toContain('450 mL');

    const hepes = byId.get('hepes-buffer');
    expect(hepes?.components.find((c) => c.name.includes('HEPES'))?.amount).toBe('5.96 g');

    const naac = byId.get('hac-buffer');
    expect(naac?.name).toContain('醋酸钠');
    expect(naac?.components.some((c) => c.name.includes('Tris-base'))).toBe(false);

    const borate = byId.get('borate-buffer');
    expect(borate?.notes?.join(' ')).not.toContain('TBE 缓冲能力');

    const lysis = byId.get('lysis-buffer');
    expect(lysis?.components.some((c) => c.name === 'SDS')).toBe(false);
    expect(lysis?.components.some((c) => c.name.includes('脱氧胆酸钠'))).toBe(false);
  });

  it('keeps shared protocol groups and buffer categories completely aligned with data', () => {
    const groupedCategories = PROTOCOL_GROUPS.flatMap((group) => [...group.categories]);
    expect(new Set(groupedCategories).size).toBe(groupedCategories.length);

    const protocolCategorySet = new Set(protocols.map((p) => p.category));
    expect(new Set(groupedCategories)).toEqual(protocolCategorySet);

    const actualBufferCategoryOrder = bufferCategories
      .filter((c) => c.name !== '全部')
      .map((c) => c.name);
    expect(actualBufferCategoryOrder).toEqual([...BUFFER_CATEGORY_ORDER]);
  });
});
