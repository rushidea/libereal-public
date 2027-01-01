'use client';

import { createContext, useContext, useState, ReactNode, useRef, useCallback, useLayoutEffect } from 'react';
import { Product } from '@/types/Product';
import { useToast } from './ToastContext';
import { detectAddonEligibility, isAddonProduct } from '@/lib/cart-promotions/detect';
import { getRuleLifecycle } from '@/lib/cart-promotions/lifecycle';
import { isGiftProduct } from '@/lib/cart-promotions/matching';
import { CART_ADDON_RULES, PROMOTION_RULES } from '@/lib/cart-promotions/rules';
import { isPricedProduct } from '@/lib/product-pricing';
import { useSession } from 'next-auth/react';
import type { PromotionPreference } from '@/lib/cart-promotions/cart-pricing-view';
import { parsePromotionPreference } from '@/lib/cart-promotions/promotion-preference';

export interface QuickOrderItem {
  isQuickOrder: true;
  quickId: string;
  productId?: string;
  variantId?: string;
  spec?: string;
  name: string;
  brand: string;
  catalogNumber: string;
  quantity: number;
  unit: string;
}

export interface ProductCartItem {
  isQuickOrder?: false;
  product: Product;
  quantity: number;
  /** 换购标记：命中购物车换购活动时由结算页加入（addon.ruleId 对应 CART_ADDON_RULES） */
  addon?: { ruleId: string; addonPrice: number };
}

export type CartItem = ProductCartItem | QuickOrderItem;

export interface CartHistory {
  name: string;
  items: CartItem[];
  savedAt: string;
}

function normalizeCartKeyPart(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

export function getProductCartKey(product: Pick<Product, 'id' | 'brand' | 'catalogNumber' | 'variantId' | 'spec'>): string {
  const brand = normalizeCartKeyPart(product.brand);
  const catalogNumber = normalizeCartKeyPart(product.catalogNumber);

  if (brand && catalogNumber) {
    const variantId = normalizeCartKeyPart(product.variantId);
    if (variantId) return `product:${brand}:${catalogNumber}:variant:${variantId}`;
    return `product:${brand}:${catalogNumber}:spec:${normalizeCartKeyPart(product.spec)}`;
  }

  return `product-id:${normalizeCartKeyPart(product.id)}`;
}

function productMatchesIdentifier(product: Product, identifier: string): boolean {
  return product.id === identifier
    || product.catalogNumber === identifier
    || product.variantId === identifier
    || getProductCartKey(product) === identifier;
}

function normalizeQuickOrderKeyPart(value?: string | null): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getQuickOrderDedupKey(item: Pick<QuickOrderItem, 'brand' | 'catalogNumber' | 'variantId' | 'spec' | 'unit'>): string {
  return [
    normalizeQuickOrderKeyPart(item.brand),
    normalizeQuickOrderKeyPart(item.catalogNumber),
    normalizeQuickOrderKeyPart(item.variantId),
    normalizeQuickOrderKeyPart(item.spec),
    normalizeQuickOrderKeyPart(item.unit),
  ].join('|');
}

export function getCartItemKey(item: CartItem): string {
  if (item.isQuickOrder) return item.quickId;
  return `${getProductCartKey(item.product)}:promotion:${item.addon?.ruleId ?? 'regular'}`;
}

function cartItemMatchesIdentifier(item: CartItem, identifier: string): boolean {
  return item.isQuickOrder
    ? item.quickId === identifier
    : getCartItemKey(item) === identifier || (!item.addon && productMatchesIdentifier(item.product, identifier));
}

function resolveCartProductOwner(product: Product): Product {
  const options = product.variants;
  if (product.variantId || !options?.length) return product;
  const selected = options.find((option) => !option.id && option.catalogNumber === product.catalogNumber);
  if (!selected) return product;
  // Older independent packages only stored a catalog number. Checkout supports that selector with a brand.
  const owner = selected.productId ?? (options.length > 1 && options.every((option) => !option.id) ? selected.catalogNumber : undefined);
  if (!owner) return product;
  return { ...product, id: owner, name: selected.name ?? product.name,
    ...(selected.category !== undefined ? { category: selected.category ?? undefined } : {}),
    ...(selected.subcategory !== undefined ? { subcategory: selected.subcategory ?? undefined } : {}),
    pricingMode: selected.pricingMode ? (selected.pricingMode === 'inquiry' ? 'inquiry' : 'fixed') : product.pricingMode,
    hasProductPromotionalPrice: selected.hasProductPromotionalPrice,
    catalogReferenceCents: selected.catalogReferenceCents, originalPrice: undefined, promotionalPrice: undefined };
}

export function mergeCartProductItems(items: CartItem[]): CartItem[] {
  const mergedProducts = new Map<string, ProductCartItem>();
  const result: CartItem[] = [];

  for (const item of items) {
    if (item.isQuickOrder) {
      result.push(item);
      continue;
    }

    const product = resolveCartProductOwner(item.product);
    const key = getCartItemKey(item);
    const existing = mergedProducts.get(key);
    if (existing) {
      existing.quantity += item.quantity;
      existing.product = product;
      continue;
    }

    const entry: ProductCartItem = { ...item, product };
    mergedProducts.set(key, entry);
    result.push(entry);
  }

  return result;
}

interface CartContextType {
  items: CartItem[];
  promotionPreference: PromotionPreference | null;
  setPromotionPreference: (preference: PromotionPreference | null) => void;
  promotionViewerKey: string | null;
  promotionIdentityReady: boolean;
  promotionIdentityError: boolean;
  promotionQuoteGeneration: number;
  cartHydrating: boolean;
  addItem: (product: Product, quantity?: number) => void;
  /** 以换购价加入购物车（product 原价结算，结算页按 addon 优惠扣除差额） */
  addAddonItem: (product: Product, ruleId: string, addonPrice: number, serverQualified?: boolean) => void;
  /** 活动页选中的换购品或赠品带活动标记入车，价格由购物车和服务端重新计算。 */
  addPromotionItem: (product: Product, ruleId: string) => void;
  addQuickOrderItem: (item: Omit<QuickOrderItem, 'isQuickOrder' | 'quickId'>) => void;
  removeItem: (itemId: string) => void;
  updateQuantity: (itemId: string, quantity: number, serverQualified?: boolean) => void;
  clearCart: () => void;
  clearQuickOrderItems: () => void;
  isInCart: (productId: string) => boolean;
  totalItems: number;
  syncFromDb: () => Promise<void>;
  syncToDb: (items: CartItem[]) => void;
  forceSync: () => void;
  saveCartHistory: (name: string) => void;
  getCartHistory: () => CartHistory[];
  restoreFromHistory: (index: number) => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

// Earlier releases wrote signed-in and guest data to the same keys. Their ownership is unknown.
const GUEST_CART_KEY = 'libereal_guest_cart_v2';
const MAX_HISTORY = 5;
let nextPromotionViewerGeneration = 0;

type CartEdit = { kind: 'add' | 'set' | 'restore'; item: CartItem } | { kind: 'remove'; key: string }
  | { kind: 'clear' | 'clear-quick' };
type EditMode = Exclude<CartEdit['kind'], 'remove'>;
type ColdCart = { edits: CartEdit[]; guestSeed: CartItem[] };
type DeferredCart = { edits: CartEdit[]; memberOnly: boolean };
type LocalCart = { items: CartItem[]; pending: string | null; cold?: ColdCart };
type CartSyncScope = { key: string; identity: string; userId: string | null; controller: AbortController;
  timer?: ReturnType<typeof setTimeout>; reading?: Promise<void>; writing: Promise<void>;
  pending: string | null; cold?: ColdCart; revision: number };

function cartEdits(before: CartItem[], after: CartItem[], mode: EditMode): CartEdit[] {
  if (mode === 'clear' || mode === 'clear-quick') return [{ kind: mode }];
  const previous = new Map(before.map((item) => [getCartItemKey(item), item]));
  const changes: CartEdit[] = [];
  for (const item of after) {
    const key = getCartItemKey(item);
    const quantity = previous.get(key)?.quantity ?? 0;
    previous.delete(key);
    if (quantity === item.quantity) continue;
    changes.push({ kind: mode, item: mode === 'add' ? { ...item, quantity: item.quantity - quantity } : item });
  }
  for (const key of previous.keys()) changes.push({ kind: 'remove', key });
  return changes;
}

function applyCartEdits(base: CartItem[], edits: CartEdit[]): CartItem[] {
  const result = new Map(base.map((item) => [getCartItemKey(item), item]));
  for (const edit of edits) {
    if (edit.kind === 'clear') result.clear();
    else if (edit.kind === 'clear-quick') {
      for (const [key, row] of result) if (row.isQuickOrder) result.delete(key);
    } else if (edit.kind === 'remove') result.delete(edit.key);
    else if ('item' in edit) {
      const key = getCartItemKey(edit.item);
      const existing = result.get(key);
      if (edit.kind === 'restore' && existing) continue;
      const quantity = edit.kind === 'add' ? (existing?.quantity ?? 0) + edit.item.quantity : edit.item.quantity;
      result.set(key, { ...(existing ?? edit.item), quantity });
    }
  }
  return [...result.values()];
}

function readLocalCart(key: string): LocalCart | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    const rows = Array.isArray(stored) ? stored : stored?.items;
    if (!Array.isArray(rows)) return null;
    const cold = stored.cold && Array.isArray(stored.cold.edits) && Array.isArray(stored.cold.guestSeed) ? stored.cold as ColdCart : undefined;
    return { items: mergeCartProductItems(rows), pending: typeof stored.pending === 'string' ? stored.pending : null, cold };
  } catch { return null; }
}

function writeLocalCart(key: string, items: CartItem[], pending: string | null = null, cold?: ColdCart) {
  try {
    localStorage.setItem(key, JSON.stringify(key === GUEST_CART_KEY ? items : { items, pending, cold }));
  } catch { /* Cart state remains usable when local storage is unavailable. */ }
}

const DEFERRED_CART_KEY = 'libereal_tab_cart_intent_v2';
function readDeferredCart(): DeferredCart | null {
  try {
    const raw = sessionStorage.getItem(DEFERRED_CART_KEY);
    const stored = raw && JSON.parse(raw);
    return Array.isArray(stored?.edits) ? stored : null;
  } catch { return null; }
}

function storeDeferredCart(deferred: DeferredCart | null) {
  try {
    if (deferred?.edits.length) sessionStorage.setItem(DEFERRED_CART_KEY, JSON.stringify(deferred));
    else sessionStorage.removeItem(DEFERRED_CART_KEY);
  } catch { /* The provider retains the intent if this tab cannot use session storage. */ }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [cartHydrating, setCartHydrating] = useState(false);
  const { data: session, status } = useSession();
  const userId = typeof session?.user?.id === 'string' ? session.user.id.trim() : '';
  const promotionIdentityError = status !== 'loading' && (status === 'authenticated' || Boolean(session)) && !userId;
  const promotionIdentityReady = status !== 'loading' && !promotionIdentityError;
  const identityKey = !promotionIdentityReady ? (promotionIdentityError ? 'missing' : 'loading') : userId ? `user:${userId}` : 'guest';
  const promotionViewerKey = userId || null;
  // Re-fetching identical cart rows on /order must not discard the selected plan.
  const pricingCartKey = JSON.stringify(items.map((item) => item.isQuickOrder
    ? ['quick', item.quickId, item.quantity, item.brand, item.catalogNumber]
    : ['product', item.product.id, item.product.variantId ?? null, item.product.brand, item.product.catalogNumber,
      item.quantity, item.addon?.ruleId ?? null, item.addon?.addonPrice ?? null]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const [quoteScope, setQuoteScope] = useState(() => ({ identityKey, cartKey: pricingCartKey, generation: ++nextPromotionViewerGeneration }));
  let currentQuoteScope = quoteScope;
  if (quoteScope.identityKey !== identityKey || quoteScope.cartKey !== pricingCartKey) {
    currentQuoteScope = { identityKey, cartKey: pricingCartKey, generation: ++nextPromotionViewerGeneration };
    setQuoteScope(currentQuoteScope);
  }
  const promotionQuoteGeneration = currentQuoteScope.generation;
  const [preferenceState, setPreferenceState] = useState<{ identityKey: string; cartKey: string; value: PromotionPreference } | null>(null);
  if (preferenceState && (preferenceState.identityKey !== identityKey || preferenceState.cartKey !== pricingCartKey)) {
    setPreferenceState(null);
  }
  const promotionPreference = preferenceState?.identityKey === identityKey && preferenceState.cartKey === pricingCartKey
    ? preferenceState.value : null;
  const setPromotionPreference = useCallback((value: PromotionPreference | null) => {
    const normalized = parsePromotionPreference(value ?? undefined);
    // Returning from an explicitly selected plan must revalidate the default;
    // its previous cached quote may predate the failed or changed selection.
    if (!normalized && promotionPreference && promotionIdentityReady) {
      const generation = ++nextPromotionViewerGeneration;
      setQuoteScope((scope) => ({ ...scope, generation }));
    }
    setPreferenceState(normalized && promotionIdentityReady ? { identityKey, cartKey: pricingCartKey, value: normalized } : null);
  }, [identityKey, pricingCartKey, promotionIdentityReady, promotionPreference]);
  const itemsRef = useRef<CartItem[]>([]);
  const scopeRef = useRef<CartSyncScope | null>(null);
  const deferredRef = useRef<DeferredCart | null>(null);
  const guestSaveToastShownRef = useRef(false);
  const toast = useToast();
  const account = status === 'authenticated' && userId ? userId : null;
  const historyKey = account ? `libereal_user_cart_history_v2:${account}` : 'libereal_guest_cart_history_v2';

  useLayoutEffect(() => {
    const key = account ? `libereal_user_cart_v2:${account}` : GUEST_CART_KEY;
    const deferred = deferredRef.current ?? readDeferredCart();
    const stored = promotionIdentityReady ? readLocalCart(key) : null;
    const guestSeed = account && !stored ? readLocalCart(GUEST_CART_KEY)?.items ?? [] : [];
    let rows = stored?.items ?? guestSeed;
    const scope: CartSyncScope = { key, identity: identityKey, userId: account, controller: new AbortController(),
      writing: Promise.resolve(), pending: stored?.pending ?? null, revision: 0,
      cold: stored?.cold ?? (account && !stored?.pending ? { edits: [], guestSeed } : undefined) };
    if (!promotionIdentityReady) {
      deferredRef.current = { edits: deferred?.edits ?? [], memberOnly: Boolean(deferred?.memberOnly || promotionIdentityError) };
      storeDeferredCart(deferredRef.current);
      rows = promotionIdentityError ? [] : applyCartEdits([], deferredRef.current.edits);
    } else if (deferred) {
      if ((!deferred.memberOnly || account) && deferred.edits.length) {
        rows = applyCartEdits(rows, deferred.edits);
        scope.cold?.edits.push(...deferred.edits);
        if (account) scope.pending = crypto.randomUUID();
        writeLocalCart(key, rows, scope.pending, scope.cold);
      } else if (deferred.memberOnly && !account && deferred.edits.length) {
        // A session with a missing member ID cannot establish ownership of these tab-local edits.
        try { sessionStorage.setItem('libereal_unassigned_member_cart_v2', JSON.stringify(deferred)); } catch {}
      }
      deferredRef.current = null;
      storeDeferredCart(null);
    }
    scopeRef.current = scope;
    itemsRef.current = rows;
    // Hydrate the active identity before its cart sync effects or any user interaction.
    setItems(rows);
    return () => {
      clearTimeout(scope.timer);
      scope.controller.abort();
      scopeRef.current = null;
    };
  }, [account, identityKey, promotionIdentityError, promotionIdentityReady]);

  const sendPending = useCallback((scope: CartSyncScope) => {
    clearTimeout(scope.timer);
    const pending = scope.pending;
    const owner = scope.userId;
    if (!owner || !pending || scope.cold || scope.controller.signal.aborted) return;
    const body = JSON.stringify({ items: itemsRef.current });
    scope.writing = scope.writing.then(async () => {
      if (scope.controller.signal.aborted || scope.pending !== pending) return;
      try {
        const response = await fetch('/api/cart', {
          method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Cart-Owner': owner }, body, signal: scope.controller.signal,
        });
        if (!response.ok || scope.controller.signal.aborted || scope.pending !== pending) return;
        scope.pending = null;
        // A different tab may have persisted a newer change while the request was in flight.
        if (readLocalCart(scope.key)?.pending === pending) writeLocalCart(scope.key, itemsRef.current);
      } catch (error) {
        if (!scope.controller.signal.aborted) console.error('[CartContext] sync to DB failed:', error);
      }
    });
  }, []);

  const syncFromDb = useCallback(async () => {
    const scope = scopeRef.current;
    if (!scope || scope.identity !== identityKey || !promotionIdentityReady) return;
    if (!scope.userId) {
      const stored = readLocalCart(scope.key);
      if (stored) {
        itemsRef.current = stored.items;
        setItems(stored.items);
      }
      return;
    }
    if (scope.reading) return scope.reading;
    if (scope.pending && !scope.cold) {
      sendPending(scope);
      return scope.writing;
    }
    const revision = scope.revision;
    const owner = scope.userId;
    scope.reading = (async () => {
      setCartHydrating(true);
      try {
        const response = await fetch('/api/cart', { headers: { 'X-Cart-Owner': owner }, signal: scope.controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (scope.controller.signal.aborted || !Array.isArray(data.items)) return;
        const dbItems = mergeCartProductItems(data.items);
        const cold = scope.cold;
        if (!cold && scope.revision !== revision) return;
        const seed = !dbItems.length && cold?.guestSeed.length ? cold.guestSeed : dbItems;
        const next = cold?.edits.length ? applyCartEdits(seed, cold.edits) : seed;
        scope.cold = undefined;
        itemsRef.current = next;
        setItems(next);
        if (!scope.pending && seed !== dbItems) scope.pending = crypto.randomUUID();
        writeLocalCart(scope.key, next, scope.pending);
        if (scope.pending) {
          clearTimeout(scope.timer);
          scope.timer = setTimeout(() => sendPending(scope), 500);
        }
      } catch (error) {
        if (!scope.controller.signal.aborted) console.error('[CartContext] sync from DB failed:', error);
      } finally {
        scope.reading = undefined;
        if (!scope.controller.signal.aborted) setCartHydrating(false);
      }
    })();
    return scope.reading;
  }, [identityKey, promotionIdentityReady, sendPending]);

  const syncToDb = useCallback((input: CartItem[], mode: EditMode = 'set') => {
    const scope = scopeRef.current;
    if (!scope || scope.identity !== identityKey) return;
    const next = mergeCartProductItems(input);
    if (!promotionIdentityReady) {
      const deferred = deferredRef.current;
      if (!deferred) return;
      deferred.edits.push(...cartEdits(itemsRef.current, next, mode));
      storeDeferredCart(deferred);
      itemsRef.current = next;
      setItems(next);
      return;
    }
    if (scope.cold) scope.cold.edits.push(...cartEdits(itemsRef.current, next, mode));
    scope.revision++;
    scope.pending = scope.userId ? crypto.randomUUID() : null;
    itemsRef.current = next;
    writeLocalCart(scope.key, next, scope.pending, scope.cold);
    setItems(next);
    clearTimeout(scope.timer);
    if (scope.userId) scope.timer = setTimeout(() => {
      if (scope.cold) void syncFromDb();
      else sendPending(scope);
    }, 500);
  }, [identityKey, promotionIdentityReady, sendPending, syncFromDb]);

  const setItemsAndSync = useCallback((updater: (prev: CartItem[]) => CartItem[], mode: EditMode = 'set') => {
    const next = updater(itemsRef.current);
    if (next === itemsRef.current) return;
    syncToDb(next, mode);
    if (status === 'unauthenticated' && !guestSaveToastShownRef.current) {
      guestSaveToastShownRef.current = true;
      toast?.show('购物车已临时保存在本机', 'info');
    }
  }, [status, syncToDb, toast]);

  const addItem = (product: Product, quantity = 1) => {
    if (product.hazardous) {
      toast?.show('该产品无法订购，请联系客服', 'error');
      return;
    }
    const addedQty = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1;
    setItemsAndSync((prev) => {
      const key = getProductCartKey(product);
      let found = false;
      const next = prev.map((item) => {
        if (!item.isQuickOrder && !item.addon && getProductCartKey(item.product) === key) {
          found = true;
          return { ...item, product, quantity: item.quantity + addedQty };
        }
        return item;
      });
      if (found) return next;
      return [...prev, { product, quantity: addedQty }];
    }, 'add');
  };

  const addAddonItem = (product: Product, ruleId: string, addonPrice: number, serverQualified = false) => {
    if (product.hazardous) return;
    const key = getProductCartKey(product);
    setItemsAndSync((prev) => {
      // The server-qualified branch records cart intent only. Pricing, stock and
      // eligibility are always re-read by the server before preview and order.
      const rule = CART_ADDON_RULES.find((entry) => entry.id === ruleId);
      if (!rule || getRuleLifecycle(rule) !== 'active' || !isAddonProduct(rule, product)) return prev;
      const option = rule.addonOptions?.find((entry) => entry.catalogNumber === product.catalogNumber);
      if (rule.addonOptions?.length && !option) return prev;
      const expected = option?.price ?? rule.addonPrice;
      const quantity = option?.quantity ?? 1;
      if (!Number.isFinite(addonPrice) || addonPrice !== expected || !Number.isSafeInteger(quantity) || quantity <= 0 || !product.inStock) return prev;
      if (!serverQualified) {
        const eligibility = detectAddonEligibility(prev.filter((item) => !item.isQuickOrder && isPricedProduct(item.product)))
          .find((entry) => entry.rule.id === ruleId);
        if (!eligibility?.active || !eligibility.triggered || eligibility.remainingQuota <= 0) return prev;
      }
      const existing = prev.find(
        (item) => !item.isQuickOrder && item.addon?.ruleId === ruleId && getProductCartKey(item.product) === key,
      );
      if (existing) {
        return prev.map((item) =>
          item === existing ? { ...item, quantity: item.quantity + quantity } : item,
        );
      }
      return [...prev, { product, quantity, addon: { ruleId, addonPrice } }];
    }, 'add');
  };

  const addPromotionItem = (product: Product, ruleId: string) => {
    if (product.hazardous) return;
    const rule = PROMOTION_RULES.find((entry) => entry.id === ruleId);
    if (!rule || getRuleLifecycle(rule) !== 'active') return;
    const matchesRule = rule.type === 'addon'
      ? isAddonProduct(rule, product)
      : rule.type === 'gift' && isGiftProduct(rule, product);
    if (!matchesRule) return;
    const key = getProductCartKey(product);
    const addonPrice = rule.type === 'addon' ? rule.addonPrice : 0;
    setItemsAndSync((prev) => {
      const existing = prev.find((item) => !item.isQuickOrder
        && item.addon?.ruleId === ruleId && getProductCartKey(item.product) === key);
      if (existing) return prev.map((item) => item === existing ? { ...item, quantity: item.quantity + 1 } : item);
      return [...prev, { product, quantity: 1, addon: { ruleId, addonPrice } }];
    }, 'add');
  };

  const addQuickOrderItem = (
    item: Omit<QuickOrderItem, 'isQuickOrder' | 'quickId'>
  ) => {
    const incomingKey = getQuickOrderDedupKey(item);
    const addedQty = Math.max(1, item.quantity || 1);
    setItemsAndSync((prev) => {
      const existingIndex = prev.findIndex(
        (entry) => entry.isQuickOrder && getQuickOrderDedupKey(entry) === incomingKey,
      );
      if (existingIndex === -1) {
        const newItem: QuickOrderItem = {
          ...item,
          quantity: addedQty,
          isQuickOrder: true,
          quickId: `qo-${crypto.randomUUID()}`,
        };
        return [...prev, newItem];
      }
      return prev.map((entry, idx) =>
        idx === existingIndex && entry.isQuickOrder
          ? { ...entry, quantity: entry.quantity + addedQty }
          : entry,
      );
    }, 'add');
  };

  const removeItem = (itemId: string) => {
    setItemsAndSync((prev) =>
      prev.filter((item) =>
        !cartItemMatchesIdentifier(item, itemId)
      )
    );
  };

  const updateQuantity = (itemId: string, quantity: number, serverQualified = false) => {
    if (!Number.isSafeInteger(quantity)) return;
    if (quantity <= 0) {
      removeItem(itemId);
      return;
    }
    setItemsAndSync((prev) => {
      const target = prev.find((item) => cartItemMatchesIdentifier(item, itemId));
      if (target && !target.isQuickOrder && target.addon) {
        const rule = CART_ADDON_RULES.find((entry) => entry.id === target.addon!.ruleId);
        const option = rule?.addonOptions?.find((entry) => entry.catalogNumber === target.product.catalogNumber);
        if (option && (quantity % option.quantity !== 0 || target.addon.addonPrice !== option.price)) return prev;
        if (quantity > target.quantity && !serverQualified) {
          const eligibility = detectAddonEligibility(prev.filter((item) => !item.isQuickOrder && isPricedProduct(item.product)))
            .find((entry) => entry.rule.id === target.addon!.ruleId);
          const selectionCount = option ? (quantity - target.quantity) / option.quantity : quantity - target.quantity;
          if (!eligibility?.active || selectionCount > eligibility.remainingQuota) return prev;
        }
      }
      return prev.map((item) =>
        cartItemMatchesIdentifier(item, itemId)
          ? { ...item, quantity }
          : item
      );
    });
  };

  const clearCart = () => {
    setItemsAndSync(() => [], 'clear');
  };

  const clearQuickOrderItems = () => {
    setItemsAndSync((prev) => prev.filter((item) => !item.isQuickOrder), 'clear-quick');
  };

  const isInCart = (productId: string) =>
    items.some(
      (item) => !item.isQuickOrder && cartItemMatchesIdentifier(item, productId)
    );

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  const forceSync = useCallback(() => {
    const scope = scopeRef.current;
    if (!scope || scope.userId !== account || !scope.userId) return;
    if (scope.cold) void syncFromDb();
    else sendPending(scope);
  }, [account, sendPending, syncFromDb]);

  const getCartHistory = useCallback((): CartHistory[] => {
    try {
      if (!promotionIdentityReady || scopeRef.current?.userId !== account) return [];
      const stored = localStorage.getItem(historyKey);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return [];
  }, [account, historyKey, promotionIdentityReady]);

  const saveCartHistory = useCallback((name: string) => {
    if (!promotionIdentityReady || scopeRef.current?.userId !== account) return;
    const history = getCartHistory();
    const newEntry: CartHistory = {
      name,
      items: itemsRef.current,
      savedAt: new Date().toISOString(),
    };
    history.unshift(newEntry);
    if (history.length > MAX_HISTORY) {
      history.pop();
    }
    localStorage.setItem(historyKey, JSON.stringify(history));
    if (toast) {
      toast.show('购物车已保存在本地（清空浏览器缓存会清除记录）', 'success');
    }
  }, [account, getCartHistory, historyKey, promotionIdentityReady, toast]);

  const restoreFromHistory = useCallback((index: number) => {
    const history = getCartHistory();
    if (index >= 0 && index < history.length) {
      const restoredItems = mergeCartProductItems(history[index].items);
      setItemsAndSync((prev) => {
        const existingIds = new Set(
          prev.map(getCartItemKey)
        );
        const deduped = restoredItems.filter(item =>
          item.isQuickOrder
            ? !existingIds.has(item.quickId)
            : !existingIds.has(getCartItemKey(item))
        );
        return [...prev, ...deduped];
      }, 'restore');
    }
  }, [getCartHistory, setItemsAndSync]);

  return (
    <CartContext.Provider
      value={{
        items,
        promotionPreference,
        setPromotionPreference,
        promotionViewerKey,
        promotionIdentityReady,
        promotionIdentityError,
        promotionQuoteGeneration,
        cartHydrating,
        addItem,
        addAddonItem,
        addPromotionItem,
        addQuickOrderItem,
        removeItem,
        updateQuantity,
        clearCart,
        clearQuickOrderItems,
        isInCart,
        totalItems,
        syncFromDb,
        syncToDb,
        forceSync,
        saveCartHistory,
        getCartHistory,
        restoreFromHistory,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}

/** 促销信息等可脱离购物车容器渲染的只读组件使用。 */
export function useOptionalCart() {
  return useContext(CartContext);
}
