'use client';

import { useState, type ComponentType } from 'react';
import { Clock, Trash2, ChevronRight } from 'lucide-react';
import CalculatorSelector, { CalculatorType } from './CalculatorSelector';
import { uiSurfaces } from '@/lib/ui-surfaces';
import DilutionCalculator from './DilutionCalculator';
import BufferCalculator from './BufferCalculator';
import MWCalculator from './MWCalculator';
import UnitConverter from './UnitConverter';
import SolutionCalculator from './SolutionCalculator';
import ElisaCurveCalculator from './ElisaCurveCalculator';
import CentrifugeCalculator from './CentrifugeCalculator';
import SerialDilutionCalculator from './SerialDilutionCalculator';
import CellSeedingCalculator from './CellSeedingCalculator';
import NucleicAcidCalculator from './NucleicAcidCalculator';
import SdsPageCalculator from './SdsPageCalculator';
import PcrMasterMixCalculator from './PcrMasterMixCalculator';
import PrimerToolsCalculator from './PrimerToolsCalculator';
import LigationCalculator from './LigationCalculator';
import ProteinCalculator from './ProteinCalculator';
import AntibodyDilutionCalculator from './AntibodyDilutionCalculator';
import AnimalDosingCalculator from './AnimalDosingCalculator';
import AntibioticsReferenceTool from './AntibioticsReferenceTool';
import CultureVesselsReferenceTool from './CultureVesselsReferenceTool';
import LabTimerTool from './LabTimerTool';
import { getCalculatorHistory, clearCalculatorHistory, CalculatorHistory, formatConcentrationValue } from '@/data/calculatorData';
import ErrorBoundary from '@/components/ErrorBoundary';

interface CalculatorsPanelProps {
  onSave?: (type: CalculatorType, name: string, result: unknown) => void;
  initialType?: CalculatorType;
}

const calculatorComponents: Record<CalculatorType, ComponentType<{ onSave?: (name: string, result: unknown) => void }>> = {
  dilution: DilutionCalculator,
  buffer: BufferCalculator,
  mw: MWCalculator,
  unit: UnitConverter,
  solution: SolutionCalculator,
  elisa: ElisaCurveCalculator,
  centrifuge: CentrifugeCalculator,
  'serial-dilution': SerialDilutionCalculator,
  'cell-seeding': CellSeedingCalculator,
  'nucleic-acid': NucleicAcidCalculator,
  'sds-page': SdsPageCalculator,
  'pcr-mastermix': PcrMasterMixCalculator,
  'primer-tools': PrimerToolsCalculator,
  ligation: LigationCalculator,
  'protein-calc': ProteinCalculator,
  'antibody-dilution': AntibodyDilutionCalculator,
  'animal-dosing': AnimalDosingCalculator,
  antibiotics: AntibioticsReferenceTool,
  'culture-vessels': CultureVesselsReferenceTool,
  'lab-timer': LabTimerTool,
};

const calculatorNames: Record<string, string> = {
  dilution: '溶液稀释',
  buffer: '缓冲液配制',
  mw: '分子量计算',
  unit: '单位换算',
  solution: '溶液配制',
  elisa: 'ELISA 曲线拟合与计算',
};

export default function CalculatorsPanel({ onSave, initialType }: CalculatorsPanelProps) {
  const [activeType, setActiveType] = useState<CalculatorType>(initialType ?? 'dilution');
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<CalculatorHistory[]>(() => getCalculatorHistory());

  const ActiveCalculator = calculatorComponents[activeType];

  const handleSelect = (type: CalculatorType) => {
    setActiveType(type);
    if (typeof window !== 'undefined' && window.location.pathname === '/research-tools/calculators') {
      const url = new URL(window.location.href);
      url.searchParams.set('calculator', type);
      window.history.replaceState(null, '', url.toString());
    }
  };

  const handleSave = (name: string, result: unknown) => {
    if (onSave) {
      onSave(activeType, name, result);
    }
    setHistory(getCalculatorHistory());
  };

  const handleClearHistory = () => {
    clearCalculatorHistory();
    setHistory([]);
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString('zh-CN', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getHistoryResult = (item: CalculatorHistory) => {
    if (item.type === 'dilution') {
      const r = item.result as Record<string, number | null>;
      const parts: string[] = [];
      if (r.c1 !== null) parts.push(`C₁=${(r.c1 as number).toFixed(2)}`);
      if (r.v1 !== null) parts.push(`V₁=${(r.v1 as number).toFixed(2)}`);
      if (r.c2 !== null) parts.push(`C₂=${(r.c2 as number).toFixed(2)}`);
      if (r.v2 !== null) parts.push(`V₂=${(r.v2 as number).toFixed(2)}`);
      return parts.join(' ');
    }
    if (item.type === 'buffer') {
      return `${item.result.bufferName || '缓冲液'} pH ${item.result.pH}`;
    }
    if (item.type === 'mw') {
      return `MW=${(item.result.mw as number)?.toFixed(2) || '-'} g/mol`;
    }
    if (item.type === 'unit') {
      const r = item.result as Record<string, unknown>;
      if (typeof r.from === 'string' && typeof r.to === 'string') {
        const val = typeof r.converted === 'number' ? formatConcentrationValue(r.converted) : '-';
        return `${item.inputs.value} ${r.from} → ${val} ${r.to}`;
      }
      const val = typeof item.result.result === 'number' ? item.result.result.toFixed(4) : item.result.result;
      return `${item.result.value} ${item.result.fromUnit} → ${val} ${item.result.toUnit}`;
    }
    if (item.type === 'solution') {
      const r = item.result;
      if (r.molarity !== null) return `C=${(r.molarity as number).toFixed(4)} M`;
      if (r.mass !== null) return `m=${(r.mass as number).toFixed(4)} g`;
    }
    if (item.type === 'elisa') {
      const r = item.result;
      const rSquared = typeof r.rSquared === 'number' ? r.rSquared.toFixed(4) : '-';
      return `4PL R²=${rSquared}，样本 ${r.sampleCount ?? 0} 个`;
    }
    return '';
  };

  return (
    <div className="space-y-4">
      <CalculatorSelector activeType={activeType} onSelect={handleSelect} />

      <div className="min-h-[300px]">
        <ErrorBoundary>
          <ActiveCalculator onSave={handleSave} />
        </ErrorBoundary>
      </div>

      {history.length > 0 ? (
        <div className={`${uiSurfaces.panel} overflow-hidden rounded-brand`}>
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className={`flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-sm font-medium transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.text} ${uiSurfaces.focusRing}`}
          >
            <span className="flex items-center gap-2">
              <Clock size={16} />
              计算历史 ({history.length})
            </span>
            <ChevronRight size={16} className={`transition-transform ${showHistory ? 'rotate-90' : ''}`} />
          </button>

          {showHistory ? (
            <div className="border-t border-[var(--brand-color-border)] p-4">
              <div className="mb-3 flex justify-end">
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2 text-xs text-red-500 hover:text-red-600"
                >
                  <Trash2 size={12} />
                  清空历史
                </button>
              </div>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between rounded-brand p-2.5 text-xs ${uiSurfaces.panelStrong}`}
                  >
                    <div>
                      <span className={`font-medium ${uiSurfaces.text}`}>{item.name}</span>
                      <span className={`ml-2 ${uiSurfaces.mutedText}`}>({calculatorNames[item.type] ?? item.type})</span>
                      <p className={`mt-0.5 ${uiSurfaces.textInteractive}`}>{getHistoryResult(item)}</p>
                    </div>
                    <span className={uiSurfaces.mutedText}>{formatTime(item.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
