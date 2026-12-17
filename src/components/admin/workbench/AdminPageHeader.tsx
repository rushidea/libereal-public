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
  titleExtra?: ReactNode;
  description?: ReactNode;
  breadcrumbs?: readonly AdminPageBreadcrumb[];
  backLink?: { href: string; label: string };
  primaryAction?: AdminPagePrimaryAction;
  secondaryActions?: ReactNode;
};

export function AdminPageHeader({
  title,
  titleExtra,
  description,
  breadcrumbs,
  backLink,
  primaryAction,
  secondaryActions,
}: AdminPageHeaderProps) {
  const primaryClass = `${uiSurfaces.buttonPrimary} ${workbenchControl} ${workbenchPrimaryHover} text-[13px]`;
  const linkClass = `inline-flex min-h-11 md:min-h-8 items-center gap-1.5 rounded text-[13px] ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;

  return (
    <header className="space-y-1.5">
      {backLink && (
        <Link href={backLink.href} className={linkClass}>
          <ArrowLeft size={15} aria-hidden="true" />
          {backLink.label}
        </Link>
      )}
      {!!breadcrumbs?.length && (
        <nav aria-label="面包屑" className={`text-xs ${uiSurfaces.textSecondary}`}>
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
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <div className="min-w-0">
            <h1 className={`text-[20px] font-medium leading-[1.2] tracking-[-0.02em] sm:text-[22px] ${uiSurfaces.titleText}`}>{title}</h1>
            {description != null && <div className={`mt-1 text-[13px] leading-5 ${uiSurfaces.textSecondary}`}>{description}</div>}
          </div>
          {titleExtra != null && <div className="flex flex-wrap items-center gap-2">{titleExtra}</div>}
        </div>
        {(secondaryActions != null || primaryAction) && (
          <div className="flex flex-wrap items-center gap-2 text-[13px] sm:justify-end [&_button]:min-h-11! [&_a]:min-h-11! md:[&_button]:min-h-9! md:[&_a]:min-h-9!">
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
