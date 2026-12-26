import { Search, X } from 'lucide-react';
import type { SupportTab } from '@/components/support/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

function getSearchPlaceholder(activeTab: SupportTab) {
  switch (activeTab) {
    case 'protocols':
      return '搜索实验方案...';
    case 'buffers':
      return '搜索缓冲液配方...';
    case 'faqs':
      return '搜索常见问题...';
    case 'cd-markers':
      return '搜索 CD 分子编号或别名...';
    default:
      return '搜索...';
  }
}

type SupportSearchBarProps = {
  activeTab: SupportTab;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
};

export default function SupportSearchBar({
  activeTab,
  searchQuery,
  onSearchQueryChange,
}: SupportSearchBarProps) {
  return (
    <div className="relative w-full lg:w-72 lg:shrink-0">
      <Search size={16} className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${uiSurfaces.textSecondary}`} />
      <input
        type="text"
        value={searchQuery}
        onChange={(e) => onSearchQueryChange(e.target.value)}
        placeholder={getSearchPlaceholder(activeTab)}
        className={`min-h-[44px] w-full rounded-brand py-2 pl-9 pr-10 text-base sm:text-[length:var(--type-meta)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
      />
      {searchQuery ? (
        <button
          type="button"
          aria-label="清除搜索"
          onClick={() => onSearchQueryChange('')}
          className={`absolute right-1 top-1/2 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-brand ${uiSurfaces.textSecondary} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          <X size={15} />
        </button>
      ) : null}
    </div>
  );
}
