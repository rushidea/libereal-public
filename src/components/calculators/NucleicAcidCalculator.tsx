'use client';

import { useState } from 'react';
import { computeNucleicAcid, type NucleicAcidType } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function NucleicAcidCalculator() {
  const [type, setType] = useState<NucleicAcidType>('dsDNA');
  const [lengthBp, setLengthBp] = useState('1000');
  const [concNg, setConcNg] = useState('50');
  const [a260, setA260] = useState('');
  const [a280, setA280] = useState('');
  const [a230, setA230] = useState('');

  const res = computeNucleicAcid({
    type,
    lengthBp: Number.parseFloat(lengthBp) || 0,
    concNgPerUl: Number.parseFloat(concNg) || 0,
    a260: Number.parseFloat(a260) || undefined,
    a280: Number.parseFloat(a280) || undefined,
    a230: Number.parseFloat(a230) || undefined,
  });

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>核酸换算与 qPCR 拷贝数计算</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>ng/μL ⇄ nM / pmol / 拷贝数（copies/μL），附 OD260 换算与纯度提示。</p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {(['dsDNA', 'ssDNA', 'ssRNA'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setType(t)}
            className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium ${uiSurfaces.focusRing} ${
              type === t ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>长度 (bp / nt)</span>
          <input type="number" inputMode="numeric" value={lengthBp} onChange={(e) => setLengthBp(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>浓度 (ng/μL)</span>
          <input type="number" inputMode="decimal" value={concNg} onChange={(e) => setConcNg(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>分子量</p>
            <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{(res.molecularWeightDa / 1000).toFixed(1)} kDa</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>摩尔浓度</p>
            <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{res.molarityNm.toFixed(2)} nM</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>每微升摩尔量</p>
            <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{res.pmolPerUl.toFixed(4)} pmol/μL</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>拷贝数</p>
            <p className={`mt-1 font-mono font-medium ${uiSurfaces.textInteractive}`}>{res.copiesPerUl > 0 ? res.copiesPerUl.toExponential(2) : '—'} /μL</p>
          </div>
        </div>
        <CopyResultButton
          text={`${type} ${lengthBp} bp, ${concNg} ng/μL = ${res.molarityNm.toFixed(2)} nM (${res.copiesPerUl.toExponential(2)} copies/μL)`}
        />
      </div>

      <div className="space-y-3 border-t border-[var(--brand-color-border)] pt-4">
        <p className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>OD260 吸光度与纯度检查（选填）</p>
        <div className="grid grid-cols-3 gap-2.5">
          <input type="number" inputMode="decimal" step="0.01" placeholder="A260" value={a260} onChange={(e) => setA260(e.target.value)} className={calculatorInputClass} aria-label="A260" />
          <input type="number" inputMode="decimal" step="0.01" placeholder="A280" value={a280} onChange={(e) => setA280(e.target.value)} className={calculatorInputClass} aria-label="A280" />
          <input type="number" inputMode="decimal" step="0.01" placeholder="A230" value={a230} onChange={(e) => setA230(e.target.value)} className={calculatorInputClass} aria-label="A230" />
        </div>
        {res.odConcNgPerUl !== null ? (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm tabular-nums">
            <span className={uiSurfaces.text}>估算浓度：<span className="font-medium">{res.odConcNgPerUl.toFixed(1)} ng/μL</span></span>
            {res.ratio260280 !== null ? <span className={uiSurfaces.text}>A260/280：<span className="font-medium">{res.ratio260280.toFixed(2)}</span></span> : null}
            {res.ratio260230 !== null ? <span className={uiSurfaces.text}>A260/230：<span className="font-medium">{res.ratio260230.toFixed(2)}</span></span> : null}
          </div>
        ) : null}
        {res.purityNote ? <p className={`text-xs ${uiSurfaces.textSecondary}`}>{res.purityNote}</p> : null}
      </div>
    </div>
  );
}
