import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { miniReviewStyles } from '@/components/research/ResearchMiniReviewPrimitives';
import ResearchTopicMiniReview from '@/components/research/ResearchTopicMiniReview';
import { b07TopicEvidenceById } from '@/data/knowledge/research-trends-b07-evidence';
import {
  getResearchDeepDiveTopicBySlug,
  hasDedicatedResearchTrendRoute,
} from '@/data/knowledge/research-trends-deep-dive';
import { researchTrendTopicBySlug, researchTrendTopics } from '@/data/research-trends-navigation';
import { scenes, type SceneResource } from '@/data/scenes';
import { getRelatedResearchTopics } from '@/lib/research-trends-mini-review';
import { buildSeoPageMetadata, enrichSeoDescription } from '@/lib/seo/page-metadata';
import { getResearchTrendHeroArtworkMap } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const dynamicParams = false;

export function generateStaticParams() {
  return researchTrendTopics
    .filter((topic) => !hasDedicatedResearchTrendRoute(topic.slug))
    .map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = getResearchDeepDiveTopicBySlug(slug);
  if (!result) {
    const topic = researchTrendTopicBySlug.get(slug);
    if (!topic) return {};
    return {
      title: `${topic.label}研究热点`,
      description: `${topic.label}专题已纳入 Libereal 2020–2026 生命科学与医学研究热点知识体系。`,
      robots: {
        index: false,
        follow: true,
      },
    };
  }
  const overviewLead = result.topic.overview.split('\n')[0] ?? '';
  const description = enrichSeoDescription(
    overviewLead,
    `涵盖 ${result.topic.title} 的核心研究方向、代表性方法学比较与原始文献来源。LIBEREAL 生命科学研究热点知识库。`,
  );
  return buildSeoPageMetadata({
    title: `${result.topic.title}研究热点`,
    description,
    path: `/research/trends/${slug}`,
    type: 'article',
  });
}

const publicToolLabelsByTopic: Readonly<Record<string, readonly string[]>> = {
  H001: ['RCSB Protein Data Bank', 'AlphaFold Protein Structure Database', 'ColabFold'],
  H002: ['ChEMBL', 'PubChem', 'DeepChem', 'AutoDock Vina', 'RDKit'],
  H003: ['CellProfiler'],
  H006: ['CHOPCHOP'],
  H007: ['Scanpy'],
  H008: ['Scanpy'],
  H009: ['Scanpy'],
  H014: ['Electron Microscopy Data Bank', 'EMPIAR', 'RELION'],
  H015: ['ProteinMPNN', 'RFdiffusion'],
  H040: ['CellProfiler', 'Scanpy', 'CHOPCHOP'],
  H046: ['Human Cell Atlas', 'CELLxGENE Discover', 'Scanpy', 'scvi-tools'],
  H047: ['CHOPCHOP', 'CRISPOR', 'Cas-OFFinder', 'CRISPResso2', 'RNAcentral'],
  H048: ['CellMarker', 'ImmPort', 'FlowRepository', 'Single Cell Portal'],
  H049: ['UniProt'],
  H050: ['UniProt', 'ProteomeXchange', 'PRIDE Archive', 'MaxQuant'],
};

type RelatedPublicTool = Pick<SceneResource, 'label' | 'href' | 'description'>;

const topicHeroArtwork = getResearchTrendHeroArtworkMap();

function getRelatedPublicTools(topicId: string): RelatedPublicTool[] {
  const labels = publicToolLabelsByTopic[topicId] ?? [];
  const toolsByLabel = new Map<string, RelatedPublicTool>();
  for (const scene of scenes) {
    for (const tool of scene.analysisSoftware ?? []) {
      if (!toolsByLabel.has(tool.label)) {
        toolsByLabel.set(tool.label, tool);
      }
    }
  }
  return labels.flatMap((label) => {
    const tool = toolsByLabel.get(label);
    return tool ? [tool] : [];
  });
}

type ResearchTrendTopicRoute = (typeof researchTrendTopics)[number];

function ResearchTopicSkeletonPage({ topic }: { topic: ResearchTrendTopicRoute }) {
  const relatedTopics = researchTrendTopics.filter(
    (item) => item.sectionId === topic.sectionId && item.id !== topic.id,
  );

  return (
    <div className={`${uiSurfaces.page} min-h-screen pb-16 tabular-nums lg:pb-0`}>
      <AdaptiveHeader showNav />
      <main className="mx-auto w-full max-w-5xl px-4 pb-24 pt-10 sm:px-6 sm:pt-16">
        <header className="border-b border-[var(--brand-color-border)] pb-10 sm:pb-14">
          <div className={`flex flex-wrap items-center gap-2 font-medium ${miniReviewStyles.meta}`}>
            <span className={uiSurfaces.badge}>专题建设中</span>
            <span className="font-mono">{topic.id} · 2020–2026</span>
          </div>
          <p className={`mt-6 font-medium ${miniReviewStyles.meta}`}>
            {topic.groupLabel} <span className="px-1.5" aria-hidden="true">/</span> {topic.sectionLabel}
          </p>
          <h1 className={`mt-4 max-w-4xl ${miniReviewStyles.displayTitle}`}>
            {topic.label}
          </h1>
          <p className={`mt-6 max-w-3xl ${miniReviewStyles.body}`}>
            该专题已纳入 Libereal 生命科学与医学研究热点知识体系。研究简报、证据地图和代表性文献完成审核后，将在此发布完整内容。
          </p>
          <Link href="/research/trends" className={`mt-7 text-[length:var(--type-button)] hover:underline hover:underline-offset-4 ${miniReviewStyles.link}`}>
            返回研究热点
          </Link>
        </header>

        <section className="py-10 sm:py-14">
          <h2 className={miniReviewStyles.sectionTitle}>同一方向的专题</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {relatedTopics.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className={`block min-h-[44px] p-4 transition-colors hover:bg-[var(--brand-color-bg-hover)] ${miniReviewStyles.card} ${uiSurfaces.focusRing}`}
              >
                <span className={`font-mono ${miniReviewStyles.cardMeta}`}>{item.id}</span>
                <span className={`mt-1 block ${miniReviewStyles.cardTitle}`}>{item.label}</span>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}

export default async function ResearchTopicPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const navTopic = researchTrendTopicBySlug.get(slug);
  if (!navTopic) notFound();

  const result = getResearchDeepDiveTopicBySlug(slug);
  if (!result || navTopic.status !== 'published') return <ResearchTopicSkeletonPage topic={navTopic} />;

  const { batchId, batchTitle, topic } = result;
  return (
    <ResearchTopicMiniReview
      topic={topic}
      batchId={batchId}
      batchTitle={batchTitle}
      navTopic={navTopic}
      structuredEvidence={b07TopicEvidenceById[topic.topic_id]}
      heroArtwork={topicHeroArtwork[topic.topic_id]}
      relatedPublicTools={getRelatedPublicTools(topic.topic_id)}
      relatedTopics={getRelatedResearchTopics(topic.topic_id)}
    />
  );
}
