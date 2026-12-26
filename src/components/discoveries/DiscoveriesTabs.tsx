import Link from 'next/link';
import { uiSurfaces } from '@/lib/ui-surfaces';

export type DiscoveriesTab = 'articles' | 'journals';

const TABS: { id: DiscoveriesTab | 'trends'; label: string; href: string }[] = [
  { id: 'articles', label: '服务号文章', href: '/discoveries' },
  { id: 'journals', label: '期刊论文', href: '/discoveries?tab=journals' },
  { id: 'trends', label: '研究热点', href: '/research/trends' },
];

export default function DiscoveriesTabs({ active }: { active: DiscoveriesTab }) {
  return (
    <div className="mb-6 flex flex-wrap gap-1 border-b border-[var(--brand-color-border)]" role="tablist" aria-label="发现内容分类">
      {TABS.map((tab) => {
        const isActive = tab.id === active;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            role="tab"
            aria-selected={isActive}
            className={`-mb-px inline-flex min-h-[44px] items-center border-b-2 px-4 py-2 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
              isActive
                ? 'border-[var(--brand-color-primary)] text-[var(--brand-color-text-interactive)]'
                : `border-transparent ${uiSurfaces.textSecondary} hover:border-[var(--brand-color-border-hover)] hover:text-[var(--brand-color-text)]`
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
