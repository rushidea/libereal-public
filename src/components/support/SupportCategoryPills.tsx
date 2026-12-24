import type { ElementType } from 'react';
import type { SupportTab } from '@/components/support/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

type CategoryPill = {
  name: string;
  icon: ElementType;
  count: number;
};

type SupportCategoryPillsProps = {
  activeTab: SupportTab;
  categories: CategoryPill[];
  selectedCategory: string;
  onSelectCategory: (category: string) => void;
};

export default function SupportCategoryPills({
  categories,
  selectedCategory,
  onSelectCategory,
}: SupportCategoryPillsProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {categories.map((cat) => {
        const Icon = cat.icon;
        return (
          <button
            key={cat.name}
            type="button"
            aria-pressed={selectedCategory === cat.name}
            onClick={() => onSelectCategory(cat.name)}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border px-3 py-1.5 text-[length:var(--type-meta)] font-medium transition-colors ${uiSurfaces.focusRing} ${
              selectedCategory === cat.name
                ? uiSurfaces.buttonPrimary
                : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{cat.name}</span>
          </button>
        );
      })}
    </div>
  );
}
