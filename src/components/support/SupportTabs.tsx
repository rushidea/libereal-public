import type { SupportTab } from '@/components/support/types';
import { uiSurfaces } from '@/lib/ui-surfaces';

type SupportTabsProps = {
  activeTab: SupportTab;
  onTabChange: (tab: SupportTab) => void;
};

export default function SupportTabs({
  activeTab,
  onTabChange,
}: SupportTabsProps) {
  const tabClass = (tab: SupportTab) =>
    `min-h-[44px] rounded-brand border px-4 py-2 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
      activeTab === tab
        ? uiSurfaces.buttonPrimary
        : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text)]`
    }`;

  return (
    <div className="mb-4 flex flex-wrap gap-2">
      <button
        onClick={() => onTabChange('protocols')}
        className={tabClass('protocols')}
      >
        实验方案
      </button>
      <button
        onClick={() => onTabChange('buffers')}
        className={tabClass('buffers')}
      >
        缓冲液配制
      </button>
      <button
        onClick={() => onTabChange('faqs')}
        className={tabClass('faqs')}
      >
        常见问题
      </button>
      <button
        onClick={() => onTabChange('calculators')}
        className={tabClass('calculators')}
      >
        计算工具
      </button>
      <button
        onClick={() => onTabChange('spectra')}
        className={tabClass('spectra')}
      >
        荧光光谱
      </button>
      <button
        onClick={() => onTabChange('cd-markers')}
        className={tabClass('cd-markers')}
      >
        CD 分子
      </button>
    </div>
  );
}
