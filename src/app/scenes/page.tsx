import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Library,
  PackageCheck,
  Route,
  Search,
  Wrench,
} from 'lucide-react';
import AdaptiveHeaderWithProductSearch from '@/components/AdaptiveHeaderWithProductSearch';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import MobileBottomNav from '@/components/mobile/MobileBottomNav';
import PublicToolsDirectory from '@/components/scenes/PublicToolsDirectory';
import SiteFooter from '@/components/SiteFooter';
import { scenes, type SceneDefinition } from '@/data/scenes';
import { getSceneTheme } from '@/lib/scene-theme';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { canonicalSiteUrl } from '@/lib/site-url';

export const metadata: Metadata = {
  title: '应用与场景',
  description: '按实验类型浏览工作流程、公共工具与采购支持，覆盖蛋白检测、细胞分析、基因编辑等科研场景。',
  alternates: {
    canonical: canonicalSiteUrl('/scenes'),
  },
};

const sceneGroups = [
  {
    title: '蛋白与免疫检测',
    slugs: ['western-blot', 'elisa', 'elispot-fluorospot', 'ihc', 'immunofluorescence'],
  },
  {
    title: '细胞分析',
    slugs: ['magnetic-cell-separation', 'flow-cytometry', 'single-cell-omics', 'extracellular-vesicles'],
  },
  {
    title: '空间与成像',
    slugs: ['spatial-biology', 'small-animal-imaging'],
  },
  {
    title: '模型与培养',
    slugs: ['organoid-3d-culture'],
  },
  {
    title: '基因功能与组学',
    slugs: ['crispr-gene-editing', 'proteomics-mass-spec'],
  },
  {
    title: '分子生物学',
    slugs: ['molecular-biology'],
  },
] as const;

const actionCards = [
  {
    title: '实验流程',
    href: '#scene-map',
    icon: Route,
  },
  {
    title: '公共工具',
    href: '#public-tools',
    icon: Wrench,
  },
  {
    title: '采购支持',
    href: '/inquiry',
    icon: PackageCheck,
  },
] as const;

const quickLinks = [
  { label: '实验支持', href: '/support', icon: BookOpen },
  { label: '实验方案', href: '/protocols', icon: Library },
  { label: '产品目录', href: '/products', icon: Search },
] as const;

const featuredSceneSlugs = ['western-blot', 'elisa', 'flow-cytometry', 'molecular-biology'] as const;

function sceneBySlug(slug: string) {
  return scenes.find((scene) => scene.slug === slug);
}

function getSceneImage(scene: SceneDefinition) {
  return getSceneTheme(scene.slug).heroIllustration ?? getSceneTheme(scene.slug).heroImage;
}

function SceneCard({ scene }: { scene: SceneDefinition }) {
  const imageSrc = getSceneImage(scene);

  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group relative min-h-[12rem] overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] shadow-sm shadow-slate-200/50 transition-colors hover:-translate-y-0.5 hover:border-[var(--brand-color-border)] hover:shadow-xl hover:shadow-slate-300/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-[var(--brand-color-border)]/70 dark:shadow-slate-500/10 dark:hover:border-[var(--brand-color-border)]/70 dark:hover:shadow-slate-500/20 ${uiSurfaces.lightCard}`}
    >
      <div className="absolute inset-0 bg-[var(--brand-color-bg-muted)] dark:bg-[var(--brand-color-bg-active)]">
        <Image
          src={imageSrc}
          alt={`${scene.title} 场景图`}
          fill
          className={`object-cover ${uiSurfaces.lightMedia} group-hover:scale-105`}
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
      <div className="relative flex min-h-[12rem] flex-col justify-between p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[length:var(--type-meta)] font-medium text-white shadow-sm backdrop-blur-md">
            {scene.eyebrow}
          </span>
          <ArrowRight className="h-4 w-4 flex-shrink-0 text-white/70 transition group-hover:translate-x-0.5 group-hover:text-white" />
        </div>

        <div>
          <h2 className="text-white text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance">{scene.title}</h2>
          <p className="mt-2 text-[length:var(--type-body)] leading-relaxed text-white/80 line-clamp-2">{scene.summary}</p>
        </div>
      </div>
    </Link>
  );
}

function FeaturedSceneCard({ scene }: { scene: SceneDefinition }) {
  const imageSrc = getSceneImage(scene);
  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group relative min-h-[18rem] overflow-hidden rounded-[var(--brand-border-radius)] border border-white/70 bg-white/70 shadow-sm shadow-slate-200/60 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-slate-300/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-[var(--brand-color-border)]/60 dark:bg-[var(--brand-color-bg-muted)]/56 ${uiSurfaces.lightCard}`}
    >
      <Image
        src={imageSrc}
        alt={`${scene.title} 应用场景`}
        fill
        className={`object-cover ${uiSurfaces.lightMedia} group-hover:scale-105`}
        sizes="(min-width: 1024px) 50vw, 100vw"
      />
      <div
        data-featured-scene-overlay
        className="absolute inset-x-0 bottom-0 h-[74%]"
      />
      <div className="relative flex min-h-[18rem] flex-col justify-between p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full border border-white/70 bg-white/82 px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)] shadow-sm backdrop-blur-md">
            {scene.eyebrow}
          </span>
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/15 text-white shadow-sm backdrop-blur-md transition group-hover:translate-x-0.5">
            <ArrowRight className="h-4 w-4" />
          </span>
        </div>
        <div>
          <h2 className="text-white text-[length:var(--type-section-mobile)] sm:text-[length:var(--type-section)] leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] font-medium libereal-heading-balance">{scene.title}</h2>
          <p className="mt-3 max-w-xl text-[length:var(--type-body)] leading-relaxed text-white/84 sm:text-[length:var(--type-body)]">{scene.summary}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {scene.workflow.slice(0, 3).map((step) => (
              <span key={step.title} className="rounded-full border border-white/20 bg-white/12 px-2.5 py-1 text-[length:var(--type-meta)] font-medium text-white/92 backdrop-blur-md">
                {step.title}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Link>
  );
}

export default function ScenesIndexPage() {
  const featuredScenes = featuredSceneSlugs.map(sceneBySlug).filter((scene): scene is SceneDefinition => Boolean(scene));

  return (
    <div className={`min-h-screen ${uiSurfaces.servicePage}`}>
      <AdaptiveHeaderWithProductSearch showNav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6 lg:pb-12">
        <section className="mb-6 grid gap-4 lg:grid-cols-[1.08fr_0.92fr]">
          <div className={`rounded-[var(--brand-border-radius)] p-4 sm:p-5 ${uiSurfaces.panelStrong}`}>
            <div className={`mb-3 inline-flex items-center gap-2 ${uiSurfaces.chip}`}>
              <Compass className="h-4 w-4" />
              应用与场景
            </div>
            <h1 className={`text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] max-w-2xl ${uiSurfaces.titleText}`}>
              按实验类型查找资料和工具
            </h1>
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              {actionCards.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.title}
                    href={card.href}
                    className="group flex min-h-12 items-center gap-2.5 rounded-[var(--brand-border-radius)] border border-white/72 bg-white/62 px-3 py-2 transition hover:border-brand-100 hover:bg-white/82 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-[var(--brand-color-border)]/70 dark:bg-[var(--brand-color-bg-muted)]/54"
                  >
                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                      <Icon className="h-4 w-4" />
                    </div>
                    <p className={`min-w-0 text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{card.title}</p>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className={`grid gap-2 rounded-[var(--brand-border-radius)] p-3 sm:p-4 ${uiSurfaces.panel}`}>
            {quickLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex min-h-11 items-center justify-between gap-3 rounded-[var(--brand-border-radius)] border border-white/72 bg-white/70 px-3 py-2 transition hover:border-brand-100 hover:bg-white/86 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:border-[var(--brand-color-border)]/70 dark:bg-[var(--brand-color-bg-muted)]/58"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--brand-color-bg-subtle)] text-brand-600">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span>
                      <span className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>{item.label}</span>
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--brand-color-text-secondary)] transition group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </Link>
              );
            })}
          </div>
        </section>

        <section className="mb-8">
          <HomeSectionHeader title="常用实验场景" className="mb-5 sm:mb-5" />
          <div className="grid gap-4 lg:grid-cols-2">
            {featuredScenes.map((scene) => (
              <FeaturedSceneCard key={scene.slug} scene={scene} />
            ))}
          </div>
        </section>

        <section id="scene-map" className="scroll-mt-site-header">
          <HomeSectionHeader title="全部实验类型" className="mb-5 sm:mb-5" />

          <div className="space-y-6">
            {sceneGroups.map((group) => {
              const groupScenes = group.slugs.map(sceneBySlug).filter((scene): scene is SceneDefinition => Boolean(scene));
              return (
                <section key={group.title} className={`rounded-[var(--brand-border-radius)] p-4 ${uiSurfaces.panel}`}>
                  <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>{group.title}</h3>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {groupScenes.map((scene) => (
                      <SceneCard key={scene.slug} scene={scene} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </section>

        <section id="public-tools" className={`mt-8 scroll-mt-site-header rounded-[var(--brand-border-radius)] p-4 sm:p-5 ${uiSurfaces.panel}`}>
          <HomeSectionHeader title="公共工具与分析软件" className="mb-4 sm:mb-5" />
          <PublicToolsDirectory />
        </section>
      </main>
      <SiteFooter />
      <MobileBottomNav />
    </div>
  );
}
