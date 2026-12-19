'use client';

import { useMemo, useState } from 'react';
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
  X,
} from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import QuickOrderModal from '@/components/QuickOrderModal';
import { EmptyState } from '@/components/ui/EmptyState';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type SceneDirectoryItem = {
  slug: string;
  title: string;
  eyebrow: string;
  summary: string;
  imageSrc: string;
  workflowTitles: string[];
  searchText: string;
};

export type SceneDirectoryGroup = {
  id: string;
  title: string;
  tabLabel: string;
  slugs: string[];
};

type ScenesDirectoryExplorerProps = {
  scenes: SceneDirectoryItem[];
  groups: SceneDirectoryGroup[];
  featuredSlugs: string[];
};

const quickLinks = [
  { label: '实验支持', href: '/support', icon: BookOpen },
  { label: '实验方案', href: '/protocols', icon: Library },
  { label: '产品目录', href: '/products/catalog', icon: Search },
] as const;

function SceneCard({ scene }: { scene: SceneDirectoryItem }) {
  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      className={`group relative min-h-[12rem] overflow-hidden rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${uiSurfaces.lightCard}`}
    >
      <div className="absolute inset-0 bg-[var(--surface-muted)]">
        <Image
          src={scene.imageSrc}
          alt={`${scene.title} 场景图`}
          fill
          className={`object-cover ${uiSurfaces.lightMedia} motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:scale-[1.03]`}
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
        />
      </div>
      <div
        className="absolute inset-0 bg-gradient-to-t from-black/78 via-black/32 to-black/10"
        aria-hidden="true"
      />
      <div className="relative flex min-h-[12rem] flex-col justify-between p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center rounded-brand-sm border border-white/25 bg-black/35 px-2.5 py-1 text-[length:var(--type-card-meta)] font-medium text-white backdrop-blur-sm">
            {scene.eyebrow}
          </span>
          <ArrowRight
            className="h-4 w-4 shrink-0 text-white/80 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 group-hover:text-white"
            aria-hidden="true"
          />
        </div>

        <div>
          <h3 className="text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] text-white libereal-heading-balance">
            {scene.title}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-[length:var(--type-card-body)] leading-[1.55] text-white/85">
            {scene.summary}
          </p>
        </div>
      </div>
    </Link>
  );
}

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

export default function ScenesDirectoryExplorer({
  scenes,
  groups,
  featuredSlugs,
}: ScenesDirectoryExplorerProps) {
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);

  const sceneMap = useMemo(
    () => new Map(scenes.map((scene) => [scene.slug, scene])),
    [scenes],
  );

  const featuredScenes = useMemo(
    () =>
      featuredSlugs
        .map((slug) => sceneMap.get(slug))
        .filter((scene): scene is SceneDirectoryItem => Boolean(scene)),
    [featuredSlugs, sceneMap],
  );

  const trimmedQuery = query.trim().toLowerCase();
  const isFiltered = selectedGroup !== 'all' || trimmedQuery.length > 0;

  const filteredScenes = useMemo(() => {
    const allowedSlugs =
      selectedGroup === 'all'
        ? null
        : new Set(groups.find((group) => group.id === selectedGroup)?.slugs ?? []);

    return scenes.filter((scene) => {
      if (allowedSlugs && !allowedSlugs.has(scene.slug)) {
        return false;
      }
      if (!trimmedQuery) return true;
      return scene.searchText.includes(trimmedQuery);
    });
  }, [groups, scenes, selectedGroup, trimmedQuery]);

  const handleReset = () => {
    setSelectedGroup('all');
    setQuery('');
  };

  return (
    <>
      <section className="mb-8 grid gap-4 lg:grid-cols-[1.08fr_0.92fr]">
        <div className={`rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panelStrong}`}>
          <div className="mb-3 inline-flex items-center gap-2 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>应用与场景</span>
          </div>
          <h1
            className={`max-w-2xl text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.headingBalance} ${uiSurfaces.titleText}`}
          >
            按实验类型查找资料和工具
          </h1>
          <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
            <a
              href="#scene-map"
              className={`group flex min-h-[48px] items-center gap-2.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm bg-[var(--surface-panel)] text-[var(--brand-color-text-interactive)]">
                <Route className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={`min-w-0 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.titleText}`}>
                实验流程
              </span>
            </a>

            <a
              href="#public-tools"
              className={`group flex min-h-[48px] items-center gap-2.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm bg-[var(--surface-panel)] text-[var(--brand-color-text-interactive)]">
                <Wrench className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={`min-w-0 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.titleText}`}>
                公共工具
              </span>
            </a>

            <button
              type="button"
              onClick={() => setQuickOrderOpen(true)}
              className={`group flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-brand border border-transparent bg-[var(--brand-color-primary)] px-3.5 py-2.5 text-left text-[var(--brand-color-primary-text)] transition-colors hover:bg-[var(--brand-color-primary-hover)] ${uiSurfaces.focusRing}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm bg-white/15">
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 text-[length:var(--type-card-button)] font-medium">
                采购支持
              </span>
            </button>
          </div>
        </div>

        <div className={`grid gap-2.5 rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
          {quickLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group flex min-h-[48px] items-center justify-between gap-3 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm bg-[var(--surface-panel)] text-[var(--brand-color-text-interactive)]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className={`block text-[length:var(--type-body)] font-medium ${uiSurfaces.titleText}`}>
                    {item.label}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[var(--brand-color-text-secondary)] motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 group-hover:text-[var(--brand-color-text-interactive)]"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mb-10">
        <HomeSectionHeader title="常用实验场景" className="mb-5 sm:mb-5" />
        <div className="grid gap-4 lg:grid-cols-2">
          {featuredScenes.map((scene) => (
            <FeaturedSceneCard key={scene.slug} scene={scene} />
          ))}
        </div>
      </section>

      <section id="scene-map" className="scroll-mt-site-header">
        <HomeSectionHeader title="全部实验类型" className="mb-5 sm:mb-5" />

        <div className={`mb-5 rounded-brand-lg p-3.5 sm:p-4 ${uiSurfaces.panel}`}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div
              role="tablist"
              aria-label="按学科方向筛选实验场景"
              className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedGroup === 'all'}
                onClick={() => setSelectedGroup('all')}
                className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  selectedGroup === 'all'
                    ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                全部
              </button>
              {groups.map((group) => {
                const active = selectedGroup === group.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedGroup(group.id)}
                    className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center whitespace-nowrap rounded-brand border px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                      active
                        ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                        : 'border-[var(--surface-border)] bg-[var(--surface-muted)] text-[var(--brand-color-text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]'
                    }`}
                  >
                    {group.tabLabel}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full shrink-0 lg:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--brand-color-text-secondary)]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索场景、步骤或关键词..."
                aria-label="搜索实验场景"
                className={`min-h-[44px] w-full rounded-brand border border-[var(--surface-border)] bg-[var(--surface-input)] py-2 pl-9 pr-11 text-[length:var(--type-card-body)] [&::-webkit-search-cancel-button]:appearance-none ${uiSurfaces.text} placeholder:text-[var(--brand-color-text-secondary)] ${uiSurfaces.focusRing}`}
              />
              {query ? (
                <button
                  type="button"
                  aria-label="清空场景搜索"
                  onClick={() => setQuery('')}
                  className={`absolute right-0.5 top-1/2 inline-flex h-[44px] w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-brand-sm text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {!isFiltered ? (
          <div className="space-y-6">
            {groups.map((group) => {
              const groupScenes = group.slugs
                .map((slug) => sceneMap.get(slug))
                .filter((scene): scene is SceneDirectoryItem => Boolean(scene));
              if (groupScenes.length === 0) return null;
              return (
                <section key={group.id} className={`rounded-brand-lg p-4 sm:p-5 ${uiSurfaces.panel}`}>
                  <h3
                    className={`mb-4 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] ${uiSurfaces.titleText}`}
                  >
                    {group.title}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {groupScenes.map((scene) => (
                      <SceneCard key={scene.slug} scene={scene} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : filteredScenes.length > 0 ? (
          <div className="space-y-3">
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={handleReset}
                className={`min-h-[44px] cursor-pointer px-2 text-[length:var(--type-card-button)] font-medium underline underline-offset-4 ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
              >
                重置筛选
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredScenes.map((scene) => (
                <SceneCard key={scene.slug} scene={scene} />
              ))}
            </div>
          </div>
        ) : (
          <EmptyState
            title="没有找到匹配的实验场景"
            className={uiSurfaces.panel}
            primaryAction={{
              label: '查看全部场景',
              onClick: handleReset,
            }}
          />
        )}
      </section>

      {quickOrderOpen ? (
        <QuickOrderModal onClose={() => setQuickOrderOpen(false)} />
      ) : null}
    </>
  );
}
