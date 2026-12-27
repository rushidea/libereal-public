import Link from 'next/link';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type ResearchToolNavKey = 'calculators' | 'spectra' | 'cd-markers' | 'public-tools';

const TOOL_NAV_ITEMS: readonly {
  key: ResearchToolNavKey;
  label: string;
  href: string;
}[] = [
  { key: 'calculators', label: '计算工具', href: '/research-tools/calculators' },
  { key: 'spectra', label: '荧光光谱', href: '/research-tools/spectra' },
  { key: 'cd-markers', label: 'CD 分子查询', href: '/research-tools/cd-markers' },
  { key: 'public-tools', label: '公共工具与分析软件', href: '/public-tools' },
];

type ResearchToolsNavProps = {
  active: ResearchToolNavKey;
};

export default function ResearchToolsNav({ active }: ResearchToolsNavProps) {
  return (
    <nav aria-label="研究工具导航" className="mb-6 flex flex-wrap gap-2">
      {TOOL_NAV_ITEMS.map((item) => {
        const isActive = item.key === active;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={isActive ? 'page' : undefined}
            className={`inline-flex min-h-[44px] items-center rounded-brand border px-4 py-2 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
              isActive
                ? uiSurfaces.buttonPrimary
                : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
