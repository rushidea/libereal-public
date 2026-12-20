import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  Dna,
  Droplets,
  FileText,
  FlaskConical,
  Library,
  LineChart,
  ListChecks,
  Microscope,
  Package,
  Sparkles,
  Wrench,
} from 'lucide-react';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import JsonLd from '@/components/JsonLd';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import { getSchematicForProtocol, type ProtocolSchematicEntry } from '@/components/protocols/schematics';
import SceneAnchorScroll from '@/components/scenes/SceneAnchorScroll';
import SceneBufferRecipesPanel from '@/components/scenes/SceneBufferRecipesPanel';
import SceneBundleSelector from '@/components/scenes/SceneBundleSelector';
import SceneCoreMerchandising from '@/components/scenes/SceneCoreMerchandising';
import SceneDifficultyWorkbench from '@/components/scenes/SceneDifficultyWorkbench';
import SceneEmbeddedToolsPanel from '@/components/scenes/SceneEmbeddedToolsPanel';
import SceneHashLink from '@/components/scenes/SceneHashLink';
import { SceneMerchandisingProvider } from '@/components/scenes/SceneMerchandisingProvider';
import ScenePrepListBuilder from '@/components/scenes/ScenePrepListBuilder';
import SceneProductDecisionHub from '@/components/scenes/SceneProductDecisionHub';
import SceneResourceExplorer from '@/components/scenes/SceneResourceExplorer';
import SceneStageNavBar, { type SceneStageNavItem } from '@/components/scenes/SceneStageNavBar';
import SceneWorkflowNavigator from '@/components/scenes/SceneWorkflowNavigator';
import SiteFooter from '@/components/SiteFooter';
import { experimentFaqCategories } from '@/data/experiment-faqs';
import { getSceneWorkbenchLinks } from '@/data/knowledge-cross-links';
import { getSceneCampaignBanner } from '@/data/scene-campaign-banners';
import { getSceneBySlug, scenes } from '@/data/scenes';
import { getSceneTheme } from '@/lib/scene-theme';
import { getSceneUiCopy } from '@/lib/scene-ui-copy';
import { buildBreadcrumbListJsonLd } from '@/lib/seo/json-ld';
import { buildSeoPageMetadata, enrichSeoDescription } from '@/lib/seo/page-metadata';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { getAllWechatArticleMetas } from '@/lib/wechat-articles';

const heroIconsBySlug: Record<string, Array<typeof Package>> = {
  elisa: [Package, LineChart, Wrench],
  ihc: [Microscope, ListChecks, Wrench],
  immunofluorescence: [Droplets, ListChecks, Wrench],
  'flow-cytometry': [Activity, LineChart, ListChecks, Wrench],
  'small-animal-imaging': [Microscope, Activity, LineChart, Wrench],
  'molecular-biology': [Dna, ListChecks, Wrench],
  'western-blot': [Package, ListChecks, Wrench],
  'viral-delivery-lnp': [Dna, Package, ListChecks, Wrench],
  'protein-biophysics-tpd': [FlaskConical, LineChart, ListChecks, Wrench],
  'cell-metabolism-death': [Activity, Droplets, LineChart, Wrench],
  'neuroscience-model-organisms': [Microscope, Activity, ListChecks, Wrench],
  'plant-biology': [Dna, Droplets, LineChart, Wrench],
};

function HeroHighlightCard({
  highlight,
  theme,
  index,
  sceneSlug,
}: {
  highlight: { title: string; description: string; href?: string };
  theme: ReturnType<typeof getSceneTheme>;
  index: number;
  sceneSlug: string;
}) {
  const icons = heroIconsBySlug[sceneSlug] ?? [Package, LineChart, Wrench];
  const StepIcon = icons[index] ?? CheckCircle2;
  const inner = (
    <>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm ${theme.stepBadge}`}>
        <StepIcon className={`h-4 w-4 ${theme.stepIcon}`} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className={`text-[length:var(--type-card-title-compact)] font-medium ${uiSurfaces.titleText}`}>
          {highlight.title}
        </p>
        <p className={`mt-1 text-[length:var(--type-card-meta)] leading-relaxed ${uiSurfaces.textSecondary}`}>
          {highlight.description}
        </p>
      </div>
    </>
  );

  if (highlight.href) {
    return (
      <SceneHashLink
        href={highlight.href}
        className={`flex min-h-[44px] gap-3 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
      >
        {inner}
      </SceneHashLink>
    );
  }

  return (
    <div className="flex gap-3 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3">
      {inner}
    </div>
  );
}

export function generateStaticParams() {
  return scenes.map((scene) => ({ slug: scene.slug }));
}

type ScenePageProps = {
  params: Promise<{ slug: string }>;
};

const sceneDescriptionBySlug: Record<string, string> = {
  elisa: 'ELISA 检测工作台：试剂盒选型、4PL 浓度回算、材料准备与疑难排查。',
  'elispot-fluorospot': 'ELISpot / FluoroSpot 工作台：细胞分泌功能检测、孔位设计、spot 计数、背景扣除和质控判断。',
  ihc: 'IHC 免疫组化工作台：抗体选型、抗原修复、检测显色、材料准备与疑难排查。',
  immunofluorescence: '免疫荧光工作台：抗体选型、通道规划、荧光染色、材料准备与疑难排查。',
  'flow-cytometry': '流式细胞术工作台：panel 设计、样本制备、补偿对照、材料准备与疑难排查。',
  'magnetic-cell-separation': '免疫磁珠分选工作台：正选、负选、去除法、预富集后 FACS、纯度活率质控和下游衔接。',
  'single-cell-omics': '单细胞组学工作台：样本制备、细胞富集、建库前质控、公共图谱和分析工具。',
  'spatial-biology': '空间生物学工作台：组织切片、空间检测、多重染色、图像配准和空间组学分析。',
  'small-animal-imaging': '小动物实验与成像工作台：动物模型、活体成像、麻醉监测、探针给药、图像定量和材料准备。',
  'organoid-3d-culture': '类器官与 3D 细胞培养工作台：ECM、培养体系、生长因子、药筛读数和成像分析。',
  'crispr-gene-editing': 'CRISPR 基因编辑工作台：sgRNA 设计、编辑递送、筛选鉴定、脱靶评估和功能验证。',
  'extracellular-vesicles': '细胞外囊泡研究工作台：EV 分离富集、粒径浓度、marker 表征、公共规范和功能验证。',
  'proteomics-mass-spec': '蛋白组学与质谱分析工作台：样本制备、酶解脱盐、质谱数据分析、公共数据库和候选验证。',
  'molecular-biology': '分子生物学工作台：核酸提取、PCR/qPCR、克隆转染、材料准备与疑难排查。',
  'western-blot': 'Western Blot 实验工作台：抗体选型、材料准备与疑难排查。',
  'viral-delivery-lnp': '病毒包装与核酸递送工作台：载体选型、材料准备、质量控制与采购支持。',
  'protein-biophysics-tpd': '蛋白互作与靶向降解工作台：亲和动力学测定、靶向降解验证、蛋白纯化和热稳定性表征。',
  'cell-metabolism-death': '细胞代谢与死亡机制工作台：线粒体能量代谢、铁死亡检测、自噬流和细胞衰老表型分析。',
  'neuroscience-model-organisms': '神经科学与模式生物工作台：原代神经培养、脑立体定位、脑片电生理和模式生物研究。',
  'plant-biology': '植物分子与生理实验工作台：原生质体转化、农杆菌转化、核酸提取和叶绿素荧光检测。',
};

export async function generateMetadata({ params }: ScenePageProps): Promise<Metadata> {
  const { slug } = await params;
  const scene = getSceneBySlug(slug);
  if (!scene) return {};
  const rawDescription = sceneDescriptionBySlug[slug] ?? `${scene.title} 配套采购、疑难协助与询价支持。`;
  const description = enrichSeoDescription(
    rawDescription,
    '整合标准实验流程、缓冲液配方、科研计算工具与相关试剂选型支持，助力高效推进课题实验。',
  );
  return buildSeoPageMetadata({
    title: `${scene.title}科研应用场景与实验工作台`,
    description,
    path: `/scenes/${scene.slug}`,
  });
}

function normalizeFaqKey(question: string): string {
  return question.replace(/[\s？?。.,，！!]/g, '').toLowerCase();
}

export default async function ScenePage({ params }: ScenePageProps) {
  const { slug } = await params;
  const scene = getSceneBySlug(slug);
  if (!scene) notFound();

  const Icon = scene.icon;
  const theme = getSceneTheme(scene.slug);
  const ui = getSceneUiCopy(scene.slug);
  const heroHeading = ui.heroTitle ?? scene.title;
  const isWorkbench = Boolean(ui.workflow && ui.decisions);
  const isElisa = scene.slug === 'elisa';
  const isFlowCytometry = scene.slug === 'flow-cytometry';

  const workbench = getSceneWorkbenchLinks(scene.slug);
  const campaignBanner = getSceneCampaignBanner(scene.slug);

  // Deduplicate SVG schematics referenced by this scene
  const seenSchematicIds = new Set<string>();
  const sceneSchematics: ProtocolSchematicEntry[] = [];
  for (const protocolId of workbench.schematicProtocolIds) {
    const entry = getSchematicForProtocol(protocolId);
    if (!entry || seenSchematicIds.has(entry.id)) continue;
    seenSchematicIds.add(entry.id);
    sceneSchematics.push(entry);
    if (sceneSchematics.length >= 2) break;
  }

  // Match curated WeChat deep-dive articles for this scene
  const allWechatArticles = getAllWechatArticleMetas();
  const articleMap = new Map(allWechatArticles.map((article) => [article.slug, article]));
  const matchedArticles = workbench.wechatArticleSlugs
    .map((articleSlug) => articleMap.get(articleSlug))
    .filter((article): article is NonNullable<typeof article> => Boolean(article));

  // Merge scene FAQs with matched experiment FAQ category (deduplicated)
  const seenFaqKeys = new Set<string>();
  const mergedFaqs: { question: string; answer: string }[] = [];
  for (const faq of scene.faqs) {
    const key = normalizeFaqKey(faq.question);
    if (seenFaqKeys.has(key)) continue;
    seenFaqKeys.add(key);
    mergedFaqs.push({ question: faq.question, answer: faq.answer });
  }
  if (workbench.experimentFaqCategoryId) {
    const faqCategory = experimentFaqCategories.find(
      (cat) => cat.id === workbench.experimentFaqCategoryId,
    );
    if (faqCategory) {
      for (const faq of faqCategory.faqs) {
        const key = normalizeFaqKey(faq.q);
        if (seenFaqKeys.has(key)) continue;
        seenFaqKeys.add(key);
        mergedFaqs.push({ question: faq.q, answer: faq.a });
      }
    }
  }

  const hasRecipesOrTools = workbench.buffers.length > 0 || workbench.embeddedTools.length > 0;
  const embeddedAnchorId = isElisa
    ? 'elisa-calculator'
    : isFlowCytometry
      ? 'spectrum-viewer'
      : undefined;

  const stageNavItems: SceneStageNavItem[] = [];
  if (isWorkbench && ui.workflow) {
    stageNavItems.push({ id: 'workflow', label: '实验流程' });
  }
  if (isWorkbench && ui.decisions) {
    stageNavItems.push({ id: 'product-decisions', label: '选型决策' });
  }
  if (hasRecipesOrTools) {
    stageNavItems.push({ id: 'recipes-tools', label: '配方与工具' });
  }
  if (isWorkbench) {
    stageNavItems.push({ id: 'prep-assistant', label: '备货清单' });
    stageNavItems.push({ id: 'difficulty', label: '疑难排障' });
    stageNavItems.push({ id: 'support', label: '延伸资料' });
  }

  return (
    <div className={`relative isolate flex min-h-screen flex-col overflow-x-clip ${theme.pageBg}`}>
      <JsonLd
        data={buildBreadcrumbListJsonLd([
          { name: '首页', path: '/' },
          { name: '应用与场景', path: '/scenes' },
          { name: scene.title },
        ])}
      />
      {isWorkbench ? <SceneAnchorScroll /> : null}
      <AdaptiveHeaderWithProductSearch showNav />
      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
        <nav aria-label="面包屑导航" className="mb-4">
          <ol className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
            <li>
              <Link
                href="/"
                className={`inline-flex min-h-[44px] items-center px-1 transition-colors hover:text-[var(--brand-color-text-interactive)] sm:min-h-[32px] ${uiSurfaces.focusRing}`}
              >
                首页
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link
                href="/scenes"
                className={`inline-flex min-h-[44px] items-center px-1 transition-colors hover:text-[var(--brand-color-text-interactive)] sm:min-h-[32px] ${uiSurfaces.focusRing}`}
              >
                应用与场景
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className={`font-medium ${uiSurfaces.titleText}`}>
              {scene.title}
            </li>
          </ol>
        </nav>

        <section
          data-light-tier="hero"
          className={`relative mb-6 overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] ${uiSurfaces.lightHero}`}
        >
          {theme.heroIllustration ? (
            <div className="relative z-10 grid gap-0 lg:grid-cols-[1.1fr_0.9fr]">
              <div className="relative min-h-[300px] bg-[var(--surface-muted)] lg:min-h-[360px]">
                <Image
                  src={theme.heroIllustration}
                  alt={
                    scene.slug === 'elisa'
                      ? '科研人员使用多道移液器向 ELISA 微孔板加样'
                      : `${scene.title}实验场景示意图`
                  }
                  fill
                  priority
                  className={`object-cover ${uiSurfaces.lightMediaHero}`}
                  sizes="(max-width: 1024px) 100vw, 55vw"
                />
                <div className="relative z-10 flex min-h-[300px] flex-col justify-end p-4 sm:min-h-[360px] sm:p-5">
                  <div className={`max-w-md rounded-brand-lg border p-4 ${theme.heroGlassPanel}`}>
                    <div
                      className={`mb-2 inline-flex w-fit items-center gap-1.5 text-[length:var(--type-card-meta)] font-medium ${theme.heroGlassEyebrow}`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{scene.eyebrow}</span>
                    </div>
                    <h1
                      className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.headingBalance} ${theme.heroGlassTitle}`}
                    >
                      {heroHeading}
                    </h1>
                    <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-card-body)] leading-relaxed ${theme.heroGlassSummary}`}>
                      {scene.summary}
                    </p>
                  </div>
                </div>
              </div>

              <div
                className={`relative border-t border-[var(--surface-border)] p-5 sm:p-6 lg:border-l lg:border-t-0 ${theme.heroAsideBg}`}
              >
                <div
                  className={`pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat opacity-40 ${uiSurfaces.lightMediaHero}`}
                  style={{ backgroundImage: `url(${theme.heroImage})` }}
                  aria-hidden="true"
                />
                <div className={`pointer-events-none absolute inset-0 ${theme.heroOverlay}`} aria-hidden="true" />
                <div className="relative z-10 space-y-2.5">
                  {ui.heroHighlights.map((highlight, index) => (
                    <HeroHighlightCard
                      key={highlight.title}
                      highlight={highlight}
                      theme={theme}
                      index={index}
                      sceneSlug={scene.slug}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="relative z-10 grid gap-0 lg:grid-cols-[1.1fr_0.9fr]">
              <div className="p-5 sm:p-6">
                <div className={`mb-3 inline-flex items-center gap-2 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{scene.eyebrow}</span>
                </div>
                <h1
                  className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
                >
                  {heroHeading}
                </h1>
                <p className={`mt-3 max-w-2xl text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
                  {scene.summary}
                </p>
              </div>
              <div className={`border-t border-[var(--surface-border)] p-5 sm:p-6 lg:border-l lg:border-t-0 ${theme.heroAsideBg}`}>
                <div className="space-y-2.5">
                  {ui.heroHighlights.map((highlight, index) => (
                    <HeroHighlightCard
                      key={highlight.title}
                      highlight={highlight}
                      theme={theme}
                      index={index}
                      sceneSlug={scene.slug}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        <SceneStageNavBar items={stageNavItems} />

        <SceneMerchandisingProvider sceneSlug={scene.slug}>
        {isWorkbench && ui.workflow ? (
          <div id="workflow" className="scroll-mt-[calc(var(--site-header-height)+4.5rem)]">
            <SceneWorkflowNavigator workflow={scene.workflow} theme={theme} ui={ui.workflow} />
          </div>
        ) : null}

        {sceneSchematics.length > 0 || workbench.protocols.length > 0 ? (
          <section className="mb-8 space-y-4">
            {sceneSchematics.map((schematic, idx) => (
              <details
                key={schematic.id}
                open={idx === 0}
                className={`group rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}
              >
                <summary
                  className={`flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden ${uiSurfaces.focusRing}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Compass
                        className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                        aria-hidden="true"
                      />
                      <h2
                        className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] ${uiSurfaces.titleText}`}
                      >
                        {schematic.title}
                      </h2>
                    </div>
                    {schematic.subtitle ? (
                      <p className={`mt-1 text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                        {schematic.subtitle}
                      </p>
                    ) : null}
                  </div>
                  <span className={`inline-flex shrink-0 items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive}`}>
                    <span className="group-open:hidden">展开示意</span>
                    <span className="hidden group-open:inline">收起示意</span>
                    <ChevronDown
                      className="h-4 w-4 transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </span>
                </summary>

                <div className="mt-4">
                  <div className="overflow-x-auto rounded-brand border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-2.5 sm:p-3.5">
                    <div className="min-w-[540px] sm:min-w-0">{schematic.renderSvg()}</div>
                  </div>
                  <p className={`mt-1.5 text-[length:var(--type-card-meta)] sm:hidden ${uiSurfaces.textQuaternary}`}>
                    手机竖屏可左右滑动查看完整矢量细节
                  </p>
                  {schematic.caption ? (
                    <p className={`mt-2 text-[length:var(--type-card-meta)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
                      {schematic.caption}
                    </p>
                  ) : null}
                </div>
              </details>
            ))}

            {workbench.protocols.length > 0 ? (
              <div className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
                <div className="mb-3 flex items-center gap-2">
                  <BookOpen
                    className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                    aria-hidden="true"
                  />
                  <h2
                    className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}
                  >
                    相关标准适用方案
                  </h2>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {workbench.protocols.map((protocol) => (
                    <Link
                      key={protocol.id}
                      href={`/protocols/${protocol.id}`}
                      className={`group flex min-h-[44px] flex-col justify-between gap-2 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                    >
                      <span className={`text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
                        {protocol.title}
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                          {protocol.category} · {protocol.difficulty}
                        </span>
                        <ArrowRight
                          className="h-3.5 w-3.5 shrink-0 text-[var(--brand-color-text-secondary)] motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 group-hover:text-[var(--brand-color-text-interactive)]"
                          aria-hidden="true"
                        />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : null}

        <SceneCoreMerchandising
          sceneSlug={scene.slug}
          sceneTitle={scene.title}
          campaignBanner={campaignBanner}
        />

        {isWorkbench && ui.decisions ? (
          <div id="product-decisions" className="scroll-mt-[calc(var(--site-header-height)+4.5rem)]">
            <SceneProductDecisionHub
              decisionPoints={scene.decisionPoints}
              fallbackProductLinks={scene.productLinks}
              theme={theme}
              ui={ui.decisions}
            />
          </div>
        ) : null}

        {hasRecipesOrTools ? (
          <section id="recipes-tools" className="mb-8 scroll-mt-[calc(var(--site-header-height)+4.5rem)] space-y-5">
            <div className="flex items-center gap-2">
              <FlaskConical
                className="h-5 w-5 shrink-0 text-[var(--brand-color-text-interactive)]"
                aria-hidden="true"
              />
              <h2
                className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
              >
                配方与工具
              </h2>
            </div>

            {workbench.buffers.length > 0 ? (
              <SceneBufferRecipesPanel buffers={workbench.buffers} />
            ) : null}

            {workbench.embeddedTools.length > 0 ? (
              <div id={embeddedAnchorId} className="scroll-mt-[calc(var(--site-header-height)+4.5rem)]">
                <SceneEmbeddedToolsPanel
                  toolIds={workbench.embeddedTools}
                  elisaGuide={isElisa ? ui.calculatorGuide : undefined}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        <div id={isWorkbench ? 'prep-assistant' : undefined} className={isWorkbench ? 'scroll-mt-[calc(var(--site-header-height)+4.5rem)]' : undefined}>
          <ScenePrepListBuilder sceneSlug={scene.slug} theme={theme} ui={ui.prep} />
        </div>

        <div id={isWorkbench ? 'bundle-selector' : undefined} className={isWorkbench ? 'scroll-mt-[calc(var(--site-header-height)+4.5rem)]' : undefined}>
          <SceneBundleSelector bundles={scene.bundles} theme={theme} sceneTitle={scene.title} />
        </div>

        <div id={isWorkbench ? 'difficulty' : undefined} className={isWorkbench ? 'scroll-mt-[calc(var(--site-header-height)+4.5rem)]' : undefined}>
          <SceneDifficultyWorkbench difficulties={scene.difficulties} theme={theme} ui={ui.difficulty} />
        </div>

        {matchedArticles.length > 0 ? (
          <section className={`mb-8 rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
            <div className="mb-3 flex items-center gap-2">
              <FileText
                className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                aria-hidden="true"
              />
              <h2
                className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}
              >
                实操避坑长文
              </h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {matchedArticles.map((article) => (
                <Link
                  key={article.slug}
                  href={`/discoveries/${article.slug}`}
                  className={`group flex min-h-[44px] flex-col justify-between gap-2 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                >
                  <div>
                    <h3 className={`text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
                      {article.title}
                    </h3>
                    <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-card-meta)] leading-relaxed ${uiSurfaces.textSecondary}`}>
                      {article.summary}
                    </p>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive}`}>
                    <span>阅读全文</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <div id={isWorkbench ? 'support' : undefined} className={isWorkbench ? 'scroll-mt-[calc(var(--site-header-height)+4.5rem)]' : undefined}>
          <SceneResourceExplorer
            protocols={scene.protocols}
            analysisSoftware={scene.analysisSoftware}
            supportLinks={scene.supportLinks}
            brands={scene.brands}
            theme={theme}
            ui={ui.resources}
          />
        </div>
        </SceneMerchandisingProvider>

        {workbench.trends.length > 0 ? (
          <section className={`mb-8 rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
            <div className="mb-3 flex items-center gap-2">
              <Sparkles
                className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]"
                aria-hidden="true"
              />
              <h2
                className={`text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}
              >
                前沿研究热点专题
              </h2>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {workbench.trends.map((trend) => (
                <Link
                  key={trend.id}
                  href={trend.href}
                  className={`group flex min-h-[44px] flex-col justify-between gap-2 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                >
                  <div>
                    <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
                      {trend.sectionLabel}
                    </p>
                    <h3 className={`mt-1 text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
                      {trend.label}
                    </h3>
                  </div>
                  <span className={`inline-flex items-center gap-1 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.textInteractive}`}>
                    <span>查看专题</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}

        <section id="faq" className={`mb-8 scroll-mt-site-header rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panel}`}>
          <div className="mb-4 flex items-center gap-2">
            <Library className={`h-5 w-5 shrink-0 ${theme.sectionIcon}`} aria-hidden="true" />
            <h2
              className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
            >
              {ui.faqTitle}
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mergedFaqs.map((faq) => (
              <div
                key={faq.question}
                className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-3.5"
              >
                <p className={`text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}>
                  {faq.question}
                </p>
                <p className={`mt-1.5 text-[length:var(--type-card-meta)] leading-relaxed ${uiSurfaces.textSecondary}`}>
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
      <div className="relative z-10">
        <SiteFooter />
      </div>
      <MobileBottomNav />
    </div>
  );
}
