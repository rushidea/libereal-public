'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { InventoryAccountDrawer } from '@/components/admin/inventory/InventoryAccountDrawer';
import { OwnReceiptModal } from '@/components/admin/inventory/OwnReceiptModal';
import { OwnStockTab } from '@/components/admin/inventory/OwnStockTab';
import { SupplierStockTab } from '@/components/admin/inventory/SupplierStockTab';
import { SupplierSyncWizard } from '@/components/admin/inventory/SupplierSyncWizard';
import { AdminPageHeader } from '@/components/admin/workbench';
import { workbenchControl, workbenchSelected } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

const tabs = [
  { id: 'own', label: '自有现货与批次' },
  { id: 'supplier', label: '厂家同步库存' },
] as const;

type Tab = (typeof tabs)[number]['id'];
type Drawer = { type: 'receipt' | 'sync' } | { type: 'account'; id: string };

export default function InventoryPage() {
  return (
    <Suspense fallback={<p role="status" className={uiSurfaces.textSecondary}>正在加载库存</p>}>
      <InventoryWorkbench />
    </Suspense>
  );
}

function InventoryWorkbench() {
  const search = useSearchParams()?.get('search') ?? '';
  const [tab, setTab] = useState<Tab>('own');
  const [drawer, setDrawer] = useState<Drawer>();
  const [revision, setRevision] = useState(0);
  const [canWrite, setCanWrite] = useState(false);
  const tabListId = useId();
  const tabList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/admin/access?view=current', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.permissions)) {
          setCanWrite(data.permissions.includes('inventory.write'));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  function updateSearch(value: string) {
    const url = new URL(window.location.href);
    const term = value.trim();
    if (term) url.searchParams.set('search', term);
    else url.searchParams.delete('search');
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const positions: Partial<Record<string, number>> = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    };
    const target = positions[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setTab(tabs[target].id);
    tabList.current?.querySelectorAll('button')[target]?.focus();
  }

  const refresh = () => setRevision((value) => value + 1);

  return (
    <div className="space-y-5 pb-12">
      <AdminPageHeader
        title="库存与批次"
        primaryAction={canWrite ? (tab === 'own'
          ? { label: '+ 现货入库', onClick: () => setDrawer({ type: 'receipt' }) }
          : { label: '厂家批量同步', onClick: () => setDrawer({ type: 'sync' }) }) : undefined}
      />
      <div ref={tabList} role="tablist" aria-label="库存池" className={`flex flex-wrap gap-2 rounded-[var(--brand-border-radius-lg)] p-2 ${uiSurfaces.toolbar}`}>
        {tabs.map(({ id, label }, index) => (
          <button
            key={id}
            type="button"
            id={`${tabListId}-${id}-tab`}
            aria-controls={`${tabListId}-${id}-panel`}
            aria-selected={tab === id}
            role="tab"
            tabIndex={tab === id ? 0 : -1}
            className={`px-4 font-medium ${uiSurfaces.ghostPill} ${workbenchControl} ${tab === id ? workbenchSelected : ''}`}
            onClick={() => setTab(id)}
            onKeyDown={(event) => moveTab(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`${tabListId}-own-panel`} aria-labelledby={`${tabListId}-own-tab`} hidden={tab !== 'own'}>
        {tab === 'own' && <OwnStockTab search={search} onSearchChange={updateSearch} revision={revision} onOpenAccount={(id) => setDrawer({ type: 'account', id })} />}
      </section>
      <section role="tabpanel" id={`${tabListId}-supplier-panel`} aria-labelledby={`${tabListId}-supplier-tab`} hidden={tab !== 'supplier'}>
        {tab === 'supplier' && <SupplierStockTab search={search} onSearchChange={updateSearch} canWrite={canWrite} revision={revision} onChanged={refresh} />}
      </section>
      {drawer?.type === 'account' && (
        <InventoryAccountDrawer key={drawer.id} accountId={drawer.id} canWrite={canWrite} onClose={() => setDrawer(undefined)} onChanged={refresh} />
      )}
      {canWrite && drawer?.type === 'receipt' && (
        <OwnReceiptModal onClose={() => setDrawer(undefined)} onReceived={(id) => { refresh(); setDrawer({ type: 'account', id }); }} />
      )}
      {canWrite && drawer?.type === 'sync' && (
        <SupplierSyncWizard onClose={() => setDrawer(undefined)} onApplied={() => { refresh(); setDrawer(undefined); }} />
      )}
    </div>
  );
}
