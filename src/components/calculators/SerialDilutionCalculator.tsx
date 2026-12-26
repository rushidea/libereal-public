'use client';

import { useState } from 'react';
import { computeSerialDilution } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

function fmtConc(n: number) {
  if (n >= 100) return n.toFixed(1);
  if (n >= 1) return n.toFixed(2);
  if (n >= 0.01) return n.toFixed(4);
  return n.toExponential(2);
}

export default function SerialDilutionCalculator() {
  const [startConc, setStartConc] = useState('1000');
  const [unit, setUnit] = useState('pg/mL');
  const [factor, setFactor] = useState('2');
  const [steps, setSteps] = useState('8');
  const [finalVolumeUl, setFinalVolumeUl] = useState('100');
  const [replicates, setReplicates] = useState('2');
  const [overagePct, setOveragePct] = useState('10');

  const res = computeSerialDilution({
    startConc: Number.parseFloat(startConc) || 0,
    factor: Number.parseFloat(factor) || 0,
    steps: Number.parseInt(steps, 10) || 0,
    finalVolumeUl: Number.parseFloat(finalVolumeUl) || 0,
    replicates: Number.parseInt(replicates, 10) || 0,
    overagePct: Number.parseFloat(overagePct) || 0,
  });

  const copyText = res.rows
    .map((r) => `${r.label}: ${fmtConc(r.targetConc)} ${unit} | 取上一管 ${r.transferUl.toFixed(1)} μL + 稀释液 ${r.diluentUl.toFixed(1)} μL`)
    .join('\n');

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>梯度 / 系列稀释规划器</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>适用 ELISA 标准品、IC50 药敏与抗体滴定，自动计算传递留量与复孔富余。</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>起始浓度</span>
          <input type="number" inputMode="decimal" value={startConc} onChange={(e) => setStartConc(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>浓度单位</span>
          <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>稀释倍数 (×)</span>
          <input type="number" inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>梯度管数</span>
          <input type="number" inputMode="numeric" value={steps} onChange={(e) => setSteps(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>每孔体积 (μL)</span>
          <input type="number" inputMode="decimal" value={finalVolumeUl} onChange={(e) => setFinalVolumeUl(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>复孔数 / 富余%</span>
          <div className="grid grid-cols-2 gap-1.5">
            <input type="number" inputMode="numeric" value={replicates} onChange={(e) => setReplicates(e.target.value)} className={calculatorInputClass} aria-label="复孔数" />
            <input type="number" inputMode="decimal" value={overagePct} onChange={(e) => setOveragePct(e.target.value)} className={calculatorInputClass} aria-label="富余百分比" />
          </div>
        </label>
      </div>

      <div className={`${calculatorSubPanelClass} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div className="grid grid-cols-2 gap-4 text-sm tabular-nums">
          <div>
            <span className={`block text-xs ${uiSurfaces.textSecondary}`}>S1 起始液需配</span>
            <span className={`font-medium ${uiSurfaces.titleText}`}>{res.stockNeededUl.toFixed(1)} μL</span>
          </div>
          <div>
            <span className={`block text-xs ${uiSurfaces.textSecondary}`}>稀释液总用量</span>
            <span className={`font-medium ${uiSurfaces.titleText}`}>{(res.totalDiluentUl / 1000).toFixed(2)} mL</span>
          </div>
        </div>
        <CopyResultButton text={copyText} />
      </div>

      {res.rows.length > 0 ? (
        <>
          <div className="space-y-2 sm:hidden">
            {res.rows.map((r) => (
              <div key={r.step} className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3 tabular-nums">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`font-medium ${uiSurfaces.titleText}`}>{r.label}</span>
                  <span className={`font-mono text-sm ${uiSurfaces.textInteractive}`}>{fmtConc(r.targetConc)} {unit}</span>
                </div>
                <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
                  {r.step === 1
                    ? `直接配制起始液 ${r.prepareTotalUl.toFixed(1)} μL`
                    : `取上一管 ${r.transferUl.toFixed(1)} μL + 稀释液 ${r.diluentUl.toFixed(1)} μL`}
                </p>
              </div>
            ))}
          </div>

          <div className="hidden overflow-x-auto rounded-brand border border-[var(--surface-border)] sm:block">
            <table className="min-w-full border-collapse text-left text-sm tabular-nums">
              <thead className="bg-[var(--brand-color-bg-subtle)]">
                <tr>
                  <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>梯度</th>
                  <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>目标浓度</th>
                  <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>吸取上一管 (μL)</th>
                  <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>加入稀释液 (μL)</th>
                  <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>管内配制量 (μL)</th>
                </tr>
              </thead>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.step} className="border-b border-[var(--brand-color-border-secondary)] last:border-b-0">
                    <td className={`px-3 py-2 font-medium ${uiSurfaces.text}`}>{r.label}</td>
                    <td className={`px-3 py-2 font-mono ${uiSurfaces.textInteractive}`}>{fmtConc(r.targetConc)} {unit}</td>
                    <td className={`px-3 py-2 font-mono ${uiSurfaces.text}`}>{r.step === 1 ? '起始液' : r.transferUl.toFixed(1)}</td>
                    <td className={`px-3 py-2 font-mono ${uiSurfaces.text}`}>{r.step === 1 ? '—' : r.diluentUl.toFixed(1)}</td>
                    <td className={`px-3 py-2 font-mono ${uiSurfaces.textSecondary}`}>{r.prepareTotalUl.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
