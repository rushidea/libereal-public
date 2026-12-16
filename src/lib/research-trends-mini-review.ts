import { b01Snapshot } from '@/data/knowledge/research-trends-b01';
import { b02Snapshot } from '@/data/knowledge/research-trends-b02';
import { b03Snapshot } from '@/data/knowledge/research-trends-b03';
import { b04Snapshot } from '@/data/knowledge/research-trends-b04';
import { b05Snapshot } from '@/data/knowledge/research-trends-b05';
import { b06Snapshot } from '@/data/knowledge/research-trends-b06';
import { b07Snapshot } from '@/data/knowledge/research-trends-b07';
import { b07TopicEvidenceById } from '@/data/knowledge/research-trends-b07-evidence';
import { b08Snapshot } from '@/data/knowledge/research-trends-b08';
import { b09Snapshot } from '@/data/knowledge/research-trends-b09';
import { b10Snapshot } from '@/data/knowledge/research-trends-b10';
import { b11Snapshot } from '@/data/knowledge/research-trends-b11';
import { hasDedicatedResearchTrendRoute } from '@/data/knowledge/research-trends-deep-dive';
import { tumorSpatialImmunitySnapshot } from '@/data/knowledge/tumor-spatial-immunity';
import { researchTrendNavigation, researchTrendTopics } from '@/data/research-trends-navigation';

export const MINI_REVIEW_PILOT_TOPIC_IDS = new Set(['H025', 'H003']);

export function isMiniReviewPilotTopic(topicId: string): boolean {
  return MINI_REVIEW_PILOT_TOPIC_IDS.has(topicId);
}

export function splitOverviewParagraphs(overview: string) {
  const [coreQuestion = '', reviewLine = '', comparisonBoundary = '', ...extraParagraphs] = overview
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return { coreQuestion, reviewLine, comparisonBoundary, extraParagraphs };
}

type ResearchSection = { section_id: string; title: string; body: string; source_ids: string[] };

function parseEvaluationTable(body: string) {
  const lines = body.trim().split(/\r?\n/).map((line) => line.trim());
  if (lines.length < 3 || lines.some((line) => !/(?<!\\)\|/.test(line))) {
    return null;
  }

  const [headers, separator, ...rows] = lines.map((line) => line.replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|')));

  if (headers.some((cell) => cell.length === 0) ||
      !separator.every((cell) => /^:?-{3,}:?$/.test(cell)) ||
      [separator, ...rows].some((row) => row.length !== headers.length)) {
    return null;
  }

  return { headers, rows };
}

export function extractEvaluationTableSection<T extends ResearchSection>(sections: T[]) {
  const tables = sections.flatMap((section, index) => {
    const table = parseEvaluationTable(section.body);
    return table ? [{ index, section, ...table }] : [];
  });
  const selected = tables.find(({ section }) => /跨研究比较维度|比较不同研究时应先看什么/.test(section.title)) ?? tables[0];
  if (!selected) return { evaluationTableSection: null, narrativeSections: sections.slice() };

  const { index, ...evaluationTableSection } = selected;
  const narrativeSections = sections.filter((_, sectionIndex) => sectionIndex !== index);
  return { evaluationTableSection, narrativeSections };
}

export function isTemplatedMethodExtra(
  field: 'workflow' | 'quality_control' | 'result_interpretation',
  value?: string,
): boolean {
  const text = value?.trim();
  if (!text) return true;

  switch (field) {
    case 'workflow':
      return text.startsWith('设计阶段先确定：') || text.includes('这项方法的直接测量或计算依据是：');
    case 'quality_control':
      return text.startsWith('用空白、阴性或基线对照界定背景');
    case 'result_interpretation':
      return text.includes('解读时，应确认结果与预先定义的研究问题、样本层级和对照相符');
  }
}

const explicitRelatedTopicIds = new Map<string, string[]>([
  ['H001', ['H014', 'H015', 'H002']],
  ['H002', ['H040', 'H001', 'H042']],
  ['H003', ['H040', 'H007', 'H002', 'H008']],
  ['H004', ['H026', 'H029', 'H006']],
  ['H005', ['H009', 'H007', 'H008']],
  ['H006', ['H007', 'H016', 'H040', 'H023']],
  ['H007', ['H006', 'H005', 'H009', 'H040']],
  ['H008', ['H022', 'H009', 'H025', 'H028']],
  ['H009', ['H005', 'H008', 'H007', 'H028']],
  ['H010', ['H009', 'H011', 'H036', 'H012']],
  ['H011', ['H010', 'H017', 'H026', 'H036']],
  ['H014', ['H001', 'H015']],
  ['H015', ['H001', 'H014']],
  ['H016', ['H007', 'H026', 'H005']],
  ['H017', ['H011', 'H029', 'H035']],
  ['H019', ['H020', 'H027', 'H042']],
  ['H020', ['H019', 'H042', 'H021']],
  ['H022', ['H025', 'H023', 'H024', 'H026', 'H008']],
  ['H023', ['H022', 'H006', 'H025', 'H024']],
  ['H024', ['H022', 'H023', 'H027', 'H025']],
  ['H025', ['H022', 'H026', 'H008', 'H027']],
  ['H026', ['H025', 'H037', 'H016', 'H027']],
  ['H027', ['H019', 'H025', 'H037', 'H026']],
  ['H028', ['H029', 'H008', 'H009', 'H030']],
  ['H029', ['H028', 'H009', 'H017', 'H004']],
  ['H031', ['H033', 'H038', 'H032']],
  ['H032', ['H041', 'H031']],
  ['H033', ['H031', 'H038']],
  ['H034', ['H035', 'H036', 'H010']],
  ['H036', ['H034', 'H035', 'H010', 'H011']],
  ['H037', ['H027', 'H026', 'H038']],
  ['H040', ['H003', 'H002', 'H007', 'H042']],
  ['H041', ['H032', 'H042', 'H006']],
  ['H042', ['H020', 'H019', 'H041', 'H040']],
  ['H044', ['H045', 'H043']],
  ['H045', ['H044', 'H043']],
  ['H046', ['H007', 'H003', 'H001', 'H009']],
  ['H047', ['H006', 'H005', 'H041', 'H004']],
  ['H048', ['H023', 'H022', 'H024', 'H041']],
  ['H049', ['H035', 'H036', 'H034', 'H017']],
  ['H050', ['H040', 'H002', 'H001', 'H015']],
]);

const publishedTopics = researchTrendTopics.filter((topic) => topic.status === 'published');
const publishedTopicsById = new Map(publishedTopics.map((topic) => [topic.id, topic]));

export function isMiniReviewEnabledTopic(topicId: string): boolean {
  const topic = publishedTopicsById.get(topicId);
  return topic !== undefined && !hasDedicatedResearchTrendRoute(topic.slug);
}

export function getRelatedResearchTopics(topicId: string, limit = 5) {
  const topic = publishedTopicsById.get(topicId);
  if (!topic) return [];

  const relatedIds = explicitRelatedTopicIds.get(topicId) ?? [];
  const candidateIds = new Set([
    ...relatedIds,
    ...publishedTopics.filter((item) => item.sectionId === topic.sectionId).map((item) => item.id),
    ...publishedTopics.filter((item) => item.groupId === topic.groupId).map((item) => item.id),
  ]);
  candidateIds.delete(topicId);

  return [...candidateIds].flatMap((id) => {
    const item = publishedTopicsById.get(id);
    if (!item) return [];

    let relationHint = '同领域延伸';
    if (relatedIds.includes(id)) relationHint = '跨专题关联';
    else if (item.sectionId === topic.sectionId) relationHint = '同方向专题';

    const { label, slug, href, groupId, groupLabel, sectionId, sectionLabel } = item;
    return [{ id, label, slug, href, groupId, groupLabel, sectionId, sectionLabel, relationHint }];
  }).slice(0, Math.max(0, limit));
}

const metadataSectionTitles = new Set([
  '概述', '研究进展', '研究技术', '研究工具和方法', '应用与疾病关联', '参考文献', '科研参考范围',
]);

type CorpusReference = { doi: string; url: string; title: string };
type CorpusSnapshot = {
  topics: {
    topic_id: string;
    sections: { title: string }[];
    methods: unknown[];
    timeline?: unknown[];
    shared_findings?: unknown[];
    references: CorpusReference[];
  }[];
};

const corpusSnapshots: CorpusSnapshot[] = [
  b01Snapshot, b02Snapshot, b03Snapshot, b04Snapshot, b05Snapshot,
  b06Snapshot, b07Snapshot, b08Snapshot, b09Snapshot, b10Snapshot, b11Snapshot,
];

export function getResearchTrendsCorpusMetrics() {
  const corpusTopics = corpusSnapshots.flatMap(({ topics }) => topics.map((topic) => ({
    id: topic.topic_id,
    sectionCount: b07TopicEvidenceById[topic.topic_id]?.argumentChains.length ??
      (topic.sections.filter((section) => !metadataSectionTitles.has(section.title.trim())).length ||
        Math.max(topic.timeline?.length ?? 0, topic.shared_findings?.length ?? 0)),
    methodCount: topic.methods.length,
    references: topic.references,
  })));
  corpusTopics.push({
    id: tumorSpatialImmunitySnapshot.hotspotId,
    sectionCount: tumorSpatialImmunitySnapshot.spatialThemes.length,
    methodCount: tumorSpatialImmunitySnapshot.spatialMethods.length,
    references: tumorSpatialImmunitySnapshot.references,
  });

  const references = corpusTopics.flatMap((topic) => topic.references);
  const uniqueReferences = new Set(references.map(({ doi, url, title }) =>
    (doi.trim() || url.trim() || title.trim()).toLowerCase(),
  ).filter(Boolean));
  const metricsByTopicId = Object.fromEntries(corpusTopics.map(({ id, sectionCount, methodCount, references }) => [
    id, { sectionCount, methodCount, referenceCount: references.length },
  ]));

  return {
    groupCount: researchTrendNavigation.length,
    topicCount: corpusTopics.length,
    uniqueReferenceCount: uniqueReferences.size,
    totalReferenceRecords: references.length,
    metricsByTopicId,
  };
}
