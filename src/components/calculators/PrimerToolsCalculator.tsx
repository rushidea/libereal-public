'use client';

import { useState } from 'react';
import { analyzePrimer } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass, calculatorTextareaClass } from './fieldClasses';

export default function PrimerToolsCalculator() {
  const [seq, setSeq] = useState('ATGGTGAGCAAGGGCGAGGAG');
  const [saltMm, setSaltMm] = useState('50');

  const res = analyzePrimer(seq, Number.parseFloat(saltMm) || 50);

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>PCR 引物分析（Tm / GC% / 反向互补）</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>粘贴 5&apos;→3&apos; 引物序列，快速计算长度、GC 含量、退火温度与反向互补序列。</p>
      </div>

      <label className="block space-y-1.5">
        <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>引物序列 (5&apos;→3&apos;)</span>
        <textarea
          rows={3}
          value={seq}
          onChange={(e) => setSeq(e.target.value)}
          placeholder="粘贴 A/T/C/G 序列，自动忽略空格与换行"
          className={calculatorTextareaClass}
        />
      </label>

      <label className="block max-w-[200px] space-y-1.5">
        <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>Na⁺ 盐浓度 (mM)</span>
        <input type="number" inputMode="decimal" value={saltMm} onChange={(e) => setSaltMm(e.target.value)} className={calculatorInputClass} />
      </label>

      {res.length > 0 ? (
        <div className={`${calculatorSubPanelClass} space-y-4 p-4 tabular-nums`}>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>序列长度</p>
              <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{res.length} nt</p>
            </div>
            <div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>GC 含量</p>
              <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{res.gcPercent.toFixed(1)}%</p>
            </div>
            <div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>盐校正 Tm</p>
              <p className={`mt-1 text-lg font-medium ${uiSurfaces.textInteractive}`}>{res.tmSaltAdjusted.toFixed(1)} °C</p>
            </div>
            <div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>Wallace Tm</p>
              <p className={`mt-1 text-lg font-medium ${uiSurfaces.textSecondary}`}>{res.tmWallace.toFixed(1)} °C</p>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-[var(--brand-color-border)] pt-3">
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>反向互补序列 (5&apos;→3&apos;)</p>
            <p className={`break-all rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-3 py-2 font-mono text-sm ${uiSurfaces.text}`}>
              {res.reverseComplement}
            </p>
            <CopyResultButton text={res.reverseComplement} label="复制反向互补序列" />
          </div>

          {res.warnings.length > 0 ? (
            <ul className="space-y-1 text-xs text-[var(--brand-color-warning-text)]">
              {res.warnings.map((w) => (
                <li key={w}>• {w}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[var(--brand-color-text-interactive)]">• 长度、GC 含量与连续碱基指标均在常规推荐范围内。</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
