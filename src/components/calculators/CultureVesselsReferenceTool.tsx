'use client';

import { useState } from 'react';
import { CULTURE_VESSELS } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function CultureVesselsReferenceTool() {
  const [fromId, setFromId] = useState('6-well');
  const [toId, setToId] = useState('96-well');

  const fromVessel = CULTURE_VESSELS.find((v) => v.id === fromId) ?? CULTURE_VESSELS[5];
  const toVessel = CULTURE_VESSELS.find((v) => v.id === toId) ?? CULTURE_VESSELS[1];
  const areaRatio = fromVessel.areaCm2 > 0 ? toVessel.areaCm2 / fromVessel.areaCm2 : 1;

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>常见细胞培养容器参数速查 & 面积换算</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>快速查询 6–384 孔板、培养皿、培养瓶的底面积、液量、胰酶用量与满融合细胞数。</p>
      </div>

      <div className={`${calculatorSubPanelClass} space-y-3 p-4`}>
        <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>快速按底面积比例换算</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select value={fromId} onChange={(e) => setFromId(e.target.value)} aria-label="来源容器" className={calculatorInputClass}>
            {CULTURE_VESSELS.map((v) => (
              <option key={v.id} value={v.id}>{v.label} ({v.areaCm2} cm²)</option>
            ))}
          </select>
          <select value={toId} onChange={(e) => setToId(e.target.value)} aria-label="目标容器" className={calculatorInputClass}>
            {CULTURE_VESSELS.map((v) => (
              <option key={v.id} value={v.id}>{v.label} ({v.areaCm2} cm²)</option>
            ))}
          </select>
        </div>
        <p className={`text-sm tabular-nums ${uiSurfaces.text}`}>
          从 <span className="font-medium">{fromVessel.label}</span> 换算到 <span className="font-medium">{toVessel.label}</span>，细胞数与试剂用量系数约为{' '}
          <span className={`font-mono font-medium ${uiSurfaces.textInteractive}`}>{areaRatio.toFixed(3)}×</span>
          （反过来约为 <span className="font-mono font-medium">{(1 / areaRatio).toFixed(2)}×</span>）。
        </p>
      </div>

      <div className="space-y-2.5 sm:hidden">
        {CULTURE_VESSELS.map((v) => (
          <article key={v.id} className="rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] p-3.5 tabular-nums">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className={`text-sm font-medium ${uiSurfaces.titleText}`}>{v.label}</h4>
              <span className={`font-mono text-xs ${uiSurfaces.textInteractive}`}>{v.areaCm2} cm²</span>
            </div>
            <p className={`mt-1.5 text-xs ${uiSurfaces.textSecondary}`}>
              培养液 {v.mediaMl} mL · 胰酶 {v.trypsinMl} mL
            </p>
            <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>
              接种 {v.seedingCells} · 满融合约 {v.confluentCells}
            </p>
          </article>
        ))}
      </div>

      <div className="hidden overflow-x-auto rounded-brand border border-[var(--surface-border)] sm:block">
        <table className="min-w-full border-collapse text-left text-sm tabular-nums">
          <thead className="bg-[var(--brand-color-bg-subtle)]">
            <tr>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>容器规格</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>底面积 (cm²)</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>推荐液量 (mL)</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>胰酶用量 (mL)</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>推荐接种数</th>
              <th className={`border-b border-[var(--brand-color-border)] px-3 py-2.5 font-medium ${uiSurfaces.text}`}>满融合细胞数</th>
            </tr>
          </thead>
          <tbody>
            {CULTURE_VESSELS.map((v) => (
              <tr key={v.id} className="border-b border-[var(--brand-color-border-secondary)] last:border-b-0">
                <td className={`px-3 py-2 font-medium ${uiSurfaces.text}`}>{v.label}</td>
                <td className={`px-3 py-2 font-mono ${uiSurfaces.text}`}>{v.areaCm2}</td>
                <td className={`px-3 py-2 font-mono ${uiSurfaces.textSecondary}`}>{v.mediaMl}</td>
                <td className={`px-3 py-2 font-mono ${uiSurfaces.textSecondary}`}>{v.trypsinMl}</td>
                <td className={`px-3 py-2 ${uiSurfaces.textSecondary}`}>{v.seedingCells}</td>
                <td className={`px-3 py-2 ${uiSurfaces.textSecondary}`}>{v.confluentCells}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
