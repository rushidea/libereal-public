import { describe, expect, it } from 'vitest';
import { b01Snapshot } from '@/data/knowledge/research-trends-b01';
import { b06Snapshot } from '@/data/knowledge/research-trends-b06';
import { b07Snapshot } from '@/data/knowledge/research-trends-b07';
import { b07TopicEvidenceById } from '@/data/knowledge/research-trends-b07-evidence';
import { getResearchDeepDiveTopicBySlug } from '@/data/knowledge/research-trends-deep-dive';
import { tumorSpatialImmunitySnapshot } from '@/data/knowledge/tumor-spatial-immunity';
import { researchTrendTopics } from '@/data/research-trends-navigation';
import { findForbiddenKnowledgeFields } from '@/lib/knowledge-staging';
import {
  extractEvaluationTableSection,
  getRelatedResearchTopics,
  getResearchTrendsCorpusMetrics,
  isMiniReviewPilotTopic,
  isTemplatedMethodExtra,
  MINI_REVIEW_PILOT_TOPIC_IDS,
  splitOverviewParagraphs,
} from '@/lib/research-trends-mini-review';

const h025 = b01Snapshot.topics.find((topic) => topic.topic_id === 'H025')!;
const h001 = b06Snapshot.topics.find((topic) => topic.topic_id === 'H001')!;
const h003 = b07Snapshot.topics.find((topic) => topic.topic_id === 'H003')!;
const publishedTopics = researchTrendTopics.filter((topic) => topic.status === 'published');
const methodFields = ['workflow', 'quality_control', 'result_interpretation'] as const;

describe('mini-review pilot', () => {
  it('selects only H025 and H003', () => {
    expect([...MINI_REVIEW_PILOT_TOPIC_IDS]).toEqual(['H025', 'H003']);
    expect(researchTrendTopics.filter(({ id }) => isMiniReviewPilotTopic(id)).map(({ id }) => id)).toEqual(['H003', 'H025']);
    expect(isMiniReviewPilotTopic('unknown')).toBe(false);
  });
});

describe('method extras', () => {
  it('detects all templated fields in H025 and H001', () => {
    for (const topic of [h025, h001]) {
      expect(topic.methods.length).toBeGreaterThan(0);
      for (const method of topic.methods) {
        for (const field of methodFields) {
          expect(method[field]?.trim(), `${method.method_id} ${field}`).toBeTruthy();
          expect(isTemplatedMethodExtra(field, method[field]), `${method.method_id} ${field}`).toBe(true);
        }
      }
    }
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
  it('extracts three nonempty paragraphs from all 43 published topics', () => {
    expect(publishedTopics).toHaveLength(43);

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

  it('prefers the titled table and otherwise selects the first complete Markdown table', () => {
    const table = {
      section_id: 'table', title: '资料', source_ids: ['ref'],
      body: '| 指标 | 说明 |\r\n| :--- | ---: |\r\n| 甲 | 乙\\|丙 |',
    };
    const titledTable = { ...table, section_id: 'preferred', title: '比较不同研究时应先看什么（示例）' };
    const prose = { ...titledTable, section_id: 'prose', body: `说明\n${table.body}` };

    expect(extractEvaluationTableSection([prose, table, titledTable])).toEqual({
      evaluationTableSection: { section: titledTable, headers: ['指标', '说明'], rows: [['甲', '乙|丙']] },
      narrativeSections: [prose, table],
    });
    expect(extractEvaluationTableSection([prose, table]).evaluationTableSection?.section).toBe(table);
    const noSeparator = { ...table, body: '| 指标 | 说明 |\n| 甲 | 乙 |' };
    expect(extractEvaluationTableSection([prose, noSeparator])).toEqual({
      evaluationTableSection: null, narrativeSections: [prose, noSeparator],
    });
  });
});

describe('H003 structured evidence', () => {
  it('publishes all reviewed rows with traceable references and public fields', () => {
    const { H003 } = b07TopicEvidenceById;
    const referenceIds = new Set(h003.references.map(({ source_id }) => source_id));
    expect(H003.topicId).toBe('H003');
    expect(H003.argumentChains.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4]);
    expect(H003.progressMilestones.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4, 5]);
    expect(H003.applicationScenarios.map(({ displayOrder }) => displayOrder)).toEqual([1, 2, 3, 4]);

    for (const item of [...H003.argumentChains, ...H003.progressMilestones, ...H003.applicationScenarios]) {
      expect(item.sourceIds.length).toBeGreaterThan(0);
      for (const sourceId of item.sourceIds) expect(referenceIds.has(sourceId), sourceId).toBe(true);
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

  it('uses same-section matches before same-group matches and respects the limit', () => {
    expect(getRelatedResearchTopics('H019').map(({ id, relationHint }) => [id, relationHint])).toEqual([
      ['H020', '同方向专题'], ['H021', '同领域延伸'],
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
    expect(topicCount).toBe(43);
    expect(uniqueReferenceCount).toBe(813);
    expect(totalReferenceRecords).toBe(883);
    expect(Object.keys(metricsByTopicId).sort()).toEqual(publishedTopics.map(({ id }) => id).sort());
    for (const [id, metrics] of Object.entries(metricsByTopicId)) {
      expect(metrics.sectionCount, id).toBeGreaterThan(0);
      expect(metrics.methodCount, id).toBeGreaterThan(0);
      expect(metrics.referenceCount, id).toBeGreaterThan(0);
    }
    expect(metricsByTopicId.H025.sectionCount).toBe(6);
    expect(metricsByTopicId.H003.sectionCount).toBe(4);
    expect(metricsByTopicId.H022.sectionCount).toBe(tumorSpatialImmunitySnapshot.spatialThemes.length);
    expect(Object.values(metricsByTopicId).reduce((sum, topic) => sum + topic.referenceCount, 0)).toBe(totalReferenceRecords);
  });
});
