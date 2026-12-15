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
        follow: false,
        nocache: true,
        googleBot: { index: false, follow: false, noimageindex: true },
      },
      other: { bingbot: 'noindex, nofollow, noarchive' },
    };
  }
  return {
    title: `${result.topic.title}研究热点`,
    description: result.topic.overview.split('\n')[0],
    robots: {
      index: false,
      follow: false,
      nocache: true,
      googleBot: { index: false, follow: false, noimageindex: true },
    },
    other: { bingbot: 'noindex, nofollow, noarchive' },
  };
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

const topicHeroArtwork: Readonly<Record<string, { webp: string; avif: string; alt: string }>> = {
  H001: { webp: '/images/research/trends/h001-structure-interaction.webp', avif: '/images/research/trends/h001-structure-interaction.avif', alt: '' },
  H002: { webp: '/images/research/trends/h002-ai-molecular-design.webp', avif: '/images/research/trends/h002-ai-molecular-design.avif', alt: '' },
  H005: { webp: '/images/research/trends/b02-single-cell-perturbation.webp', avif: '/images/research/trends/b02-single-cell-perturbation.avif', alt: '' },
  H006: { webp: '/images/research/trends/b02-single-cell-perturbation.webp', avif: '/images/research/trends/b02-single-cell-perturbation.avif', alt: '' },
  H007: { webp: '/images/research/trends/b02-single-cell-perturbation.webp', avif: '/images/research/trends/b02-single-cell-perturbation.avif', alt: '' },
  H014: { webp: '/images/research/trends/h014-cryo-em.webp', avif: '/images/research/trends/h014-cryo-em.avif', alt: '' },
  H015: { webp: '/images/research/trends/h015-de-novo-design.webp', avif: '/images/research/trends/h015-de-novo-design.avif', alt: '' },
  H016: { webp: '/images/research/trends/b02-single-cell-perturbation.webp', avif: '/images/research/trends/b02-single-cell-perturbation.avif', alt: '' },
  H017: { webp: '/images/research/trends/b08-aging-neural-atlas.webp', avif: '/images/research/trends/b08-aging-neural-atlas.avif', alt: '' },
  H018: { webp: '/images/research/trends/b08-aging-neural-atlas.webp', avif: '/images/research/trends/b08-aging-neural-atlas.avif', alt: '' },
  H019: { webp: '/images/research/trends/b03-organoid-organ-chip.webp', avif: '/images/research/trends/b03-organoid-organ-chip.avif', alt: '' },
  H020: { webp: '/images/research/trends/b03-organoid-organ-chip.webp', avif: '/images/research/trends/b03-organoid-organ-chip.avif', alt: '' },
  H021: { webp: '/images/research/trends/b03-organoid-organ-chip.webp', avif: '/images/research/trends/b03-organoid-organ-chip.avif', alt: '' },
  H023: { webp: '/images/research/trends/b05-tumor-immune-therapy.webp', avif: '/images/research/trends/b05-tumor-immune-therapy.avif', alt: '' },
  H024: { webp: '/images/research/trends/b05-tumor-immune-therapy.webp', avif: '/images/research/trends/b05-tumor-immune-therapy.avif', alt: '' },
  H025: { webp: '/images/research/trends/b01-tumor-ecosystem.webp', avif: '/images/research/trends/b01-tumor-ecosystem.avif', alt: '' },
  H026: { webp: '/images/research/trends/b01-tumor-ecosystem.webp', avif: '/images/research/trends/b01-tumor-ecosystem.avif', alt: '' },
  H027: { webp: '/images/research/trends/b05-tumor-immune-therapy.webp', avif: '/images/research/trends/b05-tumor-immune-therapy.avif', alt: '' },
  H028: { webp: '/images/research/trends/b08-aging-neural-atlas.webp', avif: '/images/research/trends/b08-aging-neural-atlas.avif', alt: '' },
  H029: { webp: '/images/research/trends/b08-aging-neural-atlas.webp', avif: '/images/research/trends/b08-aging-neural-atlas.avif', alt: '' },
  H030: { webp: '/images/research/trends/b10-neurodiagnostic-clinical-data.webp', avif: '/images/research/trends/b10-neurodiagnostic-clinical-data.avif', alt: '' },
  H031: { webp: '/images/research/trends/b09-pathogen-vaccine-delivery.webp', avif: '/images/research/trends/b09-pathogen-vaccine-delivery.avif', alt: '' },
  H032: { webp: '/images/research/trends/b09-pathogen-vaccine-delivery.webp', avif: '/images/research/trends/b09-pathogen-vaccine-delivery.avif', alt: '' },
  H033: { webp: '/images/research/trends/b09-pathogen-vaccine-delivery.webp', avif: '/images/research/trends/b09-pathogen-vaccine-delivery.avif', alt: '' },
  H034: { webp: '/images/research/trends/b04-microbiome-metabolism.webp', avif: '/images/research/trends/b04-microbiome-metabolism.avif', alt: '' },
  H035: { webp: '/images/research/trends/b04-microbiome-metabolism.webp', avif: '/images/research/trends/b04-microbiome-metabolism.avif', alt: '' },
  H036: { webp: '/images/research/trends/b04-microbiome-metabolism.webp', avif: '/images/research/trends/b04-microbiome-metabolism.avif', alt: '' },
  H037: { webp: '/images/research/trends/b05-tumor-immune-therapy.webp', avif: '/images/research/trends/b05-tumor-immune-therapy.avif', alt: '' },
  H038: { webp: '/images/research/trends/b10-neurodiagnostic-clinical-data.webp', avif: '/images/research/trends/b10-neurodiagnostic-clinical-data.avif', alt: '' },
  H041: { webp: '/images/research/trends/b09-pathogen-vaccine-delivery.webp', avif: '/images/research/trends/b09-pathogen-vaccine-delivery.avif', alt: '' },
  H042: { webp: '/images/research/trends/b03-organoid-organ-chip.webp', avif: '/images/research/trends/b03-organoid-organ-chip.avif', alt: '' },
  H043: { webp: '/images/research/trends/b10-neurodiagnostic-clinical-data.webp', avif: '/images/research/trends/b10-neurodiagnostic-clinical-data.avif', alt: '' },
  H044: { webp: '/images/research/trends/b10-neurodiagnostic-clinical-data.webp', avif: '/images/research/trends/b10-neurodiagnostic-clinical-data.avif', alt: '' },
  H045: { webp: '/images/research/trends/b10-neurodiagnostic-clinical-data.webp', avif: '/images/research/trends/b10-neurodiagnostic-clinical-data.avif', alt: '' },
  H046: { webp: '/images/research/trends/h046-ai-virtual-cells.webp', avif: '/images/research/trends/h046-ai-virtual-cells.avif', alt: '' },
  H047: { webp: '/images/research/trends/h047-rna-epigenetic-editing.webp', avif: '/images/research/trends/h047-rna-epigenetic-editing.avif', alt: '' },
  H048: { webp: '/images/research/trends/h048-autoimmune-in-vivo-cart.webp', avif: '/images/research/trends/h048-autoimmune-in-vivo-cart.avif', alt: '' },
  H049: { webp: '/images/research/trends/h049-incretin-metabolic-regulation.webp', avif: '/images/research/trends/h049-incretin-metabolic-regulation.avif', alt: '' },
  H050: { webp: '/images/research/trends/h050-protein-degradation-molecular-glues.webp', avif: '/images/research/trends/h050-protein-degradation-molecular-glues.avif', alt: '' },
  H040: { webp: '/images/research/trends/h040-phenotypic-screening.webp', avif: '/images/research/trends/h040-phenotypic-screening.avif', alt: '' },
  H003: { webp: '/images/research/trends/h003-ai-phenotyping.webp', avif: '/images/research/trends/h003-ai-phenotyping.avif', alt: '' },
  H004: { webp: '/images/research/trends/h004-long-read-pangenome.webp', avif: '/images/research/trends/h004-long-read-pangenome.avif', alt: '' },
  H008: { webp: '/images/research/trends/h008-spatial-multiomics.webp', avif: '/images/research/trends/h008-spatial-multiomics.avif', alt: '' },
  H009: { webp: '/images/research/trends/h009-single-cell-multimodal.webp', avif: '/images/research/trends/h009-single-cell-multimodal.avif', alt: '' },
  H010: { webp: '/images/research/trends/b07-multiomics-networks.webp', avif: '/images/research/trends/b07-multiomics-networks.avif', alt: '' },
  H011: { webp: '/images/research/trends/b07-multiomics-networks.webp', avif: '/images/research/trends/b07-multiomics-networks.avif', alt: '' },
  H012: { webp: '/images/research/trends/b07-multiomics-networks.webp', avif: '/images/research/trends/b07-multiomics-networks.avif', alt: '' },
};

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
