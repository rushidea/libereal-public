'use client';

import { useState } from 'react';
import { computeAntibodyDilution } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function AntibodyDilutionCalculator() {
  const [stockConc, setStockConc] = useState('1');
  const [mode, setMode] = useState<'ratio' | 'targetUgMl'>('ratio');
  const [ratio, setRatio] = useState('1000');
  const [targetUgMl, setTargetUgMl] = useState('1');
  const [totalVolumeMl, setTotalVolumeMl] = useState('5');
  const [totalStockUl, setTotalStockUl] = useState('100');
  const [aliquotUl, setAliquotUl] = useState('10');

  const res = computeAntibodyDilution({
    stockConcMgMl: Number.parseFloat(stockConc) || 0,
    mode,
    ratio: Number.parseFloat(ratio) || 0,
    targetUgMl: Number.parseFloat(targetUgMl) || 0,
    totalVolumeMl: Number.parseFloat(totalVolumeMl) || 0,
    totalStockUl: Number.parseFloat(totalStockUl) || 0,
    aliquotUl: Number.parseFloat(aliquotUl) || 0,
  });

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>抗体稀释与分装助手</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>支持按稀释比（如 1:1000）或目标浓度（μg/mL）配制工作液，顺手规划小份分装管数。</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setMode('ratio')} className={`min-h-[44px] rounded-brand px-3 text-sm font-medium ${mode === 'ratio' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
          按稀释比 (1:X)
        </button>
        <button type="button" onClick={() => setMode('targetUgMl')} className={`min-h-[44px] rounded-brand px-3 text-sm font-medium ${mode === 'targetUgMl' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
          按目标浓度 (μg/mL)
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>原液浓度 (mg/mL)</span>
          <input type="number" inputMode="decimal" value={stockConc} onChange={(e) => setStockConc(e.target.value)} className={calculatorInputClass} />
        </label>
        {mode === 'ratio' ? (
          <label className="block space-y-1.5">
            <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>稀释倍数 X (1:X)</span>
            <input type="number" inputMode="decimal" value={ratio} onChange={(e) => setRatio(e.target.value)} className={calculatorInputClass} />
          </label>
        ) : (
          <label className="block space-y-1.5">
            <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>目标浓度 (μg/mL)</span>
            <input type="number" inputMode="decimal" value={targetUgMl} onChange={(e) => setTargetUgMl(e.target.value)} className={calculatorInputClass} />
          </label>
        )}
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>工作液总体积 (mL)</span>
          <input type="number" inputMode="decimal" value={totalVolumeMl} onChange={(e) => setTotalVolumeMl(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>吸取抗体原液</p>
            <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{res.antibodyUl.toFixed(2)} μL</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>加入稀释缓冲液</p>
            <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{res.diluentMl.toFixed(3)} mL</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>终工作浓度</p>
            <p className={`mt-1 text-lg font-medium ${uiSurfaces.textInteractive}`}>{res.finalUgMl.toFixed(3)} μg/mL</p>
          </div>
        </div>
        <CopyResultButton text={`吸取抗体 ${res.antibodyUl.toFixed(2)} μL + 稀释液 ${res.diluentMl.toFixed(3)} mL（终浓度 ${res.finalUgMl.toFixed(3)} μg/mL）`} />
      </div>

      <div className="space-y-3 border-t border-[var(--brand-color-border)] pt-4 tabular-nums">
        <p className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>原液分装规划</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className={`text-xs ${uiSurfaces.textTertiary}`}>总原液体积 (μL)</span>
            <input type="number" inputMode="decimal" value={totalStockUl} onChange={(e) => setTotalStockUl(e.target.value)} className={calculatorInputClass} />
          </label>
          <label className="block space-y-1.5">
            <span className={`text-xs ${uiSurfaces.textTertiary}`}>每管分装 (μL)</span>
            <input type="number" inputMode="decimal" value={aliquotUl} onChange={(e) => setAliquotUl(e.target.value)} className={calculatorInputClass} />
          </label>
        </div>
        <p className={`text-sm ${uiSurfaces.text}`}>
          可分装为 <span className="font-medium">{res.aliquotCount} 管</span>
          {res.aliquotRemainderUl > 0 ? `，余 ${res.aliquotRemainderUl.toFixed(1)} μL` : ''}
        </p>
      </div>
    </div>
  );
}
