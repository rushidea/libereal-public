'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Atom,
  Archive,
  ArrowUpRight,
  BookOpen,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Code2,
  Crop,
  Database,
  Dna,
  ExternalLink,
  Eye,
  FlaskConical,
  GitBranch,
  Grid2X2,
  Image,
  Library,
  Microscope,
  Network,
  Quote,
  ScanLine,
  ScanSearch,
  ScatterChart,
  Scissors,
  ShieldCheck,
  Table2,
  type LucideIcon,
} from 'lucide-react';
import {
  siteNavigation,
  siteNavigationById,
  type SiteNavigationId,
  type SiteNavigationIcon,
  type SiteNavigationLink,
} from '@/data/site-navigation';
import { getToolFaviconSrc } from '@/lib/tool-favicon';
import { uiSurfaces } from '@/lib/ui-surfaces';

type DesktopSiteNavigationProps = {
  activeNavId: SiteNavigationId | null;
  onActiveNavChange: (id: SiteNavigationId | null, hover?: boolean) => void;
  onQuickOrder: () => void;
};

const headerMutedText = 'text-[var(--brand-color-text-secondary)] dark:text-[var(--brand-color-header-nav)]';
const headerPrimaryText = 'text-[var(--brand-color-text)] dark:text-[var(--brand-color-header-nav)]';
const headerInteractiveText = 'text-[var(--brand-color-header-nav)]';
const headerInteractiveHover = 'hover:text-[var(--brand-color-header-nav-hover)]';
const headerInteractiveActive = 'text-[var(--brand-color-header-nav-hover)]';
const popupSurface = 'libereal-header-popup rounded-[var(--brand-border-radius)]';
const popupSection = 'border-[var(--brand-color-border-secondary)]';
const popupItem = `${uiSurfaces.focusRing} ${headerPrimaryText} hover:bg-[var(--brand-color-bg-hover)] ${headerInteractiveHover}`;
const popupActiveItem = `${uiSurfaces.focusRing} bg-[var(--brand-color-primary-bg)] font-medium ${headerInteractiveActive}`;
const popupColumnHeading = `px-2.5 pb-1.5 text-[length:var(--type-card-meta)] font-medium leading-4 ${headerMutedText}`;
const popupPrimaryLink = 'rounded-[var(--brand-border-radius)] px-3 py-2 text-[length:var(--type-button)] leading-5 transition-colors';
const popupSecondaryLink = 'rounded-[var(--brand-border-radius)] px-2.5 py-2 text-[length:var(--type-meta)] leading-5 transition-colors';
const popupLeafLink = 'rounded-[var(--brand-border-radius)] px-2.5 py-2 text-[length:var(--type-card-body)] leading-5 transition-colors';

const navigationIcons: Record<SiteNavigationIcon, LucideIcon> = {
  atom: Atom,
  archive: Archive,
  'book-open': BookOpen,
  boxes: Boxes,
  chart: ChartNoAxesCombined,
  'circle-dot': CircleDot,
  code: Code2,
  crop: Crop,
  database: Database,
  dna: Dna,
  eye: Eye,
  flask: FlaskConical,
  'git-branch': GitBranch,
  grid: Grid2X2,
  image: Image,
  library: Library,
  microscope: Microscope,
  network: Network,
  quote: Quote,
  'scan-line': ScanLine,
  'scan-search': ScanSearch,
  'scatter-chart': ScatterChart,
  scissors: Scissors,
  'shield-check': ShieldCheck,
  table: Table2,
};

function isExternalHref(href?: string): boolean {
  return Boolean(href && (href.startsWith('http://') || href.startsWith('https://')));
}

function NavigationIcon({ icon, iconUrl, href }: { icon?: SiteNavigationIcon; iconUrl?: string; href?: string }) {
  if (!icon && !iconUrl) return null;
  const faviconSrc = href ? getToolFaviconSrc(href, iconUrl) : null;
  const Icon = icon ? navigationIcons[icon] : null;
  if (faviconSrc) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border border-[var(--brand-color-hairline)] bg-white/95 dark:bg-white/92"
      >
        <span
          className="block h-3.5 w-3.5 bg-contain bg-center bg-no-repeat"
          style={{ backgroundImage: `url("${faviconSrc}")` }}
        />
      </span>
    );
  }

  return Icon ? <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${headerMutedText}`} strokeWidth={1.7} /> : null;
}

function closeAfter(onActiveNavChange: (id: SiteNavigationId | null) => void) {
  return () => onActiveNavChange(null);
}

const NAV_VIEWPORT_GUTTER = 12;

export function useNavigationHoverIntent() {
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelHover = useCallback(() => {
    if (hoverTimer.current !== null) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  }, []);

  const scheduleHover = useCallback((onIntent: () => void) => {
    cancelHover();
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = null;
      onIntent();
    }, 120);
  }, [cancelHover]);

  useEffect(() => cancelHover, [cancelHover]);

  return { cancelHover, scheduleHover };
}

function MenuTrigger({
  link,
  hasChildren,
  onClose,
  onQuickOrder,
  className = '',
}: {
  link: SiteNavigationLink;
  hasChildren: boolean;
  onClose: () => void;
  onQuickOrder: () => void;
  className?: string;
}) {
  const content = (
    <>
      <NavigationIcon icon={link.icon} iconUrl={link.iconUrl} href={link.href} />
      <span className="min-w-0 flex-1 truncate">{link.label}</span>
      {hasChildren ? <ChevronRight className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${headerMutedText}`} /> : null}
    </>
  );

  if (link.action === 'quick-order') {
    return (
      <button
        type="button"
        onClick={() => { onQuickOrder(); onClose(); }}
        className={`text-left ${className}`}
      >
        {content}
      </button>
    );
  }

  if (link.href) {
    if (isExternalHref(link.href)) {
      return (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className={className}
        >
          {content}
          {!hasChildren ? <ExternalLink aria-hidden="true" className={`h-3 w-3 shrink-0 opacity-60 ${headerMutedText}`} /> : null}
        </a>
      );
    }
    return (
      <Link href={link.href} onClick={onClose} className={className}>
        {content}
      </Link>
    );
  }

  if (hasChildren) {
    return (
      <button type="button" className={className}>
        {content}
      </button>
    );
  }

  return <span className={className}>{link.label}</span>;
}

function LinkItem({
  link,
  onClose,
  onQuickOrder,
  className = '',
}: {
  link: SiteNavigationLink;
  onClose: () => void;
  onQuickOrder: () => void;
  className?: string;
}) {
  return <MenuTrigger link={link} hasChildren={false} onClose={onClose} onQuickOrder={onQuickOrder} className={className} />;
}

function SplitCascadeDropdown({
  label,
  links,
  onClose,
  onQuickOrder,
}: {
  label: string;
  links: SiteNavigationLink[];
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  const firstBranch = links.find((link) => Boolean(link.children?.length));
  const [activeLinkId, setActiveLinkId] = useState<string>(firstBranch?.id ?? '');
  const activeLink = links.find((link) => link.id === activeLinkId && Boolean(link.children?.length)) ?? firstBranch;
  const childLinks = activeLink?.children ?? [];
  const useThreeColumns = childLinks.length > 8;

  return (
    <div data-header-popup className={`w-[min(62rem,calc(100vw-2rem))] overflow-hidden ${popupSurface}`}>
      <div className="grid min-h-72 max-h-[calc(100vh-8rem)] grid-cols-[12rem_minmax(0,1fr)] divide-x divide-[var(--brand-color-border-secondary)]">
        <div className="min-w-0 overflow-y-auto p-2">
          <p className={popupColumnHeading}>{label}</p>
          <div className="space-y-0.5">
            {links.map((link) => {
              const hasChildren = Boolean(link.children?.length);
              if (!hasChildren) {
                return (
                  <LinkItem
                    key={link.id}
                    link={link}
                    onClose={onClose}
                    onQuickOrder={onQuickOrder}
                    className={`flex items-center gap-2 ${popupPrimaryLink} ${popupItem}`}
                  />
                );
              }

              const isSelected = activeLink?.id === link.id;
              return (
                <Link
                  key={link.id}
                  href={link.href ?? '#'}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={onClose}
                  onMouseEnter={() => setActiveLinkId(link.id)}
                  onFocus={() => setActiveLinkId(link.id)}
                  className={`flex items-center justify-between gap-2 text-left ${popupPrimaryLink} ${isSelected ? popupActiveItem : popupItem}`}
                >
                  <span className="min-w-0 truncate">{link.label}</span>
                  <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${isSelected ? headerInteractiveActive : headerMutedText}`} />
                </Link>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 overflow-y-auto p-2">
          <p className={popupColumnHeading}>{activeLink?.label ?? label}</p>
          <div className={useThreeColumns ? 'grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid grid-cols-1 gap-1 sm:grid-cols-2'}>
            {childLinks.map((child) => (
              <LinkItem
                key={child.id}
                link={child}
                onClose={onClose}
                onQuickOrder={onQuickOrder}
                className={`flex items-center gap-2 ${popupLeafLink} ${popupItem}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CascadeDropdown({
  label,
  links,
  onClose,
  onQuickOrder,
}: {
  label: string;
  links: SiteNavigationLink[];
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  const deepLinks = links.filter((link) => link.children?.some((child) => child.children?.length));

  if (deepLinks.length > 0) {
    return (
      <DeepCascadeDropdown
        label={label}
        links={links}
        deepLinks={deepLinks}
        onClose={onClose}
        onQuickOrder={onQuickOrder}
      />
    );
  }

  if (links.some((link) => Boolean(link.children?.length))) {
    return (
      <SplitCascadeDropdown
        label={label}
        links={links}
        onClose={onClose}
        onQuickOrder={onQuickOrder}
      />
    );
  }

  return (
    <div data-header-popup className={`w-[min(15rem,calc(100vw-2rem))] p-2 ${popupSurface}`}>
      <p className={popupColumnHeading}>{label}</p>
      <div className="space-y-0.5">
        {links.map((link) => (
          <LinkItem
            key={link.id}
            link={link}
            onClose={onClose}
            onQuickOrder={onQuickOrder}
            className={`flex items-center gap-2 ${popupPrimaryLink} ${popupItem}`}
          />
        ))}
      </div>
    </div>
  );
}

function DeepCascadeDropdown({
  label,
  links,
  deepLinks,
  onClose,
  onQuickOrder,
}: {
  label: string;
  links: SiteNavigationLink[];
  deepLinks: SiteNavigationLink[];
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  const [activeDeepLinkId, setActiveDeepLinkId] = useState<string>(deepLinks[0]?.id ?? '');
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const deepLinkIds = new Set(deepLinks.map((item) => item.id));
  const activeDeepLink = deepLinks.find((item) => item.id === activeDeepLinkId) ?? deepLinks[0];
  const activeCategory =
    activeDeepLink?.children?.find((link) => link.id === activeCategoryId) ?? activeDeepLink?.children?.[0];

  return (
    <div data-header-popup className={`w-[min(62rem,calc(100vw-2rem))] overflow-hidden ${popupSurface}`}>
      <div className="grid min-h-72 max-h-[calc(100vh-8rem)] grid-cols-[12rem_18rem_minmax(0,1fr)] divide-x divide-[var(--brand-color-border-secondary)]">
        <div className="min-w-0 overflow-y-auto p-2">
          <p className={popupColumnHeading}>{label}</p>
          <div className="space-y-0.5">
            {links.map((link) => {
              const isDeepLink = deepLinkIds.has(link.id);
              if (!isDeepLink) {
                return (
                  <LinkItem
                    key={link.id}
                    link={link}
                    onClose={onClose}
                    onQuickOrder={onQuickOrder}
                    className={`flex items-center gap-2 ${popupPrimaryLink} ${popupItem}`}
                  />
                );
              }

              const isSelected = activeDeepLink?.id === link.id;
              return (
                <Link
                  key={link.id}
                  href={link.href ?? '#'}
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={onClose}
                  onMouseEnter={() => {
                    setActiveDeepLinkId(link.id);
                    setActiveCategoryId(link.children?.[0]?.id ?? null);
                  }}
                  onFocus={() => {
                    setActiveDeepLinkId(link.id);
                    setActiveCategoryId(link.children?.[0]?.id ?? null);
                  }}
                  className={`flex items-center justify-between gap-2 text-left ${popupPrimaryLink} ${isSelected ? popupActiveItem : popupItem}`}
                >
                  <span className="min-w-0 truncate">{link.label}</span>
                  <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${isSelected ? headerInteractiveActive : headerMutedText}`} />
                </Link>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 overflow-y-auto p-2">
          <p className={popupColumnHeading}>{activeDeepLink?.label ?? label}</p>
          <div className="space-y-0.5">
            {activeDeepLink?.children?.map((category) => (
              <button
                key={category.id}
                type="button"
                onMouseEnter={() => setActiveCategoryId(category.id)}
                onFocus={() => setActiveCategoryId(category.id)}
                className={`flex w-full items-start justify-between gap-2 text-left ${popupSecondaryLink} ${activeCategory?.id === category.id ? popupActiveItem : popupItem}`}
              >
                <span className="min-w-0">{category.label}</span>
                <ChevronRight aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${activeCategory?.id === category.id ? headerInteractiveActive : headerMutedText}`} />
              </button>
            ))}
          </div>
        </div>

        <div className="min-w-0 overflow-y-auto p-2">
          <p className={popupColumnHeading}>{activeCategory?.label ?? '选择工具分类'}</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {activeCategory?.children?.map((tool) => (
              <LinkItem
                key={tool.id}
                link={tool}
                onClose={onClose}
                onQuickOrder={onQuickOrder}
                className={`flex items-center gap-2 ${popupLeafLink} ${popupItem}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProductShortcutGrid({
  links,
  onClose,
  onQuickOrder,
}: {
  links: SiteNavigationLink[];
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  return (
    <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-3">
      <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
        {links.map((link) => (
          <LinkItem
            key={link.id}
            link={link}
            onClose={onClose}
            onQuickOrder={onQuickOrder}
            className={`block ${popupLeafLink} ${popupItem}`}
          />
        ))}
      </div>
    </div>
  );
}

function ProductPromotionBrowser({
  brands,
  activeBrandId,
  onBrandChange,
  onClose,
  onQuickOrder,
}: {
  brands: SiteNavigationLink[];
  activeBrandId: string | null;
  onBrandChange: (id: string) => void;
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  const { cancelHover, scheduleHover } = useNavigationHoverIntent();
  const activeBrand = brands.find((brand) => brand.id === activeBrandId) ?? brands[0];
  const selectBrand = (id: string) => {
    cancelHover();
    onBrandChange(id);
  };

  if (!activeBrand) return null;

  return (
    <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-3">
      <div className={`border-b pb-2 ${popupSection}`}>
        <p className={popupColumnHeading}>促销品牌</p>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="促销品牌">
          {brands.map((brand) => (
            <button
              key={brand.id}
              type="button"
              role="tab"
              aria-selected={activeBrand?.id === brand.id}
              onClick={() => selectBrand(brand.id)}
              onMouseEnter={() => scheduleHover(() => onBrandChange(brand.id))}
              onMouseLeave={cancelHover}
              onFocus={() => selectBrand(brand.id)}
              className={`${popupSecondaryLink} ${activeBrand?.id === brand.id ? popupActiveItem : popupItem}`}
            >
              {brand.label}
            </button>
          ))}
        </div>
      </div>

      <section className="pt-3">
        <Link
          href={activeBrand.href ?? '/promotions'}
          onClick={onClose}
          className={`mb-2 inline-flex rounded-[var(--brand-border-radius)] px-2.5 py-1 text-[length:var(--type-button)] font-medium leading-5 ${headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          {activeBrand.label}
        </Link>
        <div className="grid gap-1 sm:grid-cols-2">
          {activeBrand.children?.map((activity) => (
            <LinkItem
              key={activity.id}
              link={activity}
              onClose={onClose}
              onQuickOrder={onQuickOrder}
              className={`block ${popupLeafLink} ${popupItem}`}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

function ProductDropdown({
  onClose,
  onQuickOrder,
  activeCategoryId,
  onCategoryChange,
  activeSubcategoryId,
  onSubcategoryChange,
  activePromotionBrandId,
  onPromotionBrandChange,
}: {
  onClose: () => void;
  onQuickOrder: () => void;
  activeCategoryId: string | null;
  onCategoryChange: (id: string) => void;
  activeSubcategoryId: string | null;
  onSubcategoryChange: (id: string) => void;
  activePromotionBrandId: string | null;
  onPromotionBrandChange: (id: string) => void;
}) {
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const { cancelHover, scheduleHover } = useNavigationHoverIntent();
  const tabs = siteNavigationById.products.groups;
  const catalogTab = tabs.find((group) => group.id === 'product-catalog') ?? tabs[0];
  const activeTab = tabs.find((group) => group.id === activeTabId) ?? catalogTab;
  const activeCategory = catalogTab?.links.find((link) => link.id === activeCategoryId) ?? catalogTab?.links[0];
  const activeSubcategory = activeCategory?.children?.find((link) => link.id === activeSubcategoryId) ?? activeCategory?.children?.[0];
  const productMenuFooterLinks = siteNavigationById.products.footerLinks.filter(
    (link) => !tabs.some((group) => group.id === link.id),
  );

  return (
    <div data-header-popup className={`w-[min(62rem,calc(100vw-2rem))] overflow-hidden ${popupSurface}`}>
      <div className={`border-b p-2 ${popupSection}`}>
        <div className="flex flex-wrap gap-6" role="group" aria-label="产品中心分组">
          {tabs.map((group) => {
            const active = activeTab.id === group.id;
            const href = siteNavigationById.products.footerLinks.find((link) => link.id === group.id)?.href;
            if (!href) return null;

            return (
              <Link
                key={group.id}
                href={href}
                aria-current={active ? 'true' : undefined}
                onClick={() => { cancelHover(); onClose(); }}
                onMouseEnter={() => scheduleHover(() => setActiveTabId(group.id))}
                onMouseLeave={cancelHover}
                onFocus={() => { cancelHover(); setActiveTabId(group.id); }}
                className={`inline-flex items-center gap-1 rounded-[var(--brand-border-radius)] px-3.5 py-2 text-[length:var(--type-button)] leading-5 transition-colors ${active ? popupActiveItem : popupItem}`}
              >
                {group.label}
                <ArrowUpRight size={13} aria-hidden="true" />
              </Link>
            );
          })}
        </div>
      </div>

      {activeTab.id === 'product-catalog' ? (
        <div className="grid min-h-72 grid-cols-[10rem_minmax(0,14rem)_minmax(0,1fr)] divide-x divide-[var(--brand-color-border-secondary)]">
          <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-2">
            <p className={popupColumnHeading}>产品分类</p>
            {catalogTab?.links.map((link) => (
              <Link
                key={link.id}
                href={link.href ?? '/products'}
                onClick={onClose}
                onMouseEnter={() => {
                  onCategoryChange(link.id);
                  onSubcategoryChange(link.children?.[0]?.id ?? '');
                }}
                onFocus={() => {
                  onCategoryChange(link.id);
                  onSubcategoryChange(link.children?.[0]?.id ?? '');
                }}
                className={`flex items-center justify-between ${popupSecondaryLink} ${activeCategory?.id === link.id ? popupActiveItem : popupItem}`}
              >
                <span className="truncate">{link.label}</span>
                {link.children?.length ? <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${activeCategory?.id === link.id ? headerInteractiveActive : headerMutedText}`} /> : null}
              </Link>
            ))}
          </div>
          <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-2">
            <p className={popupColumnHeading}>{activeCategory?.label ?? '产品分类'}</p>
            {activeCategory?.children?.map((link) => (
              <Link
                key={link.id}
                href={link.href ?? '/products'}
                onClick={onClose}
                onMouseEnter={() => onSubcategoryChange(link.id)}
                onFocus={() => onSubcategoryChange(link.id)}
                className={`flex items-center justify-between ${popupSecondaryLink} ${activeSubcategory?.id === link.id ? popupActiveItem : popupItem}`}
              >
                <span className="truncate">{link.label}</span>
                {link.children?.length ? <ChevronRight aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${activeSubcategory?.id === link.id ? headerInteractiveActive : headerMutedText}`} /> : null}
              </Link>
            ))}
          </div>
          <div className="max-h-[calc(100vh-10rem)] overflow-y-auto p-2">
            <p className={popupColumnHeading}>{activeSubcategory?.label ?? '选择子分类'}</p>
            {activeSubcategory?.children?.map((link) => (
              <LinkItem
                key={link.id}
                link={link}
                onClose={onClose}
                onQuickOrder={onQuickOrder}
                className={`block ${popupSecondaryLink} ${popupItem}`}
              />
            ))}
          </div>
        </div>
      ) : activeTab.id === 'product-promotions' ? (
        <ProductPromotionBrowser
          brands={activeTab.links}
          activeBrandId={activePromotionBrandId}
          onBrandChange={onPromotionBrandChange}
          onClose={onClose}
          onQuickOrder={onQuickOrder}
        />
      ) : (
        <ProductShortcutGrid links={activeTab.links} onClose={onClose} onQuickOrder={onQuickOrder} />
      )}

      <div className={`flex flex-wrap gap-1 border-t p-2 ${popupSection}`}>
        {productMenuFooterLinks.map((link) => (
          <LinkItem
            key={link.id}
            link={link}
            onClose={onClose}
            onQuickOrder={onQuickOrder}
            className={`inline-flex items-center gap-2 ${popupLeafLink} ${popupItem}`}
          />
        ))}
      </div>
    </div>
  );
}

function AcademicDropdown({
  onClose,
  onQuickOrder,
}: {
  onClose: () => void;
  onQuickOrder: () => void;
}) {
  const [activeLinkId, setActiveLinkId] = useState<string | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const { cancelHover, scheduleHover } = useNavigationHoverIntent();
  const links = siteNavigationById['academic-support'].groups[0]?.links ?? [];
  const activeLink = links.find((link) => link.id === activeLinkId) ?? links[0];
  const group = activeLink?.children?.find((link) => link.id === activeGroupId) ?? activeLink?.children?.[0];
  const section = group?.children?.find((link) => link.id === activeSectionId) ?? group?.children?.[0];
  const isResearchTrend = activeLink?.id === 'research-trends';
  const childLinks = activeLink?.children ?? [];
  const selectLink = (id: string) => {
    cancelHover();
    setActiveLinkId(id);
  };

  return (
    <div data-header-popup className={`w-[min(62rem,calc(100vw-2rem))] overflow-hidden ${popupSurface}`}>
      <div className={`border-b p-2 ${popupSection}`}>
        <p className={popupColumnHeading}>学术支持</p>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="学术支持">
          {links.map((link) => (
            <button
              key={link.id}
              type="button"
              role="tab"
              aria-selected={activeLink?.id === link.id}
              onClick={() => selectLink(link.id)}
              onMouseEnter={() => scheduleHover(() => setActiveLinkId(link.id))}
              onMouseLeave={cancelHover}
              onFocus={() => selectLink(link.id)}
              className={`${popupPrimaryLink} ${activeLink?.id === link.id ? popupActiveItem : popupItem}`}
            >
              {link.label}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-60 max-h-[calc(100vh-10rem)] overflow-y-auto p-3">
        {activeLink && isResearchTrend ? (
          <section>
            <Link href={activeLink.href ?? '/research/trends'} onClick={onClose} className={`mb-2 inline-flex rounded-[var(--brand-border-radius)] px-2.5 py-1 text-[length:var(--type-button)] font-medium leading-5 ${headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}>{activeLink.label}</Link>
            <div className="grid min-h-56 grid-cols-[12rem_14rem_minmax(0,1fr)] divide-x divide-[var(--brand-color-border-secondary)]">
              <div className="min-w-0 pr-3">
                {activeLink.children?.map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onMouseEnter={() => { setActiveGroupId(link.id); setActiveSectionId(link.children?.[0]?.id ?? ''); }}
                    onFocus={() => { setActiveGroupId(link.id); setActiveSectionId(link.children?.[0]?.id ?? ''); }}
                    className={`flex w-full items-start justify-between gap-2 text-left ${popupSecondaryLink} ${group?.id === link.id ? popupActiveItem : popupItem}`}
                  >
                    <span className="min-w-0">{link.label}</span>
                    <ChevronRight aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${group?.id === link.id ? headerInteractiveActive : headerMutedText}`} />
                  </button>
                ))}
              </div>
              <div className="min-w-0 px-3">
                <p className={popupColumnHeading}>{group?.label ?? '研究主题'}</p>
                {group?.children?.map((link) => (
                  <button
                    key={link.id}
                    type="button"
                    onMouseEnter={() => setActiveSectionId(link.id)}
                    onFocus={() => setActiveSectionId(link.id)}
                    className={`flex w-full items-start justify-between gap-2 text-left ${popupSecondaryLink} ${section?.id === link.id ? popupActiveItem : popupItem}`}
                  >
                    <span className="min-w-0">{link.label}</span>
                    <ChevronRight aria-hidden="true" className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${section?.id === link.id ? headerInteractiveActive : headerMutedText}`} />
                  </button>
                ))}
              </div>
              <div className="min-w-0 pl-3">
                <p className={popupColumnHeading}>{section?.label ?? '研究专题'}</p>
                {section?.children?.map((link) => (
                  <Link
                    key={link.id}
                    href={link.href ?? '/research/trends'}
                    onClick={onClose}
                    className={`flex items-start gap-2 text-left ${popupSecondaryLink} ${popupItem}`}
                  >
                    <span className={`shrink-0 font-mono text-[10px] ${headerMutedText}`}>{link.id}</span>
                    <span className="min-w-0">{link.label}</span>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        ) : activeLink ? (
          <section>
            <Link href={activeLink.href ?? '/academic-support'} onClick={onClose} className={`mb-2 inline-flex rounded-[var(--brand-border-radius)] px-2.5 py-1 text-[length:var(--type-button)] font-medium leading-5 ${headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}>{activeLink.label}</Link>
            {childLinks.length ? (
              <div className={childLinks.length > 8 ? 'grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3' : childLinks.length > 1 ? 'grid grid-cols-1 gap-1 sm:grid-cols-2' : 'space-y-0.5'}>
                {childLinks.map((link) => (
                  <LinkItem key={link.id} link={link} onClose={onClose} onQuickOrder={onQuickOrder} className={`flex items-center gap-2 ${popupLeafLink} ${popupItem}`} />
                ))}
              </div>
            ) : (
              <div>
                <Link
                  href={activeLink.href ?? '/academic-support'}
                  onClick={onClose}
                  className={`inline-flex items-center gap-1 ${popupLeafLink} ${popupItem}`}
                >
                  前往{activeLink.label} →
                </Link>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default function DesktopSiteNavigation({ activeNavId, onActiveNavChange, onQuickOrder }: DesktopSiteNavigationProps) {
  const close = closeAfter(onActiveNavChange);
  const navRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const menu = navRef.current?.querySelector<HTMLElement>('[data-nav-open="true"]');
    if (!menu || menu.dataset.navViewportDropdown) return;

    const place = () => {
      menu.style.marginLeft = '0px';
      const bounds = menu.getBoundingClientRect();
      const viewport = document.documentElement.clientWidth;
      const offset = Math.max(NAV_VIEWPORT_GUTTER - bounds.left, 0)
        - Math.max(bounds.right - viewport + NAV_VIEWPORT_GUTTER, 0);
      menu.style.marginLeft = `${offset}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [activeNavId]);

  const [activeProductCategoryId, setActiveProductCategoryId] = useState<string | null>(null);
  const [activeProductSubcategoryId, setActiveProductSubcategoryId] = useState<string | null>(null);
  const [activePromotionBrandId, setActivePromotionBrandId] = useState<string | null>(null);

  return (
    <nav ref={navRef} data-site-nav className="relative z-[60] hidden max-h-11 items-center justify-between overflow-visible border-t border-[var(--brand-color-primary-border)] px-4 py-2 lg:flex">
      <div className="flex min-w-0 flex-1 items-center justify-center gap-2 xl:gap-6">
        {siteNavigation.map((item) => {
          const open = activeNavId === item.id;
          const useViewportCenteredDropdown = item.id === 'products' || item.id === 'research-tools' || item.id === 'resources' || item.id === 'academic-support';
          return (
            <div
              key={item.id}
              className="relative flex h-9 items-center"
              onMouseEnter={() => onActiveNavChange(item.id, true)}
              onMouseLeave={() => onActiveNavChange(null, true)}
              onFocusCapture={() => onActiveNavChange(item.id)}
              onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) close(); }}
            >
              <Link
                href={item.href}
                onClick={close}
                aria-expanded={open}
                aria-haspopup="menu"
                className={`flex items-center gap-1 whitespace-nowrap px-2 text-[length:var(--type-button)] font-medium transition-colors ${open ? headerInteractiveActive : headerInteractiveText} ${headerInteractiveHover} ${uiSurfaces.focusRing}`}
              >
                {item.label}
                <ChevronDown size={14} className={`transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
              </Link>
              <div
                data-nav-dropdown
                data-nav-open={open ? 'true' : 'false'}
                data-nav-viewport-dropdown={useViewportCenteredDropdown ? 'true' : undefined}
                style={useViewportCenteredDropdown ? { top: 'calc(var(--site-header-height) - 0.375rem)' } : undefined}
                className={`${useViewportCenteredDropdown ? 'fixed left-1/2' : 'absolute left-1/2 top-full -translate-x-1/2'} z-[70] pt-1 transition-all duration-200 ${open ? 'visible pointer-events-auto opacity-100' : 'invisible pointer-events-none opacity-0'}`}
              >
                {item.id === 'products' ? open && (
                  <ProductDropdown
                    onClose={close}
                    onQuickOrder={onQuickOrder}
                    activeCategoryId={activeProductCategoryId}
                    onCategoryChange={setActiveProductCategoryId}
                    activeSubcategoryId={activeProductSubcategoryId}
                    onSubcategoryChange={setActiveProductSubcategoryId}
                    activePromotionBrandId={activePromotionBrandId}
                    onPromotionBrandChange={setActivePromotionBrandId}
                  />
                ) : item.id === 'research-tools' ? open && (
                  <CascadeDropdown
                    label={item.groups[0]?.label ?? item.label}
                    links={item.groups[0]?.links ?? []}
                    onClose={close}
                    onQuickOrder={onQuickOrder}
                  />
                ) : item.id === 'resources' ? open && (
                  <CascadeDropdown
                    label={item.groups[0]?.label ?? item.label}
                    links={item.groups[0]?.links ?? []}
                    onClose={close}
                    onQuickOrder={onQuickOrder}
                  />
                ) : item.id === 'academic-support' ? open && (
                  <AcademicDropdown
                    onClose={close}
                    onQuickOrder={onQuickOrder}
                  />
                ) : (
                  <CascadeDropdown
                    label={item.groups[0]?.label ?? item.label}
                    links={item.groups[0]?.links ?? []}
                    onClose={close}
                    onQuickOrder={onQuickOrder}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
}
