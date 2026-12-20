'use client';

import { LineChart } from 'lucide-react';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';
import ElisaCurveCalculator from '@/components/calculators/ElisaCurveCalculator';

type SceneElisaCalculatorProps = {
  theme: SceneTheme;
  guide: NonNullable<SceneUiCopy['calculatorGuide']>;
};

export default function SceneElisaCalculator({ guide }: SceneElisaCalculatorProps) {
  return (
    <section className={`mb-8 p-4 sm:p-5 ${sceneSurfaceClasses.section}`}>
      <div className="mb-4 flex items-center gap-2">
        <LineChart className="h-5 w-5 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
        <h2
          className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
        >
          {guide.sectionTitle}
        </h2>
      </div>
      <ElisaCurveCalculator
        guideTitle={guide.title}
        guideItems={guide.items}
        toolTitle={guide.toolTitle}
        toolSummary={guide.toolSummary}
      />
    </section>
  );
}
