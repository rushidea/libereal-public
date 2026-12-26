import {
  Beaker,
  Building2,
  BookOpen,
  Calculator,
  FlaskConical,
  LifeBuoy,
} from 'lucide-react';
import Breadcrumb from '@/components/Breadcrumb';
import SiteOverviewGroupCard from '@/components/SiteOverviewGroupCard';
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

type SiteOverviewPageProps = {
  navigationId: SiteNavigationId;
  title?: string;
  subtitle?: string;
  groups?: SiteOverviewGroup[];
  collapsibleOnMobile?: boolean;
};

export default function SiteOverviewPage({
  navigationId,
  title,
  subtitle,
  groups,
  collapsibleOnMobile = false,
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

        <div className="grid grid-cols-1 items-stretch gap-5 md:grid-cols-2">
          {resolvedGroups.map((group) => (
            <SiteOverviewGroupCard
              key={group.id}
              group={group}
              collapsibleOnMobile={collapsibleOnMobile}
            />
          ))}
        </div>
      </main>
    </div>
  );
}
