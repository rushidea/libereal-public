import Link from 'next/link';
import { ArrowRight, Compass } from 'lucide-react';
import AdaptiveHeader from '@/components/AdaptiveHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { ResearchTrendWetLabLinks } from '@/components/protocols/CrossModuleLinks';
import SiteFooter from '@/components/SiteFooter';
import {
  getRelatedScenesForTrend,
  getWetLabLinksForResearchTrend,
} from '@/data/knowledge-cross-links';
import type { ResearchTopicStructuredEvidence } from '@/data/knowledge/research-trends-b07-evidence';
import type { getResearchDeepDiveTopicBySlug } from '@/data/knowledge/research-trends-deep-dive';
import { researchTrendsSnapshot } from '@/data/knowledge/research-trends';
import type { researchTrendTopics } from '@/data/research-trends-navigation';
import type { SceneResource } from '@/data/scenes';
import {
  extractEvaluationTableSection,
  isTemplatedMethodExtra,
  splitOverviewParagraphs,
  type getRelatedResearchTopics,
} from '@/lib/research-trends-mini-review';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { InteractiveReferencesSection, type ResearchReference } from './ResearchCitationControls';
import ResearchDeepDiveToc, { type DeepDiveTocItem } from './ResearchDeepDiveToc';
import {
  MethodOverviewTable,
  MiniReviewBreadcrumb,
  MiniReviewChapter,
  MiniReviewComparisonTable,
  MiniReviewDisclosure,
  MiniReviewField,
  MiniReviewHero,
  MiniReviewMethodDetails,
  MiniReviewScope,
  MiniReviewSectionHeading,
  MiniReviewSourceCitations,
  RelatedTopicsStrip,
  miniReviewStyles,
  type MiniReviewArtwork,
  type MiniReviewMethod,
} from './ResearchMiniReviewPrimitives';

type ResearchTopic = NonNullable<ReturnType<typeof getResearchDeepDiveTopicBySlug>>['topic'];
type RelatedPublicTool = Pick<SceneResource, 'label' | 'href' | 'description'>;

const sourceTypeLabels: Readonly<Record<string, string>> = {
  primary_research: '原始研究',
  'original-research': '原始研究',
  review: '综述',
  protocol: '实验协议',
  'software-method': '软件与方法',
  'comparative-study': '比较研究',
  benchmark: '基准研究',
  methodology: '方法学',
  guideline: '指南',
  standard: '标准',
  recommendation: '建议',
  consensus: '共识',
  commentary: '评论',
  editorial: '述评',
  program: '研究计划',
  government_program: '公共研究计划',
  resource: '公共资源',
};

const metadataSectionTitles = new Set([
  '概述', '研究进展', '研究技术', '研究工具和方法', '应用与疾病关联', '参考文献', '科研参考范围',
]);
const evaluationTableTitle = '跨研究比较维度';

function ReviewParagraphs({ text }: { text: string }) {
  return (
    <div className={`space-y-3 wrap-anywhere ${miniReviewStyles.body}`}>
      {text.split(/\n\s*\n/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
    </div>
  );
}

export default function ResearchTopicMiniReview({
  topic,
  batchId,
  batchTitle,
  navTopic,
  structuredEvidence,
  heroArtwork,
  relatedPublicTools,
  relatedTopics,
}: {
  topic: ResearchTopic;
  batchId: string;
  batchTitle: string;
  navTopic: Pick<(typeof researchTrendTopics)[number], 'groupLabel' | 'sectionLabel'>;
  structuredEvidence?: ResearchTopicStructuredEvidence;
  heroArtwork?: MiniReviewArtwork;
  relatedPublicTools: readonly RelatedPublicTool[];
  relatedTopics: ReturnType<typeof getRelatedResearchTopics>;
}) {
  const contentSections = topic.sections.filter((section) => !metadataSectionTitles.has(section.title.trim()));
  const { evaluationTableSection, narrativeSections } = extractEvaluationTableSection(contentSections);
  const progressSection = topic.sections.find((section) => section.title === '研究进展');
  const applicationSection = topic.sections.find((section) => section.title === '应用与疾病关联');
  const scopeSection = topic.sections.find((section) => section.title === '科研参考范围');
  const milestones = [...(structuredEvidence?.progressMilestones ?? [])].sort((a, b) => a.displayOrder - b.displayOrder);
  const argumentChains = [...(structuredEvidence?.argumentChains ?? [])].sort((a, b) => a.displayOrder - b.displayOrder);
  const applications = [...(structuredEvidence?.applicationScenarios ?? [])].sort((a, b) => a.displayOrder - b.displayOrder);
  const timeline = 'timeline' in topic ? [...(topic.timeline ?? [])].sort((a, b) => a.display_order - b.display_order) : [];
  const sharedFindings = [...(topic.shared_findings ?? [])].sort((a, b) => a.display_order - b.display_order);

  const references: ResearchReference[] = topic.references.map((reference, index) => ({
    id: reference.source_id,
    number: index + 1,
    title: reference.title,
    metaLine: [reference.authors, reference.journal, reference.published_date].filter(Boolean).join(' · '),
    contextLine: [reference.study_context, reference.study_design].filter(Boolean).join('；'),
    sourceTypeLabel: sourceTypeLabels[reference.source_type] ?? reference.source_type,
    url: reference.url,
    linkLabel: reference.doi ? `DOI ${reference.doi}` : reference.pmid ? `PMID ${reference.pmid}` : '查看原文',
  }));
  const referenceById = new Map(references.map((reference) => [reference.id, reference]));

  const methods: MiniReviewMethod[] = [...topic.methods].sort((a, b) => a.display_order - b.display_order).map((method) => ({
    id: method.method_id,
    number: method.display_order,
    title: method.title,
    category: method.category,
    principle: method.principle,
    answers: method.answers,
    sampleDesign: method.sample_design,
    limitations: method.limitations,
    workflow: isTemplatedMethodExtra('workflow', method.workflow) ? undefined : method.workflow,
    qualityControl: isTemplatedMethodExtra('quality_control', method.quality_control) ? undefined : method.quality_control,
    resultInterpretation: isTemplatedMethodExtra('result_interpretation', method.result_interpretation) ? undefined : method.result_interpretation,
    sourceIds: method.source_ids,
  }));

  const tocItems: DeepDiveTocItem[] = [];
  function addChapter(id: string, label: string) {
    const chapter = { id, label, number: String(tocItems.length + 1).padStart(2, '0') };
    tocItems.push(chapter);
    return chapter;
  }

  addChapter('overview', '综述导读');
  const evolutionChapter = milestones.length || timeline.length ? addChapter('research-evolution', '研究脉络演进') : null;
  const synthesisChapter = progressSection || contentSections.length || argumentChains.length ? addChapter('core-synthesis', '核心议题与实证依据') : null;
  const sharedChapter = sharedFindings.length ? addChapter('shared-findings', '跨研究共识与外推边界') : null;
  const methodsChapter = addChapter('research-methods', '研究技术与方法学比较');
  const applicationsChapter = applicationSection || applications.length || relatedPublicTools.length ? addChapter('applications', '转化应用与疾病关联') : null;
  const referencesChapter = addChapter('references', '参考文献与延伸阅读');

  const chronologicalEntries = timeline.length > 0 ? (
    <ol id={applicationsChapter ? undefined : 'applications'} className="scroll-mt-20 lg:scroll-mt-6">
      {timeline.map((item) => (
        <li key={item.display_order} className="grid gap-2 pb-5 last:pb-0 sm:grid-cols-[4rem_minmax(0,1fr)]">
          <time dateTime={String(item.year)} className={`font-mono font-medium tabular-nums ${miniReviewStyles.meta}`}>{item.year}</time>
          <div>
            <ReviewParagraphs text={item.discovery} />
            <p className={`mt-2 border-l-2 border-[var(--brand-color-border)] pl-3 ${miniReviewStyles.body}`}>{item.application}</p>
            <MiniReviewSourceCitations sourceIds={item.source_ids} referenceById={referenceById} />
          </div>
        </li>
      ))}
    </ol>
  ) : null;

  return (
    <div className={`${uiSurfaces.page} min-h-screen pb-16 tabular-nums lg:pb-0`}>
      <AdaptiveHeader showNav />
      <main id="page-top" tabIndex={-1} className="mx-auto w-full max-w-7xl px-4 pb-20 sm:px-6">
        <MiniReviewHero
          breadcrumb={<MiniReviewBreadcrumb {...navTopic} topicId={topic.topic_id} />}
          topicId={topic.topic_id}
          researchWindow={researchTrendsSnapshot.researchWindow}
          methodCount={methods.length}
          referenceCount={references.length}
          title={topic.title}
          overview={splitOverviewParagraphs(topic.overview)}
          heroArtwork={heroArtwork}
          footerNote={`${batchId} · ${batchTitle}`}
        />
        <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10 xl:gap-14">
          <ResearchDeepDiveToc items={tocItems} />
          <div className="min-w-0">
            {evolutionChapter ? (
              <MiniReviewChapter chapter={evolutionChapter}>
                <div id="research-progress" className="scroll-mt-20 lg:scroll-mt-6">
                  {milestones.length > 0 ? (
                    <ol className="ml-1 border-l border-[var(--brand-color-border)] pl-4 sm:pl-6">
                      {milestones.map((milestone) => (
                        <li key={milestone.milestoneId} className="relative pb-6 last:pb-0 before:absolute before:top-1.5 before:-left-[calc(1rem+3px)] before:size-[6px] before:rounded-full before:bg-[var(--brand-color-primary)] sm:before:-left-[calc(1.5rem+3px)]">
                          <p className={`font-mono font-medium tabular-nums ${miniReviewStyles.meta}`}>{milestone.timeframe}</p>
                          <h3 className={`mt-1 ${miniReviewStyles.cardTitle}`}>{milestone.title}</h3>
                          <p className={`mt-1 ${miniReviewStyles.body}`}>{milestone.keyFinding}</p>
                          <p className={`mt-2 font-medium ${miniReviewStyles.meta}`}>{milestone.evidenceLevel}</p>
                          <details className={`group mt-2 max-w-3xl px-3 ${miniReviewStyles.card}`}>
                            <summary className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-[length:var(--type-card-button)] font-medium marker:hidden ${uiSurfaces.text} ${uiSurfaces.focusRing}`}>
                              研究问题、路径与外推边界
                              <span aria-hidden="true"><span className="group-open:hidden">+</span><span className="hidden group-open:inline">−</span></span>
                            </summary>
                            <dl className="space-y-3 border-t border-[var(--brand-color-border)] py-3">
                              <MiniReviewField label="研究问题">{milestone.researchQuestion}</MiniReviewField>
                              <MiniReviewField label="论证路径">{milestone.studyPath}</MiniReviewField>
                              <MiniReviewField label="边界限制" boundary>{milestone.boundary}</MiniReviewField>
                            </dl>
                          </details>
                          <MiniReviewSourceCitations sourceIds={milestone.sourceIds} referenceById={referenceById} />
                        </li>
                      ))}
                    </ol>
                  ) : chronologicalEntries}
                  {milestones.length > 0 && chronologicalEntries ? (
                    <details className="group mt-6 border-t border-[var(--brand-color-border)] pt-2">
                      <summary className={`flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-[length:var(--type-button)] font-medium marker:hidden ${uiSurfaces.text} ${uiSurfaces.focusRing}`}>
                        按年研究纪要
                        <span aria-hidden="true"><span className="group-open:hidden">+</span><span className="hidden group-open:inline">−</span></span>
                      </summary>
                      <div className="pt-3">{chronologicalEntries}</div>
                    </details>
                  ) : null}
                </div>
              </MiniReviewChapter>
            ) : null}

            {synthesisChapter ? (
              <MiniReviewChapter chapter={synthesisChapter}>
                {!evolutionChapter ? <span id="research-progress" className="block scroll-mt-20 lg:scroll-mt-6" /> : null}
                {evaluationTableSection ? (
                  <div id={evaluationTableSection.section.section_id} className="mb-8 scroll-mt-20 lg:scroll-mt-6">
                    <h3 className={`mb-3 ${miniReviewStyles.cardTitle}`}>{evaluationTableTitle}</h3>
                    <MiniReviewComparisonTable caption={evaluationTableTitle} headers={evaluationTableSection.headers} rows={evaluationTableSection.rows} />
                    <MiniReviewSourceCitations sourceIds={evaluationTableSection.section.source_ids} referenceById={referenceById} />
                  </div>
                ) : null}
                {narrativeSections.length > 0 ? (
                  <ol className="divide-y divide-[var(--brand-color-border)]">
                    {narrativeSections.map((section, index) => (
                      <li key={section.section_id} id={section.section_id} className="grid scroll-mt-20 grid-cols-[auto_minmax(0,1fr)] gap-3 py-5 first:pt-0 last:pb-0 lg:scroll-mt-6">
                        <span className={`font-mono font-medium tabular-nums ${miniReviewStyles.meta}`}>{String(index + 1).padStart(2, '0')}</span>
                        <div>
                          <h3 className={miniReviewStyles.cardTitle}>{section.title}</h3>
                          <div className="mt-2"><ReviewParagraphs text={section.body} /></div>
                          <MiniReviewSourceCitations sourceIds={section.source_ids} referenceById={referenceById} />
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
                {progressSection ? (
                  <div id={progressSection.section_id} className="mb-5 scroll-mt-20 lg:scroll-mt-6">
                    <h3 className={`mb-2 ${miniReviewStyles.cardTitle}`}>{progressSection.title}</h3>
                    <ReviewParagraphs text={progressSection.body} />
                    <MiniReviewSourceCitations sourceIds={progressSection.source_ids} referenceById={referenceById} />
                  </div>
                ) : null}
                <div className="space-y-3 empty:hidden">
                  {argumentChains.map((chain, index) => (
                    <MiniReviewDisclosure
                      key={chain.chainId}
                      id={chain.chainId}
                      number={chain.displayOrder}
                      title={chain.questionOrigin}
                      open={index === 0}
                      summary={(
                        <>
                          <span className="block">{chain.representativeResult}</span>
                          <span className="mt-2 block"><span className={`font-medium ${uiSurfaces.text}`}>支持的判断</span> {chain.whatItSupports}</span>
                        </>
                      )}
                    >
                      <dl className="space-y-3">
                        <MiniReviewField label="研究设计">{chain.studyDesign}</MiniReviewField>
                        <MiniReviewField label="外推边界" boundary>{chain.whatItDoesNotSupport}</MiniReviewField>
                      </dl>
                      <MiniReviewSourceCitations sourceIds={chain.sourceIds} referenceById={referenceById} />
                    </MiniReviewDisclosure>
                  ))}
                </div>
              </MiniReviewChapter>
            ) : null}

            {sharedChapter ? (
              <MiniReviewChapter chapter={sharedChapter}>
                <div className="grid gap-3">
                  {sharedFindings.map((finding) => (
                    <article key={finding.finding_id} className={`p-4 pb-2 wrap-anywhere ${miniReviewStyles.card}`}>
                      <h3 className={miniReviewStyles.cardTitle}>{finding.title}</h3>
                      <dl className="mt-3">
                        <MiniReviewField label="跨研究共同结论">{finding.shared_result}</MiniReviewField>
                      </dl>
                      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
                        <MiniReviewField label="实验设计要点">{finding.research_use}</MiniReviewField>
                        <MiniReviewField label="外推边界" boundary>{finding.boundary}</MiniReviewField>
                      </dl>
                      <MiniReviewSourceCitations sourceIds={finding.source_ids} referenceById={referenceById} />
                    </article>
                  ))}
                </div>
              </MiniReviewChapter>
            ) : null}

            <MiniReviewChapter chapter={methodsChapter} intro="下表汇总各方法学路径的测量对象、适用问题与主要局限；展开条目可查阅样本设计与质控要点。">
              <MethodOverviewTable methods={methods} />
              <MiniReviewMethodDetails methods={methods} referenceById={referenceById} />
              {(() => {
                const wetLabLinks = getWetLabLinksForResearchTrend(topic.topic_id);
                const relatedScenes = getRelatedScenesForTrend(topic.topic_id);
                return (
                  <>
                    <ResearchTrendWetLabLinks
                      protocols={wetLabLinks.protocols}
                      buffers={wetLabLinks.buffers}
                    />
                    {relatedScenes.length > 0 ? (
                      <section
                        aria-label="关联实验场景工作台"
                        className={`mt-5 rounded-[var(--brand-border-radius-lg)] p-4 sm:p-5 ${uiSurfaces.panel}`}
                      >
                        <h3 className={`mb-3 flex items-center gap-2 ${miniReviewStyles.cardTitle}`}>
                          <Compass
                            className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                            aria-hidden="true"
                          />
                          <span>关联实验场景工作台</span>
                        </h3>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          {relatedScenes.map((scene) => (
                            <Link
                              key={scene.slug}
                              href={`/scenes/${scene.slug}`}
                              className={`group flex min-h-[44px] items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-border-strong)] ${uiSurfaces.focusRing}`}
                            >
                              <span className="min-w-0">
                                <span className={`block truncate text-[length:var(--type-card-body)] font-medium ${uiSurfaces.text} group-hover:text-[var(--brand-color-text-interactive)]`}>
                                  {scene.title}
                                </span>
                                <span className={`mt-0.5 block truncate text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                                  {scene.eyebrow}
                                </span>
                              </span>
                              <ArrowRight
                                className={`h-4 w-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none ${uiSurfaces.textInteractive}`}
                                aria-hidden="true"
                              />
                            </Link>
                          ))}
                        </div>
                      </section>
                    ) : null}
                  </>
                );
              })()}
            </MiniReviewChapter>

            {applicationsChapter ? (
              <MiniReviewChapter chapter={applicationsChapter}>
                {applicationSection ? (
                  <div id={applicationSection.section_id} className="mb-5 scroll-mt-20 lg:scroll-mt-6">
                    <ReviewParagraphs text={applicationSection.body} />
                    <MiniReviewSourceCitations sourceIds={applicationSection.source_ids} referenceById={referenceById} />
                  </div>
                ) : null}
                <div className="grid gap-3 empty:hidden md:grid-cols-2">
                  {applications.map((application) => (
                    <article key={application.applicationId} className={`flex flex-col p-4 pb-2 wrap-anywhere ${miniReviewStyles.card}`}>
                      <h3 className={miniReviewStyles.cardTitle}>{application.area}</h3>
                      <p className={`mt-1 ${miniReviewStyles.cardBody}`}>{application.context}</p>
                      <p className={`mt-2 font-medium ${miniReviewStyles.cardMeta}`}>{application.evidenceStage}</p>
                      <dl className="mt-3 space-y-3">
                        <MiniReviewField label="研究问题">{application.studyQuestion}</MiniReviewField>
                        <MiniReviewField label="证据摘要">{application.evidenceSummary}</MiniReviewField>
                        <MiniReviewField label="外推边界" boundary>{application.boundary}</MiniReviewField>
                      </dl>
                      <div className="mt-auto"><MiniReviewSourceCitations sourceIds={application.sourceIds} referenceById={referenceById} /></div>
                    </article>
                  ))}
                </div>
                {relatedPublicTools.length > 0 ? (
                  <div id="public-tools" className="mt-5 scroll-mt-20 border-t border-[var(--brand-color-border)] pt-4 lg:scroll-mt-6">
                    <h3 className={miniReviewStyles.cardTitle}>相关公共工具</h3>
                    <ul>
                      {relatedPublicTools.map((tool) => (
                        <li key={tool.href}>
                          <a href={tool.href} target="_blank" rel="noreferrer" className={`${miniReviewStyles.link} text-[length:var(--type-button)] hover:underline hover:underline-offset-4`}>
                            {tool.label} ↗
                          </a>
                          {tool.description ? <p className={miniReviewStyles.body}>{tool.description}</p> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </MiniReviewChapter>
            ) : null}

            <InteractiveReferencesSection
              references={references}
              heading={<MiniReviewSectionHeading id="references-heading" number={referencesChapter.number} label={referencesChapter.label} title="代表性论文与综述" />}
              description="按文内引用编号查看论文出处、研究背景和原文链接。"
            />
            <MiniReviewScope>{scopeSection?.body ?? '本页整理公开发表的研究和综述，供科研人员了解方向进展；不提供诊疗建议或治疗推荐。'}</MiniReviewScope>
            <RelatedTopicsStrip topics={relatedTopics} />
          </div>
        </div>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
