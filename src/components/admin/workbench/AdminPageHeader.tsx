import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { workbenchControl, workbenchPrimaryHover } from './workbench-styles';

export type AdminPageBreadcrumb = {
  label: string;
  href?: string;
};

export type AdminPagePrimaryAction = { label: ReactNode } & (
  | { href: string; onClick?: never; disabled?: never }
  | { href?: never; onClick: () => void; disabled?: boolean }
);

export type AdminPageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  breadcrumbs?: readonly AdminPageBreadcrumb[];
  backLink?: { href: string; label: string };
  primaryAction?: AdminPagePrimaryAction;
  secondaryActions?: ReactNode;
};

export function AdminPageHeader({
  title,
  description,
  breadcrumbs,
  backLink,
  primaryAction,
  secondaryActions,
}: AdminPageHeaderProps) {
  const primaryClass = `${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover}`;
  const linkClass = `inline-flex min-h-11 items-center gap-2 rounded ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;

  return (
    <header className="space-y-2">
      {backLink && (
        <Link href={backLink.href} className={linkClass}>
          <ArrowLeft size={16} aria-hidden="true" />
          {backLink.label}
        </Link>
      )}
      {!!breadcrumbs?.length && (
        <nav aria-label="面包屑" className={`text-sm ${uiSurfaces.textSecondary}`}>
          <ol className="flex flex-wrap items-center gap-x-2">
            {breadcrumbs.map(({ label, href }, index) => {
              const current = index === breadcrumbs.length - 1;
              return (
                <li key={`${index}-${label}`} className="flex items-center gap-2">
                  {index > 0 && <span aria-hidden="true">/</span>}
                  {href && !current
                    ? <Link href={href} className={linkClass}>{label}</Link>
                    : <span aria-current={current ? 'page' : undefined}>{label}</span>}
                </li>
              );
            })}
          </ol>
        </nav>
      )}
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className={`text-2xl font-semibold tracking-tight sm:text-3xl ${uiSurfaces.titleText}`}>{title}</h1>
          {description != null && <div className={`text-sm leading-6 ${uiSurfaces.textSecondary}`}>{description}</div>}
        </div>
        {(secondaryActions != null || primaryAction) && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end [&_button]:min-h-11! [&_a]:min-h-11!">
            {secondaryActions}
            {primaryAction && (primaryAction.href !== undefined
              ? <Link href={primaryAction.href} className={primaryClass}>{primaryAction.label}</Link>
              : <button type="button" className={primaryClass} onClick={primaryAction.onClick} disabled={primaryAction.disabled}>{primaryAction.label}</button>)}
          </div>
        )}
      </div>
    </header>
  );
}
