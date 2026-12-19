'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FlaskConical,
  Minus,
  Package,
  PackageCheck,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import type { Product } from '@/types/Product';
import {
  PREP_CATEGORY_LABELS,
  SCENE_PREP_CONFIG_SLUGS,
  estimateProteomicsMassSpecItems,
  estimateScenePrep,
  getSceneDefaultSampleCount,
  getScenePrepConfig,
  getScenePrepParamLabels,
  type ProcurementItem,
} from '@/data/scene-prep-configs';
import { useOptionalSceneMerchandising } from '@/components/scenes/SceneMerchandisingProvider';
import SceneSkuSwapDrawer, {
  formatProductPriceLabel,
  isProductDirectlyBuyable,
} from '@/components/scenes/SceneSkuSwapDrawer';
import { getProductCartKey, useOptionalCart } from '@/context/CartContext';
import { useToast } from '@/context/ToastContext';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { sceneSurfaceClasses, type SceneTheme } from '@/lib/scene-theme';
import type { SceneUiCopy } from '@/lib/scene-ui-copy';

export { SCENE_PREP_CONFIG_SLUGS, estimateProteomicsMassSpecItems };

type ScenePrepListBuilderProps = {
  sceneSlug: string;
  theme: SceneTheme;
  ui: SceneUiCopy['prep'];
};

type BatchFeedback = {
  addedCount: number;
  pricedAddedCount: number;
  inquiryAddedCount: number;
};

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return isDesktop;
}

function escapeCsvCell(value: string | number): string {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function getItemKey(item: ProcurementItem): string {
  return item.id ?? item.catalogNumber;
}

export default function ScenePrepListBuilder({ sceneSlug, ui }: ScenePrepListBuilderProps) {
  const config = getScenePrepConfig(sceneSlug);
  const configGroups = useMemo(() => config?.groups ?? [], [config]);
  const merchandising = useOptionalSceneMerchandising();
  const cart = useOptionalCart();
  const toast = useToast();

  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [swappedProducts, setSwappedProducts] = useState<Record<string, Product>>({});
  const [swapTargetItem, setSwapTargetItem] = useState<ProcurementItem | null>(null);
  const [uncheckedKeys, setUncheckedKeys] = useState<Record<string, boolean>>({});
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [batchFeedback, setBatchFeedback] = useState<BatchFeedback | null>(null);

  const [sampleCount, setSampleCount] = useState(() => getSceneDefaultSampleCount(sceneSlug));
  const [species, setSpecies] = useState('Human');
  const [targetMolecules, setTargetMolecules] = useState<string[]>(['TNF alpha']);
  const [replicateMode, setReplicateMode] = useState<'3' | '4' | '5' | 'custom'>('3');
  const [customReplicates, setCustomReplicates] = useState(6);
  const [standardPoints, setStandardPoints] = useState(8);
  const [includeControls, setIncludeControls] = useState(false);
  const [reserveWells, setReserveWells] = useState(18);
  const [lanesPerGel, setLanesPerGel] = useState(10);
  const [reservedLanes, setReservedLanes] = useState(2);
  const [wbBlotCount, setWbBlotCount] = useState(2);
  const [selected, setSelected] = useState<Record<string, string>>(() =>
    Object.fromEntries(configGroups.map((group) => [group.id, group.options[0]?.id ?? ''])),
  );
  const isDesktop = useIsDesktop();

  const replicates = replicateMode === 'custom' ? customReplicates : Number(replicateMode);
  const isMultiTargetElisa = sceneSlug === 'elisa' && selected.scale === 'multi-target';
  const activeTargetMolecules = useMemo(
    () => (isMultiTargetElisa ? targetMolecules : targetMolecules.slice(0, 1)),
    [isMultiTargetElisa, targetMolecules],
  );

  const selectedConditionExtras = useMemo(
    () =>
      configGroups.flatMap(
        (group) => group.options.find((opt) => opt.id === selected[group.id])?.items ?? [],
      ),
    [configGroups, selected],
  );

  const estimate = useMemo(
    () =>
      estimateScenePrep({
        sceneSlug,
        sampleCount,
        replicates,
        standardPoints,
        includeControls,
        reserveWells,
        species,
        activeTargetMolecules,
        lanesPerGel,
        reservedLanes,
        wbBlotCount,
        selectedConditionExtras,
      }),
    [
      activeTargetMolecules,
      includeControls,
      lanesPerGel,
      replicates,
      reserveWells,
      reservedLanes,
      sampleCount,
      sceneSlug,
      selectedConditionExtras,
      species,
      standardPoints,
      wbBlotCount,
    ],
  );

  const getMatchedProduct = (item: ProcurementItem): Product | null => {
    const key = getItemKey(item);
    return swappedProducts[key] ?? merchandising?.data?.prepMatches?.[key] ?? null;
  };

  const getItemQty = (item: ProcurementItem): number => {
    const key = getItemKey(item);
    const override = qtyOverrides[key];
    if (typeof override === 'number' && Number.isFinite(override) && override >= 1) {
      return Math.round(override);
    }
    const baseQty = item.numericQty ?? item.quantity;
    return Number.isFinite(baseQty) && baseQty >= 1 ? Math.round(baseQty) : 1;
  };

  const isItemChecked = (item: ProcurementItem): boolean => !uncheckedKeys[getItemKey(item)];

  const selectedSummary = useMemo(() => {
    const checkedItems: Array<{
      item: ProcurementItem;
      matched: Product | null;
      qty: number;
      buyable: boolean;
    }> = [];
    let pricedCount = 0;
    let inquiryCount = 0;

    for (const item of estimate.items) {
      const key = getItemKey(item);
      if (uncheckedKeys[key]) continue;
      const matched = swappedProducts[key] ?? merchandising?.data?.prepMatches?.[key] ?? null;
      const override = qtyOverrides[key];
      const baseQty = item.numericQty ?? item.quantity;
      const qty =
        typeof override === 'number' && Number.isFinite(override) && override >= 1
          ? Math.round(override)
          : Number.isFinite(baseQty) && baseQty >= 1
            ? Math.round(baseQty)
            : 1;
      const buyable = Boolean(matched && isProductDirectlyBuyable(matched));
      if (buyable) pricedCount += 1;
      else inquiryCount += 1;
      checkedItems.push({ item, matched, qty, buyable });
    }

    return {
      checkedItems,
      totalChecked: checkedItems.length,
      pricedCount,
      inquiryCount,
    };
  }, [estimate.items, merchandising?.data?.prepMatches, qtyOverrides, swappedProducts, uncheckedKeys]);

  const allChecked =
    estimate.items.length > 0 && selectedSummary.totalChecked === estimate.items.length;

  function toggleAllItems() {
    if (allChecked) {
      setUncheckedKeys(Object.fromEntries(estimate.items.map((item) => [getItemKey(item), true])));
    } else {
      setUncheckedKeys({});
    }
    setBatchFeedback(null);
  }

  function toggleItem(itemKey: string) {
    setUncheckedKeys((current) => {
      const next = { ...current };
      if (next[itemKey]) {
        delete next[itemKey];
      } else {
        next[itemKey] = true;
      }
      return next;
    });
    setBatchFeedback(null);
  }

  function adjustItemQty(item: ProcurementItem, delta: number) {
    const key = getItemKey(item);
    const current = getItemQty(item);
    const next = Math.max(1, Math.min(999, current + delta));
    setQtyOverrides((prev) => ({ ...prev, [key]: next }));
    setBatchFeedback(null);
  }

  function handleSelectSwapProduct(itemKey: string, product: Product) {
    setSwappedProducts((current) => ({ ...current, [itemKey]: product }));
    setBatchFeedback(null);
    toast.show(`已替换为 ${product.brand} ${product.catalogNumber}`, 'success');
  }

  function handleBatchAdd() {
    if (!cart) {
      toast.show('当前页面暂未启用购物车，请先导出或复制清单', 'info');
      return;
    }
    if (selectedSummary.totalChecked === 0) {
      toast.show('请先勾选至少一项要加入的实验物料', 'info');
      return;
    }

    const existingQtyByCartKey = new Map<string, number>();
    for (const entry of cart.items) {
      if (!entry.isQuickOrder && !entry.addon) {
        const key = getProductCartKey(entry.product);
        existingQtyByCartKey.set(key, (existingQtyByCartKey.get(key) ?? 0) + entry.quantity);
      }
    }

    const pricedTotals = new Map<string, { product: Product; addQty: number }>();
    let pricedAddedCount = 0;
    let inquiryAddedCount = 0;

    for (const { item, matched, qty, buyable } of selectedSummary.checkedItems) {
      if (buyable && matched) {
        const cartKey = getProductCartKey(matched);
        const existing = pricedTotals.get(cartKey);
        if (existing) {
          existing.addQty += qty;
        } else {
          pricedTotals.set(cartKey, { product: matched, addQty: qty });
        }
        pricedAddedCount += 1;
      } else {
        cart.addQuickOrderItem({
          productId: matched?.id,
          variantId: matched?.variantId,
          spec: matched?.spec ?? undefined,
          name: matched?.name ?? item.name,
          brand: matched?.brand ?? '待确认品牌',
          catalogNumber: matched?.catalogNumber ?? item.name,
          quantity: qty,
          unit: '件',
        });
        inquiryAddedCount += 1;
      }
    }

    for (const [cartKey, entry] of pricedTotals) {
      const baseQty = existingQtyByCartKey.get(cartKey) ?? 0;
      cart.addItem(entry.product);
      if (entry.addQty > 1 || baseQty > 0) {
        cart.updateQuantity(`${cartKey}:promotion:regular`, baseQty + entry.addQty);
      }
    }

    const addedCount = pricedAddedCount + inquiryAddedCount;
    setBatchFeedback({ addedCount, pricedAddedCount, inquiryAddedCount });

    if (pricedAddedCount > 0 && inquiryAddedCount > 0) {
      toast.show(`已加入购物车：${pricedAddedCount} 项可直接结算，${inquiryAddedCount} 项已转入询价清单`, 'success');
    } else if (pricedAddedCount > 0) {
      toast.show(`已将 ${pricedAddedCount} 项物料加入购物车`, 'success');
    } else {
      toast.show(`已将 ${inquiryAddedCount} 项询价物料加入购物车，可直接发起询价`, 'success');
    }
  }

  function exportCsv() {
    const header = ['阶段', '实验物料', '品牌', '货号', '规格', '估算用量', '采购数量', '备注'];
    const rows = estimate.items.map((item) => {
      const matched = getMatchedProduct(item);
      const qty = getItemQty(item);
      return [
        PREP_CATEGORY_LABELS[item.category],
        item.name,
        matched?.brand ?? '待确认品牌',
        matched?.catalogNumber ?? '',
        matched?.spec ?? '',
        `${item.quantity} ${item.unit}`,
        `${qty}`,
        item.note,
      ];
    });

    const csvContent =
      '\uFEFF' + [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSlug = sceneSlug.replace(/[^a-z0-9-]+/gi, '-');
    link.href = url;
    link.download = `${safeSlug}-prep-list.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.show('已导出 CSV 采购表', 'success');
  }

  function updateTargetMolecule(index: number, value: string) {
    setTargetMolecules((current) =>
      current.map((target, targetIndex) => (targetIndex === index ? value : target)),
    );
  }

  function addTargetMolecule() {
    setTargetMolecules((current) => {
      const next = [...current, ''];
      if (sceneSlug === 'elisa' && next.length > 2) {
        setSelected((selectedCurrent) =>
          selectedCurrent.scale === 'multi-target'
            ? selectedCurrent
            : { ...selectedCurrent, scale: 'multi-target' },
        );
      }
      return next;
    });
  }

  function removeTargetMolecule(index: number) {
    setTargetMolecules((current) =>
      current.length > 1 ? current.filter((_, targetIndex) => targetIndex !== index) : current,
    );
  }

  function buildProcurementListText(): string {
    const header = [
      config.title,
      '',
      '【项目参数】',
      ...estimate.metrics.map((metric) => `${metric.label}：${metric.value}`),
      '',
      '【' + ui.listTitle + '】',
    ];

    const lines = estimate.items.map((item) => {
      const matched = getMatchedProduct(item);
      const qty = getItemQty(item);
      const quantity = `${qty} 件（估算 ${item.quantity} ${item.unit}）`;
      const reference = matched
        ? `（参考：${matched.brand} · ${matched.catalogNumber}${matched.spec ? ` / ${matched.spec}` : ''}）`
        : '（按需询价项）';
      return `- ${item.name} · ${quantity}${reference}\n  ${item.note}`;
    });

    const footer = [
      '',
      '说明：用量为估算参考；未绑定货号项可在页面中搜索替换或直接加入询价清单。',
    ];

    return [...header, ...lines, ...footer].join('\n');
  }

  async function copyProcurementList() {
    const text = buildProcurementListText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const { isCompactStainingScene, sampleCountLabel, batchSizeLabel, targetCountLabel } =
    getScenePrepParamLabels(sceneSlug);

  const listLimit = isDesktop ? 16 : 8;
  const visibleItems = expanded ? estimate.items : estimate.items.slice(0, listLimit);

  const procurementListBlock = (
    <div className={`${sceneSurfaceClasses.card} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--surface-border)] px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-[length:var(--type-card-body)] sm:min-h-[36px]">
            <input
              type="checkbox"
              checked={allChecked}
              onChange={toggleAllItems}
              aria-label="全选或取消全选备货清单"
              className={`h-4 w-4 shrink-0 rounded border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${sceneSurfaceClasses.focusRing}`}
            />
            <span className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>
              {ui.listTitle}
            </span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-3 py-1.5 text-[length:var(--type-card-button)] font-medium transition hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.text} ${sceneSurfaceClasses.focusRing}`}
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
            导出 CSV 采购表
          </button>
          <button
            type="button"
            onClick={copyProcurementList}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-3 py-1.5 text-[length:var(--type-card-button)] font-medium transition hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.text} ${sceneSurfaceClasses.focusRing}`}
          >
            <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {copied ? ui.copyListDone : ui.copyListButton}
          </button>
        </div>
      </div>

      <ol className="divide-y divide-[var(--surface-border)]">
        {visibleItems.map((item) => {
          const itemKey = getItemKey(item);
          const checked = isItemChecked(item);
          const qty = getItemQty(item);
          const matchedProduct = getMatchedProduct(item);
          const priceLabel = matchedProduct ? formatProductPriceLabel(matchedProduct) : '按需询价项';
          const isBuyable = Boolean(matchedProduct && isProductDirectlyBuyable(matchedProduct));
          const catalogHref =
            item.productHref ??
            `/products/catalog?keyword=${encodeURIComponent(item.searchQuery || item.name)}`;

          return (
            <li
              key={itemKey}
              className={`px-4 py-3 transition sm:px-5 ${
                checked ? 'bg-[var(--surface-panel)]' : 'bg-[var(--surface-muted)] opacity-75'
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <label className="mt-0.5 flex min-h-[44px] min-w-[28px] shrink-0 cursor-pointer items-start justify-center pt-1 sm:min-h-[28px]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(itemKey)}
                      aria-label={`勾选 ${item.name}`}
                      className={`h-4 w-4 rounded border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${sceneSurfaceClasses.focusRing}`}
                    />
                  </label>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className={`text-[length:var(--type-card-body)] font-medium ${sceneSurfaceClasses.text}`}>
                        {item.name}
                      </p>
                      <span className="rounded-md border border-[var(--brand-color-hairline)] bg-[var(--surface-muted)] px-1.5 py-0.5 text-[length:var(--type-card-meta)] tabular-nums text-[var(--brand-color-text-secondary)]">
                        建议 {item.quantity} {item.unit}
                      </span>
                    </div>
                    <p
                      className={`mt-1 text-[length:var(--type-card-meta)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}
                    >
                      {item.note}
                    </p>

                    {matchedProduct ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-brand border border-[var(--brand-color-hairline)] bg-[var(--surface-muted)] p-2.5">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-brand border border-[var(--brand-color-hairline)] bg-white">
                          {matchedProduct.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={matchedProduct.imageUrl}
                              alt={matchedProduct.name}
                              className="h-full w-full object-contain p-0.5"
                              loading="lazy"
                            />
                          ) : (
                            <Package className="h-4 w-4 text-neutral-400" aria-hidden />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/products/${encodeURIComponent(matchedProduct.id)}`}
                            className={`inline-flex max-w-full flex-wrap items-center gap-x-1.5 text-[length:var(--type-card-meta)] font-medium text-[var(--brand-color-text-interactive)] hover:underline ${sceneSurfaceClasses.focusRing}`}
                          >
                            <span>{matchedProduct.brand}</span>
                            <span aria-hidden>·</span>
                            <span className="font-mono">{matchedProduct.catalogNumber}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                          </Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[length:var(--type-card-meta)]">
                            {matchedProduct.spec ? (
                              <span className={sceneSurfaceClasses.mutedText}>
                                规格：{matchedProduct.spec}
                              </span>
                            ) : null}
                            <span
                              className={`inline-flex items-center gap-1.5 tabular-nums ${
                                isBuyable
                                  ? 'font-medium text-[var(--brand-color-text-interactive)]'
                                  : sceneSurfaceClasses.mutedText
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                  isBuyable
                                    ? 'bg-[var(--brand-color-success)]'
                                    : 'bg-[var(--brand-color-warning)]'
                                }`}
                                aria-hidden
                              />
                              {priceLabel}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSwapTargetItem(item)}
                          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-3 py-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)] active:scale-[0.975] sm:min-h-[34px] ${sceneSurfaceClasses.focusRing}`}
                        >
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          换货号
                        </button>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-brand border border-dashed border-[var(--surface-border)] bg-[var(--surface-muted)] px-3 py-2">
                        <span className="inline-flex items-center gap-1.5 text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-color-warning)]"
                            aria-hidden
                          />
                          按需询价项
                        </span>
                        <div className="ml-auto flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSwapTargetItem(item)}
                            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)] px-3 py-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)] active:scale-[0.975] sm:min-h-[34px] ${sceneSurfaceClasses.focusRing}`}
                          >
                            <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            搜同款换货号
                          </button>
                          <Link
                            href={catalogHref}
                            className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-2.5 py-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-secondary)] transition hover:bg-[var(--surface-hover)] hover:text-[var(--brand-color-text-interactive)] sm:min-h-[34px] ${sceneSurfaceClasses.focusRing}`}
                          >
                            浏览目录
                            <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-end pl-10 sm:pl-0">
                  <div
                    className="inline-flex items-center rounded-brand border border-[var(--surface-border)] bg-[var(--surface-panel)]"
                    role="group"
                    aria-label={`${item.name} 采购数量`}
                  >
                    <button
                      type="button"
                      onClick={() => adjustItemQty(item, -1)}
                      disabled={qty <= 1}
                      aria-label={`减少 ${item.name} 数量`}
                      className={`inline-flex min-h-[44px] w-10 items-center justify-center rounded-l-brand text-[var(--brand-color-text)] transition hover:bg-[var(--surface-hover)] disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[36px] sm:w-8 ${sceneSurfaceClasses.focusRing}`}
                    >
                      <Minus className="h-3.5 w-3.5" aria-hidden />
                    </button>
                    <span className="min-w-[2.5rem] px-2 text-center text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustItemQty(item, 1)}
                      aria-label={`增加 ${item.name} 数量`}
                      className={`inline-flex min-h-[44px] w-10 items-center justify-center rounded-r-brand text-[var(--brand-color-text)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] sm:w-8 ${sceneSurfaceClasses.focusRing}`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {estimate.items.length > listLimit || expanded ? (
        <div className="border-t border-[var(--surface-border)] px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 px-4 py-2 text-[length:var(--type-button)] font-medium transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text} ${sceneSurfaceClasses.focusRing}`}
          >
            {expanded ? '收起清单' : '展开全部清单'}
          </button>
        </div>
      ) : null}

      <div className="border-t border-[var(--surface-border)] bg-[var(--surface-muted)] px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className={`text-[length:var(--type-body)] font-medium tabular-nums ${sceneSurfaceClasses.text}`}>
              已勾选 {selectedSummary.totalChecked} 项准备加入
            </p>
            <p className={`mt-0.5 text-[length:var(--type-card-meta)] tabular-nums ${sceneSurfaceClasses.mutedText}`}>
              {selectedSummary.totalChecked === 0
                ? '勾选需要采购的试剂或耗材即可批量操作'
                : `${selectedSummary.pricedCount} 项可直接加车 · ${selectedSummary.inquiryCount} 项将转入询价清单`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBatchAdd}
              disabled={selectedSummary.totalChecked === 0}
              className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-brand bg-[var(--brand-color-primary)] px-5 py-2.5 text-[length:var(--type-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] disabled:cursor-not-allowed disabled:opacity-50 ${sceneSurfaceClasses.focusRing}`}
            >
              <ShoppingCart className="h-4 w-4 shrink-0" aria-hidden />
              一键加入购物车 / 批量询价
            </button>
          </div>
        </div>

        {batchFeedback ? (
          <div
            role="status"
            className="mt-3 flex flex-col gap-2.5 rounded-brand border border-[var(--brand-color-success-border)] bg-[var(--brand-color-success-bg)] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="inline-flex items-center gap-2 text-[length:var(--type-card-body)] font-medium text-[var(--brand-color-success-text)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />
              <span className="tabular-nums">
                已加入 {batchFeedback.addedCount} 项
                {batchFeedback.pricedAddedCount > 0 && batchFeedback.inquiryAddedCount > 0
                  ? `（${batchFeedback.pricedAddedCount} 项可直接结算，${batchFeedback.inquiryAddedCount} 项已转入询价）`
                  : ''}
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/cart"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand bg-[var(--brand-color-primary)] px-3.5 py-1.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-primary-text)] transition hover:bg-[var(--brand-color-primary-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.focusRing}`}
              >
                前往购物车结算
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
              </Link>
              {batchFeedback.inquiryAddedCount > 0 ? (
                <Link
                  href="/inquiry"
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--surface-panel)] px-3.5 py-1.5 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] active:scale-[0.975] sm:min-h-[36px] ${sceneSurfaceClasses.focusRing}`}
                >
                  带单直接去询价
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <section className={`mb-8 ${sceneSurfaceClasses.section} p-4 sm:p-5`}>
      <div className="mb-5">
        <div>
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-1 text-[length:var(--type-meta)] font-medium text-[var(--brand-color-text-interactive)]">
            <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {ui.sectionBadge}
          </div>
          <h2
            className={`text-[length:var(--type-section-mobile)] font-medium leading-[var(--type-leading-section)] tracking-[var(--type-tracking-section)] sm:text-[length:var(--type-section)] ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}
          >
            {config.title}
          </h2>
          <p className={`mt-1 text-[length:var(--type-body)] leading-[var(--type-leading-body)] ${sceneSurfaceClasses.mutedText}`}>
            {config.summary}
          </p>
        </div>
      </div>

      {sceneSlug === 'western-blot' ? (
        <div className="space-y-4">
          <div className={`${sceneSurfaceClasses.card} p-4`}>
            <div className="mb-3">
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.conditionsTitle}</p>
              <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${sceneSurfaceClasses.mutedText}`}>{ui.conditionsHint}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {configGroups.map((group) => (
                <div key={group.id}>
                  <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${sceneSurfaceClasses.mutedText}`}>{group.label}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                    {group.options.map((option) => {
                      const isActive = selected[group.id] === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setSelected((current) => ({ ...current, [group.id]: option.id }))}
                          className={`min-h-[44px] rounded-brand border px-3 py-2.5 text-left transition ${sceneSurfaceClasses.focusRing} ${
                            isActive
                              ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                              : `${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text} hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)]`
                          }`}
                        >
                          <span className="block text-[length:var(--type-card-body)] font-medium">{option.label}</span>
                          <span
                            className={`mt-0.5 block text-[length:var(--type-card-meta)] leading-[var(--type-leading-body)] ${
                              isActive ? 'text-[var(--brand-color-text-interactive)]' : sceneSurfaceClasses.mutedText
                            }`}
                          >
                            {option.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={`${sceneSurfaceClasses.subPanel} p-4`}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Calculator className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.paramsTitle}</p>
              <p className={`ml-auto text-[length:var(--type-card-meta)] ${sceneSurfaceClasses.mutedText}`}>{ui.planHint}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                样本数量
                <input
                  type="number"
                  min={1}
                  value={sampleCount}
                  onChange={(event) => setSampleCount(Math.max(1, Number(event.target.value) || 1))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                每块胶泳道数
                <input
                  type="number"
                  min={6}
                  max={20}
                  value={lanesPerGel}
                  onChange={(event) => setLanesPerGel(Math.max(6, Number(event.target.value) || 10))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                每胶预留泳道
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={reservedLanes}
                  onChange={(event) => setReservedLanes(Math.max(1, Number(event.target.value) || 2))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                检测目标数量
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={wbBlotCount}
                  onChange={(event) => setWbBlotCount(Math.max(1, Number(event.target.value) || 1))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {estimate.metrics.map((metric) => (
                <div key={metric.label} className="rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-2">
                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{metric.label}</p>
                  <p className="mt-0.5 text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">{metric.value}</p>
                </div>
              ))}
            </div>
          </div>

          {procurementListBlock}
        </div>
      ) : isCompactStainingScene ? (
        <div className="space-y-4">
          <div className={`${sceneSurfaceClasses.card} p-4`}>
            <div className="mb-3">
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.conditionsTitle}</p>
              <p className={`mt-0.5 text-[length:var(--type-card-meta)] ${sceneSurfaceClasses.mutedText}`}>{ui.conditionsHint}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {configGroups.map((group) => (
                <div key={group.id}>
                  <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${sceneSurfaceClasses.mutedText}`}>{group.label}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                    {group.options.map((option) => {
                      const isActive = selected[group.id] === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setSelected((current) => ({ ...current, [group.id]: option.id }))}
                          className={`min-h-[44px] rounded-brand border px-3 py-2.5 text-left transition ${sceneSurfaceClasses.focusRing} ${
                            isActive
                              ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                              : `${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text} hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)]`
                          }`}
                        >
                          <span className="block text-[length:var(--type-card-body)] font-medium">{option.label}</span>
                          <span
                            className={`mt-0.5 block text-[length:var(--type-card-meta)] leading-[var(--type-leading-body)] ${
                              isActive ? 'text-[var(--brand-color-text-interactive)]' : sceneSurfaceClasses.mutedText
                            }`}
                          >
                            {option.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={`${sceneSurfaceClasses.subPanel} p-4`}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Calculator className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
              <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.paramsTitle}</p>
              <p className={`ml-auto text-[length:var(--type-card-meta)] ${sceneSurfaceClasses.mutedText}`}>{ui.planHint}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                {sampleCountLabel}
                <input
                  type="number"
                  min={1}
                  value={sampleCount}
                  onChange={(event) => setSampleCount(Math.max(1, Number(event.target.value) || 1))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                {batchSizeLabel}
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={lanesPerGel}
                  onChange={(event) => setLanesPerGel(Math.max(1, Number(event.target.value) || 12))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
              <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                {targetCountLabel}
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={wbBlotCount}
                  onChange={(event) => setWbBlotCount(Math.max(1, Number(event.target.value) || 1))}
                  className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                />
              </label>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {estimate.metrics.map((metric) => (
                <div key={metric.label} className="rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-2">
                  <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{metric.label}</p>
                  <p className="mt-0.5 text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">{metric.value}</p>
                </div>
              ))}
            </div>
          </div>

          {procurementListBlock}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[0.78fr_1.22fr] lg:items-start">
          <div className={`${sceneSurfaceClasses.subPanel} p-4`}>
            <div className="mb-4">
              <p className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}>{ui.planTitle}</p>
              <p className={`mt-1 text-[length:var(--type-card-body)] ${sceneSurfaceClasses.mutedText}`}>{ui.planHint}</p>
            </div>

            <div className={`${sceneSurfaceClasses.card} p-4`}>
              <p className={`mb-1 text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.conditionsTitle}</p>
              <p className={`mb-3 text-[length:var(--type-card-meta)] ${sceneSurfaceClasses.mutedText}`}>{ui.conditionsHint}</p>
              <div className="space-y-4">
                {configGroups.map((group) => (
                  <div key={group.id}>
                    <p className={`mb-2 text-[length:var(--type-card-meta)] font-medium ${sceneSurfaceClasses.mutedText}`}>{group.label}</p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
                      {group.options.map((option) => {
                        const isActive = selected[group.id] === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setSelected((current) => ({ ...current, [group.id]: option.id }))}
                            className={`min-h-[44px] rounded-brand border px-3 py-2.5 text-left transition ${sceneSurfaceClasses.focusRing} ${
                              isActive
                                ? 'border-[var(--brand-color-primary-border)] bg-[var(--surface-active)] text-[var(--brand-color-text)]'
                                : `${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text} hover:border-[var(--brand-color-primary-border)] hover:bg-[var(--surface-hover)]`
                            }`}
                          >
                            <span className="block text-[length:var(--type-card-body)] font-medium">{option.label}</span>
                            <span
                              className={`mt-1 block text-[length:var(--type-card-meta)] leading-[var(--type-leading-body)] ${
                                isActive ? 'text-[var(--brand-color-text-interactive)]' : sceneSurfaceClasses.mutedText
                              }`}
                            >
                              {option.description}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className={`mt-4 ${sceneSurfaceClasses.card} p-4`}>
              <div className="mb-4 flex items-center gap-2">
                <Calculator className="h-4 w-4 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
                <p className={`text-[length:var(--type-card-title-compact)] font-medium ${sceneSurfaceClasses.text}`}>{ui.paramsTitle}</p>
              </div>
              <div className="grid gap-3">
                <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  样本数量
                  <input
                    type="number"
                    min={1}
                    value={sampleCount}
                    onChange={(event) => setSampleCount(Math.max(1, Number(event.target.value) || 1))}
                    className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                  />
                </label>
                <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  种属
                  <select
                    value={species}
                    onChange={(event) => setSpecies(event.target.value)}
                    className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                  >
                    <option value="Human">Human</option>
                    <option value="Mouse">Mouse</option>
                    <option value="Rat">Rat</option>
                    <option value="Monkey">Monkey</option>
                    <option value="Rabbit">Rabbit</option>
                    <option value="">其他/不限定</option>
                  </select>
                </label>
                <div className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span>目标分子</span>
                    <button
                      type="button"
                      onClick={addTargetMolecule}
                      className={`inline-flex min-h-[44px] items-center gap-1 rounded-brand px-3 py-1 text-[length:var(--type-card-button)] font-medium text-[var(--brand-color-text-interactive)] transition hover:bg-[var(--surface-hover)] sm:min-h-[36px] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      追加
                    </button>
                  </div>
                  {isMultiTargetElisa || targetMolecules.length > 1 ? (
                    <p className="mb-2 rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-2 text-[length:var(--type-card-meta)] leading-[var(--type-leading-body)] text-[var(--brand-color-text-interactive)]">
                      已按多指标处理；各目标会分别匹配试剂盒并计入配套建议。
                    </p>
                  ) : null}
                  <div className="space-y-2">
                    {targetMolecules.map((target, index) => (
                      <div key={index} className="flex gap-2">
                        <input
                          value={target}
                          onChange={(event) => updateTargetMolecule(index, event.target.value)}
                          placeholder="如 TNF alpha / IL-6 / VEGF"
                          className={`min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                        />
                        {isMultiTargetElisa && targetMolecules.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => removeTargetMolecule(index)}
                            className={`inline-flex h-[44px] w-[44px] flex-shrink-0 items-center justify-center rounded-brand text-[var(--brand-color-error-text)] hover:bg-[var(--brand-color-error-bg)] sm:h-10 sm:w-10 ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.focusRing}`}
                            aria-label="删除目标分子"
                          >
                            <Trash2 className="h-4 w-4 shrink-0" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
                <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  每个样本复孔数
                  <select
                    value={replicateMode}
                    onChange={(event) => setReplicateMode(event.target.value as '3' | '4' | '5' | 'custom')}
                    className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                  >
                    <option value="3">3 复孔</option>
                    <option value="4">4 复孔</option>
                    <option value="5">5 复孔</option>
                    <option value="custom">自定义</option>
                  </select>
                </label>
                {replicateMode === 'custom' ? (
                  <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                    自定义复孔数
                    <input
                      type="number"
                      min={3}
                      max={24}
                      value={customReplicates}
                      onChange={(event) => setCustomReplicates(Math.max(3, Number(event.target.value) || 3))}
                      className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                    />
                  </label>
                ) : null}
                <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  标准曲线点数
                  <input
                    type="number"
                    min={4}
                    max={12}
                    value={standardPoints}
                    onChange={(event) => setStandardPoints(Math.max(4, Number(event.target.value) || 8))}
                    className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                  />
                </label>
                <label className={`text-[length:var(--type-card-body)] ${sceneSurfaceClasses.text}`}>
                  预留/边缘/备用孔
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={reserveWells}
                    onChange={(event) => setReserveWells(Math.max(0, Number(event.target.value) || 0))}
                    className={`mt-1 min-h-[44px] w-full px-3 py-2 text-[length:var(--type-body)] tabular-nums sm:min-h-[40px] ${sceneSurfaceClasses.input} ${sceneSurfaceClasses.focusRing}`}
                  />
                </label>
                <label className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-brand px-3 py-2 text-[length:var(--type-card-body)] ${sceneSurfaceClasses.card} ${sceneSurfaceClasses.text}`}>
                  <input
                    type="checkbox"
                    checked={includeControls}
                    onChange={(event) => setIncludeControls(event.target.checked)}
                    className={`h-4 w-4 shrink-0 rounded border-[var(--surface-border)] accent-[var(--brand-color-primary)] ${sceneSurfaceClasses.focusRing}`}
                  />
                  <span>加入阳性/阴性对照复孔</span>
                </label>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div className={`${sceneSurfaceClasses.card} p-4`}>
              <div className="mb-4">
                <div className="flex items-center gap-2">
                  <PackageCheck className="h-5 w-5 shrink-0 text-[var(--brand-color-text-interactive)]" aria-hidden />
                  <p className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.headingBalance} ${sceneSurfaceClasses.text}`}>{ui.estimateTitle}</p>
                </div>
                <p className={`mt-1 text-[length:var(--type-card-body)] ${sceneSurfaceClasses.mutedText}`}>{ui.estimateHint}</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {estimate.metrics.map((metric) => (
                  <div key={metric.label} className="rounded-brand border border-[var(--brand-color-primary-border)] bg-[var(--surface-badge)] px-3 py-2">
                    <p className="text-[length:var(--type-card-meta)] text-[var(--brand-color-text-secondary)]">{metric.label}</p>
                    <p className="mt-1 text-[length:var(--type-card-body)] font-medium tabular-nums text-[var(--brand-color-text)]">{metric.value}</p>
                  </div>
                ))}
              </div>
            </div>

            {procurementListBlock}
          </div>
        </div>
      )}

      <SceneSkuSwapDrawer
        open={Boolean(swapTargetItem)}
        sceneSlug={sceneSlug}
        item={swapTargetItem}
        currentProduct={swapTargetItem ? getMatchedProduct(swapTargetItem) : null}
        onClose={() => setSwapTargetItem(null)}
        onSelect={handleSelectSwapProduct}
      />
    </section>
  );
}
