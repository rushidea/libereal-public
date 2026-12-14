import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import SiteFooter from '@/components/SiteFooter';
import { InteractiveReferencesSection, type ResearchReference } from '@/components/research/ResearchCitationControls';
import {
  MethodOverviewTable,
  MiniReviewBreadcrumb,
  MiniReviewChapter,
  MiniReviewDisclosure,
  MiniReviewField,
  MiniReviewHero,
  MiniReviewMethodDetails,
  MiniReviewScope,
  MiniReviewSectionHeading,
  MiniReviewSourceCitations,
  RelatedTopicsStrip,
  miniReviewStyles,
  type MiniReviewMethod,
} from '@/components/research/ResearchMiniReviewPrimitives';
import TumorSpatialImmunityToc, { tumorSpatialImmunityChapters } from '@/components/research/TumorSpatialImmunityToc';
import { spatialOrganizationTerms, tumorSpatialImmunitySnapshot } from '@/data/knowledge/tumor-spatial-immunity';
import { getRelatedResearchTopics, splitOverviewParagraphs } from '@/lib/research-trends-mini-review';
import { uiSurfaces } from '@/lib/ui-surfaces';

const heroArtwork = {
  webp: '/images/research/trends/h022-tumor-spatial-immunity.webp',
  avif: '/images/research/trends/h022-tumor-spatial-immunity.avif',
  alt: '',
};

export const metadata: Metadata = {
  title: '肿瘤空间免疫研究热点',
  description: '介绍肿瘤不同组织部位的免疫状态，以及多种癌症中反复出现的空间免疫共性和差异。',
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  other: { bingbot: 'noindex, nofollow, noarchive' },
};

export default function TumorSpatialImmunityPage() {
  const topic = tumorSpatialImmunitySnapshot;
  const chapters = tumorSpatialImmunityChapters;
  const references: ResearchReference[] = topic.references.map((reference) => ({
    number: reference.number,
    id: reference.id,
    title: reference.title,
    metaLine: `${reference.citation} (${reference.year})`,
    sourceTypeLabel: reference.sourceType === 'review' ? '综述' : '原始研究',
    url: reference.url,
    linkLabel: reference.doi ? `DOI ${reference.doi}` : '查看原文',
  }));
  const referenceById = new Map(references.map((reference) => [reference.id, reference]));
  const methods: MiniReviewMethod[] = topic.spatialMethods.map((method) => ({ ...method, number: method.displayOrder }));

  return (
    <div className={`${uiSurfaces.page} min-h-screen pb-16 tabular-nums lg:pb-0`}>
      <AdaptiveHeader showNav />
      <main id="page-top" className="mx-auto w-full max-w-7xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <MiniReviewBreadcrumb groupLabel="免疫与肿瘤" sectionLabel="空间免疫与细胞治疗" topicId={topic.hotspotId} />
        <MiniReviewHero
          topicId={topic.hotspotId}
          researchWindow={topic.researchWindow}
          methodCount={methods.length}
          referenceCount={references.length}
          title={topic.title}
          subtitle={topic.subtitle}
          overview={splitOverviewParagraphs(topic.summary)}
          scopeNote={topic.scopeNote}
          heroArtwork={heroArtwork}
          footerNote={`内容复核至 ${topic.asOfDate.replaceAll('-', '.')}`}
        />
        <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10 xl:gap-14">
          <TumorSpatialImmunityToc />
          <div className="min-w-0">
            <MiniReviewChapter
              chapter={chapters.locations}
              title="同一病灶内，不同区域承担不同的免疫作用"
              intro="空间免疫研究首先要区分免疫细胞所在的组织部位。免疫细胞进入肿瘤实质、停留在侵袭边缘、聚集在血管周围或形成三级淋巴结构，分别反映不同的生物学状态。"
            >
              <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {spatialOrganizationTerms.map((term) => (
                  <li key={term.label} className={`p-4 ${miniReviewStyles.card}`}>
                    <p className={`font-mono font-medium tabular-nums ${miniReviewStyles.cardMeta}`}>{term.label}</p>
                    <h3 className={`mt-2 ${miniReviewStyles.cardTitle}`}>{term.title}</h3>
                    <p className={`mt-2 ${miniReviewStyles.cardBody}`}>{term.text}</p>
                  </li>
                ))}
              </ol>
            </MiniReviewChapter>

            <MiniReviewChapter
              chapter={chapters.themes}
              title="多种癌症中反复出现的空间免疫现象"
              intro="以下五类现象来自多种实体瘤研究。每一项先说明该部位的免疫特点，展开后可查看跨癌症的共同点、不同癌症中的差异，以及研究设计需要注意的内容。"
            >
              <div className="space-y-3">
                {topic.spatialThemes.map((theme) => (
                  <MiniReviewDisclosure
                    key={theme.id}
                    number={theme.displayOrder}
                    title={theme.title}
                    label={theme.location}
                    summary={theme.immuneDifference}
                  >
                    <dl className="space-y-4">
                      <MiniReviewField label="共同点">{theme.commonality}</MiniReviewField>
                      <MiniReviewField label="不同癌症中的差异">{theme.variation}</MiniReviewField>
                      <MiniReviewField label="研究设计需要注意什么" boundary>{theme.researchValue}</MiniReviewField>
                    </dl>
                    <MiniReviewSourceCitations sourceIds={theme.sourceIds} referenceById={referenceById} />
                  </MiniReviewDisclosure>
                ))}
              </div>
            </MiniReviewChapter>

            <MiniReviewChapter
              chapter={chapters.methods}
              title="如何选择空间免疫研究技术"
              intro="各种技术测量不同的对象。空间 RNA 记录基因表达的位置，多重蛋白成像直接观察蛋白和细胞，免疫受体组库分析用于追踪淋巴细胞克隆。展开技术卡可查看测量原理、样本设计、实验与分析流程、质控与独立确认，以及结果能解释到哪一步。"
            >
              <MethodOverviewTable methods={methods} />
              <MiniReviewMethodDetails methods={methods} referenceById={referenceById} />
            </MiniReviewChapter>

            <InteractiveReferencesSection
              references={references}
              heading={<MiniReviewSectionHeading id="references-heading" number={chapters.references.number} label={chapters.references.label} title="代表性论文与综述" />}
              description="以下文献覆盖乳腺癌、结直肠癌、胰腺癌、肺癌、黑色素瘤、肾癌、脑肿瘤、卵巢癌、尿路上皮癌、头颈癌和皮肤鳞状细胞癌等研究。列表按发表年份排列，并将原始研究与综述分开标注。"
            />
            <MiniReviewScope>
              本页整理公开发表的研究和综述，供科研人员了解方向进展。实验设计仍需结合具体癌症、病灶、取样时间和所用技术；本页仅供科研参考，不提供诊疗建议或治疗推荐。
            </MiniReviewScope>
            <RelatedTopicsStrip topics={getRelatedResearchTopics(topic.hotspotId)} />
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
