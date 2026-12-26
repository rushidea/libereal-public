'use client';

import { useState } from 'react';
import {
  analyzeProteinSequence,
  PROTEIN_MW_PRESETS,
  proteinMassToMolar,
  proteinMolarToMass,
} from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass, calculatorTextareaClass } from './fieldClasses';

export default function ProteinCalculator() {
  const [tab, setTab] = useState<'conc' | 'seq'>('conc');
  const [mwKda, setMwKda] = useState('150');
  const [mode, setMode] = useState<'mass-to-molar' | 'molar-to-mass'>('mass-to-molar');
  const [mgMl, setMgMl] = useState('1');
  const [uM, setUM] = useState('10');
  const [seq, setSeq] = useState('MVSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLTLKFICTTGKLPVPWPTLVTTLTYGVQCFSRYPDHMKQHDFFKSAMPEGYVQERTIFFKDDGNYKTRAEVKFEGDTLVNRIELKGIDFKEDGNILGHKLEYNYNSHNVYIMADKQKNGIKVNFKIRHNIEDGSVQLADHYQQNTPIGDGPVLLPDNHYLSTQSALSKDPNEKRDHMVLLEFVTAAGITLGMDELYK');

  const mw = Number.parseFloat(mwKda) || 0;
  const converted =
    mode === 'mass-to-molar'
      ? proteinMassToMolar(Number.parseFloat(mgMl) || 0, mw)
      : proteinMolarToMass(Number.parseFloat(uM) || 0, mw);

  const stats = analyzeProteinSequence(seq);

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>蛋白浓度换算与序列性质估算</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>mg/mL ⇄ μM 双向换算（内置 IgG/BSA 预设）及氨基酸序列理论 MW、pI 与 A280。</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setTab('conc')} className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium ${tab === 'conc' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
          mg/mL ⇄ μM
        </button>
        <button type="button" onClick={() => setTab('seq')} className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium ${tab === 'seq' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
          序列 MW / pI / A280
        </button>
      </div>

      {tab === 'conc' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {PROTEIN_MW_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setMwKda(String(p.mwKda))}
                className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`}
              >
                {p.label} ({p.mwKda} kDa)
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMode('mass-to-molar')} className={`min-h-[44px] rounded-brand px-3 text-xs font-medium ${mode === 'mass-to-molar' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
              mg/mL → μM
            </button>
            <button type="button" onClick={() => setMode('molar-to-mass')} className={`min-h-[44px] rounded-brand px-3 text-xs font-medium ${mode === 'molar-to-mass' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary}`}>
              μM → mg/mL
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>蛋白分子量 (kDa)</span>
              <input type="number" inputMode="decimal" value={mwKda} onChange={(e) => setMwKda(e.target.value)} className={calculatorInputClass} />
            </label>
            {mode === 'mass-to-molar' ? (
              <label className="block space-y-1.5">
                <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>质量浓度 (mg/mL)</span>
                <input type="number" inputMode="decimal" value={mgMl} onChange={(e) => setMgMl(e.target.value)} className={calculatorInputClass} />
              </label>
            ) : (
              <label className="block space-y-1.5">
                <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>摩尔浓度 (μM)</span>
                <input type="number" inputMode="decimal" value={uM} onChange={(e) => setUM(e.target.value)} className={calculatorInputClass} />
              </label>
            )}
          </div>

          <div className={`${calculatorSubPanelClass} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between tabular-nums`}>
            <div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>{mode === 'mass-to-molar' ? '对应摩尔浓度' : '对应质量浓度'}</p>
              <p className={`mt-1 text-2xl font-medium ${uiSurfaces.titleText}`}>
                {converted.toFixed(mode === 'mass-to-molar' ? 2 : 4)}{' '}
                <span className={`text-sm font-normal ${uiSurfaces.textSecondary}`}>{mode === 'mass-to-molar' ? 'μM' : 'mg/mL'}</span>
              </p>
            </div>
            <CopyResultButton
              text={
                mode === 'mass-to-molar'
                  ? `${mwKda} kDa 蛋白：${mgMl} mg/mL = ${converted.toFixed(2)} μM`
                  : `${mwKda} kDa 蛋白：${uM} μM = ${converted.toFixed(4)} mg/mL`
              }
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>氨基酸序列（单字母，自动忽略空格/换行）</span>
            <textarea rows={4} value={seq} onChange={(e) => setSeq(e.target.value)} className={calculatorTextareaClass} />
          </label>
          {stats.length > 0 ? (
            <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>氨基酸数</p>
                  <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{stats.length} aa</p>
                </div>
                <div>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>理论分子量</p>
                  <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{stats.molecularWeightKda.toFixed(2)} kDa</p>
                </div>
                <div>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>理论等电点 pI</p>
                  <p className={`mt-1 font-medium ${uiSurfaces.textInteractive}`}>{stats.theoreticalPi.toFixed(2)}</p>
                </div>
                <div>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>ε280 (还原 / 氧化)</p>
                  <p className={`mt-1 font-mono text-sm font-medium ${uiSurfaces.text}`}>
                    {stats.extinctionReduced.toLocaleString()} / {stats.extinctionOxidized.toLocaleString()}
                  </p>
                </div>
              </div>
              <p className={`text-xs ${uiSurfaces.textSecondary}`}>
                Abs 0.1% (1 mg/mL, 1 cm)：还原态 {stats.abs01PercentReduced.toFixed(3)} / 氧化态 {stats.abs01PercentOxidized.toFixed(3)}
              </p>
              <CopyResultButton
                text={`长度 ${stats.length} aa | MW ${stats.molecularWeightKda.toFixed(2)} kDa | pI ${stats.theoreticalPi.toFixed(2)} | ε280 ${stats.extinctionReduced} (还原)`}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
