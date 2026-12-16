'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useId, useRef, useState, type KeyboardEvent } from 'react';
import { FileSpreadsheet, SlidersHorizontal } from 'lucide-react';
import { BrandDefaultDiscountForm } from '@/components/admin/BrandDefaultDiscountForm';
import { BatchesHistoryTab } from '@/components/admin/pricing/BatchesHistoryTab';
import { ImportAdjustmentPanel } from '@/components/admin/pricing/ImportAdjustmentPanel';
import { PlanPreviewSection } from '@/components/admin/pricing/PlanPreviewSection';
import { RuleAdjustmentPanel } from '@/components/admin/pricing/RuleAdjustmentPanel';
import { usePricingQuery } from '@/components/admin/pricing/pricing-api';
import { pricingAlert, pricingButton } from '@/components/admin/pricing/pricing-display';
import { PRICING_API, type MetaStatus, type PlanPreview, type PricingMeta, type PricingMode } from '@/components/admin/pricing/types';
import { AdminPageHeader } from '@/components/admin/workbench';
import { workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { canReadProductCostPrice } from '@/lib/admin-permissions';
import { uiSurfaces } from '@/lib/ui-surfaces';

const tabs = [
  { id: 'new', label: '新建调价任务' },
  { id: 'brand', label: '品牌默认折扣' },
  { id: 'batches', label: '调价历史与回滚' },
] as const;
type Tab = typeof tabs[number]['id'];
const modes = [
  { id: 'import', name: '文件导入调价', Icon: FileSpreadsheet },
  { id: 'rule', name: '规则批量调价', Icon: SlidersHorizontal },
] as const;

function BrandDiscountTab({ canWrite }: { canWrite: boolean }) {
  const [selectedBrand, setSelectedBrand] = useState('');
  const [revision, setRevision] = useState(0);
  const meta = usePricingQuery<PricingMeta>(`${PRICING_API}/meta?search=`, '品牌列表加载失败，请重试。', revision);
  const brands = meta.data?.brands ?? [];

  return (
    <div className="space-y-4">
      <div className={`rounded-[var(--brand-border-radius-lg)] p-4 ${uiSurfaces.panel}`}>
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium">
          <span>选择品牌</span>
          <select
            aria-label="选择设置全店默认折扣的品牌"
            value={selectedBrand}
            onChange={(event) => setSelectedBrand(event.target.value)}
            className={`${uiSurfaces.input} ${workbenchControl} min-w-[14rem]`}
          >
            <option value="">{meta.loading ? '正在加载品牌…' : '请选择品牌'}</option>
            {brands.map((brand) => (
              <option key={brand} value={brand}>{brand}</option>
            ))}
          </select>
        </label>
        {meta.error && (
          <p role="alert" className={`${pricingAlert} mt-3`}>
            {meta.error}{' '}
            <button type="button" className={pricingButton} onClick={() => setRevision((value) => value + 1)}>
              重新加载品牌
            </button>
          </p>
        )}
      </div>
      <BrandDefaultDiscountForm key={selectedBrand} brand={selectedBrand} canWrite={canWrite} />
    </div>
  );
}

function NewAdjustment({ canWrite, canReadCostPrice, applying, onApplying, onOpenBatch }: {
  canWrite: boolean;
  canReadCostPrice: boolean;
  applying: boolean;
  onApplying: (running: boolean) => void;
  onOpenBatch: (id: string) => void;
}) {
  const [mode, setMode] = useState<PricingMode>('import');
  const [visitedRule, setVisitedRule] = useState(false);
  const [rulePreview, setRulePreview] = useState<PlanPreview>();
  const [rulePending, setRulePending] = useState(false);
  const [revision, setRevision] = useState(0);
  const meta = usePricingQuery<PricingMeta>(`${PRICING_API}/meta?search=`, '调价范围加载失败，请重试。', revision);
  const metaStatus: MetaStatus = meta.loading ? 'loading'
    : typeof meta.data?.canReadCostPrice === 'boolean' && typeof meta.data?.canEditCostPrice === 'boolean' ? 'ready' : 'error';
  const costPermissionKnown = metaStatus === 'ready';
  // Both the access response and metadata must grant visibility. This keeps a
  // malformed or stale metadata response from revealing cost prices.
  const canReadCost = costPermissionKnown && canReadCostPrice && meta.data?.canReadCostPrice === true;
  const canEditCostPrice = canWrite && canReadCost && meta.data?.canEditCostPrice === true;

  return (
    <div className="space-y-4">
      <div role="group" aria-label="调价方式" className="flex flex-wrap gap-2">
        {modes.map(({ id, name, Icon }) => (
          <button type="button" key={id} aria-pressed={mode === id} disabled={applying}
            className={`${uiSurfaces.button} ${workbenchControl} ${mode === id ? workbenchSelected : ''}`}
            onClick={() => {
              setMode(id);
              if (id === 'rule') setVisitedRule(true);
            }}>
            <Icon size={16} aria-hidden="true" /> {name}
          </button>
        ))}
      </div>
      {metaStatus === 'error' && <div role="alert" className={pricingAlert}>{meta.error ?? '调价权限信息不完整，请重试。'}{' '}
        <button type="button" className={pricingButton} onClick={() => setRevision(value => value + 1)}>重新加载调价范围</button>
      </div>}
      <div hidden={mode !== 'import'}>
        <ImportAdjustmentPanel canWrite={canWrite} canReadCostPrice={canReadCost} canEditCostPrice={canEditCostPrice}
          metaStatus={metaStatus} costPermissionKnown={costPermissionKnown} onApplying={onApplying} onOpenBatch={onOpenBatch} />
      </div>
      <div hidden={mode !== 'rule'}>
        {visitedRule && (
          <div className="space-y-5">
            <RuleAdjustmentPanel meta={meta.data} canEditCostPrice={canEditCostPrice} disabled={applying || rulePending} onPreview={setRulePreview} />
            {rulePreview && <PlanPreviewSection preview={rulePreview} canWrite={canWrite} canEditCostPrice={canEditCostPrice}
              canReadCostPrice={canReadCost} metaStatus={metaStatus} costPermissionKnown={costPermissionKnown}
              onApplying={onApplying} onExecutionPending={setRulePending} onClosePreview={() => setRulePreview(undefined)} onOpenBatch={onOpenBatch} />}
          </div>
        )}
      </div>
    </div>
  );
}

export default function PricingAdjustmentsPage() {
  return (
    <Suspense fallback={<p role="status" className={uiSurfaces.textSecondary}>正在加载集中调价</p>}>
      <PricingWorkbench />
    </Suspense>
  );
}

function PricingWorkbench() {
  const params = useSearchParams();
  const requestedTab = params?.get('tab');
  const initialTab: Tab = requestedTab === 'batches' ? 'batches' : requestedTab === 'brand' ? 'brand' : 'new';
  const [view, setView] = useState<{ tab: Tab; batchId?: string }>(() => ({
    tab: initialTab,
    batchId: initialTab === 'batches' ? params?.get('batchId') || undefined : undefined,
  }));
  const [visitedNew, setVisitedNew] = useState(initialTab === 'new');
  const [applying, setApplying] = useState(false);
  const tabId = useId();
  const tabList = useRef<HTMLDivElement>(null);
  const access = usePricingQuery<{ permissions: string[] }>('/api/admin/access?view=current', '调价权限加载失败。');
  const permissions = access.data?.permissions ?? [];
  const canWrite = permissions.includes('pricing.write');
  const canReadCostPrice = canReadProductCostPrice(permissions);

  function openView(tab: Tab, batchId?: string) {
    if (applying) return;
    setView({ tab, batchId });
    if (tab === 'new') setVisitedNew(true);
    const url = new URL(window.location.href);
    if (tab === 'batches' || tab === 'brand') url.searchParams.set('tab', tab);
    else url.searchParams.delete('tab');
    if (batchId) url.searchParams.set('batchId', batchId);
    else url.searchParams.delete('batchId');
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const positions: Partial<Record<string, number>> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0, End: tabs.length - 1,
    };
    const target = positions[event.key];
    if (applying || target === undefined) return;
    event.preventDefault();
    if (tabs[target].id !== view.tab) openView(tabs[target].id);
    tabList.current?.querySelectorAll('button')[target]?.focus();
  }

  return (
    <div className="space-y-5 pb-12">
      <AdminPageHeader title="集中调价" description="预览并批量调整商品价格，在历史中查看执行明细或回滚。"
        secondaryActions={<>
          <Link href="/admin/promotions" className={pricingButton}>管理促销规则</Link>
          <Link href="/admin/products" className={pricingButton}>商品库建档与导入</Link>
        </>} />
      {access.error && <p role="alert" className={pricingAlert}>{access.error}</p>}
      <div ref={tabList} role="tablist" aria-label="集中调价工作区"
        className={`flex flex-wrap gap-2 rounded-[var(--brand-border-radius-lg)] p-2 ${uiSurfaces.toolbar}`}>
        {tabs.map(({ id, label }, index) => (
          <button key={id} type="button" id={`${tabId}-${id}-tab`} role="tab" aria-controls={`${tabId}-${id}-panel`}
            aria-selected={view.tab === id} tabIndex={view.tab === id ? 0 : -1} disabled={applying && view.tab !== id}
            className={`px-4 font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${view.tab === id ? workbenchSelected : ''}`}
            onClick={() => { if (view.tab !== id) openView(id); }} onKeyDown={event => moveTab(event, index)}>
            {label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`${tabId}-new-panel`} aria-labelledby={`${tabId}-new-tab`} hidden={view.tab !== 'new'}>
        {visitedNew && <NewAdjustment canWrite={canWrite} canReadCostPrice={canReadCostPrice} applying={applying} onApplying={setApplying}
          onOpenBatch={id => openView('batches', id)} />}
      </section>
      <section role="tabpanel" id={`${tabId}-brand-panel`} aria-labelledby={`${tabId}-brand-tab`} hidden={view.tab !== 'brand'}>
        {view.tab === 'brand' && <BrandDiscountTab canWrite={canWrite} />}
      </section>
      <section role="tabpanel" id={`${tabId}-batches-panel`} aria-labelledby={`${tabId}-batches-tab`} hidden={view.tab !== 'batches'}>
        {view.tab === 'batches' && <BatchesHistoryTab batchId={view.batchId} canWrite={canWrite} canReadCostPrice={canReadCostPrice}
          onOpenBatch={id => openView('batches', id)} onCloseBatch={() => openView('batches')} />}
      </section>
    </div>
  );
}
