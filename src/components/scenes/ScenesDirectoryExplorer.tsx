'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Compass,
  FlaskConical,
  Library,
  PackageCheck,
  Route,
  Search,
  X,
} from 'lucide-react';
import HomeSectionHeader from '@/components/home/HomeSectionHeader';
import QuickOrderModal from '@/components/QuickOrderModal';
import { EmptyState } from '@/components/ui/EmptyState';
import LivePhotoMedia from '@/components/ui/LivePhotoMedia';
import { getSceneLivePhotoArtwork } from '@/lib/topic-card-media';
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
  featuredSection?: ReactNode;
};

const quickLinks = [
  { label: '标准实验方法', href: '/protocols', icon: Library },
  { label: '研究工具', href: '/research-tools', icon: BookOpen },
  { label: '产品目录', href: '/products/catalog', icon: Search },
] as const;

function SceneCard({ scene }: { scene: SceneDirectoryItem }) {
  const [active, setActive] = useState(false);
  const liveMedia = getSceneLivePhotoArtwork(scene.slug);
  return (
    <Link
      href={`/scenes/${scene.slug}`}
      data-light-tier="card"
      onMouseEnter={() => setActive(true)}
      onMouseLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
      className={`group flex flex-col overflow-hidden rounded-brand-lg border border-[var(--surface-border)] bg-[var(--surface-panel)] transition-colors hover:border-[var(--brand-color-primary-border-hover)] ${uiSurfaces.focusRing} ${uiSurfaces.lightCard}`}
    >
      <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-[var(--surface-border)] bg-[var(--surface-muted)]">
        <LivePhotoMedia
          staticSrc={scene.imageSrc}
          liveSrc={liveMedia.liveSrc}
          alt={`${scene.title} 场景图`}
          active={active}
          playOnceOnView={false}
          className="h-full w-full"
          imgClassName={`object-cover ${uiSurfaces.lightMedia}`}
        />
      </div>
      <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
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

          <h3 className={`mt-3 text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] libereal-heading-balance ${uiSurfaces.titleText}`}>
            {scene.title}
          </h3>
          <p className={`mt-1.5 line-clamp-2 text-[length:var(--type-card-body)] leading-[1.55] ${uiSurfaces.textSecondary}`}>
            {scene.summary}
          </p>
        </div>
      </div>
    </Link>
  );
}

export default function ScenesDirectoryExplorer({
  scenes,
  groups,
  featuredSection,
}: ScenesDirectoryExplorerProps) {
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);

  const sceneMap = useMemo(
    () => new Map(scenes.map((scene) => [scene.slug, scene])),
    [scenes],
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

            <Link
              href="/protocols?tab=buffers"
              className={`group flex min-h-[48px] items-center gap-2.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] px-3.5 py-2.5 transition-colors hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand-sm bg-[var(--surface-panel)] text-[var(--brand-color-text-interactive)]">
                <FlaskConical className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className={`min-w-0 text-[length:var(--type-card-button)] font-medium ${uiSurfaces.titleText}`}>
                缓冲液配制
              </span>
            </Link>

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

      {featuredSection}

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
