import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { middleTruncate } from '@/lib/design-vocabulary';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbProps {
  items: BreadcrumbItem[];
}

export default function Breadcrumb({ items }: BreadcrumbProps) {
  if (!items.length) return null;

  return (
    <nav aria-label="面包屑导航" className={`mb-4 text-[length:var(--type-meta)] ${uiSurfaces.textSecondary}`}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map((item, index) => {
          const current = index === items.length - 1;
          const text = middleTruncate(item.label, current ? 18 : 12, current ? 12 : 8);
          return (
            <li key={index} className="flex min-w-0 max-w-full items-center gap-2">
              {index > 0 && <ChevronRight size={12} className="shrink-0" aria-hidden="true" />}
              {item.href && !current ? (
                <Link
                  href={item.href}
                  title={item.label}
                  aria-label={item.label}
                  className={`min-w-0 break-all rounded-sm ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
                >
                  {text}
                </Link>
              ) : (
                <span
                  aria-current={current ? 'page' : undefined}
                  title={text !== item.label ? item.label : undefined}
                  className={`min-w-0 break-all ${current ? uiSurfaces.titleText : ''}`}
                >
                  {text !== item.label && <span className="sr-only">{item.label}</span>}
                  <span aria-hidden={text !== item.label || undefined}>{text}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
