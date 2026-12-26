'use client';

import { useState } from 'react';
import { ANTIBIOTICS_REFERENCE, computeAntibioticAddUl } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { calculatorInputClass, calculatorPanelClass } from './fieldClasses';

export default function AntibioticsReferenceTool() {
  const [system, setSystem] = useState<'全部' | '细菌' | '哺乳动物'>('全部');
  const [mediaMl, setMediaMl] = useState('100');

  const ml = Number.parseFloat(mediaMl) || 0;
  const rows = ANTIBIOTICS_REFERENCE.filter((item) => {
    if (system === '全部') return true;
    return item.system === system || item.system === '双用';
  });

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>常用抗生素母液 & 工作浓度速查</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>输入目标培养基体积，自动算出各抗生素母液需加入微升数。</p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {(['全部', '细菌', '哺乳动物'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSystem(s)}
              className={`min-h-[44px] rounded-brand px-4 text-sm font-medium ${system === s ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}
            >
              {s}
            </button>
          ))}
        </div>
        <label className="block w-full space-y-1 sm:w-48">
          <span className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>目标培养基体积 (mL)</span>
          <input type="number" inputMode="decimal" value={mediaMl} onChange={(e) => setMediaMl(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className="space-y-2.5 sm:hidden">
        {rows.map((item) => {
          const addUl = computeAntibioticAddUl(item.stockConcMgMl, item.defaultWorkingUgMl, ml);
          return (
            <article key={item.name} className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3.5 tabular-nums">
              <div className="flex items-start justify-between gap-2">
                <h4 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{item.name}</h4>
                <span className={`shrink-0 rounded-brand-sm border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] px-2 py-0.5 text-[11px] font-medium ${uiSurfaces.textSecondary}`}>
                  {item.system}
                </span>
              </div>
              <p className={`mt-1.5 text-xs ${uiSurfaces.textSecondary}`}>
                母液 {item.stockConcMgMl} mg/mL · 工作浓度 {item.workingConcRange}
              </p>
              <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
                溶剂：{item.solvent} · 保存：{item.storage}
              </p>
              <p className={`mt-2 text-sm font-medium ${uiSurfaces.textInteractive}`}>
                配 {ml} mL 需加：{addUl.toFixed(1)} μL（按 {item.defaultWorkingUgMl} μg/mL）
              </p>
            </article>
          );
        })}
      </div>

      <div className="hidden overflow-x-auto rounded-brand border border-[var(--surface-border)] sm:block">
        <table className="min-w-full border-collapse text-left text-sm tabular-nums">
          <thead className="bg-[var(--brand-color-bg-subtle)]">
            <tr>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>抗生素</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>体系</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>常用母液</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>工作浓度范围</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>溶剂 / 保存</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>配 {ml} mL 需加</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => {
              const addUl = computeAntibioticAddUl(item.stockConcMgMl, item.defaultWorkingUgMl, ml);
              return (
                <tr key={item.name} className="border-b border-[var(--brand-color-border-secondary)] last:border-b-0">
                  <td className={`px-3 py-2.5 font-medium ${uiSurfaces.text}`}>{item.name}</td>
                  <td className={`px-3 py-2.5 ${uiSurfaces.textSecondary}`}>{item.system}</td>
                  <td className={`px-3 py-2.5 font-mono ${uiSurfaces.text}`}>{item.stockConcMgMl} mg/mL</td>
                  <td className={`px-3 py-2.5 ${uiSurfaces.textSecondary}`}>{item.workingConcRange}</td>
                  <td className={`px-3 py-2.5 text-xs ${uiSurfaces.textSecondary}`}>{item.solvent} / {item.storage}</td>
                  <td className={`px-3 py-2.5 font-mono font-medium ${uiSurfaces.textInteractive}`}>{addUl.toFixed(1)} μL</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
