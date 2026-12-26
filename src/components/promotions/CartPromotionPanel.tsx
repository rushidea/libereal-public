'use client';

import { useEffect, useRef, useState } from 'react';
import type { ProductCartItem } from '@/context/CartContext';
import { useOptionalCart } from '@/context/CartContext';
import { toCartLines } from '@/lib/cart-promotions/detect';
import { computePromoAdjustments, hasMisbrandedEligibleAddonMain } from '@/lib/cart-promotions/service';
import { CART_ADDON_RULES } from '@/lib/cart-promotions/rules';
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

function formatAddonBenefitPhrase(name: string, amount?: number): string {
  if (typeof amount === 'number' && Number.isFinite(amount) && amount > 0
    && !name.includes(formatAddonPrice(amount)) && !name.includes(`¥${amount}`)) {
    return `按 ${formatAddonPrice(amount)} 享受加购优惠`;
  }
  return '享受加购优惠';
}

function formatShortfallWarning(name: string, missing: number, benefit: string, atOriginalPrice: boolean): string {
  const suffix = atOriginalPrice ? '；当前按原价结算。' : '。';
  return missing > 0
    ? `「${name}」还差 ${missing} 件活动主品，补足后即可${benefit}${suffix}`
    : `「${name}」暂未达到活动门槛，补足活动主品后即可${benefit}${suffix}`;
}

export default function CartPromotionPanel({ items, preview, allowOriginalPriceSettlement = true }: {
  items: ProductCartItem[]; preview?: CartPromotionPreview; allowOriginalPriceSettlement?: boolean;
}) {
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
  const hasMisbrandedMain = !preview?.qualifications && hasMisbrandedEligibleAddonMain(toCartLines(items), promotion.evals);
  if (hasMisbrandedMain) warnings.add('换购商品不符合活动范围，请刷新购物车后再试');
  const issueKeys = new Set<string>();
  const addIssue = (ruleId: string, name: string | undefined, message: string) => {
    const view = preview?.qualifications?.find((item) => item.ruleId === ruleId);
    const genericLifecycleIssue = '促销活动失效，请移除加购商品后重新选择';
    if (view && (view.lifecycle === 'expired' || view.status === 'expired'
      || view.lifecycle === 'disabled' || view.status === 'unavailable')
      && [genericLifecycleIssue, `「${name}」${genericLifecycleIssue}`, `${name}：${genericLifecycleIssue}`].includes(message.trim())) return;
    // The same source issue can arrive both on the qualification and the preview.
    const content = name ? message.replace(name, '') : message;
    const key = JSON.stringify([ruleId, content.replace(/[「」:：\s]/g, '')]);
    if (issueKeys.has(key)) return;
    issueKeys.add(key);
    warnings.add(name && !message.includes(name) ? `「${name}」${message}` : message);
  };
  for (const view of preview?.qualifications ?? []) {
    if (!selectedRuleIds.has(view.ruleId)) continue;
    const ruleIssues = [...(view.issues ?? []), ...promotion.issues.filter((issue) => issue.ruleId === view.ruleId)];
    if (view.lifecycle === 'expired' || view.status === 'expired') {
      warnings.add(`「${view.name}」活动已结束，请移除该加购商品后再下单。`);
    } else if (view.lifecycle === 'disabled' || view.status === 'unavailable') {
      warnings.add(`「${view.name}」活动暂未开启，请移除该加购商品后再下单。`);
    } else if (view.status === 'not-qualified') {
      const qualification = view.qualification;
      const remaining = qualification?.remainingQuantity;
      const threshold = Number(qualification?.thresholdQuantity ?? 0);
      const current = Number(qualification?.currentQuantity ?? 0);
      const missing = typeof remaining === 'number' && Number.isFinite(remaining)
        ? Math.max(0, remaining)
        : Number.isFinite(threshold) && Number.isFinite(current) ? Math.max(0, threshold - current) : 0;
      const selectionRule = CART_ADDON_RULES.some((rule) => rule.id === view.ruleId
        && (rule.sharedQuotaMode === 'selection' || Boolean(rule.addonOptions?.length)));
      warnings.add(formatShortfallWarning(view.name, missing, formatAddonBenefitPhrase(view.name, view.benefit?.amount),
        allowOriginalPriceSettlement && !selectionRule && !view.options?.length && view.issues.length === 0 && promotion.issues.length === 0));
    } else if (view.status === 'invalid-selection' && ruleIssues.length === 0) {
      warnings.add(`「${view.name}」所选加购商品暂不符合活动要求，请移除后重新选择。`);
    }
    for (const issue of ruleIssues) addIssue(view.ruleId, view.name, issue.message);
  }
  for (const entry of preview?.qualifications ? [] : promotion.evals) {
    if (!selectedRuleIds.has(entry.rule.id)) continue;
    if (!entry.triggered && (entry.rule.type === 'addon' || entry.rule.type === 'gift')) {
      const shortfall = entry.details?.shortfall;
      const mainCount = Number(entry.details?.mainCount ?? 0);
      const threshold = Number(entry.rule.minQuantity ?? 0);
      const missing = shortfall != null && Number.isFinite(Number(shortfall)) ? Math.max(0, Number(shortfall))
        : shortfall == null && Number.isFinite(mainCount) && Number.isFinite(threshold)
          ? Math.max(0, threshold - mainCount) : 0;
      const benefit = entry.rule.type === 'gift' ? '免费领取赠品' : formatAddonBenefitPhrase(entry.rule.name, entry.rule.addonPrice);
      const atOriginalPrice = entry.rule.type === 'addon' && entry.rule.sharedQuotaMode !== 'selection'
        && !entry.rule.addonOptions?.length && entry.active && promotion.issues.length === 0
        && !hasMisbrandedMain && allowOriginalPriceSettlement;
      warnings.add(formatShortfallWarning(entry.rule.name, missing, benefit, atOriginalPrice));
    }
    const used = Number(entry.details?.[entry.rule.type === 'gift' ? 'usedGifts' : 'usedQuota'] ?? 0);
    const quota = Number(entry.details?.[entry.rule.type === 'gift' ? 'giftQuota' : 'quota'] ?? 0);
    if (used > quota && entry.triggered) warnings.add(`「${entry.rule.name}」已超出可享优惠额度，超出部分将按原价计算。`);
  }
  for (const issue of promotion.issues) {
    if (!selectedRuleIds.has(issue.ruleId)) continue;
    const name = preview?.qualifications?.find((view) => view.ruleId === issue.ruleId)?.name
      ?? promotion.evals.find((entry) => entry.rule.id === issue.ruleId)?.rule.name;
    addIssue(issue.ruleId, name, issue.message);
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
                  <div className="text-right text-sm tabular-nums"><p>加购价 {formatAddonPrice(price)}{count > 1 ? ` / ${count} 件` : ''}</p><p className={uiSurfaces.textSecondary}>原价 {formatAddonPrice(getEffectiveProductPrice(product))}</p>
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
