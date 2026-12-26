'use client';

import { useState } from 'react';
import { computeAnimalDosing, VEHICLE_PRESETS } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function AnimalDosingCalculator() {
  const [doseMgKg, setDoseMgKg] = useState('10');
  const [doseVolMlKg, setDoseVolMlKg] = useState('10');
  const [avgWeightG, setAvgWeightG] = useState('20');
  const [animalCount, setAnimalCount] = useState('6');
  const [dosesCount, setDosesCount] = useState('7');
  const [overagePct, setOveragePct] = useState('15');
  const [vehicleId, setVehicleId] = useState<string>(VEHICLE_PRESETS[0].id);

  const res = computeAnimalDosing({
    doseMgKg: Number.parseFloat(doseMgKg) || 0,
    doseVolumeMlKg: Number.parseFloat(doseVolMlKg) || 0,
    avgWeightG: Number.parseFloat(avgWeightG) || 0,
    animalCount: Number.parseInt(animalCount, 10) || 0,
    dosesCount: Number.parseInt(dosesCount, 10) || 0,
    overagePct: Number.parseFloat(overagePct) || 0,
  });

  const activeVehicle = VEHICLE_PRESETS.find((v) => v.id === vehicleId) ?? VEHICLE_PRESETS[0];

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>动物给药剂量与溶剂配制计算器</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>适用小鼠/大鼠灌胃、腹腔与尾静脉给药，直接算出总称量 mg 数与总溶剂 mL 数。</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>剂量 (mg/kg)</span>
          <input type="number" inputMode="decimal" value={doseMgKg} onChange={(e) => setDoseMgKg(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>给药体积 (mL/kg)</span>
          <input type="number" inputMode="decimal" value={doseVolMlKg} onChange={(e) => setDoseVolMlKg(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>平均体重 (g)</span>
          <input type="number" inputMode="decimal" value={avgWeightG} onChange={(e) => setAvgWeightG(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>动物只数</span>
          <input type="number" inputMode="numeric" value={animalCount} onChange={(e) => setAnimalCount(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>给药次数/天数</span>
          <input type="number" inputMode="numeric" value={dosesCount} onChange={(e) => setDosesCount(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>富余比例 (%)</span>
          <input type="number" inputMode="decimal" value={overagePct} onChange={(e) => setOveragePct(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className={`${calculatorSubPanelClass} space-y-3 p-4 tabular-nums`}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>工作药液浓度</p>
            <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{res.workingConcMgMl.toFixed(2)} mg/mL</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>单只单次给药</p>
            <p className={`mt-1 font-medium ${uiSurfaces.titleText}`}>{res.perAnimalVolumeUl.toFixed(0)} μL ({res.perAnimalDoseMg.toFixed(3)} mg)</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>需称量化合物</p>
            <p className={`mt-1 text-lg font-medium ${uiSurfaces.textInteractive}`}>{res.totalApiMg.toFixed(2)} mg</p>
          </div>
          <div>
            <p className={`text-xs ${uiSurfaces.textSecondary}`}>需配制总溶剂</p>
            <p className={`mt-1 text-lg font-medium ${uiSurfaces.textInteractive}`}>{res.totalVehicleMl.toFixed(2)} mL</p>
          </div>
        </div>
        <CopyResultButton
          text={`剂量 ${doseMgKg} mg/kg (${doseVolMlKg} mL/kg)，平均 ${avgWeightG} g × ${animalCount} 只 × ${dosesCount} 次（+${overagePct}%）：称量 ${res.totalApiMg.toFixed(2)} mg + 溶剂 ${res.totalVehicleMl.toFixed(2)} mL（工作浓度 ${res.workingConcMgMl.toFixed(2)} mg/mL）`}
        />
      </div>

      <div className="space-y-2 border-t border-[var(--brand-color-border)] pt-4">
        <p className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>常见助溶溶剂参考</p>
        <div className="flex flex-wrap gap-2">
          {VEHICLE_PRESETS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setVehicleId(v.id)}
              className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${
                vehicleId === v.id
                  ? 'border-[var(--brand-color-primary)] bg-[var(--brand-color-primary-bg)] text-[var(--brand-color-text-interactive)]'
                  : `${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)]`
              }`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <p className={`text-xs ${uiSurfaces.textSecondary}`}>{activeVehicle.formula}</p>
      </div>
    </div>
  );
}
