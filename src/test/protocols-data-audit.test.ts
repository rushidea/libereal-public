import { describe, expect, it } from 'vitest';
import { BUFFER_CATEGORY_ORDER } from '@/data/buffer-categories';
import { buffers } from '@/data/buffers-detail';
import { bufferCategories, bufferSummaries, matchesBufferQuery } from '@/data/buffers-summary';
import {
  getApplicableProtocolsForBuffer,
  getRelatedBuffersForProtocol,
  getRelatedTrendsForProtocol,
  getWetLabLinksForResearchTrend,
} from '@/data/knowledge-cross-links';
import {
  PROTOCOL_CATEGORY_ORDER,
  PROTOCOL_DISCIPLINE_GROUPS,
  getDisciplineGroupForCategory,
} from '@/data/protocol-taxonomy';
import { protocols } from '@/data/protocols-detail';
import {
  matchesProtocolQuery,
  protocolCategories,
  protocolSummaries,
} from '@/data/protocols-summary';
import { researchTrendTopics } from '@/data/research-trends-navigation';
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
  it('expands library to 130 unique protocols synced 1:1 with summaries, 16 categories, and 5 discipline groups', () => {
    expect(protocols).toHaveLength(130);
    expect(protocolSummaries).toHaveLength(130);
    expect(PROTOCOL_CATEGORY_ORDER).toHaveLength(16);
    expect(PROTOCOL_DISCIPLINE_GROUPS).toHaveLength(5);

    const detailIds = protocols.map((p) => p.id);
    const summaryIds = protocolSummaries.map((p) => p.id);
    const detailIdSet = new Set(detailIds);
    expect(detailIdSet.size).toBe(130);
    expect(summaryIds).toEqual(detailIds);

    for (const detail of protocols) {
      const summary = protocolSummaries.find((s) => s.id === detail.id);
      expect(summary).toBeDefined();
      expect(summary?.title).toBe(detail.title);
      expect(summary?.category).toBe(detail.category);
      expect(summary?.difficulty).toBe(detail.difficulty);
      expect(summary?.duration).toBe(detail.duration);
      expect(summary?.description).toBe(detail.description);
      expect(summary?.aliases ?? []).toEqual(detail.aliases ?? []);
      expect((detail.aliases ?? []).length).toBeGreaterThanOrEqual(3);
    }

    const totalCategory = protocolCategories.find((c) => c.name === '全部');
    expect(totalCategory?.count).toBe(130);

    const categoryNames = new Set(protocolCategories.map((c) => c.name));
    for (const p of protocols) {
      expect(categoryNames.has(p.category)).toBe(true);
      expect(getDisciplineGroupForCategory(p.category)).toBeDefined();
    }
    for (const cat of protocolCategories) {
      if (cat.name === '全部') continue;
      const actualCount = protocols.filter((p) => p.category === cat.name).length;
      expect(actualCount).toBeGreaterThanOrEqual(1);
      expect(cat.count).toBe(actualCount);
    }

    // Verify every discipline group covers disjoint categories totaling 16 and valid featuredIds
    const groupedCategories = PROTOCOL_DISCIPLINE_GROUPS.flatMap((g) => [...g.categories]);
    expect(new Set(groupedCategories).size).toBe(16);
    for (const group of PROTOCOL_DISCIPLINE_GROUPS) {
      expect(group.featuredIds).toHaveLength(6);
      for (const featuredId of group.featuredIds) {
        expect(detailIdSet.has(featuredId)).toBe(true);
      }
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

    // Critical wet-lab redlines for newly expanded Batch 1 protocols
    for (const protocol of protocols) {
      const tail = protocol.steps[protocol.steps.length - 1]?.trim() ?? '';
      expect(tail, `${protocol.id} must not end with an empty stage heading`).not.toMatch(/^【.+】$/);
    }

    const saBetaGal = protocols.find((p) => p.id === 'cellular-senescence-sa-beta-gal');
    expect(JSON.stringify(saBetaGal)).toContain('6.0');
    expect(JSON.stringify(saBetaGal)).toMatch(/无\s*CO₂|非\s*CO₂|不含\s*CO₂|non-CO2/i);

    const seahorse = protocols.find((p) => p.id === 'seahorse-xf-ocr-ecar');
    expect(JSON.stringify(seahorse)).toMatch(/无\s*CO₂|非\s*CO₂|non-CO2/i);
    expect(JSON.stringify(seahorse)).toContain('FCCP');

    const myco = protocols.find((p) => p.id === 'mycoplasma-detection-elimination');
    expect(JSON.stringify(myco)).toMatch(/无双抗|无抗生素|停用抗生素|不含青霉素|无抗培养/);

    const phosphoWb = protocols.find((p) => p.id === 'phospho-western-blot');
    expect(JSON.stringify(phosphoWb)).toContain('BSA');
    expect(JSON.stringify(phosphoWb)).toContain('TBST');

    const blood = protocols.find((p) => p.id === 'rodent-blood-collection-processing');
    expect(JSON.stringify(blood)).toContain('肝素');
    expect(JSON.stringify(blood)).toContain('PCR');
  });

  it('matches protocol queries across Chinese/English aliases and domain abbreviations', () => {
    const cases: Array<[string, string[]]> = [
      ['支原体', ['mycoplasma-detection-elimination']],
      ['Seahorse', ['seahorse-xf-ocr-ecar']],
      ['OCR', ['seahorse-xf-ocr-ecar']],
      ['Biacore', ['spr-biacore-kinetics']],
      ['Octet', ['bli-octet-kinetics']],
      ['PROTAC', ['protac-molecular-glue-degradation']],
      ['AAV', ['aav-packaging-purification-titer']],
      ['LNP', ['lnp-mrna-encapsulation-qc']],
      ['斑马鱼', ['zebrafish-embryo-microinjection', 'zebrafish-larval-drug-imaging']],
      ['果蝇', ['drosophila-crosses-virgin-collection', 'drosophila-brain-gut-wholemount-if']],
      ['原生质体', ['plant-protoplast-peg-transformation']],
      ['CUT&Tag', ['cut-and-tag-assay']],
      ['ddPCR', ['ddpcr-crispr-diagnostics']],
    ];

    for (const [query, expectedIds] of cases) {
      const matchedIds = protocolSummaries
        .filter((p) => matchesProtocolQuery(p, query))
        .map((p) => p.id);
      for (const expectedId of expectedIds) {
        expect(matchedIds, `protocol query "${query}" should match ${expectedId}`).toContain(
          expectedId,
        );
      }
    }
  });
});

describe('buffers data integrity and chemical audit', () => {
  it('expands buffers to 72 unique recipes synced with summaries, aliases, and categories', () => {
    expect(buffers).toHaveLength(72);
    expect(bufferSummaries).toHaveLength(72);

    const detailIds = buffers.map((b) => b.id);
    const summaryIds = bufferSummaries.map((b) => b.id);
    expect(new Set(detailIds).size).toBe(72);
    expect(summaryIds).toEqual(detailIds);

    const totalCategory = bufferCategories.find((c) => c.name === '全部');
    expect(totalCategory?.count).toBe(72);

    const categoryNames = new Set(bufferCategories.map((c) => c.name));
    for (const b of buffers) {
      expect(categoryNames.has(b.category)).toBe(true);
      expect(b.components.length).toBeGreaterThanOrEqual(2);
      expect(b.preparation.length).toBeGreaterThanOrEqual(2);
      expect(b.notes?.length ?? 0).toBeGreaterThanOrEqual(2);
      expect(b.communityTips?.length ?? 0).toBeGreaterThanOrEqual(1);
      expect(b.aliases?.length ?? 0).toBeGreaterThanOrEqual(2);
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

    // Stoichiometry & safety audit for newly added high-frequency buffers
    const hbss = byId.get('hbss');
    expect(hbss?.name).toContain('含 Ca²⁺/Mg²⁺');
    expect(hbss?.components.some((c) => c.name.includes('CaCl₂'))).toBe(true);
    expect(hbss?.components.some((c) => c.name.includes('MgCl₂'))).toBe(true);
    expect(hbss?.components.some((c) => c.name.includes('MgSO₄'))).toBe(true);
    expect(hbss?.components.find((c) => c.name.includes('NaHCO₃'))?.amount).toBe('0.35 g');
    expect(hbss?.notes?.join(' ')).toContain('严禁高压灭菌');

    const hbssCmf = byId.get('hbss-ca-mg-free');
    expect(hbssCmf?.name).toContain('无 Ca²⁺/Mg²⁺');
    expect(hbssCmf?.components.some((c) => /CaCl₂|MgCl₂|MgSO₄/.test(c.name))).toBe(false);
    expect(hbssCmf?.notes?.join(' ')).toContain('严禁高压灭菌');

    const dpbs = byId.get('dpbs');
    expect(dpbs?.components.find((c) => c.name.includes('Na₂HPO₄'))?.amount).toBe('1.15 g');
    expect(dpbs?.concentrationMultipliers).toEqual([1, 10]);

    const ebss = byId.get('ebss');
    expect(ebss?.components.find((c) => c.name.includes('NaHCO₃'))?.amount).toBe('2.2 g');

    const mops = byId.get('mops-sds-running-buffer');
    expect(mops?.concentrationMultipliers).toEqual([1, 20]);
    expect(scaleBufferAmount(mops?.components.find((c) => c.name.includes('MOPS'))?.amount ?? '', 20)).toBe('209.2 g');

    const mes = byId.get('mes-sds-running-buffer');
    expect(mes?.concentrationMultipliers).toEqual([1, 20]);
    expect(scaleBufferAmount(mes?.components.find((c) => c.name.includes('MES'))?.amount ?? '', 20)).toBe('195.2 g');

    const edtaStock = byId.get('edta-stock');
    expect(edtaStock?.components.find((c) => c.name.includes('Na₂EDTA·2H₂O'))?.amount).toBe('186.1 g');
    expect(edtaStock?.components.some((c) => c.name.includes('NaOH'))).toBe(true);

    const ponceau = byId.get('ponceau-s');
    expect(ponceau?.components.find((c) => c.name.includes('Ponceau S'))?.amount).toBe('1 g');

    const caps = byId.get('caps-transfer-buffer');
    expect(caps?.concentrationMultipliers).toBeUndefined();
    expect(caps?.components.find((c) => c.name.includes('CAPS'))?.amount).toBe('2.21 g');

    const niNta = byId.get('ni-nta-purification-buffers');
    expect(niNta?.components.some((c) => c.name.includes('咪唑'))).toBe(true);
    expect(niNta?.notes?.join(' ')).toContain('严禁添加 EDTA');

    const acsf = byId.get('acsf-buffer');
    expect(acsf?.notes?.join(' ')).toContain('95% O₂ / 5% CO₂');

    const percoll = byId.get('isotonic-percoll');
    expect(percoll?.components.find((c) => c.name.includes('Percoll'))?.amount).toBe('90 mL');

    const collagenase = byId.get('collagenase-digestion-buffer');
    expect(collagenase?.components.some((c) => c.name.includes('含 Ca²⁺/Mg²⁺ 1× HBSS'))).toBe(true);
    expect(collagenase?.notes?.join(' ')).toContain('严禁使用无钙镁');

    // Stoichiometry & formulation audit for 12 new cross-disciplinary buffers
    const hbsEp = byId.get('hbs-ep-spr-buffer');
    expect(hbsEp?.concentrationMultipliers).toEqual([1, 10]);
    expect(hbsEp?.components.some((c) => c.name.includes('HEPES'))).toBe(true);

    const lnpCitrate = byId.get('lnp-citrate-buffer');
    expect(lnpCitrate?.name).toContain('pH 4.0');

    const msMedium = byId.get('ms-plant-medium');
    expect(JSON.stringify(msMedium)).toContain('KOH');

    const e3 = byId.get('zebrafish-e3-medium');
    expect(e3?.concentrationMultipliers).toEqual([1, 60]);
    expect(scaleBufferAmount(e3?.components.find((c) => c.name.includes('NaCl'))?.amount ?? '', 60)).toBe('17.52 g');
  });

  it('matches buffer queries across Chinese/English aliases and hyphenless variants', () => {
    const cases: Array<[string, string[]]> = [
      ['HBSS', ['hbss', 'hbss-ca-mg-free']],
      ['Hanks', ['hbss', 'hbss-ca-mg-free']],
      ['汉克斯', ['hbss', 'hbss-ca-mg-free']],
      ['无钙镁', ['hbss-ca-mg-free', 'dpbs']],
      ['DPBS', ['dpbs', 'pbs']],
      ['EBSS', ['ebss']],
      ['MOPS', ['mops-sds-running-buffer']],
      ['MES', ['mes-sds-running-buffer']],
      ['Ponceau', ['ponceau-s']],
      ['丽春红', ['ponceau-s']],
      ['Laemmli', ['sds-loading']],
      ['PBS-T', ['pbst']],
      ['TBS-T', ['tbst']],
      ['ACK', ['rbc-lysis-buffer']],
      ['aCSF', ['acsf-buffer']],
      ['Percoll', ['isotonic-percoll']],
      ['胶原酶', ['collagenase-digestion-buffer']],
      ['HBS-EP+', ['hbs-ep-spr-buffer']],
      ['Octet', ['bli-kinetics-buffer']],
      ['CTAB', ['plant-ctab-buffer']],
      ['E3', ['zebrafish-e3-medium']],
    ];

    for (const [query, expectedIds] of cases) {
      const matchedIds = bufferSummaries.filter((b) => matchesBufferQuery(b, query)).map((b) => b.id);
      for (const expectedId of expectedIds) {
        expect(matchedIds, `query "${query}" should match ${expectedId}`).toContain(expectedId);
      }
    }
  });
});

describe('4-way cross-module linking referential integrity', () => {
  it('resolves valid protocols, buffers, and all 48 research trends bidirectionally without broken IDs', () => {
    const protocolIds = new Set(protocols.map((p) => p.id));
    const bufferIds = new Set(buffers.map((b) => b.id));
    const trendIds = new Set(researchTrendTopics.map((t) => t.id));

    expect(trendIds.size).toBe(48);
    expect(trendIds.has('H013')).toBe(false);
    expect(trendIds.has('H039')).toBe(false);

    for (const protocol of protocols) {
      for (const bid of protocol.relatedBufferIds ?? []) {
        expect(bufferIds.has(bid), `${protocol.id} references unknown buffer ${bid}`).toBe(true);
      }
      for (const tid of protocol.relatedTrendIds ?? []) {
        expect(trendIds.has(tid), `${protocol.id} references unknown trend ${tid}`).toBe(true);
      }
      const linkedBuffers = getRelatedBuffersForProtocol(protocol.id);
      expect(linkedBuffers.length).toBeGreaterThanOrEqual(1);
      const linkedTrends = getRelatedTrendsForProtocol(protocol.id);
      expect(linkedTrends.length).toBeGreaterThanOrEqual(1);
    }

    for (const topic of researchTrendTopics) {
      const wetLab = getWetLabLinksForResearchTrend(topic.id);
      expect(wetLab.protocols.length, `Trend ${topic.id} must link >=2 protocols`).toBeGreaterThanOrEqual(2);
      expect(wetLab.buffers.length, `Trend ${topic.id} must link >=1 buffer`).toBeGreaterThanOrEqual(1);
      for (const p of wetLab.protocols) {
        expect(protocolIds.has(p.id)).toBe(true);
      }
      for (const b of wetLab.buffers) {
        expect(bufferIds.has(b.id)).toBe(true);
      }
    }

    const pbsProtocols = getApplicableProtocolsForBuffer('pbs');
    expect(pbsProtocols.length).toBeGreaterThan(4);
    const sprProtocols = getApplicableProtocolsForBuffer('hbs-ep-spr-buffer');
    expect(sprProtocols.some((p) => p.id === 'spr-biacore-kinetics')).toBe(true);
  });

  it('keeps shared protocol discipline groups and buffer categories completely aligned with data', () => {
    const groupedCategories = PROTOCOL_DISCIPLINE_GROUPS.flatMap((group) => [...group.categories]);
    expect(new Set(groupedCategories).size).toBe(groupedCategories.length);

    const protocolCategorySet = new Set(protocols.map((p) => p.category));
    expect(new Set(groupedCategories)).toEqual(protocolCategorySet);

    const actualBufferCategoryOrder = bufferCategories
      .filter((c) => c.name !== '全部')
      .map((c) => c.name);
    expect(actualBufferCategoryOrder).toEqual([...BUFFER_CATEGORY_ORDER]);
  });
});
