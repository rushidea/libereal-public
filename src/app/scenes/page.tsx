import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import PublicToolsDirectory from '@/components/scenes/PublicToolsDirectory';
import ScenesDirectoryExplorer, {
  type SceneDirectoryGroup,
  type SceneDirectoryItem,
} from '@/components/scenes/ScenesDirectoryExplorer';
import SiteFooter from '@/components/SiteFooter';
import { scenes } from '@/data/scenes';
import { getSceneTheme } from '@/lib/scene-theme';
import { canonicalSiteUrl } from '@/lib/site-url';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = {
  title: '应用与场景',
  description: '按实验类型浏览工作流程、公共工具与采购支持，覆盖蛋白检测、细胞分析、基因编辑等科研场景。',
  alternates: {
    canonical: canonicalSiteUrl('/scenes'),
  },
};

const sceneGroups: SceneDirectoryGroup[] = [
  {
    id: 'protein-immuno',
    title: '蛋白与免疫检测',
    tabLabel: '蛋白免疫',
    slugs: ['western-blot', 'elisa', 'elispot-fluorospot', 'ihc', 'immunofluorescence'],
  },
  {
    id: 'cell-analysis',
    title: '细胞分析',
    tabLabel: '细胞分析',
    slugs: ['magnetic-cell-separation', 'flow-cytometry', 'single-cell-omics', 'extracellular-vesicles'],
  },
  {
    id: 'spatial-imaging',
    title: '空间与成像',
    tabLabel: '空间成像',
    slugs: ['spatial-biology', 'small-animal-imaging'],
  },
  {
    id: 'models-culture',
    title: '模型与培养',
    tabLabel: '模型培养',
    slugs: ['organoid-3d-culture'],
  },
  {
    id: 'gene-omics',
    title: '基因功能与组学',
    tabLabel: '基因与组学',
    slugs: ['crispr-gene-editing', 'proteomics-mass-spec'],
  },
  {
    id: 'molecular',
    title: '分子生物学',
    tabLabel: '分子生物学',
    slugs: ['molecular-biology'],
  },
];

const featuredSceneSlugs = ['western-blot', 'elisa', 'flow-cytometry', 'molecular-biology'];

function FeaturedSceneCard({ scene }: { scene: SceneDirectoryItem }) {
  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group relative min-h-[17rem] overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${uiSurfaces.lightCard}`}
    >
      <Image
        src={scene.imageSrc}
        alt={`${scene.title} 应用场景`}
        fill
        className={`object-cover ${uiSurfaces.lightMedia} motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]`}
        sizes="(min-width: 1024px) 50vw, 100vw"
      />
      <div
        data-featured-scene-overlay
        className="absolute inset-x-0 bottom-0 h-[76%] bg-gradient-to-t from-black/82 via-black/42 to-transparent"
        aria-hidden="true"
      />
      <div className="relative flex min-h-[17rem] flex-col justify-between p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-brand-sm border border-white/25 bg-black/38 px-2.5 py-1 text-[length:var(--type-card-meta)] font-medium text-white backdrop-blur-sm">
            {scene.eyebrow}
          </span>
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/35 text-white backdrop-blur-sm motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5">
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div>
          <h3 className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-white libereal-heading-balance sm:text-[length:var(--type-section)]">
            {scene.title}
          </h3>
          <p className="mt-2 max-w-xl text-[length:var(--type-body)] leading-[var(--type-leading-body)] text-white/85">
            {scene.summary}
          </p>
          {scene.workflowTitles.length > 0 ? (
            <div className="mt-3.5 flex flex-wrap gap-2">
              {scene.workflowTitles.slice(0, 3).map((stepTitle) => (
                <span
                  key={stepTitle}
                  className="rounded-brand-sm border border-white/20 bg-black/32 px-2.5 py-1 text-[length:var(--type-card-meta)] font-medium text-white/90 backdrop-blur-sm"
                >
                  {stepTitle}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

export default function ScenesIndexPage() {
  const sceneItems: SceneDirectoryItem[] = scenes.map((scene) => {
    const theme = getSceneTheme(scene.slug);
    const workflowTitles = scene.workflow.map((step) => step.title);
    const searchText = [
      scene.slug,
      scene.title,
      scene.eyebrow,
      scene.summary,
      ...workflowTitles,
      ...scene.workflow.map((step) => step.description),
    ]
      .join(' ')
      .toLowerCase();

    return {
      slug: scene.slug,
      title: scene.title,
      eyebrow: scene.eyebrow,
      summary: scene.summary,
      imageSrc: theme.heroIllustration ?? theme.heroImage,
      workflowTitles,
      searchText,
    };
  });

  const sceneBySlug = new Map(sceneItems.map((item) => [item.slug, item]));
  const featuredScenes = featuredSceneSlugs
    .map((slug) => sceneBySlug.get(slug))
    .filter((scene): scene is SceneDirectoryItem => Boolean(scene));

  return (
    <div className={`min-h-screen ${uiSurfaces.servicePage}`}>
      <AdaptiveHeaderWithProductSearch showNav />
      <main className="mx-auto w-full max-w-6xl px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
        <ScenesDirectoryExplorer
          scenes={sceneItems}
          groups={sceneGroups}
          featuredSection={
            <section className="mb-10">
              <HomeSectionHeader title="常用实验场景" className="mb-5 sm:mb-5" />
              <div className="grid gap-4 lg:grid-cols-2">
                {featuredScenes.map((scene) => (
                  <FeaturedSceneCard key={scene.slug} scene={scene} />
                ))}
              </div>
            </section>
          }
        />

        <section
          id="public-tools"
          className={`mt-10 scroll-mt-site-header rounded-brand-lg p-4 sm:p-6 ${uiSurfaces.panel}`}
        >
          <HomeSectionHeader title="公共工具与分析软件" className="mb-4 sm:mb-5" />
          <PublicToolsDirectory />
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
