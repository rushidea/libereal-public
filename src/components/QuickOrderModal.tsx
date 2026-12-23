'use client';

import { useState } from 'react';
import { X, ShoppingCart, Trash2, Clipboard, ArrowDown, Check } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { uiSurfaces } from '@/lib/ui-surfaces';

interface QuickOrderModalProps {
  onClose: () => void;
}

interface ParsedItem {
  name: string;
  brand: string;
  catalogNumber: string;
  quantity: number;
  unit: string;
}

const COMMON_UNITS = ['支', '瓶', '盒', '袋', '套', '次', '孔', 'test', 'mg', 'g', 'mL', 'L', 'μg'];

const BRAND_SUGGESTIONS = [
  'Abcam', 'Thermo Fisher', 'Sigma-Aldrich', 'Fisher Scientific', 'CST', 'Cell Signaling Technology',
  'BD Biosciences', 'BioLegend', 'Santa Cruz', 'R&D Systems', 'PeproTech', 'Novus Biologicals',
  'ImmunoWay', 'Proteintech', 'SAB', 'Signalway Antibody', 'Affinity', 'CUSABIO', 'Elabscience',
  'Boster', 'ABclonal', 'HUABIO', 'GenScript', '金斯瑞', '爱博泰克', '优宝生物',
];
const PRODUCT_NAME_SUGGESTIONS = [
  'Anti-', 'Anti-Human', 'Anti-Mouse', 'Anti-Rat',
  'ELISA Kit', 'Recombinant Protein', 'FITC', 'Alexa Fluor', 'HRP',
  'CD3', 'CD4', 'CD8', 'CD19', 'CD20', 'CD34', 'CD45', 'PD-1', 'PD-L1', 'TNF-α', 'IL-6', 'IL-10', 'IFN-γ',
  'VEGF', 'EGFR', 'HER2', 'KRAS', 'BRAF', 'p53', 'Caspase', 'Bcl-2', 'Bax',
  'GAPDH', 'β-Actin', 'Tubulin', 'Histone',
];

const fieldClass = `${uiSurfaces.input} min-h-[44px] w-full px-3 py-2 text-[length:var(--type-card-body)]`;
const compactFieldClass = `${uiSurfaces.inputCompact} min-h-[40px] w-full px-2.5 py-1.5 text-[length:var(--type-card-body)]`;

export default function QuickOrderModal({ onClose }: QuickOrderModalProps) {
  const { addQuickOrderItem } = useCart();
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [form, setForm] = useState({
    name: '',
    brand: '',
    catalogNumber: '',
    quantity: 1,
    unit: '支',
  });
  const [batchText, setBatchText] = useState('');
  const [parsedItems, setParsedItems] = useState<ParsedItem[]>([]);
  const [added, setAdded] = useState(false);

  const validBatchCount = parsedItems.filter((i) => i.brand.trim() && i.catalogNumber.trim()).length;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.brand || !form.catalogNumber) return;
    addQuickOrderItem({
      name: form.name,
      brand: form.brand,
      catalogNumber: form.catalogNumber,
      quantity: Number(form.quantity) || 1,
      unit: form.unit,
    });
    setAdded(true);
    setTimeout(() => { setAdded(false); }, 1500);
  };

  function parseLine(line: string): Partial<ParsedItem> {
    // Supports: "Brand | Cat# | Name [| Qty | Unit]" or tab/comma/middle-dot separated
    const cleaned = line.trim().replace(/\r$/, '');
    if (!cleaned) return {};
    const parts = cleaned.split(/[\t|，,·]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 3) {
      const qtyCandidate = parts.length >= 4 && /^\d+$/.test(parts[3]) ? Math.max(1, Number(parts[3])) : 1;
      const unitCandidate = parts.length >= 5 && COMMON_UNITS.includes(parts[4]) ? parts[4] : '支';
      return {
        brand: parts[0],
        catalogNumber: parts[1],
        name: parts[2],
        quantity: qtyCandidate,
        unit: unitCandidate,
      };
    }
    if (parts.length === 2) {
      return { brand: parts[0], catalogNumber: parts[1] };
    }
    return { name: parts[0] };
  }

  function handleParse() {
    const lines = batchText.split('\n').filter((l) => l.trim());
    const items: ParsedItem[] = lines.map((line) => {
      const parsed = parseLine(line);
      return {
        name: parsed.name || '',
        brand: parsed.brand || '',
        catalogNumber: parsed.catalogNumber || '',
        quantity: parsed.quantity ?? 1,
        unit: parsed.unit ?? '支',
      };
    });
    setParsedItems(items);
  }

  function updateParsed(index: number, field: keyof ParsedItem, value: string | number) {
    setParsedItems((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  }

  function removeParsed(index: number) {
    setParsedItems((prev) => prev.filter((_, i) => i !== index));
  }

  function handleBatchAdd() {
    const valid = parsedItems.filter((i) => i.brand.trim() && i.catalogNumber.trim());
    valid.forEach((item) => {
      addQuickOrderItem({
        name: item.name.trim() || `${item.brand.trim()} ${item.catalogNumber.trim()}`,
        brand: item.brand.trim(),
        catalogNumber: item.catalogNumber.trim(),
        quantity: Number(item.quantity) || 1,
        unit: item.unit,
      });
    });
    if (valid.length > 0) {
      setAdded(true);
      setTimeout(() => {
        setAdded(false);
        setBatchText('');
        setParsedItems([]);
        setMode('single');
      }, 1500);
    }
  }

  return (
    <div className={`${uiSurfaces.overlay} ${uiSurfaces.modalBackdrop}`} role="dialog" aria-modal="true" aria-labelledby="quick-order-title">
      <div
        className={`my-auto flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-[var(--brand-border-radius-lg)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)] shadow-[var(--shadow-panel-strong)] ${
          mode === 'batch' ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        {/* Header with Segmented Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--brand-color-hairline)] px-5 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <h2
              id="quick-order-title"
              className="text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] text-[var(--brand-color-text)]"
            >
              批量快速下单
            </h2>
            <div
              className="inline-flex rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] p-0.5"
              role="tablist"
              aria-label="录入方式"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'single'}
                onClick={() => { setMode('single'); setBatchText(''); setParsedItems([]); }}
                className={`min-h-[36px] rounded-[var(--brand-border-radius-sm)] px-3 text-[length:var(--type-card-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  mode === 'single'
                    ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                单条录入
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'batch'}
                onClick={() => setMode('batch')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-[var(--brand-border-radius-sm)] px-3 text-[length:var(--type-card-button)] font-medium transition-colors ${uiSurfaces.focusRing} ${
                  mode === 'batch'
                    ? 'bg-[var(--brand-color-primary)] text-[var(--brand-color-primary-text)]'
                    : 'text-[var(--brand-color-text-secondary)] hover:text-[var(--brand-color-text)]'
                }`}
              >
                <Clipboard aria-hidden="true" className="h-3.5 w-3.5" />
                <span>批量粘贴解析</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭快速下单弹窗"
            className={`inline-flex h-11 w-11 items-center justify-center rounded-[var(--brand-border-radius)] text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] hover:text-[var(--brand-color-text)] ${uiSurfaces.focusRing}`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          <datalist id="productNameList">
            {PRODUCT_NAME_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
          </datalist>
          <datalist id="brandList">
            {BRAND_SUGGESTIONS.map((s) => <option key={s} value={s} />)}
          </datalist>

          {mode === 'single' ? (
            <form id="quick-order-single-form" onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                  产品名称 <span className="text-[var(--brand-color-error-text)]">*</span>
                </label>
                <input
                  value={form.name}
                  onChange={(e) => setForm((curr) => ({ ...curr, name: e.target.value }))}
                  placeholder="如：Anti-Human CD3 Antibody"
                  required
                  list="productNameList"
                  className={fieldClass}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    品牌 <span className="text-[var(--brand-color-error-text)]">*</span>
                  </label>
                  <input
                    value={form.brand}
                    onChange={(e) => setForm((curr) => ({ ...curr, brand: e.target.value }))}
                    placeholder="如：Abcam"
                    required
                    list="brandList"
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    货号 <span className="text-[var(--brand-color-error-text)]">*</span>
                  </label>
                  <input
                    value={form.catalogNumber}
                    onChange={(e) => setForm((curr) => ({ ...curr, catalogNumber: e.target.value }))}
                    placeholder="如：ab123456"
                    required
                    className={`${fieldClass} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    数量
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.quantity}
                    onChange={(e) => setForm((curr) => ({ ...curr, quantity: Math.max(1, Number(e.target.value) || 1) }))}
                    className={`${fieldClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    单位
                  </label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm((curr) => ({ ...curr, unit: e.target.value }))}
                    className={`${fieldClass} py-0`}
                  >
                    {COMMON_UNITS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-warning-border)] bg-[var(--brand-color-warning-bg)] px-3.5 py-2.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-warning-text)]">
                用于快速录入目录外或需人工核价的货号，加入清单后可在购物车统一发起询价。
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Top Paste Area */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="quick-order-batch-textarea" className="text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text)]">
                    批量粘贴文本或表格行
                  </label>
                  <span className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-tertiary)]">
                    支持 Tab / 竖线 / 逗号分隔
                  </span>
                </div>
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start">
                  <textarea
                    id="quick-order-batch-textarea"
                    value={batchText}
                    onChange={(e) => setBatchText(e.target.value)}
                    placeholder="在此粘贴清单，每行一条"
                    rows={4}
                    className={`${uiSurfaces.input} flex-1 resize-y px-3 py-2.5 font-mono text-[length:var(--type-card-body)] leading-relaxed tabular-nums`}
                  />
                  <button
                    type="button"
                    onClick={handleParse}
                    disabled={!batchText.trim()}
                    className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] px-4 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text)] transition-colors hover:bg-[var(--brand-color-bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 ${uiSurfaces.focusRing}`}
                  >
                    <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>解析清单</span>
                  </button>
                </div>
              </div>

              {/* Parsed Preview Table */}
              {parsedItems.length > 0 && (
                <div className="overflow-hidden rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-container)]">
                  <div className="hidden grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_5rem_2.5rem] items-center gap-2 border-b border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3 py-2 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)] sm:grid">
                    <span>品牌</span>
                    <span>货号</span>
                    <span>产品名称</span>
                    <span>数量</span>
                    <span>单位</span>
                    <span className="text-center">操作</span>
                  </div>

                  <div className="max-h-64 divide-y divide-[var(--brand-color-hairline)] overflow-y-auto">
                    {parsedItems.map((item, index) => (
                      <div
                        key={index}
                        className="grid grid-cols-2 items-center gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.4fr)_4.5rem_5rem_2.5rem]"
                      >
                        <input
                          value={item.brand}
                          onChange={(e) => updateParsed(index, 'brand', e.target.value)}
                          placeholder="品牌"
                          aria-label={`第 ${index + 1} 行品牌`}
                          list="brandList"
                          className={compactFieldClass}
                        />
                        <input
                          value={item.catalogNumber}
                          onChange={(e) => updateParsed(index, 'catalogNumber', e.target.value)}
                          placeholder="货号"
                          aria-label={`第 ${index + 1} 行货号`}
                          className={`${compactFieldClass} font-mono tabular-nums`}
                        />
                        <input
                          value={item.name}
                          onChange={(e) => updateParsed(index, 'name', e.target.value)}
                          placeholder="产品名称（选填）"
                          aria-label={`第 ${index + 1} 行产品名称`}
                          list="productNameList"
                          className={`${compactFieldClass} col-span-2 sm:col-span-1`}
                        />
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => updateParsed(index, 'quantity', Math.max(1, Number(e.target.value) || 1))}
                          aria-label={`第 ${index + 1} 行数量`}
                          className={`${compactFieldClass} tabular-nums`}
                        />
                        <select
                          value={item.unit}
                          onChange={(e) => updateParsed(index, 'unit', e.target.value)}
                          aria-label={`第 ${index + 1} 行单位`}
                          className={`${compactFieldClass} py-0`}
                        >
                          {COMMON_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                        <button
                          type="button"
                          onClick={() => removeParsed(index)}
                          aria-label={`移除第 ${index + 1} 行`}
                          className={`col-span-2 inline-flex min-h-[36px] items-center justify-center rounded-[var(--brand-border-radius-sm)] text-[var(--brand-color-text-tertiary)] transition-colors hover:bg-[var(--brand-color-error-bg)] hover:text-[var(--brand-color-error-text)] sm:col-span-1 sm:w-10 ${uiSurfaces.focusRing}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {parsedItems.length === 0 && (
                <div className="space-y-2 rounded-[var(--brand-border-radius)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-3.5 py-3 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                  <p>每行一条，支持 Excel 直接粘贴，格式：品牌 | 货号 | 品名 | 数量 | 单位</p>
                  <div className="overflow-x-auto rounded-[var(--brand-border-radius-sm)] border border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-container)] px-3 py-2 font-mono text-xs leading-relaxed tabular-nums text-[var(--brand-color-text)]">
                    <div className="whitespace-nowrap">SampleBio | LB-EGF-100UG | 重组人 EGF | 2 | 支</div>
                    <div className="whitespace-nowrap">SampleBio | LB-AKT-100UL | Phospho-AKT (Ser473) | 1 | 支</div>
                  </div>
                  <p>点击「解析清单」后可逐行校对品牌、货号、数量与单位。</p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--brand-color-hairline)] bg-[var(--brand-color-bg-subtle)] px-5 py-3.5 sm:px-6">
          <div className="flex items-center gap-2 text-[length:var(--type-card-body)] tabular-nums text-[var(--brand-color-text-secondary)]">
            {mode === 'batch' ? (
              <>
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${validBatchCount > 0 ? 'bg-[var(--brand-color-primary)]' : 'bg-[var(--brand-color-text-quaternary)]'}`}
                />
                <span>{parsedItems.length > 0 ? `已识别 ${validBatchCount} 条有效货号` : '等待粘贴解析'}</span>
              </>
            ) : (
              <span>填写完成后加入购物车询价清单</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className={`min-h-[44px] rounded-[var(--brand-border-radius)] border border-[var(--brand-color-neutral-border)] bg-[var(--brand-color-bg-container)] px-4 text-[length:var(--type-button)] font-medium text-[var(--brand-color-text-secondary)] transition-colors hover:bg-[var(--brand-color-bg-hover)] ${uiSurfaces.focusRing}`}
            >
              取消
            </button>

            {mode === 'single' ? (
              <button
                type="submit"
                form="quick-order-single-form"
                className={`${uiSurfaces.buttonPrimary} min-h-[44px] px-5 text-[length:var(--type-button)] ${uiSurfaces.focusRing}`}
              >
                {added ? <><Check aria-hidden="true" className="h-4 w-4" />已添加</> : <><ShoppingCart aria-hidden="true" className="h-4 w-4" />加入购物车</>}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBatchAdd}
                disabled={validBatchCount === 0}
                className={`${uiSurfaces.buttonPrimary} min-h-[44px] px-5 text-[length:var(--type-button)] disabled:cursor-not-allowed disabled:opacity-45 ${uiSurfaces.focusRing}`}
              >
                {added ? <><Check aria-hidden="true" className="h-4 w-4" />已全部添加</> : '全部加入询价清单'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
