'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { computeMasterMix, MASTER_MIX_PRESETS, type MasterMixRow } from '@/lib/lab-calculators';
import { uiSurfaces } from '@/lib/ui-surfaces';
import CopyResultButton from './CopyResultButton';
import { calculatorInputClass, calculatorPanelClass, calculatorSubPanelClass } from './fieldClasses';

export default function PcrMasterMixCalculator() {
  const [rows, setRows] = useState<MasterMixRow[]>([...MASTER_MIX_PRESETS[0].rows]);
  const [reactions, setReactions] = useState('12');
  const [overageMult, setOverageMult] = useState('1.1');

  const res = computeMasterMix(rows, Number.parseFloat(reactions) || 0, Number.parseFloat(overageMult) || 1);

  const copyText = [
    `PCR Master Mix（${reactions} 管 × ${overageMult} = ${res.effectiveReactions.toFixed(1)} 管）`,
    ...res.scaledRows.map((r) => `- ${r.name}: ${r.totalUl.toFixed(1)} μL`),
    `总体积: ${res.grandTotalUl.toFixed(1)} μL`,
  ].join('\n');

  return (
    <div className={`${calculatorPanelClass} space-y-5 p-4 sm:p-6`}>
      <div className="space-y-1">
        <h3 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>PCR / qPCR Master Mix 体系配制器</h3>
        <p className={`text-[length:var(--type-card-meta)] ${uiSurfaces.textSecondary}`}>输入单管各组分用量、反应管数与富余系数，自动算出总 Mix 加样体积。</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {MASTER_MIX_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => setRows(preset.rows.map((r) => ({ ...r })))}
            className={`min-h-[44px] rounded-brand border px-3 text-xs font-medium ${uiSurfaces.panel} ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>反应管数 (n)</span>
          <input type="number" inputMode="numeric" value={reactions} onChange={(e) => setReactions(e.target.value)} className={calculatorInputClass} />
        </label>
        <label className="block space-y-1.5">
          <span className={`text-[length:var(--type-card-meta)] font-medium ${uiSurfaces.textSecondary}`}>富余系数（如 1.1）</span>
          <input type="number" inputMode="decimal" step="0.05" value={overageMult} onChange={(e) => setOverageMult(e.target.value)} className={calculatorInputClass} />
        </label>
      </div>

      <div className="space-y-2.5">
        {rows.map((row, idx) => (
          <div key={idx} className="grid grid-cols-[minmax(0,1fr)_88px_44px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_110px_110px_44px]">
            <input
              type="text"
              value={row.name}
              onChange={(e) => {
                const next = [...rows];
                next[idx] = { ...next[idx], name: e.target.value };
                setRows(next);
              }}
              aria-label={`组分名称 ${idx + 1}`}
              className={calculatorInputClass}
            />
            <input
              type="number"
              inputMode="decimal"
              step="0.1"
              value={String(row.perReactionUl)}
              onChange={(e) => {
                const next = [...rows];
                next[idx] = { ...next[idx], perReactionUl: Number.parseFloat(e.target.value) || 0 };
                setRows(next);
              }}
              aria-label={`${row.name} 单管用量`}
              className={calculatorInputClass}
            />
            <span className={`hidden text-right font-mono text-sm font-medium tabular-nums sm:block ${uiSurfaces.textInteractive}`}>
              {res.scaledRows[idx]?.totalUl.toFixed(1)} μL
            </span>
            <button
              type="button"
              aria-label={`删除 ${row.name}`}
              onClick={() => setRows(rows.filter((_, i) => i !== idx))}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand border border-[var(--surface-border)] ${uiSurfaces.textSecondary} hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className={`col-span-3 text-xs tabular-nums sm:hidden ${uiSurfaces.textSecondary}`}>
              需配总体积：<span className={`font-mono font-medium ${uiSurfaces.textInteractive}`}>{res.scaledRows[idx]?.totalUl.toFixed(1)} μL</span>
            </span>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setRows([...rows, { name: '新增组分', perReactionUl: 1 }])}
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand px-3.5 text-sm font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          添加组分
        </button>
      </div>

      <div className={`${calculatorSubPanelClass} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between tabular-nums`}>
        <div className="flex flex-wrap gap-5 text-sm">
          <div>
            <span className={`block text-xs ${uiSurfaces.textSecondary}`}>单管总体积</span>
            <span className={`font-medium ${uiSurfaces.titleText}`}>{res.perReactionTotalUl.toFixed(1)} μL</span>
          </div>
          <div>
            <span className={`block text-xs ${uiSurfaces.textSecondary}`}>等效管数</span>
            <span className={`font-medium ${uiSurfaces.titleText}`}>{res.effectiveReactions.toFixed(1)} 管</span>
          </div>
          <div>
            <span className={`block text-xs ${uiSurfaces.textSecondary}`}>Master Mix 总量</span>
            <span className={`font-mono font-medium ${uiSurfaces.textInteractive}`}>{res.grandTotalUl.toFixed(1)} μL</span>
          </div>
        </div>
        <CopyResultButton text={copyText} />
      </div>
    </div>
  );
}
