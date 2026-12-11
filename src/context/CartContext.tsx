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
    pricingMode: selected.pricingMode ?? product.pricingMode, hasProductPromotionalPrice: selected.hasProductPromotionalPrice,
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
  addItem: (product: Product) => void;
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

const GUEST_CART_KEY = 'libereal_guest_cart';
const CART_HISTORY_KEY = 'libereal_cart_history';
const MAX_HISTORY = 5;
let nextPromotionViewerGeneration = 0;

type LocalCart = { items: CartItem[]; pending: string | null };
type CartSyncScope = { key: string; userId: string | null; controller: AbortController;
  timer?: ReturnType<typeof setTimeout>; writing: Promise<void>; pending: string | null; revision: number };

function readLocalCart(key: string): LocalCart | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const stored = JSON.parse(raw);
    const rows = Array.isArray(stored) ? stored : stored?.items;
    if (!Array.isArray(rows)) return null;
    return { items: mergeCartProductItems(rows), pending: typeof stored.pending === 'string' ? stored.pending : null };
  } catch { return null; }
}

function writeLocalCart(key: string, items: CartItem[], pending: string | null = null) {
  try {
    localStorage.setItem(key, JSON.stringify(key === GUEST_CART_KEY ? items : { items, pending }));
  } catch { /* Cart state remains usable when local storage is unavailable. */ }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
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
  const guestSaveToastShownRef = useRef(false);
  const toast = useToast();
  const account = status === 'authenticated' && userId ? userId : null;

  useLayoutEffect(() => {
    const key = account ? `libereal_user_cart:${account}` : GUEST_CART_KEY;
    const stored = readLocalCart(key);
    const rows = stored?.items ?? (account ? readLocalCart(GUEST_CART_KEY)?.items : null) ?? [];
    const scope: CartSyncScope = { key, userId: account, controller: new AbortController(),
      writing: Promise.resolve(), pending: stored?.pending ?? null, revision: 0 };
    scopeRef.current = scope;
    itemsRef.current = rows;
    // Hydrate the active identity before its cart sync effects or any user interaction.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems(rows);
    return () => {
      clearTimeout(scope.timer);
      scope.controller.abort();
      scopeRef.current = null;
    };
  }, [account]);

  const sendPending = useCallback((scope: CartSyncScope) => {
    clearTimeout(scope.timer);
    const pending = scope.pending;
    if (!scope.userId || !pending || scope.controller.signal.aborted) return;
    const body = JSON.stringify({ items: itemsRef.current });
    scope.writing = scope.writing.then(async () => {
      if (scope.controller.signal.aborted || scope.pending !== pending) return;
      try {
        const response = await fetch('/api/cart', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, signal: scope.controller.signal,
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

  const syncToDb = useCallback((input: CartItem[]) => {
    const scope = scopeRef.current;
    if (!scope || scope.userId !== account) return;
    const next = mergeCartProductItems(input);
    scope.revision++;
    scope.pending = scope.userId ? crypto.randomUUID() : null;
    itemsRef.current = next;
    writeLocalCart(scope.key, next, scope.pending);
    setItems(next);
    clearTimeout(scope.timer);
    if (scope.userId) scope.timer = setTimeout(() => sendPending(scope), 500);
  }, [account, sendPending]);

  const syncFromDb = useCallback(async () => {
    const scope = scopeRef.current;
    if (!scope || scope.userId !== account) return;
    if (!scope.userId) {
      const stored = readLocalCart(scope.key);
      if (stored) {
        itemsRef.current = stored.items;
        setItems(stored.items);
      }
      return;
    }
    if (scope.pending) {
      sendPending(scope);
      await scope.writing;
      return;
    }
    const revision = ++scope.revision;
    try {
      const response = await fetch('/api/cart', { signal: scope.controller.signal });
      if (!response.ok) return;
      const data = await response.json();
      if (scope.controller.signal.aborted || scope.revision !== revision) return;
      const dbItems = mergeCartProductItems(data.items ?? []);
      if (!dbItems.length && !readLocalCart(scope.key) && itemsRef.current.length) {
        // Preserve a guest cart on first sign-in when the account has no saved cart.
        syncToDb(itemsRef.current);
        return;
      }
      itemsRef.current = dbItems;
      writeLocalCart(scope.key, dbItems);
      setItems(dbItems);
    } catch (error) {
      if (!scope.controller.signal.aborted) console.error('[CartContext] sync from DB failed:', error);
    }
  }, [account, sendPending, syncToDb]);

  const setItemsAndSync = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    const next = updater(itemsRef.current);
    if (next === itemsRef.current) return;
    syncToDb(next);
    if (status === 'unauthenticated' && !guestSaveToastShownRef.current) {
      guestSaveToastShownRef.current = true;
      toast?.show('购物车已临时保存在本机', 'info');
    }
  }, [status, syncToDb, toast]);

  const addItem = (product: Product) => {
    setItemsAndSync((prev) => {
      const key = getProductCartKey(product);
      let found = false;
      const next = prev.map((item) => {
        if (!item.isQuickOrder && !item.addon && getProductCartKey(item.product) === key) {
          found = true;
          return { ...item, product, quantity: item.quantity + 1 };
        }
        return item;
      });
      if (found) return next;
      return [...prev, { product, quantity: 1 }];
    });
  };

  const addAddonItem = (product: Product, ruleId: string, addonPrice: number, serverQualified = false) => {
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
    });
  };

  const addPromotionItem = (product: Product, ruleId: string) => {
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
    });
  };

  const addQuickOrderItem = (
    item: Omit<QuickOrderItem, 'isQuickOrder' | 'quickId'>
  ) => {
    const newItem: QuickOrderItem = {
      ...item,
      isQuickOrder: true,
      quickId: `qo-${crypto.randomUUID()}`,
    };
    setItemsAndSync((prev) => [...prev, newItem]);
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
    setItemsAndSync(() => []);
  };

  const clearQuickOrderItems = () => {
    setItemsAndSync((prev) => prev.filter((item) => !item.isQuickOrder));
  };

  const isInCart = (productId: string) =>
    items.some(
      (item) => !item.isQuickOrder && cartItemMatchesIdentifier(item, productId)
    );

  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);

  const forceSync = useCallback(() => {
    const scope = scopeRef.current;
    if (scope && scope.userId === account) sendPending(scope);
  }, [account, sendPending]);

  const getCartHistory = useCallback((): CartHistory[] => {
    try {
      const stored = localStorage.getItem(CART_HISTORY_KEY);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return [];
  }, []);

  const saveCartHistory = useCallback((name: string) => {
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
    localStorage.setItem(CART_HISTORY_KEY, JSON.stringify(history));
    if (toast) {
      toast.show('购物车已保存在本地（清空浏览器缓存会清除记录）', 'success');
    }
  }, [getCartHistory, toast]);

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
      });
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
