import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import ResearchTopicPage, { generateStaticParams } from '@/app/research/trends/[slug]/page';
import ResearchTopicMiniReview from '@/components/research/ResearchTopicMiniReview';
import { researchTrendsSnapshot } from '@/data/knowledge/research-trends';
import { b01Snapshot } from '@/data/knowledge/research-trends-b01';
import { b06Snapshot } from '@/data/knowledge/research-trends-b06';
import { b07Snapshot } from '@/data/knowledge/research-trends-b07';
import { b07TopicEvidenceById } from '@/data/knowledge/research-trends-b07-evidence';
import { getResearchDeepDiveTopicBySlug, hasDedicatedResearchTrendRoute } from '@/data/knowledge/research-trends-deep-dive';
import { tumorSpatialImmunitySnapshot } from '@/data/knowledge/tumor-spatial-immunity';
import { researchTrendTopics } from '@/data/research-trends-navigation';
import { findForbiddenKnowledgeFields } from '@/lib/knowledge-staging';
import {
  extractEvaluationTableSection,
  getRelatedResearchTopics,
  getResearchTrendsCorpusMetrics,
  isMiniReviewEnabledTopic,
  isMiniReviewPilotTopic,
  isTemplatedMethodExtra,
  MINI_REVIEW_PILOT_TOPIC_IDS,
  splitOverviewParagraphs,
} from '@/lib/research-trends-mini-review';

vi.mock('@/components/AdaptiveHeader', () => ({ default: () => null }));
vi.mock('@/components/SiteFooter', () => ({ default: () => null }));
vi.mock('@/components/mobile/MobileBottomNav', () => ({ default: () => null }));

const h025 = b01Snapshot.topics.find((topic) => topic.topic_id === 'H025')!;
const h001 = b06Snapshot.topics.find((topic) => topic.topic_id === 'H001')!;
const h003 = b07Snapshot.topics.find((topic) => topic.topic_id === 'H003')!;
const publishedTopics = researchTrendTopics.filter((topic) => topic.status === 'published');
const dynamicPublishedTopics = publishedTopics.filter(({ slug }) => !hasDedicatedResearchTrendRoute(slug));
const methodFields = ['workflow', 'quality_control', 'result_interpretation'] as const;
const structuredEvidenceTopicIds = ['H003', 'H004', 'H008', 'H009'] as const;

describe('mini-review rollout', () => {
  it('preserves the historical H025 and H003 pilot membership', () => {
    expect([...MINI_REVIEW_PILOT_TOPIC_IDS]).toEqual(['H025', 'H003']);
    expect(researchTrendTopics.filter(({ id }) => isMiniReviewPilotTopic(id)).map(({ id }) => id)).toEqual(['H003', 'H025']);
    expect(isMiniReviewPilotTopic('unknown')).toBe(false);
  });

  it('enables all 47 published dynamic topics and keeps H022 on its dedicated route', () => {
    expect(dynamicPublishedTopics).toHaveLength(47);
    expect(researchTrendTopics.filter(({ id }) => isMiniReviewEnabledTopic(id))).toEqual(dynamicPublishedTopics);
    expect(generateStaticParams().filter(({ slug }) => slug === 'tumor-spatial-immunity')).toEqual([]);
    expect(hasDedicatedResearchTrendRoute('tumor-spatial-immunity')).toBe(true);
    for (const id of ['H013', 'H022', 'H039', 'unknown']) expect(isMiniReviewEnabledTopic(id), id).toBe(false);
  });

  it('renders the published dynamic topics through the shared review with closed fragment links', async () => {
    const generatedSlugs = generateStaticParams().map(({ slug }) => slug);
    let topicCountWithComparisonTable = 0;

    for (const { id, slug } of dynamicPublishedTopics) {
      expect(generatedSlugs, id).toContain(slug);
      const page = await ResearchTopicPage({ params: Promise.resolve({ slug }) });
      expect(page.type, id).toBe(ResearchTopicMiniReview);
      const markup = renderToStaticMarkup(page);
      const ids = [...markup.matchAll(/ id="([^"]+)"/g)].map(([, target]) => target);
      const idSet = new Set(ids);
      const links = [...markup.matchAll(/ href="#([^"]+)"/g)].map(([, target]) => target);
      expect(idSet.size, id).toBe(ids.length);
      expect(links.filter((target) => !idSet.has(target)), id).toEqual([]);
      expect(ids, id).toEqual(expect.arrayContaining(['overview', 'research-progress', 'research-methods', 'references', 'ref-1']));
      if (/<caption[^>]*>跨研究比较维度<\/caption>/.test(markup)) topicCountWithComparisonTable++;
    }

    expect(topicCountWithComparisonTable).toBe(36);
  });

  it.each([
    { id: 'H046', image: 'h046-ai-virtual-cells', tools: ['Human Cell Atlas', 'CELLxGENE Discover', 'Scanpy', 'scvi-tools'] },
    { id: 'H047', image: 'h047-rna-epigenetic-editing', tools: ['CHOPCHOP', 'CRISPOR', 'Cas-OFFinder', 'CRISPResso2', 'RNAcentral'] },
    { id: 'H048', image: 'h048-autoimmune-in-vivo-cart', tools: ['CellMarker', 'ImmPort', 'FlowRepository', 'Single Cell Portal'] },
    { id: 'H049', image: 'h049-incretin-metabolic-regulation', tools: ['UniProt'] },
    { id: 'H050', image: 'h050-protein-degradation-molecular-glues', tools: ['UniProt', 'ProteomeXchange', 'PRIDE Archive', 'MaxQuant'] },
  ])('loads the B11 hero and related public tools for $id', async ({ id, image, tools }) => {
    const { slug } = dynamicPublishedTopics.find((topic) => topic.id === id)!;
    const page = await ResearchTopicPage({ params: Promise.resolve({ slug }) });

    expect(page.type).toBe(ResearchTopicMiniReview);
    expect(page.props).toMatchObject({
      batchId: 'B11',
      topic: { topic_id: id },
      heroArtwork: {
        avif: `/images/research/trends/${image}.avif`,
        webp: `/images/research/trends/${image}.webp`,
        alt: '',
      },
    });
    expect(page.props.relatedPublicTools).toEqual(tools.map((label) => expect.objectContaining({ label })));
  });
});

describe('method extras', () => {
  it('treats rewritten H025 and H001 method fields as non-templated and still flags synthetic legacy boilerplate', () => {
    for (const topic of [h025, h001]) {
      expect(topic.methods.length).toBeGreaterThan(0);
      for (const method of topic.methods) {
        for (const field of methodFields) {
          expect(method[field]?.trim(), `${method.method_id} ${field}`).toBeTruthy();
          expect(isTemplatedMethodExtra(field, method[field]), `${method.method_id} ${field}`).toBe(false);
        }
      }
    }
    expect(isTemplatedMethodExtra('workflow', '设计阶段先确定：样本层级。')).toBe(true);
    expect(isTemplatedMethodExtra('quality_control', '用空白、阴性或基线对照界定背景；')).toBe(true);
    expect(isTemplatedMethodExtra('result_interpretation', '解读时，应确认结果与预先定义的研究问题、样本层级和对照相符。')).toBe(true);
  });

  it('keeps all hand-written fields in H003 and H022', () => {
    expect(h003.methods.length).toBeGreaterThan(0);
    for (const method of h003.methods) {
      for (const field of methodFields) {
        expect(isTemplatedMethodExtra(field, method[field]), `${method.method_id} ${field}`).toBe(false);
      }
    }

    expect(tumorSpatialImmunitySnapshot.spatialMethods.length).toBeGreaterThan(0);
    for (const method of tumorSpatialImmunitySnapshot.spatialMethods) {
      expect(isTemplatedMethodExtra('workflow', method.workflow), method.id).toBe(false);
      expect(isTemplatedMethodExtra('quality_control', method.qualityControl), method.id).toBe(false);
      expect(isTemplatedMethodExtra('result_interpretation', method.resultInterpretation), method.id).toBe(false);
    }
  });

  it('hides empty fields and recognizes the alternate workflow marker', () => {
    for (const field of methodFields) {
      expect(isTemplatedMethodExtra(field)).toBe(true);
      expect(isTemplatedMethodExtra(field, '\n \t')).toBe(true);
    }
    expect(isTemplatedMethodExtra('workflow', ' 设计阶段先确定：样本层级')).toBe(true);
    expect(isTemplatedMethodExtra('workflow', '前置说明。这项方法的直接测量或计算依据是：示例。')).toBe(true);
    expect(isTemplatedMethodExtra('quality_control', '前置说明。用空白、阴性或基线对照界定背景。')).toBe(false);
  });
});

describe('overview paragraphs', () => {
  it('extracts three nonempty paragraphs from all 48 published topics', () => {
    expect(publishedTopics).toHaveLength(48);

    for (const topic of publishedTopics) {
      const overview = topic.id === tumorSpatialImmunitySnapshot.hotspotId
        ? tumorSpatialImmunitySnapshot.summary
        : getResearchDeepDiveTopicBySlug(topic.slug)?.topic.overview;
      const { coreQuestion, reviewLine, comparisonBoundary, extraParagraphs } = splitOverviewParagraphs(overview ?? '');

      expect([coreQuestion, reviewLine, comparisonBoundary], topic.id).toEqual([
        expect.stringMatching(/\S/), expect.stringMatching(/\S/), expect.stringMatching(/\S/),
      ]);
      expect(extraParagraphs, topic.id).toEqual([]);
    }
  });

  it.each([
    [' \n\n ', '', '', '', []],
    [' 甲 ', '甲', '', '', []],
    ['甲\n \n乙', '甲', '乙', '', []],
    ['甲\r\n\t\r\n乙\r\n\r\n丙', '甲', '乙', '丙', []],
    ['\n\n甲\n甲续\n\n乙\n\n丙\n\n丁\n\n戊\n\n', '甲\n甲续', '乙', '丙', ['丁', '戊']],
  ])('trims and assigns the paragraphs in %j in order', (overview, coreQuestion, reviewLine, comparisonBoundary, extraParagraphs) => {
    expect(splitOverviewParagraphs(overview)).toEqual({ coreQuestion, reviewLine, comparisonBoundary, extraParagraphs });
  });
});

describe('evaluation table extraction', () => {
  it('extracts the 3-column, 5-row H025 table and preserves the five narrative sections', () => {
    const { evaluationTableSection, narrativeSections } = extractEvaluationTableSection(h025.sections);

    expect(evaluationTableSection?.section.section_id).toBe('H025-SEC-01');
    expect(evaluationTableSection?.headers).toEqual(['比较内容', '应记录的信息', '关系到什么判断']);
    expect(evaluationTableSection?.rows.map((row) => row[0])).toEqual([
      '异质性层级', '组织位置', '细胞成分', '疾病语境', '研究系统',
    ]);
    expect(evaluationTableSection?.rows.map((row) => row.length)).toEqual([3, 3, 3, 3, 3]);
    expect(narrativeSections).toEqual(h025.sections.slice(1));
    expect(narrativeSections.filter(({ title }) => title !== '研究技术' && title !== '科研参考范围')
      .map(({ section_id }) => section_id)).toEqual([
      'H025-SEC-02', 'H025-SEC-03', 'H025-SEC-04', 'H025-SEC-05', 'H025-SEC-06',
    ]);
  });

  const table = {
    section_id: 'table', title: '资料', source_ids: ['ref'],
    body: '| 指标 | 说明 |\r\n| :--- | ---: |\r\n| 甲 | 乙\\|丙 |',
  };

  it.each(['研究方法的跨研究比较维度', '比较不同研究时应先看什么（示例）'])('prefers a complete table titled %s', (title) => {
    const titledTable = { ...table, section_id: 'preferred', title };
    const prose = { ...titledTable, section_id: 'prose', body: '说明' };

    expect(extractEvaluationTableSection([prose, table, titledTable])).toEqual({
      evaluationTableSection: { section: titledTable, headers: ['指标', '说明'], rows: [['甲', '乙|丙']] },
      narrativeSections: [prose, table],
    });
  });

  it('skips malformed preferences and falls back to the first complete table', () => {
    const invalidSections = [
      '| 指标 | 说明 |\n| 甲 | 乙 |',
      '| 指标 | 说明 |\n| --- | --- |',
      '| 指标 | 说明 |\n| --- |\n| 甲 | 乙 |',
      '| 指标 | 说明 |\n| --- | --- |\n| 甲 |',
      '| 指标 | |\n| --- | --- |\n| 甲 | 乙 |',
      `引言\n\n${table.body}\n\n结语`,
    ].map((body, index) => ({ ...table, section_id: `invalid-${index}`, title: '跨研究比较维度', body }));
    const fallback = { ...table, section_id: 'second-complete', body: '指标 | 说明\n--- | ---\n甲 | 乙' };

    expect(extractEvaluationTableSection([...invalidSections, table, fallback])).toEqual({
      evaluationTableSection: { section: table, headers: ['指标', '说明'], rows: [['甲', '乙|丙']] },
      narrativeSections: [...invalidSections, fallback],
    });
    expect(extractEvaluationTableSection([...invalidSections, fallback]).evaluationTableSection?.section).toBe(fallback);
    expect(extractEvaluationTableSection(invalidSections)).toEqual({
      evaluationTableSection: null, narrativeSections: invalidSections,
    });
  });
});

describe('B07 structured evidence', () => {
  it.each(structuredEvidenceTopicIds)('has four chains, five milestones, and four applications for %s', (topicId) => {
    const evidence = b07TopicEvidenceById[topicId];
    const topic = b07Snapshot.topics.find(({ topic_id }) => topic_id === topicId)!;
    const referenceIds = new Set(topic.references.map(({ source_id }) => source_id));
    expect(evidence.topicId).toBe(topicId);
    expect(evidence.argumentChains.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4]);
    expect(evidence.progressMilestones.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4, 5]);
    expect(evidence.applicationScenarios.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4]);

    for (const item of [...evidence.argumentChains, ...evidence.progressMilestones, ...evidence.applicationScenarios]) {
      expect(item.sourceIds.length).toBeGreaterThan(0);
      for (const sourceId of item.sourceIds) expect(referenceIds.has(sourceId), sourceId).toBe(true);
    }
  });

  it('exposes the public evidence fields without internal review or commercial fields', () => {
    expect(Object.keys(b07TopicEvidenceById).sort()).toEqual([...structuredEvidenceTopicIds].sort());
    const allowedRowKeys = {
      argumentChains: ['chainId', 'displayOrder', 'questionOrigin', 'studyDesign', 'representativeResult', 'whatItSupports', 'whatItDoesNotSupport', 'sourceIds'],
      progressMilestones: ['milestoneId', 'displayOrder', 'timeframe', 'title', 'researchQuestion', 'studyPath', 'keyFinding', 'evidenceLevel', 'boundary', 'sourceIds'],
      applicationScenarios: ['applicationId', 'displayOrder', 'area', 'context', 'studyQuestion', 'evidenceSummary', 'evidenceStage', 'boundary', 'sourceIds'],
    };
    for (const evidence of Object.values(b07TopicEvidenceById)) {
      expect(Object.keys(evidence).sort()).toEqual([...Object.keys(allowedRowKeys), 'topicId'].sort());
      for (const key of ['argumentChains', 'progressMilestones', 'applicationScenarios'] as const) {
        for (const row of evidence[key]) expect(Object.keys(row).sort()).toEqual([...allowedRowKeys[key]].sort());
      }
    }
    expect(findForbiddenKnowledgeFields(b07TopicEvidenceById)).toEqual([]);
    expect(JSON.stringify(b07TopicEvidenceById)).not.toMatch(
      /"(?:review_?status|review_?notes|model|prompt|product_?id|catalog_?number|price|stock_?quantity)"\s*:/i,
    );
  });
});

describe('related topics', () => {
  it.each([
    ['H025', ['H022', 'H026', 'H008', 'H027', 'H023']],
    ['H003', ['H040', 'H007', 'H002', 'H008', 'H001']],
    ['H022', ['H025', 'H023', 'H024', 'H026', 'H008']],
    ['H046', ['H007', 'H003', 'H001', 'H009', 'H002']],
    ['H047', ['H006', 'H005', 'H041', 'H004', 'H007']],
    ['H048', ['H023', 'H022', 'H024', 'H041', 'H025']],
    ['H049', ['H035', 'H036', 'H034', 'H017', 'H028']],
    ['H050', ['H040', 'H002', 'H001', 'H015', 'H041']],
  ])('returns five distinct published links for %s in priority order', (topicId, expectedIds) => {
    const related = getRelatedResearchTopics(topicId);
    expect(related.map(({ id }) => id)).toEqual(expectedIds);
    expect(new Set(related.map(({ id }) => id)).size).toBe(related.length);
    expect(related.some(({ id }) => id === topicId)).toBe(false);

    for (const { relationHint, ...item } of related) {
      expect({ ...item, status: 'published' }).toEqual(publishedTopics.find(({ id }) => id === item.id));
      expect(item.href).toBe(`/research/trends/${item.slug}`);
      expect(relationHint).toMatch(/^(跨专题关联|同方向专题|同领域延伸)$/);
    }
  });

  it.each([
    ['H001', 'H014'], ['H002', 'H040'], ['H004', 'H026'], ['H005', 'H009'], ['H006', 'H007'],
    ['H007', 'H006'], ['H008', 'H022'], ['H009', 'H008'], ['H010', 'H036'], ['H011', 'H017'],
    ['H014', 'H001'], ['H015', 'H001'],
    ['H016', 'H026'], ['H017', 'H029'], ['H019', 'H027'], ['H020', 'H042'], ['H023', 'H006'],
    ['H024', 'H022'], ['H026', 'H037'], ['H027', 'H019'], ['H028', 'H009'], ['H029', 'H004'],
    ['H031', 'H033'], ['H032', 'H041'], ['H033', 'H038'], ['H034', 'H036'], ['H036', 'H011'],
    ['H037', 'H026'], ['H040', 'H003'],
    ['H041', 'H032'], ['H042', 'H020'], ['H044', 'H045'], ['H045', 'H044'],
  ])('links %s to %s as a scientific association', (topicId, relatedId) => {
    expect(getRelatedResearchTopics(topicId)).toContainEqual(expect.objectContaining({
      id: relatedId, relationHint: '跨专题关联',
    }));
  });

  it('returns unique published links with no self-link throughout the corpus', () => {
    const publishedIds = new Set(publishedTopics.map(({ id }) => id));
    for (const { id } of publishedTopics) {
      const relatedIds = getRelatedResearchTopics(id).map((related) => related.id);
      expect(relatedIds.length, id).toBeGreaterThan(0);
      expect(relatedIds.every((relatedId) => publishedIds.has(relatedId)), id).toBe(true);
      expect(relatedIds, id).not.toContain(id);
      expect(new Set(relatedIds).size, id).toBe(relatedIds.length);
    }
  });

  it('uses same-section matches before same-group matches and respects the limit', () => {
    expect(getRelatedResearchTopics('H012').map(({ id, relationHint }) => [id, relationHint])).toEqual([
      ['H010', '同方向专题'], ['H011', '同方向专题'], ['H004', '同领域延伸'],
      ['H005', '同领域延伸'], ['H006', '同领域延伸'],
    ]);
    expect(getRelatedResearchTopics('H025', 2).map(({ id, relationHint }) => [id, relationHint])).toEqual([
      ['H022', '跨专题关联'], ['H026', '跨专题关联'],
    ]);
    expect(getRelatedResearchTopics('H025', 0)).toEqual([]);
    expect(getRelatedResearchTopics('unknown')).toEqual([]);
  });
});

describe('corpus metrics', () => {
  it('counts the published corpus with deduplicated references and coverage for every topic', () => {
    const { groupCount, topicCount, uniqueReferenceCount, totalReferenceRecords, metricsByTopicId } =
      getResearchTrendsCorpusMetrics();

    expect(groupCount).toBe(7);
    expect(topicCount).toBe(48);
    expect(uniqueReferenceCount).toBe(1036);
    expect(totalReferenceRecords).toBe(1110);
    expect(Object.keys(metricsByTopicId).sort()).toEqual(publishedTopics.map(({ id }) => id).sort());
    for (const [id, metrics] of Object.entries(metricsByTopicId)) {
      expect(metrics.sectionCount, id).toBeGreaterThan(0);
      expect(metrics.methodCount, id).toBeGreaterThan(0);
      expect(metrics.referenceCount, id).toBeGreaterThan(0);
    }
    expect(metricsByTopicId.H025.sectionCount).toBe(6);
    for (const id of structuredEvidenceTopicIds) {
      expect(metricsByTopicId[id].sectionCount, id).toBe(b07TopicEvidenceById[id].argumentChains.length);
    }
    expect(metricsByTopicId.H022.sectionCount).toBe(tumorSpatialImmunitySnapshot.spatialThemes.length);
    expect(Object.values(metricsByTopicId).reduce((sum, topic) => sum + topic.referenceCount, 0)).toBe(totalReferenceRecords);
  });
});

describe('Chinese academic editorial guardrails', () => {
  const forbiddenTerms = /联邦临床数据|联邦数据|联邦基础设施|联邦协议|联邦分析|联邦训练|联邦方法|联邦构想|联邦多模态|理赔|招募框|务实研究|务实试验|常规环境|被采纳|组织准备|实施结局|实施策略汇编|患者名单|站点漂移|单站点|多站点|跨站点|表型组关联扫描|读出指标|读出范围|面板覆盖|脑细胞普查|多模态普查|严重急性呼吸综合征冠状病毒 2|真正的长期随访|坚持治疗/;
  const boilerplateTerms = /设计阶段先确定：|这项方法的直接测量或计算依据是|用空白、阴性或基线对照界定背景|解读时，应确认结果与预先定义的研究问题|结果可用于判断|特别要注意：/;

  it('keeps titles aligned across navigation, overview snapshot, and detail pages', () => {
    const overviewById = new Map(researchTrendsSnapshot.hotspots.map((item) => [item.id, item.nameZh]));
    for (const topic of publishedTopics) {
      expect(overviewById.get(topic.id), topic.id).toBe(topic.label);
      if (hasDedicatedResearchTrendRoute(topic.slug)) {
        expect(tumorSpatialImmunitySnapshot.title, topic.id).toBe(topic.label);
      } else {
        const entry = getResearchDeepDiveTopicBySlug(topic.slug);
        expect(entry?.topic.title, topic.id).toBe(topic.label);
      }
    }
  });

  it('contains zero forbidden translationese or legacy method-card boilerplate across all 48 topics', () => {
    for (const item of researchTrendsSnapshot.hotspots) {
      expect(JSON.stringify(item), item.id).not.toMatch(forbiddenTerms);
    }
    for (const topic of publishedTopics) {
      if (hasDedicatedResearchTrendRoute(topic.slug)) {
        const h22Prose = JSON.stringify({ ...tumorSpatialImmunitySnapshot, references: undefined });
        expect(h22Prose, topic.id).not.toMatch(forbiddenTerms);
        expect(h22Prose, topic.id).not.toMatch(boilerplateTerms);
        continue;
      }
      const entry = getResearchDeepDiveTopicBySlug(topic.slug)!;
      const prose = JSON.stringify({ ...entry.topic, references: undefined });
      expect(prose, topic.id).not.toMatch(forbiddenTerms);
      expect(prose, topic.id).not.toMatch(boilerplateTerms);
    }
  });

  it('redirects the legacy H045 federated slug to the localized multicenter slug with 301', () => {
    const nextConfigText = readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8');
    expect(nextConfigText).toContain("source: '/research/trends/federated-clinical-data-precision-cohorts'");
    expect(nextConfigText).toContain("destination: '/research/trends/multicenter-clinical-data-precision-cohorts'");
    expect(nextConfigText).toContain('statusCode: 301');
  });

  it('omits English subtitles from topic and discovery journal cards while keeping hotspot.nameEn searchable', () => {
    const explorerText = readFileSync(join(process.cwd(), 'src/components/research/ResearchTrendsExplorer.tsx'), 'utf8');
    expect(explorerText).not.toContain('lang="en"');
    expect(explorerText).not.toContain('{hotspot.nameEn}');
    expect(explorerText).toContain('hotspot.nameEn');

    const discoveriesText = readFileSync(join(process.cwd(), 'src/components/discoveries/DiscoveriesClient.tsx'), 'utf8');
    expect(discoveriesText).not.toContain('item.titleEn');
  });
});
