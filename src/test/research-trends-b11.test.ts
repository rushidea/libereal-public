import { describe, expect, it } from 'vitest';
import { b11Snapshot, b11TopicRoutes, getB11TopicBySlug } from '@/data/knowledge/research-trends-b11';
import { getResearchDeepDiveTopicBySlug } from '@/data/knowledge/research-trends-deep-dive';
import { findForbiddenKnowledgeFields } from '@/lib/knowledge-staging';
import { extractEvaluationTableSection, isTemplatedMethodExtra } from '@/lib/research-trends-mini-review';

const topicIds = ['H046', 'H047', 'H048', 'H049', 'H050'];
const methodExtras = ['workflow', 'quality_control', 'result_interpretation'] as const;
const fiveDisplayOrders = [1, 2, 3, 4, 5];
const referenceKeys = [
  'source_id', 'title', 'authors', 'journal', 'published_date', 'doi', 'pmid', 'url',
  'source_type', 'study_context', 'study_design', 'usable_for', 'limitations',
].sort();

describe('B11 public research snapshots', () => {
  it('uses the public deep-dive schema and resolves the five B11 topics', () => {
    expect(b11Snapshot).toMatchObject({
      schema_version: 'research-deep-dive-public-v0.1',
      batch_id: 'B11',
      publication_status: 'snapshot_ready',
      frontend_status: 'snapshot_ready',
    });
    expect(b11Snapshot.topics.map(({ topic_id }) => topic_id)).toEqual(topicIds);
    expect(b11TopicRoutes.map(({ topicId }) => topicId)).toEqual(topicIds);
    expect(new Set(b11TopicRoutes.map(({ slug }) => slug)).size).toBe(topicIds.length);

    for (const route of b11TopicRoutes) {
      const result = getB11TopicBySlug(route.slug);
      expect(result?.route).toBe(route);
      expect(result?.topic).toMatchObject({ topic_id: route.topicId, title: route.shortLabel });
      expect(getResearchDeepDiveTopicBySlug(route.slug)).toMatchObject({ batchId: 'B11', route, topic: result?.topic });
    }
    expect(getB11TopicBySlug('tumor-spatial-immunity')).toBeNull();
    expect(getB11TopicBySlug('unknown-topic')).toBeNull();
  });

  it.each(b11Snapshot.topics)('publishes the three-part overview and evidence structure for $topic_id', (topic) => {
    const paragraphs = topic.overview.split('\n\n');
    expect(paragraphs).toHaveLength(3);
    for (const paragraph of paragraphs) {
      expect(paragraph).not.toContain('\n');
      expect(paragraph.match(/\p{Script=Han}/gu)?.length).toBeGreaterThanOrEqual(85);
    }

    expect(topic.sections.map(({ section_id }) => section_id)).toEqual(
      Array.from({ length: 8 }, (_, index) => `${topic.topic_id}-SEC-0${index + 1}`),
    );
    const [tableSection, ...narrativeSections] = topic.sections;
    expect(tableSection).toMatchObject({ title: '跨研究比较维度', source_ids: [] });
    expect(tableSection.body.split('\n').slice(0, 2)).toEqual([
      '| 比较内容 | 应记录的信息 | 可支持的判断 |',
      '| --- | --- | --- |',
    ]);
    const comparison = extractEvaluationTableSection(topic.sections);
    expect(comparison.evaluationTableSection?.rows).toHaveLength(5);
    expect(comparison.evaluationTableSection?.rows.every((row) => row.length === 3 && row.every(Boolean))).toBe(true);
    expect(comparison.narrativeSections).toEqual(narrativeSections);

    for (const { section_id, body, source_ids } of topic.sections.slice(1, 6)) {
      expect(body.length, section_id).toBeGreaterThanOrEqual(240);
      expect(body.length, section_id).toBeLessThanOrEqual(340);
      expect(source_ids.length, section_id).toBeGreaterThan(0);
    }
    expect(topic.sections.slice(6).map(({ title }) => title)).toEqual(['研究技术', '科研参考范围']);
  });

  it.each(b11Snapshot.topics)('has five authored methods and findings plus a sourced timeline for $topic_id', (topic) => {
    expect(topic.methods.map(({ display_order }) => display_order)).toEqual(fiveDisplayOrders);
    expect(topic.methods.map(({ method_id }) => method_id)).toEqual(fiveDisplayOrders.map((order) => `${topic.topic_id}-M0${order}`));
    expect(new Set(topic.methods.map(({ title }) => title)).size).toBe(5);
    for (const method of topic.methods) {
      expect(method).toMatchObject({
        category: expect.stringMatching(/\S/),
        title: expect.stringMatching(/\S/),
        principle: expect.stringMatching(/\S/),
        answers: expect.stringMatching(/\S/),
        sample_design: expect.stringMatching(/\S/),
        limitations: expect.stringMatching(/\S/),
      });
      for (const field of methodExtras) expect(isTemplatedMethodExtra(field, method[field]), `${method.method_id} ${field}`).toBe(false);
    }

    expect(topic.shared_findings.map(({ display_order }) => display_order)).toEqual(fiveDisplayOrders);
    expect(new Set(topic.shared_findings.map(({ finding_id }) => finding_id)).size).toBe(5);
    expect(topic.timeline.length).toBeGreaterThanOrEqual(4);
    expect(topic.timeline.length).toBeLessThanOrEqual(5);
    expect(topic.timeline.map(({ display_order }) => display_order)).toEqual(fiveDisplayOrders.slice(0, topic.timeline.length));
    const years = topic.timeline.map(({ year }) => year);
    expect(years).toEqual([...years].sort((left, right) => left - right));
    expect(years.at(-1)).toBe(2026);

    const referenceIds = topic.references.map(({ source_id }) => source_id);
    const evidence = [...topic.sections.slice(1, 7), ...topic.methods, ...topic.shared_findings, ...topic.timeline];
    for (const { source_ids } of evidence) {
      expect(source_ids.length).toBeGreaterThan(0);
      expect(new Set(source_ids).size).toBe(source_ids.length);
      expect(referenceIds).toEqual(expect.arrayContaining(source_ids));
    }
    expect(new Set(evidence.flatMap(({ source_ids }) => source_ids))).toEqual(new Set(referenceIds));
    expect(referenceIds).toEqual(expect.arrayContaining(topic.sections[7].source_ids));
  });

  it.each(b11Snapshot.topics)('keeps a traceable, topic-local PubMed bibliography for $topic_id', (topic) => {
    expect(topic.references.length).toBeGreaterThanOrEqual(18);
    expect(topic.references.length).toBeLessThanOrEqual(21);
    expect(new Set(topic.references.map(({ pmid }) => pmid)).size).toBe(topic.references.length);
    expect(new Set(topic.references.map(({ doi }) => doi.toLowerCase())).size).toBe(topic.references.length);
    const dates = topic.references.map(({ published_date }) => published_date);
    expect(dates).toEqual([...dates].sort());

    for (const [index, reference] of topic.references.entries()) {
      expect(Object.keys(reference).sort()).toEqual(referenceKeys);
      expect(Object.values(reference).every((value) => typeof value === 'string' && value.trim())).toBe(true);
      expect(reference.source_id).toBe(`${topic.topic_id}S${String(index + 1).padStart(3, '0')}`);
      expect(reference.pmid).toMatch(/^\d{7,8}$/);
      expect(reference.url).toBe(`https://pubmed.ncbi.nlm.nih.gov/${reference.pmid}/`);
      expect(reference.published_date).toMatch(/^\d{4}-\d{2}(?:-\d{2})?$/);
      expect(reference.doi).toMatch(/^10\.\d{4,9}\/\S+$/i);
    }
  });

  it.each([
    ['H046', ['37258680', '42717098']],
    ['H047', ['30692694', '42269605']],
    ['H048', ['36109639', '41501497']],
    ['H049', ['34170647', '42814954']],
    ['H050', ['28288108', '42424456']],
  ])('retains early and recent evidence anchors for %s', (topicId, pmids) => {
    const topic = b11Snapshot.topics.find(({ topic_id }) => topic_id === topicId);
    expect(topic?.references.map(({ pmid }) => pmid)).toEqual(expect.arrayContaining(pmids));
  });

  it('contains only public scientific material', () => {
    expect(findForbiddenKnowledgeFields(b11Snapshot)).toEqual([]);
    expect(JSON.stringify(b11Snapshot)).not.toMatch(
      /"(?:review_?status|review_?notes|model|prompt|product_?id|catalog_?number|price|stock_?quantity|supplier|customer|scoreAverage|momentum|evidenceQuality)"\s*:/i,
    );
  });
});
