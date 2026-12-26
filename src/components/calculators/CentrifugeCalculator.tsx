'use client';

import { useState } from 'react';
import { rcfToRpm, ROTOR_PRESETS, rpmToRcf } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function CentrifugeCalculator() {
  const [radiusCm, setRadiusCm] = useState('8.4');
  const [mode, setMode] = useState<'rpm-to-rcf' | 'rcf-to-rpm'>('rpm-to-rcf');
  const [rpm, setRpm] = useState('12000');
  const [rcf, setRcf] = useState('13500');

  const r = Number.parseFloat(radiusCm) || 0;
  const result = mode === 'rpm-to-rcf' ? rpmToRcf(Number.parseFloat(rpm) || 0, r) : rcfToRpm(Number.parseFloat(rcf) || 0, r);
  const summaryText =
    mode === 'rpm-to-rcf'
      ? `转子半径 ${r} cm：${rpm} RPM = ${result.toFixed(0)} ×g`
      : `转子半径 ${r} cm：${rcf} ×g = ${result.toFixed(0)} RPM`;

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>离心转速换算（RPM ↔ RCF / ×g）</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>公式：RCF = 1.118 × 10⁻⁵ × r(cm) × RPM²</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMode('rpm-to-rcf')}
          className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            mode === 'rpm-to-rcf' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
          }`}
        >
          RPM → ×g
        </button>
        <button
          type="button"
          onClick={() => setMode('rcf-to-rpm')}
          className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
            mode === 'rcf-to-rpm' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
          }`}
        >
          ×g → RPM
        </button>
      </div>

      <div className="space-y-2">
        <p className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>常见转子半径快捷选择</p>
        <div className="flex flex-wrap gap-2">
          {ROTOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setRadiusCm(String(preset.radiusCm))}
              className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium transition-colors ${uiSurfaces.focusRing} ${
                radiusCm === String(preset.radiusCm)
                  ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                  : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
              }`}
            >
              {preset.label} ({preset.radiusCm} cm)
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>转子半径 r (cm)</span>
          <input
            type="number"
            inputMode="decimal"
            step="0.1"
            value={radiusCm}
            onChange={(e) => setRadiusCm(e.target.value)}
            className={calculatorInputClass}
          />
        </label>

        {mode === 'rpm-to-rcf' ? (
          <label className="block space-y-1.5">
            <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>转速 (RPM)</span>
            <input
              type="number"
              inputMode="numeric"
              value={rpm}
              onChange={(e) => setRpm(e.target.value)}
              className={calculatorInputClass}
            />
          </label>
        ) : (
          <label className="block space-y-1.5">
            <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>相对离心力 (RCF / ×g)</span>
            <input
              type="number"
              inputMode="decimal"
              value={rcf}
              onChange={(e) => setRcf(e.target.value)}
              className={calculatorInputClass}
            />
          </label>
        )}
      </div>

      <div className={`${calculatorSubPanelClass} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
        <div>
          <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>
            {mode === 'rpm-to-rcf' ? '对应相对离心力 (RCF)' : '对应转速 (RPM)'}
          </p>
          <p className={`mt-1 text-2xl font-medium tabular-nums ${uiSurfaces.titleText}`}>
            {result > 0 ? result.toLocaleString('en-US', { maximumFractionDigits: 0 }) : '—'}{' '}
            <span className={`text-sm font-normal ${uiSurfaces.textSecondary}`}>
              {mode === 'rpm-to-rcf' ? '×g' : 'RPM'}
            </span>
          </p>
        </div>
        <CopyResultButton text={summaryText} />
      </div>
    </div>
  );
}
