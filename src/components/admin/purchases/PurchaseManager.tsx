'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminMfaStepUp, isAdminMfaStepUpResponse } from '@/components/admin/AdminMfaStepUpDialog';
import { AdminFilterBar, AdminPageHeader, AdminStatCards, type AdminStatCard } from '@/components/admin/workbench';
import { workbenchCompactControl } from '@/components/admin/workbench/workbench-styles';
import { isOrderStatus, ORDER_STATUS_LABELS } from '@/lib/order-domain';
import type { previewPurchaseAction, previewPurchaseShipment } from '@/lib/purchase-orders';
import type { previewPurchaseStartAction } from '@/lib/purchase-start';
import { uiSurfaces } from '@/lib/ui-surfaces';
import PurchaseLineForm, {
  button, primary, workbenchCard, workbenchErrorBox, workbenchSubtleBox, workbenchSuccessBox, workbenchWarningBox, type Workspace,
} from './PurchaseLineForm';
import PurchaseActions from './PurchaseActions';
import PurchaseStartReview from './PurchaseStartReview';
import PurchaseFulfillmentReview from './PurchaseFulfillmentReview';

type Result = { permissions?:string[]; workspace?:Workspace; preview?:Awaited<ReturnType<typeof previewPurchaseAction | typeof previewPurchaseStartAction | typeof previewPurchaseShipment>>; error?:string;
  orders?:{id:string;status:string;prepared:number;purchases:number}[] };
type StatFilter = 'all' | 'unprepared' | 'ready' | 'ordered';

export type PurchaseRequest = (body: Record<string, unknown>) => Promise<Result | undefined>;
const orderStatusLabel = (status: string) => isOrderStatus(status) ? ORDER_STATUS_LABELS[status] : status;

export default function PurchaseManager({initialOrder}:{initialOrder:string}) {
  const [query,setQuery]=useState('');
  const [list,setList]=useState<NonNullable<Result['orders']>>([]);
  const [statFilter,setStatFilter]=useState<StatFilter>('all');
  const [workspace,setWorkspace]=useState<Workspace|null>(null);
  const [permissions,setPermissions]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [loaded,setLoaded]=useState(false);
  const {begin,dialog}=useAdminMfaStepUp();
  const loadId=useRef(0);
  const selected=useRef('');
  const load=useCallback(async (order:string,search='',signal?:AbortSignal)=>{
    const id=++loadId.current;
    selected.current=order;
    setBusy(true);setError('');setLoaded(false);setWorkspace(null);
    try {
      const params=order?new URLSearchParams({orderId:order}):new URLSearchParams({search});
      const res=await fetch('/api/admin/purchases?'+params,{cache:'no-store',signal});
      const data:Result=await res.json();
      if (id!==loadId.current || signal?.aborted) return;
      if (!res.ok) throw new Error(res.status===403?'当前账号没有采购查看权限':data.error||'采购记录读取失败');
      setPermissions(data.permissions??[]);setList(data.orders??[]);setWorkspace(data.workspace??null);setLoaded(true);
    } catch(e) { if(id===loadId.current && !signal?.aborted)setError(e instanceof Error?e.message:'采购记录读取失败'); }
    finally { if(id===loadId.current && !signal?.aborted)setBusy(false); }
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) void load(initialOrder, '', controller.signal);
    });
    return () => controller.abort();
  }, [initialOrder, load]);

  async function request(body:Record<string,unknown>,token?:string):Promise<Result|undefined> {
    const target=selected.current;
    if (target!==body.orderId) return;
    setError('');setBusy(true);
    try {
      const res=await fetch('/api/admin/purchases',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,stepUpToken:token})});
      const data:Result=await res.json();
      if (selected.current!==target) return;
      if (!token && isAdminMfaStepUpResponse(res.status,data.error)) {
        await begin(async t=>{if(selected.current===target)await request(body,t);});
        return;
      }
      if (!res.ok) throw new Error(data.error||'采购操作未完成');
      if(data.workspace)setWorkspace(data.workspace);
      return data;
    } catch(e) {if(selected.current===target)setError(e instanceof Error?e.message:'采购请求未完成，请刷新核对记录');}
    finally {if(selected.current===target)setBusy(false);}
  }

  const statCards: AdminStatCard[] = [
    { id: 'all', label: '可查看订单', value: list.length, active: statFilter === 'all' },
    { id: 'unprepared', label: '待准备采购', value: list.filter(row => row.prepared === 0).length, active: statFilter === 'unprepared', tone: 'warning' },
    { id: 'ready', label: '待建采购单', value: list.filter(row => row.prepared > 0 && row.purchases === 0).length, active: statFilter === 'ready', tone: 'info' },
    { id: 'ordered', label: '已有采购单', value: list.filter(row => row.purchases > 0).length, active: statFilter === 'ordered', tone: 'success' },
  ];
  const filteredList = list.filter(row => {
    if (statFilter === 'unprepared') return row.prepared === 0;
    if (statFilter === 'ready') return row.prepared > 0 && row.purchases === 0;
    if (statFilter === 'ordered') return row.purchases > 0;
    return true;
  });

  return <div className="space-y-3">{dialog}
    <AdminPageHeader
      title="供应商采购"
      titleExtra={!workspace && loaded ? (
        <span className={`tabular-nums ${uiSurfaces.badge}`}>共 {filteredList.length} 单</span>
      ) : undefined}
      description="按客户订单核对采购准备、独立审批、实际订购、供应商付款及发货归属。"
      secondaryActions={workspace ? <>
        <button type="button" className={button} disabled={busy} onClick={() => { setStatFilter('all'); void load('', query); }}>返回采购列表</button>
        <Link className={button} href={'/admin/orders?orderId=' + encodeURIComponent(workspace.orderId)}>查看原订单</Link>
        <Link className={button} href={'/admin/finance?orderId=' + encodeURIComponent(workspace.orderId)}>本单票款</Link>
        <button type="button" className={button} disabled={busy} onClick={() => void load(workspace.orderId)}>刷新原单</button>
      </> : undefined}
    />
    {error&&<p role="alert" className={workbenchErrorBox}>{error}</p>}
    <AdminFilterBar
      value={query}
      searchLabel="客户订单号或采购单号"
      placeholder="客户订单号或采购单号"
      hasActiveFilters={Boolean(query || statFilter !== 'all')}
      onSearch={(nextQuery) => {
        setQuery(nextQuery);
        void load('', nextQuery);
      }}
      onReset={query || statFilter !== 'all' ? () => {
        setQuery('');
        setStatFilter('all');
        void load('', '');
      } : undefined}
    />
    {busy&&<p role="status" className={`text-sm ${uiSurfaces.textSecondary}`}>正在读取或核对采购记录…</p>}
    {!workspace&&loaded&&<section className="space-y-3">
      <AdminStatCards cards={statCards} label="采购订单状态统计" onSelect={next => setStatFilter((next as StatFilter | null) ?? 'all')}/>
      {filteredList.length===0?<p className={`text-sm ${uiSurfaces.textSecondary}`}>未找到可以查看的采购记录。</p>:
        <div className={`overflow-hidden rounded-[var(--brand-border-radius-lg)] ${uiSurfaces.panel}`}>
          <div className="dv-admin-scroll" role="region" aria-label="采购表格，可横向滚动" tabIndex={0}><table className="w-full min-w-[540px] text-left text-[13px] tabular-nums"><thead className={`bg-[var(--brand-color-bg-subtle)] text-xs ${uiSurfaces.textSecondary}`}><tr><th scope="col" className="dv-sticky-col px-3 py-2.5 font-medium">客户订单</th><th scope="col" className="px-3 py-2.5 font-medium">订单状态</th><th scope="col" className="px-3 py-2.5 font-medium">已准备商品行</th><th scope="col" className="px-3 py-2.5 font-medium">采购单数</th><th scope="col" className="px-3 py-2.5 text-right font-medium">操作</th></tr></thead>
            <tbody>{filteredList.map(row=><tr key={row.id} className="border-t border-[var(--brand-color-hairline)] hover:bg-[var(--surface-hover)]"><th scope="row" className="dv-sticky-col px-3 py-2 text-left font-normal"><button type="button" className={`min-h-9 w-[clamp(5.5rem,30vw,12rem)] break-all rounded-brand text-left font-mono text-xs font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`} onClick={()=>void load(row.id)}>{row.id}</button></th><td className="px-3 py-2"><span className={uiSurfaces.badge}>{orderStatusLabel(row.status)}</span></td><td className="px-3 py-2">{row.prepared}</td><td className="px-3 py-2">{row.purchases}</td><td className="px-3 py-2 text-right"><button type="button" disabled={busy} className={`px-2.5 text-xs ${uiSurfaces.buttonSecondary} ${workbenchCompactControl}`} onClick={()=>void load(row.id)}>处理采购</button></td></tr>)}</tbody></table></div>
        </div>}
    </section>}
    {workspace&&<>
      <section className={`space-y-3 ${workbenchCard}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className={`text-lg font-semibold ${uiSurfaces.titleText}`}>客户订单 {workspace.orderId}</h2>
            <span className={uiSurfaces.badgeInfo}>{orderStatusLabel(workspace.orderStatus)}</span>
          </div>
        </div>
        <p className={workspace.eligibility.eligible ? workbenchSuccessBox : workbenchWarningBox}>
          {workspace.eligibility.eligible?'已核实平台接单及本单采购启动依据':workspace.eligibility.reason}
        </p>
        {workspace.continuation && <p className={workbenchSubtleBox} role="status">采购准备接续 · {{
          order_ready:'已排队', awaiting_human:workspace.continuation.reason || '等待经办人核对',
          succeeded:'已核对本单待采购商品行', failed:'运行失败，请核对原单后重新办理',
        }[workspace.continuation.status] || workspace.continuation.status}</p>}
      </section>
      {workspace.startReview && <PurchaseStartReview key={'start-'+workspace.startReview.version} review={workspace.startReview}
        permissions={permissions} busy={busy} request={request} onError={setError}/>}
      <PurchaseFulfillmentReview key={'fulfillment-'+workspace.fulfillment.version} orderId={workspace.orderId} review={workspace.fulfillment}
        canApprove={permissions.includes('purchases.approve')} busy={busy} request={request} onError={setError}/>
      {(workspace.canPrepare||workspace.continuation?.status==='failed')&&permissions.includes('purchases.write')&&
        <button className={primary} disabled={busy} onClick={()=>void request({action:'prepare',orderId:workspace.orderId})}>从原订单准备采购</button>}
      {workspace.lines.length>0&&<section className="space-y-3"><h2 className={`text-lg font-semibold ${uiSurfaces.titleText}`}>采购准备</h2>
        {workspace.lines.map(line=>{
          const po=workspace.orders.find(o=>o.id===line.purchaseOrderId);
          const editable=line.availableQuantity>0&&workspace.eligibility.eligible&&permissions.includes('purchases.write')&&(!po||(po.status==='draft'&&!po.orderedBefore&&!po.paidCents));
          return <PurchaseLineForm key={`${line.orderItemId}-${line.revision}`} line={line} enabled={editable} busy={busy}
            save={async (line, terms, checkedEvidence) => { await request({ action: 'save_line', orderId: workspace.orderId, orderItemId: line.orderItemId, revision: line.revision, terms, checkedEvidence }); }}/>;
        })}</section>}
      {workspace.orders.length>0&&<section className="space-y-3"><h2 className={`text-lg font-semibold ${uiSurfaces.titleText}`}>采购单</h2>
        {workspace.orders.map(po=><PurchaseActions key={po.version} orderId={workspace.orderId} orderStatus={workspace.orderStatus} cancellation={workspace.cancellation}
          po={po} orders={workspace.orders} fulfillment={workspace.fulfillment} permissions={permissions} busy={busy} request={request} onError={setError}/>)}</section>}
    </>}
  </div>;
}
