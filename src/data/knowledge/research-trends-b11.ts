import type { ResearchDeepDiveMethodExtras, ResearchDeepDiveSharedFinding } from './research-deep-dive-public';
import snapshot from './research-trends-b11.generated.json';
import type { ResearchProgressTimelineItem } from './research-trends-later-timelines';

type B11Section = { section_id: string; title: string; body: string; source_ids: string[] };
type B11Method = {
  method_id: string;
  display_order: number;
  category: string;
  title: string;
  principle: string;
  answers: string;
  sample_design: string;
  limitations: string;
  source_ids: string[];
} & Required<ResearchDeepDiveMethodExtras>;
type B11Reference = {
  source_id: string;
  title: string;
  authors: string;
  journal: string;
  published_date: string;
  doi: string;
  pmid: string;
  url: string;
  source_type: string;
  study_context: string;
  study_design: string;
  usable_for: string;
  limitations: string;
};
type B11Topic = {
  topic_id: string;
  title: string;
  topic_role: string;
  overview: string;
  sections: B11Section[];
  methods: B11Method[];
  shared_findings: ResearchDeepDiveSharedFinding[];
  timeline: ResearchProgressTimelineItem[];
  references: B11Reference[];
};

export const b11Snapshot: {
  schema_version: string;
  batch_id: string;
  title: string;
  publication_status: string;
  frontend_status: string;
  topics: B11Topic[];
} = snapshot;

export const b11TopicRoutes = [
  { topicId: 'H046', slug: 'ai-virtual-cells-biological-foundation-models', shortLabel: 'AI 虚拟细胞与生物基础模型' },
  { topicId: 'H047', slug: 'rna-editing-epigenetic-editing', shortLabel: 'RNA 编辑与表观遗传编辑' },
  { topicId: 'H048', slug: 'autoimmune-immune-reset-in-vivo-car-t', shortLabel: '自身免疫免疫重置与体内原位 CAR-T' },
  { topicId: 'H049', slug: 'incretin-multi-receptor-metabolic-regulation', shortLabel: '肠促胰素多靶点信号与跨器官代谢调控' },
  { topicId: 'H050', slug: 'targeted-protein-degradation-molecular-glues', shortLabel: '靶向蛋白降解与分子胶' },
] as const;

export function getB11TopicBySlug(slug: string) {
  const route = b11TopicRoutes.find((item) => item.slug === slug);
  if (!route) return null;
  const topic = b11Snapshot.topics.find((item) => item.topic_id === route.topicId);
  return topic ? { route, topic } : null;
}
