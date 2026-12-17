'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Plus, X } from 'lucide-react';
import {
  AdminConfirmDialog,
  AdminDrawer,
  AdminFilterBar,
  AdminPageHeader,
  AdminStatCards,
  useAdminMfaAction,
  type AdminStatCard,
} from '@/components/admin/workbench';
import {
  workbenchControl,
  workbenchPrimaryHover,
} from '@/components/admin/workbench/workbench-styles';
import {
  stepUpHeaders,
  usePricingPermissions,
} from '@/components/admin/discounts/usePricingPermissions';
import { isOpenEndedPromotionEnd, OPEN_ENDED_PROMOTION_END, OPEN_ENDED_PROMOTION_LABEL } from '@/lib/promotion-dates';
import { uiSurfaces } from '@/lib/ui-surfaces';
import {
  parsePromotionDefinition,
  promotionSkuKey,
  sameSkuAddonPriceLabel,
  sameSkuAddonUnitPrice,
  type PromotionDefinition,
  type PromotionGroup,
  type PromotionSkuBinding,
} from '@/data/promotion-foundation';
import type { ManagedPromotion } from '@/lib/promotion-repository';

type Choice = PromotionSkuBinding & { label: string; allVariants?: true };
const choiceKey = (choice: Choice) => (
  choice.allVariants ? JSON.stringify([choice.productId, 'all-variants']) : promotionSkuKey(choice)
);
type SearchProduct = {
  id: string;
  name: string;
  catalogNumber: string;
  variantsTruncated?: boolean;
  variants: Array<{ id: string; catalogNumber: string; spec: string }>;
};
type StatusFilter = 'all' | 'active' | 'draft' | 'paused' | 'ended';

const templates: Record<PromotionDefinition['template'], string> = {
  addon: '满数量加价购',
  gift: '满数量赠品',
  'same-sku-gift': '同款买赠 / 同款加价购',
  bundle: '多组商品组合',
  'direct-price': '单品活动价',
  'buy-n-get-m': '买 N 件免 M 件',
};
const statuses: Record<string, string> = {
  draft: '草稿',
  active: '生效中',
  paused: '已暂停',
  ended: '已结束',
};
const initial: PromotionDefinition = {
  schemaVersion: 1,
  template: 'addon',
  repeat: true,
  maxApplications: null,
  partialBenefit: true,
  groups: [
    { key: 'main', role: 'qualifier', unit: '盒', quantity: 6 },
    { key: 'addon', role: 'benefit', unit: '件', quantity: 1 },
  ],
  benefit: { kind: 'fixed-price', unitPriceCents: 5000 },
};

const localDate = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'active':
      return uiSurfaces.badgeSuccess;
    case 'paused':
      return uiSurfaces.badgeWarning;
    case 'ended':
      return uiSurfaces.badgeError;
    default:
      return uiSurfaces.badgeInfo;
  }
}

export default function PromotionsPage() {
  const { canWrite } = usePricingPermissions();
  const { runWithMfa, mfaDialog, mfaPending } = useAdminMfaAction();

  const [promotions, setPromotions] = useState<ManagedPromotion[]>([]);
  const [loading, setLoading] = useState(true);
  const [listSearch, setListSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [idempotencyEnabled, setIdempotencyEnabled] = useState(false);
  const [unifiedPricingEnabled, setUnifiedPricingEnabled] = useState(false);
  const [capabilityKnown, setCapabilityKnown] = useState(false);
  const [capabilityActor, setCapabilityActor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [authenticatorHref, setAuthenticatorHref] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const createRequestRef = useRef<{ digest: string; key: string; actorId: string } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editVersion, setEditVersion] = useState<number | null>(null);
  const [legacy, setLegacy] = useState<{ type: string; value: string } | null>(null);
  const [originalDates, setOriginalDates] = useState<{ startsAt: string; endsAt: string } | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [copiedCodeId, setCopiedCodeId] = useState<string | null>(null);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [longTerm, setLongTerm] = useState(false);
  const [priority, setPriority] = useState(0);
  const [definition, setDefinition] = useState<PromotionDefinition>(initial);
  const [bindings, setBindings] = useState<Choice[]>([]);
  const [groupKey, setGroupKey] = useState('main');
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<SearchProduct[]>([]);
  const [productOffset, setProductOffset] = useState(0);
  const [productsHaveMore, setProductsHaveMore] = useState(false);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsPageFailed, setProductsPageFailed] = useState(false);
  const [productsRetry, setProductsRetry] = useState(0);
  const productsLoadingRef = useRef(false);
  const [trial, setTrial] = useState<ManagedPromotion | null>(null);
  const [trialQuantities, setTrialQuantities] = useState<Record<string, number>>({});
  const [trialResult, setTrialResult] = useState('');
  const [endingTarget, setEndingTarget] = useState<ManagedPromotion | null>(null);

  const inputClass = `w-full px-3 py-2 tabular-nums ${uiSurfaces.input} ${workbenchControl}`;

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/promotions', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '活动加载失败');
      setPromotions(Array.isArray(data.promotions) ? data.promotions : []);
      setIdempotencyEnabled(data.idempotencyEnabled === true);
      setUnifiedPricingEnabled(data.unifiedPricingEnabled === true);
      setCapabilityActor(typeof data.actorId === 'string' && data.actorId ? data.actorId : null);
      setCapabilityKnown(typeof data.actorId === 'string' && Boolean(data.actorId));
    } catch (failure) {
      setCapabilityKnown(false);
      setCapabilityActor(null);
      setError(failure instanceof Error ? failure.message : '活动加载失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    if (search.trim().length < 2) {
      productsLoadingRef.current = false;
      setProductsLoading(false);
      return;
    }
    productsLoadingRef.current = true;
    setProductsLoading(true);
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/admin/promotions/products?search=${encodeURIComponent(search.trim())}&offset=${productOffset}`,
          { signal: controller.signal },
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || '商品查询失败');
        setProducts((previous) => (productOffset === 0 ? data.products : [...previous, ...data.products]));
        setProductsHaveMore(data.hasMore === true);
        setProductsPageFailed(false);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setProductsPageFailed(true);
          setError(failure instanceof Error ? failure.message : '商品查询失败');
        }
      } finally {
        if (!controller.signal.aborted) {
          productsLoadingRef.current = false;
          setProductsLoading(false);
        }
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [search, productOffset, productsRetry]);

  const reset = () => {
    setEditing(null);
    setEditVersion(null);
    setLegacy(null);
    setOriginalDates(null);
    setName('');
    setCode('');
    setStartsAt('');
    setEndsAt('');
    setLongTerm(false);
    setPriority(0);
    setBindings([]);
    setDefinition(initial);
    setGroupKey('main');
    setSearch('');
    setProducts([]);
    setProductOffset(0);
    setProductsHaveMore(false);
    setProductsPageFailed(false);
  };

  const selectTemplate = (template: PromotionDefinition['template']) => {
    const shared = template === 'same-sku-gift' || template === 'buy-n-get-m';
    const direct = template === 'direct-price';
    setDefinition({
      ...initial,
      template,
      groups: shared
        ? [{ key: 'main', role: 'qualifier-and-benefit', quantity: 2, unit: '件' }]
        : direct
          ? [{ key: 'main', role: 'benefit', quantity: 1, unit: '件' }]
          : initial.groups,
      benefit: shared || template === 'gift' ? { kind: 'gift' } : initial.benefit,
      ...(shared ? { freeQuantity: 1 } : {}),
    });
    setBindings([]);
    setGroupKey('main');
  };

  const save = async () => {
    if (!canWrite || savingRef.current) return;
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    if (!editing && !capabilityKnown) {
      setError('活动服务状态未知，请刷新后重试');
      return;
    }
    if (!name.trim() || !startsAt || (!longTerm && !endsAt)) {
      setError('请填写活动名称和有效期');
      return;
    }
    const trimmedCode = code.trim().toUpperCase();
    const editingOriginalCode = editing ? (promotions.find((p) => p.id === editing)?.code ?? '') : '';
    if (editing && editingOriginalCode && !trimmedCode) {
      setError('请填写活动码');
      return;
    }
    let parsed: PromotionDefinition | null = null;
    if (legacy) {
      const value = Number(legacy.value);
      if (!legacy.value.trim() || !Number.isFinite(value) || value < 0 || (legacy.type === 'discount_rate' && (value <= 0 || value > 1))) {
        setError('请检查原活动优惠值');
        return;
      }
    } else {
      try {
        parsed = parsePromotionDefinition(definition);
      } catch {
        setError('请检查数量、金额和规则配置');
        return;
      }
    }
    if (parsed?.priceBasis !== 'catalog' && bindings.some((binding) => binding.allVariants)) {
      setError('请先移除发布时全部规格的选择');
      return;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      const endDate = longTerm
        ? OPEN_ENDED_PROMOTION_END
        : originalDates && endsAt === localDate(originalDates.endsAt)
          ? originalDates.endsAt
          : new Date(endsAt).toISOString();
      const body = JSON.stringify({
        name,
        ...(trimmedCode ? { code: trimmedCode } : {}),
        startsAt: originalDates && startsAt === localDate(originalDates.startsAt) ? originalDates.startsAt : new Date(startsAt).toISOString(),
        endsAt: endDate,
        ...(editing ? {} : { status: 'draft' }),
        priority,
        ...(editing && editVersion !== null ? { expectedVersion: editVersion } : {}),
        ...(legacy ? { type: legacy.type, value: Number(legacy.value), ruleDefinition: null } : { ruleDefinition: parsed }),
        ...(parsed?.priceBasis === 'catalog' ? {
          catalogSelections: bindings.map(({ productId, variantId, groupKey: key, allVariants }) => (
            allVariants ? { productId, allVariants: true, groupKey: key } : { productId, variantId, groupKey: key }
          )),
        } : {}),
        products: bindings
          .filter((entry) => !entry.allVariants)
          .map(({ productId, variantId, groupKey: key }) => ({ productId, variantId, groupKey: key })),
      });

      if (!editing) {
        const stored = sessionStorage.getItem('promotion-create-pending-v1');
        if (stored && !createRequestRef.current) {
          const pending: unknown = JSON.parse(stored);
          if (
            !pending || typeof pending !== 'object'
            || !('digest' in pending) || !('key' in pending) || !('actorId' in pending)
            || typeof pending.digest !== 'string' || !/^[0-9a-f]{64}$/.test(pending.digest)
            || typeof pending.key !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(pending.key)
            || typeof pending.actorId !== 'string' || !pending.actorId
          ) {
            throw new Error('活动请求记录无效，请联系管理员核对');
          }
          createRequestRef.current = { digest: pending.digest, key: pending.key, actorId: pending.actorId };
        }
        if (createRequestRef.current && createRequestRef.current.actorId !== capabilityActor) {
          throw new Error('前次创建属于其他账号，请先用原账号核对结果');
        }
        if (idempotencyEnabled || createRequestRef.current) {
          const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
          const digest = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
          if (createRequestRef.current && createRequestRef.current.digest !== digest) {
            throw new Error('前次创建结果未确认，请先核对该活动后再创建其他活动');
          }
          if (!createRequestRef.current && idempotencyEnabled) {
            if (!capabilityActor) throw new Error('活动服务身份未知，请刷新后重试');
            createRequestRef.current = { digest, key: crypto.randomUUID(), actorId: capabilityActor };
            sessionStorage.setItem('promotion-create-pending-v1', JSON.stringify(createRequestRef.current));
          }
        }
      }

      const mfaResult = await runWithMfa(async (grantToken) => {
        const response = await fetch(editing ? `/api/admin/promotions/${editing}` : '/api/admin/promotions', {
          method: editing ? 'PATCH' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
            ...(!editing && createRequestRef.current ? {
              'Idempotency-Key': createRequestRef.current.key,
              'X-Promotion-Expected-Actor': createRequestRef.current.actorId,
            } : {}),
          },
          body,
        });
        const data = await response.json().catch(() => ({})) as { error?: string };
        return { status: response.status, ok: response.ok, error: data.error };
      });

      if (mfaResult.kind === 'cancelled' || mfaResult.kind === 'busy') return;
      if (mfaResult.kind === 'authenticator-required') {
        setError(mfaResult.message);
        setAuthenticatorHref(mfaResult.href);
        return;
      }

      const { response } = mfaResult;
      if (!response.ok) {
        // These responses are emitted before a successful repository commit.
        // Keep the receipt for all uncertain errors, including 409 and 5xx.
        if (!editing && createRequestRef.current && response.status === 400) {
          sessionStorage.removeItem('promotion-create-pending-v1');
          createRequestRef.current = null;
        }
        throw new Error(typeof response.error === 'string' && response.error ? response.error : '保存失败');
      }

      if (!editing && createRequestRef.current) {
        sessionStorage.removeItem('promotion-create-pending-v1');
        createRequestRef.current = null;
      }
      reset();
      setEditorOpen(false);
      setMessage('草稿保存成功');
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const setStatus = async (id: string, status: string, expectedVersion: number) => {
    if (!canWrite || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError('');
    setAuthenticatorHref(null);
    setMessage('');
    try {
      const mfaResult = await runWithMfa(async (grantToken) => {
        const response = await fetch(`/api/admin/promotions/${id}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...stepUpHeaders(grantToken),
          },
          body: JSON.stringify({ status, expectedVersion }),
        });
        const data = await response.json().catch(() => ({})) as { error?: string };
        return { status: response.status, ok: response.ok, error: data.error };
      });

      if (mfaResult.kind === 'cancelled' || mfaResult.kind === 'busy') return;
      if (mfaResult.kind === 'authenticator-required') {
        setError(mfaResult.message);
        setAuthenticatorHref(mfaResult.href);
        setEndingTarget(null);
        return;
      }

      const { response } = mfaResult;
      if (!response.ok) {
        throw new Error(typeof response.error === 'string' && response.error ? response.error : '状态修改失败');
      }
      setEndingTarget(null);
      setMessage('活动状态更新成功');
      await load();
    } catch (failure) {
      setEndingTarget(null);
      setError(failure instanceof Error ? failure.message : '状态修改失败');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const openCreate = () => {
    if (!canWrite) return;
    reset();
    setError('');
    setAuthenticatorHref(null);
    setEditorOpen(true);
  };

  const edit = (promotion: ManagedPromotion) => {
    if (!canWrite) return;
    const openEnded = isOpenEndedPromotionEnd(promotion.endsAt);
    setEditing(promotion.id);
    setName(promotion.name);
    setCode(promotion.code ?? '');
    setStartsAt(localDate(promotion.startsAt));
    setEndsAt(openEnded ? '' : localDate(promotion.endsAt));
    setLongTerm(openEnded);
    setEditVersion(promotion.ruleVersion);
    setOriginalDates({ startsAt: promotion.startsAt, endsAt: promotion.endsAt });
    setLegacy(promotion.ruleDefinition ? null : { type: promotion.type, value: String(promotion.value) });
    setPriority(promotion.priority);
    const config = promotion.ruleDefinition ?? {
      ...initial,
      template: 'direct-price' as const,
      groups: [{ key: 'main', role: 'benefit' as const, quantity: 1, unit: '件' }],
      benefit: promotion.type === 'discount_rate'
        ? { kind: 'percentage' as const, basisPoints: Math.round(promotion.value * 10000) }
        : promotion.type === 'amount_off'
          ? { kind: 'amount-off' as const, amountCents: Math.round(promotion.value * 100) }
          : { kind: 'fixed-price' as const, unitPriceCents: Math.round(promotion.value * 100) },
    };
    setDefinition(config);
    setGroupKey(config.groups[0].key);
    const selectors = promotion.catalogSelections;
    if (selectors) {
      setBindings(selectors.map((entry) => {
        const product = promotion.products.find((item) => item.productId === entry.productId);
        const allVariants = 'allVariants' in entry;
        const variant = !allVariants
          ? promotion.products.find((item) => item.productId === entry.productId && item.variantId === entry.variantId)
          : undefined;
        return {
          productId: entry.productId,
          variantId: allVariants ? null : entry.variantId,
          groupKey: entry.groupKey,
          ...(allVariants ? { allVariants: true as const } : {}),
          label: allVariants
            ? `${product?.product.catalogNumber ?? entry.productId} · ${product?.product.name ?? ''} · 发布时全部规格`
            : `${variant?.variant?.catalogNumber ?? product?.product.catalogNumber ?? entry.productId} · ${product?.product.name ?? ''}${variant?.variant ? ` · ${variant.variant.spec}` : ''}`,
        };
      }));
    } else {
      setBindings(promotion.products.map((entry) => ({
        productId: entry.productId,
        variantId: entry.variantId,
        groupKey: entry.groupKey,
        label: `${entry.variant?.catalogNumber ?? entry.product.catalogNumber} · ${entry.product.name}${entry.variant ? ` · ${entry.variant.spec}` : ''}`,
      })));
    }
    setError('');
    setMessage('');
    setEditorOpen(true);
  };

  const add = (product: SearchProduct, variant: SearchProduct['variants'][number] | null) => {
    const choice: Choice = {
      productId: product.id,
      variantId: variant?.id ?? null,
      groupKey,
      label: `${variant?.catalogNumber ?? product.catalogNumber} · ${product.name}${variant ? ` · ${variant.spec}` : ''}`,
    };
    if (bindings.some((entry) => choiceKey(entry) === choiceKey(choice) || (entry.productId === product.id && entry.allVariants))) {
      setError('该规格已经选择');
      return;
    }
    setBindings([...bindings, choice]);
    setError('');
  };

  const addAllVariants = (product: SearchProduct) => {
    if (!legacy && definition.priceBasis === 'catalog') {
      if (bindings.some((entry) => entry.productId === product.id)) {
        setError('请先移除该商品已选择的规格');
        return;
      }
      setBindings([
        ...bindings,
        {
          productId: product.id,
          variantId: null,
          groupKey,
          allVariants: true,
          label: `${product.catalogNumber} · ${product.name} · 发布时全部规格`,
        },
      ]);
      setError('');
      return;
    }
    if (product.variantsTruncated) {
      setError('该商品规格过多，请按规格货号搜索并逐项选择');
      return;
    }
    const choices: Choice[] = product.variants.map((variant) => ({
      productId: product.id,
      variantId: variant.id,
      groupKey,
      label: `${variant.catalogNumber} · ${product.name} · ${variant.spec}`,
    }));
    const existing = new Set(bindings.map(promotionSkuKey));
    const fresh = choices.filter((choice) => !existing.has(promotionSkuKey(choice)));
    if (bindings.length + fresh.length > 2000) {
      setError('活动最多选择 2000 个商品规格');
      return;
    }
    setBindings([...bindings, ...fresh]);
    setError('');
  };

  const loadProductVariants = async (productId: string) => {
    setError('');
    try {
      const response = await fetch(`/api/admin/promotions/products?productId=${encodeURIComponent(productId)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '商品规格查询失败');
      setProducts((current) => current.map((product) => (
        product.id === productId
          ? { ...product, variants: data.variants, variantsTruncated: data.variantsTruncated }
          : product
      )));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '商品规格查询失败');
    }
  };

  const updateGroup = (index: number, update: Partial<PromotionGroup>) => setDefinition({
    ...definition,
    groups: definition.groups.map((group, current) => (current === index ? { ...group, ...update } : group)),
  });

  const openTrial = async (promotion: ManagedPromotion) => {
    setError('');
    setTrialResult('');
    setTrialQuantities({});
    if (promotion.ruleDefinition?.priceBasis !== 'catalog') {
      setTrial(promotion);
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/admin/promotions/${promotion.id}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolveBindings: true }),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.previewBindings)) throw new Error(data.error || '活动商品查询失败');
      setTrial({ ...promotion, products: data.previewBindings });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '活动商品查询失败');
    } finally {
      setSaving(false);
    }
  };

  const preview = async () => {
    if (!trial) return;
    setSaving(true);
    setError('');
    setTrialResult('');
    try {
      const response = await fetch(`/api/admin/promotions/${trial.id}/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trial.products.map((entry) => ({
          productId: entry.productId,
          variantId: entry.variantId,
          quantity: trialQuantities[promotionSkuKey(entry)] ?? 0,
        }))),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || '试算失败');
      if (typeof data.targetApplied === 'boolean' && Number.isSafeInteger(data.totalCents)) {
        setTrialResult(`最终商品金额 ¥${(data.totalCents / 100).toFixed(2)}；${data.targetApplied ? '本活动参与计算' : '本活动未被选中'}`);
      } else {
        setTrialResult(`活动优惠 ¥${(data.discountCents / 100).toFixed(2)}；${data.statuses.map((entry: { message: string }) => entry.message).join('；')}`);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '试算失败');
    } finally {
      setSaving(false);
    }
  };

  const benefit = definition.benefit;
  const sameSku = definition.template === 'same-sku-gift';
  const paidSameSku = sameSkuAddonUnitPrice(definition) !== null;
  const benefitValue = benefit.kind === 'gift'
    ? ''
    : benefit.kind === 'percentage'
      ? benefit.basisPoints / 100
      : (benefit.kind === 'fixed-price' ? benefit.unitPriceCents : benefit.kind === 'group-price' ? benefit.groupPriceCents : benefit.amountCents) / 100;

  const statCounts = useMemo(() => {
    const counts = { all: promotions.length, active: 0, draft: 0, paused: 0, ended: 0 };
    for (const p of promotions) {
      if (p.status === 'active') counts.active += 1;
      else if (p.status === 'draft') counts.draft += 1;
      else if (p.status === 'paused') counts.paused += 1;
      else if (p.status === 'ended') counts.ended += 1;
    }
    return counts;
  }, [promotions]);

  const statCards: AdminStatCard[] = [
    { id: 'all', label: '全部活动', value: statCounts.all, active: statusFilter === 'all' },
    { id: 'active', label: '生效中', value: statCounts.active, active: statusFilter === 'active', tone: 'success' },
    { id: 'draft', label: '草稿', value: statCounts.draft, active: statusFilter === 'draft', tone: 'info' },
    { id: 'paused', label: '已暂停', value: statCounts.paused, active: statusFilter === 'paused', tone: 'warning' },
    { id: 'ended', label: '已结束', value: statCounts.ended, active: statusFilter === 'ended', tone: 'error' },
  ];

  const filteredPromotions = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return promotions.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      if (p.name.toLowerCase().includes(q) || (p.code?.toLowerCase().includes(q) ?? false)) return true;
      return p.products.some((entry) => (
        entry.product.name.toLowerCase().includes(q)
        || entry.product.catalogNumber.toLowerCase().includes(q)
        || (entry.variant?.catalogNumber.toLowerCase().includes(q) ?? false)
      ));
    });
  }, [promotions, statusFilter, listSearch]);

  return (
    <>
      {mfaDialog}
      <div className={`space-y-3 ${uiSurfaces.titleText}`}>
        <AdminPageHeader
          title="促销活动"
          titleExtra={<span className={`tabular-nums ${uiSurfaces.badge}`}>共 {promotions.length} 场活动</span>}
          description="配置满数量加价购、同款买赠、多组组合、单品活动价与买赠规则，并试算或控制上下线。"
          primaryAction={canWrite ? { label: '+ 新建促销活动', onClick: openCreate } : undefined}
        />

        {!canWrite && (
          <div role="status" className={uiSurfaces.statusInfo}>
            当前账号仅具备定价只读权限，可浏览活动与试算，无法新建、编辑或切换活动状态。
          </div>
        )}

        {!editorOpen && !trial && error && (
          <p role="alert" className={uiSurfaces.statusError}>
            {error}
            {authenticatorHref && (
              <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                前往绑定验证器
              </Link>
            )}
          </p>
        )}
        {message && <p role="status" className={uiSurfaces.statusSuccess}>{message}</p>}

        <AdminStatCards
          cards={statCards}
          label="促销活动状态筛选"
          onSelect={(next) => setStatusFilter((next as StatusFilter | null) ?? 'all')}
        />

        <AdminFilterBar
          value={listSearch}
          onSearch={setListSearch}
          searchLabel="搜索促销活动"
          placeholder="搜索活动码、活动名称或参与商品货号"
          hasActiveFilters={Boolean(listSearch || statusFilter !== 'all')}
          onReset={listSearch || statusFilter !== 'all' ? () => { setListSearch(''); setStatusFilter('all'); } : undefined}
        />

        {loading ? (
          <p role="status" className={uiSurfaces.textSecondary}>正在加载活动</p>
        ) : !filteredPromotions.length ? (
          <p className={`rounded-[var(--brand-border-radius-lg)] p-8 text-center text-sm ${uiSurfaces.panel} ${uiSurfaces.textSecondary}`}>
            暂无活动
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredPromotions.map((promotion) => (
              <div key={promotion.id} className={`space-y-2 rounded-[var(--brand-border-radius-lg)] p-3.5 ${uiSurfaces.panel}`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className={`text-base font-medium ${uiSurfaces.titleText}`}>{promotion.name}</h2>
                    {promotion.code && (
                      <span className={`inline-flex items-center gap-1 font-mono text-xs ${uiSurfaces.badge}`}>
                        <span>{promotion.code}</span>
                        <button
                          type="button"
                          aria-label={`复制活动码 ${promotion.code}`}
                          title="复制活动码"
                          className={`rounded p-0.5 transition-colors hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                          onClick={() => {
                            void navigator.clipboard?.writeText(promotion.code!);
                            setCopiedCodeId(promotion.id);
                            window.setTimeout(() => setCopiedCodeId((curr) => (curr === promotion.id ? null : curr)), 1500);
                          }}
                        >
                          {copiedCodeId === promotion.id
                            ? <Check className="h-3 w-3 text-[var(--brand-color-success-text)]" aria-hidden="true" />
                            : <Copy className="h-3 w-3 opacity-70" aria-hidden="true" />}
                        </button>
                      </span>
                    )}
                    <span className={statusBadgeClass(promotion.status)}>{statuses[promotion.status] ?? promotion.status}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {promotion.ruleDefinition && (promotion.ruleDefinition.priceBasis !== 'catalog' || unifiedPricingEnabled) && (
                      <button
                        type="button"
                        disabled={saving}
                        className={`${uiSurfaces.buttonSecondary} ${workbenchControl} text-xs`}
                        onClick={() => { void openTrial(promotion); }}
                      >
                        试算活动
                      </button>
                    )}
                    {canWrite && promotion.status !== 'active' && promotion.status !== 'ended' && (
                      <>
                        <button
                          type="button"
                          disabled={saving || mfaPending}
                          className={`${uiSurfaces.buttonSecondary} ${workbenchControl} text-xs`}
                          onClick={() => edit(promotion)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          disabled={saving || mfaPending}
                          className={`${uiSurfaces.primaryButton} ${workbenchControl} ${workbenchPrimaryHover} text-xs`}
                          onClick={() => { void setStatus(promotion.id, 'active', promotion.ruleVersion); }}
                        >
                          发布活动
                        </button>
                      </>
                    )}
                    {canWrite && promotion.status === 'active' && (
                      <button
                        type="button"
                        disabled={saving || mfaPending}
                        className={`${uiSurfaces.buttonSecondary} ${workbenchControl} text-xs`}
                        onClick={() => { void setStatus(promotion.id, 'paused', promotion.ruleVersion); }}
                      >
                        暂停活动
                      </button>
                    )}
                    {canWrite && promotion.status !== 'ended' && (
                      <button
                        type="button"
                        disabled={saving || mfaPending}
                        className={`${uiSurfaces.buttonDanger} ${workbenchControl} text-xs`}
                        onClick={() => setEndingTarget(promotion)}
                      >
                        结束活动
                      </button>
                    )}
                  </div>
                </div>
                {promotion.ruleDefinition?.template === 'same-sku-gift' && promotion.ruleDefinition.benefit.kind === 'fixed-price' && (
                  <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                    同款加价购 · {sameSkuAddonPriceLabel(promotion.ruleDefinition.benefit.unitPriceCents)}
                  </p>
                )}
                <p className={`text-xs tabular-nums ${uiSurfaces.textSecondary}`}>
                  {new Date(promotion.startsAt).toLocaleString('zh-CN')}
                  {isOpenEndedPromotionEnd(promotion.endsAt)
                    ? ` · ${OPEN_ENDED_PROMOTION_LABEL}`
                    : ` 至 ${new Date(promotion.endsAt).toLocaleString('zh-CN')}`}
                  {' · 优先级 '}{promotion.priority}
                </p>
                <details className="text-xs">
                  <summary className={`cursor-pointer py-1 font-medium ${uiSurfaces.textInteractive}`}>参与商品（{promotion.products.length}）</summary>
                  <div className="mt-1 space-y-0.5 pl-2">
                    {promotion.products.map((entry) => (
                      <p key={promotionSkuKey(entry)} className={`py-0.5 tabular-nums ${uiSurfaces.textSecondary}`}>
                        {entry.variant?.catalogNumber ?? entry.product.catalogNumber} · {entry.product.name}
                      </p>
                    ))}
                  </div>
                </details>
              </div>
            ))}
          </div>
        )}
      </div>

      <AdminDrawer
        open={editorOpen}
        onClose={() => { if (!saving && !mfaPending) setEditorOpen(false); }}
        title={editing ? '编辑活动' : '新建活动'}
        subtitle="时间使用当前浏览器时区；结束时刻不包含在活动内。"
        width="xl"
        footer={(
          <>
            <button
              type="button"
              disabled={saving || mfaPending}
              className={`${uiSurfaces.buttonSecondary} ${workbenchControl}`}
              onClick={() => {
                if (editing) reset();
                setEditorOpen(false);
              }}
            >
              {editing ? '取消编辑' : '关闭'}
            </button>
            <button
              type="button"
              className={`${uiSurfaces.primaryButton} ${workbenchControl} ${workbenchPrimaryHover}`}
              disabled={!canWrite || saving || mfaPending || !bindings.length || (!editing && !capabilityKnown)}
              onClick={() => { void save(); }}
            >
              {saving ? '保存中' : '保存草稿'}
            </button>
          </>
        )}
      >
        <div className="space-y-4">
          {error && (
            <p role="alert" className={uiSurfaces.statusError}>
              {error}
              {authenticatorHref && (
                <Link href={authenticatorHref} className={`ml-2 font-medium underline ${uiSurfaces.textInteractive}`}>
                  前往绑定验证器
                </Link>
              )}
            </p>
          )}
          <fieldset disabled={saving || mfaPending || !canWrite} className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-sm">活动名称<input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label className="space-y-1 text-sm">活动码<input className={`${inputClass} font-mono uppercase`} value={code} placeholder="留空自动生成，如 PROMO-2026Q4" onChange={(event) => setCode(event.target.value.toUpperCase())} /></label>
              {legacy ? (
                <label className="space-y-1 text-sm">
                  原活动类型：{legacy.type}；优惠值（比例以 0–1 表示）
                  <input className={inputClass} type="number" step="any" value={legacy.value} onChange={(event) => setLegacy({ ...legacy, value: event.target.value })} />
                </label>
              ) : (
                <>
                  <label className="space-y-1 text-sm">
                    规则模板
                    <select className={inputClass} value={definition.template} onChange={(event) => selectTemplate(event.target.value as PromotionDefinition['template'])}>
                      {Object.entries(templates).map(([key, label]) => (
                        <option key={key} value={key}>{key === 'same-sku-gift' && paidSameSku ? '同款加价购' : label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 text-sm">
                    最多参与次数
                    <input className={inputClass} type="number" min="1" placeholder="不限" value={definition.maxApplications ?? ''} onChange={(event) => setDefinition({ ...definition, maxApplications: event.target.value ? Number(event.target.value) : null })} />
                  </label>
                </>
              )}
              <label className="space-y-1 text-sm">开始时间<input className={inputClass} type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label>
              <label className="space-y-1 text-sm">结束时间<input className={inputClass} type="datetime-local" disabled={longTerm} value={longTerm ? '' : endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label>
              <label className="flex min-h-11 items-center gap-2 text-sm md:col-span-2"><input type="checkbox" checked={longTerm} onChange={(event) => setLongTerm(event.target.checked)} />长期有效（售完即止，无固定截止时间）</label>
              <label className="space-y-1 text-sm">规则优先级<input className={inputClass} type="number" min="-1000" max="1000" value={priority} onChange={(event) => setPriority(Number(event.target.value))} /></label>
              {!legacy && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={definition.repeat} onChange={(event) => setDefinition({ ...definition, repeat: event.target.checked })} />每达到一次条件重复享受</label>}
            </div>

            {!legacy && (
              <div className="space-y-3">
                {definition.groups.map((group, index) => (
                  <div key={group.key} className="grid gap-2 sm:grid-cols-3">
                    <label className="space-y-1 text-sm">
                      商品组 {index + 1}
                      <select className={inputClass} value={group.role} disabled={definition.template !== 'bundle'} onChange={(event) => updateGroup(index, { role: event.target.value as PromotionGroup['role'] })}>
                        <option value="qualifier">主品</option>
                        <option value="benefit">附属品或活动商品</option>
                        <option value="qualifier-and-benefit">同组购买与优惠商品</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-sm">每组数量<input className={inputClass} type="number" min="1" value={group.quantity} onChange={(event) => updateGroup(index, { quantity: Number(event.target.value) })} /></label>
                    <label className="space-y-1 text-sm">计量单位<input className={inputClass} value={group.unit} onChange={(event) => updateGroup(index, { unit: event.target.value })} /></label>
                  </div>
                ))}
                {definition.template === 'bundle' && (
                  <button
                    type="button"
                    className={`${uiSurfaces.buttonSecondary} ${workbenchControl} gap-1.5`}
                    onClick={() => setDefinition({
                      ...definition,
                      groups: [...definition.groups, { key: `group-${definition.groups.length + 1}`, role: 'qualifier', quantity: 1, unit: '件' }],
                    })}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />添加商品组
                  </button>
                )}
              </div>
            )}

            {!legacy && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  优惠方式
                  <select
                    className={inputClass}
                    value={benefit.kind}
                    disabled={['gift', 'buy-n-get-m'].includes(definition.template)}
                    onChange={(event) => {
                      const kind = event.target.value;
                      if (bindings.some((binding) => binding.allVariants)) {
                        setError('请先移除发布时全部规格的选择');
                        return;
                      }
                      const withoutPriceBasis = { ...definition };
                      delete withoutPriceBasis.priceBasis;
                      setDefinition({
                        ...withoutPriceBasis,
                        partialBenefit: kind !== 'group-price',
                        benefit: kind === 'gift'
                          ? { kind }
                          : kind === 'fixed-price'
                            ? { kind, unitPriceCents: sameSku ? 100 : 0 }
                            : kind === 'amount-off'
                              ? { kind, amountCents: 0 }
                              : kind === 'percentage'
                                ? { kind, basisPoints: 9000 }
                                : { kind: 'group-price', groupPriceCents: 0 },
                      });
                    }}
                  >
                    <option value="fixed-price">{sameSku ? '同款加价购' : '每件活动价'}</option>
                    <option value="gift">免费赠送</option>
                    {!sameSku && (
                      <>
                        <option value="group-price">整组活动价</option>
                        <option value="amount-off">每件减金额</option>
                        <option value="percentage">按原价百分比</option>
                      </>
                    )}
                  </select>
                </label>
                {benefit.kind === 'percentage' && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={definition.priceBasis === 'catalog'}
                      onChange={(event) => {
                        if (event.target.checked) setDefinition({ ...definition, priceBasis: 'catalog' });
                        else if (bindings.some((binding) => binding.allVariants)) setError('请先移除发布时全部规格的选择');
                        else {
                          const rest = { ...definition };
                          delete rest.priceBasis;
                          setDefinition(rest);
                        }
                      }}
                    />
                    使用各商品或规格的目录价（暂不可发布）
                  </label>
                )}
                {benefit.kind !== 'gift' && (
                  <label className="space-y-1 text-sm">
                    {paidSameSku ? '加价购单价 元' : benefit.kind === 'percentage' ? '成交比例 %' : '金额 元'}
                    <input
                      className={inputClass}
                      type="number"
                      min={paidSameSku ? 0.01 : 0}
                      step="0.01"
                      value={benefitValue}
                      onChange={(event) => {
                        const value = Math.round(Number(event.target.value) * 100);
                        setDefinition({
                          ...definition,
                          benefit: benefit.kind === 'fixed-price'
                            ? { kind: benefit.kind, unitPriceCents: value }
                            : benefit.kind === 'amount-off'
                              ? { kind: benefit.kind, amountCents: value }
                              : benefit.kind === 'percentage'
                                ? { kind: benefit.kind, basisPoints: value }
                                : { kind: 'group-price', groupPriceCents: value },
                        });
                      }}
                    />
                  </label>
                )}
                {definition.freeQuantity !== undefined && (
                  <label className="space-y-1 text-sm">
                    {paidSameSku ? '每组加价购件数' : '每组免费件数'}
                    <input
                      className={inputClass}
                      type="number"
                      min="1"
                      value={definition.freeQuantity}
                      onChange={(event) => setDefinition({ ...definition, freeQuantity: Number(event.target.value) })}
                    />
                  </label>
                )}
                {benefit.kind !== 'group-price' && !paidSameSku && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={definition.partialBenefit}
                      onChange={(event) => setDefinition({ ...definition, partialBenefit: event.target.checked })}
                    />
                    允许购买部分附属品
                  </label>
                )}
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
              {!legacy && (
                <label className="space-y-1 text-sm">
                  绑定到商品组
                  <select className={inputClass} value={groupKey} onChange={(event) => setGroupKey(event.target.value)}>
                    {definition.groups.map((group, index) => (
                      <option key={group.key} value={group.key}>
                        商品组 {index + 1} · {group.role === 'qualifier' ? '主品' : '优惠商品'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="space-y-1 text-sm">
                搜索货号或商品名称
                <input
                  className={inputClass}
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setProducts([]);
                    setProductOffset(0);
                    setProductsHaveMore(false);
                    setProductsPageFailed(false);
                  }}
                />
              </label>
            </div>

            {search.trim().length >= 2 && (
              <div className={`max-h-60 space-y-1 overflow-y-auto rounded-[var(--brand-border-radius)] border p-2 ${uiSurfaces.border}`}>
                {productsLoading && products.length === 0 ? (
                  <p role="status" className={`p-2 text-sm ${uiSurfaces.textSecondary}`}>正在搜索商品…</p>
                ) : products.length === 0 ? (
                  <p className={`p-2 text-sm ${uiSurfaces.textSecondary}`}>未找到匹配商品，请尝试其他货号或关键词</p>
                ) : (
                  products.map((product) => (
                    <div key={product.id} className={`border-b py-2 text-sm ${uiSurfaces.border}`}>
                      <button
                        type="button"
                        className={`min-h-11 w-full rounded px-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                        onClick={() => add(product, null)}
                      >
                        {product.catalogNumber} · {product.name} · {legacy ? '商品级绑定（沿用原活动语义）' : '商品本身（不代表全部规格）'}
                      </button>
                      {product.variantsTruncated && (
                        <>
                          <p className={`pl-4 text-xs ${uiSurfaces.textSecondary}`}>规格未全部列出；超过 2000 个规格时请按货号逐项选择。</p>
                          <button
                            type="button"
                            className={`min-h-11 pl-4 text-left ${uiSurfaces.textInteractive} ${uiSurfaces.focusRing}`}
                            onClick={() => { void loadProductVariants(product.id); }}
                          >
                            重新加载该商品规格
                          </button>
                        </>
                      )}
                      {product.variants.length > 0 && (
                        <button
                          type="button"
                          className={`block min-h-11 w-full rounded pl-4 pr-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                          onClick={() => addAllVariants(product)}
                        >
                          {!legacy && definition.priceBasis === 'catalog'
                            ? '选择发布时全部规格（发布后新增规格需另行加入）'
                            : '选择当前全部规格（后续新增规格需另行加入）'}
                        </button>
                      )}
                      {product.variants.map((variant) => (
                        <button
                          key={variant.id}
                          type="button"
                          className={`block min-h-11 w-full rounded pl-4 pr-2 text-left hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                          onClick={() => add(product, variant)}
                        >
                          {variant.catalogNumber} · {variant.spec}
                        </button>
                      ))}
                    </div>
                  ))
                )}
              </div>
            )}

            {(productsHaveMore || productsPageFailed) && (
              <button
                type="button"
                disabled={productsLoading}
                className={`${uiSurfaces.buttonSecondary} ${workbenchControl}`}
                onClick={() => {
                  if (productsLoadingRef.current) return;
                  productsLoadingRef.current = true;
                  setProductsLoading(true);
                  if (productsPageFailed) setProductsRetry((retry) => retry + 1);
                  else setProductOffset((offset) => offset + 25);
                }}
              >
                {productsPageFailed ? '重试商品查询' : '加载更多商品'}
              </button>
            )}

            <div className="space-y-2">
              {bindings.map((binding) => {
                const matchedIndex = definition.groups.findIndex((group) => group.key === binding.groupKey);
                const groupOrder = matchedIndex >= 0 ? matchedIndex + 1 : 1;
                return (
                  <div key={choiceKey(binding)} className={`flex items-center justify-between gap-3 border-b py-2 text-sm ${uiSurfaces.border}`}>
                    <span className="min-w-0 break-words">
                      {!legacy && `商品组 ${groupOrder} · `}
                      {binding.label}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${binding.label}`}
                      className={`min-h-11 min-w-11 rounded-[var(--brand-border-radius)] hover:bg-[var(--surface-hover)] ${uiSurfaces.focusRing}`}
                      onClick={() => setBindings(bindings.filter((entry) => choiceKey(entry) !== choiceKey(binding)))}
                    >
                      <X className="mx-auto h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          </fieldset>
        </div>
      </AdminDrawer>

      <AdminDrawer
        open={Boolean(trial)}
        onClose={() => setTrial(null)}
        title={trial ? `活动试算 · ${trial.name}` : '活动试算'}
        subtitle={unifiedPricingEnabled ? '按当前时间模拟本活动已生效及非会员价格，实际结算按客户身份和结算时间计算。' : undefined}
        width="lg"
        footer={(
          <>
            <button type="button" className={`${uiSurfaces.buttonSecondary} ${workbenchControl}`} onClick={() => setTrial(null)}>
              关闭试算
            </button>
            <button type="button" className={`${uiSurfaces.primaryButton} ${workbenchControl} ${workbenchPrimaryHover}`} disabled={saving} onClick={() => { void preview(); }}>
              计算优惠
            </button>
          </>
        )}
      >
        {trial && (
          <div className="space-y-3">
            {trial.products.map((entry) => (
              <label key={promotionSkuKey(entry)} className="grid items-center gap-2 text-sm sm:grid-cols-[1fr_8rem]">
                <span>{entry.variant?.catalogNumber ?? entry.product.catalogNumber} · {entry.product.name}</span>
                <input
                  aria-label={`试算数量 ${entry.variant?.catalogNumber ?? entry.product.catalogNumber}`}
                  className={inputClass}
                  type="number"
                  min="0"
                  value={trialQuantities[promotionSkuKey(entry)] ?? 0}
                  onChange={(event) => setTrialQuantities({ ...trialQuantities, [promotionSkuKey(entry)]: Number(event.target.value) })}
                />
              </label>
            ))}
            {trialResult && <p role="status" className={`tabular-nums ${uiSurfaces.statusInfo}`}>{trialResult}</p>}
          </div>
        )}
      </AdminDrawer>

      <AdminConfirmDialog
        open={Boolean(endingTarget)}
        title="确认结束促销活动？"
        description={endingTarget ? `确定永久结束活动「${endingTarget.name}」？结束后无法恢复发布，历史记录与审计保留。` : undefined}
        confirmLabel="确认结束"
        tone="danger"
        loading={saving || mfaPending}
        onCancel={() => { if (!saving && !mfaPending) setEndingTarget(null); }}
        onConfirm={() => {
          if (endingTarget) {
            void setStatus(endingTarget.id, 'ended', endingTarget.ruleVersion);
          }
        }}
      />
    </>
  );
}
