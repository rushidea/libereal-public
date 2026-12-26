'use client';

import { useState } from 'react';
import { computeLigationInsertNg } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

const RATIOS = [1, 2, 3, 5, 7] as const;

export default function LigationCalculator() {
  const [vectorKb, setVectorKb] = useState('5.4');
  const [vectorNg, setVectorNg] = useState('50');
  const [insertBp, setInsertBp] = useState('1200');
  const [ratio, setRatio] = useState('3');

  const insertNg = computeLigationInsertNg({
    vectorKb: Number.parseFloat(vectorKb) || 0,
    vectorNg: Number.parseFloat(vectorNg) || 0,
    insertBp: Number.parseFloat(insertBp) || 0,
    molarRatio: Number.parseFloat(ratio) || 0,
  });

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>载体-插入片段连接比例（Ligation / Gibson）</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>按载体长度、载体用量和目标摩尔比，快速计算插入片段所需 ng 数。</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>载体长度 (kb)</span>
          <input type="number" inputMode="decimal" step="0.1" value={vectorKb} onChange={(e) => setVectorKb(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>载体用量 (ng)</span>
          <input type="number" inputMode="decimal" value={vectorNg} onChange={(e) => setVectorNg(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>插入片段长度 (bp)</span>
          <input type="number" inputMode="numeric" value={insertBp} onChange={(e) => setInsertBp(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className="space-y-2">
        <p className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>插入片段 : 载体 摩尔比</p>
        <div className="flex flex-wrap gap-2">
          {RATIOS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRatio(String(r))}
              className={`min-h-[44px] rounded-brand px-4 text-[length:var(--type-button)] font-medium tabular-nums ${uiSurfaces.focusRing} ${
                ratio === String(r) ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
              }`}
            >
              {r}:1
            </button>
          ))}
        </div>
      </div>

      <div className={`${calculatorSubPanelClass} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between tabular-nums`}>
        <div>
          <p className={`text-xs ${uiSurfaces.textSecondary}`}>所需插入片段质量（摩尔比 {ratio}:1）</p>
          <p className={`mt-1 text-2xl font-medium ${uiSurfaces.titleText}`}>
            {insertNg.toFixed(1)} <span className={`text-sm font-normal ${uiSurfaces.textSecondary}`}>ng</span>
          </p>
        </div>
        <CopyResultButton text={`载体 ${vectorKb} kb (${vectorNg} ng) + 插入片段 ${insertBp} bp (${ratio}:1) → 需插入片段 ${insertNg.toFixed(1)} ng`} />
      </div>
    </div>
  );
}
