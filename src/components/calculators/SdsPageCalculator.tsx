'use client';

import { useState } from 'react';
import { computeSdsPageRecipe, type ResolvingPercent } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass } from './fieldClasses';

const PERCENTS: readonly ResolvingPercent[] = [6, 8, 10, 12, 15];

export default function SdsPageCalculator() {
  const [pct, setPct] = useState<ResolvingPercent>(10);
  const [resolvingMl, setResolvingMl] = useState('10');
  const [stackingMl, setStackingMl] = useState('4');

  const recipe = computeSdsPageRecipe(
    pct,
    Number.parseFloat(resolvingMl) || 0,
    Number.parseFloat(stackingMl) || 0,
  );

  const applyGels = (count: number, perGelRes: number, perGelStack: number) => {
    setResolvingMl(String(count * perGelRes));
    setStackingMl(String(count * perGelStack));
  };

  const copyText = [
    `【${pct}% 分离胶 ${resolvingMl} mL】`,
    ...recipe.resolving.map((r) => `- ${r.name}: ${r.unit === 'mL' ? r.amount.toFixed(2) : r.amount.toFixed(0)} ${r.unit}`),
    `【5% 浓缩胶 ${stackingMl} mL】`,
    ...recipe.stacking.map((r) => `- ${r.name}: ${r.unit === 'mL' ? r.amount.toFixed(2) : r.amount.toFixed(0)} ${r.unit}`),
  ].join('\n');

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>SDS-PAGE 凝胶配制计算器</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>选择分离胶浓度与总配制体积，自动列出分离胶与 5% 浓缩胶精确加样量。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {PERCENTS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPct(p)}
            className={`min-h-[44px] min-w-[56px] rounded-brand px-3 text-[length:var(--type-button)] font-medium tabular-nums ${uiSurfaces.focusRing} ${
              pct === p ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
            }`}
          >
            {p}%
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => applyGels(1, 5, 2)} className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}>1 块 (1.0 mm)</button>
        <button type="button" onClick={() => applyGels(2, 5, 2)} className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}>2 块 (1.0 mm)</button>
        <button type="button" onClick={() => applyGels(2, 7.5, 3)} className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}>2 块 (1.5 mm)</button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>分离胶总体积 (mL)</span>
          <input type="number" inputMode="decimal" value={resolvingMl} onChange={(e) => setResolvingMl(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>浓缩胶总体积 (mL)</span>
          <input type="number" inputMode="decimal" value={stackingMl} onChange={(e) => setStackingMl(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-4">
          <h4 className={`mb-2.5 border-b border-[var(--brand-color-border)] pb-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            {pct}% 分离胶（{resolvingMl} mL）
          </h4>
          <ul className="space-y-1.5 text-sm tabular-nums">
            {recipe.resolving.map((r) => (
              <li key={r.name} className="flex items-center justify-between gap-2">
                <span className={uiSurfaces.textSecondary}>{r.name}</span>
                <span className={`font-mono font-medium ${uiSurfaces.text}`}>
                  {r.unit === 'mL' ? r.amount.toFixed(2) : r.amount.toFixed(0)} {r.unit}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-muted)] p-4">
          <h4 className={`mb-2.5 border-b border-[var(--brand-color-border)] pb-2 text-sm font-medium ${uiSurfaces.titleText}`}>
            5% 浓缩胶（{stackingMl} mL）
          </h4>
          <ul className="space-y-1.5 text-sm tabular-nums">
            {recipe.stacking.map((r) => (
              <li key={r.name} className="flex items-center justify-between gap-2">
                <span className={uiSurfaces.textSecondary}>{r.name}</span>
                <span className={`font-mono font-medium ${uiSurfaces.text}`}>
                  {r.unit === 'mL' ? r.amount.toFixed(2) : r.amount.toFixed(0)} {r.unit}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <CopyResultButton text={copyText} label="复制配胶配方" />
    </div>
  );
}
