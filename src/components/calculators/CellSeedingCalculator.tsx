'use client';

import { useState } from 'react';
import { computeCellSeeding, computeHemocytometer, CULTURE_VESSELS } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

const SEEDING_VESSELS = CULTURE_VESSELS.slice(0, 9);

export default function CellSeedingCalculator() {
  const [tab, setTab] = useState<'count' | 'seed'>('count');

  // Hemocytometer state
  const [squares, setSquares] = useState(['42', '38', '45', '41']);
  const [deadSquares, setDeadSquares] = useState(['', '', '', '']);
  const [dilution, setDilution] = useState('2');
  const [totalVolMl, setTotalVolMl] = useState('5');

  // Seeding state
  const [stockExp5, setStockExp5] = useState('10'); // ×10^5 cells/mL
  const [targetExp4, setTargetExp4] = useState('20'); // ×10^4 cells/well
  const [wellCount, setWellCount] = useState('6');
  const [volPerWell, setVolPerWell] = useState('2');
  const [overagePct, setOveragePct] = useState('10');

  const countRes = computeHemocytometer({
    counts: squares.map((v) => Number.parseFloat(v)).filter((n) => Number.isFinite(n)),
    deadCounts: deadSquares.some((v) => v.trim() !== '')
      ? deadSquares.map((v) => Number.parseFloat(v)).filter((n) => Number.isFinite(n))
      : undefined,
    dilutionFactor: Number.parseFloat(dilution) || 0,
    totalVolumeMl: Number.parseFloat(totalVolMl) || 0,
  });

  const seedRes = computeCellSeeding({
    stockCellsPerMl: (Number.parseFloat(stockExp5) || 0) * 1e5,
    targetCellsPerWell: (Number.parseFloat(targetExp4) || 0) * 1e4,
    wellCount: Number.parseInt(wellCount, 10) || 0,
    volumePerWellMl: Number.parseFloat(volPerWell) || 0,
    overagePct: Number.parseFloat(overagePct) || 0,
  });

  const applyVessel = (id: string) => {
    const v = SEEDING_VESSELS.find((x) => x.id === id);
    if (!v) return;
    setVolPerWell(String(v.mediaMl));
  };

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>细胞计数与孔板铺板换算</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>支持血球计数板活率计算与 6/12/24/96 孔板铺板加样方案。</p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setTab('count')}
          className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium ${uiSurfaces.focusRing} ${
            tab === 'count' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
          }`}
        >
          血球计数板
        </button>
        <button
          type="button"
          onClick={() => setTab('seed')}
          className={`min-h-[44px] rounded-brand px-3 text-[length:var(--type-button)] font-medium ${uiSurfaces.focusRing} ${
            tab === 'seed' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
          }`}
        >
          孔板铺板换算
        </button>
      </div>

      {tab === 'count' ? (
        <div className="space-y-4">
          <div>
            <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>四大格活细胞数</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {squares.map((val, i) => (
                <label key={i} className="block space-y-1">
                  <span className={`text-xs ${uiSurfaces.textTertiary}`}>第 {i + 1} 大格</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={val}
                    onChange={(e) => {
                      const next = [...squares];
                      next[i] = e.target.value;
                      setSquares(next);
                    }}
                    className={calculatorInputClass}
                  />
                </label>
              ))}
            </div>
          </div>

          <div>
            <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>台盼蓝死细胞数（选填，用于算活率）</p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {deadSquares.map((val, i) => (
                <input
                  key={i}
                  type="number"
                  inputMode="numeric"
                  placeholder={`大格 ${i + 1}`}
                  value={val}
                  onChange={(e) => {
                    const next = [...deadSquares];
                    next[i] = e.target.value;
                    setDeadSquares(next);
                  }}
                  className={calculatorInputClass}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>稀释倍数（台盼蓝 1:1 填 2）</span>
              <input type="number" inputMode="decimal" value={dilution} onChange={(e) => setDilution(e.target.value)} className={calculatorInputClass} />
            </label>
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>细胞悬液总体积 (mL)</span>
              <input type="number" inputMode="decimal" value={totalVolMl} onChange={(e) => setTotalVolMl(e.target.value)} className={calculatorInputClass} />
            </label>
          </div>

          <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>活细胞密度</p>
                <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{(countRes.liveCellsPerMl / 1e5).toFixed(2)} ×10⁵ /mL</p>
              </div>
              <div>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>总活细胞数</p>
                <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{(countRes.totalLiveCells / 1e6).toFixed(2)} ×10⁶</p>
              </div>
              {countRes.viabilityPct !== null ? (
                <div>
                  <p className={`text-xs ${uiSurfaces.textSecondary}`}>细胞活率</p>
                  <p className={`mt-1 text-lg font-medium ${uiSurfaces.textInteractive}`}>{countRes.viabilityPct.toFixed(1)}%</p>
                </div>
              ) : null}
            </div>
            <CopyResultButton
              text={`活细胞密度 ${(countRes.liveCellsPerMl / 1e5).toFixed(2)}×10⁵/mL，总细胞数 ${(countRes.totalLiveCells / 1e6).toFixed(2)}×10⁶${countRes.viabilityPct !== null ? `，活率 ${countRes.viabilityPct.toFixed(1)}%` : ''}`}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {SEEDING_VESSELS.slice(0, 6).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => applyVessel(v.id)}
                className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
              >
                {v.label} ({v.mediaMl} mL)
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>当前悬液密度 (×10⁵ cells/mL)</span>
              <input type="number" inputMode="decimal" value={stockExp5} onChange={(e) => setStockExp5(e.target.value)} className={calculatorInputClass} />
            </label>
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>目标每孔细胞数 (×10⁴ cells/孔)</span>
              <input type="number" inputMode="decimal" value={targetExp4} onChange={(e) => setTargetExp4(e.target.value)} className={calculatorInputClass} />
            </label>
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>铺板孔数</span>
              <input type="number" inputMode="numeric" value={wellCount} onChange={(e) => setWellCount(e.target.value)} className={calculatorInputClass} />
            </label>
            <label className="block space-y-1.5">
              <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>每孔体积 (mL) / 富余%</span>
              <div className="grid grid-cols-2 gap-1.5">
                <input type="number" inputMode="decimal" value={volPerWell} onChange={(e) => setVolPerWell(e.target.value)} className={calculatorInputClass} aria-label="每孔体积" />
                <input type="number" inputMode="decimal" value={overagePct} onChange={(e) => setOveragePct(e.target.value)} className={calculatorInputClass} aria-label="富余百分比" />
              </div>
            </label>
          </div>

          <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
              <div>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>取细胞悬液</p>
                <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{seedRes.cellSuspensionMl.toFixed(2)} mL</p>
              </div>
              <div>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>补培养基</p>
                <p className={`mt-1 text-lg font-medium ${uiSurfaces.titleText}`}>{seedRes.mediaToAddMl.toFixed(2)} mL</p>
              </div>
              <div>
                <p className={`text-xs ${uiSurfaces.textSecondary}`}>配制总体积</p>
                <p className={`mt-1 text-lg font-medium ${uiSurfaces.textSecondary}`}>{seedRes.totalVolumeMl.toFixed(2)} mL</p>
              </div>
            </div>
            {seedRes.isStockInsufficient ? (
              <p className="text-xs text-[var(--brand-color-warning-text)]">
                当前细胞密度偏低，所需悬液体积已超过目标总体积，建议先离心浓缩后重悬。
              </p>
            ) : null}
            <CopyResultButton
              text={`取细胞悬液 ${seedRes.cellSuspensionMl.toFixed(2)} mL + 培养基 ${seedRes.mediaToAddMl.toFixed(2)} mL（共 ${seedRes.totalVolumeMl.toFixed(2)} mL）`}
            />
          </div>
        </div>
      )}
    </div>
  );
}
