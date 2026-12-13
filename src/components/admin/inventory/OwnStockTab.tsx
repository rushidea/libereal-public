'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AdminFilterBar, AdminPagination, AdminStatCards, adminErrorMessage, type AdminStatTone } from '@/components/admin/workbench';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';
import { ownAlertLabels, stockModeLabels, type OwnAlert, type OwnStockAccount, type OwnStockList } from './types';

type Props = {
  search: string;
  onSearchChange: (search: string) => void;
  revision: number;
  onOpenAccount: (accountId: string) => void;
};

const alertTones: Record<OwnAlert, AdminStatTone> = {
  all: 'default', expiring_soon: 'warning', expired: 'error', low_stock: 'warning', reserved: 'info', inbound: 'info',
};
const rowAlerts = {
  expired: ownAlertLabels.expired,
  expiring_soon: ownAlertLabels.expiring_soon,
  low_stock: ownAlertLabels.low_stock,
  quarantined: '有隔离批次',
} as const;
const rowAlertKeys = Object.keys(rowAlerts) as Array<keyof typeof rowAlerts>;
const alerts = Object.keys(ownAlertLabels) as OwnAlert[];

const quantity = (value: number) => value < 0 ? '未知' : value.toLocaleString('zh-CN');
const rowLink = `inline-flex min-h-11 items-center rounded ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`;

type ListResponse = { key: string; data: OwnStockList } | { key: string; error: string };

export function OwnStockTab({ search, onSearchChange, revision, onOpenAccount }: Props) {
  const [query, setQuery] = useState({ search, alert: 'all' as OwnAlert, page: 1, pageSize: 25 });
  if (query.search !== search) setQuery({ ...query, search, page: 1 });
  const { alert, page, pageSize } = query;
  const [response, setResponse] = useState<ListResponse>();
  const [counts, setCounts] = useState<{ search: string; values: OwnStockList['alertCounts'] }>();
  const [retry, setRetry] = useState(0);
  const params = new URLSearchParams({ search, alert, page: String(page), pageSize: String(pageSize) });
  const listUrl = `/api/admin/inventory?${params}`;
  const requestKey = `${revision}/${retry}/${listUrl}`;
  const current = response?.key === requestKey ? response : undefined;
  const list = current && 'data' in current ? current.data : undefined;
  const error = current && 'error' in current ? current.error : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const fallback = '库存列表加载失败，请重试。';
    async function load() {
      try {
        const result = await fetch(listUrl, { cache: 'no-store', signal: controller.signal });
        const data = await result.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (!result.ok || !data) {
          setResponse({ key: requestKey, error: adminErrorMessage(data?.error, { status: result.status, fallback }) });
          return;
        }
        const stock: OwnStockList = data;
        setCounts({ search, values: stock.alertCounts });
        const lastPage = Math.max(1, Math.ceil(stock.total / stock.pageSize));
        if (page > lastPage) {
          setQuery((previous) => ({ ...previous, page: lastPage }));
          return;
        }
        setResponse({ key: requestKey, data: stock });
      } catch {
        if (!controller.signal.aborted) setResponse({ key: requestKey, error: fallback });
      }
    }
    void load();
    return () => controller.abort();
  }, [listUrl, page, requestKey, search]);

  const selectAlert = (selected: OwnAlert) => setQuery((previous) => ({ ...previous, alert: selected, page: 1 }));

  return (
    <div className="space-y-4">
      <AdminStatCards
        label="自有现货统计"
        cards={alerts.map((key) => ({
          id: key,
          label: ownAlertLabels[key],
          value: (counts?.search === search ? counts.values?.[key] : undefined) ?? '—',
          active: alert === key,
          tone: alertTones[key],
        }))}
        onSelect={(selected) => selectAlert((selected as OwnAlert | null) ?? 'all')}
      />
      <AdminFilterBar
        value={search}
        onSearch={onSearchChange}
        searchLabel="搜索自有现货"
        placeholder="商品名称、货号、规格货号或批次号"
        onReset={() => { selectAlert('all'); onSearchChange(''); }}
      />
      {!current && <p role="status" className={`py-8 text-center ${uiSurfaces.textSecondary}`}>正在加载库存</p>}
      {error && (
        <div role="alert" className={`flex flex-wrap items-center gap-3 ${uiSurfaces.statusError}`}>
          {error}
          <button type="button" className={`${uiSurfaces.button} ${workbenchControl}`} onClick={() => setRetry((value) => value + 1)}>重试</button>
        </div>
      )}
      {list && (
        <>
          {list.accounts.length > 0 ? <OwnStockTable accounts={list.accounts} onOpenAccount={onOpenAccount} /> : (
            <p className={`p-8 text-center ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
              {search || alert !== 'all' ? '没有找到匹配的库存账户' : '暂无库存账户'}
            </p>
          )}
          <AdminPagination
            page={list.page}
            pageSize={list.pageSize}
            total={list.total}
            pageSizeOptions={[25, 50, 100]}
            onPageChange={(nextPage) => setQuery((previous) => ({ ...previous, page: nextPage }))}
            onPageSizeChange={(nextSize, firstPage) => setQuery((previous) => ({ ...previous, page: firstPage, pageSize: nextSize }))}
          />
        </>
      )}
    </div>
  );
}

function OwnStockTable({ accounts, onOpenAccount }: { accounts: OwnStockAccount[]; onOpenAccount: Props['onOpenAccount'] }) {
  return (
    <div className={`overflow-x-auto rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
      <table aria-label="自有现货账户" className={`w-full min-w-[58rem] text-left text-sm ${uiSurfaces.text}`}>
        <thead className={`border-b ${uiSurfaces.border} ${uiSurfaces.toolbar} ${uiSurfaces.textSecondary}`}>
          <tr>
            {['商品 / 规格', '库存模式', '账面现货', '锁定', '可用', '在途', '批次', '预警', '操作'].map((label) => (
              <th key={label} scope="col" className="whitespace-nowrap px-3 py-3 font-medium">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {accounts.map((account) => {
            const { id, product, variant, stockMode } = account;
            const sku = variant ?? product;
            const warnings = rowAlertKeys.filter((key) => account.alerts?.[key]);
            return (
              <tr key={id} onClick={() => onOpenAccount(id)} className={`cursor-pointer border-b last:border-b-0 hover:bg-[var(--surface-hover)] ${uiSurfaces.border}`}>
                <th scope="row" className="max-w-96 px-3 py-2 font-normal">
                  <button type="button" className={`${rowLink} text-start font-medium`} onClick={(event) => { event.stopPropagation(); onOpenAccount(id); }}>
                    {product.name}
                  </button>
                  <p className={`text-xs leading-5 ${uiSurfaces.textSecondary}`}>
                    {[product.brand, product.catalogNumber, variant && variant.catalogNumber !== product.catalogNumber ? variant.catalogNumber : null, sku.spec, sku.salesUnit].filter(Boolean).join(' · ')}
                  </p>
                </th>
                <td className="whitespace-nowrap px-3 py-3"><span className={uiSurfaces.badge}>{stockModeLabels[stockMode] ?? stockMode}</span></td>
                <td className="px-3 py-3 tabular-nums">{quantity(account.actualQuantity)}</td>
                <td className="px-3 py-3 tabular-nums">{quantity(account.reservedQuantity)}</td>
                <td className="px-3 py-3 font-medium tabular-nums">{quantity(account.availableQuantity)}</td>
                <td className="px-3 py-3 tabular-nums">{quantity(account.inboundQuantity)}</td>
                <td className="px-3 py-3 tabular-nums">{quantity(account.batchCount)}</td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    {warnings.length === 0 ? '—' : warnings.map((key) => (
                      <span key={key} className={uiSurfaces.semantic.badge[key === 'expired' ? 'error' : 'warning']}>{rowAlerts[key]}</span>
                    ))}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  <Link href={`/admin/products?search=${encodeURIComponent(sku.catalogNumber)}`} className={rowLink} onClick={(event) => event.stopPropagation()}>
                    查看商品
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
