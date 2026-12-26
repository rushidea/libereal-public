import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  Beaker,
  Building2,
  BookOpen,
  Calculator,
  FlaskConical,
  LifeBuoy,
} from 'lucide-react';
import Breadcrumb from '@/components/Breadcrumb';
import {
  getNavigationLinkHref,
  siteNavigationById,
  type SiteNavigationId,
} from '@/data/site-navigation';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type SiteOverviewItem = {
  id: string;
  label: string;
  description?: string;
  href: string;
};

export type SiteOverviewGroup = {
  id: string;
  label: string;
  items: SiteOverviewItem[];
};

const overviewIcons: Record<SiteNavigationId, typeof Beaker> = {
  products: FlaskConical,
  'research-tools': Calculator,
  resources: BookOpen,
  'academic-support': LifeBuoy,
  about: Building2,
};

export type SiteOverviewHeroMedia = {
  eyebrow?: string;
  imageSrc: string;
  imageAlt: string;
};

type SiteOverviewPageProps = {
  navigationId: SiteNavigationId;
  title?: string;
  subtitle?: string;
  groups?: SiteOverviewGroup[];
  heroMedia?: SiteOverviewHeroMedia;
};

function OverviewLink({ item }: { item: SiteOverviewItem }) {
  return (
    <Link
      href={item.href}
      className={`group flex min-h-[44px] items-center justify-between gap-3 border-b border-[var(--brand-color-border-secondary)] py-3 last:border-b-0 ${uiSurfaces.focusRing}`}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          className={`text-[length:var(--type-body)] font-medium transition-colors group-hover:text-[var(--brand-color-text-interactive)] ${uiSurfaces.titleText}`}
        >
          {item.label}
        </span>
        {item.description ? (
          <span className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
            {item.description}
          </span>
        ) : null}
      </span>
      <ArrowRight
        className={`h-4 w-4 shrink-0 opacity-75 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 ${uiSurfaces.textInteractive}`}
        aria-hidden="true"
      />
    </Link>
  );
}

export default function SiteOverviewPage({
  navigationId,
  title,
  subtitle,
  groups,
  heroMedia,
}: SiteOverviewPageProps) {
  const navigation = siteNavigationById[navigationId];
  const Icon = overviewIcons[navigationId];
  const resolvedTitle = title ?? navigation.label;
  const resolvedGroups: SiteOverviewGroup[] =
    groups ??
    navigation.groups.map((group) => ({
      id: group.id,
      label: group.label,
      items: group.links
        .map((link) => {
          const href = getNavigationLinkHref(link);
          if (!href) return null;
          return {
            id: link.id,
            label: link.label,
            href,
          };
        })
        .filter((item): item is SiteOverviewItem => Boolean(item)),
    }));

  return (
    <div className={`min-h-screen pb-16 lg:pb-0 ${uiSurfaces.servicePage}`}>
      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 sm:pt-10">
        <Breadcrumb items={[{ label: '首页', href: '/' }, { label: resolvedTitle }]} />

        {heroMedia ? (
          <header
            className={`mb-8 grid gap-6 overflow-hidden rounded-brand-lg p-6 sm:p-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-center ${uiSurfaces.panelStrong}`}
          >
            <div>
              {heroMedia.eyebrow ? (
                <p className={`inline-flex items-center gap-2 text-[length:var(--type-meta)] font-medium ${uiSurfaces.textInteractive}`}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{heroMedia.eyebrow}</span>
                </p>
              ) : null}
              <h1
                className={`${heroMedia.eyebrow ? 'mt-2' : ''} libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
              >
                {resolvedTitle}
              </h1>
              {subtitle ? (
                <p className={`mt-3 max-w-xl text-[length:var(--type-body)] leading-relaxed ${uiSurfaces.textSecondary}`}>
                  {subtitle}
                </p>
              ) : null}
            </div>
            <div className="relative aspect-[16/9] w-full overflow-hidden rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
              <Image
                src={heroMedia.imageSrc}
                alt={heroMedia.imageAlt}
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 460px"
                className={`object-cover object-center ${uiSurfaces.lightMediaHero}`}
              />
            </div>
          </header>
        ) : (
          <header className="mb-8 flex items-start gap-4 border-b border-[var(--brand-color-border)] pb-6">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-brand border border-[var(--brand-color-border)] bg-[var(--brand-color-primary-bg)] ${uiSurfaces.textInteractive}`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <h1
                className={`libereal-heading-balance text-[length:var(--type-display-mobile)] font-medium leading-[var(--type-leading-display)] tracking-[var(--type-tracking-display)] sm:text-[length:var(--type-display)] ${uiSurfaces.titleText}`}
              >
                {resolvedTitle}
              </h1>
              {subtitle ? (
                <p className={`text-[length:var(--type-body)] ${uiSurfaces.textSecondary}`}>
                  {subtitle}
                </p>
              ) : null}
            </div>
          </header>
        )}

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
          {resolvedGroups.map((group) => (
            <section
              key={group.id}
              className={`flex h-full flex-col gap-3 rounded-brand-lg p-5 sm:p-6 ${uiSurfaces.panel}`}
            >
              <h2
                className={`border-b border-[var(--brand-color-border)] pb-2.5 text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}
              >
                {group.label}
              </h2>
              <div className="flex flex-col">
                {group.items.map((item) => (
                  <OverviewLink key={item.id} item={item} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
