'use client';

import { useEffect, useState } from 'react';
import { workbenchControl } from '@/components/admin/workbench/workbench-styles';
import { uiSurfaces } from '@/lib/ui-surfaces';

type Detail = { productId: string; variantId: string | null; brand: string; catalogNumber: string; name: string; field: string; before: number | null; after: number | null; unit?: 'rate' | 'money' };
const valueLabel = (value: number | null, row: Detail) => value == null ? '未设置'
  : row.unit === 'rate' ? `${Number((value * 100).toPrecision(15))}%` : `¥${value.toFixed(2)}`;
export function PricingAdjustmentDetails({ approvalHash }: { approvalHash: string }) {
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ total: number; rows: Detail[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    fetch(`/api/admin/pricing-adjustments/preview/details?approvalHash=${approvalHash}&offset=${offset}`, { signal: controller.signal })
      .then(async (response) => { const value = await response.json(); if (!response.ok) throw new Error(value.error || '明细读取失败'); return value; })
      .then((value) => { if (!controller.signal.aborted) setData(value); }).catch((cause) => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '明细读取失败'); });
    return () => controller.abort();
  }, [open, approvalHash, offset]);
  const changePage = (next: number) => { setData(null); setError(''); setOffset(next); };
  return <>
    <button type="button" className={`inline-flex min-h-11 items-center rounded text-sm underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`} onClick={() => { setData(null); setError(''); setOffset(0); setOpen(true); }}>查看全部具体变更</button>
    {open && <div className={`fixed inset-0 z-site-overlay flex items-center justify-center p-4 ${uiSurfaces.modalBackdrop}`} role="dialog" aria-modal="true" aria-labelledby="pricing-details-title" onKeyDown={(event) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key === 'Tab') {
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not([disabled])');
        const first = buttons[0]; const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }}>
      <section className={`flex max-h-[85vh] w-full max-w-4xl flex-col rounded-[var(--brand-border-radius-lg)] p-5 ${uiSurfaces.modal}`}>
        <div className={`mb-3 flex items-center justify-between gap-3 border-b pb-3 ${uiSurfaces.border}`}><h2 id="pricing-details-title" className={`font-semibold ${uiSurfaces.titleText}`}>本次预览的完整变更明细</h2><button type="button" autoFocus onClick={() => setOpen(false)} className={`${uiSurfaces.button} ${workbenchControl}`}>关闭</button></div>
        {error ? <p role="alert" className={uiSurfaces.statusError}>{error}</p> : !data ? <p role="status" className={`text-sm ${uiSurfaces.textSecondary}`}>正在读取…</p> : <>
          <div className="dv-admin-scroll min-h-0 flex-1 overflow-auto" role="region" aria-label="价格变更明细表格，可横向滚动" tabIndex={0}><table className="w-full min-w-[560px] text-left text-sm tabular-nums"><thead className={`bg-[var(--brand-color-bg-subtle)] text-xs ${uiSurfaces.textSecondary}`}><tr className="border-b border-[var(--brand-color-hairline)]"><th scope="col" className="p-2.5 font-medium">品牌 / 货号</th><th scope="col" className="p-2.5 font-medium">商品</th><th scope="col" className="p-2.5 font-medium">价格项目</th><th scope="col" className="p-2.5 font-medium">原值</th><th scope="col" className="p-2.5 font-medium">新值</th></tr></thead><tbody>
            {data.rows.map((row, index) => <tr key={`${row.productId}:${row.variantId}:${index}`} className="border-t border-[var(--brand-color-hairline)] hover:bg-[var(--surface-hover)]"><td className={`p-2.5 ${uiSurfaces.titleText}`}>{row.brand} / {row.catalogNumber}</td><td className={`p-2.5 ${uiSurfaces.text}`}>{row.name}</td><td className={`p-2.5 ${uiSurfaces.textSecondary}`}>{row.field}</td><td className={`p-2.5 ${uiSurfaces.textSecondary}`}>{valueLabel(row.before, row)}</td><td className={`p-2.5 font-medium ${uiSurfaces.titleText}`}>{valueLabel(row.after, row)}</td></tr>)}
          </tbody></table></div>
          <div className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm tabular-nums ${uiSurfaces.border} ${uiSurfaces.textSecondary}`}><button type="button" disabled={offset === 0} onClick={() => changePage(Math.max(0, offset - 100))} className={`${uiSurfaces.button} ${workbenchControl}`}>上一页</button><span>共 {data.total} 项，当前 {data.total ? offset + 1 : 0}–{Math.min(offset + 100, data.total)}</span><button type="button" disabled={offset + 100 >= data.total} onClick={() => changePage(offset + 100)} className={`${uiSurfaces.button} ${workbenchControl}`}>下一页</button></div>
        </>}
      </section>
    </div>}
  </>;
}
