'use client';

import { CharCounter } from '@/components/ui/CharCounter';
import { LoadingButton } from '@/components/ui/LoadingButton';
import { uiSurfaces } from '@/lib/ui-surfaces';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { afterSaleIssues, afterSaleLabel, hasChoice } from '@/lib/after-sale-options';

type Item={ id?:string; name?:string; quantity?:number };
type CustomerCase={id:string;orderItemId:string;quantity:number;issue:string;customerState:string;reportedAt:string};
type Submission={content:string;requestId:string;occurredAt:string};

export default function OrderAfterSales({orderId,items}:{orderId:string;items:Item[]}) {
  const [cases,setCases]=useState<CustomerCase[]>([]);const [opened,setOpened]=useState(false);const [busy,setBusy]=useState(false);
  const [note, setNote] = useState('');
  const noteCountId = useId();
  const [notice,setNotice]=useState('');const [error,setError]=useState('');const prior=useRef<Submission|null>(null);
  const active=useRef(orderId);const url='/api/orders/'+encodeURIComponent(orderId)+'/after-sales';
  useEffect(()=>{
    active.current=orderId;prior.current=null;const abort=new AbortController();
    async function load(){
      try{const response=await fetch(url,{cache:'no-store',signal:abort.signal});const body=await response.json();
        if(!response.ok||!Array.isArray(body.cases))throw Error(body.error||'售后记录暂时无法读取');
        if(!abort.signal.aborted)setCases(body.cases);
      }catch(err){if(!abort.signal.aborted)setError(err instanceof Error?err.message:'读取失败');}
    }
    void load();return ()=>{abort.abort();active.current='';};
  },[orderId,url]);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy)return;
    const form=new FormData(event.currentTarget);const request={orderItemId:String(form.get('orderItemId')),issue:String(form.get('issue')),
      quantity:Number(form.get('quantity')),note:String(form.get('note')??'').trim()};
    const key='libereal:after-sale-request:'+orderId;
    setBusy(true);setError('');setNotice('');
    try {
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(request)));
      if(active.current!==orderId)return;
      const content=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
      let attempt=prior.current;
      if(!attempt){try{attempt=JSON.parse(sessionStorage.getItem(key)??'null') as Submission|null;}catch{/* store may be unavailable */}}
      if(!attempt||attempt.content!==content)attempt={content,requestId:crypto.randomUUID(),occurredAt:new Date().toISOString()};
      prior.current=attempt;try{sessionStorage.setItem(key,JSON.stringify(attempt));}catch{/* in-memory retry stays available */}
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...request,requestId:attempt.requestId,occurredAt:attempt.occurredAt})});
      const result=await response.json();if(active.current!==orderId)return;
      if(!response.ok)throw Error(result.error||'未能登记，请核对原单后再试');
      setNotice('已登记售后 '+result.id);setOpened(false);
      const read=await fetch(url,{cache:'no-store'});const body=await read.json();
      if(!read.ok||!Array.isArray(body.cases))throw Error('申请已登记，暂时无法刷新进度');
      if(active.current!==orderId)return;
      setCases(body.cases);prior.current=null;try{sessionStorage.removeItem(key);}catch{/* no persistent draft */}
    }catch(err){if(active.current===orderId)setError(err instanceof Error?err.message:'请查看原订单中的登记结果');}
    finally{if(active.current===orderId)setBusy(false);}
  }
  const valid = items.filter(line => line.id && line.quantity);
  const fieldClass = `min-h-[44px] min-w-[44px] w-full px-3 py-2 text-[length:var(--type-body)] ${uiSurfaces.input} ${uiSurfaces.focusRing}`;
  return (
    <section aria-label="订单售后" className={`mt-4 space-y-3 rounded-brand-lg p-5 ${uiSurfaces.panel}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className={`text-[length:var(--type-card-title)] font-medium ${uiSurfaces.titleText}`}>订单售后</h2>
        {valid.length > 0 && !opened && (
          <button type="button" className={`min-h-[44px] text-[length:var(--type-button)] font-medium underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing} min-w-[44px]`} onClick={() => { setNote(''); setOpened(true); }}>
            提交售后需求
          </button>
        )}
      </div>
      {cases.map(row => (
        <p key={row.id} className={`border-b py-2 text-[length:var(--type-card-body)] tabular-nums ${uiSurfaces.border}`}>
          {items.find(line => line.id === row.orderItemId)?.name} × {row.quantity} · {hasChoice(afterSaleIssues,row.issue) ? afterSaleIssues[row.issue] : row.issue} · {afterSaleLabel(row.customerState)}
        </p>
      ))}
      {notice && <p role="status" className={`text-[length:var(--type-body)] ${uiSurfaces.text}`}>{notice}</p>}
      {error && <p role="alert" className="text-[length:var(--type-body)] text-[var(--brand-color-error-text)] dark:text-red-200">{error}</p>}
      {opened && (
        <form className="grid gap-3 text-[length:var(--type-body)]" onSubmit={submit}>
          <label className="grid gap-1">订单商品
            <select name="orderItemId" required className={`${fieldClass} tabular-nums`}>
              {valid.map(line => <option value={line.id} key={line.id}>{line.name} · 共 {line.quantity} 件</option>)}
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">涉及数量
              <input name="quantity" type="number" min={1} step={1} required className={`${fieldClass} tabular-nums`} />
            </label>
            <label className="grid gap-1">问题类别
              <select name="issue" required defaultValue="" className={fieldClass}>
                <option value="">请选择</option>
                {Object.entries(afterSaleIssues).map(([key,value]) => <option value={key} key={key}>{value}</option>)}
              </select>
            </label>
          </div>
          <label className="grid gap-1">发生了什么，希望怎样处理？
            <textarea name="note" required maxLength={2000} rows={3} className={fieldClass} value={note} onChange={(event) => setNote(event.target.value)} aria-describedby={noteCountId} />
          </label>
          <CharCounter id={noteCountId} value={note} max={2000} className="text-right" />
          <div className="flex flex-wrap gap-3">
            <LoadingButton type="submit" loading={busy} loadingLabel="正在提交售后需求…" className={`${uiSurfaces.buttonPrimary} hover:bg-[var(--brand-color-primary-active)]!`}>提交需求</LoadingButton>
            <button type="button" disabled={busy} className={`${uiSurfaces.buttonSecondary} ${uiSurfaces.focusRing} min-h-[44px] text-[length:var(--type-button)] min-w-[44px]`} onClick={() => setOpened(false)}>返回</button>
          </div>
        </form>
      )}
    </section>
  );
}
