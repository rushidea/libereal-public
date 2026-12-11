import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { CartProvider, useCart } from '@/context/CartContext';
import CartSync from '@/context/CartSync';
import type { Product } from '@/types/Product';

const session = vi.hoisted(() => ({ current: { data: null as { user: { id: string } } | null, status: 'unauthenticated' } }));
vi.mock('next-auth/react', () => ({ useSession: () => session.current }));

const product: Product = { id: 'SYNTH-CART-P', name: 'Synthetic product', brand: 'SYNTH-BRAND',
  catalogNumber: 'SYNTH-SKU', inStock: true, price: 9.37 };
const remote: Product = { ...product, id: 'SYNTH-CART-REMOTE', catalogNumber: 'SYNTH-REMOTE' };
const guestKey = 'libereal_guest_cart_v2';
const accountKey = (id: string) => `libereal_user_cart_v2:${id}`;
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const response = (items: unknown[]) => new Response(JSON.stringify({ items }));
const login = (id: string) => { session.current = { data: { user: { id } }, status: 'authenticated' }; };
function wrapper({ children }: { children: ReactNode }) {
  return <CartProvider><CartSync />{children}</CartProvider>;
}

describe('cart persistence', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    const disk = new Map<string, string>();
    const storage = (map: Map<string, string>) => ({ getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value), removeItem: (key: string) => map.delete(key) });
    vi.stubGlobal('localStorage', storage(disk));
    vi.stubGlobal('sessionStorage', storage(new Map()));
    session.current = { data: null, status: 'unauthenticated' };
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('saves guest edits before the handler returns and restores them after an immediate page change without a cart API request', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const first = renderHook(useCart, { wrapper });
    act(() => {
      first.result.current.addItem(product);
      expect(stored(guestKey)).toMatchObject([{ product: { id: product.id }, quantity: 1 }]);
      first.result.current.updateQuantity(product.id, 3);
      expect(stored(guestKey)[0].quantity).toBe(3);
    });
    first.unmount();
    const second = renderHook(useCart, { wrapper });
    expect(second.result.current.totalItems).toBe(3);
    await act(async () => {
      await second.result.current.syncFromDb();
      second.result.current.forceSync();
      await vi.advanceTimersByTimeAsync(750);
    });
    act(() => second.result.current.clearCart());
    expect(stored(guestKey)).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('applies an explicit quantity to the first server cart and retains a different server SKU', async () => {
    login('SYNTH-A');
    let completeRead!: (value: Response) => void;
    const fetcher = vi.fn((_url: string, init?: RequestInit) => init?.method === 'PUT'
      ? Promise.resolve(response([])) : new Promise<Response>((resolve) => { completeRead = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const view = renderHook(useCart, { wrapper });
    act(() => {
      view.result.current.addItem(product);
      view.result.current.updateQuantity(product.id, 4);
      expect(stored(accountKey('SYNTH-A')).items[0].quantity).toBe(4);
    });
    await act(async () => { completeRead(response([{ product, quantity: 7 }, { product: remote, quantity: 2 }])); });
    expect(view.result.current.totalItems).toBe(6);
    const writes = () => fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(writes()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(writes()[0][1]!.body as string)).toMatchObject({ items: [
      { product: { id: product.id }, quantity: 4 }, { product: { id: remote.id }, quantity: 2 }] });
    expect(fetcher.mock.calls.every(([, init]) => new Headers(init?.headers).get('X-Cart-Owner') === 'SYNTH-A')).toBe(true);
    expect(stored(accountKey('SYNTH-A')).pending).toBeNull();
    expect(stored(guestKey)).toBeNull();
  });

  it('cancels work on identity changes and replays an unsent cart only for its owner', async () => {
    login('SYNTH-A');
    let lateRead!: (value: Response) => void;
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async () => response([]));
    fetcher.mockImplementationOnce(() => new Promise<Response>((resolve) => { lateRead = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const view = renderHook(useCart, { wrapper });
    act(() => view.result.current.addItem(product));
    login('SYNTH-B');
    view.rerender();
    await act(async () => { lateRead(response([{ product, quantity: 8 }])); await vi.advanceTimersByTimeAsync(750); });
    expect(view.result.current.items).toEqual([]);
    expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
    session.current = { data: null, status: 'unauthenticated' };
    view.rerender();
    expect(view.result.current.items).toEqual([]);
    view.unmount();
    login('SYNTH-A');
    const restored = renderHook(useCart, { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(750); });
    expect(restored.result.current.totalItems).toBe(1);
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1]!.body as string).items).toMatchObject([{ product: { id: product.id }, quantity: 1 }]);
    expect(stored(accountKey('SYNTH-A')).pending).toBeNull();
  });

  it('replays a cold increment after a failed read and reload without losing remote SKUs or doubling the increment', async () => {
    login('SYNTH-A');
    let readable = false;
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => init?.method === 'PUT' ? response([]) : readable
      ? response([{ product, quantity: 3 }, { product: remote, quantity: 5 }]) : new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    const first = renderHook(useCart, { wrapper });
    act(() => first.result.current.addItem(product));
    await act(async () => { await vi.advanceTimersByTimeAsync(750); });
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    first.unmount();
    readable = true;
    const restored = renderHook(useCart, { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(750); });
    expect(restored.result.current.items).toMatchObject([{ product: { id: product.id }, quantity: 4 }, { product: { id: remote.id }, quantity: 5 }]);
    const writes = fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT');
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1]!.body as string).items).toEqual(restored.result.current.items);
  });

  it.each(['all', 'quick'])('remembers a cold clear of %s items until the account cart is available', async (mode) => {
    login('SYNTH-A');
    let resolve!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { resolve = done; })));
    const view = renderHook(useCart, { wrapper });
    act(() => { if (mode === 'all') view.result.current.clearCart(); else view.result.current.clearQuickOrderItems(); });
    const ordinary = { product: remote, quantity: 2 };
    await act(async () => resolve(response([ordinary, { isQuickOrder: true, quickId: 'SYNTH-QUICK', quantity: 1 }])));
    expect(view.result.current.items).toEqual(mode === 'all' ? [] : [ordinary]);
  });

  it('keeps ambiguous legacy caches untouched and restricts saved histories to their owner', async () => {
    const legacy = JSON.stringify([{ product: remote, quantity: 4 }]);
    localStorage.setItem('libereal_guest_cart', legacy);
    localStorage.setItem('libereal_cart_history', JSON.stringify([{ name: 'unknown', items: [], savedAt: '' }]));
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async () => response([]));
    vi.stubGlobal('fetch', fetcher);
    const view = renderHook(useCart, { wrapper });
    expect(view.result.current.items).toEqual([]);
    expect(view.result.current.getCartHistory()).toEqual([]);
    login('SYNTH-A');
    view.rerender();
    await act(async () => {});
    expect(view.result.current.items).toEqual([]);
    expect(fetcher.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(false);
    act(() => { view.result.current.addItem(product); view.result.current.saveCartHistory('SYNTH-A history'); });
    expect(view.result.current.getCartHistory()[0].name).toBe('SYNTH-A history');
    login('SYNTH-B');
    view.rerender();
    await act(async () => {});
    expect(view.result.current.getCartHistory()).toEqual([]);
    act(() => view.result.current.restoreFromHistory(0));
    expect(view.result.current.items).toEqual([]);
    session.current = { data: null, status: 'unauthenticated' };
    view.rerender();
    expect(view.result.current.getCartHistory()).toEqual([]);
    expect(localStorage.getItem('libereal_guest_cart')).toBe(legacy);
    expect(stored('libereal_cart_history')[0].name).toBe('unknown');
  });

  it.each(['guest', 'member', 'missing'])('assigns edits made before session resolution safely when it resolves to %s', async (identity) => {
    session.current = { data: null, status: 'loading' };
    const fetcher = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>().mockImplementation(async () => response([{ product: remote, quantity: 3 }]));
    vi.stubGlobal('fetch', fetcher);
    const first = renderHook(useCart, { wrapper });
    act(() => first.result.current.addItem(product));
    expect(stored(guestKey)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    first.unmount();
    const view = renderHook(useCart, { wrapper });
    if (identity === 'member') login('SYNTH-A');
    else if (identity === 'missing') session.current = { data: { user: { id: '' } }, status: 'authenticated' };
    else session.current = { data: null, status: 'unauthenticated' };
    view.rerender();
    await act(async () => { await vi.advanceTimersByTimeAsync(750); });
    if (identity === 'member') {
      expect(view.result.current.items).toMatchObject([{ product: { id: remote.id }, quantity: 3 }, { product: { id: product.id }, quantity: 1 }]);
      expect(stored(guestKey)).toBeNull();
      expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
    } else if (identity === 'guest') {
      expect(stored(guestKey)).toMatchObject([{ product: { id: product.id }, quantity: 1 }]);
      expect(fetcher).not.toHaveBeenCalled();
    } else {
      session.current = { data: null, status: 'unauthenticated' };
      view.rerender();
      expect(view.result.current.items).toEqual([]);
      expect(stored(guestKey)).toBeNull();
      expect(fetcher).not.toHaveBeenCalled();
    }
  });
});
