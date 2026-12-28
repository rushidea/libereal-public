'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  Atom,
  Beaker,
  Check,
  ChevronDown,
  Dna,
  Droplet,
  FlaskConical,
  Gauge,
  Grid2X2,
  GripVertical,
  Layers,
  LineChart,
  Pill,
  Pipette,
  RotateCcw,
  Scale,
  Scissors,
  Search,
  SlidersHorizontal,
  Syringe,
  TestTube2,
  Timer,
  X,
} from 'lucide-react';
import {
  CALCULATOR_GROUPS,
  isCalculatorType,
  isCustomCalculatorOrder,
  moveCalculatorInOrder,
  normalizeCalculatorOrder,
  reorderCalculatorList,
  type CalculatorGroupId,
  type CalculatorType,
} from '@/lib/calculator-preferences';
import { uiSurfaces } from '@/lib/ui-surfaces';

export { CALCULATOR_GROUPS, isCalculatorType };
export type { CalculatorGroupId, CalculatorType };

export interface CalculatorMeta {
  type: CalculatorType;
  group: Exclude<CalculatorGroupId, 'all'>;
  name: string;
  desc: string;
  icon: React.ReactNode;
}

export const calculators: CalculatorMeta[] = [
  // 溶液与离心
  { type: 'dilution', group: 'solution', name: '溶液稀释', icon: <Droplet size={18} />, desc: 'C₁V₁=C₂V₂' },
  { type: 'serial-dilution', group: 'solution', name: '梯度稀释', icon: <SlidersHorizontal size={18} />, desc: '系列标准品规划' },
  { type: 'centrifuge', group: 'solution', name: '离心换算', icon: <Gauge size={18} />, desc: 'RPM ↔ ×g' },
  { type: 'solution', group: 'solution', name: '溶液配制', icon: <Beaker size={18} />, desc: '质量 → 摩尔' },
  { type: 'buffer', group: 'solution', name: '缓冲液配制', icon: <FlaskConical size={18} />, desc: '缓冲体系计算' },
  { type: 'mw', group: 'solution', name: '分子量计算', icon: <Atom size={18} />, desc: '化学式 → MW' },
  { type: 'unit', group: 'solution', name: '单位换算', icon: <Scale size={18} />, desc: 'mM/mL 等浓度' },
  // 分子与核酸
  { type: 'nucleic-acid', group: 'molecular', name: '核酸/拷贝数', icon: <Dna size={18} />, desc: 'ng/μL ↔ nM' },
  { type: 'pcr-mastermix', group: 'molecular', name: 'PCR Mix', icon: <TestTube2 size={18} />, desc: '体系富余配制' },
  { type: 'primer-tools', group: 'molecular', name: '引物分析', icon: <Scissors size={18} />, desc: 'Tm/GC/反向互补' },
  { type: 'ligation', group: 'molecular', name: '连接比例', icon: <Layers size={18} />, desc: 'Ligation/Gibson' },
  // 蛋白与免疫
  { type: 'sds-page', group: 'protein', name: 'SDS-PAGE 配胶', icon: <Layers size={18} />, desc: '6%–15% 配方' },
  { type: 'protein-calc', group: 'protein', name: '蛋白换算/pI', icon: <Atom size={18} />, desc: 'mg/mL↔μM/A280' },
  { type: 'antibody-dilution', group: 'protein', name: '抗体稀释分装', icon: <Pipette size={18} />, desc: '1:X / μg/mL' },
  { type: 'elisa', group: 'protein', name: 'ELISA 拟合', icon: <LineChart size={18} />, desc: '4PL 曲线回算' },
  // 细胞与体内
  { type: 'cell-seeding', group: 'cell', name: '细胞计数/铺板', icon: <Grid2X2 size={18} />, desc: '血球板/孔板' },
  { type: 'animal-dosing', group: 'cell', name: '动物给药', icon: <Syringe size={18} />, desc: 'mg/kg 称量配液' },
  // 速查与计时
  { type: 'antibiotics', group: 'bench', name: '抗生素速查', icon: <Pill size={18} />, desc: '母液与工作液' },
  { type: 'culture-vessels', group: 'bench', name: '培养容器参数', icon: <Grid2X2 size={18} />, desc: '面积/液量换算' },
  { type: 'lab-timer', group: 'bench', name: '实验计时器', icon: <Timer size={18} />, desc: '多通道倒计时' },
];

const CALCULATOR_MAP = new Map<CalculatorType, CalculatorMeta>(
  calculators.map((calc) => [calc.type, calc]),
);

const GROUP_LABEL_MAP = new Map<Exclude<CalculatorGroupId, 'all'>, string>(
  CALCULATOR_GROUPS.map((group) => [group.id, group.label]),
);

interface CalculatorSelectorProps {
  activeType: CalculatorType;
  onSelect: (type: CalculatorType) => void;
  orderedTypes?: readonly CalculatorType[];
  activeGroup?: CalculatorGroupId;
  onGroupChange?: (group: CalculatorGroupId) => void;
  isAuthenticated?: boolean;
  onOrderChange?: (nextOrder: CalculatorType[]) => void;
  onResetOrder?: () => void;
  orderSaveState?: 'idle' | 'saving' | 'saved' | 'error';
}

const SAVE_STATE_LABELS: Record<'idle' | 'saving' | 'saved' | 'error', string> = {
  idle: '',
  saving: '保存中…',
  saved: '已同步到账号',
  error: '同步失败，已保留本地',
};

export default function CalculatorSelector({
  activeType,
  onSelect,
  orderedTypes,
  activeGroup,
  onGroupChange,
  isAuthenticated = false,
  onOrderChange,
  onResetOrder,
  orderSaveState = 'idle',
}: CalculatorSelectorProps) {
  const [internalGroup, setInternalGroup] = useState<CalculatorGroupId>('all');
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [mobileQuery, setMobileQuery] = useState('');
  const [isSorting, setIsSorting] = useState(false);
  const [draggedType, setDraggedType] = useState<CalculatorType | null>(null);
  const [dragOverType, setDragOverType] = useState<CalculatorType | null>(null);

  const group = activeGroup ?? internalGroup;
  const setGroup = (nextGroup: CalculatorGroupId) => {
    if (onGroupChange) {
      onGroupChange(nextGroup);
    } else {
      setInternalGroup(nextGroup);
    }
  };

  const resolvedOrder = useMemo(
    () => normalizeCalculatorOrder(orderedTypes),
    [orderedTypes],
  );

  const orderedCalculators = useMemo(
    () =>
      resolvedOrder
        .map((type) => CALCULATOR_MAP.get(type))
        .filter((calc): calc is CalculatorMeta => Boolean(calc)),
    [resolvedOrder],
  );

  const hasCustomOrder = isCustomCalculatorOrder(resolvedOrder);
  const activeCalc = CALCULATOR_MAP.get(activeType) ?? calculators[0];
  const activeGroupLabel = GROUP_LABEL_MAP.get(activeCalc.group) ?? '';

  const normalizedQuery = mobileQuery.trim().toLowerCase();
  const groupFiltered =
    group === 'all' ? orderedCalculators : orderedCalculators.filter((c) => c.group === group);
  const visibleCalculators = normalizedQuery
    ? groupFiltered.filter(
        (c) =>
          c.name.toLowerCase().includes(normalizedQuery) ||
          c.desc.toLowerCase().includes(normalizedQuery) ||
          c.type.toLowerCase().includes(normalizedQuery),
      )
    : groupFiltered;

  const handleSelect = (type: CalculatorType) => {
    onSelect(type);
    setMobileExpanded(false);
    setMobileQuery('');
  };

  const handleEnterSort = () => {
    setIsSorting(true);
    setMobileExpanded(true);
    setMobileQuery('');
  };

  const handleExitSort = () => {
    setIsSorting(false);
    setDraggedType(null);
    setDragOverType(null);
  };

  const handleMove = (type: CalculatorType, direction: 'up' | 'down' | 'top') => {
    if (!onOrderChange) return;
    const nextOrder = moveCalculatorInOrder(resolvedOrder, type, direction);
    onOrderChange(nextOrder);
  };

  const handleDrop = (targetType: CalculatorType) => {
    if (!onOrderChange || !draggedType || draggedType === targetType) {
      setDraggedType(null);
      setDragOverType(null);
      return;
    }
    const nextOrder = reorderCalculatorList(resolvedOrder, draggedType, targetType);
    onOrderChange(nextOrder);
    setDraggedType(null);
    setDragOverType(null);
  };

  const saveLabel = SAVE_STATE_LABELS[orderSaveState];

  return (
    <div className="space-y-3">
      {/* Mobile-only collapsible header bar */}
      <button
        type="button"
        aria-expanded={mobileExpanded}
        aria-controls="calculator-selector-panel"
        onClick={() => setMobileExpanded((prev) => !prev)}
        className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-brand border px-3.5 py-2.5 text-left transition-colors sm:hidden ${uiSurfaces.panel} ${uiSurfaces.focusRing}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className={`shrink-0 ${uiSurfaces.textInteractive}`}>{activeCalc.icon}</span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm font-medium ${uiSurfaces.titleText}`}>
              {activeCalc.name}
            </span>
            <span className={`block truncate text-xs ${uiSurfaces.mutedText}`}>
              {activeGroupLabel} · {activeCalc.desc}
            </span>
          </span>
        </span>
        <span className={`flex shrink-0 items-center gap-1 text-xs font-medium ${uiSurfaces.textInteractive}`}>
          <span>
            {mobileExpanded ? '收起' : '切换工具'} ({calculators.length})
          </span>
          <ChevronDown
            size={16}
            className={`transition-transform ${mobileExpanded ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {/* Selector controls: collapsible on mobile, always open on sm+ */}
      <div
        id="calculator-selector-panel"
        className={`${mobileExpanded ? 'block' : 'hidden'} space-y-3 sm:block`}
      >
        {/* Mobile-only inline search (hidden while sorting so all 20 tools stay visible) */}
        {!isSorting ? (
          <div className="relative sm:hidden">
            <Search
              size={16}
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${uiSurfaces.mutedText}`}
              aria-hidden="true"
            />
            <input
              type="search"
              value={mobileQuery}
              onChange={(e) => setMobileQuery(e.target.value)}
              placeholder="搜索计算器（如离心、PCR、抗体、计时）…"
              aria-label="搜索计算器"
              className={`min-h-[44px] w-full rounded-brand-sm pl-9 pr-10 text-sm ${uiSurfaces.input} ${uiSurfaces.focusRing}`}
            />
            {mobileQuery ? (
              <button
                type="button"
                onClick={() => setMobileQuery('')}
                aria-label="清空搜索"
                className={`absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-brand-sm ${uiSurfaces.mutedText} hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
              >
                <X size={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Category filter pills + sorting entry */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
            <button
              type="button"
              onClick={() => setGroup('all')}
              className={`min-h-[44px] shrink-0 rounded-brand-sm px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                group === 'all' ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
              }`}
            >
              全部 ({calculators.length})
            </button>
            {CALCULATOR_GROUPS.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGroup(g.id)}
                className={`min-h-[44px] shrink-0 rounded-brand-sm px-3 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  group === g.id ? uiSurfaces.buttonPrimary : uiSurfaces.buttonSecondary
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isAuthenticated ? (
              isSorting ? (
                <button
                  type="button"
                  onClick={handleExitSort}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand-sm px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
                >
                  <Check size={16} aria-hidden="true" />
                  <span>完成排序</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleEnterSort}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand-sm px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  <ArrowUpDown size={16} aria-hidden="true" />
                  <span>调整排序</span>
                </button>
              )
            ) : (
              <Link
                href="/login?callbackUrl=%2Fresearch-tools%2Fcalculators"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand-sm px-3.5 text-[length:var(--type-button)] font-medium transition-colors ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
              >
                <ArrowUpDown size={16} aria-hidden="true" />
                <span>登录自定义排序</span>
              </Link>
            )}
          </div>
        </div>

        {/* Sort mode view */}
        {isAuthenticated && isSorting ? (
          <div className="space-y-3">
            <div className={`flex flex-col gap-2 rounded-brand border px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between ${uiSurfaces.panel}`}>
              <div className="min-w-0">
                <p className={`text-xs font-medium ${uiSurfaces.titleText}`}>
                  拖拽卡片或点击按钮调整顺序，自动同步到当前账号
                </p>
                {saveLabel ? (
                  <p className={`mt-0.5 text-[11px] ${orderSaveState === 'error' ? 'text-red-500' : uiSurfaces.mutedText}`}>
                    {saveLabel}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={!hasCustomOrder}
                  onClick={() => onResetOrder?.()}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand-sm px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  <span>恢复默认</span>
                </button>
                <button
                  type="button"
                  onClick={handleExitSort}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand-sm px-3.5 text-xs font-medium transition-colors ${uiSurfaces.buttonPrimary} ${uiSurfaces.focusRing}`}
                >
                  <Check size={14} aria-hidden="true" />
                  <span>完成排序</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {orderedCalculators.map((calc, idx) => {
                const isFirst = idx === 0;
                const isLast = idx === orderedCalculators.length - 1;
                const isDragOver = dragOverType === calc.type && draggedType !== calc.type;
                return (
                  <div
                    key={calc.type}
                    draggable
                    onDragStart={(e) => {
                      setDraggedType(calc.type);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', calc.type);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggedType && draggedType !== calc.type) {
                        setDragOverType(calc.type);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverType === calc.type) {
                        setDragOverType(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDrop(calc.type);
                    }}
                    onDragEnd={() => {
                      setDraggedType(null);
                      setDragOverType(null);
                    }}
                    className={`flex min-h-[56px] items-center justify-between gap-2 rounded-brand border px-2.5 py-2 transition-colors ${uiSurfaces.panel} ${
                      isDragOver
                        ? 'border-[var(--brand-color-primary)] bg-[var(--surface-hover)]'
                        : ''
                    } ${draggedType === calc.type ? 'opacity-60' : ''}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className={`shrink-0 cursor-grab ${uiSurfaces.mutedText}`} aria-hidden="true">
                        <GripVertical size={16} />
                      </span>
                      <span className={`w-6 shrink-0 text-center text-xs font-medium tabular-nums ${uiSurfaces.mutedText}`}>
                        #{idx + 1}
                      </span>
                      <span className={`shrink-0 ${uiSurfaces.textInteractive}`}>{calc.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-xs font-medium ${uiSurfaces.titleText}`}>
                          {calc.name}
                        </span>
                        <span className={`block truncate text-[11px] ${uiSurfaces.mutedText}`}>
                          {GROUP_LABEL_MAP.get(calc.group) ?? ''}
                        </span>
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={isFirst}
                        onClick={() => handleMove(calc.type, 'top')}
                        aria-label={`将${calc.name}置顶`}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand-sm border border-transparent transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-35 ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ArrowUpToLine size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={isFirst}
                        onClick={() => handleMove(calc.type, 'up')}
                        aria-label={`将${calc.name}上移`}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand-sm border border-transparent transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-35 ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ArrowUp size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={isLast}
                        onClick={() => handleMove(calc.type, 'down')}
                        aria-label={`将${calc.name}下移`}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-brand-sm border border-transparent transition-colors hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-35 ${uiSurfaces.textSecondary} ${uiSurfaces.focusRing}`}
                      >
                        <ArrowDown size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : visibleCalculators.length > 0 ? (
          /* Tool grid: 2 columns on mobile so every tool is easy to tap one-handed */
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {visibleCalculators.map((calc) => {
              const isActive = activeType === calc.type;
              return (
                <button
                  key={calc.type}
                  type="button"
                  onClick={() => handleSelect(calc.type)}
                  className={`flex min-h-[56px] items-center gap-2.5 rounded-brand border px-3 py-2.5 text-left transition-colors ${uiSurfaces.focusRing} ${
                    isActive
                      ? uiSurfaces.buttonPrimary
                      : `${uiSurfaces.panel} ${uiSurfaces.text} hover:border-[var(--brand-color-primary-border-hover)] hover:bg-[var(--surface-hover)]`
                  }`}
                >
                  <span className={`shrink-0 ${isActive ? 'text-[var(--brand-color-primary-text)]' : uiSurfaces.textInteractive}`}>
                    {calc.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{calc.name}</span>
                    <span className={`block truncate text-[11px] ${isActive ? 'text-[var(--brand-color-primary-text)]/80' : uiSurfaces.mutedText}`}>
                      {calc.desc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className={`flex flex-col items-center justify-center gap-2 rounded-brand border px-4 py-6 text-center ${uiSurfaces.panel}`}>
            <p className={`text-sm ${uiSurfaces.textSecondary}`}>未找到匹配的计算器</p>
            <button
              type="button"
              onClick={() => {
                setGroup('all');
                setMobileQuery('');
              }}
              className={`min-h-[44px] rounded-brand-sm px-4 text-xs font-medium ${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing}`}
            >
              清空筛选
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
