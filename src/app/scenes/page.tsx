import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import Breadcrumb from '@/components/Breadcrumb';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import ScenesDirectoryExplorer, {
  type SceneDirectoryGroup,
  type SceneDirectoryItem,
} from '@/components/scenes/ScenesDirectoryExplorer';
import SiteFooter from '@/components/SiteFooter';
import { scenes } from '@/data/scenes';
import { scenesNavGroups } from '@/data/scenes-navigation';
import { getSceneTheme } from '@/lib/scene-theme';
import { buildSeoPageMetadata } from '@/lib/seo/page-metadata';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';
import { getSceneLivePhotoArtwork } from '@/lib/topic-card-media';
import { uiSurfaces } from '@/lib/ui-surfaces';

export const metadata: Metadata = buildSeoPageMetadata({
  title: '科研应用场景：实验流程与试剂选型支持',
  description:
    '按实验目标浏览 LIBEREAL 科研应用场景工作台，覆盖 Western Blot、ELISA、IHC、细胞分析、类器官与基因编辑等方向，整合操作流程与试剂选型。',
  path: '/scenes',
});

const sceneGroups: SceneDirectoryGroup[] = scenesNavGroups.map(({ id, title, tabLabel, links }) => ({
  id,
  title,
  tabLabel,
  slugs: links.map(({ slug }) => slug),
}));

const featuredSceneSlugs = ['western-blot', 'elisa', 'flow-cytometry', 'molecular-biology'];

function FeaturedSceneCard({ scene, priority = false }: { scene: SceneDirectoryItem; priority?: boolean }) {
  const liveMedia = getSceneLivePhotoArtwork(scene.slug);
  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group flex flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${uiSurfaces.lightCard}`}
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-[var(--surface-border)] bg-[var(--surface-muted)]">
        <LivePhotoMedia
          staticSrc={scene.imageSrc}
          liveSrc={liveMedia.liveSrc}
          alt={`${scene.title} 应用场景`}
          loading="eager"
          fetchPriority={priority ? 'high' : 'auto'}
          className="h-full w-full"
          imgClassName={`object-cover ${uiSurfaces.lightMedia}`}
        />
      </div>
      <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
        <div>
          <div className="flex items-start justify-between gap-3">
            <span className={`inline-flex items-center rounded-brand-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-1 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textInteractive}`}>
              {scene.eyebrow}
            </span>
            <ArrowRight
              className="mt-1 h-4 w-4 shrink-0 text-[var(--brand-color-text-secondary)] motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 group-hover:text-[var(--brand-color-text-interactive)]"
              aria-hidden="true"
            />
          </div>
          <h3 className={`mt-3 text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] libereal-heading-balance sm:text-[length:var(--type-section)] ${uiSurfaces.titleText}`}>
            {scene.title}
          </h3>
          <p className={`mt-2 max-w-xl text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${uiSurfaces.textSecondary}`}>
            {scene.summary}
          </p>
        </div>
        {scene.workflowTitles.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-2">
            {scene.workflowTitles.slice(0, 3).map((stepTitle) => (
              <span
                key={stepTitle}
                className={`rounded-brand-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2.5 py-1 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}
              >
                {stepTitle}
              </span>
            ))}
          </div>
        ) : null}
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
        <Breadcrumb
          items={[
            { label: '首页', href: '/' },
            { label: '资源中心', href: '/resources' },
            { label: '应用与场景' },
          ]}
        />
        <ScenesDirectoryExplorer
          scenes={sceneItems}
          groups={sceneGroups}
          featuredSection={
            <section className="mb-10">
              <HomeSectionHeader title="常用实验场景" className="mb-5 sm:mb-5" />
              <div className="grid gap-4 lg:grid-cols-2">
                {featuredScenes.map((scene, index) => (
                  <FeaturedSceneCard key={scene.slug} scene={scene} priority={index < 2} />
                ))}
              </div>
            </section>
          }
        />

        <section
          className={`mt-10 flex flex-col gap-4 rounded-brand-lg p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6 ${uiSurfaces.panel}`}
        >
          <div>
            <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>
              公共工具与分析软件
            </h2>
            <p className={`mt-1 text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
              需要查找开源生信、图像处理或文献管理工具？前往独立工具导航页浏览。
            </p>
          </div>
          <Link
            href="/public-tools"
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-brand px-5 text-[length:var(--type-button)] font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
          >
            前往公共分析工具
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
