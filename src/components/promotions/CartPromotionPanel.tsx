'use client';

import { useEffect, useRef, useState } from 'react';
import type { ProductCartItem } from '@/context/CartContext';
import { useOptionalCart } from '@/context/CartContext';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { computePromoAdjustments } from '@/lib/cart-promotions/service';
import { getEffectiveProductPrice } from '@/lib/product-pricing';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { CartPromotionPreview } from './usePromotionPreview';
import type { Product } from '@/types/Product';

type AddonProduct = Product & { addonOption?: { catalogNumber: string; price: number; quantity: number } };
type RuleResponse = { ruleId?: string; addonPrice?: number; products?: AddonProduct[] };
type AddonProductsResponse = RuleResponse & { rules?: RuleResponse[]; error?: string };
type AddonRule = { id: string; name: string; price: number; remaining: number; server: boolean; group: string };
type Inventory = { loading?: boolean; rules?: Record<string, RuleResponse>; error?: string };

function formatAddonPrice(price: number): string {
  return Number.isInteger(price) ? `¥${price}` : `¥${price.toFixed(2)}`;
}

export default function CartPromotionPanel({ items, preview }: { items: ProductCartItem[]; preview?: CartPromotionPreview }) {
  const cart = useOptionalCart();
  const addAddonItem = cart?.addAddonItem;
  const promotion = preview ?? computePromoAdjustments(toCartLines(items));
  const selectedRuleIds = new Set(items.flatMap((item) => item.addon ? [item.addon.ruleId] : []));
  const cartKey = JSON.stringify(items.map((item) => [item.product.id, item.product.variantId ?? null, item.quantity, item.addon?.ruleId ?? null, item.addon?.addonPrice ?? null]));
  const rawScope = JSON.stringify([preview?.viewKey ?? 'legacy', cartKey, preview?.qualifications ?? null]);
  const [panelScope, setPanelScope] = useState({ value: rawScope, revision: 0 });
  let currentScope = panelScope;
  if (panelScope.value !== rawScope) {
    currentScope = { value: rawScope, revision: panelScope.revision + 1 };
    setPanelScope(currentScope);
  }
  const scope = JSON.stringify([currentScope.value, currentScope.revision]);
  const mounted = useRef(true);
  const requestGeneration = useRef(0);
  const inFlight = useRef(new Set<string>());
  const [open, setOpen] = useState<{ scope: string; ids: string[] }>({ scope: '', ids: [] });
  const [inventory, setInventory] = useState<{ scope: string; groups: Record<string, Inventory> }>({ scope: '', groups: {} });
  const [pendingCart, setPendingCart] = useState<{ cartKey: string; scope: string } | null>(null);
  const visibleInventory = inventory.scope === scope ? inventory.groups : {};
  const openIds = open.scope === scope ? open.ids : [];

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { requestGeneration.current += 1; return () => { requestGeneration.current += 1; }; }, [scope]);

  const serverRules: AddonRule[] = (preview?.qualifications ?? []).filter((view) => view.canChooseAddon && (view.qualification?.remainingQuota ?? 0) > 0)
    .map((view) => ({ id: view.ruleId, name: view.name, price: view.benefit.amount, remaining: view.qualification!.remainingQuota,
      server: true, group: view.sharedQuotaGroup ? `quota:${view.sharedQuotaGroup}` : `rule:${view.ruleId}` }));
  const legacyRules: AddonRule[] = preview?.qualifications ? [] : promotion.evals.flatMap((entry) => entry.rule.type === 'addon'
    && entry.triggered && Number(entry.details?.remainingQuota ?? 0) > 0 ? [{ id: entry.rule.id, name: entry.rule.name,
      price: entry.rule.addonPrice, remaining: Number(entry.details?.remainingQuota ?? 0), server: false,
      group: entry.rule.sharedQuotaGroup ? `quota:${entry.rule.sharedQuotaGroup}` : `rule:${entry.rule.id}` }] : []);
  const groups = new Map<string, AddonRule[]>();
  for (const rule of [...serverRules, ...legacyRules]) groups.set(rule.group, [...(groups.get(rule.group) ?? []), rule]);

  const warnings = new Set<string>();
  for (const view of preview?.qualifications ?? []) {
    if (!selectedRuleIds.has(view.ruleId)) continue;
    if (view.lifecycle !== 'active' || view.status === 'not-qualified' || view.status === 'invalid-selection') warnings.add(`${view.name}：活动条件不满足，请补足主品或移除加购商品`);
    for (const issue of view.issues) warnings.add(issue.message);
  }
  for (const entry of promotion.evals) {
    if (!selectedRuleIds.has(entry.rule.id)) continue;
    if (!entry.triggered) warnings.add(`${entry.rule.name}：活动条件不满足，请补足主品或移除加购商品`);
    const issue = promotion.issues.find((item) => item.ruleId === entry.rule.id);
    if (issue) warnings.add(issue.message);
    const used = Number(entry.details?.[entry.rule.type === 'gift' ? 'usedGifts' : 'usedQuota'] ?? 0);
    const quota = Number(entry.details?.[entry.rule.type === 'gift' ? 'giftQuota' : 'quota'] ?? 0);
    if (used > quota && entry.triggered) warnings.add(`${entry.rule.name}：超出活动额度的商品按原价计算`);
  }

  const loadGroup = (groupId: string, rules: AddonRule[], retry = false) => {
    const requestScope = scope;
    const generation = requestGeneration.current;
    const key = JSON.stringify([requestScope, generation, groupId]);
    if (!addAddonItem || inFlight.current.has(key) || (!retry && visibleInventory[groupId])) return;
    inFlight.current.add(key);
    setInventory((current) => ({ scope: requestScope, groups: { ...(current.scope === requestScope ? current.groups : {}), [groupId]: { loading: true } } }));
    const params = new URLSearchParams();
    rules.forEach((rule) => params.append('ruleId', rule.id));
    void fetch(`/api/cart-promotions/addon-products?${params}`)
      .then(async (response) => {
        const data = await response.json() as AddonProductsResponse;
        if (!response.ok) throw new Error(data.error || '可选加购品暂时不可用');
        const responses = Array.isArray(data.rules) ? data.rules : rules.length === 1 ? [data] : [];
        const byRule: Record<string, RuleResponse> = Object.create(null);
        responses.forEach((entry) => {
          const id = entry.ruleId ?? (rules.length === 1 ? rules[0].id : '');
          if (rules.some((rule) => rule.id === id) && Array.isArray(entry.products)) byRule[id] = entry;
        });
        if (rules.some((rule) => !byRule[rule.id])) throw new Error('可选加购品暂时不可用');
        return byRule;
      })
      .then((ruleResults) => {
        if (mounted.current && requestGeneration.current === generation) setInventory((current) => current.scope === requestScope
          ? { scope: requestScope, groups: { ...current.groups, [groupId]: { rules: ruleResults } } } : current);
      })
      .catch((error: unknown) => {
        if (mounted.current && requestGeneration.current === generation) setInventory((current) => current.scope === requestScope
          ? { scope: requestScope, groups: { ...current.groups, [groupId]: { error: error instanceof Error ? error.message : '可选加购品暂时不可用' } } } : current);
      })
      .finally(() => { inFlight.current.delete(key); });
  };

  if (preview?.loading) return <p role="status" className={`py-3 text-sm ${uiSurfaces.textSecondary}`}>正在核对活动规则</p>;
  if (promotion.issues.some((issue) => issue.ruleId === 'load')) return null;
  if (!groups.size && !warnings.size) return null;

  return <section aria-label="优惠加购" className={`space-y-3 border-t pt-4 ${uiSurfaces.border}`}>
    {[...warnings].map((warning) => <p key={warning} role="alert" className="text-sm text-[var(--brand-color-error-text)]">{warning}</p>)}
    {[...groups].map(([groupId, rules]) => {
      const expanded = openIds.includes(groupId);
      const remaining = Math.max(...rules.map((rule) => rule.remaining));
      const result = visibleInventory[groupId];
      return <div key={groupId} className={`min-w-0 rounded-lg border p-3 ${uiSurfaces.border} ${uiSurfaces.panel}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className={`min-w-0 break-words text-sm ${uiSurfaces.textSecondary}`}><span className={`font-medium ${uiSurfaces.titleText}`}>{rules[0].name}</span> · 还可选 {remaining} 件</p>
          <button type="button" aria-expanded={expanded} onClick={() => {
            setOpen({ scope, ids: expanded ? openIds.filter((id) => id !== groupId) : [...openIds, groupId] });
            if (!expanded) loadGroup(groupId, rules);
          }} className={`${uiSurfaces.linkButton} px-2 py-1 text-sm`}>{expanded ? '收起' : '选择换购商品'}</button>
        </div>
        {expanded && <div className="mt-2 space-y-3">
          {result?.loading && <p role="status" className="text-sm">正在查询库存</p>}
          {result?.error && <div className="flex flex-wrap items-center gap-2"><p role="alert" className="text-sm text-[var(--brand-color-error-text)]">{result.error}</p><button type="button" onClick={() => loadGroup(groupId, rules, true)} className={uiSurfaces.linkButton}>重新加载</button></div>}
          {rules.map((rule) => {
            const response = result?.rules?.[rule.id];
            return response && <div key={rule.id} className="min-w-0">
              {rules.length > 1 && <p className={`text-xs font-medium ${uiSurfaces.textSecondary}`}>{rule.name}</p>}
              {response.products?.length === 0 && <p className="text-sm">当前暂无可用库存</p>}
              {response.products?.map((product) => {
                const price = product.addonOption?.price ?? response.addonPrice ?? rule.price;
                const count = product.addonOption?.quantity ?? 1;
                const selected = items.some((item) => item.addon?.ruleId === rule.id && item.product.id === product.id && item.product.variantId === product.variantId);
                return <div key={`${rule.id}:${product.id}:${product.variantId ?? ''}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1"><p className={`break-words text-sm font-medium ${uiSurfaces.titleText}`}>{product.name}</p><p className={`break-words text-xs ${uiSurfaces.textSecondary}`}>{product.catalogNumber}{product.spec ? ` · ${product.spec}` : ''}</p></div>
                  <div className="text-right text-sm"><p>加购价 {formatAddonPrice(price)}{count > 1 ? ` / ${count} 件` : ''}</p><p className={uiSurfaces.textSecondary}>原价 {formatAddonPrice(getEffectiveProductPrice(product))}</p>
                    <button type="button" disabled={!addAddonItem || !product.inStock || pendingCart?.cartKey === cartKey && pendingCart.scope === scope} onClick={() => {
                      setPendingCart({ cartKey, scope }); addAddonItem?.(product, rule.id, price, rule.server);
                    }} className={`${uiSurfaces.primaryButton} mt-1 px-2 py-1 text-xs disabled:opacity-50`}>{selected ? '继续加购' : '加入购物车'}</button>
                  </div>
                </div>;
              })}
            </div>;
          })}
          {pendingCart?.cartKey === cartKey && pendingCart.scope === scope && <button type="button" onClick={() => { setPendingCart(null); preview?.retry(); }} className={uiSurfaces.linkButton}>重新核对资格</button>}
        </div>}
      </div>;
    })}
  </section>;
}
