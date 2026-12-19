'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BarChart3, BookOpen, Building2, ExternalLink, LifeBuoy } from 'lucide-react';
import { useOptionalSceneMerchandising } from '@/components/scenes/SceneMerchandisingProvider';
import type { SceneResource } from '@/data/scenes';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';
import { getToolFaviconSrc } from '@/lib/tool-favicon';

type SceneLink = {
  label: string;
  href: string;
  description?: string;
  category?: string;
  iconUrl?: string;
};

type ResourceTab = 'protocols' | 'software' | 'support' | 'brands';

type SceneResourceExplorerProps = {
  protocols: SceneResource[];
  analysisSoftware?: SceneResource[];
  supportLinks: SceneResource[];
  brands: string[];
  theme: SceneTheme;
  ui: SceneUiCopy['resources'];
};

const tabs: Array<{
  id: ResourceTab;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'protocols', label: '实验方案', icon: BookOpen },
  { id: 'software', label: '免费开源工具', icon: BarChart3 },
  { id: 'support', label: '支持资料', icon: LifeBuoy },
  { id: 'brands', label: '相关品牌', icon: Building2 },
];

export default function SceneResourceExplorer({ protocols, analysisSoftware = [], supportLinks, brands, ui }: SceneResourceExplorerProps) {
  const merchandising = useOptionalSceneMerchandising();
  const toolsFirst = Boolean(ui.tabSoftware?.includes('工具')) && analysisSoftware.length > 0;
  const [activeTab, setActiveTab] = useState<ResourceTab>(() => (toolsFirst ? 'software' : 'protocols'));
  const brandDescription = ui.brandLinkDescription ?? '查看该品牌相关产品。';
  const visibleTabs = useMemo(() => {
    const availableTabs = tabs.filter((tab) => tab.id !== 'software' || analysisSoftware.length > 0);
    if (!toolsFirst) return availableTabs;
    return [...availableTabs].sort((a, b) => {
      if (a.id === 'software') return -1;
      if (b.id === 'software') return 1;
      return 0;
    });
  }, [analysisSoftware.length, toolsFirst]);
  const stockedBrands = merchandising.data?.stockedBrands;
  const items = useMemo<SceneLink[]>(() => {
    if (activeTab === 'protocols') return protocols;
    if (activeTab === 'software') return analysisSoftware;
    if (activeTab === 'support') return supportLinks;
    if (stockedBrands && stockedBrands.length > 0) {
      return stockedBrands.map((brand) => ({
        label: brand.name,
        href: brand.href,
        description: brandDescription.replace('{brand}', brand.name),
      }));
    }
    return brands.map((brand) => ({
      label: brand,
      href: `/products/catalog?brand=${encodeURIComponent(brand)}`,
      description: brandDescription.replace('{brand}', brand),
    }));
  }, [activeTab, analysisSoftware, brandDescription, brands, protocols, stockedBrands, supportLinks]);
  const groupedItems = useMemo(() => {
    const groups: Array<{ category: string; items: SceneLink[] }> = [];
    for (const item of items) {
      const category = item.category ?? '';
      let group = groups.find((existing) => existing.category === category);
      if (!group) {
        group = { category, items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }, [items]);
  const hasCategorizedItems = groupedItems.some((group) => group.category.length > 0);

  function renderLinkCard(item: SceneLink) {
    const faviconUrl = getToolFaviconSrc(item.href, item.iconUrl);

    return (
      <Link
        key={`${activeTab}:${item.label}`}
        href={item.href}
        className={`flex min-h-[44px] flex-col p-4 transition hover:border-[var(--brand-color-primary-border)] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span
              className={`flex items-center gap-2 text-[length:var(--type-card-title-compact)] font-medium leading-[var(--type-leading-card-title)] ${sceneSurfaceClasses.text}`}
            >
              {faviconUrl ? (
                <span
                  aria-hidden="true"
                  className="h-4 w-4 flex-shrink-0 rounded-sm bg-contain bg-center bg-no-repeat"
                  style={{ backgroundImage: `url("${faviconUrl}")` }}
                />
              ) : null}
              <span>{item.label}</span>
            </span>
            {item.description ? (
              <span className={`mt-1 block text-[length:var(--type-card-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
                {item.description}
              </span>
            ) : null}
          </span>
          <ExternalLink className={`mt-0.5 h-4 w-4 flex-shrink-0 ${sceneSurfaceClasses.mutedText}`} aria-hidden />
        </span>
      </Link>
    );
  }

  return (
    <section className={`mb-8 p-4 sm:p-5 ${sceneSurfaceClasses.section}`}>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
            {ui.sectionBadge}
          </div>
          <h2
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
          >
            {ui.title}
          </h2>
          <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
            {ui.subtitle}
          </p>
        </div>
        <div
          role="group"
          aria-label="切换资料分类"
          className={`flex max-w-full gap-1 overflow-x-auto rounded-brand p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${sceneSurfaceClasses.subPanel}`}
        >
          {visibleTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-brand border px-3 text-[length:var(--type-button)] font-medium transition sm:min-h-[36px] ${sceneSurfaceClasses.focusRing} ${
                  isActive
                    ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-panel)] text-[var(--brand-color-text-interactive)]'
                    : `border-transparent ${sceneSurfaceClasses.mutedText} hover:text-[var(--brand-color-text)]`
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {hasCategorizedItems ? (
        <div className="space-y-5">
          {groupedItems.map((group) => (
            <div key={group.category || 'uncategorized'}>
              {group.category ? (
                <h3 className={`mb-2 text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
                  {group.category}
                </h3>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map(renderLinkCard)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map(renderLinkCard)}
        </div>
      )}
    </section>
  );
}
