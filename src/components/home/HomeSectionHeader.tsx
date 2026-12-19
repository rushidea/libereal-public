import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { homeText } from '@/lib/home-text';
import { uiSurfaces } from '@/lib/ui-surfaces';

type SurfaceTone = 'onLight' | 'onDark';

interface HomeSectionHeaderProps {
  title: string;
  subtitle?: string;
  href?: string;
  linkLabel?: string;
  className?: string;
  /** onLight: headings on glass cards or upper gradient; onDark: lower dark gradient */
  tone?: SurfaceTone;
}

export default function HomeSectionHeader({
  title,
  subtitle,
  href,
  linkLabel = '查看更多',
  className = '',
  tone = 'onLight',
}: HomeSectionHeaderProps) {
  const t = homeText[tone];
  const isDarkSurface = tone === 'onDark';

  return (
    <div className={`mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 sm:mb-8 ${className}`}>
      <div className="min-w-0">
        <h2
          className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] lg:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${isDarkSurface ? 'text-white' : uiSurfaces.titleText}`}
        >
          {title}
        </h2>
        {subtitle ? (
          <p className={`mt-2 max-w-2xl text-[length:var(--type-body)] font-normal leading-[var(--type-leading-body)] ${t.muted}`}>
            {subtitle}
          </p>
        ) : null}
      </div>
      {href ? (
        <Link
          href={href}
          className={`group inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            isDarkSurface ? 'text-white' : `${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`
          }`}
        >
          {linkLabel}
          <ArrowRight aria-hidden="true" size={14} className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
        </Link>
      ) : null}
    </div>
  );
}
