import type { Metadata } from 'next';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ResearchTrendWetLabLinks } from '@/components/protocols/CrossModuleLinks';
import SiteFooter from '@/components/SiteFooter';
import { getWetLabLinksForResearchTrend } from '@/data/knowledge-cross-links';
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
import ResearchDeepDiveToc from '@/components/research/ResearchDeepDiveToc';
import { tumorSpatialImmunityChapters } from '@/components/research/TumorSpatialImmunityToc';
import { spatialOrganizationTerms, tumorSpatialImmunitySnapshot } from '@/data/knowledge/tumor-spatial-immunity';
import { getRelatedResearchTopics, splitOverviewParagraphs } from '@/lib/research-trends-mini-review';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import { getResearchTrendArtwork } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';

const h022Artwork = getResearchTrendArtwork('H022');
const heroArtwork = h022Artwork
  ? { webp: h022Artwork.webp, avif: h022Artwork.avif, alt: h022Artwork.alt }
  : undefined;

const chapters = {
  ...tumorSpatialImmunityChapters,
  locations: { ...tumorSpatialImmunityChapters.locations, label: '肿瘤免疫状态的空间分布' },
  themes: { ...tumorSpatialImmunityChapters.themes, label: '跨癌种空间免疫特征', description: '跨癌种共性与癌种间异质性' },
  methods: {
    ...tumorSpatialImmunityChapters.methods,
    label: '空间免疫研究技术与方法学比较',
    description: '原理、流程、质控与证据推断边界',
  },
};
const tocItems = Object.values(chapters);

export const metadata: Metadata = buildSeoPageMetadata({
  title: '肿瘤空间免疫研究热点',
  description: '概述肿瘤不同组织区域的免疫状态与三级淋巴结构特征，比较跨癌种空间免疫共性、异质性及主流空间组学研究方法。LIBEREAL 科研知识库。',
  path: '/research/trends/tumor-spatial-immunity',
  type: 'article',
});

export default function TumorSpatialImmunityPage() {
  const topic = tumorSpatialImmunitySnapshot;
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
      <main id="page-top" className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">
        <MiniReviewHero
          breadcrumb={<MiniReviewBreadcrumb groupLabel="免疫与肿瘤" sectionLabel="空间免疫与细胞治疗" topicId={topic.hotspotId} />}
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
          <ResearchDeepDiveToc items={tocItems} showMobileBackToTop />
          <div className="min-w-0">
            <MiniReviewChapter
              chapter={chapters.locations}
              intro="免疫细胞进入肿瘤实质、停留于侵袭边缘、聚集于血管周围或形成三级淋巴结构，对应不同的组织位置与免疫状态。"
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
              intro="以下五类空间免疫现象均见于多种实体瘤研究。各条目归纳相应组织区域的免疫特征、跨癌种共性、癌种间异质性与实验设计要点。"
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
                      <MiniReviewField label="跨癌种共性">{theme.commonality}</MiniReviewField>
                      <MiniReviewField label="癌种间异质性">{theme.variation}</MiniReviewField>
                      <MiniReviewField label="实验设计要点" boundary>{theme.researchValue}</MiniReviewField>
                    </dl>
                    <MiniReviewSourceCitations sourceIds={theme.sourceIds} referenceById={referenceById} />
                  </MiniReviewDisclosure>
                ))}
              </div>
            </MiniReviewChapter>

            <MiniReviewChapter
              chapter={chapters.methods}
              intro="空间 RNA 测量记录基因表达及其组织位置，多重蛋白成像解析蛋白与细胞分布，免疫受体组库分析追踪淋巴细胞克隆。各条目列出测量原理、样本设计、实验与分析流程、质控与独立确认以及证据推断边界。"
            >
              <MethodOverviewTable methods={methods} />
              <MiniReviewMethodDetails methods={methods} referenceById={referenceById} />
              {(() => {
                const wetLabLinks = getWetLabLinksForResearchTrend(topic.hotspotId);
                return (
                  <ResearchTrendWetLabLinks
                    protocols={wetLabLinks.protocols}
                    buffers={wetLabLinks.buffers}
                  />
                );
              })()}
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
